/* Mini gestionale - archivio.
   I dati stanno in un file dentro una cartella scelta da chi usa l'app (Chrome ed Edge).
   Il browser (IndexedDB) tiene una copia di lavoro, il collegamento alla cartella e le note
   che servono a capire quale delle due copie è più recente. Senza cartella (Safari, Firefox,
   o scelta rimandata) restano la copia nel browser e il backup a mano.
   Una seconda cartella, facoltativa, riceve le copie fuori dal computer (Drive, Dropbox, chiavetta). */
(function (root) {
  'use strict';
  const NOME_FILE = 'dati mini gestionale.json', CARTELLA_COPIE = 'copie', COPIE_GIORNALIERE = 30, GIORNI_SENZA_COPIA = 7;
  const PREFISSO_FUORI = 'Copie mini gestionale - ';
  const DB = 'mini-gestionale', STORE = 'stato';

  // ---------- copia di lavoro nel browser ----------
  function apriDB() {
    return new Promise((ok, ko) => {
      const r = root.indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
      r.onblocked = () => ko(new Error('archivio occupato'));
    });
  }
  // un errore di lettura non deve sembrare un archivio vuoto: qui si propaga
  async function caricaBrowser() {
    const db = await apriDB();
    try {
      return await new Promise((ok, ko) => {
        const tx = db.transaction(STORE), s = tx.objectStore(STORE), d = {};
        ['principale', 'cartella', 'note', 'fuori'].forEach((k) => { s.get(k).onsuccess = (e) => { d[k] = e.target.result || null; }; });
        tx.oncomplete = () => ok({ stato: d.principale, cartella: d.cartella, note: d.note || {}, fuori: d.fuori || {} });
        tx.onerror = tx.onabort = () => ko(tx.error || new Error('lettura interrotta'));
      });
    } finally { db.close(); }
  }
  async function salvaBrowser(valori) {
    const db = await apriDB();
    try {
      await new Promise((ok, ko) => {
        const tx = db.transaction(STORE, 'readwrite'), s = tx.objectStore(STORE);
        Object.entries(valori).forEach(([k, v]) => (v == null ? s.delete(k) : s.put(v, k)));
        tx.oncomplete = () => ok();
        tx.onerror = tx.onabort = () => ko(tx.error || new Error('scrittura interrotta'));
      });
    } finally { db.close(); }
  }

  // ---------- una scheda alla volta ----------
  // Vero se questa è l'unica scheda aperta. L'attesa copre la ricarica della pagina.
  function unicaScheda(attesa = 1500) {
    const locks = root.navigator && root.navigator.locks;
    if (!locks) return Promise.resolve(true);
    return new Promise((ok) => {
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), attesa);
      locks.request('mini-gestionale', { signal: stop.signal }, () => { clearTimeout(t); ok(true); return new Promise(() => {}); })
        .catch((e) => { clearTimeout(t); ok(e.name !== 'AbortError'); });
    });
  }

  // ---------- file nella cartella ----------
  const supportato = () => typeof root.showDirectoryPicker === 'function';
  const nuovaRev = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  function giorno(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  const ora = (d) => [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join('.');

  function interpreta(testo) {
    const s = JSON.parse(testo);
    if (!s || s.formato !== 'mini-gestionale') throw new Error('formato');
    ['movimenti', 'importazioni', 'regole', 'fatture'].forEach((k) => { s[k] = s[k] || []; });
    return s;
  }
  // { manca } | { rovinato, testo } | { stato, rev, salvatoIl, testo }
  async function leggi(cartella) {
    let testo;
    try { testo = await (await (await cartella.getFileHandle(NOME_FILE)).getFile()).text(); }
    catch (e) {
      if (e.name !== 'NotFoundError') throw e;
      for await (const _ of cartella.keys()) break; // se manca la cartella intera, l'errore esce da qui
      return { manca: true };
    }
    try {
      const { rev, salvatoIl, ...stato } = interpreta(testo);
      return { stato, rev: rev || null, salvatoIl: salvatoIl || null, testo };
    } catch (e) { return { rovinato: true, testo }; }
  }
  // il browser scrive su un file provvisorio e lo sostituisce alla fine: niente file a metà
  async function scriviTesto(cartella, nome, testo) {
    const w = await (await cartella.getFileHandle(nome, { create: true })).createWritable();
    try { await w.write(testo); } catch (e) { try { await w.abort(); } catch (_) { /* già chiuso */ } throw e; }
    await w.close();
  }
  // copia con data e ora, fatta prima di sostituire i dati: non si cancella mai da sola
  async function copiaDiSicurezza(cartella, testo, motivo, adesso = new Date()) {
    const copie = await cartella.getDirectoryHandle(CARTELLA_COPIE, { create: true });
    const nome = `${motivo} ${giorno(adesso)} ${ora(adesso)}.json`;
    await scriviTesto(copie, nome, testo);
    return nome;
  }
  // restano le ultime 30 copie giornaliere e, per ogni mese, l'ultima: quelle mensili non si cancellano
  function copieDaTogliere(nomi) {
    const giorni = nomi.filter((n) => /^dati \d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
    return giorni.slice(0, -COPIE_GIORNALIERE).filter((n) => { const dopo = giorni[giorni.indexOf(n) + 1]; return dopo && dopo.slice(5, 12) === n.slice(5, 12); });
  }
  async function sfoltisci(copie) {
    const nomi = [];
    for await (const n of copie.keys()) nomi.push(n);
    for (const n of copieDaTogliere(nomi)) await copie.removeEntry(n);
  }
  // com'era il file alla fine dell'ultimo giorno di lavoro
  async function copiaGiornaliera(cartella, prima) {
    const copie = await cartella.getDirectoryHandle(CARTELLA_COPIE, { create: true });
    await scriviTesto(copie, `dati ${giorno(new Date(prima.salvatoIl))}.json`, prima.testo);
    await sfoltisci(copie);
  }
  const testoFile = (stato, rev, adesso) => JSON.stringify({ ...stato, rev, salvatoIl: adesso.toISOString() });

  /* Scrive i dati nel file, solo se il file è ancora quello che questo browser conosce.
     note: { rev: ultima versione letta o scritta, revInArrivo: versione che si stava scrivendo }.
     Esito: { ok, copia } oppure { conflitto: file letto }. */
  async function scrivi(cartella, stato, note, { rev = nuovaRev(), adesso = new Date(), forza = false } = {}) {
    const prima = await leggi(cartella);
    if (!forza && !prima.manca && (prima.rovinato || !conosciuta(prima, note))) return { conflitto: prima };
    let copia = true;
    if (prima.salvatoIl && giorno(new Date(prima.salvatoIl)) !== giorno(adesso)) {
      try { await copiaGiornaliera(cartella, prima); } catch (e) { copia = false; }
    }
    await scriviTesto(cartella, NOME_FILE, testoFile(stato, rev, adesso));
    return { ok: true, rev, copia };
  }
  // un file senza versione è un backup messo a mano nella cartella
  const conosciuta = (file, note) => (file.rev ? file.rev === note.rev || file.rev === note.revInArrivo : !note.rev);

  /* All'apertura: quale copia usare?
     'file' | 'browser' (ha modifiche non ancora arrivate nel file) | 'conflitto' | 'manca' | 'rovinato' */
  function confronta(file, note, haStato) {
    if (file.manca) return 'manca';
    if (file.rovinato) return 'rovinato';
    if (!haStato || !note.sporco) return 'file';
    return conosciuta(file, note) ? 'browser' : 'conflitto';
  }

  // ---------- password delle copie esterne ----------
  /* AES-GCM a 256 bit, chiave ricavata dalla password con PBKDF2. La password non si salva da nessuna parte:
     il browser tiene solo la chiave, non esportabile. protezione: { chiave, sale, giri }.
     Data e versione restano leggibili, per elencare le copie prima di chiedere la password, ma non si possono alterare. */
  const CIFRATO = 'mini-gestionale-cifrato', GIRI = 600000, LETTERE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // senza I, L, O, 0 e 1, che si confondono
  const base64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  const daBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const byte = (s) => new TextEncoder().encode(s);
  // 16 caratteri a caso in 4 gruppi: circa 79 bit
  function nuovaPassword() {
    let s = '';
    while (s.length < 16) { const [n] = root.crypto.getRandomValues(new Uint8Array(1)); if (n < 248) s += LETTERE[n % 31]; }
    return s.match(/.{4}/g).join('-');
  }
  const pulisci = (p) => p.toUpperCase().replace(/[^A-Z0-9]/g, '');
  async function creaProtezione(password, sale = base64(root.crypto.getRandomValues(new Uint8Array(16))), giri = GIRI) {
    if (!(giri > 0 && giri <= 5000000)) throw new Error('formato');
    const base = await root.crypto.subtle.importKey('raw', byte(pulisci(password)), 'PBKDF2', false, ['deriveKey']);
    const chiave = await root.crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: daBase64(sale), iterations: giri }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { chiave, sale, giri };
  }
  const testata = (b) => byte(JSON.stringify([b.formato, b.versione, b.sale, b.giri, b.rev, b.salvatoIl]));
  async function cifra(testo, protezione) {
    const { rev = null, salvatoIl = null } = JSON.parse(testo), iv = root.crypto.getRandomValues(new Uint8Array(12));
    const b = { formato: CIFRATO, versione: 1, sale: protezione.sale, giri: protezione.giri, rev, salvatoIl, iv: base64(iv) };
    b.dati = base64(new Uint8Array(await root.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: testata(b) }, protezione.chiave, byte(testo))));
    return JSON.stringify(b);
  }
  // password sbagliata o file alterato: errore
  async function decifra(b, protezione) {
    return new TextDecoder().decode(await root.crypto.subtle.decrypt({ name: 'AES-GCM', iv: daBase64(b.iv), additionalData: testata(b) }, protezione.chiave, daBase64(b.dati)));
  }
  function busta(testo) { // il contenuto di un file cifrato, oppure null
    try { const b = JSON.parse(testo); return b && b.formato === CIFRATO && b.sale && b.iv && b.dati ? b : null; } catch (e) { return null; }
  }
  // una copia dell'elenco, aperta
  async function apriCopia(x, protezione) {
    const { rev, salvatoIl, ...stato } = interpreta(await decifra(x.busta, protezione));
    return { ...x, busta: null, stato };
  }

  // ---------- copie fuori dal computer ----------
  // una sottocartella per azienda, così due aziende possono usare lo stesso posto
  const nomeFuori = (stato) => PREFISSO_FUORI + (stato.azienda.nome.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '') || 'azienda');
  const testoDi = async (c, nome) => (await (await c.getFileHandle(nome)).getFile()).text();
  async function scriviERileggi(c, nome, chiaro, protezione) {
    const testo = protezione ? await cifra(chiaro, protezione) : chiaro;
    await scriviTesto(c, nome, testo);
    const riletto = await testoDi(c, nome);
    if (riletto !== testo || (protezione && (await decifra(busta(riletto), protezione)) !== chiaro)) throw new Error('la copia riletta è diversa');
  }
  /* Quando si mette o si toglie la password: porta anche le copie vecchie allo stesso stato di quelle nuove.
     Si può ripetere se si interrompe. I file rovinati o con un'altra password restano come sono. */
  async function convertiCopie(cartella, stato, da, a) {
    const dentro = await cartella.getDirectoryHandle(nomeFuori(stato)), nomi = [];
    for await (const n of dentro.keys()) if (COPIA.test(n)) nomi.push(n);
    for (const n of nomi) {
      const testo = await testoDi(dentro, n), b = busta(testo);
      if (a ? b && b.sale === a.sale : !b) continue;
      let chiaro = testo;
      if (b) { if (!da || b.sale !== da.sale) continue; try { chiaro = await decifra(b, da); } catch (e) { continue; } }
      try { interpreta(chiaro); } catch (e) { continue; }
      await scriviERileggi(dentro, n, chiaro, a);
    }
  }
  // la copia del giorno: si aggiorna durante la giornata, poi si rilegge per controllare che sia intera
  async function copiaFuori(cartella, stato, rev, adesso = new Date(), protezione = null) {
    const nome = `dati ${giorno(adesso)}.json`, chiaro = testoFile(stato, rev, adesso); // prima di ogni attesa: i dati possono cambiare
    const dentro = await cartella.getDirectoryHandle(nomeFuori(stato), { create: true });
    await scriviERileggi(dentro, nome, chiaro, protezione);
    await sfoltisci(dentro).catch(() => {}); // la copia c'è: se non si riesce a sfoltire, pazienza
  }
  /* Vero se da 7 giorni ci sono modifiche che nella copia esterna non sono arrivate.
     Se dall'ultima copia i dati non sono cambiati, la copia è ancora buona anche dopo un mese. */
  function copiaInRitardo(fuori, rev, adesso = new Date()) {
    if (!fuori.cartella || fuori.rev === rev) return false;
    return adesso - new Date(fuori.quando || fuori.dal) >= GIORNI_SENZA_COPIA * 86400000;
  }
  // la seconda cartella non può essere quella dei dati, starci dentro o contenerla
  async function stessoPosto(dati, altra) {
    return (await dati.isSameEntry(altra)) || !!(await dati.resolve(altra)) || !!(await altra.resolve(dati));
  }

  // ---------- elenco delle copie ----------
  const COPIA = /^(dati|backup|prima|versione) .*\.json$/;
  async function leggiCopia(cartella, nome) {
    const file = await (await cartella.getFileHandle(nome)).getFile();
    const d = nome.match(/(\d{4})-(\d{2})-(\d{2})(?: (\d{2})\.(\d{2})\.(\d{2}))?\.json$/);
    let quando = d ? new Date(+d[1], d[2] - 1, +d[3], +(d[4] || 0), +(d[5] || 0), +(d[6] || 0)) : new Date(file.lastModified || 0);
    const base = { nome, daParte: /^(prima|versione) /.test(nome) };
    try {
      const testo = await file.text(), b = busta(testo);
      if (b) return { ...base, quando: b.salvatoIl && !base.daParte ? new Date(b.salvatoIl) : quando, rev: b.rev || null, busta: b };
      const { rev, salvatoIl, ...stato } = interpreta(testo);
      if (salvatoIl && !base.daParte) quando = new Date(salvatoIl);
      return { ...base, quando, rev: rev || null, stato };
    } catch (e) { return { ...base, quando, rovinata: true }; }
  }
  /* Tutte le copie che si trovano in una cartella, nella sua "copie" e nelle sottocartelle delle copie esterne.
     Funziona qualunque di queste cartelle venga scelta. Le più recenti per prime, senza doppioni. */
  async function elencoCopie(...cartelle) {
    const out = [], viste = new Set();
    const guarda = async (c, scendi) => {
      const nomi = []; for await (const n of c.keys()) nomi.push(n);
      for (const n of nomi) {
        if (COPIA.test(n)) {
          const x = await leggiCopia(c, n);
          if (x.rovinata && n === NOME_FILE) continue; // è il file principale, non una copia
          const chiave = x.rev && !x.daParte ? x.rev : null;
          if (chiave && viste.has(chiave)) continue;
          if (chiave) viste.add(chiave);
          out.push(x);
        } else if (scendi && (n === CARTELLA_COPIE || n.startsWith(PREFISSO_FUORI))) {
          let sotto = null; try { sotto = await c.getDirectoryHandle(n); } catch (e) { /* è un file */ }
          if (sotto) await guarda(sotto, false);
        }
      }
    };
    for (const c of cartelle) await guarda(c, true);
    return out.sort((a, b) => b.quando - a.quando);
  }
  async function permesso(cartella, chiedi) {
    const o = { mode: 'readwrite' };
    if ((await cartella.queryPermission(o)) === 'granted') return true;
    return chiedi ? (await cartella.requestPermission(o)) === 'granted' : false;
  }

  const Archivio = { NOME_FILE, CARTELLA_COPIE, COPIE_GIORNALIERE, caricaBrowser, salvaBrowser, unicaScheda, supportato, nuovaRev, interpreta, leggi, scrivi, copiaDiSicurezza, confronta, permesso, copieDaTogliere, nomeFuori, copiaFuori, copiaInRitardo, stessoPosto, elencoCopie, nuovaPassword, creaProtezione, busta, apriCopia, convertiCopie };
  if (typeof module !== 'undefined' && module.exports) module.exports = Archivio;
  else root.Archivio = Archivio;
})(typeof window !== 'undefined' ? window : globalThis);
