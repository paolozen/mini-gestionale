/* Mini gestionale - buste paga, senza interfaccia e senza AI.
   Il PDF si legge sul computer: PDF.js dà ogni scritta con la sua posizione, qui si cercano
   le etichette del modello e il numero nella casella sotto. Le somme della busta fanno da controllo.
   Un modello nuovo si aggiunge in MODELLI: { id, nome, riconosce(scritte), leggi(scritte) }. */
(function (root) {
  'use strict';
  const C = root.Core || (typeof require !== 'undefined' ? require('./core.js') : null);
  const F = root.Fatture || (typeof require !== 'undefined' ? require('./fatture.js') : null);
  const round2 = (n) => Math.round(n * 100) / 100;
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

  // ---------- scritte e caselle ----------
  // scritta: { s: testo, x, y (dal basso), w: larghezza, h: altezza, ruotata }
  const NUMERO = /^-?\d{1,3}(\.?\d{3})*,\d+-?$/;
  function numero(s) { // "1.234,56" e "61,81-", con il meno in fondo
    if (!NUMERO.test(s)) return null;
    const n = Number(s.replace(/-/g, '').replace(/\./g, '').replace(',', '.'));
    return s.includes('-') ? -n : n;
  }
  const destra = (i) => i.x + i.w;
  const etichetta = (i) => i.h < 5.5 && /[A-Z]{2}/.test(i.s);
  /* Le scritte nella casella sotto un'etichetta. La casella finisce dove comincia l'etichetta accanto.
     Se l'etichetta compare più volte, quale = 0 è la più in alto. */
  function casella(scritte, nome, quale = 0) {
    const e = scritte.filter((i) => i.s === nome && !i.ruotata).sort((a, b) => b.y - a.y)[quale];
    if (!e) return null;
    const fine = Math.min(...scritte.filter((i) => i !== e && !i.ruotata && etichetta(i) && Math.abs(i.y - e.y) <= 1 && i.x > e.x).map((i) => i.x), Infinity);
    return scritte.filter((i) => !i.ruotata && i.h > 5.5 && i.y < e.y - 3 && i.y > e.y - 14.5 && i.x > e.x - 3 && destra(i) <= fine + 1).sort((a, b) => a.x - b.x);
  }
  const testoIn = (scritte, nome) => (casella(scritte, nome) || []).map((i) => i.s).join(' ').trim();
  function importoIn(scritte, nome, quale) {
    const n = (casella(scritte, nome, quale) || []).map((i) => numero(i.s)).filter((x) => x != null);
    return n.length ? n[n.length - 1] : null;
  }

  // ---------- modello JOB di Sistemi ----------
  function leggiJob(scritte) {
    const mensilita = testoIn(scritte, 'MESE DI RETRIBUZIONE');
    const m = mensilita.toLowerCase().match(new RegExp(`(${MESI.join('|')})\\D*(20\\d\\d)`));
    const pos = (s) => scritte.find((i) => i.s === s && !i.ruotata);
    const piva = pos('P.IVA:'), cf = pos('C.F.:');
    const accanto = (e) => { const v = e && scritte.filter((i) => i !== e && Math.abs(i.y - e.y) < 3 && i.x > e.x && i.x < e.x + 40).sort((a, b) => a.x - b.x)[0]; return v ? v.s : ''; };
    // righe del corpo: la colonna si riconosce dal bordo destro del numero
    const testata = pos('VOCE'), tratt = pos('TRATTENUTE'), comp = pos('COMPETENZE'), fine = pos('DESCRIZIONE CONTRIBUTO'), colN = scritte.find((i) => i.s === 'N' && testata && Math.abs(i.y - testata.y) < 5);
    const righe = [];
    if (testata && tratt && comp && fine) {
      const corpo = scritte.filter((i) => !i.ruotata && i.y < testata.y - 6 && i.y > fine.y + 5);
      corpo.filter((i) => /^\d{1,4}$/.test(i.s) && destra(i) < pos('DESCRIZIONE').x).forEach((codice) => {
        const riga = corpo.filter((i) => i !== codice && Math.abs(i.y - codice.y) < 2);
        const imp = riga.filter((i) => numero(i.s) != null && i.x > tratt.x - 25 && destra(i) < comp.x + 52);
        const descrizione = riga.filter((i) => i.x < pos('DESCRIZIONE').x + 170 && numero(i.s) == null).sort((a, b) => a.x - b.x)[0];
        const nelNetto = !colN || riga.some((i) => i.s === '*' && Math.abs(i.x - colN.x) < 5);
        imp.forEach((i) => righe.push({ codice: codice.s, descrizione: descrizione ? descrizione.s : '', tipo: destra(i) < comp.x ? 'trattenuta' : 'competenza', importo: numero(i.s), nelNetto }));
      });
    }
    return {
      azienda: { piva: accanto(piva), cf: accanto(cf) },
      nome: testoIn(scritte, 'COGNOME E NOME'), cf: testoIn(scritte, 'CODICE FISCALE'), mensilita, mese: m ? `${m[2]}-${String(MESI.indexOf(m[1]) + 1).padStart(2, '0')}` : '',
      righe,
      contributi: importoIn(scritte, 'TOTALE CONTRIBUTI'), irpef: importoIn(scritte, 'IRPEF + IMP. SOST.'),
      tfrMese: importoIn(scritte, 'TFR MESE'), tfrAnno: importoIn(scritte, 'TFR ANNUO PROGR.'), tfrPrima: importoIn(scritte, 'F.DO TFR 31/12 AP'),
      tfrAnticipi: importoIn(scritte, 'ANTICIPAZIONI ANNO'), tfrFondo: importoIn(scritte, 'TFR SPETTANTE AZIENDA'), tfrPensione: importoIn(scritte, 'TFR A F.DO PENSIONE'),
      competenze: importoIn(scritte, 'TOTALE COMPETENZE'), trattenute: importoIn(scritte, 'TOTALE TRATTENUTE'),
      arrPrima: importoIn(scritte, 'ARR. PRECED.'), arrOra: importoIn(scritte, 'ARR. ATTUALE'), netto: importoIn(scritte, 'NETTO IN BUSTA'),
    };
  }
  const MODELLI = [{
    id: 'sistemi-job', nome: 'JOB di Sistemi',
    riconosce: (scritte) => scritte.some((i) => /^JOB\b.*Sistemi/i.test(i.s)) && ['MESE DI RETRIBUZIONE', 'TOTALE COMPETENZE', 'NETTO IN BUSTA'].every((e) => scritte.some((i) => i.s === e)),
    leggi: leggiJob,
  }];

  // ---------- dalla lettura alla busta ----------
  const somma = (righe, f) => round2(righe.filter(f).reduce((t, r) => t + r.importo, 0));
  const ADDIZIONALE = /addiz/i, RIMBORSO = /rimborso|rimb\./i;
  /* Restano i totali: le singole righe possono dire cose private (malattia, sindacato, pignoramenti)
     e servono solo per i controlli. */
  function daLettura(l, file) {
    const fuori = l.righe.filter((r) => r.nelNetto && r.tipo === 'trattenuta');
    const b = {
      nome: l.nome, cf: l.cf, mese: l.mese, mensilita: l.mensilita, competenze: l.competenze, rimborsi: somma(l.righe, (r) => r.nelNetto && r.tipo === 'competenza' && RIMBORSO.test(r.descrizione)),
      contributi: l.contributi || 0, irpef: l.irpef || 0, addizionali: somma(fuori, (r) => ADDIZIONALE.test(r.descrizione)), altre: somma(fuori, (r) => !ADDIZIONALE.test(r.descrizione)),
      arrotondamento: round2((l.arrOra || 0) - (l.arrPrima || 0)), netto: l.netto, tfrMese: l.tfrMese || 0, tfrFondo: l.tfrFondo, contributiAzienda: null, file, origine: 'pdf',
    };
    const problemi = controlla(b);
    const uguale = (a, c) => Math.abs(a - c) < 0.015;
    if (l.trattenute != null && !uguale(l.trattenute, trattenute(b))) problemi.push(`Le trattenute lette fanno ${soldi(trattenute(b))}, la busta dice ${soldi(l.trattenute)}.`);
    const comp = somma(l.righe, (r) => r.nelNetto && r.tipo === 'competenza');
    if (l.competenze != null && !uguale(l.competenze, comp)) problemi.push(`Le competenze lette fanno ${soldi(comp)}, la busta dice ${soldi(l.competenze)}.`);
    if (l.tfrFondo != null && !uguale(l.tfrFondo, (l.tfrPrima || 0) + (l.tfrAnno || 0) - (l.tfrAnticipi || 0))) problemi.push('Il fondo TFR non è la somma di anni precedenti e anno in corso.');
    return { busta: b, problemi, azienda: l.azienda };
  }
  const soldi = (n) => (n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }) + ' €';
  const trattenute = (b) => round2((b.contributi || 0) + (b.irpef || 0) + (b.addizionali || 0) + (b.altre || 0));
  function controlla(b) {
    const p = [];
    if (!b.nome) p.push('Manca il nome.');
    if (!/^\d{4}-\d{2}$/.test(b.mese || '')) p.push('Manca il mese.');
    if (b.netto == null) p.push('Manca il netto.');
    if (b.competenze == null) p.push('Manca il totale delle competenze.');
    if (b.netto != null && b.competenze != null) {
      const atteso = round2(b.competenze - trattenute(b) + (b.arrotondamento || 0));
      if (Math.abs(atteso - b.netto) >= 0.015) p.push(`Competenze meno trattenute fa ${soldi(atteso)}, ma il netto è ${soldi(b.netto)}.`);
    }
    return p;
  }
  /* pagine: [[scritte]]. Ogni pagina con un netto è una busta; una pagina dello stesso dipendente
     senza netto è la prima parte della busta che segue. */
  function leggiPagine(pagine, file) {
    const buste = [], errori = []; let sospese = [];
    pagine.forEach((scritte, i) => {
      if (scritte.length < 10) { errori.push(`pagina ${i + 1}: non contiene testo, probabilmente è una scansione`); return; }
      const modello = MODELLI.find((m) => m.riconosce(scritte));
      if (!modello) { errori.push(`pagina ${i + 1}: modello di busta paga non riconosciuto`); return; }
      const l = modello.leggi(scritte);
      if (l.netto == null) { sospese.push({ l, n: i + 1 }); return; }
      const prima = sospese.filter((s) => s.l.cf === l.cf && s.l.mensilita === l.mensilita);
      sospese = sospese.filter((s) => !prima.includes(s));
      l.righe = prima.flatMap((s) => s.l.righe).concat(l.righe);
      buste.push(daLettura(l, file));
    });
    sospese.forEach((s) => errori.push(`pagina ${s.n}: non trovo il netto`));
    return { buste, errori };
  }
  let caricamento = null;
  function lettore() { // PDF.js pesa 1,5 MB: si carica solo quando serve
    if (root.LettorePDF) return Promise.resolve(root.LettorePDF);
    caricamento = caricamento || new Promise((ok, ko) => {
      const s = root.document.createElement('script'); s.src = 'vendor/pdf.lettore.min.js';
      s.onload = () => ok(root.LettorePDF); s.onerror = () => { caricamento = null; s.remove(); ko(new Error('manca il file vendor/pdf.lettore.min.js')); };
      root.document.head.append(s);
    });
    return caricamento;
  }
  async function pagineDaPDF(byte, L) {
    const compito = (L || await lettore()).getDocument({ data: byte, isEvalSupported: false, useWorkerFetch: false, disableFontFace: true, verbosity: 0 });
    let doc;
    try { doc = await compito.promise; }
    catch (e) { throw new Error(e.name === 'PasswordException' ? 'il PDF è protetto da password' : 'non è un PDF leggibile'); }
    try {
      const pagine = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const t = await (await doc.getPage(n)).getTextContent();
        pagine.push(t.items.filter((i) => i.str && i.str.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], w: i.width, h: i.height, ruotata: Math.abs(i.transform[1]) > 0.01 })));
      }
      return pagine;
    } finally { compito.destroy(); }
  }
  const leggiPDF = async (byte, file) => leggiPagine(await pagineDaPDF(byte), file);

  // ---------- registro ----------
  const chiave = (b) => [(b.cf || b.nome).toLowerCase().replace(/\s+/g, ' ').trim(), b.mese, (b.mensilita || nomeMese(b.mese)).toLowerCase()].join('|');
  const nomeMese = (mese) => (mese ? `${MESI[Number(mese.slice(5)) - 1]} ${mese.slice(0, 4)}` : '');
  const giaPresente = (stato, b) => (stato.buste || []).some((x) => x.id !== b.id && chiave(x) === chiave(b));
  /* Ha anche i campi che usano gli abbinamenti delle fatture: una busta è una cosa da pagare. */
  function completa(b) {
    return { id: uid(), movimenti: [], voceId: null, ...b, mensilita: b.mensilita || nomeMese(b.mese), direzione: 'ricevuta', tipoDoc: 'TD01', numero: 'busta paga ' + nomeMese(b.mese), controparte: b.nome, daPagare: b.netto, data: b.mese + '-15' };
  }
  function voceSuggerita(stato, b) {
    const prec = (stato.buste || []).filter((x) => x.voceId && (b.cf ? x.cf === b.cf : x.nome === b.nome)).sort((x, y) => y.mese.localeCompare(x.mese))[0];
    if (prec) return prec.voceId;
    const v = stato.voci.filter((x) => x.tipo === 'uscita' && /^stipendi/i.test(x.nome));
    const sotto = v.filter((x) => x.madre), scelte = sotto.length ? sotto : v; // la sottovoce "Stipendi netti" è più precisa della voce
    return scelte.length === 1 ? scelte[0].id : null; // negli enti ci sono più voci "Personale": decide chi usa l'app
  }
  function aggiungi(stato, buste) {
    stato.buste = stato.buste || [];
    const esito = { aggiunte: 0, doppioni: 0 };
    buste.forEach((b) => {
      if (giaPresente(stato, b)) { esito.doppioni++; return; }
      const nuova = completa(b); nuova.voceId = b.voceId || voceSuggerita(stato, nuova);
      stato.buste.push(nuova); esito.aggiunte++;
    });
    return esito;
  }
  function togli(stato, b) {
    [...b.movimenti].forEach((id) => F.separa(stato, b, id));
    stato.buste = stato.buste.filter((x) => x.id !== b.id);
  }
  /* Bonifico atteso tra metà mese e circa il 20 del mese dopo: con lo stesso netto ogni mese,
     una finestra più larga prenderebbe lo stipendio sbagliato. */
  const candidati = (stato, b) => F.candidati(stato, b).filter((c) => c.dist >= 0 && c.dist <= 36);
  function abbinaAutomatico(stato) {
    const scelte = [];
    (stato.buste || []).filter((b) => !b.movimenti.length).forEach((b) => {
      const c = candidati(stato, b), conNome = c.filter((x) => x.nome);
      const scelto = conNome.length === 1 ? conNome[0] : (c.length === 1 ? c[0] : null);
      if (scelto) scelte.push([b, scelto.m.id]);
    });
    const buone = scelte.filter(([, m]) => scelte.filter(([, x]) => x === m).length === 1);
    buone.forEach(([b, m]) => F.abbina(stato, b, m));
    return buone.length;
  }
  /* Costo noto: competenze più TFR maturato più contributi dell'azienda, se scritti. I rimborsi spese non sono paga. */
  const costo = (b) => round2(b.competenze - (b.rimborsi || 0) + (b.tfrMese || 0) + (b.contributiAzienda || 0));
  /* Fondo TFR: l'ultima busta di ogni persona. Con tfrPagato il rapporto è finito e il fondo di quella persona
     riparte da zero: contano solo le buste dei mesi dopo, se torna in azienda. Chi non ha buste da almeno due mesi,
     mentre altri ne hanno, resta nel totale ma è segnalato: l'app non può sapere se il TFR è stato pagato. */
  function fondoTFR(buste) {
    const nome = (b) => b.nome.toLowerCase().replace(/\s+/g, ' ').trim(), cfDi = new Map(), persone = new Map();
    buste.forEach((b) => { if (b.cf) cfDi.set(nome(b), b.cf); }); // le buste scritte a mano non hanno il codice fiscale
    buste.forEach((b) => { const k = b.cf || cfDi.get(nome(b)) || nome(b); persone.set(k, [...(persone.get(k) || []), b]); });
    const mesi = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)), ultimo = Math.max(0, ...buste.map((b) => mesi(b.mese)));
    const r = { tfr: 0, persone: 0, tfrDaControllare: [] };
    persone.forEach((sue) => {
      const pagato = sue.filter((b) => b.tfrPagato).reduce((m, b) => (b.mese > m ? b.mese : m), '');
      const vive = sue.filter((b) => b.mese > pagato).sort((a, b) => a.mese.localeCompare(b.mese)), con = vive.filter((b) => b.tfrFondo != null).pop();
      if (!con) return;
      r.tfr = round2(r.tfr + con.tfrFondo); r.persone++;
      const fine = vive[vive.length - 1];
      if (con.tfrFondo && ultimo - mesi(fine.mese) >= 2) r.tfrDaControllare.push({ nome: fine.nome, mese: fine.mese });
    });
    return r;
  }
  function riepilogo(stato, anno) {
    const buste = (stato.buste || []), r = { daPagare: 0, aperte: 0, costo: 0, senzaContributi: 0, tfr: 0, persone: 0, mesi: [] };
    buste.forEach((b) => { const p = F.statoPagamento(stato, b); if (p.stato !== 'saldata') { r.aperte++; r.daPagare = round2(r.daPagare + p.residuo); } });
    Object.assign(r, fondoTFR(buste.filter((b) => b.mese.slice(0, 4) <= anno)));
    const mesi = new Map();
    buste.filter((b) => b.mese.startsWith(anno)).forEach((b) => {
      r.costo = round2(r.costo + costo(b)); if (b.contributiAzienda == null) r.senzaContributi++;
      const m = mesi.get(b.mese) || { mese: b.mese, buste: [], contributi: 0, irpef: 0, addizionali: 0 };
      m.buste.push(b); ['contributi', 'irpef', 'addizionali'].forEach((k) => { m[k] = round2(m[k] + (b[k] || 0)); });
      mesi.set(b.mese, m);
    });
    r.mesi = [...mesi.values()].sort((a, b) => b.mese.localeCompare(a.mese));
    r.mesi.forEach((m) => m.buste.sort((a, b) => a.nome.localeCompare(b.nome)));
    return r;
  }

  const Buste = { MODELLI, numero, casella, leggiPagine, pagineDaPDF, leggiPDF, controlla, trattenute, giaPresente, completa, aggiungi, togli, candidati, abbinaAutomatico, costo, riepilogo, nomeMese, voceSuggerita };
  if (typeof module !== 'undefined' && module.exports) module.exports = Buste;
  else root.Buste = Buste;
})(typeof window !== 'undefined' ? window : globalThis);
