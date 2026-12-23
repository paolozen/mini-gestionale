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
  /* Movimenti che possono pagare la fattura: segno giusto, importo uguale al residuo, data plausibile, non già usati. */
  function candidati(stato, f, tutti = false) {
    const { residuo } = statoPagamento(stato, f);
    const usati = occupati(stato, f), segno = segnoAtteso(f), da = f.data || '0000';
    return stato.movimenti
      .filter((m) => !usati.has(m.id) && !f.movimenti.includes(m.id) && Math.sign(m.importo) === segno)
      .map((m) => {
        const dc = C.dataContabile(m), dist = f.data ? giorni(f.data, dc) : 0;
        return { m, importoUguale: Math.abs(Math.abs(m.importo) - residuo) < 0.005, nome: nomeNelMovimento(f, m), dist };
      })
      .filter((c) => tutti ? c.dist >= -60 && c.dist <= 365 : c.importoUguale && C.dataContabile(c.m) >= da.slice(0, 10) && c.dist >= -15 && c.dist <= 240)
      .sort((a, b) => (b.importoUguale - a.importoUguale) || (b.nome - a.nome) || (Math.abs(a.dist) - Math.abs(b.dist)));
  }
  function abbina(stato, f, movId) {
    if (f.movimenti.includes(movId)) return;
    f.movimenti.push(movId);
    const m = stato.movimenti.find((x) => x.id === movId);
    // la voce della fattura passa al movimento, salvo scelte fatte a mano
    if (m && f.voceId && m.origine !== 'manuale') { m.voceId = f.voceId; m.origine = 'fattura'; }
  }
  function separa(stato, f, movId) {
    f.movimenti = f.movimenti.filter((id) => id !== movId);
    const m = stato.movimenti.find((x) => x.id === movId);
    if (m && m.origine === 'fattura') { m.voceId = null; m.origine = null; C.applicaRegole(stato); }
  }
  function cambiaVoce(stato, f, voceId) {
    f.voceId = voceId || null;
    f.movimenti.forEach((id) => {
      const m = stato.movimenti.find((x) => x.id === id);
      if (m && m.origine !== 'manuale') { m.voceId = f.voceId; m.origine = f.voceId ? 'fattura' : null; }
    });
    if (!f.voceId) C.applicaRegole(stato);
  }
  /* Abbina da solo solo i casi sicuri: un unico movimento con l'importo giusto e il nome della controparte,
     oppure un unico movimento con l'importo giusto che non va bene per nessun'altra fattura. */
  function abbinaAutomatico(stato) {
    const aperte = (stato.fatture || []).filter((f) => statoPagamento(stato, f).stato === 'aperta');
    const scelte = new Map();
    aperte.forEach((f) => {
      const c = candidati(stato, f);
      const conNome = c.filter((x) => x.nome);
      const scelto = conNome.length === 1 ? conNome[0] : (c.length === 1 && !conNome.length ? c[0] : null);
      if (scelto) scelte.set(f.id, scelto.m.id);
    });
    // un movimento proposto per due fatture non si assegna a nessuna delle due
    const conta = new Map(); scelte.forEach((m) => conta.set(m, (conta.get(m) || 0) + 1));
    let n = 0;
    aperte.forEach((f) => { const m = scelte.get(f.id); if (m && conta.get(m) === 1) { abbina(stato, f, m); n++; } });
    return n;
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
    statoPagamento, candidati, abbina, separa, cambiaVoce, abbinaAutomatico, riepilogo, fatturaDelMovimento, segnoAtteso, chiaveFattura, NOTE_CREDITO,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Fatture;
  else root.Fatture = Fatture;
})(typeof window !== 'undefined' ? window : globalThis);
