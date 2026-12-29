/* Mini gestionale - fatture ricevute ed emesse, senza interfaccia.
   Legge gli XML FatturaPA (anche firmati .p7m e dentro uno zip), tiene il registro
   e abbina ogni fattura ai movimenti che la pagano o la incassano. */
(function (root) {
  'use strict';
  const C = root.Core || (typeof require !== 'undefined' ? require('./core.js') : null);
  const round2 = (n) => Math.round(n * 100) / 100;
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  // ---------- lettura XML FatturaPA ----------
  // Lettore minimo, senza DOMParser: le fatture hanno una struttura fissa e funziona anche fuori dal browser.
  const ENTITA = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const decodifica = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (t, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITA[e] || t));
  function blocchi(xml, tag) {
    const re = new RegExp(`<(?:[\\w.-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${tag}>`, 'g');
    const out = []; let m;
    while ((m = re.exec(xml))) out.push(m[1]);
    return out;
  }
  const blocco = (xml, tag) => blocchi(xml, tag)[0] || '';
  const valore = (xml, tag) => { const b = blocchi(xml, tag)[0]; return b == null ? '' : decodifica(b).trim(); };
  const numero = (s) => (s === '' || s == null ? 0 : Number(s));
  const somma = (xml, tag) => round2(blocchi(xml, tag).reduce((s, b) => s + numero(decodifica(b).trim()), 0));

  function anagrafica(xml) {
    const a = blocco(xml, 'Anagrafica');
    const nome = valore(a, 'Denominazione') || [valore(a, 'Nome'), valore(a, 'Cognome')].filter(Boolean).join(' ');
    const idIva = blocco(xml, 'IdFiscaleIVA');
    return { nome, piva: valore(idIva, 'IdCodice'), paese: valore(idIva, 'IdPaese'), cf: valore(xml, 'CodiceFiscale') };
  }
  /* Restituisce una fattura per ogni corpo del file (un lotto può contenerne più d'una). */
  function leggiXML(testo) {
    if (!/FatturaElettronica/.test(testo)) throw new Error('Non è una fattura elettronica');
    const testa = blocco(testo, 'FatturaElettronicaHeader');
    const cedente = anagrafica(blocco(testa, 'CedentePrestatore'));
    const cessionario = anagrafica(blocco(testa, 'CessionarioCommittente'));
    return blocchi(testo, 'FatturaElettronicaBody').map((corpo) => {
      const gen = blocco(blocco(corpo, 'DatiGenerali'), 'DatiGeneraliDocumento');
      const riepiloghi = blocchi(corpo, 'DatiRiepilogo');
      const imponibile = round2(riepiloghi.reduce((s, r) => s + numero(valore(r, 'ImponibileImporto')), 0));
      const iva = round2(riepiloghi.reduce((s, r) => s + numero(valore(r, 'Imposta')), 0));
      const totaleDoc = valore(gen, 'ImportoTotaleDocumento');
      const totale = totaleDoc !== '' ? round2(numero(totaleDoc)) : round2(imponibile + iva);
      const ritenuta = blocchi(gen, 'DatiRitenuta').reduce((s, r) => s + numero(valore(r, 'ImportoRitenuta')), 0);
      const pagamenti = blocchi(corpo, 'DettaglioPagamento');
      const daPagareXML = pagamenti.reduce((s, p) => s + numero(valore(p, 'ImportoPagamento')), 0);
      const scadenze = pagamenti.map((p) => valore(p, 'DataScadenzaPagamento')).filter(Boolean).sort();
      return {
        tipoDoc: valore(gen, 'TipoDocumento'), numero: valore(gen, 'Numero'), data: valore(gen, 'Data'),
        cedente, cessionario, imponibile, iva, totale, ritenuta: round2(ritenuta),
        daPagare: daPagareXML ? round2(daPagareXML) : round2(totale - ritenuta),
        scadenza: scadenze[0] || '', causale: blocchi(gen, 'Causale').map((c) => decodifica(c).trim()).join(' '),
      };
    });
  }

  // ---------- file firmati (.p7m) ----------
  /* Un .p7m è una busta CMS in DER/BER: il testo della fattura sta in un OCTET STRING,
     a volte spezzato in più pezzi. Si percorre la struttura e si ricompone il pezzo che contiene l'XML. */
  function estraiDaP7M(byte) {
    let b = byte;
    const testa = String.fromCharCode(...b.slice(0, 40));
    if (/^\s*(-----BEGIN|MI)/.test(testa)) { // busta in base64
      const s = new TextDecoder('latin1').decode(b).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
      b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    }
    const pezzi = [];
    let gruppo = 0; // ogni OCTET STRING costruito ha il suo numero: i pezzi con lo stesso numero vanno uniti
    function percorri(i, fine, octet, indefinito) {
      while (i < fine) {
        if (b[i] === 0 && b[i + 1] === 0) { i += 2; if (indefinito) return i; continue; } // fine di un blocco a lunghezza indefinita
        const tag = b[i++];
        let len = b[i++], indefinita = false;
        if (len === 0x80) indefinita = true;
        else if (len & 0x80) { let n = len & 0x7f; len = 0; while (n--) len = len * 256 + b[i++]; }
        const costruito = (tag & 0x20) !== 0;
        if (!costruito) { if (tag === 0x04) pezzi.push({ da: i, a: i + len, octet }); i += len; continue; }
        const figli = tag === 0x24 ? ++gruppo : octet;
        i = indefinita ? percorri(i, fine, figli, true) : (percorri(i, i + len, figli, false), i + len);
      }
      return i;
    }
    try { percorri(0, b.length, 0, false); } catch (e) { /* struttura imprevista: si prova la ricerca diretta */ }
    const unisci = (ps) => { const n = ps.reduce((s, p) => s + p.a - p.da, 0), out = new Uint8Array(n); let o = 0; ps.forEach((p) => { out.set(b.slice(p.da, p.a), o); o += p.a - p.da; }); return new TextDecoder('utf-8').decode(out); };
    let testo = '';
    const primo = pezzi.find((p) => /<\?xml|FatturaElettronica/.test(new TextDecoder('latin1').decode(b.slice(p.da, Math.min(p.a, p.da + 400)))));
    if (primo) testo = unisci(primo.octet ? pezzi.filter((p) => p.octet === primo.octet) : [primo]);
    if (!testo) { // ultima prova: testo in chiaro dentro la busta
      const t = new TextDecoder('latin1').decode(b), da = t.search(/<\?xml|<(\w+:)?FatturaElettronica[\s>]/), a = t.search(/<\/(\w+:)?FatturaElettronica>/);
      if (da >= 0 && a > da) testo = new TextDecoder('utf-8').decode(b.slice(da, a + t.slice(a).indexOf('>') + 1));
    }
    if (!testo) throw new Error('Non trovo la fattura dentro il file firmato');
    return testo.replace(/^[\s\S]*?(<\?xml|<(\w+:)?FatturaElettronica[\s>])/, '$1');
  }

  /* Da un file caricato (xml, p7m o zip) ai testi XML che contiene. */
  function testiDaFile(byte, nomeFile, XLSX) {
    const n = nomeFile.toLowerCase();
    if (n.endsWith('.zip')) {
      const z = XLSX.CFB.read(byte, { type: 'array' });
      return z.FileIndex.map((f, i) => ({ f, nome: z.FullPaths[i].split('/').pop() }))
        .filter(({ f, nome }) => f.type === 2 && f.content && f.content.length && !nome.startsWith('._') && /\.(xml|p7m)$/i.test(nome))
        .flatMap(({ f, nome }) => testiDaFile(Uint8Array.from(f.content), nome, XLSX));
    }
    if (n.endsWith('.p7m')) return [{ nome: nomeFile, testo: estraiDaP7M(byte) }];
    return [{ nome: nomeFile, testo: new TextDecoder('utf-8').decode(byte) }];
  }

  // ---------- registro ----------
  const soloCifre = (s) => String(s || '').toUpperCase().replace(/^IT/, '').replace(/\s/g, '');
  const eNostra = (stato, parte) => {
    const ids = [stato.azienda.piva, stato.azienda.cf].map(soloCifre).filter(Boolean);
    return ids.length > 0 && [parte.piva, parte.cf].map(soloCifre).some((x) => x && ids.includes(x));
  };
  /* Ricevuta o emessa: decide la partita IVA dell'azienda. Senza, vale la scelta di chi importa. */
  function direzione(stato, letta, scelta) {
    if (eNostra(stato, letta.cessionario)) return 'ricevuta';
    if (eNostra(stato, letta.cedente)) return 'emessa';
    return scelta || null;
  }
  const NOTE_CREDITO = ['TD04', 'TD08'];
  const chiaveFattura = (f) => [f.direzione, soloCifre(f.idFiscale) || norm(f.controparte), norm(f.numero), f.data].join('|');

  function nuovaFattura(dati) {
    const totale = round2(Number(dati.totale) || 0), ritenuta = round2(Number(dati.ritenuta) || 0);
    return {
      id: uid(), direzione: dati.direzione || 'ricevuta', tipoDoc: dati.tipoDoc || 'TD01',
      numero: String(dati.numero || '').trim(), data: dati.data || '', controparte: String(dati.controparte || '').trim(), idFiscale: dati.idFiscale || '',
      imponibile: dati.imponibile != null && dati.imponibile !== '' ? round2(Number(dati.imponibile)) : round2(totale - (Number(dati.iva) || 0)),
      iva: round2(Number(dati.iva) || 0), totale, ritenuta,
      daPagare: dati.daPagare != null && dati.daPagare !== '' ? round2(Number(dati.daPagare)) : round2(totale - ritenuta),
      scadenza: dati.scadenza || '', voceId: dati.voceId || null, file: dati.file || '', nota: dati.nota || '',
      origine: dati.origine || 'manuale', importazione: dati.importazione || null, movimenti: [],
    };
  }
  /* Importa le fatture lette dagli XML. sceltaDirezione serve solo se l'azienda non ha ancora la partita IVA. */
  function importaFatture(stato, letti, sceltaDirezione) {
    stato.fatture = stato.fatture || [];
    const esistenti = new Set(stato.fatture.map(chiaveFattura));
    const impId = uid(), esito = { aggiunte: 0, doppioni: 0, senzaDirezione: 0, importazione: impId, errori: [] };
    letti.forEach(({ nome, fattura: x }) => {
      const dir = direzione(stato, x, sceltaDirezione);
      if (!dir) { esito.senzaDirezione++; return; }
      // impara la partita IVA dell'azienda dalla prima fattura con direzione scelta a mano
      const nostra = dir === 'ricevuta' ? x.cessionario : x.cedente;
      if (!stato.azienda.piva && !stato.azienda.cf && (nostra.piva || nostra.cf)) { stato.azienda.piva = nostra.piva || ''; stato.azienda.cf = nostra.cf || ''; }
      const altra = dir === 'ricevuta' ? x.cedente : x.cessionario;
      const f = nuovaFattura({ ...x, direzione: dir, controparte: altra.nome, idFiscale: altra.piva || altra.cf, file: nome, origine: 'xml', importazione: impId });
      if (esistenti.has(chiaveFattura(f))) { esito.doppioni++; return; }
      esistenti.add(chiaveFattura(f));
      f.voceId = voceSuggerita(stato, f);
      stato.fatture.push(f); esito.aggiunte++;
    });
    if (esito.aggiunte) { stato.importazioniFatture = stato.importazioniFatture || []; stato.importazioniFatture.push({ id: impId, quando: new Date().toISOString(), aggiunte: esito.aggiunte }); }
    return esito;
  }
  /* Stessa controparte già registrata con una voce: si riusa quella più recente. */
  function voceSuggerita(stato, f) {
    const prec = (stato.fatture || []).filter((x) => x.direzione === f.direzione && x.voceId && (soloCifre(x.idFiscale) && soloCifre(x.idFiscale) === soloCifre(f.idFiscale) || norm(x.controparte) === norm(f.controparte)))
      .sort((a, b) => b.data.localeCompare(a.data))[0];
    return prec ? prec.voceId : null;
  }
  function annullaImportazione(stato, impId) {
    const via = new Set(stato.fatture.filter((f) => f.importazione === impId).map((f) => f.id));
    stato.fatture.filter((f) => via.has(f.id)).forEach((f) => [...f.movimenti].forEach((id) => separa(stato, f, id)));
    stato.fatture = stato.fatture.filter((f) => !via.has(f.id));
    stato.importazioniFatture = (stato.importazioniFatture || []).filter((i) => i.id !== impId);
    return via.size;
  }
  function togliFattura(stato, f) {
    [...f.movimenti].forEach((id) => separa(stato, f, id));
    stato.fatture = stato.fatture.filter((x) => x.id !== f.id);
  }

  // ---------- pagamenti e incassi ----------
  /* Segno del movimento atteso: una fattura ricevuta si paga (uscita), una nota di credito ricevuta si incassa. */
  const segnoAtteso = (f) => (f.direzione === 'ricevuta' ? -1 : 1) * (NOTE_CREDITO.includes(f.tipoDoc) ? -1 : 1);
  function statoPagamento(stato, f, oggi) {
    const movs = f.movimenti.map((id) => stato.movimenti.find((m) => m.id === id)).filter(Boolean);
    const saldato = round2(movs.reduce((s, m) => s + m.importo * segnoAtteso(f), 0));
    const residuo = round2(f.daPagare - saldato);
    const ultimo = movs.map((m) => C.dataContabile(m)).sort().pop() || '';
    let st = residuo <= 0.005 ? 'saldata' : saldato > 0 ? 'parziale' : 'aperta';
    const scaduta = st !== 'saldata' && f.scadenza && oggi && f.scadenza < oggi;
    return { movimenti: movs, saldato, residuo, stato: st, scaduta: !!scaduta, data: ultimo };
  }
  const giorni = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const occupati = (stato, tranne) => new Set((stato.fatture || []).concat(stato.buste || []).filter((f) => f !== tranne).flatMap((f) => f.movimenti));
  const PAROLE_VUOTE = new Set(['srl', 's.r.l.', 'spa', 's.p.a.', 'snc', 'sas', 'ltd', 'inc', 'gmbh', 'società', 'societa', 'studio', 'della', 'delle', 'degli', 'italia', 'italy']);
  const paroleNome = (nome) => norm(nome).replace(/[^a-z0-9à-ù ]/g, ' ').split(' ').filter((w) => w.length >= 4 && !PAROLE_VUOTE.has(w));
  const nomeNelMovimento = (f, m) => { const d = norm(m.descrizione); return paroleNome(f.controparte).some((w) => d.includes(w)); };
  const ANTICIPO = 15; // al ristorante o con la carta si paga subito, e la fattura arriva qualche giorno dopo
  // l'addebito della carta e i passaggi tra conti non pagano una fattura: la pagano le singole spese
  const interno = (stato, m) => { const v = stato.voci.find((x) => x.id === m.voceId); return !!v && v.tipo === 'giroconto'; };
  /* Movimenti che possono pagare la fattura: segno giusto, importo uguale al residuo, data plausibile, non già usati.
     Prima della data della fattura valgono solo se c'è il nome della controparte. dist conta dalla data contabile,
     vicino dalla più vicina tra quella e la data della spesa (con la carta l'addebito arriva settimane dopo). */
  function candidati(stato, f, tutti = false) {
    const { residuo } = statoPagamento(stato, f);
    const usati = occupati(stato, f), segno = segnoAtteso(f);
    return stato.movimenti
      .filter((m) => !usati.has(m.id) && !f.movimenti.includes(m.id) && Math.sign(m.importo) === segno && (tutti || !interno(stato, m)))
      .map((m) => {
        const dist = f.data ? giorni(f.data, C.dataContabile(m)) : 0, spesa = f.data ? giorni(f.data, m.data) : 0;
        return { m, importoUguale: Math.abs(Math.abs(m.importo) - residuo) < 0.005, nome: nomeNelMovimento(f, m), dist, vicino: Math.min(Math.abs(dist), Math.abs(spesa)) };
      })
      .filter((c) => tutti ? c.dist >= -60 && c.dist <= 365 : c.importoUguale && c.dist >= (c.nome ? -ANTICIPO : 0) && c.dist <= 240)
      .sort((a, b) => (b.importoUguale - a.importoUguale) || (b.nome - a.nome) || (a.vicino - b.vicino));
  }
  function abbina(stato, f, movId) {
    if (f.movimenti.includes(movId)) return;
    f.movimenti.push(movId);
    if (f.separati) f.separati = f.separati.filter((id) => id !== movId);
    const m = stato.movimenti.find((x) => x.id === movId);
    // la voce della fattura passa al movimento, salvo scelte fatte a mano; se la fattura non ce l'ha, la prende dal movimento
    if (m && f.voceId && m.origine !== 'manuale' && !interno(stato, m)) { m.voceId = f.voceId; m.origine = 'fattura'; }
    else if (m && !f.voceId) ereditaVoce(stato, f, m);
    if (m && !f.mese && !f.progettoId && m.progettoId && !m.parti) { f.progettoId = m.progettoId; f.progettoDa = m.id; } // lo stesso per il progetto
  }
  /* La voce già data al movimento vale anche per la fattura, se è una voce sola e del tipo giusto.
     voceDa ricorda il movimento: finché nessuno sceglie la voce della fattura, segue la sua. */
  function ereditaVoce(stato, f, m) {
    const v = stato.voci.find((x) => x.id === m.voceId), nota = NOTE_CREDITO.includes(f.tipoDoc);
    const adatta = v && (nota ? v.tipo !== 'giroconto' : v.tipo === (f.direzione === 'emessa' ? 'entrata' : 'uscita'));
    if (adatta) { f.voceId = v.id; f.voceDa = m.id; }
    return !!adatta;
  }
  /* Dopo ogni modifica: riallinea le fatture senza una voce propria al movimento che le paga. */
  function aggiornaVoci(stato) {
    const movimenti = new Map(stato.movimenti.map((m) => [m.id, m]));
    (stato.fatture || []).filter((f) => f.voceDa || (!f.voceId && f.movimenti.length)).forEach((f) => {
      if (f.voceDa) { f.voceId = null; delete f.voceDa; }
      f.movimenti.some((id) => movimenti.has(id) && ereditaVoce(stato, f, movimenti.get(id)));
    });
  }
  function separa(stato, f, movId) {
    f.movimenti = f.movimenti.filter((id) => id !== movId);
    if (f.voceDa === movId) { f.voceId = null; delete f.voceDa; }
    if (f.progettoDa === movId) { f.progettoId = null; delete f.progettoDa; }
    f.separati = [...(f.separati || []).filter((id) => id !== movId), movId]; // l'abbinamento automatico non lo ripropone
    const m = stato.movimenti.find((x) => x.id === movId);
    if (m && m.origine === 'fattura') { m.voceId = null; m.origine = null; C.applicaRegole(stato); }
  }
  function cambiaVoce(stato, f, voceId) {
    f.voceId = voceId || null; delete f.voceDa;
    f.movimenti.forEach((id) => {
      const m = stato.movimenti.find((x) => x.id === id);
      if (m && m.origine !== 'manuale' && !interno(stato, m)) { m.voceId = f.voceId; m.origine = f.voceId ? 'fattura' : null; }
    });
    if (!f.voceId) C.applicaRegole(stato);
  }
  /* Abbina da solo solo i casi sicuri: un unico movimento con l'importo giusto e il nome della controparte;
     tra più movimenti con il nome, quello a ridosso della fattura se gli altri sono lontani;
     oppure un unico movimento con l'importo giusto che non va bene per nessun'altra fattura.
     Con soloNome l'ultimo caso non vale: serve quando l'abbinamento parte da solo, senza che nessuno l'abbia chiesto. */
  const RIDOSSO = 5, STACCO = 7; // giorni
  function abbinaAutomatico(stato, { soloNome = false } = {}) {
    const aperte = (stato.fatture || []).filter((f) => statoPagamento(stato, f).stato === 'aperta');
    const scelte = new Map(), possibili = new Map();
    aperte.forEach((f) => {
      const c = candidati(stato, f).filter((x) => !(f.separati || []).includes(x.m.id));
      const conNome = c.filter((x) => x.nome);
      possibili.set(f.id, conNome.map((x) => x.m.id));
      if (conNome.length === 1) scelte.set(f.id, conNome[0]);
      else if (conNome.length > 1) { if (conNome[0].vicino <= RIDOSSO && conNome[1].vicino - conNome[0].vicino >= STACCO) scelte.set(f.id, { ...conNome[0], traVari: true }); }
      else if (c.length === 1 && !soloNome) scelte.set(f.id, c[0]);
    });
    // stesso movimento per due fatture: vince quella emessa prima del pagamento, se è una sola; altrimenti nessuna
    const perMov = new Map(); scelte.forEach((c, id) => perMov.set(c.m.id, (perMov.get(c.m.id) || []).concat({ id, c })));
    let n = 0;
    aperte.forEach((f) => {
      const c = scelte.get(f.id); if (!c) return;
      const rivali = perMov.get(c.m.id), prima = rivali.filter((x) => x.c.dist >= 0);
      if (rivali.length > 1 && !(prima.length === 1 && prima[0].id === f.id)) return;
      // scelto solo per vicinanza, o pagato prima della fattura: non deve servire a un'altra fattura rimasta incerta
      if ((c.traVari || c.dist < 0) && aperte.some((x) => x !== f && !scelte.has(x.id) && possibili.get(x.id).includes(c.m.id))) return;
      abbina(stato, f, c.m.id); n++;
    });
    return n;
  }

  // ---------- fatture in valuta ----------
  /* Quanto è costata in euro una fattura in valuta lo dice la banca: si cercano i movimenti con il nome della
     controparte vicini alla data. Senza cambio del giorno, per le valute più usate si scartano gli importi impossibili. */
  const VALUTE_VICINE = ['USD', 'GBP', 'CHF', 'CAD', 'AUD'];
  function proposteInEuro(stato, dati) {
    if (!dati.controparte || !dati.data) return [];
    const finta = { ...nuovaFattura({ ...dati, totale: 0 }), id: null };
    const tot = Number(dati.totaleValuta) || 0, limiti = tot > 0 && VALUTE_VICINE.includes(dati.valuta);
    return candidati(stato, finta, true)
      .filter((c) => c.nome && !interno(stato, c.m) && c.dist >= -ANTICIPO && (c.dist <= 60 || c.vicino <= 60))
      .filter((c) => { const r = Math.abs(c.m.importo) / tot; return !limiti || (r >= 0.4 && r <= 1.6); })
      .sort((a, b) => a.vicino - b.vicino).slice(0, 5);
  }
  /* Cambia segno a tutti i movimenti di un'importazione, per le carte che scrivono le spese in positivo. Le voci scelte a mano
     restano; quelle date dalle regole si ricalcolano, perché una regola può valere per un segno solo. Gli abbinamenti fatti con
     il segno sbagliato si sciolgono. daRivedere: movimenti rimasti in una voce del verso opposto. */
  function invertiSegni(stato, impId) {
    const movs = stato.movimenti.filter((m) => m.importazione === impId), ids = new Set(movs.map((m) => m.id));
    (stato.fatture || []).concat(stato.buste || []).forEach((f) => f.movimenti.filter((id) => ids.has(id)).forEach((id) => separa(stato, f, id)));
    const prima = new Map();
    movs.forEach((m) => {
      m.importo = -m.importo;
      if (m.parti) m.parti.forEach((p) => { p.importo = -p.importo; });
      if (m.origine === 'regola') { prima.set(m.id, m.voceId); m.voceId = null; m.origine = null; }
    });
    C.applicaRegole(stato);
    const voci = new Map(stato.voci.map((v) => [v.id, v]));
    movs.forEach((m) => { const v = voci.get(prima.get(m.id)); if (!m.voceId && v && !C.versoOpposto(v, m.importo)) { m.voceId = v.id; m.origine = 'regola'; } });
    // i prossimi file con le stesse colonne si leggono nello stesso modo
    const imp = stato.importazioni.find((i) => i.id === impId), conto = imp && stato.conti.find((c) => c.id === imp.contoId);
    if (conto && conto.mappatura) conto.mappatura.mappa.inverti = !C.speseInPositivo(movs);
    return { invertiti: movs.length, abbinate: abbinaAutomatico(stato, { soloNome: true }), daRivedere: movs.filter((m) => C.quote(m).some((q) => C.versoOpposto(voci.get(q.voceId), m.importo))).length };
  }
  function riepilogo(stato, oggi) {
    const r = { ricevuta: { aperte: 0, residuo: 0, scadute: 0, residuoScaduto: 0 }, emessa: { aperte: 0, residuo: 0, scadute: 0, residuoScaduto: 0 } };
    (stato.fatture || []).forEach((f) => {
      const p = statoPagamento(stato, f, oggi); if (p.stato === 'saldata') return;
      const x = r[f.direzione], importo = NOTE_CREDITO.includes(f.tipoDoc) ? -p.residuo : p.residuo; // una nota di credito riduce il totale
      x.aperte++; x.residuo = round2(x.residuo + importo);
      if (p.scaduta) { x.scadute++; x.residuoScaduto = round2(x.residuoScaduto + importo); }
    });
    return r;
  }
  /* Per ogni movimento, la fattura o la busta paga a cui è abbinato. */
  const fatturaDelMovimento = (stato) => { const out = new Map(); (stato.fatture || []).concat(stato.buste || []).forEach((f) => f.movimenti.forEach((id) => out.set(id, f))); return out; };

  const Fatture = {
    leggiXML, estraiDaP7M, testiDaFile, direzione, nuovaFattura, importaFatture, annullaImportazione, togliFattura,
    statoPagamento, candidati, abbina, separa, cambiaVoce, aggiornaVoci, abbinaAutomatico, invertiSegni, proposteInEuro, riepilogo, fatturaDelMovimento, segnoAtteso, chiaveFattura, NOTE_CREDITO,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Fatture;
  else root.Fatture = Fatture;
})(typeof window !== 'undefined' ? window : globalThis);
