/* Mini gestionale - interfaccia. I dati stanno in un file scelto da chi usa l'app (archivio.js), con una copia di lavoro nel browser. */
(function () {
  'use strict';
  const C = window.Core, S = window.Scadenze, A = window.Archivio, K = window.Cruscotti;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const euro = (n) => (n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
  const dataIt = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '');
  const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  const TIPI_CONTO = { banca: 'Conto in banca', pagamenti: 'Piattaforma di pagamento (PayPal, Stripe...)', carta: 'Carta di credito', cassa: 'Cassa (contanti)' };

  let stato = null;
  let scheda = 'cruscotto';
  let anno = String(new Date().getFullYear());
  const filtri = { conto: '', mese: '', voce: '', testo: '', progetto: '' };
  let proposta = null; // proposta di regola dopo una classificazione manuale
  let annullabile = null; // ultimo gruppo classificato, per poter tornare indietro
  const aperti = new Set(); // gruppi con l'elenco dei movimenti aperto
  let importazione = null; // file in corso di importazione

  // ---------- salvataggio ----------
  let cartella = null; // cartella dei dati collegata
  let note = {}; // { rev, revInArrivo, sporco }: vedi archivio.js
  let erroreFile = null; // perché l'ultimo salvataggio nel file non è riuscito
  let ultimoSalvataggio = null;
  let blocco = null; // schermata che ferma il lavoro finché non si decide
  let dopo = false; // scelta della cartella rimandata, fino alla prossima apertura
  let modifiche = 0, timerSalva = null, codaFile = Promise.resolve();

  // copie fuori dal computer: { cartella, dove: 'online' | 'chiavetta', quando, rev, dal, problema, protezione, daConvertire } oppure { giaOnline }
  let fuori = {};
  let timerFuori = null, provataFuori = 0, codaFuori = Promise.resolve();
  const OGNI_QUANTO = 10 * 60000; // la copia del giorno si aggiorna al massimo ogni 10 minuti

  // modifica=false per ciò che non riguarda i dati (anno scelto, guida, backup)
  function salva(modifica = true) {
    if (!stato) return;
    window.Fatture.aggiornaVoci(stato);
    modifiche++;
    if (cartella) {
      note.sporco = true;
      if (!erroreFile) Object.assign(stato, { ultimoBackup: new Date().toISOString(), daSalvare: false, importatoDopoBackup: false, backupRimandato: null });
      else if (modifica) stato.daSalvare = true;
    } else if (modifica) stato.daSalvare = true;
    clearTimeout(timerSalva);
    timerSalva = setTimeout(salvaOra, 200);
    mostraStatoFile();
  }
  function salvaOra() {
    clearTimeout(timerSalva); timerSalva = null;
    codaFile = codaFile.then(salvaTutto);
    return codaFile;
  }
  // prima la copia nel browser, poi il file: se il file non si può scrivere, il lavoro non si perde
  async function salvaTutto() {
    if (!stato || blocco) return;
    const n = modifiche;
    if (cartella && note.sporco) note.revInArrivo = A.nuovaRev();
    let nelBrowser = true;
    try { await A.salvaBrowser({ principale: stato, note }); } catch (e) { nelBrowser = false; }
    if (!cartella) { if (!nelBrowser) { errore('Non riesco a salvare nel browser: fai subito un backup su file.'); errore.salvataggio = true; } else if (errore.salvataggio) chiudiErrore(); return; }
    if (!note.sporco) return;
    try {
      const esito = await A.scrivi(cartella, stato, note, { rev: note.revInArrivo });
      if (esito.conflitto) return bloccaConflitto(esito.conflitto);
      registraScrittura(esito.rev, n);
      if (!esito.copia) errore('Dati salvati, ma non sono riuscito a creare la copia di ieri nella cartella "copie".');
      await A.salvaBrowser({ note }).catch(() => {});
    } catch (e) { segnaErroreFile(e); }
  }
  function registraScrittura(rev, n) {
    note.rev = rev; note.sporco = modifiche !== n; ultimoSalvataggio = new Date();
    const eraErrore = erroreFile; erroreFile = null;
    if (eraErrore) disegna(); else mostraStatoFile();
    pianificaFuori();
  }
  function segnaErroreFile(e) {
    const nuovo = !erroreFile;
    erroreFile = e.name === 'NotFoundError' ? 'Non trovo più la cartella dei dati: forse è stata spostata, rinominata o cancellata.'
      : e.name === 'NotAllowedError' ? 'Il browser non ha più il permesso di scrivere nella cartella dei dati.'
        : e.name === 'QuotaExceededError' ? 'Non c\'è abbastanza spazio sul disco.' : 'Non riesco a scrivere nel file dei dati.';
    if (stato) stato.daSalvare = true;
    if (nuovo) disegna(); else mostraStatoFile();
  }
  function mostraStatoFile() {
    const el = $('#statoFile');
    el.hidden = !stato || !cartella || !!blocco;
    el.className = 'stato-file' + (erroreFile ? ' errore' : '');
    el.textContent = erroreFile ? 'Non salvato nel file' : note.sporco ? 'Salvataggio...' : ultimoSalvataggio ? 'Salvato alle ' + ultimoSalvataggio.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : 'Salvato nel file';
    el.title = cartella ? `Cartella "${cartella.name}", file "${A.NOME_FILE}"` : '';
  }
  function usaStato(s) {
    stato = s; annullabile = null; fattoAnnullabile = null; proposta = null; aperti.clear();
    importazione = null; moduloFattura = null; fatturaAperta = null; ultimaImportFatture = null; codaAI = [];
    letturaBuste = null; moduloBusta = null; bustaAperta = null; divisione = null;
    const anni = C.anniPresenti(stato);
    if (stato.annoScelto) anno = stato.annoScelto; else if (anni.length) anno = anni[anni.length - 1];
  }
  async function usaFile(file) {
    usaStato(file.stato); erroreFile = null; blocco = null;
    note = { rev: file.rev, sporco: false }; ultimoSalvataggio = file.salvatoIl ? new Date(file.salvatoIl) : null;
    if (!file.rev) salva(false); // un backup messo a mano nella cartella: gli do una versione
    await A.salvaBrowser({ principale: stato, cartella, note }).catch(() => {});
  }

  // ---------- copie fuori dal computer ----------
  const salvaFuori = () => A.salvaBrowser({ fuori }).catch(() => {});
  function pianificaFuori() {
    if (!fuori.cartella || timerFuori || fuori.rev === note.rev) return;
    timerFuori = setTimeout(() => copiaFuoriOra(), Math.max(0, provataFuori + OGNI_QUANTO - Date.now()));
  }
  // Non ferma mai il lavoro: se non riesce segna il problema, e ne parlano il cruscotto e la scheda Esporta e backup.
  function copiaFuoriOra(chiedi) {
    clearTimeout(timerFuori); timerFuori = null;
    codaFuori = codaFuori.then(async () => {
      if (!fuori.cartella || !cartella || !stato || blocco || note.sporco || erroreFile) return false;
      const mia = fuori, prima = fuori.problema || null; provataFuori = Date.now();
      try {
        if (!(await A.permesso(mia.cartella, chiedi))) mia.problema = 'permesso';
        else {
          if (note.sporco || !stato) return false; // sono cambiati nel frattempo: ci pensa il prossimo salvataggio
          const rev = note.rev, adesso = new Date();
          await A.copiaFuori(mia.cartella, stato, rev, adesso, mia.protezione);
          Object.assign(mia, { rev, quando: adesso.toISOString(), problema: null });
          // password appena messa o tolta: anche le copie vecchie vanno adeguate
          if (mia.daConvertire) { await A.convertiCopie(mia.cartella, stato, mia.daConvertire.da, mia.protezione); mia.daConvertire = null; }
        }
      } catch (e) { mia.problema = e.name === 'NotFoundError' ? 'manca' : e.name === 'QuotaExceededError' ? 'spazio' : 'errore'; }
      if (mia !== fuori) return false; // nel frattempo è stato scelto un altro posto
      await salvaFuori();
      if ((mia.problema || null) !== prima && !blocco && scheda === 'cruscotto' && !scegliScadenze) disegna();
      else if ($('#statoFuori')) $('#statoFuori').innerHTML = testoFuori();
      return !mia.problema;
    });
    return codaFuori;
  }
  const PROBLEMI = {
    permesso: () => 'Il browser aspetta il tuo permesso per usare la cartella delle copie.',
    manca: () => (fuori.dove === 'chiavetta' ? 'Non trovo la chiavetta o il disco delle copie: collegalo.' : 'Non trovo la cartella delle copie: forse è stata spostata, oppure il programma di Drive, Dropbox o simili è spento.'),
    spazio: () => 'Dove tieni le copie non c\'è più spazio.',
    errore: () => (fuori.dove === 'chiavetta' ? 'Non riesco a scrivere sulla chiavetta: controlla che sia collegata e non protetta.' : 'Non riesco a scrivere nella cartella delle copie.'),
  };
  const testoFuori = () => `${fuori.quando ? `<b>Ultima copia: ${quando(fuori.quando)}</b>, nella cartella <b>${esc(fuori.cartella.name)}</b>.` : `Nessuna copia ancora fatta nella cartella <b>${esc(fuori.cartella.name)}</b>.`}${fuori.problema ? `<br><span class="neg">${PROBLEMI[fuori.problema]()}</span>` : ''}<br>${fuori.protezione ? 'Protetta da password.' : 'Senza password: la legge chiunque apra quella cartella.'}${fuori.daConvertire ? ' <span class="neg">Devo ancora adeguare le copie vecchie: premi "Fai una copia adesso".</span>' : ''}`;
  // la riga nelle cose da fare, se serve
  function compitoCopie() {
    if (!cartella || erroreFile) return null;
    if (!fuori.cartella) {
      if (fuori.giaOnline || (fuori.rimandato && Date.now() < Date.parse(fuori.rimandato))) return null;
      return { nome: 'Metti i dati al sicuro', dettaglio: 'Se il computer si rompe, li ritrovi in un altro posto', azione: 'Comincia' };
    }
    if (fuori.problema === 'permesso') return { nome: 'Riattiva le copie di sicurezza', dettaglio: 'Il browser aspetta il tuo permesso', azione: 'Riattiva' };
    if (!A.copiaInRitardo(fuori, note.rev)) return null;
    return { nome: 'Le copie di sicurezza sono ferme', dettaglio: fuori.problema ? PROBLEMI[fuori.problema]() : fuori.quando ? 'L\'ultima è del ' + quando(fuori.quando) : 'Non ne ho ancora fatta una', azione: 'Riprova' };
  }
  async function riprovaFuori() {
    await codaFile;
    if (await copiaFuoriOra(true)) { disegna(); return avviso('Copia di sicurezza fatta.'); }
    disegna(); errore(fuori.problema ? PROBLEMI[fuori.problema]() : 'Prima devo finire di salvare i dati: riprova tra poco.');
  }
  // schermata che si apre sopra le schede; chiudendola si torna dove si era
  function chiudiSchermata() { blocco = null; if (note.sporco) salva(false); disegna(); }
  function guidaFuori() {
    blocca('Una copia fuori dal computer', `<p>Se il computer si rompe o viene rubato, perdi i dati e anche le copie che ci sono dentro. Scegli un secondo posto: l'app ci mette una copia da sola, ogni giorno in cui lavori.</p>
      <p><b>Che cosa usi?</b></p>`, [
      ['Google Drive, Dropbox, OneDrive o iCloud', () => passiFuori('online')],
      ['Una chiavetta USB o un disco esterno', () => passiFuori('chiavetta')],
      ['La cartella dei dati è già su uno di questi servizi', () => {
        fuori = { giaOnline: true }; salvaFuori(); chiudiSchermata();
        avviso('Ogni tanto controlla che il servizio sia acceso e aggiornato.');
      }],
      ['Non adesso', () => { fuori = { ...fuori, rimandato: new Date(Date.now() + 7 * 86400000).toISOString() }; salvaFuori(); chiudiSchermata(); }],
    ], { inColonna: true });
  }
  // le finestre per scegliere una cartella cambiano tra Windows e Mac; altrove (Linux, Chromebook) testo generico
  const SISTEMA = /Windows/.test(navigator.userAgent) ? 'windows' : /Macintosh/.test(navigator.userAgent) ? 'mac' : 'altro';
  const TROVA = {
    windows: {
      online: 'Nella colonna a sinistra cerca OneDrive, Dropbox o Google Drive. Google Drive di solito è sotto "Questo PC", con una lettera accanto, per esempio (G:). Aprilo ed entra in "Il mio Drive".',
      chiavetta: 'Nella colonna a sinistra apri "Questo PC" e cerca la chiavetta: ha un nome e una lettera, per esempio "USB (E:)". Aprila.',
      crea: 'Premi "Nuova cartella" in alto e scrivi un nome, per esempio "Copie gestionale". Aprila e premi "Selezione cartella".' },
    mac: {
      online: 'Nella colonna a sinistra cerca iCloud Drive, Google Drive, Dropbox o OneDrive. Di solito sono sotto "Posizioni" o "iCloud". Con Google Drive entra poi in "Il mio Drive".',
      chiavetta: 'Nella colonna a sinistra, sotto "Posizioni", premi il nome della chiavetta.',
      crea: 'Premi "Nuova cartella" in basso a sinistra e scrivi un nome, per esempio "Copie gestionale". Poi conferma con il pulsante in basso a destra.' },
    altro: {
      online: 'Cerca la cartella del servizio che usi. Con Google Drive entra poi in "Il mio Drive".',
      chiavetta: 'Cerca il nome della chiavetta e aprila.',
      crea: 'Crea una cartella nuova, per esempio "Copie gestionale", e selezionala.' },
  }[SISTEMA];
  function passiFuori(dove) {
    const passi = dove === 'online'
      ? ['Premi "Scegli il posto" qui sotto. Si apre una finestra con le cartelle del computer.',
        TROVA.online, TROVA.crea,
        'Se il browser chiede il permesso di modificare i file, accetta.']
      : ['Collega la chiavetta o il disco al computer.',
        'Premi "Scegli il posto" qui sotto. Si apre una finestra con le cartelle del computer.',
        TROVA.chiavetta, TROVA.crea,
        'Se il browser chiede il permesso di modificare i file, accetta.'];
    blocca(dove === 'online' ? 'Copia su un servizio online' : 'Copia su chiavetta o disco', `<ol class="passi-semplici">${passi.map((x) => `<li>${x}</li>`).join('')}</ol>
      <p class="tenue">${dove === 'online' ? 'Se non trovi il servizio, forse sul computer manca il suo programma: installalo, oppure torna indietro e usa una chiavetta.' : 'Lascia la chiavetta collegata mentre lavori, o collegala almeno una volta a settimana. Poi tienila lontano dal computer.'}</p>
      <p class="tenue">Le copie contengono tutti i movimenti e le buste paga: usa un posto che apri solo tu o chi è autorizzato.</p>`,
    [['Scegli il posto', () => scegliFuori(dove)], ['Indietro', guidaFuori]]);
  }
  async function scegliFuori(dove) {
    let nuova;
    try { nuova = await window.showDirectoryPicker({ id: 'gestionale-copie', mode: 'readwrite' }); }
    catch (e) { if (e.name !== 'AbortError') errore('Non riesco ad aprire la scelta della cartella.'); return; }
    try {
      if (await neiLibri(nuova)) return;
      if (await A.stessoPosto(cartella, nuova)) return errore('Qui ci sono già i dati: la copia si perderebbe insieme a loro. Scegli un posto diverso.');
      if (!(await A.permesso(nuova, true))) return errore('Senza il tuo permesso non posso scrivere in quella cartella. Riprova e accetta la richiesta del browser.');
    } catch (e) { return errore('Non riesco a usare questa cartella: scegline un\'altra.'); }
    // cambiando posto resta la password che c'era
    if (fuori.protezione) return concludiFuori(nuova, dove, fuori.protezione);
    proponiPassword(dove, (p) => concludiFuori(nuova, dove, p), () => passiFuori(dove));
  }
  // ---------- password delle copie ----------
  function proponiPassword(dove, avanti, indietro) {
    blocca('Proteggo le copie con una password?', `<p>${dove === 'online' ? 'Chi entra nel tuo account o vede quella cartella' : 'Chi trova la chiavetta'} può leggere movimenti, fatture e buste paga. Con una password non può.</p>
      <p>La password serve solo per riaprire le copie, per esempio su un computer nuovo. Per lavorare ogni giorno non te la chiedo.</p>`, [
      ['Sì, proteggi le copie', () => mostraPassword(A.nuovaPassword(), avanti, () => proponiPassword(dove, avanti, indietro))],
      ['No, lasciale senza password', () => avanti(null)],
      ['Indietro', indietro]], { inColonna: true });
  }
  function mostraPassword(password, avanti, indietro) {
    blocca('La password delle copie', `<p class="password-copie">${password}</p>
      <p><b>Stampa il foglio, o scrivila su carta, adesso.</b> Dopo questa schermata non posso più mostrartela. Se la perdi, nessuno può riaprire le copie protette, nemmeno chi ti ha dato l'app.</p>
      <p class="tenue">Tieni il foglio lontano dal computer e dalla chiavetta.</p>
      <p><label><input type="checkbox" id="pwFatto"> Ho il foglio, o ho scritto la password su carta</label></p>`, [
      ['Stampa il foglio', () => stampaFoglio(password)],
      ['Continua', async () => {
        if (!$('#pwFatto').checked) return errore('Prima metti la password su carta, poi spunta la casella.', $('#pwFatto'));
        let p; try { p = await A.creaProtezione(password); } catch (e) { return errore('Questo browser non riesce a proteggere le copie. Aggiornalo, oppure torna indietro e scegli "No".'); }
        avanti(p);
      }],
      ['Indietro', indietro]]);
  }
  function stampaFoglio(password) {
    $('#foglio').innerHTML = `<h1>Password delle copie del mini gestionale</h1>
      <p>Azienda: <b>${esc(stato.azienda.nome)}</b><br>Creata il: <b>${dataIt(S.dataLocale())}</b></p>
      <p class="password-copie">${password}</p>
      <h2>Quando serve</h2><p>Per ritrovare i dati se il computer si rompe, si perde o viene rubato.</p>
      <h2>Che cosa fare</h2><ol><li>Apri il mini gestionale sul computer nuovo, con Chrome o Edge.</li><li>Premi "Recupera da una copia".</li>
      <li>Scegli la cartella "${esc(A.nomeFuori(stato))}", sulla chiavetta o sul servizio online.</li><li>Scrivi questa password e scegli il giorno più recente.</li></ol>
      <p>Conserva il foglio lontano dal computer e dalla chiavetta. Senza la password nessuno può riaprire le copie. Se hai fogli più vecchi, tienili: potrebbero servire per le copie di prima.</p>`;
    window.print();
  }
  // mette o toglie la password alle copie, vecchie comprese
  async function cambiaProtezione(p) {
    const da = fuori.protezione || null;
    fuori = { ...fuori, protezione: p, daConvertire: { da }, rev: null }; await salvaFuori();
    chiudiSchermata(); await codaFile;
    if (await copiaFuoriOra(true)) { disegna(); return avviso(p ? 'Tutte le copie nel secondo posto sono protette da password.' : 'Ho tolto la password alle copie.'); }
    disegna(); errore((fuori.problema ? PROBLEMI[fuori.problema]() : 'Non ho finito di aggiornare le copie.') + ' Poi premi "Fai una copia adesso".');
  }
  // apre le copie protette: con la chiave di questo browser, se è quella giusta, altrimenti chiede la password
  async function apriProtette(copie, avanti, indietro) {
    const prova = (elenco, p) => Promise.all(elenco.map((x) => (x.busta && x.busta.sale === p.sale ? A.apriCopia(x, p).catch(() => x) : x)));
    if (fuori.protezione) copie = await prova(copie, fuori.protezione);
    if (!copie.some((x) => x.busta)) return avanti(copie);
    const libere = copie.filter((x) => !x.busta);
    blocca('Queste copie sono protette', `<p>Scrivi la password che trovi sul foglio "Password delle copie del mini gestionale". Maiuscole, spazi e trattini non contano.</p>
      <p><label class="campo" for="pwCopie"><span>Password delle copie</span><input type="text" id="pwCopie" class="password-campo" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX"></label></p>`, [
      ['Apri le copie', async () => {
        const scritta = $('#pwCopie').value; if (!scritta.trim()) return errore('Scrivi la password.', $('#pwCopie'));
        let aperte = copie;
        for (const b of new Map(copie.filter((x) => x.busta).map((x) => [x.busta.sale, x.busta])).values()) {
          try { aperte = await prova(aperte, await A.creaProtezione(scritta, b.sale, b.giri)); } catch (e) { /* file rovinato: resta chiuso */ }
        }
        if (aperte.filter((x) => x.busta).length === copie.filter((x) => x.busta).length) return errore('La password non è quella giusta. Ricontrolla il foglio, una lettera alla volta.', $('#pwCopie'));
        avanti(aperte);
      }],
      ...(libere.length ? [['Vedi solo le copie senza password', () => avanti(libere)]] : []),
      ['Indietro', indietro]], { dopo: () => { $('#pwCopie').focus(); $('#pwCopie').onkeydown = (e) => { if (e.key === 'Enter') $('[data-azione="0"]').click(); }; } });
  }
  async function concludiFuori(nuova, dove, protezione) {
    const prima = fuori;
    fuori = { cartella: nuova, dove, dal: new Date().toISOString(), protezione, daConvertire: protezione ? { da: null } : null };
    chiudiSchermata(); await salvaOra();
    if (!(await copiaFuoriOra())) {
      const perche = fuori.problema ? PROBLEMI[fuori.problema]() : 'Non sono riuscito a fare la prima copia.';
      fuori = prima; await salvaFuori(); disegna();
      return errore(perche + ' Riprova, o scegli un altro posto.');
    }
    const nome = esc(A.nomeFuori(stato));
    blocca('La prima copia è fatta', `<p>L'ho messa nella cartella <b>${esc(nuova.name)}</b>, dentro <b>${nome}</b>. La aggiorno io ogni giorno in cui lavori.</p>
      <p>${dove === 'online' ? `<b>Controlla una volta.</b> Fra qualche minuto apri il servizio dal telefono o dal suo sito e cerca "${nome}". Se la trovi, la copia è arrivata online. L'app non può vederlo da sola.` : 'Se dimentichi la chiavetta, l\'app continua a funzionare. Dopo 7 giorni senza copie te lo ricorda nel Cruscotto.'}</p>`, [['Torna al lavoro', chiudiSchermata]]);
  }

  // ---------- tornare a una copia ----------
  const giornoLungo = (d) => d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + (d.getHours() + d.getMinutes() ? ', ore ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '');
  function rigaCopia(x, i) {
    const titolo = giornoLungo(x.quando);
    if (x.busta) return `<li><div><b>${titolo}</b><div class="tenue piccolo">Protetta da un'altra password.</div></div></li>`;
    if (x.rovinata) return `<li><div><b>${titolo}</b><div class="tenue piccolo">Questa copia non si legge.</div></div></li>`;
    const n = x.stato.movimenti.length, d = stato ? n - stato.movimenti.length : 0, uguale = stato && x.rev && x.rev === note.rev;
    const saldo = C.saldi(x.stato, S.dataLocale()).reduce((t, y) => t + y.saldo, 0);
    return `<li><div><b>${titolo}</b>${!stato || x.stato.azienda.nome !== stato.azienda.nome ? ` <span class="etichetta-tipo">${esc(x.stato.azienda.nome)}</span>` : ''}
      <div class="tenue piccolo">${n === 1 ? '1 movimento' : n + ' movimenti'}${d ? ` (${Math.abs(d)} in ${d < 0 ? 'meno' : 'più'} di adesso)` : ''}, saldo dei conti ${euro(saldo)} €${x.daParte ? '<br>Dati messi da parte dall\'app prima di una sostituzione' : ''}</div></div>
      ${uguale ? '<span class="tenue piccolo">Sono i dati di adesso</span>' : `<button class="pulsante piccolo" data-copia="${i}" aria-label="Riapri i dati di ${titolo}">Riapri questi</button>`}</li>`;
  }
  // scelta: cosa fare con la copia; indietro: dove tornare
  function mostraCopie(copie, scelta, indietro, nota = '', tutte = false) {
    const viste = tutte ? copie : copie.slice(0, 10), resto = copie.length - viste.length;
    blocca('A quale giorno vuoi tornare?', `<p>Ogni riga è una copia dei dati com'erano in quel momento. Scegli l'ultima in cui era tutto a posto.</p>${nota}
      <ul class="elenco-copie">${viste.map(rigaCopia).join('')}</ul>`, [['Indietro', indietro], ...(resto ? [[`Mostra le altre ${resto}`, () => mostraCopie(copie, scelta, indietro, nota, true)]] : [])], { largo: true,
      dopo: () => $$('[data-copia]').forEach((b) => (b.onclick = () => scelta(copie[Number(b.dataset.copia)]))) });
  }
  async function vediCopie() {
    if (timerSalva) salvaOra();
    await codaFile; await codaFuori;
    let copie = [], nota = '';
    const posti = [cartella];
    if (fuori.cartella) {
      try { if (!(await A.permesso(fuori.cartella, true))) throw new Error('permesso'); posti.push(await fuori.cartella.getDirectoryHandle(A.nomeFuori(stato))); }
      catch (e) { nota = '<p class="tenue">Vedi solo le copie di questo computer: quelle nel secondo posto adesso non sono raggiungibili.</p>'; }
    }
    try { copie = await A.elencoCopie(...posti); }
    catch (e) { return errore('Non riesco a leggere le copie. Riprova tra poco.'); }
    if (!copie.length) return errore('Non ci sono ancora copie: la prima arriva dal secondo giorno di lavoro.');
    apriProtette(copie, (aperte) => mostraCopie(aperte, async (x) => {
      if (!confirm(`Riapro i dati di ${giornoLungo(x.quando)}?\n\nQuello che hai fatto dopo non si vedrà più. I dati di adesso però restano in questo elenco: se cambi idea, li riapri da qui.`)) return;
      if (await ripristina(x.stato, x.quando)) avviso('Fatto: vedi i dati di ' + giornoLungo(x.quando) + '.');
    }, chiudiSchermata, nota), chiudiSchermata);
  }
  // il file dei dati manca o non si legge: si riparte da una copia
  async function copiePerFile(file) {
    let copie = [];
    const posti = [cartella];
    try { if (fuori.cartella && (await A.permesso(fuori.cartella, true))) posti.push(stato ? await fuori.cartella.getDirectoryHandle(A.nomeFuori(stato)) : fuori.cartella); } catch (e) { /* bastano quelle di qui */ }
    try { copie = await A.elencoCopie(...posti); } catch (e) { /* sotto */ }
    if (!copie.length) return errore('Non trovo nessuna copia da riaprire.');
    apriProtette(copie, (aperte) => mostraCopie(aperte, async (x) => {
      try { if (stato) await A.copiaDiSicurezza(cartella, JSON.stringify(stato), 'versione del browser'); }
      catch (e) { return errore('Non riesco a scrivere nella cartella. Non ho cambiato niente.'); }
      stato = x.stato; scheda = 'cruscotto'; await imponiBrowser(file);
      if (!blocco) avviso('Fatto: vedi i dati di ' + giornoLungo(x.quando) + '.');
    }, () => riapriCartella(true)), () => riapriCartella(true));
  }
  // computer nuovo, o dati persi: si parte dalla cartella delle copie
  async function recupera() {
    let posto;
    try { posto = await window.showDirectoryPicker({ id: 'gestionale-copie', mode: 'read' }); }
    catch (e) { if (e.name !== 'AbortError') errore('Non riesco ad aprire la scelta della cartella.'); return; }
    let copie;
    try { copie = await A.elencoCopie(posto); } catch (e) { return errore('Non riesco a leggere questa cartella: scegline un\'altra.'); }
    if (!copie.length) return errore(`Nella cartella "${posto.name}" non trovo copie. Cerca quella che si chiama "Copie mini gestionale" seguita dal nome dell'azienda.`);
    apriProtette(copie, (aperte) => mostraCopie(aperte, (x) => {
      blocco = null; usaStato(x.stato); salva(false); scheda = 'cruscotto';
      chiediDoveSalvare('Dati ritrovati. Dove li salvo?', () => avviso('Dati recuperati. Controlla che ci sia tutto.'));
    }, chiudiSchermata), chiudiSchermata);
  }

  const quando = (iso) => (iso ? new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'data sconosciuta');

  // scelta della cartella: va chiamata da un clic
  async function scegliCartella() {
    let nuova;
    try { nuova = await window.showDirectoryPicker({ id: 'gestionale', mode: 'readwrite', startIn: 'documents' }); }
    catch (e) { if (e.name !== 'AbortError') errore('Non riesco ad aprire la scelta della cartella.'); return; }
    await collegaCartella(nuova);
  }
  // la cartella dei libri è condivisa: i conti e le loro copie non possono starci
  async function neiLibri(nuova) {
    const c = LB && LB.cartella(); if (!c || !(await A.stessoPosto(c, nuova))) return false;
    errore('Questa cartella è condivisa per i libri: chi la usa vedrebbe i conti. Scegline un\'altra.'); return true;
  }
  async function collegaCartella(nuova) {
    try {
      if (await neiLibri(nuova)) return;
      if (!(await A.permesso(nuova, true))) return errore('Senza il permesso di scrittura non posso salvare in quella cartella.');
      if (timerSalva) salvaOra();
      await codaFile;
      const file = await A.leggi(nuova);
      if (file.rovinato) return alert(`Nella cartella "${nuova.name}" c'è un file "${A.NOME_FILE}" che non riesco a leggere. Non lo tocco: scegli un'altra cartella, oppure rimetti al suo posto una delle copie.`);
      if (file.manca) {
        if (!stato) return alert(`Nella cartella "${nuova.name}" non ci sono dati del gestionale. Se cominci adesso, scrivi il nome dell'azienda e premi "Inizia".`);
        const n = modifiche, esito = await A.scrivi(nuova, stato, {});
        if (!esito.ok) return errore('Il file è cambiato mentre lo scrivevo: riprova.');
        cartella = nuova; blocco = null; if (fuori.giaOnline) { fuori = {}; salvaFuori(); } // la cartella nuova potrebbe non essere online
        registraScrittura(esito.rev, n);
        salva(false);
        await A.salvaBrowser({ principale: stato, cartella, note }).catch(() => {});
        disegna(); return avviso(`Da ora i dati si salvano da soli nella cartella "${nuova.name}".`);
      }
      const stessi = cartella && file.rev && file.rev === note.rev && !note.sporco;
      if (stato && !stessi) {
        if (!confirm(`Nella cartella "${nuova.name}" ci sono già i dati di ${file.stato.azienda.nome}, salvati il ${quando(file.salvatoIl)}.\n\nLi apro? I dati che vedi adesso (${stato.azienda.nome}) finiranno in un file dentro "${A.CARTELLA_COPIE}".`)) return;
        await A.copiaDiSicurezza(nuova, JSON.stringify(stato), 'prima di aprire la cartella');
      }
      cartella = nuova; await usaFile(file);
      if (!stessi) { fuori = fuori.cartella ? { cartella: fuori.cartella, dove: fuori.dove, protezione: fuori.protezione, daConvertire: fuori.daConvertire, dal: new Date().toISOString() } : {}; await salvaFuori(); }
      provataFuori = 0; pianificaFuori();
      scheda = 'cruscotto'; disegna(); avviso('Dati aperti dalla cartella.');
    } catch (e) { errore('Non riesco a usare questa cartella: i dati di prima non sono cambiati.'); }
  }
  // riprende il lavoro con la cartella già collegata
  async function riapriCartella(chiedi) {
    try {
      if (!(await A.permesso(cartella, chiedi))) return bloccaPermesso(chiedi);
      const file = await A.leggi(cartella);
      const scelta = A.confronta(file, note, !!stato);
      if (scelta === 'conflitto') return bloccaConflitto(file);
      if (scelta === 'manca' || scelta === 'rovinato') return bloccaFile(scelta, file);
      if (scelta === 'file') await usaFile(file);
      else { blocco = null; note.rev = file.rev; usaStato(stato); salva(false); } // chiusura a metà di un salvataggio
      disegna();
      // il clic su "Apri i miei dati" vale anche per il permesso sulla cartella delle copie
      if (fuori.cartella && !note.sporco && (chiedi || fuori.rev !== note.rev)) copiaFuoriOra(chiedi);
    } catch (e) { bloccaFile(e.name === 'NotFoundError' ? 'cartella' : 'errore'); }
  }
  // scrive nel file i dati di questo browser, mettendo prima da parte quello che c'era
  async function imponiBrowser(file) {
    try {
      if (file && file.testo) await A.copiaDiSicurezza(cartella, file.testo, file.rovinato ? 'file rovinato' : 'versione del file');
      const n = modifiche, esito = await A.scrivi(cartella, stato, note, { forza: true });
      blocco = null; usaStato(stato); registraScrittura(esito.rev, n);
      await A.salvaBrowser({ principale: stato, note }).catch(() => {});
      disegna();
    } catch (e) { errore('Non riesco a scrivere nella cartella. Non ho cambiato niente.'); }
  }
  async function scollegaCartella() {
    cartella = null; note = {}; erroreFile = null; blocco = null; ultimoSalvataggio = null;
    if (stato) { usaStato(stato); stato.daSalvare = true; }
    await A.salvaBrowser({ principale: stato, cartella: null, note: null }).catch(() => {});
    disegna();
  }

  // ---------- schermate che fermano il lavoro ----------
  // azioni: [testo, funzione]; la prima è quella consigliata
  function blocca(titolo, testo, azioni, altro = {}) { blocco = { titolo, testo, azioni, ...altro }; if (!errore.salvataggio) chiudiErrore(); disegna(); window.scrollTo(0, 0); }
  function disegnaBlocco() {
    $('#contenuto').innerHTML = `<div class="benvenuto pannello${blocco.largo ? ' largo' : blocco.ampio ? ' ampio' : ''}" id="blocco"><h1>${esc(blocco.titolo)}</h1>${blocco.testo}
      <div class="modulo${blocco.inColonna ? ' in-colonna' : ''}">${blocco.azioni.map(([t], i) => `<button class="pulsante ${i || blocco.largo ? '' : 'primario'}" data-azione="${i}">${esc(t)}</button>`).join('')}</div></div>`;
    $$('[data-azione]').forEach((b) => (b.onclick = () => blocco.azioni[Number(b.dataset.azione)][1]()));
    if (blocco.dopo) blocco.dopo();
  }
  const altraCartella = ['Scegli un\'altra cartella', () => scegliCartella()];
  const usaCopiaBrowser = ['Lavora sulla copia nel browser', () => { if (confirm('Lavoro sulla copia rimasta nel browser e smetto di salvare nella cartella. Potrebbe non essere aggiornata. Continuo?')) scollegaCartella(); }];
  function bloccaPermesso(negato) {
    blocca('Riprendi il lavoro', `<p>I dati sono nella cartella <b>${esc(cartella.name)}</b>. ${negato ? 'Il permesso non è arrivato: senza, non posso leggerli.' : 'Alla riapertura il browser chiede di confermare il permesso di usarla.'}</p>
      <p class="tenue">Se il browser propone di consentire l'accesso a ogni visita, sceglilo: non lo chiederà più.</p>`, [['Apri i miei dati', () => riapriCartella(true)], altraCartella, ...(stato ? [usaCopiaBrowser] : [])]);
  }
  function bloccaFile(tipo, file) {
    const nome = `<b>${esc(cartella.name)}</b>`;
    const testi = {
      manca: ['Il file dei dati non c\'è più', `<p>Nella cartella ${nome} non trovo "${A.NOME_FILE}". Forse è stato spostato o rinominato: se lo rimetti al suo posto, premi "Riprova".</p>`],
      rovinato: ['Il file dei dati non si legge', `<p>"${A.NOME_FILE}" nella cartella ${nome} è rovinato o è stato modificato con un altro programma. Puoi ripartire da una copia dei giorni scorsi.</p>`],
      cartella: ['Non trovo la cartella dei dati', `<p>La cartella ${nome} è stata spostata, rinominata o cancellata, oppure sta su un disco non collegato.</p>`],
      errore: ['Non riesco a leggere i dati', `<p>Qualcosa impedisce di leggere la cartella ${nome}. Riprova tra poco.</p>`],
    }[tipo];
    const riscrivi = stato && (tipo === 'manca' || tipo === 'rovinato') ? [['Ricrea il file dalla copia nel browser', () => imponiBrowser(file)]] : [];
    const daCopia = tipo === 'manca' || tipo === 'rovinato' ? [['Scegli una copia', () => copiePerFile(file)]] : [];
    blocca(testi[0], testi[1], [['Riprova', () => riapriCartella(true)], ...daCopia, ...riscrivi, altraCartella, ...(stato && !riscrivi.length ? [usaCopiaBrowser] : [])]);
  }
  function bloccaConflitto(file) {
    if (file.rovinato) return bloccaFile('rovinato', file);
    blocca('Ci sono due versioni dei dati', `<p>Il file nella cartella <b>${esc(cartella.name)}</b> è stato cambiato da un'altra persona o da un altro computer (il ${quando(file.salvatoIl)}), e qui ci sono modifiche che non sono ancora nel file. L'app non può unirle.</p>
      <p>Scegli quale tenere. L'altra finisce in un file nella cartella "${A.CARTELLA_COPIE}".</p>`, [
      ['Tieni la versione del file', async () => {
        try { await A.copiaDiSicurezza(cartella, JSON.stringify(stato), 'versione del browser'); await usaFile(file); disegna(); }
        catch (e) { errore('Non riesco a scrivere nella cartella. Non ho cambiato niente.'); }
      }],
      ['Tieni quella di questo browser', () => imponiBrowser(file)],
    ]);
  }
  function disegnaErroreFile() {
    const div = document.createElement('div');
    div.className = 'barra-attenzione'; div.id = 'barraFile';
    div.innerHTML = erroreFile
      ? `<div><b>${esc(erroreFile)}</b> Le ultime modifiche stanno solo in questo browser.</div><button class="pulsante primario piccolo" id="efRiprova">Riprova</button><button class="pulsante piccolo" id="efCartella">Scegli la cartella</button>`
      : '<div><b>I dati stanno solo in questo browser.</b> Scegli una cartella: l\'app li salverà lì da sola, con una copia per ogni giorno di lavoro.</div><button class="pulsante primario piccolo" id="efCartella">Scegli la cartella</button><button class="pulsante piccolo" id="efDopo">Più tardi</button>';
    // un salvataggio fallito resta sempre in cima; l'invito a scegliere la cartella, nel cruscotto, sta con le cose da fare
    const testa = !erroreFile && scheda === 'cruscotto' && $('#adempimenti .testa-adempimenti');
    if (testa) { div.className = 'riga-avviso'; testa.after(div); } else $('#contenuto').prepend(div);
    $('#efCartella').onclick = scegliCartella;
    if ($('#efDopo')) $('#efDopo').onclick = () => { dopo = true; disegna(); };
    if ($('#efRiprova')) $('#efRiprova').onclick = async () => {
      try { if (await A.permesso(cartella, true)) { note.sporco = true; await salvaOra(); } } catch (e) { segnaErroreFile(e); }
      if (erroreFile) errore('Ancora niente da fare: i dati restano nel browser.'); else avviso('Dati salvati nel file.');
    };
  }
  // tornando sulla finestra: se il file è cambiato altrove e qui non c'è lavoro in sospeso, lo ricarica
  async function controllaFile() {
    if (!cartella || !stato || blocco || erroreFile || note.sporco || importazione || moduloFattura || codaAI.length || letturaBuste || moduloBusta || divisione) return;
    try {
      const n = modifiche, file = await A.leggi(cartella);
      if (file.manca || file.rovinato || file.rev === note.rev || note.sporco || n !== modifiche || importazione || moduloFattura || letturaBuste || moduloBusta || divisione) return;
      await usaFile(file); disegna(); avviso('I dati nel file erano cambiati: li ho ricaricati.');
    } catch (e) { segnaErroreFile(e); }
  }
  window.addEventListener('focus', controllaFile);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) return; if (timerSalva) salvaOra(); if (timerFuori) codaFile.then(() => copiaFuoriOra()); });
  window.addEventListener('beforeunload', (e) => {
    if (timerSalva) salvaOra();
    if (cartella && stato && !blocco && note.sporco) e.preventDefault();
  });

  // conferme: spariscono da sole, dopo un tempo che cresce con la lunghezza del testo
  function avviso(testo) {
    if (!errore.salvataggio) chiudiErrore();
    const el = document.createElement('div');
    el.className = 'avviso'; el.textContent = testo;
    $('#avviso').replaceChildren(el);
    clearTimeout(avviso.t); avviso.t = setTimeout(() => el.remove(), Math.max(4000, testo.length * 80));
  }
  // errori: restano finché non li chiudi, correggi il campo indicato o l'operazione riesce
  function errore(testo, ...campi) {
    chiudiErrore();
    clearTimeout(avviso.t); $('#avviso').replaceChildren();
    const el = document.createElement('div'), t = document.createElement('span'), x = document.createElement('button');
    el.className = 'avviso errore'; t.id = 'erroreTesto'; t.textContent = testo;
    x.className = 'pulsante piccolo'; x.id = 'erroreChiudi'; x.textContent = 'Chiudi';
    el.append(t, x); $('#errore').replaceChildren(el);
    errore.campi = campi.filter(Boolean);
    errore.campi.forEach((c) => { c.setAttribute('aria-invalid', 'true'); c.setAttribute('aria-describedby', 'erroreTesto'); });
    x.onclick = () => { const [primo] = errore.campi; chiudiErrore(); if (primo && primo.isConnected) primo.focus(); };
    if (!errore.campi.length) return;
    errore.campi[0].focus();
    // se il campo è in fondo allo schermo il messaggio va in alto, per non coprire lui e il suo pulsante
    $('.messaggi').classList.toggle('in-alto', errore.campi.some((c) => c.getBoundingClientRect().bottom > innerHeight - 150));
  }
  function chiudiErrore() {
    (errore.campi || []).forEach((c) => { c.removeAttribute('aria-invalid'); c.removeAttribute('aria-describedby'); });
    errore.campi = []; errore.salvataggio = false;
    $('#errore').replaceChildren(); $('.messaggi').classList.remove('in-alto');
  }
  ['input', 'change'].forEach((tipo) => document.addEventListener(tipo, (e) => { if ((errore.campi || []).includes(e.target)) chiudiErrore(); }, true));

  // ---------- struttura ----------
  // modulo per le librerie, facoltativo: funziona anche senza i conti, per chi usa solo i libri
  const LB = window.Libri && window.LibriArchivio && window.LibriSchermate, libriAttivi = () => !!LB && LB.attivo();
  const SCHEDE = [
    ['cruscotto', 'Cruscotto'], ['importa', 'Importa'], ['classifica', 'Classifica'], ['movimenti', 'Movimenti'], ['cassa', 'Cassa'],
    ['fatture', 'Fatture'], ['personale', 'Personale'], ['progetti', 'Progetti'], ['libri', 'Libri'], ['conti', 'Conti'], ['voci', 'Voci e regole'], ['dati', 'Esporta e backup'], ['aiuto', 'Aiuto'],
  ];
  const IMPOSTAZIONI = ['conti', 'voci', 'dati']; // si usano di rado: stanno in un menu a parte
  const haCassa = () => stato.conti.some((c) => c.tipo === 'cassa');
  function disegna() {
    if (errore.campi && errore.campi.length) chiudiErrore(); // i campi segnalati stanno per essere ridisegnati
    const dalMenu = $('#schede').contains(document.activeElement);
    disegnaScheda();
    // un titolo per i lettori di schermo, dove la schermata non ne ha già uno
    $('#titoloPagina').textContent = $('#contenuto h1') ? '' : (SCHEDE.find(([id]) => id === scheda) || [])[1] || '';
    $('#titoloPagina').hidden = !$('#titoloPagina').textContent;
    if (dalMenu && $('#schede .attiva')) $('#schede .attiva').focus();
  }
  function disegnaScheda() {
    $('#foglio').replaceChildren(); // la password non deve restare nella pagina
    mostraStatoFile();
    if (blocco) { $('#nomeAzienda').textContent = ''; $('#schede').innerHTML = ''; $('#anno').parentElement.hidden = true; return disegnaBlocco(); }
    $('#nomeAzienda').textContent = stato ? stato.azienda.nome : '';
    if (!stato) { $('#schede').innerHTML = ''; $('#anno').parentElement.hidden = true; return disegnaSenzaConti(); }
    $('#anno').parentElement.hidden = false;
    const anni = new Set(C.anniPresenti(stato).concat((stato.buste || []).map((b) => b.mese.slice(0, 4)))); anni.add(anno);
    $('#anno').innerHTML = [...anni].sort().reverse().map((a) => `<option ${a === anno ? 'selected' : ''}>${a}</option>`).join('');
    const daFare = stato.movimenti.filter((m) => !m.voceId).length;
    if (scheda === 'cassa' && !haCassa()) scheda = 'conti';
    if (scheda === 'progetti' && !stato.usaProgetti) scheda = 'cruscotto';
    if (scheda === 'libri' && !LB) scheda = 'cruscotto';
    const pulsante = ([id, nome]) =>
      `<button data-scheda="${id}" ${id === scheda ? 'class="attiva" aria-current="page"' : ''}>${nome}${id === 'classifica' && daFare ? `<span class="conta">${daFare}<span class="solo-lettore"> da classificare</span></span>` : ''}</button>`;
    // finché i libri non si attivano, la voce sta tra le impostazioni
    const usate = IMPOSTAZIONI.concat(LB && !libriAttivi() ? 'libri' : []), inImpostazioni = usate.includes(scheda);
    $('#schede').innerHTML = SCHEDE.filter(([id]) => (id !== 'cassa' || haCassa()) && (id !== 'progetti' || stato.usaProgetti) && (id !== 'libri' || LB) && !usate.includes(id) && id !== 'aiuto').map(pulsante).join('')
      + `<div class="impostazioni"><button id="apriImpostazioni" aria-expanded="false" aria-controls="menuImpostazioni"${inImpostazioni ? ' class="attiva"' : ''}>Impostazioni <span aria-hidden="true">▾</span></button>
        <div id="menuImpostazioni" hidden>${SCHEDE.filter(([id]) => usate.includes(id)).map(pulsante).join('')}</div></div>`
      + pulsante(SCHEDE.find(([id]) => id === 'aiuto'));
    $('#apriImpostazioni').onclick = () => menuImpostazioni($('#menuImpostazioni').hidden);
    ({ cruscotto: disegnaCruscotto, movimenti: disegnaMovimenti, cassa: disegnaCassa, fatture: disegnaFatture, personale: disegnaPersonale, progetti: disegnaProgetti, libri: () => LB.disegna($('#contenuto')), importa: disegnaImporta, classifica: disegnaClassifica, conti: disegnaConti, voci: disegnaVoci, dati: disegnaDati, aiuto: disegnaAiuto })[scheda]();
    if (scheda === 'aiuto' || scheda === 'libri') return;
    // nel cruscotto, dopo la prima importazione, guida e backup sono già tra i prossimi adempimenti
    const giaDetto = scheda === 'cruscotto' && stato.movimenti.length > 0;
    if (!giaDetto) disegnaGuida();
    if (erroreFile || (!cartella && A.supportato() && !dopo)) disegnaErroreFile();
    else if (!cartella && !giaDetto) disegnaPromemoria();
  }

  // chi usa solo i libri non ha un archivio dei conti: vede la scheda Libri e l'Aiuto
  function disegnaSenzaConti() {
    if (scheda === 'aiuto') return disegnaAiuto();
    if (!LB || (scheda !== 'libri' && !libriAttivi())) return disegnaBenvenuto();
    scheda = 'libri'; $('#nomeAzienda').textContent = 'Solo libri';
    $('#schede').innerHTML = `<button data-scheda="libri" class="attiva" aria-current="page">Libri</button><button data-scheda="aiuto">Aiuto</button>`;
    LB.disegna($('#contenuto'));
  }

  function menuImpostazioni(apri) {
    const m = $('#menuImpostazioni'); if (!m || m.hidden === !apri) return;
    m.hidden = !apri; $('#apriImpostazioni').setAttribute('aria-expanded', String(apri));
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('.impostazioni')) menuImpostazioni(false); });
  document.addEventListener('focusin', (e) => { if (!e.target.closest('.impostazioni')) menuImpostazioni(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !$('#menuImpostazioni') || $('#menuImpostazioni').hidden) return;
    menuImpostazioni(false); $('#apriImpostazioni').focus();
  });

  // ---------- percorso guidato ----------
  const ISTRUZIONI = {
    conti: ['conti', 'Comincia dal conto in banca. Se usi anche una carta di credito o PayPal, aggiungili adesso.'],
    importa: ['importa', 'Scarica dal sito della banca i movimenti in Excel o CSV, dal giorno del saldo iniziale in poi, e caricali nella scheda Importa.'],
    classifica: ['classifica', 'I movimenti simili sono già raggruppati: scegli una voce per ogni gruppo. Comincia dai gruppi più numerosi.'],
    verifica: ['conti', "Scrivi nella scheda Conti il saldo finale che leggi sull'estratto: se torna, i dati sono completi."],
  };
  const quandoBackup = () => (stato.ultimoBackup ? 'Ultimo backup: ' + new Date(stato.ultimoBackup).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Non risulta ancora nessun backup');
  function disegnaPromemoria() {
    if (!C.serveBackup(stato)) return;
    const div = document.createElement('div');
    div.className = 'barra-attenzione'; div.id = 'promemoria';
    div.innerHTML = `<div><b>${quandoBackup()}${stato.ultimoBackup ? ', poi hai fatto altre modifiche' : ''}.</b> I dati stanno solo in questo browser: salvane una copia su file.</div>
      <button class="pulsante primario piccolo" id="pbSalva">Salva backup</button><button class="pulsante piccolo" id="pbDopo">Più tardi</button>`;
    $('#contenuto').prepend(div);
    $('#pbSalva').onclick = salvaBackup;
    $('#pbDopo').onclick = () => { stato.backupRimandato = new Date(Date.now() + 86400000).toISOString(); salva(false); disegna(); };
  }
  function salvaBackup() {
    Object.assign(stato, { ultimoBackup: new Date().toISOString(), daSalvare: false, importatoDopoBackup: false, backupRimandato: null });
    scarica(new Blob([JSON.stringify(stato)], { type: 'application/json' }), `backup ${stato.azienda.nome} ${new Date().toISOString().slice(0, 10)}.json`);
    salva(false); disegna();
    avviso('Backup scaricato, di solito nella cartella Download. Spostalo in un posto sicuro.');
  }
  function disegnaGuida() {
    if (stato.guidaChiusa) return;
    const passi = C.passiAvvio(stato);
    const ora = passi.find((p) => !p.fatto);
    const div = document.createElement('div');
    div.className = 'guida';
    div.innerHTML = `<div class="passi">${passi.map((p, i) => `<button class="passo ${p.fatto ? 'fatto' : p === ora ? 'ora' : ''}" data-scheda="${ISTRUZIONI[p.id][0]}"><span>${p.fatto ? '✓' : i + 1}</span>${p.nome}</button>`).join('')}</div>
      <div class="guida-testo">${ora ? `${ISTRUZIONI[ora.id][1]}${ora.manca && ora.manca.length ? ` <b>Manca: ${esc(ora.manca.join(', '))}.</b>` : ''}` : `<b>Hai finito la preparazione.</b> ${cartella ? "I dati si salvano da soli nella cartella che hai scelto." : "Salva un backup dalla scheda Esporta e backup."} Dal prossimo mese basta importare i nuovi movimenti.`}
      <button class="pulsante piccolo" id="gChiudi">${ora ? 'Nascondi la guida' : 'Chiudi'}</button></div>`;
    $('#contenuto').prepend(div);
    $('#gChiudi').onclick = () => { stato.guidaChiusa = true; salva(false); disegna(); };
  }

  // ---------- classificazione per gruppi ----------
  // nome completo di una voce, con la madre se è una sottovoce
  const nomeDi = (id) => { const v = stato.voci.find((x) => x.id === id); return v ? C.nomeVoce(stato, v) : '?'; };
  function bannerAnnulla() {
    return annullabile ? `<div class="aiuto" role="status" style="margin:0 0 14px">${annullabile.ids.size === 1 ? '1 movimento messo' : annullabile.ids.size + ' movimenti messi'} in <b>${esc(nomeDi(annullabile.voceId))}</b>${annullabile.regolaId ? `. Ci andranno anche i prossimi che contengono <b>${esc(annullabile.testo)}</b>` : annullabile.testo ? ` (${esc(annullabile.testo)})` : ''}. <button class="pulsante piccolo" id="gAnnulla">Annulla</button></div>` : '';
  }
  function collegaAnnulla() {
    if ($('#gAnnulla')) $('#gAnnulla').onclick = () => { 
      const { ids } = annullabile;
      C.annullaGruppo(stato, annullabile); annullabile = null; salva(); disegna();
      if (scheda === 'classifica') vaiAlGruppo(C.gruppiDaClassificare(stato).findIndex((g) => g.movimenti.some((m) => ids.has(m.id))));
    };
  }
  // dopo una scelta la pagina si ridisegna: il cursore va al gruppo che ha preso il posto di quello appena sistemato
  function vaiAlGruppo(i) {
    const menu = $$('.gVoce'), el = menu[Math.max(0, Math.min(i, menu.length - 1))] || $('#contenuto .pannello [data-scheda="cruscotto"]');
    if (el) vaiA(el);
  }
  function vaiA(el) {
    el.focus({ preventScroll: true });
    (el.closest('tr') || el).scrollIntoView({ block: 'nearest' });
  }
  // addebiti della carta che la banca chiama con un altro nome: l'app li propone, chi la usa conferma
  function bannerAddebiti() {
    return C.addebitiDaRiconoscere(stato).map(({ movimento: m, carta, spese }) => `<div class="aiuto addebito-carta" data-addebito="${m.id}" style="margin:0 0 14px"><b>È l'addebito di ${esc(carta.nome)}?</b> Il ${dataIt(C.dataContabile(m))} sono usciti dalla banca ${euro(-m.importo)} € ("${esc(m.descrizione)}"), quanto ${spese === 1 ? 'la spesa' : `le ${spese} spese`} della carta. Se è lo stesso pagamento, conferma: altrimenti lo conti due volte.
      <span class="modulo" style="margin-top:8px"><button class="pulsante piccolo primario" data-addebito-si>Sì, è l'addebito</button><button class="pulsante piccolo" data-addebito-no>No, è un'altra spesa</button></span></div>`).join('');
  }
  function collegaAddebiti() {
    $$('[data-addebito]').forEach((div) => {
      const x = C.addebitiDaRiconoscere(stato).find((y) => y.movimento.id === div.dataset.addebito);
      $('[data-addebito-si]', div).onclick = () => { Object.assign(x.movimento, { voceId: x.voceId, origine: 'manuale' }); annullabile = null; salva(); disegna(); avviso('Addebito riconosciuto: le spese della carta contano una volta sola.'); };
      $('[data-addebito-no]', div).onclick = () => { stato.addebitiEsclusi = (stato.addebitiEsclusi || []).concat(x.movimento.id); salva(); disegna(); };
    });
  }
  function disegnaClassifica() {
    const gruppi = C.gruppiDaClassificare(stato);
    const conti = new Map(stato.conti.map((c) => [c.id, c.nome]));
    const n = gruppi.reduce((s, g) => s + g.movimenti.length, 0);
    const fatto = bannerAnnulla() + bannerAddebiti();
    if (!n) {
      $('#contenuto').innerHTML = `<div class="pannello">${fatto}<h2>Classifica</h2><p>${stato.movimenti.length ? 'Tutti i movimenti sono classificati. Per rivederli o correggerli vai alla scheda Movimenti.' : 'Qui compariranno i movimenti da classificare, dopo la prima importazione.'}</p><button class="pulsante primario" data-scheda="${stato.movimenti.length ? 'cruscotto' : 'importa'}">${stato.movimenti.length ? 'Vai al cruscotto' : 'Importa i movimenti'}</button></div>`;
    } else {
      $('#contenuto').innerHTML = `
      <div class="pannello">${fatto}
        <h2>${n === 1 ? '1 movimento da classificare' : `${n} movimenti da classificare, in ${gruppi.length === 1 ? '1 gruppo' : gruppi.length + ' gruppi'}`}</h2>
        <p class="tenue">Scegli la voce una volta sola per tutto il gruppo. Con "Ricorda" vale anche per i prossimi movimenti che contengono il testo in grassetto. Se in un gruppo ci sono cose diverse, apri l'elenco e scegli movimento per movimento.</p>
        ${stato.regoleComuni ? '' : '<p><button class="pulsante" id="gComuni">Riconosci da solo canoni, commissioni e interessi</button></p>'}
        <div class="tabella-scorre"><table><thead><tr><th>Gruppo</th><th>Conto</th><th class="num">Movimenti</th><th class="num">Totale €</th><th>Voce</th><th>Ricorda</th></tr></thead><tbody>
        ${gruppi.map((g, i) => `<tr data-gruppo="${i}"><td><button class="apri" aria-expanded="${aperti.has(g.id)}">${aperti.has(g.id) ? '▾' : '▸'} <b>${esc(g.testo)}</b></button>
            <div class="desc tenue piccolo" title="${esc(g.movimenti[0].descrizione)}">${esc(g.movimenti[0].descrizione)}</div>
            ${g.misto ? '<div class="piccolo nota-misto">Un F24 può contenere IVA, ritenute o contributi: apri l\'elenco, poi scegli la voce o premi Dividi.</div>' : C.testoGenerico(g.testo) ? '<div class="piccolo nota-misto">Testo troppo generico per una regola: prenderebbe anche movimenti diversi. Apri l\'elenco e controlla che siano dello stesso tipo.</div>' : ''}</td>
          <td class="piccolo">${esc(conti.get(g.contoId))}</td><td class="num">${g.movimenti.length}</td><td class="num ${g.segno === '+' ? 'pos' : 'neg'}">${euro(g.totale)}</td>
          <td><select class="gVoce da-fare" aria-label="Voce per ${esc(g.testo)}">${opzioniVoci('', null, g.segno)}</select></td><td><input type="checkbox" class="gRicorda" aria-label="Ricorda per i prossimi movimenti che contengono ${esc(g.testo)}" ${g.misto || C.testoGenerico(g.testo) ? '' : 'checked'}></td></tr>
          ${aperti.has(g.id) ? g.movimenti.map((m) => `<tr class="dettaglio"><td class="desc" title="${esc(m.descrizione)}">${dataIt(C.dataContabile(m))} · ${esc(m.descrizione)}</td><td></td><td></td><td class="num">${euro(m.importo)}</td><td><select data-singolo="${m.id}" aria-label="Voce per questo movimento">${opzioniVoci('', null, segnoDi(m.importo))}</select></td><td><button class="pulsante piccolo" data-dividi="${m.id}">Dividi</button></td></tr>${rigaDivisione(m, 6)}`).join('') : ''}`).join('')}
        </tbody></table></div>
      </div>`;
    }
    collegaAnnulla(); collegaDivisione(); collegaAddebiti();
    if ($('#gComuni')) $('#gComuni').onclick = () => { C.aggiungiRegoleComuni(stato); const k = C.applicaRegole(stato); salva(); disegna(); avviso(`${k} movimenti classificati.`); };
    $$('tr[data-gruppo]').forEach((tr) => {
      const g = gruppi[Number(tr.dataset.gruppo)];
      $('.apri', tr).onclick = () => { if (!aperti.delete(g.id)) aperti.add(g.id); disegna(); };
      $('.gVoce', tr).onchange = (e) => {
        if (!e.target.value) return;
        if (!versoConfermato(e.target.value, g.movimenti.map((m) => m.importo))) { e.target.value = ''; return; }
        annullabile = C.classificaGruppo(stato, g, e.target.value, $('.gRicorda', tr).checked);
        salva(); disegna(); vaiAlGruppo(Number(tr.dataset.gruppo));
      };
    });
    $$('[data-singolo]').forEach((s) => (s.onchange = () => {
      const m = stato.movimenti.find((x) => x.id === s.dataset.singolo);
      if (!versoConfermato(s.value, [m.importo])) { s.value = ''; return; }
      const posto = $$('[data-singolo]').indexOf(s), gruppo = Number($$('tr[data-gruppo]').filter((x) => x.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING).pop().dataset.gruppo);
      m.voceId = s.value || null; m.origine = m.voceId ? 'manuale' : null;
      annullabile = null; salva(); disegna();
      const altri = $$('[data-singolo]');
      if (altri.length) vaiA(altri[Math.min(posto, altri.length - 1)]); else vaiAlGruppo(gruppo);
    }));
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-scheda]');
    if (b) { scheda = b.dataset.scheda; vistaFornitori = false; disegna(); window.scrollTo(0, 0); }
  });
  $('#anno').addEventListener('change', (e) => { anno = e.target.value; if (stato) { stato.annoScelto = anno; salva(false); } disegna(); });

  // ---------- benvenuto ----------
  function disegnaBenvenuto() {
    $('#contenuto').innerHTML = `
      <div class="benvenuto pannello">
        <h1>Ti do il benvenuto</h1>
        <p class="tenue">Il mini gestionale legge gli estratti della banca, della carta e delle piattaforme di pagamento e ti dice dove vanno i soldi. I dati restano su questo computer${A.supportato() ? ', in una cartella che scegli tu' : ''}.</p>
        <label class="campo" for="bNome"><span>Nome dell'azienda o dell'ente</span><input type="text" id="bNome" placeholder="Es. Rossi Srl"></label>
        <div class="scelta">
          <label><input type="radio" name="modello" value="impresa" checked><div><b>Piccola impresa</b><div class="tenue piccolo">Voci essenziali: vendite, contributi, servizi, consulenti, personale, F24, IVA, banca...</div></div></label>
          <label><input type="radio" name="modello" value="ets"><div><b>Associazione o ente del Terzo settore</b><div class="tenue piccolo">Voci del rendiconto per cassa (Modello D).</div></div></label>
        </div>
        <div class="modulo">
          <button class="pulsante primario" id="bInizia">Inizia</button>
          <button class="pulsante" data-scheda="aiuto">Leggi le istruzioni</button>
        </div>
        ${LB ? '<p class="sotto">Lavori in libreria e non segui i conti? <button class="come-link" data-scheda="libri">Uso solo i libri</button></p>' : ''}
        <h2 class="gia-dati">Hai già dei dati?</h2>
        <div class="modulo">
          ${A.supportato() ? '<button class="pulsante" id="bCartella">Apri la cartella dei dati</button>' : ''}
          ${A.supportato() ? '<button class="pulsante" id="bRecupera">Recupera da una copia</button>' : ''}
          <label class="pulsante">Apri un backup<input type="file" id="bApri" accept=".json" class="file-nascosto"></label>
        </div>
        ${A.supportato() ? '<p class="tenue piccolo sotto">Computer nuovo, o dati persi? Premi "Recupera da una copia" e scegli la cartella delle copie su Google Drive, sulla chiavetta o dove la tenevi.</p>' : ''}
      </div>`;
    $('#bInizia').onclick = () => {
      const modello = $('input[name=modello]:checked').value;
      stato = C.nuovoStato(modello, $('#bNome').value.trim() || 'La mia azienda');
      salva(); scheda = 'conti';
      chiediDoveSalvare('Dove salvo i dati?', () => avviso(cartella ? 'Dati salvati nella cartella. Ora aggiungi i tuoi conti.' : 'Per cominciare aggiungi i tuoi conti.'));
    };
    if ($('#bCartella')) $('#bCartella').onclick = scegliCartella;
    if ($('#bRecupera')) $('#bRecupera').onclick = recupera;
    $('#bApri').onchange = (e) => apriBackup(e.target.files[0]);
  }
  function chiediDoveSalvare(titolo, poi) {
    const avanti = () => { blocco = null; salva(false); disegna(); poi(); };
    if (!A.supportato()) return avanti();
    blocca(titolo, `<p>Scegli una cartella sul computer, oppure creane una nuova, per esempio "Contabilità" dentro Documenti. L'app ci salva i dati a ogni modifica e tiene una copia per ogni giorno di lavoro.</p>
      <p class="tenue">Il browser ti chiederà il permesso di modificare i file in quella cartella. Usa una cartella per ogni azienda.</p>`, [
      ['Scegli la cartella', async () => { await scegliCartella(); if (cartella) poi(); }],
      ['Più tardi', () => { dopo = true; avanti(); }]]);
  }

  // ---------- aiuto ----------
  function disegnaAiuto() {
    $('#contenuto').innerHTML = `
      ${stato ? '' : '<p><button class="pulsante" data-scheda="cruscotto">← Torna all\'inizio</button></p>'}
      <div class="pagina-aiuto">
        <nav class="pannello indice-aiuto" aria-label="Argomenti"><h2>Aiuto</h2>${window.AIUTO.map(([id, t]) => `<a href="#aiuto-${id}">${t}</a>`).join('')}</nav>
        <div>${window.AIUTO.map(([id, t, html]) => `<section class="pannello" id="aiuto-${id}"><h2>${t}</h2>${html}${id === 'inizio' && stato && stato.guidaChiusa ? '<p><button class="pulsante" id="gRiapri">Riapri la guida</button></p>' : ''}</section>`).join('')}</div>
      </div>`;
    if ($('#gRiapri')) $('#gRiapri').onclick = () => {
      stato.guidaChiusa = false; salva(false);
      // nel cruscotto la guida non compare dopo la prima importazione: si va alla scheda del passo da fare
      const ora = C.passiAvvio(stato).find((p) => !p.fatto);
      scheda = ora ? ISTRUZIONI[ora.id][0] : 'conti'; disegna(); window.scrollTo(0, 0);
      const passo = $('.passo.ora') || $('.passo'); if (passo) passo.focus();
    };
    $$('.indice-aiuto a').forEach((a) => (a.onclick = (e) => { e.preventDefault(); $(a.getAttribute('href')).scrollIntoView({ behavior: 'smooth' }); }));
  }

  $('#versione').textContent = window.VERSIONE;
  $('#versione').onclick = () => {
    if (blocco) return;
    scheda = 'aiuto'; disegna(); $('#aiuto-versioni').scrollIntoView();
  };

  // ---------- adempimenti ----------
  let scegliScadenze = false; // pannello delle scelte aperto
  let tuttoAnno = false; // 12 mesi invece di 60 giorni
  let fattoAnnullabile = null; // ultimo adempimento segnato come fatto
  let adempimentiAperti = false; // vista completa invece della striscia compatta
  const IN_EVIDENZA = 3; // adempimenti mostrati nella vista compatta
  function pulsantiAdempimento(x, elenco) {
    if (x.id === 'copie') return `<button class="pulsante piccolo primario" id="adCopie">${x.azione}</button>`;
    return `${x.scheda ? `<button class="pulsante piccolo" data-scheda="${x.scheda}"${x.filtroFatture ? ` data-ad-fatture="${elenco.indexOf(x)}" aria-label="Apri le fatture: ${esc(x.nome)}"` : ''}>${x.azione}</button>` : ''}${x.chiave || x.coperto ? `<button class="pulsante piccolo" data-fatto="${elenco.indexOf(x)}" aria-label="Segna come fatto: ${esc(x.nome)}${x.compito ? '' : ', ' + dataIt(x.data)}" ${x.coperto ? 'title="Se il conto non ha avuto movimenti"' : ''}>Fatto</button>` : ''}`;
  }
  // compiti senza scadenza: né data né colore
  const daFareAdesso = (compiti, elenco) => (compiti.length ? `<h3>Da fare</h3><ul class="compiti">${compiti.map((x) => `<li>
      <span class="cosa">${esc(x.nome)}<span class="tenue piccolo">${esc(x.dettaglio)}</span></span><span class="azioni">${pulsantiAdempimento(x, elenco)}</span></li>`).join('')}</ul>` : '');
  // striscia compatta: i più urgenti su una riga ciascuno, il resto dietro un pulsante
  function adempimentiCompatti(elenco, d) {
    const { compiti, scadenze } = S.separa(elenco);
    const conta = (l) => scadenze.filter((x) => x.livello === l).length;
    const sintesi = [['scaduto', conta('scaduto'), (n) => n === 1 ? '1 scaduta' : n + ' scadute'],
      ['vicino', conta('vicino'), (n) => n + ' entro 7 giorni'], ['avvicina', conta('avvicina'), (n) => n + ' entro 30 giorni']]
      .filter(([, n]) => n).map(([l, n, t]) => `<span class="scadenza ${l}">${t(n)}</span>`).join('');
    const primi = scadenze.slice(0, IN_EVIDENZA), altri = scadenze.length - primi.length;
    const senzaFiscali = !Object.keys(d.fiscali).length;
    return `<div class="pannello compatto" id="adempimenti">
      <div class="testa-adempimenti"><h2>Prossimi adempimenti</h2><div class="sintesi">${sintesi}</div>
        <div class="modulo"><button class="pulsante piccolo" id="adApri" aria-expanded="false">${altri ? `Tutte le scadenze (${scadenze.length})` : 'Apri'}</button><button class="pulsante piccolo" id="adScegli" aria-expanded="false">Scegli le scadenze</button></div></div>
      ${fattoAnnullabile ? `<div class="aiuto" style="margin:8px 0">Segnato come fatto: <b>${esc(fattoAnnullabile.nome)}</b>. <button class="pulsante piccolo" id="adAnnulla">Annulla</button></div>` : ''}
      ${daFareAdesso(compiti, elenco)}
      ${primi.length ? `${compiti.length ? '<h3>Scadenze</h3>' : ''}<ul class="adempimenti righe">${primi.map((x) => `<li class="${x.livello}"${x.dettaglio ? ` title="${esc(x.dettaglio)}"` : ''}>
        <span class="quando"><b>${dataIt(x.data)}</b> <span class="scadenza ${x.livello}">${x.testo}</span></span>
        <span class="cosa">${esc(x.nome)}${x.tipo === 'fiscale' ? ' <span class="etichetta-tipo">fiscale</span>' : x.fattura ? ' <span class="etichetta-tipo">fattura</span>' : ''}</span>
        <span class="azioni">${pulsantiAdempimento(x, elenco)}</span></li>`).join('')}</ul>`
        : `<p class="tenue piccolo altri">Nessuna scadenza nei prossimi 60 giorni.${senzaFiscali ? ' Premi "Scegli le scadenze" per aggiungere quelle fiscali.' : ''}</p>`}
      ${primi.length && (altri > 0 || senzaFiscali) ? `<p class="tenue piccolo altri">${altri > 0 ? `${altri === 1 ? 'Un\'altra' : `Altre ${altri}`} nei prossimi 60 giorni.` : ''}${senzaFiscali ? ' Nessuna scadenza fiscale scelta.' : ''}</p>` : ''}
    </div>`;
  }
  function pannelloAdempimenti() {
    const elenco = S.adempimenti(stato, S.dataLocale(), tuttoAnno ? 365 : 60, compitoCopie());
    const { compiti, scadenze } = S.separa(elenco);
    const d = S.dati(stato), scaduti = scadenze.filter((x) => x.livello === 'scaduto').length;
    if (!adempimentiAperti && !scegliScadenze) return adempimentiCompatti(elenco, d);
    const righe = (tipo, vuoto) => {
      const r = scadenze.filter((x) => x.tipo === tipo);
      if (!r.length) return `<p class="tenue">${vuoto}</p>`;
      return `<ul class="adempimenti">${r.map((x) => `<li class="${x.livello}">
        <div class="quando"><b>${dataIt(x.data)}</b><span class="scadenza ${x.livello}">${x.testo}</span></div>
        <div class="cosa"><b>${esc(x.nome)}</b>${x.dettaglio ? `<div class="tenue piccolo">${esc(x.dettaglio)}</div>` : ''}</div>
        <div class="azioni">${pulsantiAdempimento(x, elenco)}</div></li>`).join('')}</ul>`;
    };
    return `<div class="pannello" id="adempimenti">
      <div class="testa-adempimenti"><h2>Prossimi adempimenti${scaduti ? ` <span class="scadenza scaduto">${scaduti === 1 ? '1 scaduta' : scaduti + ' scadute'}</span>` : ''}</h2>
        <div class="modulo"><button class="pulsante piccolo" id="adChiudi">Riduci</button><button class="pulsante piccolo" id="adTutto">${tuttoAnno ? 'Mostra solo 60 giorni' : 'Mostra 12 mesi'}</button><button class="pulsante piccolo" id="adScegli" aria-expanded="${scegliScadenze}">${scegliScadenze ? 'Chiudi le scelte' : 'Scegli le scadenze'}</button></div></div>
      ${fattoAnnullabile ? `<div class="aiuto" style="margin:0 0 14px">Segnato come fatto: <b>${esc(fattoAnnullabile.nome)}</b>. <button class="pulsante piccolo" id="adAnnulla">Annulla</button></div>` : ''}
      ${scegliScadenze ? pannelloScelte(d) : ''}
      ${daFareAdesso(compiti, elenco)}
      <div class="griglia g2">
        <div><h3>Fatture e scadenze tue</h3>${righe('operativo', 'Nessuna scadenza nei prossimi ' + (tuttoAnno ? '12 mesi.' : '60 giorni.'))}</div>
        <div><h3>Scadenze fiscali</h3>${righe('fiscale', Object.keys(d.fiscali).length ? 'Nessuna scadenza nei prossimi ' + (tuttoAnno ? '12 mesi.' : '60 giorni.') : 'Premi "Scegli le scadenze" e indica quelle che ti riguardano.')}
          <p class="tenue piccolo" style="margin-top:10px">Date ordinarie, senza proroghe. Conferma con il commercialista.</p></div>
      </div></div>`;
  }
  function pannelloScelte(d) {
    const RIPETI = { '': 'una volta', mensile: 'ogni mese', trimestrale: 'ogni trimestre', annuale: 'ogni anno' };
    return `<div class="scelte-scadenze">
      <h3>Quali scadenze fiscali ti riguardano?</h3>
      <div class="griglia g2">${S.fiscaliPer(stato).map((f) => `<label><input type="checkbox" class="adFisc" value="${f.id}" ${d.fiscali[f.id] ? 'checked' : ''}><span><b>${f.nome}</b><span class="tenue piccolo">${f.spiega}</span></span></label>`).join('')}</div>
      <h3>Aggiungi una scadenza tua</h3>
      <div class="modulo">
        <label class="campo" for="adNome"><span>Che cosa</span><input type="text" id="adNome" placeholder="Es. Rata assicurazione"></label>
        <label class="campo" for="adTipo"><span>Tipo</span><select id="adTipo"><option value="operativo">operativa</option><option value="fiscale">fiscale</option></select></label>
        <label class="campo" for="adData"><span>Data</span><input type="date" id="adData"></label>
        <label class="campo" for="adRipeti"><span>Si ripete</span><select id="adRipeti">${Object.entries(RIPETI).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <button class="pulsante primario" id="adAggiungi">Aggiungi</button>
      </div>
      ${d.propri.length ? `<ul class="propri">${d.propri.map((p) => `<li>${esc(p.nome)}, ${RIPETI[p.ripeti]}${p.ripeti ? ' dal' : ', il'} ${dataIt(p.data)} <button class="pulsante piccolo pericolo" data-togli-scadenza="${p.id}">Togli</button></li>`).join('')}</ul>` : ''}
    </div>`;
  }
  function collegaAdempimenti() {
    const elenco = S.adempimenti(stato, S.dataLocale(), tuttoAnno ? 365 : 60, compitoCopie()), d = S.dati(stato);
    if ($('#adApri')) $('#adApri').onclick = () => { adempimentiAperti = true; disegna(); };
    if ($('#adChiudi')) $('#adChiudi').onclick = () => { adempimentiAperti = false; scegliScadenze = false; tuttoAnno = false; disegna(); };
    if ($('#adTutto')) $('#adTutto').onclick = () => { tuttoAnno = !tuttoAnno; disegna(); };
    if ($('#adCopie')) $('#adCopie').onclick = () => (fuori.cartella ? riprovaFuori() : guidaFuori());
    $('#adScegli').onclick = () => { scegliScadenze = !scegliScadenze; if (scegliScadenze) adempimentiAperti = true; disegna(); };
    // il pulsante porta alla scheda Fatture già filtrata; il cambio di scheda lo fa il gestore generale
    $$('[data-ad-fatture]').forEach((b) => (b.onclick = () => {
      const f = elenco[Number(b.dataset.adFatture)].filtroFatture; parteFatture = 'elenco';
      Object.assign(filtriF, { direzione: '', stato: '', anno: '', testo: '' }, f); fatturaAperta = null;
    }));
    $$('[data-fatto]').forEach((b) => (b.onclick = () => { fattoAnnullabile = S.segnaFatto(stato, elenco[Number(b.dataset.fatto)]); salva(); disegna(); }));
    if ($('#adAnnulla')) $('#adAnnulla').onclick = () => { S.annullaFatto(stato, fattoAnnullabile); fattoAnnullabile = null; salva(); disegna(); };
    $$('.adFisc').forEach((c) => (c.onchange = () => {
      S.scegliFiscali(stato, $$('.adFisc').filter((x) => x.checked).map((x) => x.value));
      const id = c.value; salva(); disegna(); $(`.adFisc[value="${id}"]`).focus();
    }));
    if ($('#adAggiungi')) $('#adAggiungi').onclick = () => {
      const nome = $('#adNome').value.trim(), data = $('#adData').value;
      if (!nome || !data) return errore('Scrivi che cosa scade e la data.', !nome && $('#adNome'), !data && $('#adData'));
      S.aggiungiProprio(stato, { nome, tipo: $('#adTipo').value, data, ripeti: $('#adRipeti').value });
      salva(); disegna(); avviso('Scadenza aggiunta.');
    };
    $$('[data-togli-scadenza]').forEach((b) => (b.onclick = () => { d.propri = d.propri.filter((p) => p.id !== b.dataset.togliScadenza); fattoAnnullabile = null; salva(); disegna(); }));
  }

  // le voci usate di recente compaiono in cima quando si apre un menu (scegli-voce.js)
  if (window.ScegliVoce) window.ScegliVoce.avvia({
    recenti: () => (stato && stato.vociRecenti) || [],
    usata: (id) => { if (!stato) return; stato.vociRecenti = [id, ...(stato.vociRecenti || []).filter((x) => x !== id)].slice(0, 12); salva(false); },
  });

  // ---------- cruscotto ----------
  // passando su un mese, o arrivandoci con il tasto Tab, la legenda mostra gli importi di quel mese
  function collegaGrafico(rep) {
    const el = $('#letturaGrafico'); if (!$('.grafico svg')) return;
    const scrivi = (i) => {
      const m = i == null ? null : rep.mesi[i];
      el.innerHTML = `<span class="chiave-entrate">Entrate${m ? ` <b>${euro(m.entrate)} €</b>` : ''}</span><span class="chiave-uscite">Uscite${m ? ` <b>${euro(m.uscite)} €</b>` : ''}</span>${m ? `<span>${MESI[i]} ${anno}</span>` : ''}`;
    };
    scrivi(null);
    $$('.mese-grafico').forEach((g) => { const i = Number(g.dataset.mese); g.onmouseenter = g.onfocus = () => scrivi(i); g.onmouseleave = g.onblur = () => scrivi(null); });
  }
  const vociAperte = new Set(); // voci di cui si vedono le sottovoci, nel cruscotto e nella scheda Voci
  const freccia = (id, nome) => `<button class="come-freccia" data-apri-voce="${id}" aria-expanded="${vociAperte.has(id)}" aria-label="Sottovoci di ${esc(nome)}">${vociAperte.has(id) ? '▾' : '▸'}</button>`;
  const collegaFrecce = () => $$('[data-apri-voce]').forEach((b) => (b.onclick = () => {
    const id = b.dataset.apriVoce, y = window.scrollY;
    if (!vociAperte.delete(id)) vociAperte.add(id);
    disegna(); window.scrollTo(0, y);
  }));
  const righeSotto = (r) => (vociAperte.has(r.voce.id) ? r.sotto : []);
  const nomeSotto = (x) => (x.voce.madre ? esc(x.voce.codice + ' ' + x.voce.nome) : 'Senza sottovoce');
  function tabellaVoci(righe, tipo, daClassificare) {
    const sel = righe.filter((r) => r.voce.tipo === tipo);
    if (!sel.length && !daClassificare) return `<p class="tenue">Nessuna ${tipo} nel ${anno}.</p>`;
    let html = '<table><thead><tr><th>Voce</th><th class="num">Movimenti</th><th class="num">Totale €</th></tr></thead><tbody>';
    let gruppo = null, tot = 0;
    sel.forEach((r) => {
      if (r.voce.gruppo !== gruppo) { gruppo = r.voce.gruppo; html += `<tr class="gruppo"><td colspan="3">${esc(gruppo)}</td></tr>`; }
      tot += r.totale;
      html += `<tr><td>${r.sotto.length ? freccia(r.voce.id, r.voce.nome) : ''}<a href="#" data-filtra-voce="${r.voce.id}">${esc(r.voce.codice)} ${esc(r.voce.nome)}</a></td><td class="num">${r.n}</td><td class="num">${euro(r.totale)}</td></tr>`;
      righeSotto(r).forEach((x) => (html += `<tr class="sottovoce"><td><a href="#" data-filtra-voce="${x.voce.madre ? '' : '='}${x.voce.id}">${nomeSotto(x)}</a></td><td class="num">${x.n}</td><td class="num">${euro(x.totale)}</td></tr>`));
    });
    // così il totale è lo stesso dell'indicatore in cima
    if (daClassificare) { tot += daClassificare; html += `<tr class="riga-da-fare"><td><button class="come-link" data-scheda="classifica">Da classificare</button></td><td></td><td class="num">${euro(daClassificare)}</td></tr>`; }
    return html + `<tr class="totale"><td>Totale</td><td></td><td class="num">${euro(tot)}</td></tr></tbody></table>`;
  }
  function disegnaCruscotto() {
    if (!stato.conti.length) {
      $('#contenuto').innerHTML = `<div class="pannello"><h2>Ancora nessun conto</h2><p>Aggiungi il conto in banca e gli altri conti che usi, poi importa gli estratti.</p><button class="pulsante primario" data-scheda="conti">Aggiungi i conti</button></div>`;
      return;
    }
    if (vistaFornitori) return disegnaFornitori();
    const rep = C.riepilogoAnno(stato, anno);
    const oggi = new Date().toISOString().slice(0, 10);
    const fine = anno + '-12-31' < oggi ? anno + '-12-31' : oggi;
    const saldi = C.saldi(stato, fine);
    const liquidita = saldi.reduce((s, x) => s + x.saldo, 0);
    const t = rep.totali;
    $('#contenuto').innerHTML = `
      <div class="griglia g4" id="indicatori" style="margin-bottom:18px">
        <div class="indicatore"><div class="etichetta">Entrate ${anno}</div><div class="valore pos">${euro(t.entrateTotali)} €</div></div>
        <div class="indicatore"><div class="etichetta">Uscite ${anno}</div><div class="valore neg">${euro(t.usciteTotali)} €</div><div class="nota"><button class="come-link" data-fornitori>Spese per fornitore</button></div></div>
        <div class="indicatore"><div class="etichetta">Risultato di cassa</div><div class="valore ${t.risultato >= 0 ? 'pos' : 'neg'}">${euro(t.risultato)} €</div><div class="nota">entrate meno uscite, senza i giroconti</div></div>
        <div class="indicatore"><div class="etichetta">Liquidità al ${dataIt(fine)}</div><div class="valore">${euro(liquidita)} €</div><div class="nota">somma dei saldi dei conti</div></div>
      </div>
      ${C.cartePositive(stato, fine).map((x) => `<div class="barra-attenzione carta-positiva"><span><b>Il saldo di ${esc(x.conto.nome)} è positivo: ${euro(x.saldo)} €.</b> Una carta di credito dovrebbe stare a zero o sotto zero, quindi anche la liquidità è troppo alta.</span><button class="pulsante piccolo" data-scheda="conti">Vedi la causa</button></div>`).join('')}
      ${pannelloAdempimenti()}
      <div class="griglia g2">
        <div class="pannello grafico"><h2>Entrate e uscite per mese</h2>${rep.mesi.some((m) => m.entrate || m.uscite) ? K.grafico(rep.mesi) : `<p class="tenue">Nessun movimento nel ${anno}. <button class="come-link" data-scheda="importa">Importa un estratto</button> per vedere il grafico.</p>`}
          <div class="legenda" id="letturaGrafico"></div></div>
        <div class="pannello"><h2>Saldi al ${dataIt(fine)}</h2>
          <table><tbody>${saldi.map((x) => `<tr><td>${esc(x.conto.nome)}<div class="tenue piccolo">${TIPI_CONTO[x.conto.tipo]}</div></td><td class="num">${euro(x.saldo)} €</td></tr>`).join('')}
          <tr class="totale"><td>Totale</td><td class="num">${euro(liquidita)} €</td></tr></tbody></table>
          <p class="tenue piccolo" style="margin-top:10px">Confronta questi saldi con gli estratti nella scheda Conti.</p></div>
      </div>
      <div class="griglia g2">
        <div class="pannello"><h2>Entrate per voce</h2>${tabellaVoci(rep.righe, 'entrata', t.nonClassificateEntrate)}</div>
        <div class="pannello"><div class="testa-adempimenti"><h2>Uscite per voce</h2><button class="pulsante piccolo" data-fornitori>Spese per fornitore</button></div>${tabellaVoci(rep.righe, 'uscita', t.nonClassificateUscite)}</div>
      </div>
      <div class="pannello"><h2>Mese per mese</h2><div class="tabella-scorre mesi" tabindex="0" role="region" aria-label="Mese per mese, tabella che scorre in orizzontale">${tabellaMesi(rep)}</div></div>`;
    collegaAdempimenti(); collegaFrecce(); collegaGrafico(rep);
    $$('[data-fornitori]').forEach((b) => (b.onclick = () => { vistaFornitori = true; Object.assign(filtriFo, { testo: '', voce: '' }); fornitoreAperto = null; disegna(); window.scrollTo(0, 0); $('#foIndietro').focus({ preventScroll: true }); }));
    $$('[data-filtra-voce]').forEach((a) => (a.onclick = (e) => {
      e.preventDefault(); Object.assign(filtri, { conto: '', mese: '', voce: a.dataset.filtraVoce, testo: '' }); scheda = 'movimenti'; disegna();
    }));
  }
  function tabellaMesi(rep) {
    const riga = (nome, valori, cls = '', prima = '') => `<tr class="${cls}"><td class="voce-mese" title="${nome}">${prima}${nome}</td>${valori.map((v) => `<td class="num">${v ? euro(v) : '–'}</td>`).join('')}<td class="num"><b>${euro(valori.reduce((a, b) => a + b, 0))}</b></td></tr>`;
    let h = `<table><thead><tr><th>Voce</th>${MESI.map((m) => `<th class="num">${m}</th>`).join('')}<th class="num">Anno</th></tr></thead><tbody>`;
    const conSotto = (r) => {
      h += riga(esc(r.voce.codice + ' ' + r.voce.nome), r.mesi, '', r.sotto.length ? freccia(r.voce.id, r.voce.nome) : '');
      righeSotto(r).forEach((x) => (h += riga(nomeSotto(x), x.mesi, 'sottovoce')));
    };
    h += `<tr class="gruppo"><td>Entrate</td><td colspan="13"></td></tr>`;
    rep.righe.filter((r) => r.voce.tipo === 'entrata').forEach(conSotto);
    h += `<tr class="gruppo"><td>Uscite</td><td colspan="13"></td></tr>`;
    rep.righe.filter((r) => r.voce.tipo === 'uscita').forEach(conSotto);
    if (rep.daClassificare) {
      const somma = (tipo, i) => rep.righe.filter((r) => r.voce.tipo === tipo).reduce((s, r) => s + r.mesi[i], 0);
      const nc = rep.mesi.map((m, i) => C.round2((m.entrate - somma('entrata', i)) - (m.uscite - somma('uscita', i))));
      h += `<tr class="gruppo"><td>Da classificare</td><td colspan="13"></td></tr>` + riga('Entrate meno uscite non classificate', nc);
    }
    h += riga('Risultato del mese', rep.mesi.map((m) => C.round2(m.entrate - m.uscite)), 'totale');
    return h + '</tbody></table>';
  }

  // ---------- spese per fornitore ----------
  // si apre dal Cruscotto; i conti stanno in fornitori.js
  const Fo = window.Fornitori, SENZA_FORNITORE = '__senza';
  let vistaFornitori = false, fornitoreAperto = null;
  const filtriFo = { testo: '', voce: '' };
  const nomeVoceRiga = (r) => (r.voce ? C.nomeVoce(stato, r.voce) : 'Da classificare');
  const quota = (x, totale) => (totale > 0 && x > 0 ? (x / totale * 100).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%' : '');
  function fornitoriFiltrati() {
    const e = Fo.elenco(stato, anno, { voce: filtriFo.voce }), t = C.norm(filtriFo.testo);
    const mostrati = t ? e.fornitori.filter((f) => C.norm([f.nome, ...f.righe.map((r) => r.nome)].join(' ')).includes(t)) : e.fornitori;
    return { ...e, mostrati, senzaVisibile: !t && e.senza.righe.length > 0 };
  }
  function disegnaFornitori() {
    const tutte = Fo.righe(stato, anno), usate = new Set(tutte.map((r) => (r.voce ? r.voce.id : '__nessuna')));
    tutte.forEach((r) => { if (r.voce && r.voce.madre) usate.add(r.voce.madre); });
    if (filtriFo.voce && !usate.has(filtriFo.voce)) filtriFo.voce = ''; // cambiando anno la voce può non esserci
    const e = fornitoriFiltrati(), conti = new Map(stato.conti.map((c) => [c.id, c.nome]));
    const oggi = oggiISO(), fine = anno + '-12-31' < oggi ? anno + '-12-31' : oggi;
    const riga = (f, id, nome) => { const aperto = fornitoreAperto === id; return `<tr data-fornitore="${esc(id)}" class="${aperto ? 'aperta' : ''}">
      <td><button class="come-freccia" data-apri-fornitore aria-expanded="${aperto}" aria-label="Pagamenti: ${esc(nome)}">${aperto ? '▾' : '▸'}</button>${esc(nome)}</td>
      <td class="num">${f.movimenti}</td><td class="num">${euro(f.totale)}</td><td class="num">${quota(f.totale, e.totale)}</td></tr>${aperto ? `<tr class="dettaglio-fattura"><td colspan="4">${dettaglioFornitore(f, id, conti)}</td></tr>` : ''}`; };
    const somma = C.round2(e.mostrati.reduce((s, f) => s + f.totale, 0));
    const riepilogo = filtriFo.testo ? 'Totale dei fornitori trovati' : filtriFo.voce ? 'Totale della voce' : 'Totale uscite, come nel Cruscotto';
    $('#contenuto').innerHTML = `
      <p><button class="pulsante" id="foIndietro">← Torna al Cruscotto</button></p>
      ${C.cartePositive(stato, fine).map((x) => `<div class="barra-attenzione carta-positiva"><span><b>Il saldo di ${esc(x.conto.nome)} è positivo: ${euro(x.saldo)} €.</b> Finché non lo correggi, le spese fatte con questa carta possono essere sbagliate anche qui.</span><button class="pulsante piccolo" data-scheda="conti">Vedi la causa</button></div>`).join('')}
      <div class="pannello">
        <div class="testa-adempimenti"><h2>Spese per fornitore nel ${anno}</h2>${e.mostrati.length || e.senzaVisibile ? '<button class="pulsante" id="foExcel">Esporta in Excel</button>' : ''}</div>
        <p class="tenue piccolo">Quanto hai pagato, IVA compresa e meno i rimborsi. Il nome viene dalla fattura collegata o, se manca, dalla descrizione del movimento. Apri un fornitore per vedere i pagamenti o correggere il nome.</p>
        <div class="riga-filtri">
          <input type="search" id="foTesto" aria-label="Cerca un fornitore" placeholder="Cerca un fornitore" value="${esc(filtriFo.testo)}">
          <select id="foVoce" aria-label="Filtra per voce"><option value="">Tutte le voci</option>${stato.voci.filter((v) => usate.has(v.id)).map((v) => `<option value="${v.id}" ${v.id === filtriFo.voce ? 'selected' : ''}>${v.madre ? '\u00a0\u00a0\u00a0\u00a0' : ''}${esc(v.codice)} ${esc(v.nome)}</option>`).join('')}${usate.has('__nessuna') ? `<option value="__nessuna" ${filtriFo.voce === '__nessuna' ? 'selected' : ''}>Da classificare</option>` : ''}</select>
          <span class="tenue piccolo" role="status">${e.mostrati.length === 1 ? '1 fornitore' : `${e.mostrati.length} fornitori`}</span>
        </div>
        ${e.mostrati.length || e.senzaVisibile ? `<div class="tabella-scorre"><table class="fornitori">
          <thead><tr><th>Fornitore</th><th class="num">Movimenti</th><th class="num">Speso €</th><th class="num">% sul totale</th></tr></thead>
          <tbody>${e.mostrati.map((f) => riga(f, f.id, f.nome)).join('')}${e.senzaVisibile ? riga(e.senza, SENZA_FORNITORE, 'F24, banca e altre spese senza fornitore') : ''}
          <tr class="totale"><td>${riepilogo}</td><td></td><td class="num">${euro(filtriFo.testo ? somma : e.totale)}</td><td class="num">${filtriFo.testo ? quota(somma, e.totale) : ''}</td></tr></tbody></table></div>`
          : `<p class="tenue">${filtriFo.testo ? 'Nessun fornitore con questo nome.' : `Nessuna spesa nel ${anno}.`}</p>`}
        <datalist id="foNomi">${[...new Set(Fo.elenco(stato, '').fornitori.map((f) => f.nome))].sort((a, b) => a.localeCompare(b)).map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
      </div>`;
    collegaFornitori(e);
  }
  function dettaglioFornitore(f, id, conti) {
    const senza = id === SENZA_FORNITORE;
    return `<table><thead><tr><th>Data</th><th>Conto</th><th>Descrizione</th><th>Voce</th><th class="num">Speso €</th>${senza ? '<th></th>' : ''}</tr></thead><tbody>${f.righe.map((r) => `<tr>
        <td>${dataIt(C.dataContabile(r.movimento))}</td><td>${esc(conti.get(r.movimento.contoId) || '')}</td><td class="desc" title="${esc(r.movimento.descrizione)}">${esc(r.movimento.descrizione)}</td><td>${esc(nomeVoceRiga(r))}</td><td class="num">${euro(r.importo)}</td>
        ${senza ? `<td>${r.trovata ? `<button class="pulsante piccolo" data-assegna="${esc(r.trovata)}" data-trovato="${esc(r.nome)}">Dai un fornitore</button>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table>
      ${senza ? '<div id="foAssegna"></div>' : `<div class="modulo" style="margin-top:10px"><label class="campo" for="foNome">Nome del fornitore<input type="text" id="foNome" list="foNomi" size="34" value="${esc(f.nome)}"></label>
        <button class="pulsante" id="foSalva">Salva il nome</button>${f.corretto ? '<button class="pulsante" id="foRipristina">Torna ai nomi originali</button>' : ''}</div>
        <p class="tenue piccolo">Per unire due fornitori, scrivi qui il nome dell'altro. La scelta vale per tutti gli anni e per i prossimi movimenti.</p>`}`;
  }
  function collegaFornitori(e) {
    $('#foIndietro').onclick = () => { vistaFornitori = false; disegna(); window.scrollTo(0, 0); };
    $('#foVoce').onchange = (ev) => { filtriFo.voce = ev.target.value; disegna(); $('#foVoce').focus(); };
    $('#foTesto').oninput = (ev) => { filtriFo.testo = ev.target.value; clearTimeout(disegnaFornitori.t); disegnaFornitori.t = setTimeout(() => { if (!$('#foTesto')) return; disegna(); const i = $('#foTesto'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
    if ($('#foExcel')) $('#foExcel').onclick = () => esportaFornitori();
    const rigaDi = (id) => $$('[data-fornitore]').find((x) => x.dataset.fornitore === id);
    $$('[data-apri-fornitore]').forEach((b) => (b.onclick = () => {
      const id = b.closest('tr').dataset.fornitore, y = window.scrollY;
      fornitoreAperto = fornitoreAperto === id ? null : id; disegna(); window.scrollTo(0, y); $('[data-apri-fornitore]', rigaDi(id)).focus({ preventScroll: true });
    }));
    // dopo una correzione il fornitore può essersi spostato nell'elenco: resta aperto e in vista
    const fatto = (id, testo) => { fornitoreAperto = id; salva(); disegna(); const r = id && rigaDi(id); if (r) { r.scrollIntoView({ block: 'nearest' }); $('[data-apri-fornitore]', r).focus({ preventScroll: true }); } avviso(testo); };
    const invio = (campo, bottone) => { campo.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); bottone.click(); } }; };
    const altro = (nome, id) => { const k = Fo.chiave(nome); return k !== id && Fo.elenco(stato, '').fornitori.find((f) => f.id === k); };
    if ($('#foSalva')) {
      const f = e.mostrati.find((x) => x.id === fornitoreAperto);
      $('#foSalva').onclick = () => {
        const nome = $('#foNome').value, unito = altro(nome, f.id);
        if (unito && !confirm(`Unisco "${f.nome}" e "${unito.nome}" in un solo fornitore, in tutti gli anni?`)) return;
        const err = Fo.rinomina(stato, f.id, nome); if (err) return errore(err, $('#foNome'));
        fatto(Fo.chiave(nome), unito ? 'Fornitori uniti.' : 'Nome salvato.');
      };
      invio($('#foNome'), $('#foSalva'));
      if ($('#foRipristina')) $('#foRipristina').onclick = () => { Fo.ripristina(stato, f.id); fatto(null, 'Sono tornati i nomi originali.'); };
    }
    $$('[data-assegna]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.assegna, quanti = new Set(Fo.elenco(stato, '').senza.righe.filter((r) => r.trovata === k).map((r) => r.movimento.id)).size;
      $('#foAssegna').innerHTML = `<div class="modulo" style="margin-top:10px"><label class="campo" for="foNuovo">Fornitore per "${esc(b.dataset.trovato)}"<input type="text" id="foNuovo" list="foNomi" size="34"></label><button class="pulsante" id="foAssegnaOk">Salva</button></div>
        <p class="tenue piccolo">${quanti === 1 ? 'Vale per questo movimento e per i prossimi con la stessa descrizione.' : `Vale per ${quanti} movimenti con la stessa descrizione, in tutti gli anni, e per i prossimi.`}</p>`;
      $('#foNuovo').focus(); invio($('#foNuovo'), $('#foAssegnaOk'));
      $('#foAssegnaOk').onclick = () => { const nome = $('#foNuovo').value, err = Fo.assegna(stato, k, nome); if (err) return errore(err, $('#foNuovo')); fatto(Fo.chiave(nome), 'Fornitore salvato.'); };
    }));
  }
  // esporta quello che si vede: anno, voce e ricerca
  function esportaFornitori() {
    const X = window.XLSX, e = fornitoriFiltrati(), conti = new Map(stato.conti.map((c) => [c.id, c.nome])), fogli = X.utils.book_new();
    const gruppi = e.mostrati.concat(e.senzaVisibile ? { ...e.senza, nome: 'Senza fornitore' } : []);
    const ws1 = X.utils.json_to_sheet([...gruppi.map((f) => ({ Fornitore: f.nome, Movimenti: f.movimenti, 'Speso €': f.totale, '% sul totale': e.totale > 0 && f.totale > 0 ? C.round2(f.totale / e.totale * 100) : '' })),
      { Fornitore: 'Totale', 'Speso €': C.round2(gruppi.reduce((s, f) => s + f.totale, 0)) }]);
    ws1['!cols'] = [{ wch: 44 }, { wch: 11 }, { wch: 12 }, { wch: 12 }];
    const ws2 = X.utils.json_to_sheet(gruppi.flatMap((f) => f.righe.map((r) => ({ Fornitore: f.nome, Data: dataIt(C.dataContabile(r.movimento)), Conto: conti.get(r.movimento.contoId), Descrizione: r.movimento.descrizione, Voce: nomeVoceRiga(r), 'Speso €': r.importo }))));
    ws2['!cols'] = [{ wch: 44 }, { wch: 11 }, { wch: 16 }, { wch: 70 }, { wch: 40 }, { wch: 12 }];
    X.utils.book_append_sheet(fogli, ws1, 'Fornitori'); X.utils.book_append_sheet(fogli, ws2, 'Pagamenti');
    X.writeFile(fogli, `${stato.azienda.nome} - fornitori ${anno}.xlsx`);
  }

  // ---------- movimenti ----------
  const rientro = (v) => (v.madre ? '\u00a0\u00a0\u00a0\u00a0' : '');
  // segno: '+' o '-' mette in fondo le voci del verso opposto, che servono solo per rimborsi e storni
  function opzioniVoci(selezionata, soloTipo, segno) {
    const opposte = ' (solo per rimborsi e storni)';
    const gruppi = segno === '+' ? { entrata: 'Entrate', giroconto: 'Movimenti interni', uscita: 'Uscite' + opposte }
      : segno === '-' ? { uscita: 'Uscite', giroconto: 'Movimenti interni', entrata: 'Entrate' + opposte }
        : { entrata: 'Entrate', uscita: 'Uscite', giroconto: 'Movimenti interni' };
    return `<option value="">— da classificare —</option>` + Object.entries(gruppi).filter(([tipo]) => !soloTipo || tipo === soloTipo).map(([tipo, nome]) =>
      `<optgroup label="${nome}"${nome.endsWith(opposte) ? ' data-opposto="1"' : ''}>${stato.voci.filter((v) => v.tipo === tipo).map((v) => `<option value="${v.id}" ${v.id === selezionata ? 'selected' : ''}>${rientro(v)}${esc(v.codice)} ${esc(v.nome)}</option>`).join('')}</optgroup>`).join('');
  }
  const segnoDi = (importo) => (importo < 0 ? '-' : '+');
  /* Chiede conferma se degli importi vanno in una voce del verso opposto. Falso se chi usa l'app ci ripensa. */
  function versoConfermato(voceId, importi) {
    const v = stato.voci.find((x) => x.id === voceId), opposti = importi.filter((i) => C.versoOpposto(v, i));
    if (!opposti.length) return true;
    const uscite = opposti[0] < 0, tot = euro(Math.abs(opposti.reduce((s, i) => s + i, 0))), uno = opposti.length === 1;
    return confirm(`${uno ? `Questa ${uscite ? 'uscita' : 'entrata'}` : `${opposti.length} ${uscite ? 'uscite' : 'entrate'}`}, ${tot} €, ${uno ? 'andrebbe' : 'andrebbero'} in una voce di ${uscite ? 'entrata' : 'uscita'}: ${nomeDi(voceId)}. Il totale delle ${uscite ? 'entrate' : 'uscite'} si ridurrebbe.\n\nVa bene solo per un rimborso o uno storno. Confermi?`);
  }
  function regolaConfermata(voceId, segno) {
    const v = stato.voci.find((x) => x.id === voceId);
    if (!segno || !C.versoOpposto(v, segno === '-' ? -1 : 1)) return true;
    return confirm(`La regola metterebbe delle ${segno === '-' ? 'uscite in una voce di entrata' : 'entrate in una voce di uscita'}: ${nomeDi(voceId)}.\n\nVa bene solo per rimborsi e storni. Confermi?`);
  }
  // il filtro su una voce comprende le sue sottovoci; "=" davanti vuol dire solo la voce, senza sottovoci
  const nelFiltro = (q) => (filtri.voce[0] === '=' ? q.voceId === filtri.voce.slice(1) : q.voceId === filtri.voce || (!!q.voceId && C.madreDi(stato, q.voceId) === filtri.voce));
  function movimentiFiltrati() {
    if (filtri.doppioni) { const coppie = C.doppioniPresenti(stato); if (coppie.length) return coppie.flat(); filtri.doppioni = false; }
    const t = C.norm(filtri.testo), docs = F.fatturaDelMovimento(stato);
    return stato.movimenti.filter((m) => {
      const d = C.dataContabile(m);
      if (!d.startsWith(anno)) return false;
      if (filtri.conto && m.contoId !== filtri.conto) return false;
      if (filtri.mese && d.slice(5, 7) !== filtri.mese) return false;
      if (filtri.voce === '__nessuna' && m.voceId) return false;
      if (stato.usaProgetti && filtri.progetto && !nelProgetto(m, docs.get(m.id))) return false;
      if (filtri.voce && filtri.voce !== '__nessuna' && !C.quote(m).some(nelFiltro)) return false;
      if (t && !C.norm(m.descrizione + ' ' + m.nota + ' ' + m.importo).includes(t)) return false;
      return true;
    }).sort((a, b) => C.dataContabile(a).localeCompare(C.dataContabile(b)));
  }
  function disegnaMovimenti() {
    const elenco = movimentiFiltrati();
    const conti = new Map(stato.conti.map((c) => [c.id, c]));
    // con il filtro su una voce, di un movimento diviso conta solo la sua parte
    const suVoce = filtri.voce && filtri.voce !== '__nessuna';
    const somma = elenco.reduce((s, m) => s + C.quote(m).filter((q) => !suVoce || nelFiltro(q)).reduce((t, q) => t + q.importo, 0), 0);
    const MAX = 400;
    // con il filtro su una voce che ha sottovoci, il blocco serve a sceglierne una
    const madre = suVoce ? filtri.voce.replace('=', '') : '', sue = madre ? C.sottovoci(stato, madre) : [];
    const blocco = C.gruppoDaElenco(elenco, filtri.testo, filtri.conto, sue.length ? madre : null);
    const nb = blocco.movimenti.length;
    const perMov = F.fatturaDelMovimento(stato), coppie = C.doppioniPresenti(stato), gemello = new Map(coppie.flatMap(([a, b]) => [[a.id, b], [b.id, a]]));
    const etichettaDoc = (m) => { const d = perMov.get(m.id), tutti = F.condiviso(d, m.id) ? F.documentiDi(stato, m.id) : [d]; return `${d.mese ? '' : tutti.length > 1 ? 'fatture ' : d.notula ? 'notula ' : 'fattura '}${tutti.map((x) => esc(x.numero)).join(', ')} di ${esc(d.controparte)}`; };
    // scelta di più movimenti da attribuire a un progetto: vale solo per quelli che si vedono
    const mostrati = elenco.slice(0, MAX), sceglibili = stato.usaProgetti ? mostrati.filter((m) => P.attribuibile(stato, m, perMov.get(m.id))) : [];
    movScelti = new Set(sceglibili.filter((m) => movScelti.has(m.id)).map((m) => m.id));
    const puoScegliere = new Set(sceglibili.map((m) => m.id));
    $('#contenuto').innerHTML = `
      <div class="pannello">
        <div class="riga-filtri">
          <select id="fConto" aria-label="Filtra per conto"><option value="">Tutti i conti</option>${stato.conti.map((c) => `<option value="${c.id}" ${c.id === filtri.conto ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select>
          <select id="fMese" aria-label="Filtra per mese"><option value="">Tutti i mesi</option>${MESI.map((m, i) => { const v = String(i + 1).padStart(2, '0'); return `<option value="${v}" ${v === filtri.mese ? 'selected' : ''}>${m}</option>`; }).join('')}</select>
          <select id="fVoce" data-cerca aria-label="Filtra per voce"><option value="">Tutte le voci</option><option value="__nessuna" ${filtri.voce === '__nessuna' ? 'selected' : ''}>Solo da classificare</option>${stato.voci.map((v) => `<option value="${v.id}" ${v.id === filtri.voce ? 'selected' : ''}>${rientro(v)}${esc(v.codice)} ${esc(v.nome)}</option>${v.id === madre && sue.length ? `<option value="=${v.id}" ${filtri.voce[0] === '=' ? 'selected' : ''}>\u00a0\u00a0\u00a0\u00a0${esc(v.codice)} senza sottovoce</option>` : ''}`).join('')}</select>
          ${stato.usaProgetti ? `<select id="fProgetto" aria-label="Filtra per progetto"><option value="">Tutti i progetti</option><option value="__nessuno" ${filtri.progetto === '__nessuno' ? 'selected' : ''}>Senza progetto</option>${opzioniProgetti(filtri.progetto, true)}</select>` : ''}
          <input type="search" id="fTesto" aria-label="Cerca nella descrizione" placeholder="Cerca nella descrizione" value="${esc(filtri.testo)}">
          <span class="tenue piccolo">${elenco.length} movimenti, ${suVoce ? 'totale della voce' : 'somma'} ${euro(somma)} €</span>
        </div>
        ${coppie.length ? `<div class="barra-attenzione" id="doppioni"><span>${filtri.doppioni ? `<b>${coppie.length === 1 ? 'Una coppia di movimenti si somiglia' : `${coppie.length} coppie di movimenti si somigliano`}</b>: stesso conto e importo, date vicine. Togli quello in più, oppure segna che sono due movimenti veri.` : `<b>${coppie.length === 1 ? 'C\'è un possibile doppione.' : `Ci sono ${coppie.length} possibili doppioni.`}</b> La banca può aver cambiato il testo o la data di un movimento che avevi già importato.`}</span><button class="pulsante piccolo" id="vediDoppioni">${filtri.doppioni ? 'Torna a tutti i movimenti' : 'Controlla'}</button></div>` : ''}
        ${bannerAnnulla()}
        ${sceglibili.length ? `<div class="modulo" id="sceltaProgetto" style="margin-bottom:12px"><label><input type="checkbox" id="mpTutti" ${movScelti.size === sceglibili.length ? 'checked' : ''}> ${movScelti.size ? `<b>${movScelti.size === 1 ? '1 movimento scelto' : movScelti.size + ' movimenti scelti'}</b>` : 'Scegli tutti, per attribuirli a un progetto'}</label>
          ${movScelti.size ? `<select id="mpProgetto" aria-label="Progetto per i movimenti scelti"><option value="">— scegli il progetto —</option>${opzioniProgetti('')}<option value="__nessuno">Togli il progetto</option></select><button class="pulsante primario piccolo" id="mpOk">Attribuisci</button>` : ''}</div>` : ''}
        ${nb > 1 ? `<div class="modulo" id="blocco" style="margin-bottom:12px"><label for="bVoce">${sue.length ? `Metti i <b>${nb}</b> movimenti di questo elenco senza sottovoce in` : `Metti insieme i <b>${nb}</b> movimenti da classificare di questo elenco in`}</label><select id="bVoce" class="gVoce da-fare">${sue.length ? `<option value="">— scegli la sottovoce —</option>${sue.map((v) => `<option value="${v.id}">${esc(v.codice)} ${esc(v.nome)}</option>`).join('')}` : opzioniVoci('', null, blocco.segno)}</select>
          ${blocco.ricordabile ? `<label><input type="checkbox" id="bRicorda" ${C.testoGenerico(filtri.testo) ? '' : 'checked'}> Ricorda per le prossime importazioni</label>` : ''}
          <button class="pulsante primario piccolo" id="bOk">${sue.length ? 'Assegna a tutti' : 'Classifica tutti'}</button></div>` : ''}
        ${proposta ? `<table style="margin-bottom:12px"><tbody>${rigaProposta()}</tbody></table>` : ''}
        <div class="tabella-scorre"><table>
          <thead><tr><th>Data</th><th>Conto</th><th>Descrizione</th><th class="num">Importo €</th><th>Voce</th></tr></thead>
          <tbody>${mostrati.map((m) => `
            <tr data-id="${m.id}">
              <td>${puoScegliere.has(m.id) ? `<input type="checkbox" class="mpScegli" aria-label="Scegli ${esc(m.descrizione)}, ${euro(m.importo)} €" ${movScelti.has(m.id) ? 'checked' : ''}> ` : ''}${dataIt(C.dataContabile(m))}${m.dataCassa ? `<div class="tenue piccolo" title="Data della spesa; conta alla data di addebito">spesa ${dataIt(m.data)}</div>` : ''}</td>
              <td class="piccolo">${esc((conti.get(m.contoId) || {}).nome)}</td>
              <td class="desc" title="${esc(m.descrizione)}">${esc(m.descrizione)}${perMov.has(m.id) ? `<div class="tenue piccolo">📄 ${etichettaDoc(m)}</div>` : ''}</td>
              <td class="num ${m.importo >= 0 ? 'pos' : 'neg'}">${euro(m.importo)}</td>
              <td>${m.parti ? voceDivisa(m) : `<select class="sVoce ${m.voceId ? '' : 'da-fare'}" aria-label="Voce per ${esc(m.descrizione)}, ${euro(m.importo)} €">${opzioniVoci(m.voceId, null, segnoDi(m.importo))}</select>
                <div class="origine">${m.origine ? `${{ regola: 'da regola', fattura: 'dal documento abbinato' }[m.origine] || 'scelta a mano'} · ` : ''}<button class="come-link" data-dividi="${m.id}" aria-label="Dividi ${esc(m.descrizione)}">Dividi</button></div>${stato.usaProgetti ? menuProgetto(m, perMov.get(m.id)) : ''}`}
                <div class="origine"><button class="come-link" data-togli-mov="${m.id}" aria-label="Togli ${esc(m.descrizione)}, ${euro(m.importo)} €">Togli il movimento</button>${filtri.doppioni && gemello.has(m.id) ? ` · <button class="come-link" data-non-doppione="${m.id}" aria-label="${esc(m.descrizione)} non è un doppione">Non è un doppione</button>` : ''}</div></td>
            </tr>${rigaDivisione(m, 5)}`).join('')}
          </tbody></table></div>
        ${elenco.length > MAX ? `<p class="tenue">Mostro i primi ${MAX}: usa i filtri per restringere.</p>` : ''}
        ${!elenco.length ? '<p class="tenue" style="margin-top:12px">Nessun movimento con questi filtri.</p>' : ''}
      </div>`;
    $('#fConto').onchange = (e) => { filtri.conto = e.target.value; disegna(); };
    $('#fMese').onchange = (e) => { filtri.mese = e.target.value; disegna(); };
    $('#fVoce').onchange = (e) => { filtri.voce = e.target.value; disegna(); };
    $('#fTesto').oninput = (e) => { filtri.testo = e.target.value; clearTimeout(disegnaMovimenti.t); disegnaMovimenti.t = setTimeout(() => { disegna(); const i = $('#fTesto'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); };
    collegaAnnulla(); collegaSceltaProgetto(perMov);
    if ($('#vediDoppioni')) $('#vediDoppioni').onclick = () => { filtri.doppioni = !filtri.doppioni; disegna(); if ($('#vediDoppioni')) $('#vediDoppioni').focus(); };
    $$('[data-non-doppione]').forEach((b) => (b.onclick = () => { const m = stato.movimenti.find((x) => x.id === b.dataset.nonDoppione); C.nonDoppioni(m, gemello.get(m.id)); salva(); disegna(); }));
    $$('[data-togli-mov]').forEach((b) => (b.onclick = () => {
      const m = stato.movimenti.find((x) => x.id === b.dataset.togliMov), docs = F.documentiDi(stato, m.id);
      if (!confirm(`Tolgo "${m.descrizione}" di ${euro(m.importo)} € del ${dataIt(m.data)}?\n\nIl saldo del conto cambia di ${euro(-m.importo)} €.${docs.length ? ` ${docs.length === 1 ? 'Il documento abbinato torna' : 'I documenti abbinati tornano'} da saldare: ${docs.map((d) => `${d.numero} di ${d.controparte}`).join(', ')}.` : ''}\n\nSe ricarichi lo stesso file, questo movimento non rientra.`)) return;
      docs.forEach((d) => F.separa(stato, d, m.id)); C.togliMovimento(stato, m.id); pulisciAbbinamenti();
      annullabile = null; proposta = null; divisione = null; salva(); disegna(); avviso('Movimento tolto.');
    }));
    if ($('#bOk')) $('#bOk').onclick = () => {
      const voceId = $('#bVoce').value;
      if (!voceId) return errore(sue.length ? 'Scegli prima la sottovoce.' : 'Scegli prima la voce.', $('#bVoce'));
      if (!versoConfermato(voceId, blocco.movimenti.map((m) => m.importo))) return;
      annullabile = C.classificaGruppo(stato, blocco, voceId, !!($('#bRicorda') && $('#bRicorda').checked));
      proposta = null; salva(); disegna();
    };
    $$('.sVoce').forEach((s) => (s.onchange = (e) => {
      const id = e.target.closest('tr').dataset.id;
      const m = stato.movimenti.find((x) => x.id === id);
      if (!versoConfermato(e.target.value, [m.importo])) { e.target.value = m.voceId || ''; return; }
      annullabile = null;
      m.voceId = e.target.value || null; m.origine = m.voceId ? 'manuale' : null;
      proposta = m.voceId ? { movId: m.id, voceId: m.voceId, testo: C.suggerisciParola(m.descrizione), contoId: m.contoId, segno: m.importo > 0 ? '+' : '-' } : null;
      const posto = $$('.sVoce').indexOf(e.target);
      salva(); disegna();
      const el = $(`tr[data-id="${id}"] .sVoce`) || $$('.sVoce')[posto] || $$('.sVoce').pop(); // con "Solo da classificare" la riga sparisce
      if (el) el.focus({ preventScroll: true });
    }));
    collegaDivisione();
    collegaProposta();
  }
  // movimenti che la regola sposterebbe: da classificare o, per una sottovoce, messi da un'altra regola nella voce madre
  const contaSimili = () => { const madre = C.madreDi(stato, proposta.voceId); return stato.movimenti.filter((m) => (!m.voceId || (madre && m.voceId === madre && m.origine === 'regola')) && C.regolaVale({ ...proposta }, m)).length; };
  const testoSimili = (n) => `${n === 1 ? '1 movimento corrisponde' : n + ' movimenti corrispondono'}.${C.testoGenerico(proposta.testo) ? ' Testo troppo generico: aggiungi il nome di chi paga o incassa.' : ''}`;
  function rigaProposta() {
    const v = stato.voci.find((x) => x.id === proposta.voceId);
    const conto = stato.conti.find((c) => c.id === proposta.contoId);
    const simili = contaSimili();
    return `<tr class="proposta-regola"><td colspan="5">
      <div class="modulo">
        <span>Classificato. Vuoi una regola? Le ${proposta.segno === '+' ? 'entrate' : 'uscite'} di <b>${esc(conto.nome)}</b> che contengono</span>
        <input type="text" id="pTesto" aria-label="Testo che la descrizione deve contenere" value="${esc(proposta.testo)}" size="24">
        <span>vanno in <b>${esc(C.nomeVoce(stato, v))}</b>.</span>
        <span class="tenue piccolo" id="pSimili" role="status">${testoSimili(simili)}</span>
        <button class="pulsante primario piccolo" id="pCrea">Crea la regola</button>
        <button class="pulsante piccolo" id="pNo">No, grazie</button>
      </div></td></tr>`;
  }
  function collegaProposta() {
    if (!proposta || !$('#pCrea')) return;
    $('#pTesto').oninput = (e) => {
      proposta.testo = e.target.value;
      $('#pSimili').textContent = testoSimili(contaSimili());
    };
    $('#pNo').onclick = () => { proposta = null; disegna(); };
    $('#pCrea').onclick = () => {
      if (!proposta.testo.trim()) return;
      const n = C.aggiungiRegola(stato, { testo: proposta.testo.trim(), contoId: proposta.contoId, segno: proposta.segno, voceId: proposta.voceId });
      proposta = null; salva(); disegna();
      avviso(`Regola creata: ${n} movimenti classificati.`);
    };
  }

  // ---------- un movimento su più voci ----------
  let divisione = null; // { movId, righe: [{ voceId, testo, nota }], simile } mentre si divide
  function apriDivisione(id) {
    const m = stato.movimenti.find((x) => x.id === id), segno = m.importo < 0 ? -1 : 1;
    const simile = m.parti ? null : C.divisioneSimile(stato, m), doc = F.fatturaDelMovimento(stato).get(id);
    const proprio = stato.usaProgetti && !P.eBusta(doc) ? (doc ? doc.progettoId : m.progettoId) || '' : undefined;
    const righe = m.parti ? m.parti.map((p) => ({ voceId: p.voceId, progettoId: p.progettoId === undefined ? proprio : p.progettoId, testo: String(C.round2(p.importo * segno)).replace('.', ','), nota: p.nota }))
      : simile ? simile.parti.map((p) => ({ voceId: p.voceId, progettoId: proprio, testo: '', nota: p.nota }))
        : [{ voceId: m.voceId || '', progettoId: proprio, testo: '', nota: '' }, { voceId: '', progettoId: proprio, testo: '', nota: '' }];
    divisione = { movId: id, conProgetti: proprio !== undefined, righe, simile: simile ? C.dataContabile(simile) : null };
    proposta = null; disegna();
    const i = $('#divisione .dvImporto'); if (i) { i.focus(); i.closest('tr').scrollIntoView({ block: 'nearest' }); }
  }
  // importi scritti: null se vuoto, NaN se non è un numero
  const righeDivisione = () => divisione.righe.map((r) => { const v = r.testo.trim() ? C.parseAmount(r.testo) : null; return { voceId: r.voceId, progettoId: r.progettoId, nota: r.nota.trim(), importo: r.testo.trim() && v == null ? NaN : v }; });
  function rigaDivisione(m, colonne) {
    if (!divisione || divisione.movId !== m.id) return '';
    return `<tr class="dettaglio-fattura" id="divisione"><td colspan="${colonne}"><h3>Dividi ${euro(Math.abs(m.importo))} € su più voci</h3>
      <p class="tenue piccolo">Lascia vuoto un importo e l'app ci mette il resto. Un credito compensato in un F24 si scrive con il meno, per esempio -200.${divisione.simile ? ` <b>Ho ripreso le voci del ${dataIt(divisione.simile)}</b>: scrivi gli importi e togli le righe che non servono.` : ''}</p>
      ${divisione.righe.map((r, i) => `<div class="modulo riga-divisione" data-riga="${i}"><select class="dvVoce ${r.voceId ? '' : 'da-fare'}" aria-label="Voce della riga ${i + 1}">${opzioniVoci(r.voceId, null, segnoDi(m.importo)).replace('— da classificare —', '— scegli la voce —')}</select>
        <input type="text" class="dvImporto" inputmode="decimal" size="10" value="${esc(r.testo)}" aria-label="Importo della riga ${i + 1}"><input type="text" class="dvNota" size="26" value="${esc(r.nota)}" placeholder="nota, es. 1001 ritenute" aria-label="Nota della riga ${i + 1}">
        ${divisione.conProgetti ? `<select class="dvProgetto" aria-label="Progetto della riga ${i + 1}"><option value="">— nessun progetto —</option>${opzioniProgetti(r.progettoId)}</select>` : ''}
        ${divisione.righe.length > 2 ? '<button class="pulsante piccolo dvTogli">Togli</button>' : ''}</div>`).join('')}
      <div class="modulo" style="margin-top:10px"><button class="pulsante piccolo" id="dvAggiungi">Aggiungi una riga</button><span class="piccolo" id="dvResto" role="status"></span></div>
      <div class="modulo" style="margin-top:10px"><button class="pulsante primario" id="dvSalva">Salva la divisione</button><button class="pulsante" id="dvChiudi">Chiudi</button></div></td></tr>`;
  }
  function voceDivisa(m) {
    const progetti = stato.usaProgetti ? P.quote(m, F.fatturaDelMovimento(stato).get(m.id)) : [];
    const voci = new Map(stato.voci.map((v) => [v.id, v])), segno = m.importo < 0 ? -1 : 1;
    return `<ul class="parti">${m.parti.map((p, i) => { const v = voci.get(p.voceId) || { codice: '', nome: '?' }, pr = progetti[i] && P.trova(stato, progetti[i].progettoId); return `<li><span title="${esc(p.nota)}">${esc(C.nomeVoce(stato, v))}${p.nota ? ` <span class="tenue">(${esc(p.nota)})</span>` : ''}${pr ? ` <span class="etichetta-tipo">${esc(pr.nome)}</span>` : ''}</span><span class="num">${euro(p.importo * segno)}</span></li>`; }).join('')}</ul>
      <div class="origine"><button class="come-link" data-dividi="${m.id}">Modifica la divisione</button>${m.origine === 'fattura' ? ' · dalle fatture abbinate' : ` · <button class="come-link" data-unisci="${m.id}">Rimetti su una voce sola</button>`}</div>`;
  }
  function collegaDivisione() {
    $$('[data-dividi]').forEach((b) => (b.onclick = () => apriDivisione(b.dataset.dividi)));
    $$('[data-unisci]').forEach((b) => (b.onclick = () => {
      const m = stato.movimenti.find((x) => x.id === b.dataset.unisci), doc = F.fatturaDelMovimento(stato).get(m.id);
      C.unisci(stato, m); if (F.condiviso(doc, m.id)) F.allinea(stato, m); else if (doc && doc.voceId) { m.voceId = doc.voceId; m.origine = 'fattura'; }
      divisione = null; annullabile = null; salva(); disegna();
    }));
    if (!divisione || !$('#divisione')) return;
    const m = stato.movimenti.find((x) => x.id === divisione.movId);
    const aggiorna = () => {
      const righe = righeDivisione(), vuote = righe.filter((r) => r.importo === null).length;
      const { resto } = C.calcolaParti(m, righe.map((r) => ({ ...r, importo: r.importo || (r.importo === null ? null : 0) })));
      $$('.dvImporto').forEach((i) => { i.placeholder = vuote === 1 ? euro(resto) : ''; });
      $('#dvResto').textContent = resto === 0 ? 'La somma è giusta.' : vuote === 1 ? (resto > 0 ? `Il resto, ${euro(resto)} €, va nella riga vuota.` : `Hai superato il totale: la riga vuota diventa un credito di ${euro(-resto)} €. Se non è un credito, controlla gli importi.`) : resto > 0 ? `Restano ${euro(resto)} € da assegnare.` : `Hai assegnato ${euro(-resto)} € di troppo.`;
    };
    $$('[data-riga]').forEach((d) => {
      const r = divisione.righe[Number(d.dataset.riga)];
      $('.dvVoce', d).onchange = (e) => { r.voceId = e.target.value; e.target.classList.toggle('da-fare', !r.voceId); };
      $('.dvImporto', d).oninput = (e) => { r.testo = e.target.value; aggiorna(); };
      $('.dvNota', d).oninput = (e) => { r.nota = e.target.value; };
      if ($('.dvProgetto', d)) $('.dvProgetto', d).onchange = (e) => { r.progettoId = e.target.value; };
      if ($('.dvTogli', d)) $('.dvTogli', d).onclick = () => { divisione.righe.splice(Number(d.dataset.riga), 1); disegna(); };
    });
    $('#dvAggiungi').onclick = () => { divisione.righe.push({ voceId: '', progettoId: divisione.conProgetti ? '' : undefined, testo: '', nota: '' }); disegna(); $$('.dvVoce').pop().focus(); };
    $('#dvChiudi').onclick = () => { divisione = null; disegna(); };
    $('#dvSalva').onclick = () => {
      const righe = righeDivisione();
      if (righe.some((r) => Number.isNaN(r.importo))) return errore('C\'è un importo che non capisco: scrivilo come 1.234,56.', ...$$('.dvImporto').filter((x, i) => Number.isNaN(righe[i].importo)));
      // un credito scritto con il meno va già nel verso giusto: si controllano solo le parti nel verso del movimento
      const prova = C.calcolaParti(m, righe).parti || [];
      if (!prova.filter((p) => segnoDi(p.importo) === segnoDi(m.importo)).every((p) => versoConfermato(p.voceId, [p.importo]))) return;
      const esito = C.dividi(m, righe);
      if (esito.errore) return errore(esito.errore);
      divisione = null; annullabile = null; proposta = null; salva(); disegna(); avviso(`Movimento diviso su ${m.parti.length} voci.`);
    };
    aggiorna();
  }

  // ---------- importazione ----------
  function mappaPer(conto, intest) {
    const m = conto.mappatura;
    return m && m.intestazioni === intest.join('|') ? JSON.parse(JSON.stringify(m.mappa)) : C.mappaturaAutomatica(intest);
  }
  // le carte scrivono spesso le spese in positivo: la spunta parte già messa, e chi importa può toglierla
  function proponiSegni() {
    const { contoId, rows, h, mappa } = importazione, conto = stato.conti.find((c) => c.id === contoId);
    if (conto.tipo !== 'carta') delete mappa.inverti;
    else if (mappa.inverti === undefined && C.speseInPositivo(C.costruisciMovimenti(rows, h, mappa).movimenti)) mappa.inverti = true;
  }
  function invertiImportazione(id) {
    const i = stato.importazioni.find((x) => x.id === id), n = stato.movimenti.filter((m) => m.importazione === id).length;
    if (!confirm(`Cambio segno ai ${n} movimenti di "${i.file}"? Le entrate diventano spese e le spese entrate. Le voci scelte a mano restano.\n\nPuoi tornare indietro premendo di nuovo lo stesso pulsante.`)) return;
    const e = F.invertiSegni(stato, id); annullabile = null; proposta = null; divisione = null; salva(); disegna();
    avviso(`Segni invertiti in ${e.invertiti} movimenti.${e.abbinate ? ` Fatture abbinate: ${e.abbinate}.` : ''}${e.daRivedere ? ` ${e.daRivedere} sono in una voce del verso opposto: controllali in Movimenti.` : ''}`);
  }
  function disegnaImporta() {
    if (!stato.conti.length) {
      $('#contenuto').innerHTML = `<div class="pannello"><h2>Prima aggiungi un conto</h2><p>Ogni file si importa su un conto: la banca, la carta, PayPal...</p><button class="pulsante primario" data-scheda="conti">Vai ai conti</button></div>`;
      return;
    }
    if (importazione) return disegnaAnteprima();
    $('#contenuto').innerHTML = `
      <div class="pannello">
        <h2>Importa un estratto</h2>
        <p class="tenue">Scarica dal sito della banca, della carta o di PayPal l'elenco dei movimenti in Excel o CSV, poi caricalo qui. Puoi reimportare lo stesso periodo: i movimenti già presenti vengono saltati.</p>
        <div class="passo-importa"><h3><label for="iConto">1. Scegli il conto</label></h3>
          <select id="iConto">${stato.conti.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></div>
        <div class="passo-importa"><h3>2. Carica il file di quel conto</h3>
          <label class="zona-file" id="zona"><span class="pulsante primario">Scegli il file</span>
            <span>oppure trascinalo in questo riquadro</span>
            <span class="piccolo">Excel (.xlsx, .xls) o CSV</span>
            <input type="file" id="iFile" accept=".csv,.xls,.xlsx,.txt" class="file-nascosto"></label></div>
      </div>
      ${stato.importazioni.length ? `<div class="pannello"><h2>Importazioni fatte</h2><table><thead><tr><th>Quando</th><th>Conto</th><th>File</th><th class="num">Aggiunti</th><th class="num">Già presenti</th><th></th></tr></thead><tbody>
        ${stato.importazioni.slice().reverse().map((i) => `<tr><td>${dataIt(i.quando.slice(0, 10))}</td><td>${esc((stato.conti.find((c) => c.id === i.contoId) || {}).nome)}</td><td>${esc(i.file)}</td><td class="num">${i.aggiunti}</td><td class="num">${i.doppioni}</td><td>${(stato.conti.find((c) => c.id === i.contoId) || {}).tipo === 'carta' ? `<button class="pulsante piccolo" data-inverti="${i.id}">Inverti i segni</button> ` : ''}<button class="pulsante piccolo pericolo" data-annulla="${i.id}">Annulla</button></td></tr>`).join('')}
      </tbody></table></div>` : ''}`;
    const zona = $('#zona');
    const leggi = (file) => {
      if (!file) return;
      const contoId = $('#iConto').value;
      file.arrayBuffer().then((buf) => {
        try {
          const rows = C.leggiFile(new Uint8Array(buf), file.name, window.XLSX);
          if (!rows.length) return errore('Il file sembra vuoto.');
          const conto = stato.conti.find((c) => c.id === contoId);
          const h = C.trovaIntestazione(rows);
          importazione = { file: file.name, contoId, rows, h, mappa: mappaPer(conto, rows[h]) };
          proponiSegni();
          disegna();
        } catch (e) { console.error(e); errore('Non riesco a leggere questo file.'); }
      });
    };
    $('#iFile').onchange = (e) => leggi(e.target.files[0]);
    zona.ondragover = (e) => { e.preventDefault(); zona.classList.add('sopra'); };
    zona.ondragleave = () => zona.classList.remove('sopra');
    zona.ondrop = (e) => { e.preventDefault(); zona.classList.remove('sopra'); leggi(e.dataTransfer.files[0]); };
    $$('[data-inverti]').forEach((b) => (b.onclick = () => invertiImportazione(b.dataset.inverti)));
    $$('[data-annulla]').forEach((b) => (b.onclick = () => {
      const id = b.dataset.annulla;
      const n = stato.movimenti.filter((m) => m.importazione === id).length;
      if (!confirm(`Tolgo i ${n} movimenti aggiunti da questa importazione?`)) return;
      stato.movimenti = stato.movimenti.filter((m) => m.importazione !== id);
      stato.importazioni = stato.importazioni.filter((i) => i.id !== id); annullabile = null; pulisciAbbinamenti();
      salva(); disegna(); avviso(`${n} movimenti tolti.`);
    }));
  }
  function disegnaAnteprima() {
    const { rows, h, mappa, file } = importazione;
    const intest = rows[h];
    const conto = stato.conti.find((c) => c.id === importazione.contoId);
    const ruolo = (i) => i === mappa.data ? 'data' : i === mappa.dataCassa ? 'dataCassa' : i === mappa.importo ? 'importo' : i === mappa.entrate ? 'entrate' : i === mappa.uscite ? 'uscite' : mappa.descrizione.includes(i) ? 'descrizione' : '';
    const RUOLI = [['', 'non usare'], ['data', 'Data'], ['descrizione', 'Descrizione'], ['importo', 'Importo (+/-)'], ['entrate', 'Entrate'], ['uscite', 'Uscite'], ['dataCassa', 'Data di addebito']];
    const { movimenti, scartate, promemoria } = C.costruisciMovimenti(rows, h, mappa);
    // movimenti tolti a mano in passato, e quelli che forse ci sono già con un altro testo: chi importa può cambiare la scelta
    const tolti = C.giaTolti(stato, conto.id, movimenti), sospetti = C.sospettiDoppioni(stato, conto.id, movimenti);
    const firma = (m) => [m.data, m.importo, m.descrizione].join('|'), scelte = (importazione.scelte = importazione.scelte || {});
    const entra = (x) => (scelte[firma(x.nuovo)] == null ? !x.simile : scelte[firma(x.nuovo)]);
    const lasciati = new Set([...sospetti.filter((x) => !entra(x)).map((x) => x.nuovo), ...(importazione.riprendi ? [] : tolti)]), scelti = movimenti.filter((m) => !lasciati.has(m));
    const { daAggiungere, doppioni } = C.separaDoppioni(stato.movimenti, conto.id, scelti);
    const tot = daAggiungere.reduce((s, m) => s + m.importo, 0);
    const contiPayPal = stato.conti.filter((c) => c.tipo === 'pagamenti');
    const contoSbagliato = C.sembraPayPal(intest) && conto.tipo !== 'pagamenti';
    const dubbiSegni = conto.tipo === 'carta' && C.speseInPositivo(movimenti), opposti = conto.tipo === 'carta' ? C.giaConSegnoOpposto(stato, conto.id, daAggiungere) : 0;
    const okMappa = mappa.data >= 0 && (mappa.importo >= 0 || mappa.entrate >= 0 || mappa.uscite >= 0);
    $('#contenuto').innerHTML = `
      <div class="pannello">
        <h2>${esc(file)} → ${esc(conto.nome)}</h2>
        ${contoSbagliato ? `<div class="barra-attenzione" id="aSbagliato"><span>Questo file sembra l'elenco di <b>PayPal</b>, ma lo stai importando su <b>${esc(conto.nome)}</b>. ${contiPayPal.length ? '' : 'Conviene annullare e aggiungere prima un conto PayPal.'}</span>${contiPayPal.map((c) => `<button class="pulsante primario piccolo" data-passa="${c.id}">Importa su ${esc(c.nome)}</button>`).join('')}</div>` : ''}
        <p class="tenue">Controlla che ogni colonna abbia il ruolo giusto. Per le carte di credito indica la data di addebito, se c'è: la spesa conterà quando esce dalla banca.</p>
        <div class="tabella-scorre"><table class="anteprima"><thead><tr>${intest.map((t, i) => `<th><div>${esc(t)}</div><select data-col="${i}" aria-label="Contenuto della colonna ${esc(t) || i + 1}">${RUOLI.map(([v, n]) => `<option value="${v}" ${ruolo(i) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></th>`).join('')}</tr></thead>
        <tbody>${rows.slice(h + 1, h + 8).map((r) => `<tr>${intest.map((_, i) => `<td title="${esc(r[i])}">${esc(r[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      </div>
      <div class="pannello">
        <h2>Risultato</h2>
        ${okMappa ? `<p><b>${daAggiungere.length}</b> movimenti nuovi${daAggiungere.length ? ` (somma ${euro(tot)} €), dal ${dataIt(daAggiungere.reduce((a, m) => (!a || m.data < a ? m.data : a), ''))} al ${dataIt(daAggiungere.reduce((a, m) => (m.data > a ? m.data : a), ''))}` : ''}.
          ${doppioni.length ? `<br>${doppioni.length} sono già presenti e verranno saltati.` : ''}
          ${tolti.length ? `<br><label><input type="checkbox" id="aRiprendi" ${importazione.riprendi ? 'checked' : ''}> Riprendi anche ${tolti.length === 1 ? 'il movimento che avevi tolto' : `i ${tolti.length} movimenti che avevi tolto`}</label>` : ''}
          ${promemoria.length ? `<br><span class="tenue">${promemoria.length} righe "Promemoria" di PayPal verranno ignorate: non spostano soldi.</span>` : ''}
          ${scartate.length ? `<br><span class="tenue">${scartate.length} righe senza data o importo verranno ignorate (intestazioni, totali, righe vuote).</span>` : ''}</p>`
        : '<p class="ko">Indica almeno la colonna della data e quella dell\'importo.</p>'}
        ${okMappa && conto.tipo === 'carta' ? `<div class="aiuto" id="aSegni" style="margin:0 0 12px"><label><input type="checkbox" id="aInverti" ${mappa.inverti ? 'checked' : ''}> <b>Inverti i segni</b></label>
          <div class="piccolo">${mappa.inverti ? 'Questo file scrive le spese in positivo: con la spunta l\'app le registra come uscite e i rimborsi come entrate.' : dubbiSegni ? '<b>Attenzione:</b> gli importi sono quasi tutti positivi, quindi le spese della carta diventerebbero entrate. Metti la spunta.' : 'Serve se il file scrive le spese in positivo.'}
          ${daAggiungere.length ? `Esempio: ${esc(daAggiungere[0].descrizione)}, <b class="${daAggiungere[0].importo < 0 ? 'neg' : 'pos'}">${euro(daAggiungere[0].importo)} €</b>, sarà ${daAggiungere[0].importo < 0 ? 'una spesa' : 'un\'entrata'}.` : ''}</div></div>` : ''}
        ${sospetti.length ? `<div class="barra-attenzione" id="aSospetti" style="display:block"><b>${sospetti.length === 1 ? 'Un movimento forse c\'è già' : `${sospetti.length} movimenti forse ci sono già`}</b>, con un testo o una data un po' diversi. Metti la spunta solo su quelli da importare.
          <div class="tabella-scorre"><table><thead><tr><th>Importa</th><th>Nel file</th><th>Già nell'app</th><th class="num">Importo €</th></tr></thead><tbody>${sospetti.map((x, i) => `<tr><td><input type="checkbox" data-sospetto="${i}" aria-label="Importa ${esc(x.nuovo.descrizione)}, ${euro(x.nuovo.importo)} €" ${entra(x) ? 'checked' : ''}></td><td class="piccolo">${dataIt(x.nuovo.data)} ${esc(x.nuovo.descrizione)}</td><td class="piccolo">${dataIt(x.presente.data)} ${esc(x.presente.descrizione)}</td><td class="num">${euro(x.nuovo.importo)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
        ${opposti ? `<div class="barra-attenzione" id="aOpposti"><span><b>${opposti === 1 ? '1 movimento c\'è' : `${opposti} movimenti ci sono`} già con il segno opposto.</b> Se importi adesso li conti due volte. Annulla e premi prima "Inverti i segni" accanto all'importazione di allora.</span></div>` : ''}
        <div class="modulo"><button class="pulsante primario" id="aConferma" ${okMappa && daAggiungere.length ? '' : 'disabled'}>Importa</button><button class="pulsante" id="aAnnulla">Annulla</button></div>
      </div>`;
    $$('[data-passa]').forEach((b) => (b.onclick = () => { importazione.contoId = b.dataset.passa; importazione.mappa = mappaPer(stato.conti.find((c) => c.id === b.dataset.passa), intest); proponiSegni(); disegna(); }));
    $$('[data-col]').forEach((s) => (s.onchange = () => {
      const i = Number(s.dataset.col), v = s.value;
      ['data', 'dataCassa', 'importo', 'entrate', 'uscite'].forEach((k) => { if (mappa[k] === i) mappa[k] = -1; });
      mappa.descrizione = mappa.descrizione.filter((x) => x !== i);
      if (v === 'descrizione') mappa.descrizione.push(i), mappa.descrizione.sort((a, b) => a - b);
      else if (v) { mappa[v] = i; if (v === 'importo') mappa.entrate = mappa.uscite = -1; if (v === 'entrate' || v === 'uscite') mappa.importo = -1; }
      disegna();
    }));
    if ($('#aInverti')) $('#aInverti').onchange = (e) => { mappa.inverti = e.target.checked; disegna(); $('#aInverti').focus(); };
    $$('[data-sospetto]').forEach((c) => (c.onchange = () => { scelte[firma(sospetti[Number(c.dataset.sospetto)].nuovo)] = c.checked; disegna(); $(`[data-sospetto="${c.dataset.sospetto}"]`).focus(); }));
    if ($('#aRiprendi')) $('#aRiprendi').onchange = (e) => { importazione.riprendi = e.target.checked; disegna(); $('#aRiprendi').focus(); };
    $('#aAnnulla').onclick = () => { importazione = null; disegna(); };
    $('#aConferma').onclick = () => {
      if (opposti && !confirm(`${opposti === 1 ? '1 movimento è' : `${opposti} movimenti sono`} già nell'app con il segno opposto: importandoli li conti due volte.\n\nImporto lo stesso?`)) return;
      conto.mappatura = { intestazioni: intest.join('|'), mappa: JSON.parse(JSON.stringify(mappa)) };
      if (importazione.riprendi) C.dimenticaTolti(stato, conto.id, tolti);
      const esito = C.importa(stato, conto.id, scelti, file);
      if (esito.aggiunti) { stato.importatoDopoBackup = true; stato.backupRimandato = null; }
      const abbinate = esito.aggiunti ? F.abbinaAutomatico(stato, { soloNome: true }) : 0;
      importazione = null; salva();
      const anni = C.anniPresenti(stato); if (!anni.includes(anno) && anni.length) anno = anni[anni.length - 1];
      annullabile = null;
      scheda = stato.movimenti.some((m) => !m.voceId) || C.addebitiDaRiconoscere(stato).length ? 'classifica' : 'cruscotto'; disegna();
      avviso(`Importati ${esito.aggiunti} movimenti, ${esito.classificati} classificati dalle regole${abbinate ? `, ${abbinate === 1 ? '1 fattura abbinata' : `${abbinate} fatture abbinate`}` : ''}.`);
    };
  }

  // ---------- conti ----------
  /* Perché una carta risulta in credito, e che cosa fare. */
  function avvisoCarta(x) {
    const nome = esc(x.conto.nome), testi = {
      segni: `Il file della carta scrive le spese in positivo e l'app le ha prese per entrate. Inverti i segni: ${x.importazioni.map((i) => `<button class="pulsante piccolo primario" data-inverti="${i.id}">Inverti ${esc(i.file)}</button>`).join(' ')}`,
      iniziale: 'Il saldo iniziale è positivo. Scrivi 0, oppure il debito di quel giorno con il segno meno. Il massimale non va scritto.',
      ricevuti: 'Tra i movimenti della carta ci sono pagamenti ricevuti che l\'app riporta già dalla banca: contano due volte. Annulla quell\'importazione, togli quelle righe dal file e caricalo di nuovo.',
      addebiti: `Gli addebiti pagati dalla banca superano le spese registrate sulla carta (${x.spese}). Forse manca qualche estratto della carta, oppure nella voce dell'addebito sono finite altre uscite della banca. Se il primo addebito riguarda spese di prima, scrivi quel debito nel saldo iniziale con il segno meno.`,
    };
    return `<div class="aiuto carta-positiva" style="margin:0 0 14px"><b>Il saldo di ${nome} è positivo: ${euro(x.saldo)} €.</b> Dovrebbe essere zero o negativo.
      <ul>${x.cause.map((c) => `<li>${testi[c]}</li>`).join('')}</ul>
      <div class="modulo"><button class="pulsante piccolo" data-vedi-carta="${x.conto.id}" data-cosa="spese">Vedi i movimenti della carta</button>${x.addebiti ? `<button class="pulsante piccolo" data-vedi-carta="${x.conto.id}" data-cosa="addebiti">Vedi gli addebiti in banca</button>` : ''}</div></div>`;
  }
  function disegnaConti() {
    const s = C.saldi(stato);
    $('#contenuto').innerHTML = `
      <div class="pannello">
        <h2>I tuoi conti</h2>
        ${C.cartePositive(stato, oggiISO()).map(avvisoCarta).join('')}
        ${stato.conti.length ? `<table><thead><tr><th>Nome</th><th>Tipo</th><th>Saldo iniziale</th><th class="num">Saldo attuale €</th><th>Verifica con l'estratto</th><th></th></tr></thead><tbody>
          ${stato.conti.map((c) => {
            const ver = c.verifiche && c.verifiche[c.verifiche.length - 1];
            let esito = '';
            if (ver) { const calc = C.saldi(stato, ver.data).find((x) => x.conto.id === c.id).saldo; const diff = C.round2(calc - ver.saldo); esito = diff === 0 ? `<span class="ok">✓ al ${dataIt(ver.data)} torna al centesimo</span>` : `<span class="ko">al ${dataIt(ver.data)} differenza ${euro(diff)} €</span>`; }
            return `<tr data-conto="${c.id}"><td><b>${esc(c.nome)}</b></td><td class="piccolo">${TIPI_CONTO[c.tipo]}</td>
              <td class="piccolo"><input type="number" step="0.01" class="cSaldo" aria-label="Saldo iniziale di ${esc(c.nome)}" value="${c.saldoIniziale}" style="width:110px"> al <input type="date" class="cData" aria-label="Data del saldo iniziale di ${esc(c.nome)}" value="${c.dataSaldoIniziale}"></td>
              <td class="num">${euro(s.find((x) => x.conto.id === c.id).saldo)}</td>
              <td class="piccolo"><input type="date" class="vData" aria-label="Data dell'estratto di ${esc(c.nome)}" value="${ver ? ver.data : ''}"> <input type="number" step="0.01" class="vSaldo" aria-label="Saldo sull'estratto di ${esc(c.nome)}" placeholder="saldo" value="${ver ? ver.saldo : ''}" style="width:100px"> <button class="pulsante piccolo vOk" aria-label="Verifica ${esc(c.nome)}">Verifica</button><div>${esito}</div></td>
              <td><button class="pulsante piccolo pericolo cTogli" aria-label="Togli ${esc(c.nome)}">Togli</button></td></tr>`;
          }).join('')}</tbody></table>
          <p class="tenue piccolo" style="margin-top:8px">Saldo iniziale: quanto c'era sul conto all'inizio del giorno indicato. Contano solo i movimenti da quel giorno in poi. Per la verifica scrivi il saldo che leggi sull'estratto a una certa data.</p>`
        : '<p class="tenue">Nessun conto. Aggiungi almeno il conto in banca.</p>'}
      </div>
      <div class="pannello">
        <h2>Aggiungi un conto</h2>
        <div class="modulo">
          <label class="campo" for="nNome"><span>Nome</span><input type="text" id="nNome" placeholder="Es. Banca Intesa, PayPal, Cassa negozio"></label>
          <label class="campo" for="nTipo"><span>Tipo</span><select id="nTipo">${Object.entries(TIPI_CONTO).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="campo" for="nSaldo"><span>Saldo iniziale €</span><input type="number" step="0.01" id="nSaldo" value="0"></label>
          <label class="campo" for="nData"><span>al giorno</span><input type="date" id="nData" value="${anno}-01-01"></label>
          <button class="pulsante primario" id="nAggiungi">Aggiungi</button>
        </div>
        <div class="aiuto" id="nAiuto"></div>
        <p class="tenue piccolo" style="margin-top:10px">Per una carta di credito il programma crea anche la voce "Addebito in banca della carta": usala per l'addebito mensile sul conto, così le spese non si contano due volte.</p>
        <p class="tenue piccolo">Vendi al dettaglio o usi i contanti? Aggiungi un conto di tipo "Cassa": compare la scheda Cassa, dove scrivi incassi e spese in contanti.</p>
      </div>`;
    const aggiornaAiuto = () => {
      const d = $('#nData').value;
      const prima = d ? new Date(Date.parse(d + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10) : '';
      const giorno = d ? dataIt(d) : 'giorno indicato', vigilia = prima ? dataIt(prima) : 'giorno prima';
      $('#nAiuto').innerHTML = {
        banca: `<b>Che cosa scrivo nel saldo iniziale?</b> Quanto c'era sul conto all'inizio del ${giorno}. Lo trovi sull'estratto conto: è il saldo finale del ${vigilia}. Per esempio, se quel giorno l'estratto chiude a 1.250,00 €, scrivi 1250,00.`,
        pagamenti: `<b>Che cosa scrivo nel saldo iniziale?</b> Quanto c'era sulla piattaforma all'inizio del ${giorno}, cioè il saldo finale del ${vigilia}. Se hai aperto l'account dopo, lascia 0.`,
        carta: `<b>Che cosa scrivo nel saldo iniziale?</b> Di solito 0. Se importi l'elenco delle spese con la data di addebito, lascia 0 anche quando un estratto è ancora da pagare: quelle spese conteranno il giorno dell'addebito. Se invece al ${giorno} c'era un debito che non importerai, scrivilo con il segno meno.`,
        cassa: `<b>Che cosa scrivo nel saldo iniziale?</b> I contanti che avevi all'inizio del ${giorno}.`,
      }[$('#nTipo').value] + ` Poi importa tutti i movimenti da quel giorno in poi: quelli precedenti non entrano nel saldo. Potrai sempre correggere la cifra e la data.`;
    };
    $('#nTipo').onchange = aggiornaAiuto;
    $('#nData').onchange = aggiornaAiuto;
    aggiornaAiuto();
    $('#nAggiungi').onclick = () => {
      const nome = $('#nNome').value.trim(); if (!nome) return errore('Scrivi il nome del conto.', $('#nNome'));
      const c = C.aggiungiConto(stato, { nome, tipo: $('#nTipo').value, saldoIniziale: C.parseAmount($('#nSaldo').value) || 0, dataSaldoIniziale: $('#nData').value });
      if (c.tipo === 'carta') {
        const voce = stato.voci[stato.voci.length - 1];
        const banca = stato.conti.find((x) => x.tipo === 'banca');
        const testo = C.nomeEmittente(nome);
        if (testo) stato.regole.push({ id: C.uid(), testo, contoId: banca ? banca.id : '', segno: '-', voceId: voce.id });
      }
      C.preparaCassa(stato); C.applicaRegole(stato);
      if (c.tipo === 'cassa') scheda = 'cassa';
      salva(); disegna(); avviso(c.tipo === 'cassa' ? 'Cassa aggiunta: qui scrivi incassi e spese in contanti.' : 'Conto aggiunto.');
    };
    $$('[data-inverti]').forEach((b) => (b.onclick = () => invertiImportazione(b.dataset.inverti)));
    $$('[data-vedi-carta]').forEach((b) => (b.onclick = () => {
      const v = stato.voci.find((x) => x.contoCollegatoId === b.dataset.vediCarta);
      Object.assign(filtri, { conto: b.dataset.cosa === 'spese' ? b.dataset.vediCarta : '', voce: b.dataset.cosa === 'addebiti' && v ? v.id : '', mese: '', testo: '', progetto: '' });
      scheda = 'movimenti'; disegna(); window.scrollTo(0, 0);
    }));
    $$('tr[data-conto]').forEach((tr) => {
      const c = stato.conti.find((x) => x.id === tr.dataset.conto);
      $('.cSaldo', tr).onchange = (e) => { c.saldoIniziale = C.parseAmount(e.target.value) || 0; salva(); disegna(); };
      $('.cData', tr).onchange = (e) => { c.dataSaldoIniziale = e.target.value; salva(); disegna(); };
      $('.vOk', tr).onclick = () => {
        const data = $('.vData', tr).value, saldo = C.parseAmount($('.vSaldo', tr).value);
        if (!data || saldo == null) return errore('Indica data e saldo dell\'estratto.', !data && $('.vData', tr), saldo == null && $('.vSaldo', tr));
        c.verifiche = [...(c.verifiche || []), { data, saldo }]; salva(); disegna();
      };
      $('.cTogli', tr).onclick = () => {
        const n = stato.movimenti.filter((m) => m.contoId === c.id).length;
        if (!confirm(`Tolgo il conto ${c.nome}${n ? ` e i suoi ${n} movimenti` : ''}?`)) return;
        stato.conti = stato.conti.filter((x) => x.id !== c.id);
        stato.movimenti = stato.movimenti.filter((m) => m.contoId !== c.id);
        stato.regole = stato.regole.filter((r) => r.contoId !== c.id); pulisciAbbinamenti();
        salva(); disegna();
      };
    });
  }

  // ---------- cassa contanti ----------
  const cassaForm = { conto: '', data: '', entrata: true };
  function disegnaCassa() {
    const casse = stato.conti.filter((c) => c.tipo === 'cassa');
    // casse create prima di questa scheda: aggiunge ora la voce per versamenti e prelievi
    if (!stato.voci.some((v) => v.contoCollegatoId === casse[0].id)) { C.preparaCassa(stato); salva(); }
    const cassa = casse.find((c) => c.id === cassaForm.conto) || casse[0];
    const reg = C.registroCassa(stato, cassa.id), righe = reg.righe.filter((r) => r.dataC.startsWith(anno)).reverse(), MAX = 200;
    if (!cassaForm.data) cassaForm.data = S.dataLocale();
    const { entrata } = cassaForm, tipo = entrata ? 'entrata' : 'uscita';
    // propone la voce dell'ultima volta; per il primo incasso quella dei corrispettivi, se c'è
    const ultimo = stato.movimenti.filter((m) => m.aMano && m.voceId && !m.parti && (m.importo > 0) === entrata).pop();
    const corr = stato.voci.find((v) => v.madre && v.tipo === 'entrata' && /corrispettivi/i.test(v.nome));
    const voceId = ultimo ? ultimo.voceId : entrata && corr ? corr.id : '';
    const ver = (cassa.verifiche || [])[(cassa.verifiche || []).length - 1];
    const diff = ver ? C.round2(ver.saldo - C.saldi(stato, ver.data).find((x) => x.conto.id === cassa.id).saldo) : 0;
    $('#contenuto').innerHTML = `
      ${reg.sottoZero ? `<div class="barra-attenzione">⚠️ <div><b>Il ${dataIt(reg.sottoZero.data)} la cassa va sotto zero (${euro(reg.sottoZero.saldo)} €).</b> Manca un incasso o un prelievo, oppure un importo o una data sono sbagliati.</div></div>` : ''}
      <div class="pannello">
        <h2>${esc(cassa.nome)}: ${euro(reg.saldo)} €</h2>
        ${casse.length > 1 ? `<label class="campo" for="kConto" style="max-width:260px"><span>Cassa</span><select id="kConto">${casse.map((c) => `<option value="${c.id}" ${c.id === cassa.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>` : ''}
        <p class="tenue">Scrivi solo i contanti: un incasso al giorno basta. I pagamenti con carta li trovi già tra i movimenti della banca. Lì trovi anche versamenti e prelievi: l'app li riporta qui da sola.</p>
        <div class="modulo">
          <label class="campo" for="kTipo">Che cosa<select id="kTipo"><option value="1" ${entrata ? 'selected' : ''}>Incasso</option><option value="" ${entrata ? '' : 'selected'}>Spesa</option></select></label>
          <label class="campo" for="kData">Data<input type="date" id="kData" value="${cassaForm.data}"></label>
          <label class="campo" for="kImporto">Importo €<input type="text" inputmode="decimal" id="kImporto" size="9" placeholder="0,00"></label>
          <label class="campo" for="kDesc">Descrizione<input type="text" id="kDesc" size="24" placeholder="${entrata ? 'Incasso in contanti' : 'es. Cancelleria'}"></label>
          <label class="campo" for="kVoce">Voce<select id="kVoce" class="rCambia">${opzioniVoci(voceId, tipo)}</select></label>
          <button class="pulsante primario" id="kAggiungi">Aggiungi</button>
        </div>
      </div>
      <div class="pannello"><h2>Conta i contanti</h2>
        <p class="tenue">Conta i soldi in cassa a fine giornata e scrivi quanto c'è: l'app lo confronta con il saldo.</p>
        <div class="modulo"><label class="campo" for="kvData">Giorno<input type="date" id="kvData" value="${ver ? ver.data : cassaForm.data}"></label>
          <label class="campo" for="kvSaldo">Contanti contati €<input type="text" inputmode="decimal" id="kvSaldo" size="9" value="${ver ? euro(ver.saldo) : ''}"></label>
          <button class="pulsante" id="kvOk">Confronta</button>
          ${ver ? (diff === 0 ? `<span class="ok">✓ al ${dataIt(ver.data)} torna al centesimo</span>` : `<span class="ko">al ${dataIt(ver.data)} ${diff < 0 ? 'mancano' : 'ci sono in più'} ${euro(Math.abs(diff))} €</span>`) : ''}</div></div>
      <div class="pannello"><h2>Movimenti di cassa ${anno}</h2>
        ${righe.length ? '<div class="riga-filtri"><button class="pulsante" id="kExcel">Esporta in Excel</button></div>' : ''}
        ${righe.length ? `<div class="tabella-scorre"><table><thead><tr><th>Data</th><th>Descrizione</th><th>Voce</th><th class="num">Importo €</th><th class="num">Saldo €</th><th></th></tr></thead><tbody>
          ${righe.slice(0, MAX).map((r) => `<tr><td>${dataIt(r.dataC)}</td><td class="desc" title="${esc(r.descrizione)}">${r.specchio ? `<span class="etichetta-tipo">dalla banca</span> ${r.importo > 0 ? 'Prelievo' : 'Versamento'}` : esc(r.descrizione)}</td>
            <td class="piccolo">${r.parti ? 'divisa su più voci' : r.voceId ? esc(nomeDi(r.voceId)) : '<span class="ko">da classificare</span>'}</td>
            <td class="num ${r.importo >= 0 ? 'pos' : 'neg'}">${euro(r.importo)}</td><td class="num">${euro(r.saldo)}</td>
            <td>${r.aMano ? `<button class="pulsante piccolo pericolo" data-togli-cassa="${r.id}">Togli</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
          ${righe.length > MAX ? `<p class="tenue">Mostro gli ultimi ${MAX}. Nel file Excel ci sono tutti.</p>` : ''}` : `<p class="tenue">Nessun movimento nel ${anno}.</p>`}
      </div>`;
    if ($('#kConto')) $('#kConto').onchange = (e) => { cassaForm.conto = e.target.value; disegna(); };
    $('#kData').onchange = (e) => { cassaForm.data = e.target.value; };
    $('#kTipo').onchange = (e) => {
      const scritto = [$('#kImporto').value, $('#kDesc').value]; cassaForm.entrata = !!e.target.value; disegna();
      [$('#kImporto').value, $('#kDesc').value] = scritto;
    };
    const aggiungi = () => {
      const r = C.scriviInCassa(stato, cassa.id, { data: $('#kData').value, importo: C.parseAmount($('#kImporto').value), entrata, descrizione: $('#kDesc').value, voceId: $('#kVoce').value });
      if (r.errore) return errore(r.errore, /data/.test(r.errore) && $('#kData'), /importo/.test(r.errore) && $('#kImporto'));
      annullabile = null; proposta = null;
      if (r.movimento.data.slice(0, 4) !== anno) { anno = r.movimento.data.slice(0, 4); stato.annoScelto = anno; }
      salva(); disegna(); $('#kImporto').focus(); avviso(`${entrata ? 'Incasso' : 'Spesa'} di ${euro(Math.abs(r.movimento.importo))} € aggiunt${entrata ? 'o' : 'a'}.`);
    };
    $('#kAggiungi').onclick = aggiungi;
    if ($('#kExcel')) $('#kExcel').onclick = () => esportaCassa(cassa);
    ['#kImporto', '#kDesc'].forEach((x) => ($(x).onkeydown = (e) => { if (e.key === 'Enter') aggiungi(); }));
    $('#kvOk').onclick = () => {
      const data = $('#kvData').value, saldo = C.parseAmount($('#kvSaldo').value);
      if (!data || saldo == null) return errore('Scrivi il giorno e quanti contanti hai contato.', !data && $('#kvData'), saldo == null && $('#kvSaldo'));
      cassa.verifiche = [...(cassa.verifiche || []), { data, saldo }]; salva(); disegna();
    };
    $$('[data-togli-cassa]').forEach((b) => (b.onclick = () => {
      const m = stato.movimenti.find((x) => x.id === b.dataset.togliCassa);
      if (!confirm(`Tolgo "${m.descrizione}" di ${euro(Math.abs(m.importo))} € del ${dataIt(m.data)}?`)) return;
      stato.movimenti = stato.movimenti.filter((x) => x !== m); pulisciAbbinamenti(); annullabile = null; proposta = null; divisione = null; salva(); disegna();
    }));
  }

  // ---------- voci e regole ----------
  const PARTI_VOCI = [['regole', 'Regole'], ['voci', 'Voci'], ['progetti', 'Progetti']];
  let parteVoci = 'regole';
  // le tre parti restano nella pagina e se ne vede una: passando da una all'altra non si perde quello che si sta scrivendo
  function mostraParteVoci() {
    $$('[data-parte-voci]').forEach((b) => { const si = b.dataset.parteVoci === parteVoci; b.classList.toggle('attiva', si); if (si) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
    PARTI_VOCI.forEach(([id]) => { $(`#parte-${id}`).hidden = id !== parteVoci; });
  }
  function disegnaVoci() {
    const uso = new Map(); stato.movimenti.forEach((m) => C.quote(m).forEach((q) => q.voceId && uso.set(q.voceId, (uso.get(q.voceId) || 0) + 1)));
    const usoTot = (v) => [v, ...C.sottovoci(stato, v.id)].reduce((n, x) => n + (uso.get(x.id) || 0), 0);
    const conBilancio = stato.voci.some((v) => v.cc);
    $('#contenuto').innerHTML = `
      <nav class="menu-parti" aria-label="Parti di Voci e regole">${PARTI_VOCI.map(([id, nome]) => `<button data-parte-voci="${id}">${nome}</button>`).join('')}</nav>
      <div class="pannello" id="parte-regole">
        <h2>Regole di classificazione</h2>
        <p class="tenue">Quando la descrizione di un movimento contiene il testo indicato, il movimento va nella voce scelta. Separa più testi con <b>|</b> (es. <i>stripe|gocardless</i>). Le tue regole vengono prima di quelle già incluse, e le più specifiche prima delle altre. Le scelte fatte a mano non vengono mai cambiate.</p>
        <table><thead><tr><th>Se la descrizione contiene</th><th>Conto</th><th>Segno</th><th>Va in</th><th></th></tr></thead><tbody>
          ${stato.regole.map((r) => `<tr><td><code>${esc(r.testo)}</code>${!r.comune && !r.inizio && C.testoGenerico(r.testo) ? '<div class="piccolo nota-misto">Testo molto generico: controlla che non prenda movimenti diversi.</div>' : ''}${r.inizio ? ' <span class="tenue piccolo">(all\'inizio)</span>' : ''}${r.comune ? ' <span class="etichetta-tipo">già inclusa</span>' : ''}</td><td class="piccolo">${esc((stato.conti.find((c) => c.id === r.contoId) || { nome: 'tutti' }).nome)}</td><td>${r.segno === '+' ? 'entrate' : r.segno === '-' ? 'uscite' : 'tutti'}</td><td class="piccolo">${r.dentro ? `${esc(nomeDi(r.voceId))}<div class="tenue">solo tra i movimenti di ${esc(nomeDi(C.madreDi(stato, r.voceId)))}</div>` : `<select class="rCambia" data-regola="${r.id}" aria-label="Voce della regola ${esc(r.testo)}">${opzioniVoci(r.voceId, null, r.segno)}</select>`}</td><td><button class="pulsante piccolo pericolo" data-togli-regola="${r.id}">Togli</button></td></tr>`).join('')}
          <tr class="nuova-regola-titolo"><td colspan="5"><b>Aggiungi regola:</b></td></tr>
          <tr class="nuova-regola"><td><label class="campo" for="rTesto">Se la descrizione contiene<input type="text" id="rTesto" placeholder="es. enel|acea"></label></td>
            <td><label class="campo" for="rConto">Conto<select id="rConto"><option value="">tutti</option>${stato.conti.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></label></td>
            <td><label class="campo" for="rSegno">Segno<select id="rSegno"><option value="">tutti</option><option value="+">entrate</option><option value="-">uscite</option></select></label></td>
            <td><label class="campo" for="rVoce">Va nella voce<select id="rVoce">${opzioniVoci('')}</select></label></td><td><button class="pulsante primario piccolo" id="rAggiungi">Aggiungi</button></td></tr>
        </tbody></table>
        <div class="modulo" style="margin-top:12px"><button class="pulsante" id="rRiapplica">Riapplica le regole a tutti i movimenti</button><span class="tenue piccolo">utile dopo aver cambiato una regola; non tocca le scelte fatte a mano</span></div>
      </div>
      <div class="pannello" id="parte-voci">
        <h2>Voci</h2>
        <p class="tenue">Le sottovoci servono a vedere il dettaglio di una voce, per esempio i tipi di ricavo. Sono facoltative e il totale della voce le comprende.${conBilancio ? ' La colonna Bilancio indica la riga del conto economico (articolo 2425 del codice civile): è un\'indicazione per il commercialista, che può correggerla.' : ''}</p>
        ${!stato.sottovociPronte && C.modelloDi(stato) ? '<p><button class="pulsante" id="svPronte">Aggiungi le sottovoci pronte</button> <span class="tenue piccolo">Le classificazioni già fatte non cambiano. Poi puoi rinominarle o toglierle.</span></p>' : ''}
        ${conBilancio && !stato.vociSocieta && C.vociSocietaMancanti(stato).length ? `<p><button class="pulsante" id="vSocieta">Aggiungi le voci per le società</button> <span class="tenue piccolo">${C.vociSocietaMancanti(stato).map((x) => esc(x.nome)).join(', ')}. Le classificazioni già fatte non cambiano.</span></p>` : ''}
        <table><thead><tr><th>Codice</th><th>Nome</th><th>Tipo</th><th>Gruppo</th>${conBilancio ? '<th>Bilancio</th>' : ''}<th class="num">Movimenti</th><th></th></tr></thead><tbody>
          ${stato.voci.filter((v) => !v.madre || vociAperte.has(v.madre)).map((v) => `<tr data-voce="${v.id}" class="${v.madre ? 'sottovoce' : ''}"><td><input type="text" class="vCod" aria-label="Codice di ${esc(v.nome)}" value="${esc(v.codice)}" size="7"></td><td><input type="text" class="vNome" value="${esc(v.nome)}" size="38" aria-label="Nome della voce ${esc(v.codice)}">${C.sottovoci(stato, v.id).length ? `<div>${freccia(v.id, v.nome)}<span class="tenue piccolo">${C.sottovoci(stato, v.id).length} sottovoci</span></div>` : ''}</td>
            <td><span class="etichetta-tipo ${v.tipo}">${v.tipo}</span></td><td class="piccolo">${v.madre ? '' : esc(v.gruppo)}</td>${conBilancio ? `<td>${v.tipo === 'giroconto' ? '' : `<input type="text" class="vCc" value="${esc(C.bilancio(stato, v))}" size="5" aria-label="Voce di bilancio di ${esc(v.nome)}">`}</td>` : ''}<td class="num">${usoTot(v)}</td>
            <td>${v.madre || v.tipo === 'giroconto' ? '' : '<button class="pulsante piccolo vSotto">+ Sottovoce</button> '}${(!v.madre && usoTot(v)) || v.contoCollegatoId ? '' : `<button class="pulsante piccolo pericolo vTogli">Togli</button>`}</td></tr>`).join('')}
          <tr><td><input type="text" id="nvCod" aria-label="Codice della nuova voce" size="7" placeholder="codice"></td><td><input type="text" id="nvNome" aria-label="Nome della nuova voce" size="38" placeholder="nome della voce"></td>
            <td><select id="nvTipo" aria-label="Tipo della nuova voce"><option value="uscita">uscita</option><option value="entrata">entrata</option><option value="giroconto">giroconto</option></select></td>
            <td><input type="text" id="nvGruppo" aria-label="Gruppo della nuova voce" placeholder="gruppo" size="18"></td>${conBilancio ? '<td></td>' : ''}<td></td><td><button class="pulsante primario piccolo" id="nvAggiungi">Aggiungi</button></td></tr>
        </tbody></table>
      </div>
      <div class="pannello" id="parte-progetti"><h2>Progetti</h2>
        <p class="tenue">Se lavori per progetti, o ricevi contributi per realizzarli, l'app può dirti quanto costa e quanto rende ciascuno.</p>
        <button class="pulsante" id="prAttiva">${stato.usaProgetti ? 'Nascondi i progetti' : 'Attiva i progetti'}</button>${stato.usaProgetti ? ' <span class="tenue piccolo">Progetti e attribuzioni restano salvati.</span>' : ''}</div>`;
    $$('[data-parte-voci]').forEach((b) => (b.onclick = () => { parteVoci = b.dataset.parteVoci; mostraParteVoci(); }));
    mostraParteVoci();
    $('#prAttiva').onclick = () => { stato.usaProgetti = !stato.usaProgetti; filtri.progetto = ''; if (stato.usaProgetti) scheda = 'progetti'; salva(); disegna(); if (stato.usaProgetti) window.scrollTo(0, 0); };
    $('#rAggiungi').onclick = () => {
      const testo = $('#rTesto').value.trim(), voceId = $('#rVoce').value;
      if (!testo || !voceId) return errore('Scrivi il testo e scegli la voce.', !testo && $('#rTesto'), !voceId && $('#rVoce'));
      if (!regolaConfermata(voceId, $('#rSegno').value)) return;
      const n = C.aggiungiRegola(stato, { testo, contoId: $('#rConto').value, segno: $('#rSegno').value, voceId }); salva(); disegna(); avviso(`Regola aggiunta: ${n} movimenti classificati.`);
    };
    $('#rRiapplica').onclick = () => { const n = C.applicaRegole(stato, false); salva(); disegna(); avviso(`${n} movimenti cambiati.`); };
    $$('[data-togli-regola]').forEach((b) => (b.onclick = () => { stato.regole = stato.regole.filter((r) => r.id !== b.dataset.togliRegola); salva(); disegna(); }));
    $$('.rCambia').forEach((x) => (x.onchange = () => {
      if (!x.value) return disegna(); // una regola ha sempre una voce
      const r = stato.regole.find((y) => y.id === x.dataset.regola);
      if (!regolaConfermata(x.value, r.segno)) return disegna();
      const n = C.cambiaVoceRegola(stato, r, x.value);
      salva(); disegna(); avviso(`Regola cambiata: ${n} movimenti spostati.`);
    }));
    if ($('#svPronte')) $('#svPronte').onclick = () => { const n = C.aggiungiSottovociPronte(stato); salva(); disegna(); avviso(`${n} sottovoci aggiunte.`); };
    if ($('#vSocieta')) $('#vSocieta').onclick = () => { const n = C.aggiungiVociSocieta(stato); stato.vociSocieta = true; salva(); disegna(); avviso(n === 1 ? '1 voce aggiunta.' : `${n} voci aggiunte.`); };
    collegaFrecce();
    $$('tr[data-voce]').forEach((tr) => {
      const v = stato.voci.find((x) => x.id === tr.dataset.voce);
      $('.vCod', tr).onchange = (e) => { v.codice = e.target.value; salva(); };
      $('.vNome', tr).onchange = (e) => { v.nome = e.target.value; salva(); };
      if ($('.vCc', tr)) $('.vCc', tr).onchange = (e) => { v.cc = e.target.value.trim(); salva(); disegna(); };
      if ($('.vSotto', tr)) $('.vSotto', tr).onclick = () => {
        const nuova = C.aggiungiSottovoce(stato, v.id, 'Nuova sottovoce'); vociAperte.add(v.id); salva(); disegna();
        const campo = $(`tr[data-voce="${nuova.id}"] .vNome`); campo.focus(); campo.select();
      };
      const t = $('.vTogli', tr); if (t) t.onclick = () => {
        const n = usoTot(v);
        if (v.madre && n && !confirm(`Tolgo la sottovoce ${v.nome}? ${n === 1 ? 'Il suo movimento torna' : `I suoi ${n} movimenti tornano`} nella voce ${nomeDi(v.madre)}.`)) return;
        annullabile = null; proposta = null; divisione = null;
        C.togliVoce(stato, v.id); salva(); disegna();
      };
    });
    $('#nvAggiungi').onclick = () => {
      const nome = $('#nvNome').value.trim(); if (!nome) return errore('Scrivi il nome della voce.', $('#nvNome'));
      stato.voci.push({ id: C.uid(), codice: $('#nvCod').value.trim(), nome, tipo: $('#nvTipo').value, gruppo: $('#nvGruppo').value.trim() || 'Altre voci' });
      salva(); disegna();
    };
  }

  // ---------- fatture ----------
  const F = window.Fatture, R = window.Ritenute;
  let parteFatture = 'elenco'; // oppure 'ritenute'
  const I = window.Iva;
  let fattScelte = new Set(); // fatture da pagare o incassare con un movimento solo
  let periodoIva = null; // periodo con i dettagli aperti nel conto dell'IVA
  let meseRitenute = null; // mese con i pagamenti aperti nel conto delle ritenute
  const filtriF = { direzione: '', stato: '', anno: null, testo: '' };
  let fatturaAperta = null; // id della fattura con i dettagli aperti
  let altriMovimenti = ''; // testo cercato tra tutti i movimenti, per gli abbinamenti fuori dai suggerimenti
  let moduloFattura = null; // null chiuso, {} nuova, oppure la fattura da modificare
  let ultimaImportFatture = null; // esito dell'ultimo caricamento, per poterlo annullare
  // modulo facoltativo: lettura dei PDF con l'AI (ai-pdf.js). Se il file manca, tutto questo resta spento.
  const modAI = () => (window.ModuliAI && window.ModuliAI.pdfFatture) || null;
  let impostazioniAI = false; // pannello della chiave aperto
  let codaAI = []; // fatture lette dall'AI, da controllare una alla volta
  let letturaAI = null; // { fatti, totale, errori } mentre legge e dopo
  const STATI_F = { aperta: ['da saldare', ''], parziale: ['in parte', 'avvicina'], saldata: ['saldata', 'saldata'] };
  const oggiISO = () => S.dataLocale();
  // una fattura ricevuta è un costo, una emessa un ricavo; le note di credito restano libere
  const tipoVoce = (f) => (F.NOTE_CREDITO.includes(f.tipoDoc) ? null : f.direzione === 'ricevuta' ? 'uscita' : 'entrata');
  const nomeTipo = (f) => f.notula ? (R.categoriaDi(f) === 'autore' ? 'Notula, diritto d\'autore' : 'Notula') : (F.NOTE_CREDITO.includes(f.tipoDoc) ? 'Nota di credito ' : '') + (f.direzione === 'ricevuta' ? 'ricevuta' : 'emessa');
  function fattureFiltrate() {
    const t = C.norm(filtriF.testo), oggi = oggiISO();
    return (stato.fatture || []).filter((f) => {
      if (filtriF.direzione === 'notula' ? !f.notula : filtriF.direzione && f.direzione !== filtriF.direzione) return false;
      const p = F.statoPagamento(stato, f, oggi);
      const daCollegare = F.eNota(f) && !p.storna && p.stato !== 'saldata';
      if (filtriF.stato === 'aperte' && (p.stato === 'saldata' || daCollegare)) return false;
      if (filtriF.stato === 'note' && !daCollegare) return false;
      if (filtriF.stato === 'differenze' && !F.haSbilancio(p)) return false;
      if (filtriF.stato === 'scadute' && !p.scaduta) return false;
      if (filtriF.stato === 'saldate' && p.stato !== 'saldata') return false;
      // le fatture ancora da saldare compaiono in ogni anno successivo, finché non sono saldate
      if (filtriF.anno && !(f.data.startsWith(filtriF.anno) || (p.stato !== 'saldata' && f.data.slice(0, 4) < filtriF.anno))) return false;
      if (t && !C.norm([f.controparte, f.numero, f.file, f.nota].join(' ')).includes(t)) return false;
      return true;
    }).sort((a, b) => b.data.localeCompare(a.data) || b.numero.localeCompare(a.numero));
  }
  function disegnaFatture() {
    stato.fatture = stato.fatture || [];
    if (parteFatture === 'ritenute') return disegnaRitenute();
    if (parteFatture === 'iva') return disegnaIva();
    F.aggiornaVoci(stato); // archivi di prima: le fatture già abbinate prendono la voce del movimento
    if (filtriF.anno === null) filtriF.anno = anno;
    const oggi = oggiISO(), r = F.riepilogo(stato, oggi), elenco = fattureFiltrate(), sbil = F.sbilanci(stato);
    const noteSole = stato.fatture.filter((f) => F.eNota(f) && !f.stornaId && F.statoPagamento(stato, f).stato !== 'saldata').length;
    fattScelte = new Set(elenco.filter((f) => fattScelte.has(f.id) && F.statoPagamento(stato, f).stato !== 'saldata').map((f) => f.id));
    const anni = [...new Set(stato.fatture.map((f) => f.data.slice(0, 4)).filter(Boolean).concat(anno))].sort().reverse();
    const conti = new Map(stato.conti.map((c) => [c.id, c.nome]));
    const nostraId = stato.azienda.piva || stato.azienda.cf || '';
    $('#contenuto').innerHTML = `
      ${menuFatture()}
      <div class="griglia g4" style="margin-bottom:18px">
        <div class="indicatore"><div class="etichetta">Da pagare</div><div class="valore neg">${euro(r.ricevuta.residuo)} €</div><div class="nota">${r.ricevuta.aperte} fatture ricevute</div></div>
        <div class="indicatore"><div class="etichetta">Da pagare, scadute</div><div class="valore ${r.ricevuta.scadute ? 'neg' : ''}">${euro(r.ricevuta.residuoScaduto)} €</div><div class="nota">${r.ricevuta.scadute} fatture</div></div>
        <div class="indicatore"><div class="etichetta">Da incassare</div><div class="valore pos">${euro(r.emessa.residuo)} €</div><div class="nota">${r.emessa.aperte} fatture emesse</div></div>
        <div class="indicatore"><div class="etichetta">Da incassare, scadute</div><div class="valore ${r.emessa.scadute ? 'neg' : ''}">${euro(r.emessa.residuoScaduto)} €</div><div class="nota">${r.emessa.scadute} fatture</div></div>
      </div>
      <div class="pannello">
        <div class="testa-adempimenti"><h2>Fatture e notule</h2>
          <div class="modulo"><label class="pulsante primario">Carica XML<input type="file" id="fXml" accept=".xml,.p7m,.zip" multiple class="file-nascosto"></label>
            <button class="pulsante" id="fNuova">Aggiungi a mano</button>
            <button class="pulsante" id="fNotula">Aggiungi una notula</button>
            ${modAI() ? (modAI().configurato() ? `<label class="pulsante">Leggi PDF con l'AI<input type="file" id="fPdfAI" accept=".pdf" multiple class="file-nascosto"></label>` : `<button class="pulsante" id="fPdfAIImposta">Leggi PDF con l'AI</button>`) : ''}
            <button class="pulsante" id="fAuto" title="Abbina solo i casi sicuri: stesso importo e nome della controparte nel movimento, oppure un solo movimento possibile">Abbina in automatico</button></div></div>
        <p class="tenue piccolo">Carica gli XML delle fatture elettroniche, anche firmati (.p7m) o in uno zip scaricato dal cassetto fiscale. Le fatture in PDF si registrano a mano${modAI() ? ` oppure si fanno leggere all'AI (<a href="#" id="fAIImp">${modAI().impostazioni().fornita ? 'come funziona' : 'impostazioni'}</a>)` : ''}.</p>
        ${modAI() && impostazioniAI ? pannelloAI() : ''}
        ${letturaAI ? `<div class="aiuto" id="aiStato" role="status" style="margin:0 0 12px">${testoLetturaAI()}</div>` : ''}
        <div class="modulo" style="margin:10px 0">
          <label class="campo" for="fPiva">Partita IVA o codice fiscale di ${esc(stato.azienda.nome)}<input type="text" id="fPiva" value="${esc(nostraId)}" size="18" placeholder="serve per riconoscere ricevute ed emesse"></label>
          ${nostraId ? '' : `<label class="campo" for="fDir">Senza partita IVA, le fatture caricate sono<select id="fDir"><option value="ricevuta">ricevute</option><option value="emessa">emesse</option></select></label>`}
        </div>
        ${ultimaImportFatture ? `<div class="aiuto" style="margin:0 0 12px">${ultimaImportFatture.testo} ${ultimaImportFatture.aggiunte ? '<button class="pulsante piccolo" id="fAnnullaImp">Annulla il caricamento</button>' : ''}</div>` : ''}
        ${moduloFattura ? (moduloFattura.notula ? moduloNotula() : moduloNuovaFattura()) : ''}
        <div class="riga-filtri">
          <select id="ffDir" aria-label="Filtra tra ricevute ed emesse"><option value="">Ricevute ed emesse</option><option value="ricevuta" ${filtriF.direzione === 'ricevuta' ? 'selected' : ''}>Solo ricevute</option><option value="emessa" ${filtriF.direzione === 'emessa' ? 'selected' : ''}>Solo emesse</option><option value="notula" ${filtriF.direzione === 'notula' ? 'selected' : ''}>Solo notule</option></select>
          <select id="ffStato" aria-label="Filtra per pagamento">${[['', 'Tutte'], ['aperte', 'Da saldare'], ['scadute', 'Scadute'], ['saldate', 'Saldate'], ['differenze', 'Con differenze'], ['note', 'Note di credito da collegare']].map(([v, n]) => `<option value="${v}" ${filtriF.stato === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
          <select id="ffAnno" aria-label="Filtra per anno"><option value="">Tutti gli anni</option>${anni.map((a) => `<option ${a === filtriF.anno ? 'selected' : ''}>${a}</option>`).join('')}</select>
          <input type="search" id="ffTesto" aria-label="Cerca controparte, numero o file" placeholder="Cerca controparte, numero, file" value="${esc(filtriF.testo)}">
          <span class="tenue piccolo">${elenco.length} fatture${filtriF.anno ? ', con quelle degli anni prima ancora da saldare' : ''}</span>
        </div>
        ${sbil.quante && filtriF.stato !== 'differenze' ? `<div class="barra-attenzione" id="sbilanci"><span><b>${sbil.quante === 1 ? 'Una fattura ha un pagamento che non torna' : `${sbil.quante} fatture hanno pagamenti che non tornano`}</b>: ${[sbil.meno && `${euro(sbil.meno)} € in meno`, sbil.piu && `${euro(sbil.piu)} € in più`].filter(Boolean).join(', ')}.</span><button class="pulsante piccolo" data-stato-fatture="differenze">Vedi</button></div>` : ''}
        ${noteSole && filtriF.stato !== 'note' ? `<div class="barra-attenzione" id="noteSole"><span><b>${noteSole === 1 ? 'Una nota di credito è' : `${noteSole} note di credito sono`} da collegare</b> alla fattura che ${noteSole === 1 ? 'storna' : 'stornano'}.</span><button class="pulsante piccolo" data-stato-fatture="note">Vedi</button></div>` : ''}
        ${barraInsieme()}
        ${elenco.length ? `<div class="tabella-scorre"><table class="fatture">
          <thead><tr><th>Data</th><th>Tipo</th><th>Numero</th><th>Controparte</th><th class="num">Totale €</th><th class="num">Resta €</th><th>Scadenza</th><th>Stato</th><th>Voce</th><th></th></tr></thead>
          <tbody>${elenco.map((f) => rigaFattura(f, oggi, conti)).join('')}</tbody></table></div>`
          : `<p class="tenue">${stato.fatture.length ? 'Nessuna fattura con questi filtri.' : 'Ancora nessuna fattura. Carica gli XML o aggiungine una a mano.'}</p>`}
      </div>`;
    collegaFatture();
  }
  function rigaFattura(f, oggi, conti) {
    const p = F.statoPagamento(stato, f, oggi), [nomeStato, classe] = STATI_F[p.stato];
    const aperta = fatturaAperta === f.id, sola = F.eNota(f) && !p.storna && p.stato !== 'saldata', tutta = p.storno && p.storno >= f.daPagare - 0.005 && !p.saldato;
    const badge = p.storna ? ['storno', 'saldata'] : sola ? ['da collegare', 'avvicina'] : p.inPiu ? [p.storno ? 'da rimborsare' : 'pagata in più', 'vicino'] : tutta ? ['stornata', 'saldata'] : p.scaduta ? ['scaduta', 'scaduto'] : [nomeStato, classe];
    return `<tr data-fattura="${f.id}" class="${aperta ? 'aperta' : ''}">
      <td>${p.stato === 'saldata' ? '' : `<input type="checkbox" class="fScegli" aria-label="Scegli ${f.notula ? 'la notula' : 'la fattura'} ${esc(f.numero)} di ${esc(f.controparte)}" ${fattScelte.has(f.id) ? 'checked' : ''}> `}${dataIt(f.data)}</td>
      <td><span class="etichetta-tipo ${f.direzione === 'ricevuta' ? 'uscita' : 'entrata'}">${nomeTipo(f)}</span></td>
      <td>${esc(f.numero)}</td>
      <td class="desc" title="${esc(f.controparte)}">${esc(f.controparte)}${f.file ? `<div class="tenue piccolo">📄 ${esc(f.file)}</div>` : ''}</td>
      <td class="num">${euro(f.totale)}</td>
      <td class="num">${p.inPiu ? `${euro(-p.inPiu)}` : p.stato === 'saldata' ? '' : euro(p.residuo)}</td>
      <td>${dataIt(f.scadenza)}</td>
      <td><span class="scadenza ${badge[1]}">${badge[0]}</span>${p.storna ? `<div class="tenue piccolo">fattura ${esc(p.storna.numero)}</div>` : p.storno && !tutta ? `<div class="tenue piccolo">stornata in parte: ${euro(p.storno)} €</div>` : ''}${p.accettata ? `<div class="tenue piccolo">differenza accettata: ${euro(Math.abs(p.accettata))} €</div>` : ''}${p.stato === 'saldata' && p.data ? `<div class="tenue piccolo">il ${dataIt(p.data)}</div>` : ''}</td>
      <td><select class="fVoce ${f.voceId ? '' : 'da-fare'}" aria-label="Voce della ${f.notula ? 'notula di ' + esc(f.controparte) : 'fattura ' + esc(f.numero)}">${opzioniVoci(f.voceId, tipoVoce(f))}</select>${stato.usaProgetti ? `<select class="fProgettoRiga sProgetto" aria-label="Progetto della fattura ${esc(f.numero)}"><option value="">— nessun progetto —</option>${opzioniProgetti(f.progettoId)}</select>` : ''}</td>
      <td><button class="pulsante piccolo" data-apri-fattura="${f.id}" aria-expanded="${aperta}">${aperta ? 'Chiudi' : p.stato === 'saldata' ? 'Dettagli' : sola ? 'Collega' : 'Abbina'}</button></td></tr>
      ${aperta ? `<tr class="dettaglio-fattura"><td colspan="10">${dettaglioFattura(f, p, conti)}</td></tr>` : ''}`;
  }
  function dettaglioFattura(f, p, conti) {
    const verbo = F.segnoAtteso(f) < 0 ? 'pagamento' : 'incasso';
    const riga = (m, bottone, importo = m.importo, sotto = '') => `<li><span>${dataIt(C.dataContabile(m))}</span><span class="piccolo">${esc(conti.get(m.contoId) || '')}</span><span class="desc" title="${esc(m.descrizione)}">${esc(m.descrizione)}${sotto ? `<span class="tenue piccolo" style="display:block">${sotto}</span>` : ''}</span><span class="num ${importo >= 0 ? 'pos' : 'neg'}">${euro(importo)}</span>${bottone}</li>`;
    const attendeRimborso = !!p.storna && !f.movimenti.length && F.statoPagamento(stato, p.storna).inPiu > 0;
    const cand = p.stato === 'saldata' && !attendeRimborso ? [] : F.candidati(stato, f), quasi = p.stato === 'saldata' ? [] : F.quasiUguali(stato, f).slice(0, 5);
    const scarto = (d) => (Math.abs(d) < 0.005 ? '' : d > 0 ? `${euro(d)} € in più` : `${euro(-d)} € in meno`);
    const insieme = (m) => (F.condiviso(f, m.id) ? `parte di un movimento da ${euro(m.importo)} €${F.documentiDi(stato, m.id).length > 1 ? `, con ${F.documentiDi(stato, m.id).filter((x) => x !== f).map((x) => esc(x.numero || x.controparte)).join(', ')}` : ''}` : '');
    const t = C.norm(altriMovimenti);
    const altri = p.stato === 'saldata' || !t ? [] : F.candidati(stato, f, true).filter((c) => C.norm(c.m.descrizione).includes(t) && !cand.some((x) => x.m.id === c.m.id)).slice(0, 15);
    return `<div class="griglia g2">
      <div><h3>Dati della ${f.notula ? 'notula' : 'fattura'}</h3>
        <table class="compatta"><tbody>
          ${f.notula ? `<tr><td>Compenso</td><td class="num">${euro(R.compensoDi(f))}</td></tr>${f.bollo ? `<tr><td>Marca da bollo</td><td class="num">${euro(f.bollo)}</td></tr>` : ''}`
            : `<tr><td>Imponibile</td><td class="num">${euro(f.imponibile)}</td></tr><tr><td>IVA</td><td class="num">${euro(f.iva)}</td></tr>`}
          <tr><td>Totale</td><td class="num">${euro(f.totale)}</td></tr>
          ${f.ritenuta ? `<tr><td>Ritenuta d'acconto</td><td class="num">${euro(-f.ritenuta)}</td></tr>` : ''}
          ${p.note && p.note.length ? p.note.map((n) => `<tr><td>Nota di credito ${esc(n.numero)}</td><td class="num">${euro(-n.daPagare)}</td></tr>`).join('') : ''}
          <tr class="totale"><td>Da ${F.segnoAtteso(f) < 0 ? 'pagare' : 'incassare'}</td><td class="num">${euro(C.round2(f.daPagare - (p.storno || 0)))}</td></tr>
          ${p.saldato && !p.storna && (F.haSbilancio(p) || p.accettata || p.storno) ? `<tr><td>${F.segnoAtteso(f) < 0 ? 'Pagato' : 'Incassato'}${p.rimborsato ? ', tolti i rimborsi' : ''}</td><td class="num">${euro(p.saldato)}</td></tr>` : ''}
          ${F.haSbilancio(p) ? `<tr class="totale"><td>${p.inPiu ? 'In più' : 'Manca'}</td><td class="num neg">${euro(p.inPiu || p.residuo)}</td></tr>` : ''}
        </tbody></table>
        ${f.notula ? `<p class="tenue piccolo">${esc((R.TIPI[f.notula] || R.TIPI.occasionale).nome)}</p>` : ''}
        ${f.idFiscale ? `<p class="tenue piccolo">P. IVA / C.F. della controparte: ${esc(f.idFiscale)}</p>` : ''}
        ${f.ritenuta ? `<p class="tenue piccolo">${f.direzione === 'emessa' ? 'La ritenuta la versa il cliente al posto tuo.' : 'La ritenuta non passa dalla controparte: si versa con l\'F24.'}</p>` : ''}
        ${f.file ? `<p class="piccolo">File: ${esc(f.file)}</p>` : ''}${f.nota ? `<p class="piccolo">${esc(f.nota)}</p>` : ''}
        ${F.haSbilancio(p) ? `<div class="aiuto" id="fDifferenza" style="margin:8px 0"><b>${p.inPiu ? (p.storno ? `${euro(p.inPiu)} € da farti rimborsare o compensare.` : `${euro(p.inPiu)} € in più del dovuto.`) : `Mancano ${euro(p.residuo)} €.`}</b> ${p.inPiu && p.storno ? 'Quando arriva il rimborso, apri la nota di credito e abbinalo.' : p.inPiu ? 'Se il pagamento copre anche altre fatture, libera l\'avanzo e abbinalo a quelle.' : 'Abbina il prossimo pagamento quando arriva.'}
          <div class="modulo" style="margin-top:6px">${p.inPiu && !p.storno ? '<button class="pulsante piccolo" id="fLibera">Libera l\'avanzo</button>' : ''}<button class="pulsante piccolo" id="fAccetta">Accetta la differenza</button></div></div>` : ''}
        ${p.accettata ? '<p class="piccolo">Hai accettato la differenza. <button class="come-link" id="fRiapri">Annulla</button></p>' : ''}
        ${datiIva(f)}
        <p class="tenue piccolo">${f.origine === 'xml' ? 'Letta dall\'XML.' : 'Registrata a mano.'}</p>
        <div class="modulo"><button class="pulsante piccolo" data-modifica-fattura="${f.id}">Modifica</button><button class="pulsante piccolo pericolo" data-togli-fattura="${f.id}">Togli la ${f.notula ? 'notula' : 'fattura'}</button></div>
      </div>
      <div>${storniFattura(f, p)}<h3>${p.movimenti.length ? (p.stato === 'saldata' ? 'Saldata con' : 'Abbinata a') : `Nessun ${verbo} abbinato`}</h3>
        ${p.movimenti.length ? `<ul class="elenco-movimenti">${p.movimenti.map((m) => riga(m, `<button class="pulsante piccolo" data-separa="${m.id}">Separa</button>`, F.importoDi(f, m), insieme(m))).join('')}</ul>` : ''}
        ${p.stato === 'saldata' ? (attendeRimborso && cand.length ? `<h3>Movimenti che possono essere il rimborso</h3><ul class="elenco-movimenti">${cand.slice(0, 8).map((c) => riga(c.m, `<button class="pulsante piccolo primario" data-abbina="${c.m.id}">Abbina</button>`, c.disponibile)).join('')}</ul>` : '') : `
          <h3>${cand.length ? `Movimenti da ${euro(p.residuo)} € che possono esserne il ${verbo}` : `Nessun movimento da ${euro(p.residuo)} € in date vicine alla fattura`}</h3>
          ${cand.length ? `<ul class="elenco-movimenti">${cand.slice(0, 8).map((c) => riga(c.m, `<button class="pulsante piccolo primario" data-abbina="${c.m.id}">Abbina</button>`, c.disponibile)).join('')}</ul>` : ''}
          ${quasi.length ? `<h3>Stesso nome, importo diverso</h3><ul class="elenco-movimenti" id="fQuasi">${quasi.map((c) => riga(c.m, `<button class="pulsante piccolo" data-abbina="${c.m.id}">Abbina</button>`, c.disponibile, scarto(c.diff))).join('')}</ul>` : ''}
          <div class="modulo" style="margin-top:10px"><label class="campo" for="fAltri">Cerca tra gli altri movimenti (pagamenti in più rate, importi diversi)<input type="search" id="fAltri" value="${esc(altriMovimenti)}" placeholder="es. il nome della controparte"></label></div>
          ${altri.length ? `<ul class="elenco-movimenti">${altri.map((c) => riga(c.m, `<button class="pulsante piccolo" data-abbina="${c.m.id}">Abbina</button>`, c.disponibile, scarto(c.diff))).join('')}</ul>` : t ? '<p class="tenue piccolo">Nessun movimento con questo testo.</p>' : ''}`}
      </div></div>`;
  }
  /* Note di credito: la fattura che stornano, o quelle che si possono collegare. */
  function storniFattura(f, p) {
    if (F.eNota(f)) {
      if (p.storna) return `<h3>Storna la fattura</h3><ul class="elenco-movimenti corto"><li><span>${dataIt(p.storna.data)}</span><span class="desc">${esc(p.storna.numero)} di ${esc(p.storna.controparte)}</span><span class="num">${euro(p.storna.totale)}</span><button class="pulsante piccolo" id="fScollega">Scollega</button></li></ul>`;
      const c = F.stornabili(stato, f).slice(0, 8);
      return `<h3>${c.length ? 'Quale fattura storna?' : 'Nessuna fattura precedente di questa controparte'}</h3>${c.length ? `<ul class="elenco-movimenti corto">${c.map((x) => `<li><span>${dataIt(x.data)}</span><span class="desc">${esc(x.numero)}</span><span class="num">${euro(x.totale)}</span><button class="pulsante piccolo primario" data-storna="${x.id}">Collega</button></li>`).join('')}</ul>` : '<p class="tenue piccolo">Aggiungi prima la fattura, poi collega la nota.</p>'}`;
    }
    const libere = stato.fatture.filter((n) => F.eNota(n) && !n.stornaId && F.statoPagamento(stato, n).stato !== 'saldata' && F.stornabili(stato, n).includes(f));
    return libere.length ? `<h3>Note di credito da collegare</h3><ul class="elenco-movimenti corto">${libere.map((n) => `<li><span>${dataIt(n.data)}</span><span class="desc">${esc(n.numero)}</span><span class="num">${euro(-n.totale)}</span><button class="pulsante piccolo" data-con-nota="${n.id}">Collega</button></li>`).join('')}</ul>` : '';
  }
  /* Pagamento o incasso di più fatture insieme. */
  function barraInsieme() {
    const docs = stato.fatture.filter((f) => fattScelte.has(f.id)); if (!docs.length) return '';
    const misti = new Set(docs.map((f) => f.direzione)).size > 1, tot = F.residuoCon(stato, docs), c = docs.length > 1 && !misti ? F.candidatiInsieme(stato, docs).slice(0, 6) : [];
    return `<div class="scelte-scadenze" id="insieme"><h3>${docs.length === 1 ? '1 fattura scelta' : `${docs.length} fatture scelte`}: ${euro(Math.abs(tot))} € da ${tot < 0 ? 'pagare' : 'incassare'}</h3>
      ${docs.length === 1 ? '<p class="tenue piccolo">Scegli le altre fatture saldate con lo stesso movimento.</p>' : misti ? '<p class="ko">Scegli solo fatture ricevute o solo fatture emesse.</p>'
        : c.length ? `<ul class="elenco-movimenti corto">${c.map((x) => `<li><span>${dataIt(C.dataContabile(x.m))}</span><span class="desc" title="${esc(x.m.descrizione)}">${esc(x.m.descrizione)}<span class="${x.diff ? 'ko' : 'ok'} piccolo" style="display:block">${x.diff ? `${euro(Math.abs(x.diff))} € in ${x.diff > 0 ? 'più' : 'meno'}` : 'importo uguale'}</span></span><span class="num ${x.disponibile >= 0 ? 'pos' : 'neg'}">${euro(x.disponibile)}</span><button class="pulsante piccolo primario" data-insieme="${x.m.id}">Abbina a tutte</button></li>`).join('')}</ul><p class="tenue piccolo">L'app salda prima le fatture più vecchie. Se il pagamento non basta, la differenza resta sull'ultima.</p>`
          : '<p class="tenue piccolo">Nessun movimento con questo totale, né con il nome della controparte e un importo vicino.</p>'}
      <button class="pulsante piccolo" id="insiemeNo">Togli la scelta</button></div>`;
  }
  function datiIva(f) {
    if (!f.iva || !I.scelte(stato).periodo) return '';
    const r = I.righe(stato, I.meseDi(f).slice(0, 4)).find((x) => x.f === f); if (r && r.esclusa) return `<p class="tenue piccolo">Fuori dal conto dell'IVA: ${esc(r.esclusa)}.</p>`;
    const [a, m] = f.data.slice(0, 7).split('-').map(Number), mesi = Array.from({ length: 13 }, (_, i) => { const t = a * 12 + m - 1 + i; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; });
    return `<div class="modulo" style="margin:8px 0"><label class="campo" for="fMeseIva">L'IVA conta a<select id="fMeseIva">${mesi.map((x) => `<option value="${x}" ${x === I.meseDi(f) ? 'selected' : ''}>${MESI[Number(x.slice(5)) - 1]} ${x.slice(0, 4)}</option>`).join('')}</select></label>
      ${f.direzione === 'ricevuta' ? `<label class="campo" for="fDetraibile">IVA che recuperi, %<input type="text" id="fDetraibile" inputmode="decimal" size="5" value="${String(I.quotaDetraibile(stato, f)).replace('.', ',')}"></label>` : ''}</div>`;
  }
  function collegaDettaglio(f) {
    const fatto = () => { salva(); disegna(); };
    if ($('#fScollega')) $('#fScollega').onclick = () => { F.scollegaNota(f); fatto(); };
    const storna = (nota, fattura) => { F.collegaNota(stato, nota, fattura); F.abbinaAutomatico(stato, { soloNome: true }); fatto(); avviso(`Nota di credito collegata alla fattura ${fattura.numero}.`); };
    $$('[data-storna]').forEach((b) => (b.onclick = () => storna(f, stato.fatture.find((x) => x.id === b.dataset.storna))));
    $$('[data-con-nota]').forEach((b) => (b.onclick = () => storna(stato.fatture.find((x) => x.id === b.dataset.conNota), f)));
    if ($('#fLibera')) $('#fLibera').onclick = () => { const n = F.statoPagamento(stato, f).inPiu; if (!F.liberaAvanzo(stato, f)) return errore('Separa prima uno dei pagamenti abbinati.'); fatto(); avviso(`${euro(n)} € liberi: ora li puoi abbinare a un'altra fattura.`); };
    if ($('#fAccetta')) $('#fAccetta').onclick = () => { F.accettaDifferenza(stato, f); fatto(); };
    if ($('#fRiapri')) $('#fRiapri').onclick = () => { delete f.differenzaOk; fatto(); };
    if ($('#fMeseIva')) $('#fMeseIva').onchange = (e) => { if (e.target.value === f.data.slice(0, 7)) delete f.meseIva; else f.meseIva = e.target.value; fatto(); };
    if ($('#fDetraibile')) $('#fDetraibile').onchange = (e) => { const v = C.parseAmount(e.target.value); if (v == null || v < 0 || v > 100) return errore('Scrivi una percentuale tra 0 e 100.', e.target); f.ivaDetraibile = v; fatto(); };
  }
  function moduloNuovaFattura() {
    const f = moduloFattura, nuova = !f.id, num = (n) => (n || n === 0 ? String(n).replace('.', ',') : '');
    const ai = f.daAI;
    return `<div class="scelte-scadenze" id="moduloFattura"><h3>${ai ? 'Controlla la fattura letta dall\'AI' : nuova ? 'Aggiungi una fattura' : 'Modifica la fattura'}</h3>
      ${ai ? `<div class="aiuto" style="margin:0 0 10px">Dati letti dall'AI da <b>${esc(f.file)}</b>: confrontali con il PDF prima di aggiungere la fattura.${ai.avvisi.length ? `<ul>${ai.avvisi.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}</div>` : ''}
      <div class="modulo">
        <label class="campo" for="mDir">Tipo<select id="mDir"><option value="ricevuta">ricevuta</option><option value="emessa" ${f.direzione === 'emessa' ? 'selected' : ''}>emessa</option></select></label>
        <label class="campo"><span>&nbsp;</span><span><input type="checkbox" id="mNota" ${F.NOTE_CREDITO.includes(f.tipoDoc) ? 'checked' : ''}> nota di credito</span></label>
        <label class="campo" for="mControparte">Fornitore o cliente<input type="text" id="mControparte" value="${esc(f.controparte)}" size="26"></label>
        <label class="campo" for="mId">P. IVA o C.F. (facoltativo)<input type="text" id="mId" value="${esc(f.idFiscale)}" size="14"></label>
        <label class="campo" for="mNumero">Numero<input type="text" id="mNumero" value="${esc(f.numero)}" size="12"></label>
        <label class="campo" for="mData">Data<input type="date" id="mData" value="${esc(f.data)}"></label>
      </div>
      <div class="modulo" style="margin-top:10px">
        <label class="campo" for="mTotale">Totale €<input type="text" id="mTotale" value="${num(f.totale)}" size="9" inputmode="decimal"></label>
        <label class="campo" for="mIva">di cui IVA €<input type="text" id="mIva" value="${num(f.iva)}" size="8" inputmode="decimal" placeholder="0"></label>
        <label class="campo" for="mRitenuta">Ritenuta €<input type="text" id="mRitenuta" value="${num(f.ritenuta)}" size="8" inputmode="decimal" placeholder="0"></label>
        <label class="campo" for="mScadenza">Scadenza<input type="date" id="mScadenza" value="${esc(f.scadenza)}"></label>
        <label class="campo" for="mVoce">Voce<select id="mVoce">${opzioniVoci(f.voceId, f.direzione ? tipoVoce(f) : null)}</select></label>
      </div>
      <div class="modulo" style="margin-top:8px"><button class="pulsante piccolo" id="mCercaEuro">Cerca l'importo tra i movimenti</button><span class="tenue piccolo">Utile per le fatture in dollari o altra valuta: prende gli euro usciti dalla banca.</span></div>
      <div id="mProposte" role="status"></div>
      ${f.direzione === 'emessa' || f.origine === 'xml' ? '' : '<div class="modulo" style="margin-top:8px"><button class="pulsante piccolo" id="mInNotula">È una notula</button><span class="tenue piccolo">Senza IVA, con la ritenuta calcolata: prestazioni occasionali e diritti d\'autore.</span></div>'}
      <div class="modulo" style="margin-top:10px">
        <label class="campo" for="mFile">File (ne resta solo il nome)<input type="text" id="mFile" value="${esc(f.file)}" size="30" placeholder="es. Zapier invoice 2027-01.pdf"></label>
        <label class="pulsante piccolo">Scegli il PDF<input type="file" id="mPdf" accept=".pdf,image/*" class="file-nascosto"></label>
        <label class="campo" for="mNotaTesto">Nota<input type="text" id="mNotaTesto" value="${esc(f.nota)}" size="30"></label>
      </div>
      <div class="modulo" style="margin-top:12px"><button class="pulsante primario" id="mSalva">${nuova ? 'Aggiungi' : 'Salva'}</button><button class="pulsante" id="mChiudi">${ai ? 'Salta questo PDF' : 'Chiudi'}</button></div>
    </div>`;
  }
  // ---------- notule e ritenute ----------
  const menuFatture = () => `<nav class="menu-parti" aria-label="Parti di Fatture">${[['elenco', 'Fatture e notule'], ['iva', 'IVA'], ['ritenute', 'Ritenute']].map(([id, nome]) => `<button data-parte-fatture="${id}" ${id === parteFatture ? 'class="attiva" aria-current="true"' : ''}>${nome}</button>`).join('')}</nav>`;
  function collegaMenuFatture() {
    $$('[data-parte-fatture]').forEach((b) => (b.onclick = () => { parteFatture = b.dataset.parteFatture; disegna(); $(`[data-parte-fatture="${parteFatture}"]`).focus(); }));
  }
  // se la voce dedicata non c'è ancora, il modulo propone di crearla al salvataggio
  function vociNotula(tipo, scelta) {
    const v = R.vocePer(stato, tipo);
    return (v ? '' : `<option value="+" ${scelta ? '' : 'selected'}>Crea la voce "${esc(R.nomeVocePer(tipo))}"</option>`) + opzioniVoci(scelta || (v && v.id), 'uscita');
  }
  function moduloNotula() {
    const f = moduloFattura, nuova = !f.id, num = (n) => (n || n === 0 ? String(n).replace('.', ',') : '');
    return `<div class="scelte-scadenze" id="moduloFattura"><h3>${nuova ? 'Aggiungi una notula' : 'Modifica la notula'}</h3>
      <div class="modulo">
        <label class="campo" for="nTipo">Tipo<select id="nTipo">${Object.entries(R.TIPI).map(([id, t]) => `<option value="${id}" ${id === f.notula ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select></label>
        <label class="campo" for="mControparte">Chi l'ha emessa<input type="text" id="mControparte" value="${esc(f.controparte)}" size="26"></label>
        <label class="campo" for="mId">Codice fiscale (facoltativo)<input type="text" id="mId" value="${esc(f.idFiscale)}" size="18"></label>
        <label class="campo" for="mNumero">Numero (facoltativo)<input type="text" id="mNumero" value="${esc(f.numero)}" size="8"></label>
        <label class="campo" for="mData">Data<input type="date" id="mData" value="${esc(f.data)}"></label>
      </div>
      <div class="modulo" style="margin-top:10px">
        <label class="campo" for="nCompenso">Compenso lordo €<input type="text" id="nCompenso" value="${num(f.totale == null || f.totale === '' ? '' : R.compensoDi(f))}" size="10" inputmode="decimal"></label>
        <label class="campo" for="nBollo">Marca da bollo €<input type="text" id="nBollo" value="${num(f.bollo || '')}" size="6" inputmode="decimal" placeholder="0"></label>
        <label class="campo" for="mRitenuta">Ritenuta €<input type="text" id="mRitenuta" value="${num(f.ritenuta)}" size="8" inputmode="decimal"></label>
        <label class="campo" for="mScadenza">Da pagare entro<input type="date" id="mScadenza" value="${esc(f.scadenza)}"></label>
        <label class="campo" for="mVoce">Voce<select id="mVoce">${vociNotula(f.notula, f.voceId)}</select></label>
      </div>
      <p id="nNetto" role="status"></p>
      <p class="tenue piccolo">Scrivi il bollo solo se lo rimborsi tu. Se il commercialista ti indica una ritenuta diversa, correggila.</p>
      <div class="modulo" style="margin-top:10px">
        <label class="campo" for="mFile">File (ne resta solo il nome)<input type="text" id="mFile" value="${esc(f.file)}" size="30"></label>
        <label class="pulsante piccolo">Scegli il PDF<input type="file" id="mPdf" accept=".pdf,image/*" class="file-nascosto"></label>
        <label class="campo" for="mNotaTesto">Nota<input type="text" id="mNotaTesto" value="${esc(f.nota)}" size="30"></label>
      </div>
      <div class="modulo" style="margin-top:12px"><button class="pulsante primario" id="mSalva">${nuova ? 'Aggiungi' : 'Salva'}</button><button class="pulsante" id="mChiudi">${f.daAI ? 'Salta questo PDF' : 'Chiudi'}</button></div>
    </div>`;
  }
  function collegaNotula() {
    const imp = (id) => Math.abs(C.parseAmount($(id).value) || 0), tipo = () => $('#nTipo').value;
    let aMano = moduloFattura.ritenuta != null && moduloFattura.ritenuta !== '' && moduloFattura.ritenuta !== R.ritenutaDi(moduloFattura.notula, imp('#nCompenso')); // una ritenuta corretta a mano non si ricalcola da sola
    let voceScelta = !!moduloFattura.voceId;
    const conti = () => {
      if (!aMano) $('#mRitenuta').value = $('#nCompenso').value.trim() ? R.ritenutaDi(tipo(), imp('#nCompenso')).toFixed(2).replace('.', ',') : '';
      $('#nNetto').innerHTML = `Da pagare: <b>${euro(C.round2(imp('#nCompenso') + imp('#nBollo') - imp('#mRitenuta')))} €</b> <span class="tenue piccolo">Ritenuta: ${aMano ? 'scritta a mano' : R.TIPI[tipo()].spiega}.</span>`;
    };
    $('#nTipo').onchange = () => { aMano = false; if (!voceScelta) $('#mVoce').innerHTML = vociNotula(tipo(), null); conti(); };
    $('#nCompenso').oninput = conti; $('#nBollo').oninput = conti;
    $('#mRitenuta').oninput = () => { aMano = !!$('#mRitenuta').value.trim(); conti(); };
    $('#mRitenuta').onblur = conti; // svuotata, torna quella calcolata
    $('#mVoce').onchange = () => { voceScelta = true; };
    $('#mChiudi').onclick = () => { moduloFattura = null; prossimaAI(); disegna(); };
    $('#mSalva').onclick = () => {
      const compenso = imp('#nCompenso'), controparte = $('#mControparte').value.trim(), data = $('#mData').value;
      if (!controparte || !data || !compenso) return errore('Servono almeno chi ha emesso la notula, la data e il compenso.', !controparte && $('#mControparte'), !data && $('#mData'), !compenso && $('#nCompenso'));
      if (imp('#mRitenuta') > compenso) return errore('La ritenuta supera il compenso.', $('#mRitenuta'));
      const dati = R.datiNotula({ tipo: tipo(), compenso, bollo: imp('#nBollo'), ritenuta: imp('#mRitenuta'), controparte, data, idFiscale: $('#mId').value.trim().toUpperCase(), numero: $('#mNumero').value,
        scadenza: $('#mScadenza').value, file: $('#mFile').value.trim(), nota: $('#mNotaTesto').value.trim() });
      const voce = $('#mVoce').value;
      registraDocumento(dati, () => (voce === '+' ? R.creaVocePer(stato, dati.notula).id : voce || null), null);
    };
    conti();
  }
  function disegnaIva() {
    const oggi = oggiISO(), s = I.scelte(stato), c = I.conto(stato, anno), num = (n) => (n ? String(n).replace('.', ',') : '');
    const badge = (x) => x.resta > 0.005 ? (x.scadenza < oggi ? '<span class="scadenza vicino">controlla se l\'hai versata</span>' : '<span class="scadenza">da versare</span>')
      : x.versato ? `<span class="scadenza saldata">${x.resta < -0.005 ? `versati ${euro(-x.resta)} € in più` : 'versata'}</span>` : x.aCredito ? `<span class="tenue piccolo">credito di ${euro(x.aCredito)} €, passa al periodo dopo</span>` : '';
    $('#contenuto').innerHTML = `
      ${menuFatture()}
      <div class="pannello"><h2>Conto dell'IVA, ${anno}</h2>
        <p class="tenue">L'IVA delle fatture emesse meno quella che recuperi sulle ricevute. È una stima, per sapere quanto tenere da parte: la liquidazione la fa il commercialista.</p>
        <div class="modulo">
          <label class="campo" for="ivaPeriodo">Versi l'IVA<select id="ivaPeriodo">${s.periodo ? '' : '<option value="">— scegli —</option>'}${Object.entries(I.PERIODI).map(([k, n]) => `<option value="${k}" ${k === s.periodo ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          ${c ? `<label class="campo" for="ivaDetraibile">IVA che recuperi di solito, %<input type="text" id="ivaDetraibile" inputmode="decimal" size="5" value="${num(s.detraibile) || 0}"></label>
          <label class="campo" for="ivaCredito">Credito dal ${anno - 1} €<input type="text" id="ivaCredito" inputmode="decimal" size="9" value="${num(s.credito[anno])}" placeholder="0"></label>
          <label class="campo" for="ivaAcconto">Acconto di dicembre versato €<input type="text" id="ivaAcconto" inputmode="decimal" size="9" value="${num(s.acconto[anno])}" placeholder="0"></label>
          ${s.periodo === 'trimestrale' ? `<label class="campo"><span>&nbsp;</span><span><input type="checkbox" id="ivaInteressi" ${s.interessi ? 'checked' : ''}> aggiungi l'1% di interessi</span></label>` : ''}` : ''}
        </div>
        ${!c ? '<p style="margin-top:12px">Scegli se versi l\'IVA ogni mese o ogni tre mesi. Se non lo sai, chiedi al commercialista.</p>' : `
        <div class="tabella-scorre" style="margin-top:14px"><table id="tabIva"><thead><tr><th>Periodo</th><th class="num">Vendite €</th><th class="num">Acquisti €</th><th class="num">Credito prima €</th>${s.periodo === 'trimestrale' && s.interessi ? '<th class="num">Interessi €</th>' : ''}<th class="num">Da versare €</th><th>Entro</th><th>Stato</th><th></th></tr></thead><tbody>
          ${c.righe.map((x) => `<tr data-periodo="${x.id}"><td>${x.nome}</td><td class="num">${x.debito ? euro(x.debito) : ''}</td><td class="num">${x.credito ? euro(-x.credito) : ''}</td><td class="num">${x.precedente ? euro(-x.precedente) : ''}</td>${s.periodo === 'trimestrale' && s.interessi ? `<td class="num">${x.interessi ? euro(x.interessi) : ''}</td>` : ''}<td class="num"><b>${x.dovuto ? euro(x.dovuto) : ''}</b>${x.versato && x.resta > 0.005 ? `<div class="tenue piccolo">restano ${euro(x.resta)}</div>` : ''}</td><td>${dataIt(x.scadenza)}</td><td>${badge(x)}</td>
            <td>${x.resta > 0.005 ? `<button class="pulsante piccolo primario" data-iva-versata="${x.id}" aria-label="Segna come versata l'IVA di ${x.nome}">Segna versata</button> ` : ''}${x.versato ? `<button class="pulsante piccolo" data-iva-annulla="${x.id}" aria-label="Annulla il versamento di ${x.nome}">Annulla</button> ` : ''}${x.righe.length ? `<button class="pulsante piccolo" data-iva-dettagli="${x.id}" aria-expanded="${periodoIva === x.id}" aria-label="Dettagli di ${x.nome}">${periodoIva === x.id ? 'Chiudi' : 'Dettagli'}</button>` : ''}</td></tr>
            ${periodoIva === x.id && x.righe.length ? `<tr class="dettaglio-fattura"><td colspan="9"><table><thead><tr><th>Data</th><th>Fattura</th><th>Tipo</th><th class="num">IVA €</th><th class="num">Conta per €</th></tr></thead><tbody>${x.righe.map((r) => `<tr><td>${dataIt(r.f.data)}</td><td>${esc(r.f.numero)} di ${esc(r.f.controparte)}</td><td>${nomeTipo(r.f)}${r.esclusa ? `, ${esc(r.esclusa)}` : ''}</td><td class="num">${euro(r.iva)}</td><td class="num">${euro(r.debito - r.credito)}</td></tr>`).join('')}</tbody></table></td></tr>` : ''}`).join('')}</tbody></table></div>
        ${c.creditoFinale ? `<p>A fine anno resta un credito di <b>${euro(c.creditoFinale)} €</b>.</p>` : ''}
        <p class="tenue piccolo">Conta la data della fattura. Se una fattura ricevuta va in un altro mese, o recuperi solo una parte dell'IVA, aprila in "Fatture e notule" e correggila lì. Restano fuori le fatture con IVA versata dal cliente e il reverse charge. Il conto non segue l'IVA per cassa e non legge gli F24: i versamenti li segni tu.</p>`}
      </div>`;
    collegaMenuFatture();
    const rifai = (id) => { salva(); disegna(); if ($(id)) $(id).focus(); };
    $('#ivaPeriodo').onchange = (e) => { I.scegli(stato, { periodo: e.target.value }); periodoIva = null; rifai('#ivaPeriodo'); };
    if (!c) return;
    const importo = (e) => { const v = e.target.value.trim() ? C.parseAmount(e.target.value) : 0; return v == null || v < 0 ? null : v; };
    $('#ivaDetraibile').onchange = (e) => { const v = importo(e); if (v == null || v > 100) return errore('Scrivi una percentuale tra 0 e 100.', e.target); I.scegli(stato, { detraibile: v }); rifai('#ivaDetraibile'); };
    [['#ivaCredito', 'credito'], ['#ivaAcconto', 'acconto']].forEach(([id, campo]) => ($(id).onchange = (e) => { const v = importo(e); if (v == null) return errore('Scrivi un importo.', e.target); I.perAnno(stato, campo, anno, v); rifai(id); }));
    if ($('#ivaInteressi')) $('#ivaInteressi').onchange = (e) => { I.scegli(stato, { interessi: e.target.checked }); rifai('#ivaInteressi'); };
    $$('[data-iva-versata]').forEach((b) => (b.onclick = () => { I.segnaVersata(stato, b.dataset.ivaVersata); rifai(`[data-iva-annulla="${b.dataset.ivaVersata}"]`); }));
    $$('[data-iva-annulla]').forEach((b) => (b.onclick = () => { I.annullaVersata(stato, b.dataset.ivaAnnulla); rifai(`[data-iva-versata="${b.dataset.ivaAnnulla}"]`); }));
    $$('[data-iva-dettagli]').forEach((b) => (b.onclick = () => { const id = b.dataset.ivaDettagli; periodoIva = periodoIva === id ? null : id; disegna(); $(`[data-iva-dettagli="${id}"]`).focus(); }));
  }
  function disegnaRitenute() {
    const oggi = oggiISO(), mesi = R.daVersare(stato, anno), attesa = R.inAttesa(stato, 'ricevuta'), sub = R.subite(stato, anno), subAttesa = R.inAttesa(stato, 'emessa');
    const tot = (k) => C.round2(mesi.reduce((s, x) => s + x[k], 0)), cat = Object.keys(R.CATEGORIE);
    const nomeMese = (m) => new Date(m + '-15T12:00:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
    const badge = (x) => x.resta <= 0.005 ? (x.dovuto || x.versato ? `<span class="scadenza saldata">${x.resta < -0.005 ? `versati ${euro(-x.resta)} € in più` : 'versate'}</span>` : '')
      : x.scadenza < oggi ? '<span class="scadenza vicino">controlla se le hai versate</span>' : '<span class="scadenza">da versare</span>';
    $('#contenuto').innerHTML = `
      ${menuFatture()}
      <div class="pannello"><div class="testa-adempimenti"><h2>Ritenute da versare, ${anno}</h2></div>
        <p class="tenue">Quando paghi una notula o una fattura con ritenuta, ne trattieni una parte e la versi con l'F24 il mese dopo. Il mese è quello del pagamento abbinato.</p>
        ${mesi.length ? `<div class="tabella-scorre"><table id="tabRitenute"><thead><tr><th>Pagate a</th>${cat.map((c) => `<th class="num">${R.CATEGORIE[c]} €</th>`).join('')}<th class="num">Totale €</th><th>Da versare entro</th><th>Stato</th><th></th></tr></thead><tbody>
          ${mesi.map((x) => `<tr data-mese="${x.mese}"><td>${nomeMese(x.mese)}</td>${cat.map((c) => `<td class="num">${x[c] ? euro(x[c]) : ''}</td>`).join('')}<td class="num"><b>${euro(x.dovuto)}</b>${x.versato && x.resta > 0.005 ? `<div class="tenue piccolo">restano ${euro(x.resta)}</div>` : ''}</td><td>${dataIt(x.scadenza)}</td><td>${badge(x)}</td>
            <td>${x.resta > 0.005 ? `<button class="pulsante piccolo primario" data-versate="${x.mese}" aria-label="Segna come versate le ritenute di ${nomeMese(x.mese)}">Segna versate</button> ` : ''}${x.versato ? `<button class="pulsante piccolo" data-non-versate="${x.mese}" aria-label="Annulla il versamento di ${nomeMese(x.mese)}">Annulla</button> ` : ''}${x.righe.length ? `<button class="pulsante piccolo" data-mese-ritenute="${x.mese}" aria-expanded="${meseRitenute === x.mese}" aria-label="Dettagli di ${nomeMese(x.mese)}">${meseRitenute === x.mese ? 'Chiudi' : 'Dettagli'}</button>` : ''}</td></tr>
            ${meseRitenute === x.mese && x.righe.length ? `<tr class="dettaglio-fattura"><td colspan="8"><table><thead><tr><th>Pagata il</th><th>A chi</th><th>Tipo</th><th class="num">Compenso €</th><th class="num">Ritenuta €</th></tr></thead><tbody>${x.righe.map((r) => `<tr><td>${dataIt(r.data)}</td><td>${esc(r.f.controparte)}</td><td>${r.f.notula ? esc((R.TIPI[r.f.notula] || R.TIPI.occasionale).nome) : 'Fattura ' + esc(r.f.numero)}</td><td class="num">${euro(r.compenso)}</td><td class="num">${euro(r.ritenuta)}</td></tr>`).join('')}</tbody></table></td></tr>` : ''}`).join('')}
          <tr class="totale"><td>Totale</td>${cat.map((c) => `<td class="num">${euro(tot(c))}</td>`).join('')}<td class="num">${euro(tot('dovuto'))}</td><td></td><td></td><td></td></tr></tbody></table></div>`
          : `<p>Nessuna ritenuta sui pagamenti del ${anno}.</p>`}
        ${attesa.length ? `<div class="aiuto" id="ritAttesa"><b>Ancora fuori dal conto: ${euro(attesa.reduce((s, x) => s + x.ritenuta, 0))} €.</b> ${attesa.length === 1 ? 'Un documento non ha' : `${attesa.length} documenti non hanno`} ancora un pagamento abbinato: ${attesa.slice(0, 5).map((x) => esc(x.f.controparte)).join(', ')}${attesa.length > 5 ? '...' : ''}. Se hai già pagato, abbina il movimento in "Fatture e notule".</div>` : ''}
        <p class="tenue piccolo">Mancano le ritenute sui dipendenti e sugli amministratori: le calcola il consulente del lavoro. L'app non sa se hai pagato l'F24, quindi lo segni tu. Controlla i totali con il commercialista prima di versare.</p>
      </div>
      <div class="pannello" id="ritSubite"><h2>Ritenute subite, ${anno}</h2>
        <p class="tenue">I clienti le hanno trattenute sulle fatture che hai emesso e le versano al posto tuo. Sono un credito d'imposta: confrontale con le certificazioni che ricevi.</p>
        ${sub.length ? `<table><thead><tr><th>Cliente</th><th>P. IVA o C.F.</th><th class="num">Compenso €</th><th class="num">Ritenuta €</th></tr></thead><tbody>${sub.map((x) => `<tr><td>${esc(x.nome)}</td><td>${esc(x.idFiscale)}</td><td class="num">${euro(x.compenso)}</td><td class="num">${euro(x.ritenuta)}</td></tr>`).join('')}
          <tr class="totale"><td>Totale</td><td></td><td class="num">${euro(sub.reduce((s, x) => s + x.compenso, 0))}</td><td class="num">${euro(sub.reduce((s, x) => s + x.ritenuta, 0))}</td></tr></tbody></table>` : `<p>Nessuna sugli incassi del ${anno}.</p>`}
        ${subAttesa.length ? `<p class="tenue piccolo">Altri ${euro(subAttesa.reduce((s, x) => s + x.ritenuta, 0))} € riguardano fatture emesse senza un incasso abbinato.</p>` : ''}
      </div>`;
    collegaMenuFatture();
    $$('[data-versate]').forEach((b) => (b.onclick = () => { R.segnaVersate(stato, b.dataset.versate); salva(); disegna(); $(`[data-non-versate="${b.dataset.versate}"]`).focus(); }));
    $$('[data-non-versate]').forEach((b) => (b.onclick = () => { const m = b.dataset.nonVersate; R.annullaVersate(stato, m); salva(); disegna(); if ($(`[data-versate="${m}"]`)) $(`[data-versate="${m}"]`).focus(); }));
    $$('[data-mese-ritenute]').forEach((b) => (b.onclick = () => { const m = b.dataset.meseRitenute; meseRitenute = meseRitenute === m ? null : m; disegna(); $(`[data-mese-ritenute="${m}"]`).focus(); }));
  }
  /* Salva il documento del modulo aperto, nuovo o modificato, e cerca il pagamento. */
  function registraDocumento(dati, scegliVoce, movScelto) {
    // il movimento scelto per l'importo, se l'importo è rimasto quello; altrimenti i soli casi sicuri
    const pagaCon = (f) => {
      const m = movScelto && stato.movimenti.find((y) => y.id === movScelto);
      if (m && !f.movimenti.length && Math.abs(Math.abs(m.importo) - f.daPagare) < 0.011 && Math.sign(m.importo) === F.segnoAtteso(f)) F.abbina(stato, f, m.id);
      else F.abbinaAutomatico(stato, { soloNome: true });
    };
    if (moduloFattura.id) { // modifica: si ricalcolano gli importi e si tengono gli abbinamenti
      const vecchia = stato.fatture.find((f) => f.id === moduloFattura.id), rifatta = F.nuovaFattura({ ...dati, origine: vecchia.origine, importazione: vecchia.importazione }), voceId = scegliVoce();
      Object.assign(vecchia, { ...rifatta, id: vecchia.id, movimenti: vecchia.movimenti, voceId: vecchia.voceId });
      if (!F.eNota(vecchia)) delete vecchia.stornaId;
      if (voceId !== vecchia.voceId) F.cambiaVoce(stato, vecchia, voceId);
      pagaCon(vecchia);
    } else {
      const nuova = F.nuovaFattura(dati);
      if (stato.fatture.some((x) => F.chiaveFattura(x) === F.chiaveFattura(nuova)) && !confirm(`Esiste già ${dati.notula ? 'un documento' : 'una fattura'} con lo stesso numero, data e controparte. ${dati.notula ? 'Aggiungo la notula' : 'La aggiungo'} lo stesso?`)) return;
      nuova.voceId = scegliVoce();
      stato.fatture.push(nuova); fatturaAperta = nuova.id; pagaCon(nuova);
    }
    moduloFattura = null; prossimaAI(); salva(); disegna();
  }
  async function caricaXML(files) {
    const letti = [], errori = [];
    for (const file of files) {
      try {
        const testi = F.testiDaFile(new Uint8Array(await file.arrayBuffer()), file.name, window.XLSX);
        if (!testi.length) errori.push(`${file.name}: nessun XML dentro`);
        testi.forEach((t) => { try { F.leggiXML(t.testo).forEach((fattura) => letti.push({ nome: t.nome, fattura })); } catch (e) { errori.push(`${t.nome}: ${e.message}`); } });
      } catch (e) { errori.push(`${file.name}: ${e.message}`); }
    }
    const scelta = $('#fDir') ? $('#fDir').value : null;
    const esito = F.importaFatture(stato, letti, scelta);
    const n = esito.aggiunte ? F.abbinaAutomatico(stato) : 0;
    ultimaImportFatture = {
      id: esito.importazione, aggiunte: esito.aggiunte,
      testo: [`<b>${esito.aggiunte} fatture aggiunte</b>`, esito.doppioni && `${esito.doppioni} già presenti`, esito.storni && `${esito.storni} note di credito collegate`, n && `${n} abbinate a un movimento`,
        esito.senzaDirezione && `${esito.senzaDirezione} saltate: non sono intestate né emesse da ${esc(stato.azienda.nome)}`,
        errori.length && `${errori.length} file non letti (${esc(errori.slice(0, 3).join('; '))}${errori.length > 3 ? '...' : ''})`].filter(Boolean).join(', ') + '.',
    };
    salva(); disegna();
  }
  function collegaFatture() {
    const trova = (id) => stato.fatture.find((f) => f.id === id);
    collegaMenuFatture();
    $('#fNotula').onclick = () => { moduloFattura = { notula: 'occasionale', data: oggiISO() }; disegna(); $('#mControparte').focus(); };
    $('#fXml').onchange = (e) => caricaXML([...e.target.files]);
    $('#fNuova').onclick = () => { moduloFattura = { direzione: filtriF.direzione === 'emessa' ? 'emessa' : 'ricevuta', data: oggiISO() }; disegna(); $('#mControparte').focus(); };
    $('#fAuto').onclick = () => { const n = F.abbinaAutomatico(stato); salva(); disegna(); avviso(n ? `${n} fatture abbinate.` : 'Nessun abbinamento sicuro da fare: usa "Abbina" sulla singola fattura.'); };
    $('#fPiva').onchange = (e) => {
      const v = e.target.value.trim().toUpperCase();
      const partitaIva = !v || /^(IT)?\d{11}$/.test(v); // altrimenti è un codice fiscale di persona
      Object.assign(stato.azienda, { piva: partitaIva ? v : '', cf: partitaIva ? '' : v });
      salva(); disegna();
    };
    if ($('#fAnnullaImp')) $('#fAnnullaImp').onclick = () => { const n = F.annullaImportazione(stato, ultimaImportFatture.id); ultimaImportFatture = null; salva(); disegna(); avviso(`${n} fatture tolte.`); };
    $('#ffDir').onchange = (e) => { filtriF.direzione = e.target.value; disegna(); };
    $('#ffStato').onchange = (e) => { filtriF.stato = e.target.value; disegna(); };
    $('#ffAnno').onchange = (e) => { filtriF.anno = e.target.value; disegna(); };
    $('#ffTesto').oninput = (e) => { filtriF.testo = e.target.value; clearTimeout(disegnaFatture.t); disegnaFatture.t = setTimeout(() => { disegna(); const i = $('#ffTesto'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); };
    $$('.fVoce').forEach((s) => (s.onchange = (e) => { F.cambiaVoce(stato, trova(e.target.closest('tr').dataset.fattura), e.target.value); salva(); disegna(); }));
    $$('.fProgettoRiga').forEach((x) => (x.onchange = (e) => { P.assegnaFattura(stato, trova(e.target.closest('tr').dataset.fattura), e.target.value); salva(); disegna(); }));
    $$('[data-apri-fattura]').forEach((b) => (b.onclick = () => { fatturaAperta = fatturaAperta === b.dataset.apriFattura ? null : b.dataset.apriFattura; altriMovimenti = ''; disegna(); }));
    $$('[data-stato-fatture]').forEach((b) => (b.onclick = () => { Object.assign(filtriF, { direzione: '', stato: b.dataset.statoFatture, anno: '', testo: '' }); disegna(); $('#ffStato').focus(); }));
    $$('.fScegli').forEach((c) => (c.onchange = () => { const id = c.closest('tr').dataset.fattura; if (c.checked) fattScelte.add(id); else fattScelte.delete(id); disegna(); const x = $(`tr[data-fattura="${id}"] .fScegli`); if (x) x.focus({ preventScroll: true }); }));
    if ($('#insiemeNo')) $('#insiemeNo').onclick = () => { fattScelte.clear(); disegna(); };
    $$('[data-insieme]').forEach((b) => (b.onclick = () => {
      const docs = stato.fatture.filter((x) => fattScelte.has(x.id)); F.abbinaInsieme(stato, docs, b.dataset.insieme); fattScelte.clear(); salva(); disegna();
      const s = docs.map((x) => F.statoPagamento(stato, x)), piu = C.round2(s.reduce((t, x) => t + x.inPiu, 0)), meno = C.round2(s.reduce((t, x) => t + (x.stato === 'saldata' ? 0 : x.residuo), 0));
      avviso(`${docs.length} fatture abbinate a un movimento.${meno ? ` Mancano ${euro(meno)} €.` : piu ? ` Pagati ${euro(piu)} € in più.` : ''}`);
    }));
    const f = fatturaAperta && trova(fatturaAperta);
    if (f && $('[data-modifica-fattura]')) {
      collegaDettaglio(f);
      $$('[data-abbina]').forEach((b) => (b.onclick = () => { F.abbina(stato, f, b.dataset.abbina); salva(); disegna(); }));
      $$('[data-separa]').forEach((b) => (b.onclick = () => { F.separa(stato, f, b.dataset.separa); salva(); disegna(); }));
      if ($('#fAltri')) $('#fAltri').oninput = (e) => { altriMovimenti = e.target.value; clearTimeout(collegaFatture.t); collegaFatture.t = setTimeout(() => { disegna(); const i = $('#fAltri'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); };
      $('[data-modifica-fattura]').onclick = () => { moduloFattura = { ...f }; disegna(); $('#moduloFattura').scrollIntoView({ block: 'center' }); };
      $('[data-togli-fattura]').onclick = () => { if (!confirm(`Tolgo la ${f.notula ? 'notula' : 'fattura'} ${f.numero} di ${f.controparte}?`)) return; F.togliFattura(stato, f); fatturaAperta = null; salva(); disegna(); };
    }
    if (moduloFattura) $('#mPdf').onchange = (e) => { if (e.target.files[0]) $('#mFile').value = e.target.files[0].name; };
    if (moduloFattura && moduloFattura.notula) collegaNotula();
    else if (moduloFattura) {
      if ($('#mInNotula')) $('#mInNotula').onclick = () => { // si riparte da quello che è già scritto; la ritenuta si ricalcola
        const totale = C.parseAmount($('#mTotale').value);
        moduloFattura = { ...moduloFattura, notula: 'occasionale', bollo: 0, ritenuta: '', voceId: $('#mVoce').value || null, totale: totale == null ? '' : Math.abs(totale), controparte: $('#mControparte').value.trim(), idFiscale: $('#mId').value.trim(), numero: $('#mNumero').value, data: $('#mData').value, scadenza: $('#mScadenza').value, file: $('#mFile').value, nota: $('#mNotaTesto').value };
        disegna(); $('#nTipo').focus();
      };
      let movScelto = null; // movimento da cui viene l'importo in euro: si abbina quando si salva
      const cercaEuro = () => {
        const x = moduloFattura, dati = { direzione: $('#mDir').value, tipoDoc: $('#mNota').checked ? 'TD04' : 'TD01', controparte: $('#mControparte').value.trim(), data: $('#mData').value, valuta: x.valuta, totaleValuta: x.totaleValuta };
        const conti = new Map(stato.conti.map((c) => [c.id, c.nome])), proposte = F.proposteInEuro(stato, dati);
        $('#mProposte').innerHTML = !dati.controparte || !dati.data ? '<p class="tenue piccolo">Scrivi prima fornitore o cliente e data.</p>'
          : !proposte.length ? '<p class="tenue piccolo">Nessun movimento con questo nome in date vicine. Se la banca non è ancora importata, importala prima; altrimenti scrivi tu il totale in euro.</p>'
          : `<ul class="elenco-movimenti">${proposte.map(({ m }) => `<li><span>${dataIt(m.data)}</span><span class="piccolo">${esc(conti.get(m.contoId) || '')}</span><span class="desc" title="${esc(m.descrizione)}">${esc(m.descrizione)}</span><span class="num ${m.importo >= 0 ? 'pos' : 'neg'}">${euro(m.importo)}</span><button class="pulsante piccolo primario" data-usa-euro="${m.id}">Usa ${euro(Math.abs(m.importo))} €</button></li>`).join('')}</ul>`;
        $$('[data-usa-euro]').forEach((b) => (b.onclick = () => {
          const m = stato.movimenti.find((y) => y.id === b.dataset.usaEuro), totale = Math.abs(m.importo), scrivi = (n) => (n ? n.toFixed(2).replace('.', ',') : '');
          movScelto = m.id; $('#mTotale').value = scrivi(totale);
          if (x.totaleValuta) { // IVA in proporzione, al cambio che risulta dal pagamento
            const cambio = totale / (x.totaleValuta - (x.ritenutaValuta || 0));
            $('#mTotale').value = scrivi(x.totaleValuta * cambio); $('#mIva').value = scrivi((x.ivaValuta || 0) * cambio); $('#mRitenuta').value = scrivi((x.ritenutaValuta || 0) * cambio);
          }
          avviso('Importo in euro inserito. Quando salvi, la fattura si abbina a questo movimento.');
          $('#mTotale').focus();
        }));
      };
      $('#mCercaEuro').onclick = cercaEuro;
      if (moduloFattura.valuta) cercaEuro();
      const voceAdatta = () => { $('#mVoce').innerHTML = opzioniVoci($('#mVoce').value, tipoVoce({ direzione: $('#mDir').value, tipoDoc: $('#mNota').checked ? 'TD04' : 'TD01' })); };
      $('#mDir').onchange = voceAdatta; $('#mNota').onchange = voceAdatta;
      $('#mChiudi').onclick = () => { moduloFattura = null; prossimaAI(); disegna(); };
      $('#mSalva').onclick = () => {
        const totale = C.parseAmount($('#mTotale').value), controparte = $('#mControparte').value.trim(), data = $('#mData').value;
        if (!controparte || !data || totale == null) return errore('Servono almeno fornitore o cliente, data e totale.', !controparte && $('#mControparte'), !data && $('#mData'), totale == null && $('#mTotale'));
        const dati = {
          direzione: $('#mDir').value, tipoDoc: $('#mNota').checked ? 'TD04' : 'TD01', controparte, idFiscale: $('#mId').value.trim(),
          numero: $('#mNumero').value, data, totale: Math.abs(totale), iva: Math.abs(C.parseAmount($('#mIva').value) || 0), ritenuta: Math.abs(C.parseAmount($('#mRitenuta').value) || 0),
          scadenza: $('#mScadenza').value, file: $('#mFile').value.trim(), nota: $('#mNotaTesto').value.trim(),
        };
        const voce = $('#mVoce').value || null;
        registraDocumento(dati, () => voce, movScelto);
      };
    }
    collegaAI();
  }
  // ---------- lettura dei PDF con l'AI (solo se c'è il modulo) ----------
  const AVVISO_AI = 'I PDF che scegli vanno ad Anthropic, che li fa leggere a Claude e restituisce i dati della fattura: escono quindi da questo computer.';
  function pannelloAI() {
    const imp = modAI().impostazioni();
    if (imp.fornita) return `<div class="scelte-scadenze" id="pannelloAI"><h3>Lettura dei PDF con l'AI</h3>
      <p class="piccolo">La lettura con l'AI è compresa nel tuo programma${imp.fornitore ? `, attivata da ${esc(imp.fornitore)}` : ''}: non devi configurare nulla. ${AVVISO_AI} Usala solo per documenti che puoi condividere con un servizio esterno.</p>
      <div class="modulo"><button class="pulsante" id="aiChiudi">Chiudi</button></div></div>`;
    return `<div class="scelte-scadenze" id="pannelloAI"><h3>Lettura dei PDF con l'AI</h3>
      <p class="piccolo">${AVVISO_AI} Ogni lettura costa qualche centesimo, addebitato sull'account Anthropic della chiave. Serve una chiave dell'API, che crei su platform.claude.com.</p>
      <p class="piccolo">La chiave resta in questo browser e non finisce nel backup. Chi usa questo computer può leggerla.</p>
      <div class="modulo">
        <label class="campo" for="aiChiave">Chiave dell'API<input type="password" id="aiChiave" value="${esc(imp.chiave)}" size="34" autocomplete="off" placeholder="sk-ant-..."></label>
        <label class="campo" for="aiModello">Modello<input type="text" id="aiModello" value="${esc(imp.modello)}" size="18"></label>
        <button class="pulsante primario" id="aiSalva">Salva</button><button class="pulsante" id="aiChiudi">Chiudi</button>
        ${imp.chiave ? '<button class="pulsante pericolo" id="aiTogli">Togli la chiave</button>' : ''}
      </div></div>`;
  }
  function testoLetturaAI() {
    const l = letturaAI, letti = l.totale - l.errori.length;
    const stato = l.fatti < l.totale ? `Lettura con l'AI: ${l.fatti} di ${l.totale} PDF...` : `<b>Letti con l'AI ${letti} PDF su ${l.totale}.</b>`;
    const coda = codaAI.length ? ` Da controllare dopo questa: ${codaAI.length}.` : '';
    return stato + coda + (l.errori.length ? `<br>Non letti: ${esc(l.errori.join('; '))}` : '');
  }
  // durante la lettura si aggiorna solo il messaggio, per non perdere quello che si sta scrivendo nel modulo
  function aggiornaLetturaAI() {
    if (scheda !== 'fatture') return;
    if (moduloFattura && $('#aiStato')) $('#aiStato').innerHTML = testoLetturaAI(); else disegna();
  }
  function prossimaAI() {
    if (moduloFattura || !codaAI.length) return;
    const x = codaAI.shift();
    moduloFattura = { ...x.dati, daAI: { avvisi: x.avvisi } };
  }
  async function leggiConAI(files) {
    const M = modAI(), voci = stato.voci.map((v) => ({ id: v.id, codice: v.codice, nome: v.madre ? C.nomeVoce(stato, v).slice(v.codice.length + 1) : v.nome, tipo: v.tipo }));
    const contesto = { azienda: stato.azienda.nome, idFiscale: stato.azienda.piva || stato.azienda.cf || '', voci };
    letturaAI = { fatti: 0, totale: files.length, errori: [] }; disegna();
    for (const file of files) {
      try { codaAI.push(await M.leggiPDF({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, contesto)); }
      catch (e) { letturaAI.errori.push(`${file.name}: ${e.message}`); }
      letturaAI.fatti++;
      if (!moduloFattura && codaAI.length) { prossimaAI(); if (scheda === 'fatture') disegna(); } // si comincia a controllare mentre legge il resto
      else aggiornaLetturaAI();
    }
    aggiornaLetturaAI();
  }
  function collegaAI() {
    const M = modAI(); if (!M) return;
    const apri = () => { impostazioniAI = true; disegna(); $('#aiChiave').focus(); };
    if ($('#fAIImp')) $('#fAIImp').onclick = (e) => { e.preventDefault(); impostazioniAI = !impostazioniAI; disegna(); };
    if ($('#fPdfAIImposta')) $('#fPdfAIImposta').onclick = apri;
    if ($('#fPdfAI')) $('#fPdfAI').onchange = (e) => {
      const f = [...e.target.files]; e.target.value = '';
      if (!f.length) return;
      if (!M.informato()) { if (!confirm(AVVISO_AI + '\n\nContinuo?')) return; M.segnaInformato(); }
      leggiConAI(f);
    };
    if ($('#aiSalva')) $('#aiSalva').onclick = () => {
      const chiave = $('#aiChiave').value.trim();
      if (!chiave) return errore('Scrivi la chiave dell\'API.', $('#aiChiave'));
      M.salvaImpostazioni({ chiave, modello: $('#aiModello').value }); impostazioniAI = false; disegna(); avviso('Chiave salvata in questo browser.');
    };
    if ($('#aiChiudi')) $('#aiChiudi').onclick = () => { impostazioniAI = false; disegna(); };
    if ($('#aiTogli')) $('#aiTogli').onclick = () => { M.salvaImpostazioni({ chiave: '', modello: $('#aiModello').value }); disegna(); avviso('Chiave tolta da questo browser.'); };
  }
  // un movimento tolto (importazione annullata, conto eliminato) non resta abbinato
  function pulisciAbbinamenti() {
    const ci = new Set(stato.movimenti.map((m) => m.id));
    (stato.fatture || []).concat(stato.buste || []).forEach((f) => {
      f.movimenti = f.movimenti.filter((id) => ci.has(id));
      if (f.importi) { Object.keys(f.importi).forEach((id) => { if (!ci.has(id)) delete f.importi[id]; }); if (!Object.keys(f.importi).length) delete f.importi; }
    });
  }

  // ---------- personale: buste paga ----------
  const B = window.Buste;
  let letturaBuste = null; // buste lette dai PDF, da confermare: { voci: [{ busta, problemi, scelta }], errori, avvisi }
  let moduloBusta = null; // null chiuso; altrimenti la busta da scrivere, con indice se viene dalla lettura
  let bustaAperta = null;
  const CAMPI_BUSTA = [['competenze', 'Totale competenze'], ['rimborsi', 'di cui rimborsi spese'], ['contributi', 'Contributi trattenuti'], ['irpef', 'IRPEF trattenuta'], ['addizionali', 'Addizionali trattenute'], ['altre', 'Altre trattenute'], ['arrotondamento', 'Arrotondamento'], ['netto', 'Netto'], ['tfrMese', 'TFR del mese'], ['tfrFondo', 'Fondo TFR totale'], ['contributiAzienda', 'Contributi dell\'azienda']];
  function disegnaPersonale() {
    stato.buste = stato.buste || [];
    const r = B.riepilogo(stato, anno), conti = new Map(stato.conti.map((c) => [c.id, c.nome]));
    $('#contenuto').innerHTML = `
      <div class="griglia g4" style="margin-bottom:18px">
        <div class="indicatore"><div class="etichetta">Netti da pagare</div><div class="valore ${r.aperte ? 'neg' : ''}">${euro(r.daPagare)} €</div><div class="nota">${r.aperte === 1 ? '1 busta senza bonifico abbinato' : `${r.aperte} buste senza bonifico abbinato`}</div></div>
        <div class="indicatore"><div class="etichetta">Costo del personale ${anno}</div><div class="valore">${euro(r.costo)} €</div><div class="nota">${r.senzaContributi ? `parziale: in ${r.senzaContributi} buste mancano i contributi dell'azienda` : 'con TFR e contributi dell\'azienda'}</div></div>
        <div class="indicatore"><div class="etichetta">Fondo TFR</div><div class="valore">${euro(r.tfr)} €</div><div class="nota">${r.persone ? `dalle ultime buste di ${r.persone === 1 ? '1 persona' : r.persone + ' persone'}` : 'compare dopo la prima busta'}</div></div>
      </div>
      ${r.tfrDaControllare.length ? `<div class="aiuto" id="tfrDaControllare" style="margin-bottom:18px"><b>Fondo TFR da controllare.</b> ${r.tfrDaControllare.map((x) => `${esc(x.nome)}: ultima busta di ${esc(B.nomeMese(x.mese))}`).join('; ')}. Se il rapporto è finito e il TFR è stato pagato, apri "Dettagli" di quella busta e metti la spunta su "Rapporto finito, TFR pagato".</div>` : ''}
      <div class="pannello">
        <div class="testa-adempimenti"><h2>Buste paga ${anno}</h2>
          <div class="modulo"><label class="pulsante primario">Leggi PDF<input type="file" id="pPdf" accept=".pdf" multiple class="file-nascosto"></label>
            <button class="pulsante" id="pNuova">Aggiungi a mano</button><button class="pulsante" id="pAuto" title="Abbina solo i casi sicuri: importo uguale al netto, tra metà mese e il 20 del mese dopo">Abbina i bonifici</button></div></div>
        <p class="tenue piccolo">L'app legge i PDF su questo computer, senza inviarli a nessuno. Conserva nome, codice fiscale, totali e nome del file, non il PDF. Modelli riconosciuti: ${B.MODELLI.map((m) => esc(m.nome)).join(', ')}.</p>
        ${letturaBuste ? pannelloLettura() : ''}${moduloBusta ? moduloPerBusta() : ''}
        ${r.mesi.map((m) => `<h3 style="margin-top:18px">${esc(B.nomeMese(m.mese))}</h3>
          <div class="tabella-scorre"><table><thead><tr><th>Nome</th><th class="num">Competenze €</th><th class="num">Trattenute €</th><th class="num">Netto €</th><th class="num">TFR mese €</th><th>Bonifico</th><th>Voce</th><th></th></tr></thead>
          <tbody>${m.buste.map((b) => rigaBusta(b, conti)).join('')}</tbody></table></div>
          <p class="piccolo">Trattenuti in busta e da versare: <b>contributi ${euro(m.contributi)} €, IRPEF ${euro(m.irpef)} €, addizionali ${euro(m.addizionali)} €</b>. <span class="tenue">L'F24 di solito è diverso: comprende anche i contributi dell'azienda e può avere crediti in compensazione.</span></p>`).join('')
        || (letturaBuste || moduloBusta ? '' : `<p class="tenue">Nessuna busta paga nel ${anno}.</p>`)}
      </div>`;
    collegaPersonale();
  }
  function rigaBusta(b, conti) {
    const p = F.statoPagamento(stato, b), aperta = bustaAperta === b.id;
    const riga = (m, bottone) => `<li><span>${dataIt(C.dataContabile(m))}</span><span class="piccolo">${esc(conti.get(m.contoId) || '')}</span><span class="desc" title="${esc(m.descrizione)}">${esc(m.descrizione)}</span><span class="num neg">${euro(m.importo)}</span>${bottone}</li>`;
    const cand = aperta && p.stato !== 'saldata' ? F.candidati(stato, b, true).filter((c) => c.dist >= 0 && c.dist <= 75).slice(0, 10) : [];
    const particolare = b.mensilita.toLowerCase() !== B.nomeMese(b.mese) ? `<div class="tenue piccolo">${esc(b.mensilita)}</div>` : '';
    return `<tr data-busta="${b.id}"><td>${esc(b.nome)}${particolare}</td><td class="num">${euro(b.competenze)}</td><td class="num">${euro(B.trattenute(b))}</td><td class="num"><b>${euro(b.netto)}</b></td><td class="num">${b.tfrMese ? euro(b.tfrMese) : ''}</td>
      <td><span class="scadenza ${STATI_F[p.stato][1]}">${p.stato === 'saldata' ? 'pagata' : p.stato === 'parziale' ? 'in parte' : 'da abbinare'}</span>${p.stato === 'saldata' && p.data ? `<div class="tenue piccolo">il ${dataIt(p.data)}</div>` : ''}</td>
      <td><select class="pVoce ${b.voceId ? '' : 'da-fare'}" aria-label="Voce per ${esc(b.nome)}">${opzioniVoci(b.voceId, 'uscita')}</select></td>
      <td><button class="pulsante piccolo" data-apri-busta="${b.id}" aria-expanded="${aperta}">${aperta ? 'Chiudi' : 'Dettagli'}</button></td></tr>
      ${aperta ? `<tr class="dettaglio-fattura"><td colspan="8"><div class="griglia g2"><div><h3>Importi</h3><table class="compatta"><tbody>
        ${CAMPI_BUSTA.filter(([k]) => b[k] || k === 'contributiAzienda').map(([k, n]) => `<tr><td>${n}</td><td class="num">${b[k] == null ? 'da scrivere' : euro(b[k])}</td></tr>`).join('')}
        <tr class="totale"><td>Costo${b.contributiAzienda == null ? ' (senza contributi dell\'azienda)' : ''}</td><td class="num">${euro(B.costo(b))}</td></tr></tbody></table>
        ${b.file ? `<p class="piccolo">File: ${esc(b.file)}</p>` : ''}
        <p><label><input type="checkbox" id="pTfrPagato" ${b.tfrPagato ? 'checked' : ''}> Rapporto finito, TFR pagato</label> <span class="tenue piccolo">Toglie questa persona dal fondo TFR. Mettila sull'ultima busta.</span></p>
        <div class="modulo"><button class="pulsante piccolo" id="pModifica">Modifica</button><button class="pulsante piccolo pericolo" id="pTogli">Togli la busta</button></div></div>
        <div><h3>${p.movimenti.length ? 'Pagata con' : 'Nessun bonifico abbinato'}</h3>
        ${p.movimenti.length ? `<ul class="elenco-movimenti">${p.movimenti.map((m) => riga(m, `<button class="pulsante piccolo" data-separa-busta="${m.id}">Separa</button>`)).join('')}</ul>` : ''}
        ${p.stato === 'saldata' ? '' : cand.length ? `<p class="piccolo">Uscite di quel periodo, prima quelle da ${euro(p.residuo)} €:</p><ul class="elenco-movimenti">${cand.map((c) => riga(c.m, `<button class="pulsante piccolo ${c.importoUguale ? 'primario' : ''}" data-abbina-busta="${c.m.id}">Abbina</button>`)).join('')}</ul>` : '<p class="tenue piccolo">Importa i movimenti della banca del periodo, poi premi "Abbina i bonifici".</p>'}</div></div></td></tr>` : ''}`;
  }
  function pannelloLettura() {
    const l = letturaBuste;
    if (l.inCorso) return '<div class="aiuto" role="status">Leggo i PDF...</div>';
    const n = l.voci.filter((v) => v.scelta).length;
    return `<div class="scelte-scadenze" id="letturaBuste"><h3>${l.voci.length ? 'Controlla le buste lette' : 'Nessuna busta letta'}</h3>
      ${l.avvisi.concat(l.errori).map((a) => `<p class="piccolo nota-misto">${esc(a)}</p>`).join('')}
      ${l.voci.length ? `<div class="tabella-scorre"><table><thead><tr><th></th><th>Nome</th><th>Mese</th><th class="num">Competenze €</th><th class="num">Contributi €</th><th class="num">IRPEF €</th><th class="num">Addiz. €</th><th class="num">Altre €</th><th class="num">Netto €</th><th class="num">Fondo TFR €</th><th>Controlli</th><th></th></tr></thead><tbody>
        ${l.voci.map((v, i) => { const b = v.busta, num = (x) => (x ? euro(x) : ''); return `<tr><td><input type="checkbox" data-scegli="${i}" aria-label="Aggiungi la busta di ${esc(b.nome)}" ${v.scelta ? 'checked' : ''} ${v.presente || v.incompleta ? 'disabled' : ''}></td><td>${esc(b.nome)}</td><td>${esc(b.mensilita || B.nomeMese(b.mese))}</td>
          <td class="num">${num(b.competenze)}</td><td class="num">${num(b.contributi)}</td><td class="num">${num(b.irpef)}</td><td class="num">${num(b.addizionali)}</td><td class="num">${num(b.altre)}</td><td class="num"><b>${num(b.netto)}</b></td><td class="num">${num(b.tfrFondo)}</td>
          <td class="piccolo">${v.presente ? 'già registrata' : v.problemi.length ? `<span class="nota-misto">${v.problemi.map(esc).join('<br>')}</span>` : '<span class="pos">i conti tornano</span>'}</td><td>${v.presente ? '' : `<button class="pulsante piccolo" data-correggi="${i}">Correggi</button>`}</td></tr>`; }).join('')}
      </tbody></table></div>
      <p class="tenue piccolo">Confronta il netto con il PDF. Le buste con un problema partono senza spunta: correggile, oppure spuntale se hai verificato che vanno bene.</p>` : ''}
      <div class="modulo">${l.voci.length ? `<button class="pulsante primario" id="pAggiungi" ${n ? '' : 'disabled'}>${n === 1 ? 'Aggiungi 1 busta' : `Aggiungi ${n} buste`}</button>` : ''}<button class="pulsante" id="pLascia">${l.voci.length ? 'Lascia perdere' : 'Chiudi'}</button></div></div>`;
  }
  function moduloPerBusta() {
    const b = moduloBusta, num = (n) => (n || n === 0 ? String(n).replace('.', ',') : '');
    return `<div class="scelte-scadenze" id="moduloBusta"><h3>${b.id ? 'Modifica la busta' : b.indice != null ? 'Correggi la busta letta' : 'Aggiungi una busta paga'}</h3>
      <div class="modulo"><label class="campo" for="pbNome">Nome<input type="text" id="pbNome" value="${esc(b.nome)}" size="24"></label>
        <label class="campo" for="pbMese">Mese<input type="month" id="pbMese" value="${esc(b.mese)}" placeholder="2026-11"></label>
        <label class="campo" for="pbMensilita">Mensilità, se diversa<input type="text" id="pbMensilita" value="${esc((b.mensilita || '').toLowerCase() === B.nomeMese(b.mese) ? '' : b.mensilita)}" size="16" placeholder="es. tredicesima 2026"></label></div>
      <div class="modulo" style="margin-top:10px">${CAMPI_BUSTA.map(([k, n]) => `<label class="campo" for="pb_${k}">${n} €<input type="text" id="pb_${k}" value="${num(b[k])}" size="10" inputmode="decimal"></label>`).join('')}</div>
      <p class="tenue piccolo">Servono almeno nome, mese, competenze e netto. I contributi dell'azienda di solito non sono in busta: chiedi al consulente il riepilogo dei costi. Senza, il costo resta parziale.</p>
      <div class="modulo"><button class="pulsante primario" id="pbSalvaBusta">Salva</button><button class="pulsante" id="pbChiudi">Chiudi</button></div></div>`;
  }
  async function leggiBuste(files) {
    letturaBuste = { inCorso: true }; moduloBusta = null; disegna();
    const l = { voci: [], errori: [], avvisi: [] }, questo = stato;
    const cifre = (s) => String(s || '').replace(/\D/g, ''), nostra = cifre(stato.azienda.piva);
    for (const file of files) {
      try {
        const r = await B.leggiPDF(new Uint8Array(await file.arrayBuffer()), file.name);
        r.errori.forEach((e) => l.errori.push(`${file.name}, ${e}.`));
        r.buste.forEach(({ busta, problemi, azienda }) => {
          const loro = cifre(azienda.piva), altra = !!(nostra && loro && nostra !== loro);
          if (altra && !l.avvisi.length) l.avvisi.push(`Attenzione: la partita IVA ${loro} nel PDF non è quella di ${stato.azienda.nome}.`);
          const presente = B.giaPresente(stato, busta) || l.voci.some((v) => B.giaPresente({ buste: [v.busta] }, { ...busta, id: 'nuova' }));
          l.voci.push({ busta, problemi, presente, incompleta: !busta.nome || !busta.mese || busta.netto == null || busta.competenze == null, scelta: !presente && !problemi.length && !altra });
        });
      } catch (e) { l.errori.push(`${file.name}: ${e.message}.`); }
    }
    if (stato !== questo) return; // nel frattempo si è aperto un altro archivio
    letturaBuste = l; if (scheda === 'personale') disegna();
  }
  function collegaPersonale() {
    const trova = (id) => stato.buste.find((b) => b.id === id);
    $('#pPdf').onchange = (e) => { const f = [...e.target.files]; if (f.length) leggiBuste(f); };
    $('#pNuova').onclick = () => { moduloBusta = { nome: '', mese: oggiISO().slice(0, 7), mensilita: '' }; disegna(); $('#pbNome').focus(); };
    $('#pAuto').onclick = () => { const n = B.abbinaAutomatico(stato); salva(); disegna(); avviso(n ? (n === 1 ? '1 busta abbinata al suo bonifico.' : `${n} buste abbinate ai loro bonifici.`) : 'Nessun abbinamento sicuro: apri "Dettagli" e scegli il bonifico.'); };
    $$('.pVoce').forEach((s) => (s.onchange = (e) => { F.cambiaVoce(stato, trova(e.target.closest('tr').dataset.busta), e.target.value); salva(); disegna(); }));
    $$('[data-apri-busta]').forEach((b) => (b.onclick = () => { bustaAperta = bustaAperta === b.dataset.apriBusta ? null : b.dataset.apriBusta; disegna(); }));
    const b = bustaAperta && trova(bustaAperta);
    if (b && $('#pModifica')) {
      $$('[data-abbina-busta]').forEach((x) => (x.onclick = () => { F.abbina(stato, b, x.dataset.abbinaBusta); salva(); disegna(); }));
      $$('[data-separa-busta]').forEach((x) => (x.onclick = () => { F.separa(stato, b, x.dataset.separaBusta); salva(); disegna(); }));
      $('#pTfrPagato').onchange = (e) => { if (e.target.checked) b.tfrPagato = true; else delete b.tfrPagato; salva(); disegna(); avviso(b.tfrPagato ? `${b.nome} non conta più nel fondo TFR.` : `${b.nome} conta di nuovo nel fondo TFR.`); };
      $('#pModifica').onclick = () => { moduloBusta = { ...b }; disegna(); $('#moduloBusta').scrollIntoView({ block: 'center' }); };
      $('#pTogli').onclick = () => { if (!confirm(`Tolgo la busta di ${b.nome}, ${b.mensilita.toLowerCase()}?`)) return; B.togli(stato, b); bustaAperta = null; moduloBusta = null; salva(); disegna(); };
    }
    if (letturaBuste && !letturaBuste.inCorso) {
      $$('[data-scegli]').forEach((c) => (c.onchange = () => { letturaBuste.voci[Number(c.dataset.scegli)].scelta = c.checked; disegna(); }));
      $$('[data-correggi]').forEach((x) => (x.onclick = () => { const i = Number(x.dataset.correggi); moduloBusta = { ...letturaBuste.voci[i].busta, indice: i }; disegna(); $('#moduloBusta').scrollIntoView({ block: 'center' }); }));
      $('#pLascia').onclick = () => { letturaBuste = null; moduloBusta = null; disegna(); };
      if ($('#pAggiungi')) $('#pAggiungi').onclick = () => {
        const scelte = letturaBuste.voci.filter((v) => v.scelta).map((v) => v.busta), esito = B.aggiungi(stato, scelte), n = B.abbinaAutomatico(stato);
        const anni = scelte.map((x) => x.mese.slice(0, 4)).sort(); if (!anni.includes(anno)) { anno = anni[anni.length - 1]; stato.annoScelto = anno; }
        letturaBuste = null; moduloBusta = null; salva(); disegna();
        avviso(`${esito.aggiunte === 1 ? '1 busta aggiunta' : `${esito.aggiunte} buste aggiunte`}${n ? `, bonifici abbinati: ${n}` : ''}.`);
      };
    }
    if (moduloBusta) {
      $('#pbChiudi').onclick = () => { moduloBusta = null; disegna(); };
      $('#pbSalvaBusta').onclick = () => {
        const { indice, ...prima } = moduloBusta, nuova = { ...prima, nome: $('#pbNome').value.trim(), mese: $('#pbMese').value.trim() };
        nuova.mensilita = $('#pbMensilita').value.trim() || B.nomeMese(/^\d{4}-(0[1-9]|1[0-2])$/.test(nuova.mese) ? nuova.mese : '');
        for (const [k, n] of CAMPI_BUSTA) {
          const t = $('#pb_' + k).value.trim(), v = t ? C.parseAmount(t) : null;
          if (t && v == null) return errore(`Non capisco l'importo in "${n}": scrivilo come 1.234,56.`, $('#pb_' + k));
          nuova[k] = v == null && !['competenze', 'netto', 'tfrFondo', 'contributiAzienda'].includes(k) ? 0 : v;
        }
        if (!nuova.nome || !/^\d{4}-(0[1-9]|1[0-2])$/.test(nuova.mese) || nuova.netto == null || nuova.competenze == null) return errore('Servono almeno nome, mese, competenze e netto.', !nuova.nome && $('#pbNome'), !/^\d{4}-(0[1-9]|1[0-2])$/.test(nuova.mese) && $('#pbMese'), nuova.competenze == null && $('#pb_competenze'), nuova.netto == null && $('#pb_netto'));
        if (B.giaPresente(stato, nuova)) return errore('C\'è già una busta di questa persona per lo stesso mese.', $('#pbMese'));
        const problemi = B.controlla(nuova);
        if (problemi.length && !confirm(problemi.join('\n') + '\n\nSalvo lo stesso?')) return;
        if (indice != null) letturaBuste.voci[indice] = { busta: nuova, problemi, presente: false, incompleta: false, scelta: true };
        else if (nuova.id) Object.assign(trova(nuova.id), B.completa(nuova));
        else { B.aggiungi(stato, [{ ...nuova, origine: 'manuale' }]); if (!nuova.mese.startsWith(anno)) { anno = nuova.mese.slice(0, 4); stato.annoScelto = anno; } }
        moduloBusta = null; if (indice == null) salva(); disegna();
      };
    }
  }

  // ---------- progetti ----------
  const P = window.Progetti;
  let movScelti = new Set(); // movimenti con la spunta, da attribuire insieme
  let progettoAperto = null; // id del progetto con i dettagli aperti
  let moduloProgetto = null; // null chiuso, {} nuovo, oppure il progetto da modificare
  let mostraChiusi = false, mesePersonale = '';
  const perc = (x) => String(C.round2(x)).replace('.', ',') + '%';
  const opzioniProgetti = (scelto, anchechiusi = false) => (stato.progetti || []).filter((p) => !p.chiuso || p.id === scelto || anchechiusi).sort((a, b) => a.nome.localeCompare(b.nome, 'it'))
    .map((p) => `<option value="${p.id}" ${p.id === scelto ? 'selected' : ''}>${esc(p.nome)}${p.chiuso ? ' (chiuso)' : ''}</option>`).join('');
  const nelProgetto = (m, doc) => (filtri.progetto === '__nessuno' ? P.attribuibile(stato, m, doc) && P.quote(m, doc).some((q) => !q.progettoId) : P.quote(m, doc).some((q) => q.progettoId === filtri.progetto));
  function menuProgetto(m, doc) {
    if (P.eBusta(doc)) return '<div class="origine">Progetto: dalle percentuali del personale</div>';
    if (F.condiviso(doc, m.id)) return '<div class="origine">Progetto: dalle fatture abbinate</div>';
    if (!P.attribuibile(stato, m, doc)) return '';
    const id = P.progettoDi(m, doc);
    return `<select class="sProgetto" data-progetto-mov="${m.id}" aria-label="Progetto per ${esc(m.descrizione)}, ${euro(m.importo)} €"><option value="">— nessun progetto —</option>${opzioniProgetti(id)}</select>`;
  }
  /* Un F24 o uno stipendio attribuito a mano si somma al costo delle buste: meglio chiedere. */
  function personaleConfermato(movs) {
    const voci = new Map(stato.voci.map((v) => [v.id, v]));
    const n = movs.filter((m) => m.importo < 0 && C.quote(m).some((q) => { const v = voci.get(q.voceId); return v && v.tipo === 'uscita' && /stipend|personale|contribut|ritenut|tfr/i.test(C.nomeVoce(stato, v)); })).length;
    if (!n || !(stato.buste || []).some((b) => (b.progetti || []).length)) return true;
    return confirm(`${n === 1 ? 'Un movimento sembra' : n + ' movimenti sembrano'} un costo del personale. Se quel costo è già nelle percentuali delle buste paga, il progetto lo conta due volte.\n\nLo attribuisco lo stesso?`);
  }
  function collegaSceltaProgetto(docs) {
    if ($('#fProgetto')) $('#fProgetto').onchange = (e) => { filtri.progetto = e.target.value; disegna(); };
    const mov = (id) => stato.movimenti.find((m) => m.id === id);
    $$('[data-progetto-mov]').forEach((x) => (x.onchange = () => {
      const m = mov(x.dataset.progettoMov);
      if (!x.value || personaleConfermato([m])) { P.assegna(stato, m, x.value, docs.get(m.id)); salva(); }
      const posto = $$('[data-progetto-mov]').indexOf(x);
      disegna();
      const el = $(`[data-progetto-mov="${m.id}"]`) || $$('[data-progetto-mov]')[posto]; if (el) el.focus({ preventScroll: true });
    }));
    $$('.mpScegli').forEach((x) => (x.onchange = () => {
      const id = x.closest('tr').dataset.id; if (x.checked) movScelti.add(id); else movScelti.delete(id);
      disegna(); const el = $(`tr[data-id="${id}"] .mpScegli`); if (el) el.focus({ preventScroll: true });
    }));
    if ($('#mpTutti')) $('#mpTutti').onchange = (e) => { movScelti = new Set(e.target.checked ? $$('.mpScegli').map((x) => x.closest('tr').dataset.id) : []); disegna(); $('#mpTutti').focus({ preventScroll: true }); };
    if ($('#mpOk')) $('#mpOk').onclick = () => {
      const v = $('#mpProgetto').value; if (!v) return errore('Scegli prima il progetto.', $('#mpProgetto'));
      const id = v === '__nessuno' ? null : v, scelti = [...movScelti].map(mov);
      if (id && !personaleConfermato(scelti)) return;
      const n = scelti.filter((m) => P.assegna(stato, m, id, docs.get(m.id))).length;
      movScelti = new Set(); salva(); disegna();
      avviso(id ? `${n === 1 ? '1 movimento attribuito' : n + ' movimenti attribuiti'} a ${P.trova(stato, id).nome}.` : `Progetto tolto da ${n === 1 ? '1 movimento' : n + ' movimenti'}.`);
    };
  }
  function disegnaProgetti() {
    stato.progetti = stato.progetti || [];
    $('#contenuto').innerHTML = `<div id="prElenco"></div>${stato.progetti.length ? pannelloPersonaleProgetti() + '<div id="tsPannello"></div>' : ''}`;
    disegnaElencoProgetti(); collegaPersonaleProgetti(); disegnaTimesheet();
  }
  // a parte: scrivendo le percentuali cambiano i conti qui sopra, senza toccare i campi in cui si scrive
  function disegnaElencoProgetti() {
    const conti = P.conti(stato), chiusi = conti.filter((r) => r.progetto.chiuso).length, elenco = conti.filter((r) => mostraChiusi || !r.progetto.chiuso);
    $('#prElenco').innerHTML = `
      <div class="pannello">
        <div class="testa-adempimenti"><h2>Progetti</h2><div class="modulo"><button class="pulsante primario" id="prNuovo">Aggiungi un progetto</button>${elenco.length ? '<button class="pulsante" id="prExcel">Esporta in Excel</button>' : ''}</div></div>
        <p class="tenue piccolo">I numeri partono dall'inizio di ogni progetto e non dipendono dall'anno scelto in alto. Per attribuire una spesa scegli il progetto accanto alla voce, in Movimenti o in Fatture.</p>
        ${moduloProgetto ? moduloPerProgetto() : ''}
        ${elenco.length ? `<div class="tabella-scorre"><table><thead><tr><th>Progetto</th><th class="num">Entrate €</th><th class="num">Spese €</th><th class="num">Personale €</th><th class="num">Risultato €</th><th>Budget usato</th><th></th></tr></thead><tbody>${elenco.map(rigaProgetto).join('')}</tbody></table></div>`
          : moduloProgetto ? '' : `<p class="tenue">${chiusi ? 'Tutti i progetti sono chiusi.' : 'Ancora nessun progetto.'}</p>`}
        <div class="modulo" style="margin-top:12px">${chiusi ? `<label><input type="checkbox" id="prChiusi" ${mostraChiusi ? 'checked' : ''}> Mostra anche i progetti chiusi (${chiusi})</label>` : ''}
          <label><input type="checkbox" id="prIva" ${P.senzaIva(stato) ? 'checked' : ''}> Conta gli importi senza IVA, quando c'è la fattura</label></div>
        <p class="tenue piccolo">Togli la spunta se non recuperi l'IVA: in quel caso è un costo del progetto.</p>
      </div>`;
    collegaProgetti(conti);
  }
  function rigaProgetto(r) {
    const p = r.progetto, aperto = progettoAperto === p.id, u = r.usato;
    return `<tr data-prog="${p.id}" class="${aperto ? 'aperta' : ''}"><td><b>${esc(p.nome)}</b>${p.chiuso ? ' <span class="etichetta-tipo">chiuso</span>' : ''}${p.cliente ? `<div class="tenue piccolo">${esc(p.cliente)}</div>` : ''}</td>
      <td class="num">${euro(r.entrate)}</td><td class="num">${euro(r.spese)}</td><td class="num">${euro(r.personale)}</td><td class="num ${r.risultato < 0 ? 'neg' : 'pos'}">${euro(r.risultato)}</td>
      <td>${u == null ? '<span class="tenue piccolo">senza budget</span>' : `<span class="scadenza ${u > 1 ? 'scaduto' : u >= 0.9 ? 'avvicina' : ''}">${perc(u * 100)}</span> <span class="tenue piccolo">di ${euro(p.budget)} €</span>`}</td>
      <td><button class="pulsante piccolo" data-apri-prog="${p.id}" aria-expanded="${aperto}" aria-label="${aperto ? 'Chiudi' : 'Apri'} i dettagli di ${esc(p.nome)}">${aperto ? 'Chiudi' : 'Dettagli'}</button></td></tr>
      ${aperto ? `<tr class="dettaglio-fattura"><td colspan="7">${dettaglioProgetto(r)}</td></tr>` : ''}`;
  }
  function dettaglioProgetto(r) {
    const p = r.progetto, riga = (n, v, classe = '') => `<tr class="${classe}"><td>${n}</td><td class="num">${euro(v)}</td></tr>`;
    const avvisi = [r.senzaContributi && `In ${r.senzaContributi === 1 ? '1 busta paga' : r.senzaContributi + ' buste paga'} mancano i contributi dell'azienda: il costo del personale è parziale.`,
      r.daClassificare && `${r.daClassificare === 1 ? '1 importo è' : r.daClassificare + ' importi sono'} ancora da classificare.`,
      r.senzaFattura && `${r.senzaFattura === 1 ? '1 importo non ha' : r.senzaFattura + ' importi non hanno'} una fattura abbinata: se comprende l'IVA, qui conta con l'IVA.`].filter(Boolean);
    const righe = r.righe.slice().reverse();
    return `<div class="griglia g2"><div><h3>Conti del progetto</h3><table class="compatta"><tbody>
        ${riga('Spese', r.spese)}${riga('Personale', r.personale)}${riga('Costo a oggi', r.costo, 'totale')}${r.daPagare ? riga('Fatture ancora da pagare', r.daPagare) : ''}${p.budget ? riga(r.costo + r.daPagare > p.budget ? 'Oltre il budget, con le fatture da pagare' : 'Resta del budget, tolte le fatture da pagare', Math.abs(C.round2(p.budget - r.costo - r.daPagare))) : ''}
        ${riga('Entrate', r.entrate)}${r.daIncassare ? riga('Fatture ancora da incassare', r.daIncassare) : ''}</tbody></table>
        ${p.inizio || p.fine ? `<p class="tenue piccolo">${p.inizio ? 'Dal ' + dataIt(p.inizio) : ''} ${p.fine ? (p.inizio ? 'al ' : 'Fino al ') + dataIt(p.fine) : ''}</p>` : ''}
        <div class="modulo"><button class="pulsante piccolo" id="prModifica">Modifica</button><button class="pulsante piccolo" id="prChiudi">${p.chiuso ? 'Riapri il progetto' : 'Chiudi il progetto'}</button><button class="pulsante piccolo" id="prExcelUno">Esporta in Excel</button>${P.inUso(stato, p.id) ? '' : '<button class="pulsante piccolo pericolo" id="prTogli">Togli</button>'}</div></div>
      <div>${p.finanziato ? `<h3>Contributo</h3><table class="compatta"><tbody>${riga('Contributo previsto', p.contributo)}${riga('Ancora da ricevere', r.contributoDaRicevere)}${r.scopertoPrevisto == null ? '' : riga('Quota scoperta prevista', r.scopertoPrevisto)}${riga('Quota scoperta a oggi', r.scopertoOggi, 'totale')}</tbody></table>
          <p class="tenue piccolo">La quota scoperta è la parte del costo che il contributo non paga, se l'ente riconosce tutte le spese.</p>` : ''}
        ${avvisi.length ? `<h3>Da controllare</h3><ul>${avvisi.map((a) => `<li class="piccolo">${a}</li>`).join('')}</ul>` : ''}</div></div>
      <h3>Movimenti, fatture aperte e personale</h3>
      ${righe.length ? `<div class="tabella-scorre"><table class="compatta"><thead><tr><th>Data</th><th>Tipo</th><th>Descrizione</th><th>Voce</th><th class="num">Importo €</th></tr></thead><tbody>${righe.slice(0, 200).map((x) => `<tr><td>${dataIt(x.data)}</td><td class="piccolo">${x.tipo}</td><td class="desc" title="${esc(x.descrizione)}">${esc(x.descrizione)}${x.fattura && x.movimentato != null ? `<div class="tenue piccolo">fattura ${esc(x.fattura)}</div>` : ''}</td><td class="piccolo">${esc(x.voce)}</td><td class="num ${x.importo < 0 ? 'neg' : 'pos'}">${euro(x.importo)}</td></tr>`).join('')}</tbody></table></div>${righe.length > 200 ? '<p class="tenue piccolo">Mostro le ultime 200 righe: le trovi tutte nell\'Excel.</p>' : ''}` : '<p class="tenue">Ancora niente di attribuito a questo progetto.</p>'}`;
  }
  const rigaWP = (w) => `<div class="modulo ts-wp"><input type="text" class="prWp" data-wp="${esc(w.id)}" value="${esc(w.nome)}" size="36" aria-label="Nome del work package" placeholder="es. WP1 Coordinamento"></div>`;
  function moduloPerProgetto() {
    const p = moduloProgetto, num = (n) => (n ? String(n).replace('.', ',') : '');
    return `<div class="scelte-scadenze" id="moduloProgetto"><h3>${p.id ? 'Modifica il progetto' : 'Aggiungi un progetto'}</h3>
      <div class="modulo"><label class="campo" for="pr_nome">Nome<input type="text" id="pr_nome" value="${esc(p.nome)}" size="28"></label>
        <label class="campo" for="pr_cliente">Cliente o ente (facoltativo)<input type="text" id="pr_cliente" value="${esc(p.cliente)}" size="24"></label>
        <label class="campo" for="pr_inizio">Inizio<input type="date" id="pr_inizio" value="${esc(p.inizio)}"></label><label class="campo" for="pr_fine">Fine<input type="date" id="pr_fine" value="${esc(p.fine)}"></label></div>
      <div class="modulo" style="margin-top:10px"><label class="campo" for="pr_budget">Budget dei costi €<input type="text" id="pr_budget" value="${num(p.budget)}" size="12" inputmode="decimal" placeholder="facoltativo"></label>
        <label class="campo"><span>&nbsp;</span><span><input type="checkbox" id="pr_finanziato" ${p.finanziato ? 'checked' : ''}> riceve un contributo</span></label>
        <label class="campo" for="pr_contributo">Contributo previsto €<input type="text" id="pr_contributo" value="${num(p.contributo)}" size="12" inputmode="decimal" ${p.finanziato ? '' : 'disabled'}></label></div>
      <details class="ts-dati" ${p.acronimo || p.codice || p.cup || p.responsabile || (p.wp || []).length ? 'open' : ''}><summary>Dati per il timesheet</summary>
        <div class="modulo"><label class="campo" for="pr_acronimo">Acronimo<input type="text" id="pr_acronimo" value="${esc(p.acronimo)}" size="12"></label>
          <label class="campo" for="pr_codice">Codice del progetto<input type="text" id="pr_codice" value="${esc(p.codice)}" size="18"></label>
          <label class="campo" for="pr_cup">CUP, se previsto<input type="text" id="pr_cup" value="${esc(p.cup)}" size="18"></label>
          <label class="campo" for="pr_responsabile">Chi controfirma i fogli<input type="text" id="pr_responsabile" value="${esc(p.responsabile)}" size="24"></label></div>
        <h3>Work package</h3><p class="tenue piccolo">Le parti in cui è diviso il progetto. Se non ne ha, lascia vuoto.</p>
        <div id="pr_wpElenco">${((p.wp || []).length ? p.wp : [{}]).map(rigaWP).join('')}</div><button class="pulsante piccolo" id="prWpAltro">Aggiungi un work package</button></details>
      <div class="modulo" style="margin-top:12px"><button class="pulsante primario" id="prSalva">${p.id ? 'Salva' : 'Aggiungi'}</button><button class="pulsante" id="prAnnulla">Annulla</button></div></div>`;
  }
  function pannelloPersonaleProgetti() {
    const mesi = [...new Set((stato.buste || []).map((b) => b.mese))].sort().reverse();
    if (!mesi.length) return '<div class="pannello"><h2>Personale sui progetti</h2><p class="tenue">Per attribuire il lavoro delle persone servono le buste paga.</p><button class="pulsante" data-scheda="personale">Vai a Personale</button></div>';
    if (!mesi.includes(mesePersonale)) mesePersonale = mesi[0];
    const buste = stato.buste.filter((b) => b.mese === mesePersonale).sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
    // un progetto chiuso resta nella tabella dei mesi in cui ha avuto una quota
    const colonne = stato.progetti.filter((p) => !p.chiuso || buste.some((b) => P.quotaDi(b, p.id))).sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
    return `<div class="pannello"><div class="testa-adempimenti"><h2>Personale sui progetti</h2><div class="modulo"><label>Mese <select id="ppMese">${mesi.map((m) => `<option value="${m}" ${m === mesePersonale ? 'selected' : ''}>${esc(B.nomeMese(m))}</option>`).join('')}</select></label><button class="pulsante" id="ppCopia">Copia dal mese prima</button></div></div>
      <p class="tenue piccolo">Scrivi la percentuale di lavoro di ogni persona su ogni progetto. Il resto è lavoro per la struttura. Il costo viene dalla busta paga, quindi non attribuire al progetto anche stipendi e F24.</p>
      ${colonne.length ? `<div class="tabella-scorre"><table><thead><tr><th>Nome</th><th class="num">Costo €</th>${colonne.map((p) => `<th class="num">${esc(p.nome)} %</th>`).join('')}<th class="num">Struttura</th></tr></thead><tbody>
        ${buste.map((b) => `<tr data-ripartisci="${b.id}"><td>${esc(b.nome)}${b.mensilita.toLowerCase() !== B.nomeMese(b.mese) ? `<div class="tenue piccolo">${esc(b.mensilita)}</div>` : ''}</td><td class="num">${euro(B.costo(b))}${b.contributiAzienda == null ? '<div class="tenue piccolo">senza contributi azienda</div>' : ''}</td>
          ${colonne.map((p) => `<td class="num"><input type="text" inputmode="decimal" size="4" class="ppQuota" data-prog="${p.id}" aria-label="Percentuale di ${esc(b.nome)} su ${esc(p.nome)}" value="${String(P.quotaDi(b, p.id) || '').replace('.', ',')}" placeholder="0" ${p.chiuso ? 'disabled' : ''}></td>`).join('')}<td class="num">${perc(P.struttura(b))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="tenue">Tutti i progetti sono chiusi.</p>'}</div>`;
  }
  function collegaProgetti(conti) {
    const p = progettoAperto && P.trova(stato, progettoAperto);
    const apriModulo = (x) => { moduloProgetto = x; disegna(); $('#moduloProgetto').scrollIntoView({ block: 'center' }); $('#pr_nome').focus(); };
    $('#prNuovo').onclick = () => apriModulo({});
    if ($('#prExcel')) $('#prExcel').onclick = () => esportaProgetti(conti.filter((r) => mostraChiusi || !r.progetto.chiuso));
    if ($('#prChiusi')) $('#prChiusi').onchange = (e) => { mostraChiusi = e.target.checked; disegna(); };
    $('#prIva').onchange = (e) => { stato.progettiSenzaIva = e.target.checked; salva(); disegna(); };
    $$('[data-apri-prog]').forEach((b) => (b.onclick = () => { progettoAperto = progettoAperto === b.dataset.apriProg ? null : b.dataset.apriProg; disegna(); const el = $(`[data-apri-prog="${b.dataset.apriProg}"]`); if (el) el.focus({ preventScroll: true }); }));
    if (p && $('#prModifica')) {
      $('#prModifica').onclick = () => apriModulo({ ...p });
      $('#prExcelUno').onclick = () => esportaProgetti(conti.filter((r) => r.progetto === p));
      $('#prChiudi').onclick = () => {
        const r = conti.find((x) => x.progetto === p);
        if (p.chiuso) P.riapri(p);
        else {
          if ((r.daPagare || r.daIncassare) && !confirm(`${p.nome} ha ancora fatture da saldare. Restano collegate al progetto anche se lo chiudi.\n\nLo chiudo?`)) return;
          P.chiudi(p, oggiISO()); if (!mostraChiusi) progettoAperto = null;
        }
        salva(); disegna(); avviso(p.chiuso ? `${p.nome} è chiuso: non compare più nei menu.` : `${p.nome} è di nuovo aperto.`);
      };
      if ($('#prTogli')) $('#prTogli').onclick = () => { if (!confirm(`Tolgo il progetto ${p.nome}?`)) return; if (!P.togli(stato, p.id)) return errore('Il progetto ha già spese, entrate o ore: puoi chiuderlo, non toglierlo.'); progettoAperto = null; moduloProgetto = null; salva(); disegna(); };
    }
    if (moduloProgetto) {
      $('#pr_finanziato').onchange = (e) => { $('#pr_contributo').disabled = !e.target.checked; if (e.target.checked) $('#pr_contributo').focus(); };
      $('#prWpAltro').onclick = () => { $('#pr_wpElenco').insertAdjacentHTML('beforeend', rigaWP({})); [...$$('.prWp')].pop().focus(); };
      $('#prAnnulla').onclick = () => { moduloProgetto = null; disegna(); };
      $('#prSalva').onclick = () => {
        const importi = {};
        for (const k of ['budget', 'contributo']) {
          const campo = $('#pr_' + k), t = campo.value.trim(), v = t && !campo.disabled ? C.parseAmount(t) : 0;
          if (v == null) return errore('Non capisco l\'importo: scrivilo come 1.234,56.', campo);
          importi[k] = v;
        }
        const nuovo = !moduloProgetto.id;
        const esito = P.salvaProgetto(stato, { id: moduloProgetto.id, nome: $('#pr_nome').value, cliente: $('#pr_cliente').value, inizio: $('#pr_inizio').value, fine: $('#pr_fine').value, finanziato: $('#pr_finanziato').checked, ...importi,
          acronimo: $('#pr_acronimo').value, codice: $('#pr_codice').value, cup: $('#pr_cup').value, responsabile: $('#pr_responsabile').value, wp: [...$$('.prWp')].map((i) => ({ id: i.dataset.wp, nome: i.value })) });
        if (esito.errore) return errore(esito.errore, esito.campo === 'wp' ? [...$$('.prWp')].find((i) => i.dataset.wp && !i.value.trim()) : $('#pr_' + esito.campo));
        moduloProgetto = null; salva(); disegna(); avviso(nuovo ? `Progetto aggiunto: ora puoi attribuirgli spese ed entrate.` : 'Progetto aggiornato.');
      };
    }
  }
  function collegaPersonaleProgetti() {
    if ($('#ppMese')) {
      $('#ppMese').onchange = (e) => { mesePersonale = e.target.value; disegna(); $('#ppMese').focus(); };
      $('#ppCopia').onclick = () => {
        const e = P.copiaQuote(stato, mesePersonale); if (e.copiate) salva(); disegna();
        avviso((e.copiate ? `Percentuali copiate per ${e.copiate === 1 ? '1 busta' : e.copiate + ' buste'}.` : 'Niente da copiare: le buste sono già ripartite, oppure prima non c\'erano percentuali.') + (e.chiusi ? ' Ho lasciato fuori i progetti chiusi.' : ''));
      };
      $$('.ppQuota').forEach((i) => (i.onchange = () => {
        const b = stato.buste.find((x) => x.id === i.closest('tr').dataset.ripartisci), t = i.value.replace('%', '').trim(), v = t ? C.parseAmount(t) : 0;
        const guaio = P.impostaQuota(b, i.dataset.prog, v == null ? NaN : v);
        if (guaio) return setTimeout(() => { if (!i.isConnected) return; i.value = String(P.quotaDi(b, i.dataset.prog) || '').replace('.', ','); errore(guaio, i); }); // a campo lasciato: prima il cursore si perderebbe
        salva();
        i.closest('tr').lastElementChild.textContent = perc(P.struttura(b));
        if (!moduloProgetto) disegnaElencoProgetti(); // un modulo aperto a metà non si perde
      }));
    }
  }
  function esportaProgetti(conti) {
    const X = window.XLSX, fogli = X.utils.book_new(), nomi = P.nomiFogli(conti.map((r) => r.progetto.nome));
    const foglio = (righe, larghezze, nome) => {
      const ws = X.utils.json_to_sheet(righe); ws['!cols'] = larghezze.map((wch) => ({ wch }));
      Object.keys(ws).forEach((k) => { if (ws[k].t === 'n') ws[k].z = '#,##0.00'; });
      X.utils.book_append_sheet(fogli, ws, nome);
    };
    foglio(conti.map((r) => { const p = r.progetto; return { Progetto: p.nome, 'Cliente o ente': p.cliente, Stato: p.chiuso ? 'chiuso' : 'aperto', Inizio: dataIt(p.inizio), Fine: dataIt(p.fine), 'Entrate €': r.entrate, 'Spese €': r.spese, 'Personale €': r.personale, 'Costo €': r.costo, 'Risultato €': r.risultato, 'Da pagare €': r.daPagare, 'Da incassare €': r.daIncassare,
      'Budget €': p.budget || null, 'Budget usato %': r.usato == null ? null : C.round2(r.usato * 100), 'Contributo €': p.finanziato ? p.contributo : null, 'Quota scoperta a oggi €': p.finanziato ? r.scopertoOggi : null, Importi: P.senzaIva(stato) ? 'senza IVA se c\'è la fattura' : 'con IVA' }; }),
    [30, 24, 9, 11, 11, ...Array(11).fill(14), 26], 'Riepilogo');
    conti.forEach((r, i) => foglio([...r.righe.map((x) => ({ Data: dataIt(x.data), Tipo: x.tipo, Descrizione: x.descrizione, Fattura: x.fattura, Voce: x.voce, 'Movimento €': x.movimentato, 'Importo nel progetto €': x.importo, Nota: x.nota })),
      { Data: '', Tipo: '', Descrizione: 'Risultato, senza le fatture ancora aperte', Fattura: '', Voce: '', 'Movimento €': null, 'Importo nel progetto €': r.risultato, Nota: '' }], [11, 13, 60, 30, 36, 13, 22, 34], nomi[i]));
    X.writeFile(fogli, `${stato.azienda.nome} - ${conti.length === 1 ? 'progetto ' + nomi[0] : 'progetti'}.xlsx`);
  }

  // ---------- timesheet dei progetti ----------
  const T = window.Timesheet, TITOLO = document.title;
  let tsPersona = '', tsMese = '', tsProgetto = '';
  let moduloPersona = null; // null chiuso, {} nuova, oppure la persona da modificare
  const ore = (n) => String(n).replace('.', ',');
  const sigla = (p) => p.acronimo || p.nome;
  function mesiTimesheet() {
    const ora = oggiISO().slice(0, 7), prima = [...stato.progetti.map((p) => (p.inizio || '').slice(0, 7)), ...(stato.timesheet || []).map((f) => f.mese), `${Number(ora.slice(0, 4)) - 1}${ora.slice(4)}`].filter((m) => m && m <= ora).sort()[0];
    const mesi = []; for (let [a, m] = prima.split('-').map(Number); `${a}-${String(m).padStart(2, '0')}` <= ora; m === 12 ? (a++, m = 1) : m++) mesi.push(`${a}-${String(m).padStart(2, '0')}`);
    return mesi.reverse();
  }
  function disegnaTimesheet() {
    const dove = $('#tsPannello'); if (!dove) return;
    const persone = T.persone(stato).slice().sort((a, b) => a.nome.localeCompare(b.nome, 'it')), mesi = mesiTimesheet();
    if (!persone.some((p) => p.id === tsPersona)) tsPersona = persone.length ? persone[0].id : '';
    if (!mesi.includes(tsMese)) tsMese = mesi[0];
    const f = tsPersona && T.foglio(stato, tsPersona, tsMese), usati = new Set(f ? Object.values(f.giorni).flatMap((g) => Object.keys(g.ore).map((k) => k.split('/')[0])) : []);
    // un progetto chiuso resta nei mesi in cui ha avuto ore
    const progetti = stato.progetti.filter((p) => !p.chiuso || usati.has(p.id)).sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
    if (!progetti.some((p) => p.id === tsProgetto)) tsProgetto = (progetti.find((p) => p.finanziato) || progetti[0] || { id: '' }).id;
    const pronto = tsPersona && tsProgetto;
    dove.innerHTML = `<div class="pannello"><div class="testa-adempimenti"><h2>Timesheet</h2><div class="modulo"><button class="pulsante" id="tsNuova">Aggiungi una persona</button>${tsPersona ? '<button class="pulsante" id="tsModifica">Modifica la persona</button>' : ''}</div></div>
      <p class="tenue piccolo">Un foglio al mese per persona, con le ore di ogni giorno. Lo stampi, si firma e poi blocchi il mese. Le ore non cambiano le percentuali del personale qui sopra.</p>
      ${moduloPersona ? moduloPerPersona() : ''}
      ${!persone.length ? (moduloPersona ? '' : '<p class="tenue">Comincia aggiungendo le persone che lavorano ai progetti. Non servono le buste paga.</p>') : !progetti.length ? '<p class="tenue">Tutti i progetti sono chiusi.</p>' : `
      <div class="modulo ts-scelte"><label>Persona <select id="tsPersona">${persone.map((p) => `<option value="${p.id}" ${p.id === tsPersona ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
        <label>Mese <select id="tsMese">${mesi.map((m) => `<option value="${m}" ${m === tsMese ? 'selected' : ''}>${esc(B.nomeMese(m))}</option>`).join('')}</select></label>
        <label>Progetto <select id="tsProgetto">${progetti.map((p) => `<option value="${p.id}" ${p.id === tsProgetto ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label></div>
      <div class="modulo ts-azioni"><button class="pulsante primario" id="tsStampa">Stampa o salva in PDF</button><button class="pulsante" id="tsExcel">Esporta in Excel</button>${f && f.firmato ? '<button class="pulsante" id="tsRiapri">Riapri il mese</button>' : '<button class="pulsante" id="tsFirma">Segna come firmato</button>'}</div>
      <div id="tsStato"></div>${grigliaTimesheet()}`}</div>`;
    collegaTimesheet(pronto);
  }
  function moduloPerPersona() {
    const p = moduloPersona, n = (x, d) => ore(x == null ? d : x);
    return `<div class="scelte-scadenze" id="moduloPersona"><h3>${p.id ? 'Modifica la persona' : 'Aggiungi una persona'}</h3>
      <div class="modulo"><label class="campo" for="pe_nome">Nome e cognome<input type="text" id="pe_nome" value="${esc(p.nome)}" size="26"></label>
        <label class="campo" for="pe_ruolo">Ruolo (facoltativo)<input type="text" id="pe_ruolo" value="${esc(p.ruolo)}" size="22"></label>
        <label class="campo" for="pe_rapporto">Contratto (facoltativo)<input type="text" id="pe_rapporto" value="${esc(p.rapporto)}" size="22" placeholder="es. tempo indeterminato"></label></div>
      <div class="modulo" style="margin-top:10px"><label class="campo" for="pe_ore">Ore di una giornata a tempo pieno<input type="text" id="pe_ore" value="${n(p.oreGiorno, 8)}" size="6" inputmode="decimal"></label>
        <label class="campo" for="pe_partTime">Orario %<input type="text" id="pe_partTime" value="${n(p.partTime, 100)}" size="6" inputmode="decimal"></label></div>
      <p class="tenue piccolo">Tempo pieno = 100, metà tempo = 50. Anche per chi è part-time scrivi le ore di una giornata intera: servono a convertire le ore in giorni. Usa 8, oppure l'orario del contratto, con lo stesso criterio per tutte le persone con lo stesso contratto.</p>
      <div class="modulo" style="margin-top:12px"><button class="pulsante primario" id="peSalva">${p.id ? 'Salva' : 'Aggiungi'}</button><button class="pulsante" id="peAnnulla">Annulla</button>${p.id ? '<button class="pulsante pericolo" id="peTogli">Togli</button>' : ''}</div></div>`;
  }
  function grigliaTimesheet() {
    const v = T.vista(stato, tsPersona, tsMese, tsProgetto), fermo = v.firmato ? 'disabled' : '';
    const campo = (r, tipo, valore, nome, wp = '') => `<td class="num"><input type="text" inputmode="decimal" size="4" class="tsOre" data-tipo="${tipo}" data-wp="${wp}" value="${valore ? ore(valore) : ''}" aria-label="${esc(nome)}, ${r.giorno} ${r.settimana}" ${fermo}></td>`;
    return `<div class="tabella-scorre ts-griglia" tabindex="0" role="region" aria-label="Ore del mese"><table class="compatta"><thead><tr><th>Giorno</th>${v.colonne.map((c) => `<th class="num">${esc(c.nome)}</th>`).join('')}<th>Attività svolta sul progetto</th><th class="num">Altri progetti</th><th class="num">Altre attività</th><th class="num">Assenze</th><th class="num">Totale</th></tr></thead><tbody>
      ${v.righe.map((r) => `<tr data-giorno="${r.giorno}" class="${r.libero ? 'ts-libero' : ''}"><td>${r.giorno} ${r.settimana}${r.festa ? `<div class="tenue piccolo">${esc(r.festa)}</div>` : ''}</td>${v.colonne.map((c, i) => campo(r, 'progetto', r.ore[i], c.nome, c.id)).join('')}
        <td><input type="text" class="tsNota" value="${esc(r.nota)}" aria-label="Attività svolta, ${r.giorno} ${r.settimana}" ${fermo}></td><td class="num" data-ts="altriProgetti">${r.altriProgetti ? ore(r.altriProgetti) : ''}</td>${campo(r, 'altre', r.altre, 'Altre attività')}${campo(r, 'assenze', r.assenze, 'Assenze')}<td class="num" data-ts="totale">${r.totale ? ore(r.totale) : ''}</td></tr>`).join('')}
      </tbody><tfoot><tr class="totale"><td>Totale</td>${v.colonne.map((_, i) => `<td class="num" data-tot="${i}"></td>`).join('')}<td data-tot="giorni"></td><td class="num" data-tot="altriProgetti"></td><td class="num" data-tot="altre"></td><td class="num" data-tot="assenze"></td><td class="num" data-tot="totale"></td></tr></tfoot></table></div>
      <p class="tenue piccolo">Scrivi 2,5 oppure 2:30. Con Invio passi al giorno dopo. Il motivo dell'assenza non serve: il foglio va a chi controlla il progetto. Non è segnata la festa del patrono.</p>`;
  }
  // totali, controlli e pulsanti: si aggiornano mentre si scrive, senza toccare i campi
  function aggiornaTimesheet() {
    const v = T.vista(stato, tsPersona, tsMese, tsProgetto), { errori, avvisi } = T.controlli(stato, tsPersona, tsMese, oggiISO()), scrivi = (s, n) => { $(`#tsPannello ${s}`).textContent = n; };
    v.righe.forEach((r) => ['altriProgetti', 'totale'].forEach((k) => scrivi(`tr[data-giorno="${r.giorno}"] [data-ts=${k}]`, r[k] ? ore(r[k]) : '')));
    v.totali.ore.forEach((n, i) => scrivi(`[data-tot="${i}"]`, ore(n))); ['altriProgetti', 'altre', 'assenze', 'totale'].forEach((k) => scrivi(`[data-tot=${k}]`, ore(v.totali[k])));
    scrivi('[data-tot=giorni]', `Sul progetto ${ore(v.totali.progetto)} ore = ${ore(v.giorniEq)} giorni`);
    const ultimo = v.storia[v.storia.length - 1], vuoto = errori.some((e) => e.tipo === 'vuoto');
    $('#tsStato').innerHTML = `${v.firmato ? `<p class="aiuto"><b>Firmato</b>, bloccato il ${dataIt(v.firmato)}. Per correggere le ore devi riaprirlo e far firmare di nuovo i fogli.</p>` : ''}
      ${ultimo && !v.firmato ? `<p class="aiuto">Riaperto il ${dataIt(ultimo.riaperto)}: era stato firmato il ${dataIt(ultimo.firmato)}. I fogli già firmati non valgono più.</p>` : ''}
      ${!v.firmato && !vuoto && errori.length + avvisi.length ? `<h3>Da controllare</h3><ul>${errori.map((e) => `<li class="piccolo ko">${esc(e.testo)}</li>`).join('')}${avvisi.map((e) => `<li class="piccolo">${esc(e.testo)}</li>`).join('')}</ul>` : ''}`;
  }
  function collegaTimesheet(pronto) {
    const apri = (x) => { moduloPersona = x; disegnaTimesheet(); $('#pe_nome').focus(); };
    $('#tsNuova').onclick = () => apri({});
    if ($('#tsModifica')) $('#tsModifica').onclick = () => apri({ ...T.persona(stato, tsPersona) });
    if (moduloPersona) {
      $('#peAnnulla').onclick = () => { moduloPersona = null; disegnaTimesheet(); };
      $('#peSalva').onclick = () => {
        const n = (id) => { const x = Number($(id).value.replace('%', '').replace(',', '.').trim() || NaN); return x; };
        const esito = T.salvaPersona(stato, { id: moduloPersona.id, nome: $('#pe_nome').value, ruolo: $('#pe_ruolo').value, rapporto: $('#pe_rapporto').value, oreGiorno: n('#pe_ore'), partTime: n('#pe_partTime') });
        if (esito.errore) return errore(esito.errore, $('#pe_' + esito.campo));
        tsPersona = esito.persona.id; moduloPersona = null; salva(); disegnaTimesheet();
      };
      if ($('#peTogli')) $('#peTogli').onclick = () => {
        if (!confirm(`Tolgo ${moduloPersona.nome} dal timesheet?`)) return;
        if (!T.togliPersona(stato, moduloPersona.id)) return errore('Ha già delle ore: resta in elenco, così i suoi fogli non si perdono.');
        moduloPersona = null; tsPersona = ''; salva(); disegnaTimesheet();
      };
    }
    if (!pronto) return;
    const adesso = () => ({ v: T.vista(stato, tsPersona, tsMese, tsProgetto), ...T.controlli(stato, tsPersona, tsMese, oggiISO()) });
    // i pulsanti non si ridisegnano né si spengono: uscendo da un campo con un clic, il clic si perderebbe
    const conOre = (fai) => () => { const { v, errori } = adesso(); if (!v.totali.progetto) return errore('Scrivi prima le ore su questo progetto.'); fai(v, errori); };
    $('#tsStampa').onclick = conOre(stampaTimesheet); $('#tsExcel').onclick = conOre(esportaTimesheet);
    if ($('#tsFirma')) $('#tsFirma').onclick = () => {
      const { v, errori, avvisi } = adesso();
      if (errori.length) return errore(errori[0].testo);
      if (!confirm(`Hai i fogli di ${v.persona.nome} per ${B.nomeMese(tsMese)} firmati, uno per ogni progetto?\n\n${avvisi.length ? `Restano cose da controllare: ${avvisi.length}.\n\n` : ''}Il mese si blocca per tutti i progetti.`)) return;
      T.firma(stato, tsPersona, tsMese, oggiISO()); salva(); disegnaTimesheet(); avviso(`${B.nomeMese(tsMese)} di ${v.persona.nome} è bloccato.`);
    };
    if ($('#tsRiapri')) $('#tsRiapri').onclick = () => {
      if (!confirm('Riapro il mese? I fogli già firmati non varranno più, per nessun progetto. La riapertura resta scritta.')) return;
      T.riapri(stato, tsPersona, tsMese, oggiISO()); salva(); disegnaTimesheet();
    };
    [['#tsPersona', (x) => { tsPersona = x; }], ['#tsMese', (x) => { tsMese = x; }], ['#tsProgetto', (x) => { tsProgetto = x; }]].forEach(([id, cambia]) => { $(id).onchange = (e) => { cambia(e.target.value); disegnaTimesheet(); $(id).focus(); }; });
    $$('#tsPannello .tsOre, #tsPannello .tsNota').forEach((i) => {
      const giorno = Number(i.closest('tr').dataset.giorno);
      let buono = i.value;
      i.onchange = () => {
        const nota = i.classList.contains('tsNota'), v = nota ? i.value : T.leggiOre(i.value);
        if (v == null) return setTimeout(() => { if (!i.isConnected) return; i.value = buono; errore('Scrivi le ore di quel giorno, per esempio 2,5 oppure 2:30.', i); });
        const guaio = T.scrivi(stato, tsPersona, tsMese, giorno, nota ? { tipo: 'nota', progettoId: tsProgetto } : { tipo: i.dataset.tipo, progettoId: tsProgetto, wpId: i.dataset.wp }, v);
        if (guaio) return errore(guaio);
        if (!nota) i.value = v ? ore(v) : '';
        buono = i.value; if (!errore.salvataggio) chiudiErrore(); salva(); aggiornaTimesheet();
      };
      i.onkeydown = (e) => {
        const passo = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!passo) return;
        const riga = i.closest('tr'), altra = passo > 0 ? riga.nextElementSibling : riga.previousElementSibling; e.preventDefault();
        if (!altra) return i.blur();
        const x = altra.querySelectorAll('input')[[...riga.querySelectorAll('input')].indexOf(i)]; x.focus(); x.select();
      };
    });
    aggiornaTimesheet();
  }
  function intestazioneTimesheet(v) {
    const p = v.progetto, chi = v.persona;
    return [['Beneficiario', stato.azienda.nome], ['Progetto', p.acronimo && p.acronimo !== p.nome ? `${p.acronimo} - ${p.nome}` : p.nome], ['Codice progetto', p.codice], ['CUP', p.cup], ['Ente finanziatore', p.cliente],
      ['Persona', chi.nome], ['Ruolo', chi.ruolo], ['Contratto', [chi.rapporto, chi.partTime === 100 ? 'tempo pieno' : `part-time ${ore(chi.partTime)}%`].filter(Boolean).join(', ')], ['Mese', B.nomeMese(v.mese)]].filter(([, x]) => x);
  }
  const conversione = (v) => `Un giorno-equivalente vale ${ore(v.persona.oreGiorno)} ore. Il valore mensile non è arrotondato al mezzo giorno.`;
  function stampaTimesheet(v, errori) {
    const gravi = errori.filter((e) => e.tipo !== 'mese'); if (gravi.length) return errore(gravi[0].testo);
    const n = (x) => (x ? ore(x) : ''), t = v.totali, bozza = errori.length > 0;
    $('#foglio').innerHTML = `<div class="foglio-ore ${v.colonne.length > 5 ? 'largo' : ''}"><h1>Timesheet mensile${bozza ? ' - BOZZA, mese non concluso' : ''}</h1>
      <dl>${intestazioneTimesheet(v).map(([k, x]) => `<div><dt>${k}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>
      <table><thead><tr><th>Giorno</th>${v.colonne.map((c) => `<th class="num">${esc(c.nome)}</th>`).join('')}<th class="attivita">Attività svolta sul progetto</th><th class="num">Altri progetti</th><th class="num">Altre attività</th><th class="num">Assenze</th><th class="num">Totale</th></tr></thead>
      <tbody>${v.righe.map((r) => `<tr class="${r.libero ? 'libero' : ''}"><td>${r.giorno} ${r.settimana}</td>${r.ore.map((x) => `<td class="num">${n(x)}</td>`).join('')}<td class="attivita">${esc(r.nota)}</td><td class="num">${n(r.altriProgetti)}</td><td class="num">${n(r.altre)}</td><td class="num">${n(r.assenze)}</td><td class="num">${n(r.totale)}</td></tr>`).join('')}
      <tr class="totale"><td>Totale ore</td>${t.ore.map((x) => `<td class="num">${ore(x)}</td>`).join('')}<td class="attivita"></td>${['altriProgetti', 'altre', 'assenze', 'totale'].map((k) => `<td class="num">${ore(t[k])}</td>`).join('')}</tr></tbody></table>
      <div class="chiusura"><p><b>Ore sul progetto: ${ore(t.progetto)}</b> &nbsp; <b>Giorni-equivalenti: ${ore(v.giorniEq)}</b><br>${conversione(v)}</p>
      <div class="firme"><div>Firma di ${esc(v.persona.nome)}<span></span>Data</div><div>Firma del/la responsabile${v.progetto.responsabile ? `: ${esc(v.progetto.responsabile)}` : ''}<span></span>Data</div></div></div></div>`;
    // il titolo della pagina diventa il nome del PDF
    document.title = nomeTimesheet(v);
    window.addEventListener('afterprint', () => { document.title = TITOLO; $('#foglio').replaceChildren(); }, { once: true });
    window.print();
  }
  const nomeTimesheet = (v) => `Timesheet ${v.mese} - ${sigla(v.progetto)} - ${v.persona.nome}`.replace(/[\\/:*?"<>|]/g, ' ');
  function esportaTimesheet(v) {
    const X = window.XLSX, t = v.totali, z = (n) => n || null;
    const righe = [['Timesheet mensile'], ...intestazioneTimesheet(v), ['Controfirma', v.progetto.responsabile || ''], [],
      ['Giorno', '', ...v.colonne.map((c) => c.nome), 'Attività svolta sul progetto', 'Altri progetti', 'Altre attività', 'Assenze', 'Totale'],
      ...v.righe.map((r) => [dataIt(r.data), r.settimana, ...r.ore.map(z), r.nota, z(r.altriProgetti), z(r.altre), z(r.assenze), z(r.totale)]),
      ['Totale ore', '', ...t.ore, '', t.altriProgetti, t.altre, t.assenze, t.totale], [], ['Ore sul progetto', t.progetto], ['Giorni-equivalenti', v.giorniEq], [conversione(v)]];
    const ws = X.utils.aoa_to_sheet(righe); ws['!cols'] = [{ wch: 20 }, { wch: 12 }, ...v.colonne.map(() => ({ wch: 16 })), { wch: 50 }, ...Array(4).fill({ wch: 13 })];
    const fogli = X.utils.book_new(); X.utils.book_append_sheet(fogli, ws, P.nomiFogli([sigla(v.progetto)], [])[0]);
    X.writeFile(fogli, nomeTimesheet(v) + '.xlsx');
  }

  // ---------- cruscotti da condividere ----------
  function scegliCruscotto() {
    blocca('Quale cruscotto vuoi condividere?', `<p>L'app crea un file che si apre con un doppio clic. Chi lo riceve legge i numeri, ma non può cambiare i tuoi dati.</p>
      <ul class="elenco-copie">${Object.entries(K.TIPI).map(([id, x]) => `<li><div><b>${x.nome}</b><div class="tenue piccolo">${x.per}. ${x.spiega}</div></div><button class="pulsante" data-cruscotto="${id}" aria-label="Scegli ${x.nome}">Scegli</button></li>`).join('')}</ul>`,
    [['Indietro', chiudiSchermata]], { largo: true, dopo: () => $$('[data-cruscotto]').forEach((b) => (b.onclick = () => anteprima(b.dataset.cruscotto))) });
  }
  function anteprima(tipo, accorpa = true, annoScelto = anno) {
    const x = K.TIPI[tipo], conAnno = tipo !== 'pagamenti', pers = conAnno && K.haPersonale(stato, annoScelto);
    const pagina = K.crea(stato, tipo, { anno: annoScelto, accorpa });
    const anni = [...new Set([...C.anniPresenti(stato), annoScelto])].sort().reverse();
    blocca(x.nome, `<p>Controlla l'anteprima: chi riceve il file vede tutto quello che vedi qui.${conAnno ? ' Non ci sono i singoli movimenti.' : ' Ci sono i nomi di clienti e fornitori.'}</p>
      ${conAnno ? `<p><label>Anno <select id="kAnno">${anni.map((a) => `<option ${a === annoScelto ? 'selected' : ''}>${a}</option>`).join('')}</select></label></p>` : ''}
      ${pers ? `<p><label><input type="checkbox" id="kPers" ${accorpa ? 'checked' : ''}> Non mostrare quanto spendi per il personale</label><br><span class="tenue piccolo">Con la spunta, stipendi e contributi stanno in una riga sola insieme alle uscite minori.</span></p>` : ''}
      <iframe class="anteprima" id="kPagina" sandbox title="Anteprima: ${x.nome}"></iframe>`, [
      ['Salva il file', () => {
        scarica(new Blob([pagina.html], { type: 'text/html' }), pagina.file);
        blocca('File salvato', `<p>Lo trovi di solito nella cartella Download, con il nome <b>${esc(pagina.file)}</b>.</p>
          <p>Mandalo a chi deve vederlo, oppure mettilo in una cartella condivisa solo con quelle persone. Il file non ha password: chi lo riceve può aprirlo e inoltrarlo.</p>
          <p class="tenue">I numeri non si aggiornano da soli. Quando i dati cambiano, crea un file nuovo.</p>`, [['Torna al lavoro', chiudiSchermata], ['Condividi un altro cruscotto', scegliCruscotto]]);
      }],
      ['Indietro', scegliCruscotto]], { ampio: true, dopo: () => {
      $('#kPagina').srcdoc = pagina.html;
      if ($('#kAnno')) $('#kAnno').onchange = (e) => { anteprima(tipo, accorpa, e.target.value); $('#kAnno').focus(); };
      if ($('#kPers')) $('#kPers').onchange = (e) => { anteprima(tipo, e.target.checked, annoScelto); $('#kPers').focus(); };
    } });
  }

  // ---------- esportazione e backup ----------
  function disegnaDati() {
    $('#contenuto').innerHTML = `
      <div class="griglia g2">
        <div class="pannello"><h2>Esporta in Excel</h2><p class="tenue">Un file con i movimenti del ${anno} e il riepilogo per voce e per mese, da mandare al commercialista.</p>
          <button class="pulsante primario" id="dExcel">Scarica Excel ${anno}</button></div>
        <div class="pannello"><h2>Condividi un cruscotto</h2><p class="tenue">Una pagina da leggere, per chi deve vedere i numeri senza usare il gestionale: soci, direzione, amministrazione.</p>
          <button class="pulsante" id="dCruscotto">Scegli il cruscotto</button></div>
        ${cartella ? `<div class="pannello"><h2>Dove sono i dati</h2><p>Nella cartella <b>${esc(cartella.name)}</b>, nel file "${A.NOME_FILE}". L'app lo aggiorna a ogni modifica.</p>
          <div class="modulo"><button class="pulsante" id="dCartella">Cambia cartella</button><label class="pulsante">Apri un file<input type="file" id="dApri" accept=".json" class="file-nascosto"></label><button class="pulsante" id="dSalva">Scarica un backup</button></div></div>
        <div class="pannello" id="pannelloFuori"><h2>Copia fuori dal computer</h2>${fuori.cartella
    ? `<p id="statoFuori">${testoFuori()}</p><p class="tenue">L'app la aggiorna da sola mentre lavori.</p>
          <div class="modulo"><button class="pulsante" id="fProva">${fuori.problema === 'permesso' ? 'Riattiva le copie' : 'Fai una copia adesso'}</button><button class="pulsante" id="fScegli">Cambia posto</button><button class="pulsante" id="fPassword">${fuori.protezione ? 'Togli la password' : 'Proteggi con una password'}</button><button class="pulsante" id="fSmetti">Smetti</button></div>`
    : `<p class="tenue">${fuori.giaOnline ? 'Hai indicato che la cartella dei dati è già su un servizio online, come Google Drive. Ogni tanto controlla che sia acceso e aggiornato.' : 'Se il computer si rompe o viene rubato, perdi i dati e le copie che ci sono dentro. Scegli un secondo posto, come Google Drive o una chiavetta: l\'app ci mette una copia da sola.'}</p>
          <div class="modulo"><button class="pulsante ${fuori.giaOnline ? '' : 'primario'}" id="fScegli">Scegli un secondo posto</button></div>`}</div>
        <div class="pannello"><h2>Torna indietro</h2><p class="tenue">Hai cancellato o cambiato qualcosa per errore? Puoi riaprire i dati di un altro giorno. L'app conserva gli ultimi ${A.COPIE_GIORNALIERE} giorni di lavoro e l'ultimo di ogni mese.</p>
          <div class="modulo"><button class="pulsante" id="dCopie">Vedi le copie</button></div></div>`
    : `<div class="pannello"><h2>Backup</h2><p class="tenue">I dati stanno in questo browser. ${A.supportato() ? 'Scegli una cartella e l\'app li salverà lì da sola.' : 'Salva spesso un backup su file: serve anche per spostarli su un altro computer. Con Chrome o Edge l\'app può salvare da sola in una cartella.'}</p><p><b>${quandoBackup()}.</b></p>
          <div class="modulo">${A.supportato() ? '<button class="pulsante primario" id="dCartella">Scegli la cartella</button>' : ''}<button class="pulsante ${A.supportato() ? '' : 'primario'}" id="dSalva">Salva backup</button><label class="pulsante">Apri backup<input type="file" id="dApri" accept=".json" class="file-nascosto"></label></div></div>`}
      </div>
      <div class="pannello"><h2>${cartella ? 'Chiudi questo archivio' : 'Ricomincia da capo'}</h2><p class="tenue">${cartella ? `L'app dimentica i dati di ${esc(stato.azienda.nome)} e torna alla pagina iniziale. I file nella cartella restano dove sono: li riapri con "Apri la cartella dei dati".` : `Cancella dal browser tutti i dati di ${esc(stato.azienda.nome)}. Fai prima un backup.`}</p>
        <button class="pulsante pericolo" id="dCancella">${cartella ? 'Chiudi archivio' : 'Cancella tutto'}</button></div>`;
    if ($('#dCartella')) $('#dCartella').onclick = scegliCartella;
    $('#dExcel').onclick = esportaExcel;
    $('#dCruscotto').onclick = scegliCruscotto;
    if ($('#dCopie')) $('#dCopie').onclick = vediCopie;
    if ($('#fScegli')) $('#fScegli').onclick = guidaFuori;
    if ($('#fProva')) $('#fProva').onclick = riprovaFuori;
    if ($('#fPassword')) $('#fPassword').onclick = () => {
      if (!fuori.protezione) return mostraPassword(A.nuovaPassword(), cambiaProtezione, chiudiSchermata);
      if (confirm('Tolgo la password? Chi apre la cartella delle copie potrà leggere tutto.\n\nSe hai perso il foglio, toglila e poi premi "Proteggi con una password": ne avrai una nuova.')) cambiaProtezione(null);
    };
    if ($('#fSmetti')) $('#fSmetti').onclick = () => {
      if (!confirm('Smetto di fare copie fuori dal computer? Quelle già fatte restano dove sono.' + (fuori.protezione ? ' Conserva il foglio con la password: serve per riaprirle.' : ''))) return;
      clearTimeout(timerFuori); timerFuori = null; fuori = {}; salvaFuori(); disegna();
    };
    $('#dSalva').onclick = salvaBackup;
    $('#dApri').onchange = (e) => apriBackup(e.target.files[0]);
    $('#dCancella').onclick = async () => {
      if (cartella) {
        if (timerSalva || note.sporco) await salvaOra(); else await codaFile;
        if (blocco) return;
        if (note.sporco) return errore('Le ultime modifiche non sono ancora nel file: risolvi prima il problema segnalato in alto.');
        if (!confirm('Chiudo l\'archivio? I file nella cartella non si cancellano.')) return;
      } else if (!confirm('Cancello tutti i dati da questo browser? L\'operazione non si annulla.')) return;
      clearTimeout(timerSalva); timerSalva = null; await codaFile;
      try { await A.salvaBrowser({ principale: null, cartella: null, note: null, fuori: null }); } catch (e) { return errore('Non riesco a cancellare i dati dal browser.'); }
      clearTimeout(timerFuori); timerFuori = null; fuori = {};
      stato = null; cartella = null; note = {}; erroreFile = null; ultimoSalvataggio = null; annullabile = null; fattoAnnullabile = null; aperti.clear();
      importazione = null; moduloFattura = null; letturaBuste = null; moduloBusta = null; scheda = 'cruscotto'; disegna();
    };
  }
  function scarica(blob, nome) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function apriBackup(file) {
    if (!file) return;
    let s, testo;
    try { testo = await file.text(); } catch (e) { return errore('Non riesco a leggere questo file.'); }
    const b = A.busta(testo);
    if (b) return apriProtette([{ busta: b }], ([x]) => { chiudiSchermata(); sostituisciCon(x.stato, file); }, chiudiSchermata);
    try { const { rev, salvatoIl, ...dati } = A.interpreta(testo); s = dati; }
    catch (e) { return errore('Questo file non è un backup del mini gestionale.'); }
    return sostituisciCon(s, file);
  }
  async function sostituisciCon(s, file) {
    if (stato && !confirm(`Sostituisco i dati attuali con quelli del file?${cartella ? ` Quelli attuali finiranno in un file dentro "${A.CARTELLA_COPIE}".` : ''}`)) return;
    if (await ripristina(s, new Date(file.lastModified))) avviso('Dati aperti dal file.');
  }
  // sostituisce i dati con quelli di una copia, dopo aver messo da parte quelli di adesso
  async function ripristina(s, del) {
    if (stato && cartella) {
      try { await A.copiaDiSicurezza(cartella, JSON.stringify(stato), 'prima del ripristino'); }
      catch (e) { errore('Non riesco a mettere da parte i dati attuali: non ho cambiato niente.'); return false; }
    }
    blocco = null; usaStato(s);
    // il file appena aperto è già una copia di questi dati
    Object.assign(stato, { ultimoBackup: s.ultimoBackup || del.toISOString(), daSalvare: false, importatoDopoBackup: false, backupRimandato: null });
    salva(false);
    scheda = 'cruscotto'; disegna(); return true;
  }
  function esportaCassa(cassa) {
    const X = window.XLSX, fogli = X.utils.book_new();
    const ws = X.utils.json_to_sheet(C.elencoCassa(stato, cassa.id, anno).map((r) => ({
      Data: dataIt(r.data), Descrizione: r.descrizione, Voce: r.voce, 'Entrata €': r.entrata, 'Uscita €': r.uscita, 'Saldo €': r.saldo, Nota: r.nota })));
    ws['!cols'] = [{ wch: 11 }, { wch: 40 }, { wch: 44 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 30 }];
    Object.keys(ws).forEach((k) => { if (/^[DEF]\d+$/.test(k) && ws[k].t === 'n') ws[k].z = '#,##0.00'; });
    X.utils.book_append_sheet(fogli, ws, 'Cassa');
    X.writeFile(fogli, `${stato.azienda.nome} - ${cassa.nome} ${anno}.xlsx`);
  }
  function esportaExcel() {
    const X = window.XLSX;
    const conti = new Map(stato.conti.map((c) => [c.id, c.nome]));
    const voci = new Map(stato.voci.map((v) => [v.id, v]));
    const conBilancio = stato.voci.some((v) => v.cc);
    const movs = stato.movimenti.filter((m) => C.dataContabile(m).startsWith(anno)).sort((a, b) => C.dataContabile(a).localeCompare(C.dataContabile(b)));
    const fogli = X.utils.book_new();
    const perMov = F.fatturaDelMovimento(stato);
    // un movimento diviso occupa una riga per voce: la somma della colonna Importo resta giusta
    const righe = movs.flatMap((m) => C.quote(m).map((q, i, tutte) => {
      const v = voci.get(q.voceId), su = v && v.madre ? voci.get(v.madre) : v;
      const fa = perMov.get(m.id);
      return { Data: dataIt(C.dataContabile(m)), 'Data spesa': m.dataCassa ? dataIt(m.data) : '', Conto: conti.get(m.contoId), Descrizione: m.descrizione, Importo: q.importo, Codice: v ? v.codice : '', Voce: su ? su.nome : 'DA CLASSIFICARE', Sottovoce: v && v.madre ? v.nome : '', ...(conBilancio ? { Bilancio: v ? C.bilancio(stato, v) : '' } : {}), Tipo: v ? v.tipo : '', Nota: [m.nota, q.nota].filter(Boolean).join(' - '), Diviso: tutte.length > 1 ? `parte ${i + 1} di ${tutte.length}` : '', Fattura: fa ? `${fa.numero} - ${fa.controparte}` : '', ...(stato.usaProgetti ? { Progetto: ((P.quote(m, fa)[i] && P.trova(stato, P.quote(m, fa)[i].progettoId)) || { nome: '' }).nome } : {}) };
    }));
    const ws1 = X.utils.json_to_sheet(righe); ws1['!cols'] = [{ wch: 11 }, { wch: 11 }, { wch: 16 }, { wch: 70 }, { wch: 12 }, { wch: 8 }, { wch: 40 }, { wch: 30 }, { wch: 10 }, { wch: 20 }];
    const rep = C.riepilogoAnno(stato, anno);
    const riep = [];
    ['entrata', 'uscita'].forEach((tipo) => {
      riep.push({ Gruppo: tipo === 'entrata' ? 'ENTRATE' : 'USCITE' });
      rep.righe.filter((r) => r.voce.tipo === tipo).forEach((r) => {
        const o = { Gruppo: r.voce.gruppo, Codice: r.voce.codice, Voce: r.voce.nome };
        MESI.forEach((m, i) => (o[m] = r.mesi[i])); o.Anno = r.totale; riep.push(o);
      });
    });
    riep.push({}, { Gruppo: 'Entrate totali', Anno: rep.totali.entrateTotali }, { Gruppo: 'Uscite totali', Anno: rep.totali.usciteTotali }, { Gruppo: 'Risultato di cassa', Anno: rep.totali.risultato });
    if (rep.daClassificare) riep.push({ Gruppo: `Attenzione: ${rep.daClassificare} movimenti da classificare` });
    const ws2 = X.utils.json_to_sheet(riep); ws2['!cols'] = [{ wch: 36 }, { wch: 8 }, { wch: 40 }];
    const saldi = C.saldi(stato, anno + '-12-31').map((x) => ({ Conto: x.conto.nome, ['Saldo al 31/12/' + anno]: x.saldo }));
    X.utils.book_append_sheet(fogli, ws2, 'Riepilogo');
    // foglio a parte: nel riepilogo le sottovoci si sommerebbero alla loro voce
    if (rep.righe.some((r) => r.sotto.length)) {
      const dett = rep.righe.flatMap((r) => (r.sotto.length ? r.sotto : [r]).map((x) => {
        const o = { Tipo: r.voce.tipo, Codice: x.voce.codice, Voce: r.voce.nome, Sottovoce: x.voce.madre ? x.voce.nome : r.sotto.length ? 'Senza sottovoce' : '', ...(conBilancio ? { Bilancio: C.bilancio(stato, x.voce) } : {}) };
        MESI.forEach((m, i) => (o[m] = x.mesi[i])); o.Anno = x.totale; return o;
      }));
      const ws5 = X.utils.json_to_sheet(dett); ws5['!cols'] = [{ wch: 9 }, { wch: 8 }, { wch: 40 }, { wch: 34 }];
      X.utils.book_append_sheet(fogli, ws5, 'Sottovoci');
    }
    X.utils.book_append_sheet(fogli, ws1, 'Movimenti');
    X.utils.book_append_sheet(fogli, X.utils.json_to_sheet(saldi), 'Saldi');
    // fatture dell'anno, più quelle degli anni prima ancora da saldare
    const oggi = S.dataLocale();
    const fatt = (stato.fatture || []).map((f) => ({ f, p: F.statoPagamento(stato, f, oggi) }))
      .filter(({ f, p }) => f.data.startsWith(anno) || (p.stato !== 'saldata' && f.data.slice(0, 4) < anno)).sort((a, b) => a.f.data.localeCompare(b.f.data));
    if (fatt.length) {
      const ws4 = X.utils.json_to_sheet(fatt.map(({ f, p }) => { const v = voci.get(f.voceId); return {
        Tipo: f.notula ? nomeTipo(f) : (F.NOTE_CREDITO.includes(f.tipoDoc) ? 'Nota di credito ' : '') + f.direzione, Data: dataIt(f.data), Numero: f.numero, Controparte: f.controparte, 'P. IVA / C.F.': f.idFiscale,
        Imponibile: f.imponibile, IVA: f.iva, Totale: f.totale, Ritenuta: f.ritenuta, 'Da saldare': f.daPagare, Saldato: p.saldato, Storno: p.storno || 0, Resta: p.stato === 'saldata' ? 0 : p.residuo, 'Pagato in più': p.inPiu || 0,
        Scadenza: dataIt(f.scadenza), Stato: p.storna ? `storno della ${p.storna.numero}` : p.scaduta ? 'scaduta' : STATI_F[p.stato][0], 'Saldata il': p.stato === 'saldata' ? dataIt(p.data) : '', Voce: v ? C.nomeVoce(stato, v) : '', File: f.file, Nota: f.nota }; }));
      ws4['!cols'] = [{ wch: 22 }, { wch: 11 }, { wch: 14 }, { wch: 34 }, { wch: 14 }, ...Array(9).fill({ wch: 11 }), { wch: 11 }, { wch: 10 }, { wch: 11 }, { wch: 34 }, { wch: 30 }, { wch: 24 }];
      X.utils.book_append_sheet(fogli, ws4, 'Fatture');
    }
    const rit = ['ricevuta', 'emessa'].flatMap((d) => R.righe(stato, d).filter((r) => r.mese.startsWith(anno)));
    if (rit.length) {
      const ws6 = X.utils.json_to_sheet(rit.map((r) => ({ Ritenuta: r.f.direzione === 'emessa' ? 'subita' : 'da versare', 'Pagata il': dataIt(r.data), 'Da versare entro': r.f.direzione === 'emessa' ? '' : dataIt(R.scadenzaDi(r.mese)), Controparte: r.f.controparte, 'P. IVA / C.F.': r.f.idFiscale,
        Tipo: r.f.notula ? (R.TIPI[r.f.notula] || R.TIPI.occasionale).nome : 'Fattura', Numero: r.f.numero, Compenso: r.compenso, 'Ritenuta €': r.ritenuta })));
      ws6['!cols'] = [{ wch: 11 }, { wch: 11 }, { wch: 16 }, { wch: 34 }, { wch: 18 }, { wch: 34 }, { wch: 12 }, { wch: 11 }, { wch: 11 }];
      X.utils.book_append_sheet(fogli, ws6, 'Ritenute');
    }
    const ci = I.conto(stato, anno);
    if (ci && ci.righe.some((x) => x.righe.length)) {
      const ws7 = X.utils.json_to_sheet(ci.righe.map((x) => ({ Periodo: x.nome, 'IVA vendite': x.debito, 'IVA acquisti': x.credito, 'Credito prima': x.precedente, Acconto: x.acconto, Interessi: x.interessi, 'Da versare': x.dovuto, 'A credito': x.aCredito, Entro: dataIt(x.scadenza), Versato: x.versato })));
      ws7['!cols'] = [{ wch: 24 }, ...Array(9).fill({ wch: 13 })];
      X.utils.book_append_sheet(fogli, ws7, 'IVA');
    }
    X.writeFile(fogli, `${stato.azienda.nome} - movimenti ${anno}.xlsx`);
  }

  // ---------- avvio ----------
  async function avvio() {
    const ricarica = ['Riprova', () => location.reload()];
    if (!(await A.unicaScheda())) return blocca('Il gestionale è già aperto', '<p>È aperto in un\'altra scheda o finestra di questo browser. Continua lì, oppure chiudila e premi "Riprova".</p><p class="tenue">Due schede insieme si cancellerebbero il lavoro a vicenda.</p>', [ricarica]);
    let d;
    try { d = await A.caricaBrowser(); }
    catch (e) { return blocca('Non riesco a leggere i dati nel browser', '<p>I dati potrebbero esserci ancora. Chiudi il browser, riaprilo e premi "Riprova".</p>', [ricarica]); }
    stato = d.stato; cartella = d.cartella; note = d.note; fuori = d.fuori;
    if (LB) await LB.avvio({ avviso, errore, ridisegna: disegna, cartelleConti: () => [cartella, fuori.cartella].filter(Boolean) }).catch(() => {});
    if (cartella) return riapriCartella(false);
    if (stato) usaStato(stato);
    disegna();
    // chiede al browser di non cancellare da solo la copia di lavoro
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  avvio();
})();
