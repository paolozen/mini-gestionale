/* Mini gestionale - notule e conto delle ritenute d'acconto, senza interfaccia.
   Una notula è una fattura ricevuta senza IVA, con in più "notula" (il tipo) ed eventualmente "bollo".
   La ritenuta nasce quando si paga: il mese lo decide il movimento abbinato, non la data del documento.
   Percentuali e casi da far controllare a un commercialista. Ultima verifica: 30 dicembre 2026, su fonti divulgative. */
(function (root) {
  'use strict';
  const nodo = typeof module !== 'undefined' && module.exports;
  const C = nodo ? require('./core.js') : root.Core, F = nodo ? require('./fatture.js') : root.Fatture, S = nodo ? require('./scadenze.js') : root.Scadenze;
  const { round2, norm } = C;

  // ---------- notule ----------
  const ALIQUOTA = 0.2;
  // base: parte del compenso su cui si calcola la ritenuta
  const TIPI = {
    occasionale: { nome: 'Prestazione occasionale', base: 1, categoria: 'occasionali', spiega: '20% su tutto il compenso' },
    autore: { nome: 'Diritto d\'autore, dai 35 anni in su', base: 0.75, categoria: 'autore', spiega: '20% sul 75% del compenso' },
    autoreGiovane: { nome: 'Diritto d\'autore, sotto i 35 anni', base: 0.6, categoria: 'autore', spiega: '20% sul 60% del compenso' },
    esente: { nome: 'Altro compenso senza ritenuta', base: 0, categoria: 'occasionali', spiega: 'nessuna ritenuta' },
  };
  const ritenutaDi = (tipo, compenso) => round2((Number(compenso) || 0) * (TIPI[tipo] || TIPI.occasionale).base * ALIQUOTA);
  /* Dati pronti per Fatture.nuovaFattura. La ritenuta si può scrivere a mano; il bollo si paga a chi ha emesso la notula, senza ritenuta. */
  function datiNotula({ tipo, compenso, bollo, ritenuta, ...altri }) {
    const c = round2(Number(compenso) || 0), b = round2(Number(bollo) || 0);
    return { ...altri, direzione: 'ricevuta', tipoDoc: 'TD01', notula: TIPI[tipo] ? tipo : 'occasionale', bollo: b, totale: round2(c + b), iva: 0, ritenuta: ritenuta == null ? ritenutaDi(tipo, c) : round2(ritenuta) };
  }
  const compensoDi = (f) => round2(f.totale - (f.bollo || 0));

  // ---------- voci dedicate ----------
  const VOCI = {
    occasionali: { nome: 'Prestazioni occasionali', cerca: /occasional/, madri: ['C2', 'U-A4'] },
    autore: { nome: 'Diritti d\'autore', cerca: /diritt[oi] d.autore/, madri: ['C2', 'U-A2'] },
  };
  const vocePer = (stato, tipo) => { const x = VOCI[(TIPI[tipo] || TIPI.occasionale).categoria]; return stato.voci.find((v) => v.tipo === 'uscita' && x.cerca.test(norm(v.nome))) || null; };
  const nomeVocePer = (tipo) => VOCI[(TIPI[tipo] || TIPI.occasionale).categoria].nome;
  /* La voce della notula; se manca la crea sotto i servizi, o tra le uscite se chi usa l'app ha voci tutte sue. */
  function creaVocePer(stato, tipo) {
    const gia = vocePer(stato, tipo); if (gia) return gia;
    const x = VOCI[(TIPI[tipo] || TIPI.occasionale).categoria];
    const madre = stato.voci.find((v) => !v.madre && v.tipo === 'uscita' && x.madri.includes(v.codice));
    if (madre) return C.aggiungiSottovoce(stato, madre.id, x.nome);
    const nuova = { id: C.uid(), codice: '', nome: x.nome, tipo: 'uscita', gruppo: 'Altre voci' };
    stato.voci.push(nuova); return nuova;
  }

  // ---------- conto delle ritenute ----------
  const CATEGORIE = { occasionali: 'Occasionali', autore: 'Diritto d\'autore', professionisti: 'Professionisti' };
  const categoriaDi = (f) => (f.notula ? (TIPI[f.notula] || TIPI.occasionale).categoria : 'professionisti');
  const segno = (f) => (F.NOTE_CREDITO.includes(f.tipoDoc) ? -1 : 1);
  // i contributi trattenuti in fattura (Enasarco e simili) non sono ritenute d'acconto
  const fiscale = (f) => Math.max(0, round2(f.ritenuta - (f.contributiTrattenuti || 0)));
  /* Una riga per ogni pagamento abbinato. Con un pagamento a rate la ritenuta si divide in proporzione, e l'ultima rata prende il resto. */
  function righe(stato, direzione) {
    const movimenti = new Map(stato.movimenti.map((m) => [m.id, m])), out = [];
    (stato.fatture || []).filter((f) => f.direzione === direzione && fiscale(f) > 0).forEach((f) => {
      const tutta = fiscale(f), compenso = f.notula ? compensoDi(f) : f.imponibile;
      const movs = f.movimenti.map((id) => movimenti.get(id)).filter(Boolean).sort((a, b) => C.dataContabile(a).localeCompare(C.dataContabile(b)));
      let pagato = 0, rit = 0, comp = 0;
      movs.forEach((m) => {
        pagato += F.importoDi(f, m) * F.segnoAtteso(f);
        const q = f.daPagare > 0 && f.daPagare - pagato > 0.005 ? Math.max(0, pagato / f.daPagare) : 1;
        const r = round2(tutta * q - rit), c = round2(compenso * q - comp); rit = round2(rit + r); comp = round2(comp + c);
        if (r || c) out.push({ f, m, data: C.dataContabile(m), mese: C.dataContabile(m).slice(0, 7), categoria: categoriaDi(f), compenso: c * segno(f), ritenuta: r * segno(f) });
      });
    });
    return out.sort((a, b) => a.data.localeCompare(b.data));
  }
  /* Si versa entro il 16 del mese dopo il pagamento, ad agosto entro il 20. */
  function scadenzaDi(mese) {
    const [a, m] = mese.split('-').map(Number), anno = m === 12 ? a + 1 : a, dopo = m === 12 ? 1 : m + 1;
    return S.primoLavorativo(`${anno}-${String(dopo).padStart(2, '0')}-${dopo === 8 ? 20 : 16}`);
  }
  /* Quelle trattenute da versare, per mese di pagamento. L'app non legge gli F24: il versato lo segna chi la usa. */
  function daVersare(stato, anno) {
    const versate = stato.ritenuteVersate || {}, mesi = new Map();
    const mese = (k) => { if (!mesi.has(k)) mesi.set(k, { mese: k, occasionali: 0, autore: 0, professionisti: 0, dovuto: 0, righe: [] }); return mesi.get(k); };
    righe(stato, 'ricevuta').filter((r) => !anno || r.mese.startsWith(anno)).forEach((r) => { const x = mese(r.mese); x[r.categoria] = round2(x[r.categoria] + r.ritenuta); x.dovuto = round2(x.dovuto + r.ritenuta); x.righe.push(r); });
    Object.keys(versate).filter((k) => !anno || k.startsWith(anno)).forEach(mese); // versata, poi l'abbinamento è stato tolto
    return [...mesi.values()].sort((a, b) => a.mese.localeCompare(b.mese)).map((x) => {
      const versato = (versate[x.mese] || {}).importo || 0;
      return { ...x, scadenza: scadenzaDi(x.mese), versato, resta: round2(x.dovuto - versato) };
    });
  }
  function segnaVersate(stato, mese, quando = new Date().toISOString()) {
    const x = daVersare(stato).find((y) => y.mese === mese); if (!x) return;
    (stato.ritenuteVersate = stato.ritenuteVersate || {})[mese] = { importo: x.dovuto, quando };
  }
  function annullaVersate(stato, mese) { if (stato.ritenuteVersate) delete stato.ritenuteVersate[mese]; }
  /* Documenti con ritenuta non ancora pagati del tutto, o pagati ma senza un movimento abbinato: non entrano in nessun mese. */
  function inAttesa(stato, direzione) {
    const fatte = new Map(); righe(stato, direzione).forEach((r) => fatte.set(r.f.id, round2((fatte.get(r.f.id) || 0) + r.ritenuta)));
    const stornata = (f) => { const p = F.statoPagamento(stato, f), m = p.storna ? F.statoPagamento(stato, p.storna) : p; return m.stato === 'saldata' && (!!p.storna || m.storno > 0); };
    return (stato.fatture || []).filter((f) => f.direzione === direzione && fiscale(f) > 0 && !stornata(f))
      .map((f) => ({ f, ritenuta: round2(fiscale(f) * segno(f) - (fatte.get(f.id) || 0)) })).filter((x) => Math.abs(x.ritenuta) > 0.005);
  }
  /* Quelle che i clienti hanno trattenuto sulle fatture emesse, per cliente e anno di incasso: un credito, non un debito. */
  function subite(stato, anno) {
    const out = new Map();
    righe(stato, 'emessa').filter((r) => r.mese.startsWith(anno)).forEach((r) => {
      const k = r.f.idFiscale || norm(r.f.controparte), x = out.get(k) || { nome: r.f.controparte, idFiscale: r.f.idFiscale, compenso: 0, ritenuta: 0 };
      x.compenso = round2(x.compenso + r.compenso); x.ritenuta = round2(x.ritenuta + r.ritenuta); out.set(k, x);
    });
    return [...out.values()].sort((a, b) => b.ritenuta - a.ritenuta);
  }

  const Ritenute = { TIPI, CATEGORIE, ritenutaDi, datiNotula, compensoDi, vocePer, nomeVocePer, creaVocePer, categoriaDi, righe, scadenzaDi, daVersare, segnaVersate, annullaVersate, inAttesa, subite };
  if (nodo) module.exports = Ritenute;
  else root.Ritenute = Ritenute;
})(typeof window !== 'undefined' ? window : globalThis);
