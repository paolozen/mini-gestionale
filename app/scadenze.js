/* Mini gestionale - adempimenti operativi e fiscali. Logica senza interfaccia, usata anche dal collaudo.
   Le date fiscali sono quelle ordinarie, spostate al primo giorno lavorativo. Non comprendono proroghe.
   Ultima verifica delle scadenze: 20 dicembre 2026. */
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.Core;

  // ---------- date (testo AAAA-MM-GG) ----------
  const due = (n) => String(n).padStart(2, '0');
  const iso = (a, m, g) => `${a}-${due(m)}-${due(g)}`;
  const fineMese = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
  const giornoMese = (a, m, g) => iso(a, m, Math.min(g, fineMese(a, m)));
  const piuGiorni = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const giorniTra = (da, a) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(da + 'T00:00:00Z')) / 86400000);
  const piuMesi = (mese, n) => { const [a, m] = mese.split('-').map(Number); const t = a * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${due((t % 12) + 1)}`; };
  const dataLocale = (d = new Date()) => iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
  function pasquetta(a) {
    const b = a % 19, c = Math.floor(a / 100), d = a % 100, e = Math.floor(c / 4), f = c % 4;
    const g = Math.floor((8 * c + 13) / 25), h = (19 * b + c - e - g + 15) % 30, i = Math.floor(d / 4), k = d % 4;
    const l = (32 + 2 * f + 2 * i - h - k) % 7, m = Math.floor((b + 11 * h + 22 * l) / 451), x = h + l - 7 * m + 114;
    return piuGiorni(iso(a, Math.floor(x / 31), (x % 31) + 1), 1);
  }
  const FESTE = ['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08', '12-25', '12-26'];
  function lavorativo(d) {
    const g = new Date(d + 'T00:00:00Z').getUTCDay(), a = Number(d.slice(0, 4));
    const sanFrancesco = a >= 2026 && d.slice(5) === '10-04';
    return g !== 0 && g !== 6 && !FESTE.includes(d.slice(5)) && !sanFrancesco && d !== pasquetta(a);
  }
  function primoLavorativo(d) { while (!lavorativo(d)) d = piuGiorni(d, 1); return d; }

  // ---------- scadenze fiscali ----------
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const ogniMese = (cosa) => (a) => MESI.map((_, i) => [i === 7 ? iso(a, 8, 20) : iso(a, i + 1, 16), `${cosa} di ${MESI[(i + 11) % 12]}${i ? '' : ' ' + (a - 1)}`]);
  const ogniAnno = (m, g, testo) => (a) => [[giornoMese(a, m, g), testo ? testo(a) : '']];
  const FISCALI = [
    { id: 'ritenute', nome: 'F24: ritenute e contributi', spiega: 'Se hai dipendenti o paghi professionisti con ritenuta. Il 16 di ogni mese, ad agosto il 20.', date: ogniMese('Compensi e stipendi pagati nel mese') },
    { id: 'ivaMensile', nome: 'F24: IVA mensile', spiega: 'Il 16 di ogni mese, ad agosto il 20.', date: ogniMese('IVA') },
    { id: 'ivaTrimestrale', nome: 'F24: IVA trimestrale', spiega: '16 marzo, 16 maggio, 20 agosto, 16 novembre. Con il regime 398 il quarto trimestre può avere una data diversa: chiedi al commercialista.', date: (a) => [[iso(a, 3, 16), `Quarto trimestre ${a - 1}, o saldo annuale`], [iso(a, 5, 16), 'Primo trimestre'], [iso(a, 8, 20), 'Secondo trimestre'], [iso(a, 11, 16), 'Terzo trimestre']] },
    { id: 'accontoIva', nome: 'F24: acconto IVA', spiega: '27 dicembre.', date: ogniAnno(12, 27) },
    { id: 'lipe', nome: 'Liquidazioni IVA periodiche (LIPE)', spiega: 'Invio trimestrale: fine febbraio, 31 maggio, 30 settembre, 30 novembre.', date: (a) => [[giornoMese(a, 2, 31), `Quarto trimestre ${a - 1}`], [iso(a, 5, 31), 'Primo trimestre'], [iso(a, 9, 30), 'Secondo trimestre'], [iso(a, 11, 30), 'Terzo trimestre']] },
    { id: 'dichIva', nome: 'Dichiarazione IVA annuale', spiega: '30 aprile.', date: ogniAnno(4, 30, (a) => `Anno ${a - 1}`) },
    { id: 'cu', nome: 'Certificazione Unica', spiega: '16 marzo. Per i soli compensi di lavoro autonomo abituale l\'invio può arrivare al 30 aprile.', date: ogniAnno(3, 16, (a) => `Compensi pagati nel ${a - 1}`) },
    { id: 'm770', nome: 'Modello 770', spiega: '31 ottobre.', date: ogniAnno(10, 31, (a) => `Ritenute del ${a - 1}`) },
    { id: 'imposte', nome: 'F24: imposte sui redditi', spiega: 'Saldo e primo acconto il 30 giugno, secondo acconto il 30 novembre.', date: (a) => [[iso(a, 6, 30), `Saldo ${a - 1} e primo acconto ${a}`], [iso(a, 11, 30), `Secondo acconto ${a}`]] },
    { id: 'redditi', nome: 'Dichiarazione dei redditi e IRAP', spiega: '31 ottobre, per chi chiude l\'esercizio il 31 dicembre.', date: ogniAnno(10, 31, (a) => `Anno ${a - 1}`) },
    { id: 'imu', nome: 'F24: IMU', spiega: 'Se hai immobili. 16 giugno e 16 dicembre.', date: (a) => [[iso(a, 6, 16), 'Acconto'], [iso(a, 12, 16), 'Saldo']] },
    { id: 'bilancio', solo: 'impresa', nome: 'Approvazione del bilancio', spiega: 'Società di capitali: 120 giorni dalla chiusura dell\'esercizio. Poi hai 30 giorni per il deposito.', fissa: true, date: (a) => [[piuGiorni(iso(a - 1, 12, 31), 120), `Bilancio ${a - 1}`]] },
    { id: 'camerale', solo: 'impresa', nome: 'Diritto annuale della Camera di commercio', spiega: 'Con il saldo delle imposte, il 30 giugno.', date: ogniAnno(6, 30) },
    { id: 'runts', solo: 'ets', nome: 'Deposito del bilancio al RUNTS', spiega: '180 giorni dalla chiusura dell\'esercizio, per chi chiude il 31 dicembre.', date: (a) => [[piuGiorni(iso(a - 1, 12, 31), 180), `Bilancio o rendiconto ${a - 1}`]] },
  ];
  const modello = (stato) => (stato.voci.some((v) => v.codice === 'E-A1') ? 'ets' : stato.voci.some((v) => v.codice === 'R1') ? 'impresa' : '');
  const fiscaliPer = (stato) => { const m = modello(stato); return FISCALI.filter((f) => !f.solo || !m || f.solo === m); };

  // ---------- dati salvati ----------
  function dati(stato) {
    const d = stato.adempimenti || (stato.adempimenti = {});
    d.fiscali = d.fiscali || {}; // id -> giorno da cui l'app la segue
    d.propri = d.propri || []; // adempimenti aggiunti a mano
    d.fatti = d.fatti || {}; // "id|data" -> { quando, nome, dettaglio }
    d.coperti = d.coperti || {}; // conto -> ultimo mese dichiarato completo
    return d;
  }
  function scegliFiscali(stato, ids, oggi = dataLocale()) {
    const d = dati(stato), nuovi = {};
    ids.forEach((id) => (nuovi[id] = d.fiscali[id] || oggi));
    d.fiscali = nuovi; d.scelte = true;
  }
  const PASSO = { mensile: 1, trimestrale: 3, annuale: 12 };
  function aggiungiProprio(stato, { nome, tipo, data, ripeti }) {
    const p = { id: C.uid(), nome, tipo: tipo === 'fiscale' ? 'fiscale' : 'operativo', data, ripeti: PASSO[ripeti] ? ripeti : '' };
    dati(stato).propri.push(p); return p;
  }
  function dateProprio(p, fino) {
    if (!PASSO[p.ripeti]) return [p.data];
    const out = [], giorno = Number(p.data.slice(8));
    for (let n = 0; n < 600; n++) {
      const [a, m] = piuMesi(p.data.slice(0, 7), n * PASSO[p.ripeti]).split('-').map(Number), d = giornoMese(a, m, giorno);
      if (d > fino) break;
      out.push(d);
    }
    return out;
  }

  // ---------- adempimenti operativi ricavati dai dati ----------
  const GIORNO_IMPORTA = 5;
  const nomeMese = (mese) => `${MESI[Number(mese.slice(5)) - 1]} ${mese.slice(0, 4)}`;
  function operativi(stato, oggi) {
    const out = [], d = dati(stato), conto = (id) => stato.importazioni.filter((i) => i.contoId === id).map((i) => dataLocale(new Date(i.quando))).sort().pop();
    stato.conti.filter((c) => c.tipo !== 'cassa').forEach((c) => {
      const ultimo = stato.movimenti.reduce((x, m) => (m.contoId === c.id && m.data > x ? m.data : x), '');
      const fatta = conto(c.id);
      let manca = ultimo ? ultimo.slice(0, 7) : (c.dataSaldoIniziale || oggi).slice(0, 7);
      // se il file è stato caricato a mese finito, quel mese è completo
      if (ultimo && fatta && fatta.slice(0, 7) > manca) manca = piuMesi(manca, 1);
      if (d.coperti[c.id] && d.coperti[c.id] >= manca) manca = piuMesi(d.coperti[c.id], 1);
      const finito = piuMesi(oggi.slice(0, 7), -1);
      out.push({
        id: 'importa-' + c.id, tipo: 'operativo', scheda: 'importa', azione: 'Importa', contoId: c.id,
        nome: `Importa i movimenti di ${c.nome}`, data: piuMesi(manca, 1) + '-' + due(GIORNO_IMPORTA),
        dettaglio: manca < finito ? `Mesi: ${nomeMese(manca)} - ${nomeMese(finito)}` : `Mese di ${nomeMese(manca)}`,
        coperto: manca <= finito ? finito : null, pronto: manca <= finito,
      });
    });
    const ultima = stato.importazioni.map((i) => dataLocale(new Date(i.quando))).sort().pop() || oggi;
    const daFare = stato.movimenti.filter((m) => !m.voceId).length;
    if (daFare) out.push({ id: 'classifica', tipo: 'operativo', scheda: 'classifica', azione: 'Classifica', nome: daFare === 1 ? 'Classifica 1 movimento' : `Classifica ${daFare} movimenti`, dettaglio: 'Scegli una voce per ogni gruppo', data: piuGiorni(ultima, 7), pronto: true });
    stato.conti.filter((c) => (c.tipo === 'banca' || c.tipo === 'pagamenti') && stato.movimenti.some((m) => m.contoId === c.id)).forEach((c) => {
      const ver = c.verifiche && c.verifiche[c.verifiche.length - 1];
      const voce = { id: 'verifica-' + c.id, tipo: 'operativo', scheda: 'conti', azione: 'Verifica', nome: `Verifica il saldo di ${c.nome}` };
      if (!ver) out.push({ ...voce, dettaglio: 'Non hai ancora confrontato il saldo con l\'estratto', data: piuGiorni(ultima, 7), pronto: true });
      else if (!stato.movimenti.length || C.round2(C.saldi(stato, ver.data).find((x) => x.conto.id === c.id).saldo - ver.saldo) !== 0) out.push({ ...voce, nome: `Il saldo di ${c.nome} non torna`, dettaglio: 'Cerca movimenti mancanti o un saldo iniziale sbagliato', data: piuGiorni(ultima, 7), pronto: true });
      else {
        const [a, m] = ver.data.split('-').map(Number);
        let t = iso(a, Math.ceil(m / 3) * 3, fineMese(a, Math.ceil(m / 3) * 3));
        if (t <= ver.data) { const [b, n] = piuMesi(t.slice(0, 7), 3).split('-').map(Number); t = iso(b, n, fineMese(b, n)); }
        out.push({ ...voce, dettaglio: `Saldo al ${t.slice(8)}/${t.slice(5, 7)}/${t.slice(0, 4)}`, data: piuGiorni(t, 15), pronto: t <= oggi });
      }
    });
    if (stato.movimenti.length && (!stato.ultimoBackup || stato.importatoDopoBackup)) out.push({ id: 'backup', tipo: 'operativo', scheda: 'dati', azione: 'Backup', nome: 'Salva un backup', dettaglio: stato.ultimoBackup ? 'Hai importato movimenti dopo l\'ultimo' : 'Non ne hai ancora uno', data: ultima, pronto: true });
    else if (stato.movimenti.length && stato.daSalvare) { const data = piuGiorni(dataLocale(new Date(stato.ultimoBackup)), 7); out.push({ id: 'backup', tipo: 'operativo', scheda: 'dati', azione: 'Backup', nome: 'Salva un backup', dettaglio: 'Hai fatto modifiche dopo l\'ultimo', data, pronto: data <= oggi }); }
    return out.map((x) => ({ ...x, compito: true }));
  }

  // ---------- fatture da pagare e da incassare ----------
  /* Le scadute di ciascuna direzione stanno in una riga sola; quelle in arrivo hanno una riga ciascuna.
     Contano solo le fatture con una scadenza: è la stessa regola della scheda Fatture. */
  const modFatture = () => root.Fatture || (typeof module !== 'undefined' && module.exports ? require('./fatture.js') : null);
  const soldi = (n) => n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }) + ' €';
  const dataIt = (d) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const nomeDoc = (f) => `la ${f.notula ? 'notula' : 'fattura'} ${f.numero ? f.numero + ' ' : ''}di ${f.controparte}`;
  /* Quante ritenute risultano dai pagamenti del mese prima, da aggiungere alla scadenza dell'F24. */
  function ritenuteDelMese(stato, data) {
    const R = root.Ritenute || (typeof module !== 'undefined' && module.exports ? require('./ritenute.js') : null);
    const x = R && (stato.fatture || []).length && R.daVersare(stato).find((y) => y.mese === piuMesi(data.slice(0, 7), -1));
    return x && x.resta > 0 ? `. Da fatture e notule: ${soldi(x.resta)}` : '';
  }
  /* Lo stesso per l'IVA, se la periodicità scelta nel conto IVA è quella della scadenza. */
  function ivaDelPeriodo(stato, tipo, data) {
    const I = root.Iva || (typeof module !== 'undefined' && module.exports ? require('./iva.js') : null);
    if (!I || I.scelte(stato).periodo !== tipo) return '';
    const x = [Number(data.slice(0, 4)), data.slice(0, 4) - 1].flatMap((a) => I.conto(stato, String(a)).righe).find((r) => r.scadenza === primoLavorativo(data));
    return x && x.resta > 0 ? `. Stima dalle fatture: ${soldi(x.resta)}` : '';
  }
  const ANNOTA = { ritenute: ritenuteDelMese, ivaMensile: (s, d) => ivaDelPeriodo(s, 'mensile', d), ivaTrimestrale: (s, d) => ivaDelPeriodo(s, 'trimestrale', d) };
  function fattureInScadenza(stato, oggi, fino) {
    const F = modFatture(); if (!F || !(stato.fatture || []).length) return [];
    const out = [];
    [['ricevuta', 'Paga', 'pagare'], ['emessa', 'Incassa', 'incassare']].forEach(([dir, verbo, inf]) => {
      const aperte = stato.fatture.filter((f) => f.direzione === dir && f.scadenza)
        .map((f) => ({ f, p: F.statoPagamento(stato, f, oggi) })).filter((x) => x.p.stato !== 'saldata');
      const scadute = aperte.filter((x) => x.f.scadenza < oggi).sort((a, b) => a.f.scadenza.localeCompare(b.f.scadenza));
      if (scadute.length) {
        const tot = scadute.reduce((t, x) => t + x.p.residuo, 0);
        out.push({
          id: 'fatture-scadute-' + dir, tipo: 'operativo', fattura: true, scheda: 'fatture', azione: 'Apri', filtroFatture: { direzione: dir, stato: 'scadute' },
          nome: scadute.length === 1 ? `${verbo} ${nomeDoc(scadute[0].f)}` : `${verbo} ${scadute.length} fatture scadute`,
          dettaglio: `${soldi(Math.round(tot * 100) / 100)} da ${inf}${scadute.length > 1 ? `, la prima scaduta il ${dataIt(scadute[0].f.scadenza)}` : ''}`,
          data: scadute[0].f.scadenza,
        });
      }
      aperte.filter((x) => x.f.scadenza >= oggi && x.f.scadenza <= fino).forEach(({ f, p }) => out.push({
        id: 'fattura-' + f.id, tipo: 'operativo', fattura: true, scheda: 'fatture', azione: 'Apri', filtroFatture: { direzione: dir, stato: 'aperte', testo: f.numero || f.controparte },
        nome: `${verbo} ${nomeDoc(f)}`, dettaglio: `${soldi(p.residuo)} da ${inf}`, data: f.scadenza,
      }));
    });
    return out;
  }

  // ---------- elenco ----------
  /* Livello per il colore e testo per chi i colori non li distingue. */
  function urgenza(data, oggi) {
    const n = giorniTra(oggi, data);
    if (n < 0) return { livello: 'scaduto', giorni: n, testo: n === -1 ? 'Scaduto ieri' : `Scaduto da ${-n} giorni` };
    if (n === 0) return { livello: 'vicino', giorni: n, testo: 'Scade oggi' };
    if (n === 1) return { livello: 'vicino', giorni: n, testo: 'Scade domani' };
    return { livello: n <= 7 ? 'vicino' : n <= 30 ? 'avvicina' : 'lontano', giorni: n, testo: `Fra ${n} giorni` };
  }
  /* copie: { nome, dettaglio, azione } se c'è da sistemare la copia fuori dal computer (lo sa solo il browser, non i dati).
     Restano in elenco gli scaduti non segnati come fatti e quelli in arrivo entro "giorni". */
  function adempimenti(stato, oggi = dataLocale(), giorni = 60, copie = null) {
    const d = dati(stato), fino = piuGiorni(oggi, giorni), out = operativi(stato, oggi).concat(copie && stato.movimenti.length ? [{ id: 'copie', tipo: 'operativo', compito: true, pronto: true, data: oggi, scheda: 'dati', ...copie }] : [], fattureInScadenza(stato, oggi, fino));
    const metti = (x) => { const chiave = x.id + '|' + x.data; if (!d.fatti[chiave]) out.push({ ...x, chiave }); };
    fiscaliPer(stato).filter((f) => d.fiscali[f.id]).forEach((f) => {
      const dal = d.fiscali[f.id];
      for (let a = Number(dal.slice(0, 4)); a <= Number(fino.slice(0, 4)); a++) {
        f.date(a).forEach(([data, dettaglio]) => {
          const x = f.fissa ? data : primoLavorativo(data);
          if (x >= dal && x <= fino) metti({ id: f.id, tipo: 'fiscale', nome: f.nome, dettaglio: dettaglio + (ANNOTA[f.id] ? ANNOTA[f.id](stato, data) : ''), data: x });
        });
      }
    });
    d.propri.forEach((p) => dateProprio(p, fino).filter((x) => x <= fino).forEach((data) => metti({ id: p.id, tipo: p.tipo, nome: p.nome, dettaglio: '', data, proprio: true })));
    return out.filter((x) => x.data <= fino).map((x) => ({ ...x, ...urgenza(x.data, oggi) })).sort((a, b) => a.data.localeCompare(b.data) || a.nome.localeCompare(b.nome));
  }
  /* I compiti ricavati dai dati non hanno una vera scadenza: la loro data serve solo a decidere quando mostrarli.
     Nell'interfaccia stanno a parte, senza data, e solo quando si possono già fare. */
  const ORDINE = ['copie', 'importa', 'classifica', 'verifica', 'backup'];
  function separa(elenco) {
    const posto = (x) => ORDINE.indexOf(x.id.split('-')[0]);
    return { compiti: elenco.filter((x) => x.compito && x.pronto).sort((a, b) => posto(a) - posto(b)), scadenze: elenco.filter((x) => !x.compito) };
  }
  function segnaFatto(stato, x, adesso = new Date()) {
    const d = dati(stato);
    if (x.coperto) { const prima = d.coperti[x.contoId] || null; d.coperti[x.contoId] = x.coperto; return { contoId: x.contoId, prima, nome: x.nome }; }
    d.fatti[x.chiave] = { quando: adesso.toISOString(), nome: x.nome, dettaglio: x.dettaglio };
    return { chiave: x.chiave, nome: x.nome };
  }
  function annullaFatto(stato, a) {
    const d = dati(stato);
    if (a.chiave) delete d.fatti[a.chiave];
    else if (a.prima) d.coperti[a.contoId] = a.prima;
    else delete d.coperti[a.contoId];
  }

  const Scadenze = { FISCALI, fiscaliPer, dati, scegliFiscali, aggiungiProprio, adempimenti, separa, segnaFatto, annullaFatto, urgenza, primoLavorativo, pasquetta, dataLocale };
  if (typeof module !== 'undefined' && module.exports) module.exports = Scadenze;
  else root.Scadenze = Scadenze;
})(typeof window !== 'undefined' ? window : globalThis);
