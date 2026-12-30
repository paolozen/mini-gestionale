/* Mini gestionale - logica pura (nessun accesso al DOM).
   Funziona nel browser (window.Core) e in Node (require) per i collaudi. */
(function (root) {
  'use strict';

  // ---------- utilità ----------
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const round2 = (n) => Math.round(n * 100) / 100;
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
  const pulisci = (s) => String(s == null ? '' : s).replace(/^"+|"+$/g, '').replace(/\s+/g, ' ').trim();

  // ---------- date e importi ----------
  function excelSerialToISO(n) {
    const ms = Math.round((n - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return d.toISOString().slice(0, 10);
  }
  function parseDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date && !isNaN(v)) {
      return new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0, 10);
    }
    if (typeof v === 'number' && v > 20000 && v < 80000) return excelSerialToISO(v);
    const s = pulisci(v);
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
    if (m) {
      let y = m[3];
      if (y.length === 2) y = (Number(y) > 70 ? '19' : '20') + y;
      const mo = Number(m[2]), d = Number(m[1]);
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }
  function parseAmount(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return round2(v);
    let s = pulisci(v).replace(/[€\s]|EUR/gi, '');
    if (!s) return null;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); }
    const hasDot = s.includes('.'), hasComma = s.includes(',');
    if (hasDot && hasComma) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (hasComma) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else if (hasDot && /^[-+]?\d{1,3}(\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, '');
    }
    const n = Number(s);
    if (!isFinite(n)) return null;
    return round2(neg ? -n : n);
  }

  // ---------- lettura file ----------
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const primaRiga = text.split(/\r?\n/).find((l) => l.trim()) || '';
    const conta = (c) => primaRiga.split(c).length - 1;
    const sep = [';', ',', '\t'].sort((a, b) => conta(b) - conta(a))[0];
    const rows = [];
    let row = [], cell = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false;
        } else cell += ch;
      } else if (ch === '"' && cell.trim() === '') { inQ = true; cell = ''; }
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  }

  function leggiFile(buffer, nomeFile, XLSX) {
    const est = (nomeFile.split('.').pop() || '').toLowerCase();
    if (est === 'csv' || est === 'txt') {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
      catch (e) { text = new TextDecoder('windows-1252').decode(buffer); }
      return parseCSV(text);
    }
    const wb = XLSX.read(buffer, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' })
      .filter((r) => r.some((c) => String(c).trim() !== ''));
  }

  // ---------- riconoscimento colonne ----------
  function trovaIntestazione(rows) {
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const celle = rows[i].map(norm);
      const haData = celle.some((c) => /^data\b|^date\b/.test(c));
      const haImporto = celle.some((c) => /importo|netto|amount|lordo|entrate|uscite|dare|avere|accredit|addebit/.test(c));
      if (haData && haImporto) return i;
    }
    return 0;
  }
  function mappaturaAutomatica(intestazioni) {
    const h = intestazioni.map(norm);
    const trova = (re, escludi) => h.findIndex((c, i) => re.test(c) && !(escludi || []).includes(i));
    const m = { data: -1, dataCassa: -1, descrizione: [], importo: -1, entrate: -1, uscite: -1 };
    m.data = trova(/^data( (movimento|operazione|contabile|transazione))?$/);
    if (m.data < 0) m.data = trova(/^data|^date/);
    m.dataCassa = trova(/data (di )?addebito/, [m.data]);
    m.importo = trova(/^netto$/);
    if (m.importo < 0) m.importo = trova(/^importo( \(?(€|eur|euro)\)?)?$/);
    if (m.importo < 0) m.importo = trova(/importo|amount/);
    if (m.importo < 0) {
      m.entrate = trova(/^(entrate|avere|accrediti?)$/);
      m.uscite = trova(/^(uscite|dare|addebiti?)$/);
    }
    ['causale', 'tipo', 'descrizione', 'descrizione operazione', 'titolo oggetto', 'nome', 'esercente', 'controparte', 'note']
      .forEach((nome) => {
        h.forEach((c, i) => { if ((c === nome || c.startsWith(nome + ' ')) && !m.descrizione.includes(i) && i !== m.data) m.descrizione.push(i); });
      });
    if (!m.descrizione.length) m.descrizione = h.map((_, i) => i).filter((i) => ![m.data, m.importo, m.entrate, m.uscite, m.dataCassa].includes(i)).slice(0, 2);
    return m;
  }

  function costruisciMovimenti(rows, idxIntestazione, mappa) {
    const movimenti = [], scartate = [], promemoria = [];
    const intest = (rows[idxIntestazione] || []).map(norm);
    const iImpatto = intest.indexOf('impatto sul saldo'), iOggetto = intest.indexOf('titolo oggetto');
    for (let r = idxIntestazione + 1; r < rows.length; r++) {
      const riga = rows[r];
      const data = parseDate(riga[mappa.data]);
      let importo;
      if (mappa.importo >= 0) importo = parseAmount(riga[mappa.importo]);
      else {
        const e = parseAmount(riga[mappa.entrate]) || 0, u = parseAmount(riga[mappa.uscite]) || 0;
        importo = round2(Math.abs(e) - Math.abs(u));
        if (!e && !u) importo = null;
      }
      if (!data || importo == null || importo === 0) { scartate.push({ riga: r + 1, valori: riga }); continue; }
      // PayPal elenca anche righe che non spostano soldi: contarle gonfia il saldo
      if (iImpatto >= 0 && norm(riga[iImpatto]) === 'promemoria') { promemoria.push({ riga: r + 1, valori: riga }); continue; }
      // negli incassi conta che cosa è stato pagato, nelle uscite a chi
      const colonne = importo < 0 && mappa.descrizione.includes(iOggetto) ? [...mappa.descrizione.filter((i) => i !== iOggetto), iOggetto] : mappa.descrizione;
      const descrizione = colonne.map((i) => pulisci(riga[i])).filter(Boolean).join(' · ');
      const dataCassa = mappa.dataCassa >= 0 ? parseDate(riga[mappa.dataCassa]) : null;
      movimenti.push({ data, dataCassa: dataCassa && dataCassa !== data ? dataCassa : null, descrizione, importo: mappa.inverti ? -importo : importo });
    }
    return { movimenti, scartate, promemoria };
  }
  /* L'elenco di PayPal si riconosce dalle colonne: serve per avvisare se va a finire sul conto sbagliato. */
  function sembraPayPal(intestazioni) {
    const h = intestazioni.map(norm);
    return ['codice transazione', 'tariffa', 'netto'].every((c) => h.includes(c));
  }

  // ---------- doppioni ----------
  const chiave = (contoId, m) => [contoId, m.data, m.importo.toFixed(2), norm(m.descrizione)].join('|');
  function separaDoppioni(esistenti, contoId, nuovi) {
    const conteggio = new Map();
    esistenti.filter((m) => m.contoId === contoId).forEach((m) => {
      const k = chiave(contoId, m); conteggio.set(k, (conteggio.get(k) || 0) + 1);
    });
    const visti = new Map(), daAggiungere = [], doppioni = [];
    nuovi.forEach((m) => {
      const k = chiave(contoId, m);
      const n = (visti.get(k) || 0) + 1; visti.set(k, n);
      if (n <= (conteggio.get(k) || 0)) doppioni.push(m); else daAggiungere.push(m);
    });
    return { daAggiungere, doppioni };
  }
  /* La banca a volte cambia il testo o sposta di qualche giorno la data dello stesso movimento, che così sembra nuovo.
     Le parole comuni a tutti i movimenti non dicono se si somigliano. */
  const PAROLE_BANCA = new Set('bonifico bonif favore vostro vostra disposizione disposto pagamento pagam pos carta sepa addebito accredito operazione oper data ora del per con ordine beneficiario ordinante causale presso sdd cbill euro eur importo commissioni contabile italia instant istantaneo'.split(' '));
  const paroleDi = (t) => new Set(norm(t).replace(/[^a-z0-9à-ù]+/g, ' ').split(' ').filter((w) => w.length >= 3 && !PAROLE_BANCA.has(w) && !/^\d+$/.test(w)));
  function simili(a, b) {
    const x = paroleDi(a), y = paroleDi(b), min = Math.min(x.size, y.size);
    return min > 0 && [...x].filter((w) => y.has(w)).length / min >= 0.6;
  }
  const GIORNI_DOPPIONE = 4;
  const giorniFra = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
  const vicini = (a, b) => Math.min(giorniFra(a.data, b.data), giorniFra(dataContabile(a), dataContabile(b)), giorniFra(a.data, dataContabile(b)), giorniFra(dataContabile(a), b.data)) <= GIORNI_DOPPIONE;
  /* Tra i movimenti da importare, quelli che forse ci sono già con un altro testo o un'altra data. Contano solo quelli
     che il file non contiene uguali: altrimenti sono due spese diverse.
     simile: la descrizione coincide in gran parte e la data cade nel periodo del file, quindi è quasi certo. */
  function sospettiDoppioni(stato, contoId, nuovi) {
    if (!nuovi.length) return [];
    const { daAggiungere } = separaDoppioni(stato.movimenti, contoId, nuovi), date = nuovi.map((m) => m.data).sort(), da = date[0], a = date[date.length - 1];
    const restano = separaDoppioni(nuovi.map((m) => ({ ...m, contoId })), contoId, stato.movimenti.filter((m) => m.contoId === contoId)).daAggiungere, dentro = (m) => m.data >= da && m.data <= a;
    const out = [];
    [true, false].forEach((conTesto) => daAggiungere.forEach((m) => {
      if (out.some((x) => x.nuovo === m)) return;
      const i = restano.findIndex((x) => x.importo === m.importo && vicini(x, m) && (!conTesto || (dentro(x) && simili(x.descrizione, m.descrizione))));
      if (i >= 0) out.push({ nuovo: m, presente: restano.splice(i, 1)[0], simile: conTesto });
    }));
    return out;
  }
  /* Coppie già registrate che sembrano lo stesso movimento importato due volte. Quelle segnate "non è un doppione" non tornano. */
  function doppioniPresenti(stato) {
    const casse = new Set(stato.conti.filter((c) => c.tipo === 'cassa').map((c) => c.id)), gruppi = new Map(), out = [], presi = new Set();
    stato.movimenti.filter((m) => !casse.has(m.contoId)).forEach((m) => { const k = m.contoId + '|' + m.importo.toFixed(2); gruppi.set(k, (gruppi.get(k) || []).concat(m)); });
    gruppi.forEach((g) => g.forEach((a, i) => g.slice(i + 1).forEach((b) => {
      if (a.importazione === b.importazione || presi.has(a.id) || presi.has(b.id) || (b.nonDoppione || []).includes(a.id) || (a.nonDoppione || []).includes(b.id)) return;
      if (a.data === b.data && norm(a.descrizione) === norm(b.descrizione)) return; // uguali in tutto: il file ne conteneva davvero due
      if (vicini(a, b) && simili(a.descrizione, b.descrizione)) { presi.add(a.id); presi.add(b.id); out.push([a, b]); }
    })));
    return out;
  }
  const nonDoppioni = (a, b) => { a.nonDoppione = [...(a.nonDoppione || []), b.id]; };
  /* Toglie un movimento. Resta memoria di com'era: ricaricando lo stesso file non rientra. */
  function togliMovimento(stato, id) {
    const m = stato.movimenti.find((x) => x.id === id); if (!m) return null;
    stato.movimenti = stato.movimenti.filter((x) => x !== m);
    stato.movimentiTolti = [...(stato.movimentiTolti || []), { contoId: m.contoId, data: m.data, importo: m.importo, descrizione: m.descrizione }];
    return m;
  }
  /* I movimenti di un file che chi usa l'app aveva tolto. */
  const giaTolti = (stato, contoId, nuovi) => separaDoppioni(stato.movimentiTolti || [], contoId, separaDoppioni(stato.movimenti, contoId, nuovi).daAggiungere).doppioni;
  const dimenticaTolti = (stato, contoId, movs) => { const k = new Set(movs.map((m) => chiave(contoId, m))); stato.movimentiTolti = (stato.movimentiTolti || []).filter((m) => !k.has(chiave(m.contoId, m))); };

  // ---------- regole ----------
  function regolaVale(regola, mov) {
    if (regola.contoId && regola.contoId !== mov.contoId) return false;
    if (regola.segno === '+' && mov.importo < 0) return false;
    if (regola.segno === '-' && mov.importo > 0) return false;
    const testi = String(regola.testo || '').split('|').map(norm).filter(Boolean);
    if (!testi.length) return false;
    const d = norm(mov.descrizione);
    return testi.some((t) => (regola.inizio ? d.startsWith(t) : d.includes(t)));
  }
  function ordinaRegole(regole) {
    // prima le regole di chi usa l'app, poi quelle comuni; tra le prime, le più specifiche
    return regole.slice().sort((a, b) =>
      (a.comune ? 1 : 0) - (b.comune ? 1 : 0) ||
      (b.contoId ? 1 : 0) - (a.contoId ? 1 : 0) ||
      (b.segno ? 1 : 0) - (a.segno ? 1 : 0) ||
      String(b.testo).length - String(a.testo).length);
  }
  function applicaRegole(stato, soloNonClassificati = true) {
    const regole = ordinaRegole(stato.regole);
    const voci = new Map(stato.voci.map((v) => [v.id, v]));
    // l'addebito di una carta riguarda la banca, mai i movimenti della carta stessa
    const ammessa = (r, m) => voci.has(r.voceId) && voci.get(r.voceId).contoCollegatoId !== m.contoId;
    // una regola "dentro" sceglie solo la sottovoce, quando un'altra regola ha già portato alla voce madre
    const scelta = (m) => {
      const r = regole.find((x) => !x.dentro && ammessa(x, m) && regolaVale(x, m));
      return r && (regole.find((x) => ammessa(x, m) && voci.get(x.voceId).madre === r.voceId && regolaVale(x, m)) || r);
    };
    let n = 0;
    stato.movimenti.forEach((m) => {
      if (m.origine === 'manuale' || m.origine === 'fattura') return; // la voce viene dalla fattura abbinata
      if (soloNonClassificati && m.voceId) return;
      const r = scelta(m);
      if (r) { if (m.voceId !== r.voceId) n++; m.voceId = r.voceId; m.origine = 'regola'; }
      else if (!soloNonClassificati && m.origine === 'regola') { m.voceId = null; m.origine = null; }
    });
    return n;
  }
  /* Se la regola porta a una sottovoce, sposta lì anche i movimenti che un'altra regola aveva messo nella voce madre. */
  function aggiungiRegola(stato, dati) {
    const regola = { id: uid(), ...dati };
    stato.regole.push(regola);
    let n = applicaRegole(stato);
    const madre = madreDi(stato, regola.voceId);
    if (madre) stato.movimenti.forEach((m) => { if (m.origine === 'regola' && m.voceId === madre && regolaVale(regola, m)) { m.voceId = regola.voceId; n++; } });
    return n;
  }
  /* Cambia la voce di una regola e dei movimenti che aveva classificato. */
  function cambiaVoceRegola(stato, regola, voceId) {
    let n = 0;
    stato.movimenti.forEach((m) => { if (m.origine === 'regola' && m.voceId === regola.voceId && regolaVale(regola, m)) { m.voceId = voceId; n++; } });
    regola.voceId = voceId;
    return n;
  }
  /* Parole consecutive della descrizione che identificano il movimento (controparte o causale).
     Si ferma ai codici con cifre, che cambiano ogni volta. Il risultato è sempre contenuto nella descrizione. */
  function paroleStabili(testo, max = 3, eNome = false) {
    const out = [];
    for (const w of testo.split(' ').filter(Boolean)) {
      const numeroNelNome = eNome && out.length > 0 && /^\d{1,2}$/.test(w); // "Studio 03 di..."
      if ((/\d/.test(w) && !numeroNelNome) || w.includes('|')) { if (out.length) break; continue; }
      if (!out.length && !/[a-zà-ù]/i.test(w)) continue;
      out.push(w);
      if (out.length === max) break;
    }
    return out.join(' ');
  }
  const CAUSALE_GENERICA = /^(bonific\w*( .*)?|vs\.? ?disposizione|disposizione( .*)?|pagament\w*( mezzo)?( p\.?o\.?s\.?)?|operazione p\.?o\.?s\.?|addebit\w*( diretto| sdd| preautorizzato)?|accredit\w*|sdd( .*)?|carta di credito|altro|varie)$/i;
  /* Parole che dicono come si paga e non chi: da sole non bastano per una regola, perché
     "bonifico a favore" prenderebbe tutti i bonifici. In testa alla descrizione si saltano. */
  const PAROLE_CAUSALE = new Set(('bonifico bonifici bonif sepa istantaneo ordinario estero disposizione disp ordine ordinante beneficiario benef favore ' +
    'pagamento pagamenti pagam mezzo pos operazione operazioni addebito addebiti diretto preautorizzato accredito accrediti ricevuto inviato sdd rid core b2b ' +
    'carta credito debito bancomat circuito delega deleghe unica f24 telematico telematica vs vostro vostra ns nostro nostra ' +
    'a ad al alla da dal dalla di del della per in con su il lo la e').split(' '));
  const PAROLE_VAGHE = new Set('saldo acconto anticipo fattura fatture fatt ft ricevuta rata srl spa snc sas srls cliente fornitore diversi varie vari altro utenza express checkout'.split(' '));
  const soloLettere = (w) => norm(w).replace(/[^a-z0-9à-ù]/g, '');
  // solo per bonifici, addebiti e POS: altrove (F24, PayPal) la causale è già il nome migliore
  const INIZIO_CAUSALE = /^(bonif|disp|vs\b|sdd\b|rid\b|addebit|accredit|carta di|(pagament\w*|operazione) (mezzo )?p\.?o\.?s\b)/i;
  function senzaCausale(testo) {
    if (!INIZIO_CAUSALE.test(testo)) return '';
    const parole = testo.split(' ').filter(Boolean);
    const i = parole.findIndex((w) => { const x = soloLettere(w); return x && !/^\d+$/.test(x) && !PAROLE_CAUSALE.has(x); });
    return i < 0 ? '' : parole.slice(i).join(' ');
  }
  /* Vero se una regola con questo testo prenderebbe movimenti di controparti diverse. Con più testi basta uno generico. */
  function testoGenerico(testo) {
    const generico = (t) => t.split(' ').map(soloLettere).filter(Boolean).every((x) => /^\d+$/.test(x) || PAROLE_CAUSALE.has(x) || PAROLE_VAGHE.has(x));
    return String(testo || '').split('|').filter((t) => t.trim()).some(generico);
  }
  function suggerisciParola(descrizione) {
    const d = pulisci(descrizione);
    const pattern = [
      /A FAVORE DI (.+?)(?: C\. BENEF| NOTE|$)/i,
      /O\/C (.+?)(?: NOTE|$)/i,
      /Cred\. (.+?)(?: Deb\.|$)/i,
      /Qta\.: [\d.,]+ - (.+?)(?:-| \(|$)/i,
    ];
    for (const re of pattern) {
      const m = d.match(re);
      const t = m && paroleStabili(m[1], 3, true);
      if (t) return t;
    }
    const parti = d.split(' · ');
    if (parti.length > 2 && /^pagamento (express checkout|preautorizzato utenza)$/i.test(parti[0])) {
      const t = paroleStabili(parti[1]); if (t) return t; // PayPal: oggetto dell'incasso, o fornitore
    }
    const utili = parti.length > 1 && CAUSALE_GENERICA.test(parti[0]) ? [...parti.slice(1), parti[0]] : parti;
    for (const x of utili) {
      const t = paroleStabili(x), nome = t && paroleStabili(senzaCausale(x));
      if (t) return nome && !testoGenerico(nome) ? nome : t;
    }
    return d;
  }

  // ---------- gruppi di movimenti simili ----------
  function gruppiDaClassificare(stato) {
    const mappa = new Map();
    stato.movimenti.forEach((m) => {
      if (m.voceId) return;
      const testo = suggerisciParola(m.descrizione);
      const base = m.contoId + '|' + (m.importo > 0 ? '+' : '-') + '|';
      const k = base + norm(testo);
      if (!mappa.has(k)) mappa.set(k, { id: k, base, chiave: norm(testo), testo, contoId: m.contoId, segno: m.importo > 0 ? '+' : '-', movimenti: [] });
      mappa.get(k).movimenti.push(m);
    });
    // "stripe" e "stripe technology europe" sono lo stesso gruppo
    [...mappa.values()].sort((a, b) => b.chiave.length - a.chiave.length).forEach((g) => {
      const parole = g.chiave.split(' ');
      for (let n = 1; n < parole.length; n++) {
        const corto = mappa.get(g.base + parole.slice(0, n).join(' '));
        if (corto && corto.chiave.length >= 4) { corto.movimenti.push(...g.movimenti); mappa.delete(g.id); break; }
      }
    });
    return [...mappa.values()].map((g) => ({
      ...g,
      totale: round2(g.movimenti.reduce((s, m) => s + m.importo, 0)),
      misto: g.movimenti.some((m) => /\bf24\b|delega unica|deleghe/i.test(m.descrizione)),
    })).sort((a, b) => b.movimenti.length - a.movimenti.length || Math.abs(b.totale) - Math.abs(a.totale));
  }
  /* Mette tutto il gruppo in una voce. Con ricorda=true crea anche la regola.
     Restituisce quello che serve per annullare. */
  function classificaGruppo(stato, gruppo, voceId, ricorda) {
    const ids = new Set(gruppo.movimenti.map((m) => m.id));
    const annulla = { ids, testo: gruppo.testo, voceId, regolaId: null, vocePrima: null, prima: new Map() };
    stato.movimenti.forEach((m) => { if (!ids.has(m.id)) return;
      annulla.prima.set(m.id, { voceId: m.voceId, origine: m.origine });
      // nel passaggio a una sottovoce, quello che era scelto a mano o da una fattura resta protetto dalle regole
      m.voceId = voceId; m.origine = ricorda && (!gruppo.madre || m.origine === 'regola') ? 'regola' : 'manuale'; });
    if (ricorda) {
      const gia = stato.regole.find((r) => !r.comune && !!r.dentro === !!gruppo.madre && norm(r.testo) === gruppo.chiave && r.contoId === gruppo.contoId && r.segno === gruppo.segno);
      if (gia) { annulla.regolaId = gia.id; annulla.vocePrima = gia.voceId; gia.voceId = voceId; }
      else { annulla.regolaId = uid(); stato.regole.push({ id: annulla.regolaId, testo: gruppo.testo, contoId: gruppo.contoId, segno: gruppo.segno, voceId, ...(gruppo.madre ? { dentro: true } : {}) }); }
    }
    return annulla;
  }
  /* I movimenti ancora da classificare di un elenco filtrato, come se fossero un gruppo.
     Con madre, sono i movimenti di quella voce ancora senza sottovoce.
     "ricordabile" se il testo cercato può diventare una regola che li ritrova tutti. */
  function gruppoDaElenco(elenco, testo, contoId, madre = null) {
    const movimenti = elenco.filter((m) => (madre ? m.voceId === madre : !m.voceId));
    const segni = new Set(movimenti.map((m) => (m.importo > 0 ? '+' : '-')));
    const segno = segni.size === 1 ? [...segni][0] : '';
    const chiave = norm(testo);
    const ricordabile = chiave.length >= 4 && !chiave.includes('|') && movimenti.every((m) => norm(m.descrizione).includes(chiave)) && (!madre || movimenti.some((m) => m.origine === 'regola'));
    return { movimenti, testo: pulisci(testo), chiave, contoId: contoId || '', segno, ricordabile, madre };
  }
  function annullaGruppo(stato, a) {
    stato.movimenti.forEach((m) => { if (a.ids.has(m.id) && m.voceId === a.voceId) Object.assign(m, a.prima.get(m.id)); });
    if (a.regolaId && a.vocePrima) stato.regole.find((r) => r.id === a.regolaId).voceId = a.vocePrima;
    else if (a.regolaId) stato.regole = stato.regole.filter((r) => r.id !== a.regolaId);
  }

  /* Un'uscita in una voce di entrata (o il contrario) riduce il totale di quella voce: è giusto solo per rimborsi e storni. */
  function versoOpposto(voce, importo) {
    return !!voce && ((voce.tipo === 'entrata' && importo < 0) || (voce.tipo === 'uscita' && importo > 0));
  }

  // ---------- un movimento su più voci ----------
  /* Un movimento diviso ha parti: [{ voceId, importo, nota }], con il segno del movimento, e la voce
     convenzionale VOCE_DIVISA: per il resto dell'app è classificato a mano, quindi regole e documenti
     non lo toccano. Una parte può avere il segno opposto, come un credito compensato in un F24. */
  const VOCE_DIVISA = '__divisa';
  const quote = (m) => (m.parti ? m.parti : [{ voceId: m.voceId, importo: m.importo, nota: '' }]);
  /* righe: [{ voceId, importo, nota }], importo positivo se va nello stesso verso del movimento.
     Un solo importo vuoto (null) prende il resto. Restituisce { parti } oppure { errore }. */
  function calcolaParti(m, righe) {
    const segno = m.importo < 0 ? -1 : 1, totale = Math.abs(m.importo);
    const vuote = righe.filter((r) => r.importo == null);
    const resto = round2(totale - righe.reduce((s, r) => s + (r.importo || 0), 0));
    if (righe.length < 2) return { resto, errore: 'Servono almeno due voci.' };
    if (vuote.length > 1) return { resto, errore: 'Puoi lasciare vuoto un solo importo: l\'app ci mette il resto.' };
    if (righe.some((r) => !r.voceId)) return { resto, errore: 'Scegli una voce per ogni riga.' };
    if (!vuote.length && resto !== 0) return { resto, errore: 'La somma delle righe non è uguale al movimento.' };
    const parti = righe.map((r) => ({ voceId: r.voceId, importo: round2((r.importo == null ? resto : r.importo) * segno), nota: r.nota || '', ...(r.progettoId === undefined ? {} : { progettoId: r.progettoId }) }));
    if (parti.some((p) => !p.importo)) return { resto, errore: 'C\'è una riga a zero: scrivi l\'importo o toglila.' };
    return { resto, parti };
  }
  function dividi(m, righe) {
    const r = calcolaParti(m, righe);
    if (r.parti) Object.assign(m, { parti: r.parti, voceId: VOCE_DIVISA, origine: 'manuale' });
    return r;
  }
  function unisci(stato, m) {
    delete m.parti; m.voceId = null; m.origine = null; applicaRegole(stato);
  }
  /* L'ultimo movimento simile già diviso, per riproporne le voci: gli F24 si ripetono ogni mese. */
  function divisioneSimile(stato, m) {
    const chiave = norm(suggerisciParola(m.descrizione));
    return stato.movimenti.filter((x) => x.parti && x.id !== m.id && x.contoId === m.contoId && Math.sign(x.importo) === Math.sign(m.importo) && norm(suggerisciParola(x.descrizione)) === chiave)
      .sort((a, b) => dataContabile(b).localeCompare(dataContabile(a)))[0] || null;
  }

  // ---------- percorso iniziale ----------
  function passiAvvio(stato) {
    const conMov = new Set(stato.movimenti.map((m) => m.contoId));
    const daImportare = stato.conti.filter((c) => c.tipo !== 'cassa' && !conMov.has(c.id));
    const daFare = stato.movimenti.filter((m) => !m.voceId).length;
    const daVerificare = stato.conti.filter((c) => (c.tipo === 'banca' || c.tipo === 'pagamenti') && !verificaTorna(stato, c));
    const importati = stato.movimenti.length > 0;
    return [
      { id: 'conti', nome: 'Aggiungi i conti', fatto: stato.conti.length > 0 },
      { id: 'importa', nome: 'Importa i movimenti', fatto: stato.conti.length > 0 && importati && !daImportare.length, manca: importati ? daImportare.map((c) => c.nome) : [] },
      { id: 'classifica', nome: 'Classifica', fatto: importati && daFare === 0 },
      { id: 'verifica', nome: 'Verifica il saldo', fatto: importati && !daVerificare.length, manca: importati ? daVerificare.map((c) => c.nome) : [] },
    ];
  }
  /* Il promemoria compare se c'è qualcosa da perdere: mai fatto un backup, nuova importazione,
     oppure altre modifiche e almeno un giorno dall'ultimo. "Più tardi" lo rimanda di un giorno. */
  function serveBackup(stato, adesso = Date.now()) {
    if (!stato.movimenti.length) return false;
    if (stato.backupRimandato && adesso < Date.parse(stato.backupRimandato)) return false;
    if (!stato.ultimoBackup || stato.importatoDopoBackup) return true;
    return !!stato.daSalvare && adesso - Date.parse(stato.ultimoBackup) >= 86400000;
  }
  function verificaTorna(stato, conto) {
    const ver = conto.verifiche && conto.verifiche[conto.verifiche.length - 1];
    if (!ver) return false;
    return round2(saldi(stato, ver.data).find((x) => x.conto.id === conto.id).saldo - ver.saldo) === 0;
  }

  // ---------- calcoli ----------
  const dataContabile = (m) => m.dataCassa || m.data;

  /* Una voce con contoCollegatoId (es. "Addebito carta Nexi") registrata su un conto
     produce il movimento opposto sul conto collegato: l'addebito in banca rimborsa la carta. */
  function movimentiEffettivi(stato) {
    const voci = new Map(stato.voci.map((v) => [v.id, v]));
    const out = stato.movimenti.map((m) => ({ ...m, dataC: dataContabile(m) }));
    stato.movimenti.forEach((m) => {
      quote(m).forEach((q, i) => {
        const v = voci.get(q.voceId);
        if (v && v.contoCollegatoId && v.contoCollegatoId !== m.contoId) {
          out.push({ id: m.id + '~' + (i || ''), contoId: v.contoCollegatoId, data: m.data, dataC: dataContabile(m), importo: -q.importo, descrizione: 'Rimborso da ' + m.descrizione, voceId: q.voceId, specchio: true });
        }
      });
    });
    return out;
  }

  function saldi(stato, alGiorno) {
    const eff = movimentiEffettivi(stato);
    return stato.conti.map((c) => {
      let s = Number(c.saldoIniziale) || 0;
      eff.forEach((m) => {
        if (m.contoId !== c.id) return;
        if (c.dataSaldoIniziale && m.dataC < c.dataSaldoIniziale) return;
        if (alGiorno && m.dataC > alGiorno) return;
        s += m.importo;
      });
      return { conto: c, saldo: round2(s) };
    });
  }

  function riepilogoAnno(stato, anno) {
    const voci = new Map(stato.voci.map((v) => [v.id, v]));
    const perVoce = new Map();
    const tot = { entrate: 0, uscite: 0, nonClassificateEntrate: 0, nonClassificateUscite: 0, giroconti: 0 };
    const mesi = Array.from({ length: 12 }, () => ({ entrate: 0, uscite: 0 }));
    let daClassificare = 0;
    stato.movimenti.forEach((m) => {
      const d = dataContabile(m);
      if (!d || d.slice(0, 4) !== String(anno)) return;
      const mese = Number(d.slice(5, 7)) - 1;
      quote(m).forEach((q) => {
        const v = voci.get(q.voceId);
        if (!v) {
          daClassificare++;
          if (q.importo > 0) { tot.nonClassificateEntrate += q.importo; mesi[mese].entrate += q.importo; }
          else { tot.nonClassificateUscite += -q.importo; mesi[mese].uscite += -q.importo; }
          return;
        }
        if (v.tipo === 'giroconto') { tot.giroconti += q.importo; return; }
        // la riga è della voce madre, che comprende le sue sottovoci; il dettaglio sta in r.sotto
        const nuova = (x) => ({ voce: x, totale: 0, mesi: Array(12).fill(0), n: 0 });
        const madre = voci.get(v.madre) || v;
        if (!perVoce.has(madre.id)) perVoce.set(madre.id, { ...nuova(madre), dettaglio: new Map() });
        const r = perVoce.get(madre.id);
        if (!r.dettaglio.has(v.id)) r.dettaglio.set(v.id, nuova(v));
        const d = r.dettaglio.get(v.id);
        const valore = v.tipo === 'uscita' ? -q.importo : q.importo; // le uscite si mostrano in positivo
        [r, d].forEach((x) => { x.totale += valore; x.mesi[mese] += valore; x.n++; });
        if (v.tipo === 'entrata') { tot.entrate += valore; mesi[mese].entrate += valore; }
        else { tot.uscite += valore; mesi[mese].uscite += valore; }
      });
    });
    const ordine = new Map(stato.voci.map((v, i) => [v.id, i]));
    const chiudi = (elenco) => elenco.map((r) => ({ ...r, totale: round2(r.totale), mesi: r.mesi.map(round2) })).sort((a, b) => ordine.get(a.voce.id) - ordine.get(b.voce.id));
    // sotto: vuoto se la voce non usa sottovoci; la riga con la voce madre stessa è "senza sottovoce", in fondo
    const righe = chiudi([...perVoce.values()]).map(({ dettaglio, ...r }) => {
      const sotto = chiudi([...dettaglio.values()]);
      return { ...r, sotto: sotto.some((x) => x.voce.madre) ? [...sotto.filter((x) => x.voce.madre), ...sotto.filter((x) => !x.voce.madre)] : [] };
    });
    Object.keys(tot).forEach((k) => (tot[k] = round2(tot[k])));
    tot.entrateTotali = round2(tot.entrate + tot.nonClassificateEntrate);
    tot.usciteTotali = round2(tot.uscite + tot.nonClassificateUscite);
    tot.risultato = round2(tot.entrateTotali - tot.usciteTotali);
    return { righe, totali: tot, mesi: mesi.map((x) => ({ entrate: round2(x.entrate), uscite: round2(x.uscite) })), daClassificare };
  }

  function anniPresenti(stato) {
    const s = new Set(stato.movimenti.map((m) => dataContabile(m).slice(0, 4)));
    return [...s].sort();
  }

  // ---------- sottovoci ----------
  /* Una sottovoce è una voce con "madre": tipo e gruppo sono quelli della madre, e nei totali
     confluisce nella madre. Regole, fatture, buste e divisioni la usano come una voce qualsiasi.
     In stato.voci sta subito dopo la madre. C'è un solo livello. */
  const madreDi = (stato, id) => { const v = stato.voci.find((x) => x.id === id); return (v && v.madre) || null; };
  const sottovoci = (stato, id) => stato.voci.filter((v) => v.madre === id);
  function nomeVoce(stato, v) {
    const m = v.madre && stato.voci.find((x) => x.id === v.madre);
    return `${v.codice} ${m ? m.nome + ' › ' : ''}${v.nome}`;
  }
  // voce del conto economico, art. 2425 del codice civile: la sottovoce eredita quella della madre
  const bilancio = (stato, v) => v.cc || (v.madre && (stato.voci.find((x) => x.id === v.madre) || {}).cc) || '';
  function aggiungiSottovoce(stato, madreId, nome, cc) {
    const madre = stato.voci.find((v) => v.id === madreId), gia = sottovoci(stato, madreId);
    if (!madre || madre.madre || madre.tipo === 'giroconto') return null;
    let n = gia.length + 1;
    while (stato.voci.some((v) => v.codice === `${madre.codice}.${n}`)) n++;
    const v = { id: uid(), codice: `${madre.codice}.${n}`, nome, tipo: madre.tipo, gruppo: madre.gruppo, madre: madre.id, ...(cc ? { cc } : {}) };
    stato.voci.splice(stato.voci.indexOf(gia[gia.length - 1] || madre) + 1, 0, v);
    return v;
  }
  /* Toglie una voce. Tutto quello che stava in una sottovoce torna nella madre. */
  function togliVoce(stato, id) {
    const madre = madreDi(stato, id), via = new Set([id, ...sottovoci(stato, id).map((v) => v.id)]);
    const sposta = (x) => { if (via.has(x.voceId)) x.voceId = madre; };
    stato.movimenti.forEach((m) => { if (m.parti) m.parti.forEach(sposta); else sposta(m); });
    [...(stato.fatture || []), ...(stato.buste || [])].forEach(sposta);
    stato.regole = stato.regole.filter((r) => !via.has(r.voceId) || (madre && !r.dentro));
    stato.regole.forEach(sposta);
    stato.voci = stato.voci.filter((v) => !via.has(v.id));
  }
  const INCASSI_BANCO = 'Incassi al banco (corrispettivi)';
  const PERSONALE_ETS = ['Stipendi netti', 'Collaboratori (co.co.co. e occasionali)', 'Ritenute', 'Contributi INPS', 'INAIL', 'TFR', 'Rimborsi spese'];
  const SERVIZI_ETS = ['Docenti e professionisti', 'Commercialista e consulenti', 'Software e servizi online', 'Pubblicità e promozione', 'Utenze e telefono', 'Assicurazioni', 'Viaggi, vitto e alloggio', 'Commissioni di incasso', 'Diritti d\'autore'];
  const AFFITTI_ETS = ['Sede', 'Sale e spazi per le attività', 'Attrezzature', 'Licenze'];
  const MATERIALI_ETS = ['Materiali per le attività', 'Cancelleria', 'Libri e pubblicazioni', 'Attrezzature di poco valore'];
  const PRESTAZIONI_ETS = ['Corsi', 'Ritiri e residenziali', 'Incontri ed eventi', 'Libri e materiali'];
  const USCITE_ETS = ['IVA', 'Imposte e tasse', 'Quote ad altri enti', 'Donazioni ad altri enti'];
  /* Sottovoci pronte, per codice della voce. Per le imprese "nome|voce" indica la voce dell'art. 2425,
     se è diversa da quella della madre (BILANCIO). "-" vuol dire che non passa dal conto economico. */
  const SOTTOVOCI = {
    ets: {
      'E-A1': ['Quote annuali', 'Quote mensili o in abbonamento'], 'E-A3': PRESTAZIONI_ETS, 'E-A4': ['Donazioni singole', 'Donazioni ricorrenti'], 'E-A7': PRESTAZIONI_ETS,
      'U-A1': MATERIALI_ETS, 'U-A2': SERVIZI_ETS, 'U-A3': AFFITTI_ETS, 'U-A4': PERSONALE_ETS, 'U-A5': USCITE_ETS,
      'U-D1': ['Canoni e commissioni', 'Interessi passivi', 'Imposta di bollo'],
      'U-E1': MATERIALI_ETS, 'U-E2': SERVIZI_ETS, 'U-E3': AFFITTI_ETS, 'U-E4': PERSONALE_ETS, 'U-E5': USCITE_ETS,
    },
    impresa: {
      R1: ['Vendita di prodotti', 'Servizi e consulenze', 'Canoni e abbonamenti', 'Formazione', INCASSI_BANCO],
      R2: ['Contributi pubblici', 'Progetti europei', 'Contributi privati'],
      R3: ['Interessi attivi|C16', 'Rimborsi e indennizzi', 'Affitti attivi'],
      C1: ['Merci da rivendere', 'Materie prime e componenti', 'Materiale di consumo e cancelleria'],
      C2: ['Collaboratori e professionisti', 'Lavorazioni esterne', 'Compensi agli amministratori', 'Trasporti e spedizioni', 'Manutenzioni', 'Assicurazioni', 'Formazione', 'Prestazioni occasionali', 'Diritti d\'autore'],
      C3: ['Commercialista', 'Consulente del lavoro', 'Legale e notaio', 'Consulenza tecnica'],
      C4: ['Affitto|B8', 'Luce, acqua e gas|B7', 'Telefono e internet|B7', 'Spese condominiali e pulizie|B7'],
      C5: ['Gestionali e contabilità', 'Servizi cloud e licenze', 'Sito e domini'],
      C6: ['Pubblicità online', 'Fiere ed eventi', 'Grafica, stampa e omaggi'],
      C7: ['Treni, aerei e taxi', 'Alberghi e ristoranti', 'Auto e carburante'],
      P1: ['Stipendi netti', 'TFR liquidato|B9c', 'Rimborsi spese|B7'],
      P2: ['Ritenute sui dipendenti|B9a', 'Contributi INPS|B9b', 'INAIL|B9b', 'Ritenute sui professionisti|B7'],
      T2: ['IRES', 'IRAP', 'Altre imposte e tasse|B14'],
      B1: ['Canoni e commissioni', 'Commissioni di incasso', 'Interessi passivi|C17', 'Imposta di bollo|B14'],
      F2: ['Quota capitale|-', 'Interessi|C17'],
      C9: ['Multe e sanzioni', 'Donazioni', 'Quote associative'],
    },
  };
  const BILANCIO = { R1: 'A1', R2: 'A5', R3: 'A5', F1: '-', F3: '-', F4: '-', C1: 'B6', C2: 'B7', C3: 'B7', C5: 'B7/B8', C6: 'B7', C7: 'B7', P1: 'B9a', P3: 'B7', T1: '-', T2: '20', B1: 'B7', C9: 'B14' };
  const modelloDi = (stato) => (stato.voci.some((v) => v.codice === 'E-A1') ? 'ets' : stato.voci.some((v) => v.codice === 'R1') ? 'impresa' : null);
  /* Aggiunge le sottovoci pronte alle voci rimaste come nel modello: quelle rinominate non si toccano. */
  function aggiungiSottovociPronte(stato) {
    const modello = modelloDi(stato);
    let n = 0;
    if (modello) MODELLI[modello].voci.forEach((x) => {
      const voce = stato.voci.find((v) => v.codice === x.codice && v.nome === x.nome && !v.madre);
      if (!voce) return;
      if (modello === 'impresa' && BILANCIO[x.codice] && !voce.cc) voce.cc = BILANCIO[x.codice];
      (SOTTOVOCI[modello][x.codice] || []).forEach((t) => {
        const [nome, cc] = t.split('|');
        if (!sottovoci(stato, voce.id).some((v) => norm(v.nome) === norm(nome))) { aggiungiSottovoce(stato, voce.id, nome, cc); n++; }
      });
    });
    stato.sottovociPronte = true;
    return n;
  }

  /* Voci per soci e amministratori, arrivate con la 0.12.0: gli archivi di prima le aggiungono con un pulsante.
     Quelle che chi usa l'app si è già fatto, anche come sottovoci, non si ripetono. */
  const VOCI_SOCIETA = { F3: /capitale sociale|aumento (di |del )?capitale|(soci|socio)\b.*\bcapitale|capitale\b.*\b(soci|socio)\b/, F4: /dividend|utili (ai|dei) soci/, P3: /fine mandato|\btfm\b/ };
  const vociSocietaMancanti = (stato) => MODELLI.impresa.voci.filter((x) => VOCI_SOCIETA[x.codice] && !stato.voci.some((y) => VOCI_SOCIETA[x.codice].test(norm(y.nome))));
  function aggiungiVociSocieta(stato) {
    const nuove = vociSocietaMancanti(stato);
    nuove.forEach((x) => {
      let codice = x.codice, n = Number(codice.slice(1));
      while (stato.voci.some((y) => y.codice === codice)) codice = codice[0] + ++n;
      const posto = stato.voci.map((y) => y.gruppo).lastIndexOf(x.gruppo);
      stato.voci.splice(posto < 0 ? stato.voci.length : posto + 1, 0, { id: uid(), ...x, codice, cc: BILANCIO[x.codice] });
    });
    return nuove.length;
  }

  // ---------- modelli di voci ----------
  const v = (codice, nome, tipo, gruppo) => ({ codice, nome, tipo, gruppo });
  const MODELLI = {
    ets: {
      nome: 'Ente del Terzo settore - rendiconto per cassa (Modello D)',
      voci: [
        v('E-A1', 'Quote associative e apporti dei fondatori', 'entrata', 'A) Attività di interesse generale'),
        v('E-A2', 'Entrate dagli associati per attività mutuali', 'entrata', 'A) Attività di interesse generale'),
        v('E-A3', 'Prestazioni e cessioni ad associati e fondatori', 'entrata', 'A) Attività di interesse generale'),
        v('E-A4', 'Erogazioni liberali', 'entrata', 'A) Attività di interesse generale'),
        v('E-A5', 'Entrate del 5 per mille', 'entrata', 'A) Attività di interesse generale'),
        v('E-A6', 'Contributi da soggetti privati', 'entrata', 'A) Attività di interesse generale'),
        v('E-A7', 'Prestazioni e cessioni a terzi', 'entrata', 'A) Attività di interesse generale'),
        v('E-A8', 'Contributi da enti pubblici', 'entrata', 'A) Attività di interesse generale'),
        v('E-A9', 'Entrate da contratti con enti pubblici', 'entrata', 'A) Attività di interesse generale'),
        v('E-A10', 'Altre entrate', 'entrata', 'A) Attività di interesse generale'),
        v('E-B', 'Entrate da attività diverse', 'entrata', 'B) Attività diverse'),
        v('E-C', 'Entrate da raccolta fondi', 'entrata', 'C) Raccolta fondi'),
        v('E-D1', 'Da rapporti bancari', 'entrata', 'D) Attività finanziarie e patrimoniali'),
        v('E-D5', 'Altre entrate finanziarie e patrimoniali', 'entrata', 'D) Attività finanziarie e patrimoniali'),
        v('E-E', 'Entrate di supporto generale', 'entrata', 'E) Supporto generale'),
        v('U-A1', 'Materie prime, sussidiarie, di consumo e merci', 'uscita', 'A) Attività di interesse generale'),
        v('U-A2', 'Servizi', 'uscita', 'A) Attività di interesse generale'),
        v('U-A3', 'Godimento beni di terzi', 'uscita', 'A) Attività di interesse generale'),
        v('U-A4', 'Personale', 'uscita', 'A) Attività di interesse generale'),
        v('U-A5', 'Uscite diverse di gestione', 'uscita', 'A) Attività di interesse generale'),
        v('U-B', 'Uscite da attività diverse', 'uscita', 'B) Attività diverse'),
        v('U-C', 'Uscite da raccolta fondi', 'uscita', 'C) Raccolta fondi'),
        v('U-D1', 'Su rapporti bancari', 'uscita', 'D) Attività finanziarie e patrimoniali'),
        v('U-D5', 'Altre uscite finanziarie e patrimoniali', 'uscita', 'D) Attività finanziarie e patrimoniali'),
        v('U-E1', 'Materie prime, sussidiarie, di consumo e merci', 'uscita', 'E) Supporto generale'),
        v('U-E2', 'Servizi', 'uscita', 'E) Supporto generale'),
        v('U-E3', 'Godimento beni di terzi', 'uscita', 'E) Supporto generale'),
        v('U-E4', 'Personale', 'uscita', 'E) Supporto generale'),
        v('U-E5', 'Altre uscite', 'uscita', 'E) Supporto generale'),
        v('G', 'Giroconto tra conti propri', 'giroconto', 'Movimenti interni'),
      ],
    },
    impresa: {
      nome: 'Piccola impresa - voci essenziali',
      voci: [
        v('R1', 'Vendite e prestazioni', 'entrata', 'Ricavi'),
        v('R2', 'Contributi e finanziamenti a fondo perduto', 'entrata', 'Ricavi'),
        v('R3', 'Altre entrate', 'entrata', 'Ricavi'),
        v('F1', 'Finanziamenti ricevuti', 'entrata', 'Movimenti finanziari'),
        v('F3', 'Versamenti dei soci in capitale', 'entrata', 'Movimenti finanziari'),
        v('C1', 'Acquisti di merci e materiali', 'uscita', 'Costi'),
        v('C2', 'Servizi e collaborazioni', 'uscita', 'Costi'),
        v('C3', 'Consulenti (commercialista, lavoro, legale)', 'uscita', 'Costi'),
        v('C4', 'Affitto e utenze', 'uscita', 'Costi'),
        v('C5', 'Software e abbonamenti', 'uscita', 'Costi'),
        v('C6', 'Pubblicità e promozione', 'uscita', 'Costi'),
        v('C7', 'Viaggi e trasferte', 'uscita', 'Costi'),
        v('P1', 'Stipendi', 'uscita', 'Personale'),
        v('P2', 'Contributi e ritenute (F24)', 'uscita', 'Personale'),
        v('P3', 'Trattamento di fine mandato (TFM)', 'uscita', 'Personale'),
        v('T1', 'IVA', 'uscita', 'Fisco'),
        v('T2', 'Imposte', 'uscita', 'Fisco'),
        v('B1', 'Banca e commissioni', 'uscita', 'Oneri finanziari'),
        v('F2', 'Rate di finanziamenti', 'uscita', 'Movimenti finanziari'),
        v('F4', 'Dividendi ai soci', 'uscita', 'Movimenti finanziari'),
        v('C9', 'Altre uscite', 'uscita', 'Costi'),
        v('G', 'Giroconto tra conti propri', 'giroconto', 'Movimenti interni'),
      ],
    },
  };

  /* Regole già pronte, volutamente poche e prudenti: solo casi in cui il testo non lascia dubbi.
     "inizio" vuol dire che la descrizione deve cominciare così. Gli F24 restano fuori: possono contenere IVA, ritenute e contributi. */
  const BANCA_USCITE = 'canone periodico|canone fisso|canone conto|canone mensile conto|commissioni|commissione bonifico|imposta di bollo|interessi debitori|spese invio estratto|spese tenuta conto';
  const BANCA_ENTRATE = 'interessi creditori|interessi attivi|interessi/competenze|competenze';
  const REGOLE_COMUNI = {
    ets: [
      { testo: BANCA_USCITE, segno: '-', codice: 'U-D1', inizio: true },
      { testo: BANCA_ENTRATE, segno: '+', codice: 'E-D1', inizio: true },
      { testo: 'blocco pagamento|sblocco pagamento', segno: '', codice: 'G', inizio: true },
    ],
    impresa: [
      { testo: BANCA_USCITE, segno: '-', codice: 'B1', inizio: true },
      { testo: BANCA_ENTRATE, segno: '+', codice: 'R3', inizio: true },
      { testo: 'blocco pagamento|sblocco pagamento', segno: '', codice: 'G', inizio: true },
      { testo: 'enel energia|servizio elettrico nazionale|acea energia|acea ato|eni plenitude', segno: '-', codice: 'C4.2' },
      { testo: 'telecom italia|vodafone italia|fastweb|wind tre|iliad italia', segno: '-', codice: 'C4.3' },
      { testo: 'google workspace|microsoft 365|dropbox|adobe systems|zoom.com', segno: '-', codice: 'C5' },
      { testo: 'facebk|google ads|google*ads|linkedin ads', segno: '-', codice: 'C6.1' },
    ],
  };
  function aggiungiRegoleComuni(stato) {
    if (stato.regoleComuni) return 0;
    const cerca = (c) => stato.voci.find((v) => v.codice === c);
    const ha = (c) => cerca(c) || cerca(c.split('.')[0]); // senza la sottovoce vale la madre
    const modello = modelloDi(stato);
    let n = 0;
    (REGOLE_COMUNI[modello] || []).forEach((r) => {
      const voce = ha(r.codice);
      if (voce) { stato.regole.push({ id: uid(), testo: r.testo, contoId: '', segno: r.segno, inizio: !!r.inizio, comune: true, voceId: voce.id }); n++; }
    });
    stato.regoleComuni = true;
    return n;
  }

  function nuovoStato(modello = 'impresa', nomeAzienda = '') {
    const stato = {
      formato: 'mini-gestionale', versione: 1,
      azienda: { nome: nomeAzienda },
      conti: [],
      voci: MODELLI[modello].voci.map((x) => ({ id: uid(), ...x })),
      regole: [],
      movimenti: [],
      importazioni: [],
      fatture: [],
      vociSocieta: true, // già nel modello: chi le toglie non se le vede riproporre
    };
    aggiungiSottovociPronte(stato);
    aggiungiRegoleComuni(stato);
    return stato;
  }
  // "Carta Nexi" in banca compare come "NEXI S.P.A.": conta solo il nome dell'emittente
  const nomeEmittente = (nome) => norm(nome).replace(/\b(carta|carte|di|credito|aziendale|business)\b/g, ' ').replace(/\s+/g, ' ').trim();

  function aggiungiConto(stato, dati) {
    const conto = { id: uid(), nome: dati.nome, tipo: dati.tipo || 'banca', saldoIniziale: Number(dati.saldoIniziale) || 0, dataSaldoIniziale: dati.dataSaldoIniziale || '', verifiche: [], mappatura: null };
    stato.conti.push(conto);
    if (conto.tipo === 'carta') {
      stato.voci.push({ id: uid(), codice: 'G-' + conto.nome.slice(0, 6).toUpperCase(), nome: 'Addebito in banca della carta ' + conto.nome, tipo: 'giroconto', gruppo: 'Movimenti interni', contoCollegatoId: conto.id });
    }
    return conto;
  }

  /* Addebiti della carta non riconosciuti: un'uscita della banca uguale al totale delle spese della carta con quella
     data di addebito (o, se la carta non la indica, del mese prima). Lasciata così, conta le spese due volte.
     Restituisce proposte da confermare: [{ movimento, carta, voceId, spese }]. */
  function addebitiDaRiconoscere(stato) {
    const banche = new Set(stato.conti.filter((c) => c.tipo === 'banca').map((c) => c.id));
    const presi = new Set((stato.fatture || []).concat(stato.buste || []).flatMap((f) => f.movimenti)), no = new Set(stato.addebitiEsclusi || []);
    const giorno = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    const out = [];
    stato.conti.filter((c) => c.tipo === 'carta').forEach((carta) => {
      const voce = stato.voci.find((v) => v.contoCollegatoId === carta.id);
      if (!voce) return;
      const gruppi = new Map();
      stato.movimenti.filter((m) => m.contoId === carta.id).forEach((m) => {
        const k = m.dataCassa || m.data.slice(0, 7), g = gruppi.get(k) || { totale: 0, spese: 0 };
        g.totale = round2(g.totale + m.importo); g.spese++; gruppi.set(k, g);
      });
      gruppi.forEach((g, k) => {
        if (g.totale >= 0) return;
        const fineMese = k.length === 7 ? new Date(Date.UTC(+k.slice(0, 4), +k.slice(5), 0)).toISOString().slice(0, 10) : null;
        const da = fineMese || giorno(k, -5), a = fineMese ? giorno(fineMese, 40) : giorno(k, 5);
        const uguali = stato.movimenti.filter((m) => banche.has(m.contoId) && Math.abs(m.importo - g.totale) < 0.005 && dataContabile(m) >= da && dataContabile(m) <= a);
        if (uguali.some((m) => m.voceId === voce.id)) return; // questo addebito è già a posto
        uguali.filter((m) => m.origine !== 'manuale' && !presi.has(m.id) && !no.has(m.id) && !out.some((x) => x.movimento === m))
          .forEach((movimento) => out.push({ movimento, carta, voceId: voce.id, spese: g.spese }));
      });
    });
    return out;
  }

  // ---------- segni della carta ----------
  /* Molte carte scrivono le spese in positivo: prese così diventerebbero entrate, e il saldo un credito.
     Vero se gli importi sono quasi tutti positivi; sotto i 3 movimenti non si può dire. */
  function speseInPositivo(movimenti) {
    return movimenti.length >= 3 && movimenti.filter((m) => m.importo > 0).length / movimenti.length >= 0.8;
  }
  /* Quanti dei movimenti da importare ci sono già con il segno opposto: importarli li conterebbe due volte. */
  const giaConSegnoOpposto = (stato, contoId, movimenti) => separaDoppioni(stato.movimenti, contoId, movimenti.map((m) => ({ ...m, importo: -m.importo }))).doppioni.length;
  /* Il saldo di una carta è zero o negativo. Per ogni carta in positivo restituisce { conto, saldo, cause }, dove cause contiene
     'segni' (con le importazioni da invertire), 'iniziale', 'ricevuti', 'addebiti'. Un piccolo credito dovuto a un rimborso non si segnala. */
  function cartePositive(stato, alGiorno) {
    const effettivi = movimentiEffettivi(stato);
    return saldi(stato, alGiorno).filter((x) => x.conto.tipo === 'carta' && x.saldo > 0.005).map(({ conto, saldo }) => {
      const suoi = effettivi.filter((m) => m.contoId === conto.id && !(conto.dataSaldoIniziale && m.dataC < conto.dataSaldoIniziale) && !(alGiorno && m.dataC > alGiorno));
      const propri = suoi.filter((m) => !m.specchio), addebiti = suoi.filter((m) => m.specchio && m.importo > 0), positivi = propri.filter((m) => m.importo > 0);
      const importazioni = stato.importazioni.filter((i) => i.contoId === conto.id && speseInPositivo(stato.movimenti.filter((m) => m.importazione === i.id)));
      const vicini = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= 7 * 86400000;
      const ricevuti = positivi.filter((m) => addebiti.some((a) => Math.abs(a.importo - m.importo) < 0.005 && vicini(a.dataC, m.dataC)));
      const cause = [];
      if (importazioni.length) cause.push('segni');
      if (Number(conto.saldoIniziale) > 0) cause.push('iniziale');
      if (!importazioni.length && ricevuti.length) cause.push('ricevuti');
      if (!cause.length && addebiti.length && saldo > positivi.reduce((s, m) => s + m.importo, 0) + 0.005) cause.push('addebiti');
      return { conto, saldo, cause, importazioni, spese: propri.length - positivi.length, addebiti: addebiti.length };
    }).filter((x) => x.cause.length);
  }

  // ---------- cassa contanti ----------
  /* I contanti si scrivono a mano. Versamenti e prelievi invece arrivano dalla banca: la voce collegata
     alla cassa crea da sola il movimento opposto, come per l'addebito di una carta.
     Si può richiamare: ogni banca riceve la regola una volta sola, anche se poi viene tolta. */
  function preparaCassa(stato) {
    const cassa = stato.conti.find((c) => c.tipo === 'cassa');
    if (!cassa) return null;
    let voce = stato.voci.find((v) => v.contoCollegatoId === cassa.id);
    if (!voce) {
      voce = { id: uid(), codice: 'G-CASSA', nome: 'Contanti versati in banca o prelevati', tipo: 'giroconto', gruppo: 'Movimenti interni', contoCollegatoId: cassa.id };
      stato.voci.push(voce);
      const vendite = modelloDi(stato) === 'impresa' && stato.voci.find((v) => v.codice === 'R1' && !v.madre);
      if (vendite && !sottovoci(stato, vendite.id).some((v) => norm(v.nome) === norm(INCASSI_BANCO))) aggiungiSottovoce(stato, vendite.id, INCASSI_BANCO);
    }
    stato.conti.filter((c) => c.tipo === 'banca' && !c.regolaContanti).forEach((c) => {
      stato.regole.push({ id: uid(), testo: 'versamento contant|versamento di contant|versamento in contant|prelievo|prelevamento', contoId: c.id, segno: '', voceId: voce.id });
      c.regolaContanti = true;
    });
    applicaRegole(stato);
    return cassa;
  }
  /* dati: { data, importo positivo, entrata, descrizione, voceId }. Restituisce { movimento } oppure { errore }. */
  function scriviInCassa(stato, contoId, dati) {
    const conto = stato.conti.find((c) => c.id === contoId), importo = round2(dati.importo || 0);
    if (!parseDate(dati.data)) return { errore: 'Scrivi la data.' };
    if (!(importo > 0)) return { errore: 'Scrivi un importo maggiore di zero.' };
    if (conto.dataSaldoIniziale && dati.data < conto.dataSaldoIniziale) return { errore: 'La data viene prima del saldo iniziale della cassa: cambiala, oppure correggi il saldo iniziale nella scheda Conti.' };
    const movimento = { id: uid(), contoId, data: dati.data, importo: dati.entrata ? importo : -importo, descrizione: pulisci(dati.descrizione) || (dati.entrata ? 'Incasso in contanti' : 'Spesa in contanti'), voceId: dati.voceId || null, origine: dati.voceId ? 'manuale' : null, nota: '', aMano: true };
    stato.movimenti.push(movimento);
    if (!movimento.voceId) applicaRegole(stato);
    return { movimento };
  }
  /* Movimenti della cassa in ordine di data, con il saldo dopo ognuno. Nello stesso giorno prima le entrate.
     sottoZero: il primo giorno che chiude con meno di zero, cosa impossibile con i contanti. */
  function registroCassa(stato, contoId) {
    const conto = stato.conti.find((c) => c.id === contoId);
    let saldo = Number(conto.saldoIniziale) || 0, sottoZero = null;
    const righe = movimentiEffettivi(stato).filter((m) => m.contoId === contoId && !(conto.dataSaldoIniziale && m.dataC < conto.dataSaldoIniziale))
      .sort((a, b) => a.dataC.localeCompare(b.dataC) || b.importo - a.importo)
      .map((m) => { saldo = round2(saldo + m.importo); return { ...m, saldo }; });
    righe.forEach((r, i) => { if (!sottoZero && r.saldo < 0 && (!righe[i + 1] || righe[i + 1].dataC !== r.dataC)) sottoZero = { data: r.dataC, saldo: r.saldo }; });
    return { righe, saldo, sottoZero };
  }
  /* Le righe del registro di cassa di un anno, pronte per Excel: dal saldo di apertura ai totali, in ordine di data.
     Un movimento diviso resta su una riga sola, altrimenti il saldo progressivo non si leggerebbe. */
  function elencoCassa(stato, contoId, anno) {
    const conto = stato.conti.find((c) => c.id === contoId), { righe } = registroCassa(stato, contoId);
    const prima = righe.filter((r) => r.dataC.slice(0, 4) < anno), dentro = righe.filter((r) => r.dataC.startsWith(anno));
    const apertura = prima.length ? prima[prima.length - 1].saldo : Number(conto.saldoIniziale) || 0;
    const inizio = conto.dataSaldoIniziale && conto.dataSaldoIniziale > anno + '-01-01' ? conto.dataSaldoIniziale : anno + '-01-01';
    const nome = (id) => { const v = stato.voci.find((x) => x.id === id); return v ? nomeVoce(stato, v) : 'DA CLASSIFICARE'; };
    const somma = (segno) => round2(dentro.reduce((t, r) => t + (r.importo * segno > 0 ? Math.abs(r.importo) : 0), 0));
    return [
      { data: inizio, descrizione: 'Saldo iniziale', voce: '', entrata: null, uscita: null, saldo: apertura, nota: '' },
      ...dentro.map((r) => ({
        data: r.dataC, descrizione: r.specchio ? (r.importo > 0 ? 'Prelievo dalla banca' : 'Versamento in banca') : r.descrizione,
        voce: r.parti ? quote(r).map((q) => `${nome(q.voceId)}: ${Math.abs(q.importo).toFixed(2).replace('.', ',')} €`).join('; ') : nome(r.voceId),
        entrata: r.importo > 0 ? r.importo : null, uscita: r.importo < 0 ? -r.importo : null, saldo: r.saldo, nota: r.nota || '',
      })),
      { data: '', descrizione: 'Totale ' + anno, voce: '', entrata: somma(1), uscita: somma(-1), saldo: dentro.length ? dentro[dentro.length - 1].saldo : apertura, nota: '' },
    ];
  }

  function importa(stato, contoId, movimenti, nomeFile) {
    const { daAggiungere, doppioni } = separaDoppioni(stato.movimenti, contoId, movimenti);
    const impId = uid();
    daAggiungere.forEach((m) => stato.movimenti.push({ id: uid(), contoId, voceId: null, origine: null, nota: '', importazione: impId, ...m }));
    stato.importazioni.push({ id: impId, contoId, file: nomeFile, quando: new Date().toISOString(), aggiunti: daAggiungere.length, doppioni: doppioni.length });
    const classificati = applicaRegole(stato);
    return { aggiunti: daAggiungere.length, doppioni: doppioni.length, classificati };
  }

  const Core = {
    uid, round2, norm, pulisci, parseDate, parseAmount, parseCSV, leggiFile,
    trovaIntestazione, mappaturaAutomatica, costruisciMovimenti, separaDoppioni, sospettiDoppioni, doppioniPresenti, nonDoppioni, togliMovimento, giaTolti, dimenticaTolti,
    madreDi, sottovoci, nomeVoce, bilancio, aggiungiSottovoce, togliVoce, aggiungiSottovociPronte, vociSocietaMancanti, aggiungiVociSocieta, modelloDi, aggiungiRegola, cambiaVoceRegola,
    addebitiDaRiconoscere, speseInPositivo, giaConSegnoOpposto, cartePositive, preparaCassa, scriviInCassa, registroCassa, elencoCassa,
    regolaVale, applicaRegole, suggerisciParola, testoGenerico, versoOpposto, movimentiEffettivi, saldi, riepilogoAnno,
    VOCE_DIVISA, quote, calcolaParti, dividi, unisci, divisioneSimile,
    gruppiDaClassificare, classificaGruppo, annullaGruppo, gruppoDaElenco, sembraPayPal, passiAvvio, serveBackup, aggiungiRegoleComuni, nomeEmittente,
    anniPresenti, dataContabile, MODELLI, nuovoStato, aggiungiConto, importa,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  else root.Core = Core;
})(typeof window !== 'undefined' ? window : globalThis);
