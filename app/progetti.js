/* Mini gestionale - costi e ricavi per progetto, senza interfaccia.
   Il progetto di una spesa sta in un posto solo: sulla fattura abbinata, se c'è; altrimenti sul movimento,
   o sulle sue parti se è diviso. Il personale si ripartisce in percentuale sulle buste paga. */
(function (root) {
  'use strict';
  const nodo = typeof module !== 'undefined' && module.exports;
  const C = nodo ? require('./core.js') : root.Core, F = nodo ? require('./fatture.js') : root.Fatture, B = nodo ? require('./buste.js') : root.Buste;
  const { round2, uid } = C;

  // ---------- elenco ----------
  const tutti = (stato) => stato.progetti || [];
  const trova = (stato, id) => tutti(stato).find((p) => p.id === id) || null;
  const perNome = (a, b) => a.nome.localeCompare(b.nome, 'it');
  const aperti = (stato) => tutti(stato).filter((p) => !p.chiuso).sort(perNome);
  // ore del timesheet su un progetto, o su un suo work package
  const haOre = (stato, id, wpId) => (stato.timesheet || []).some((f) => Object.values(f.giorni).some((g) => Object.keys(g.ore).some((k) => (wpId ? k === `${id}/${wpId}` : k.startsWith(id + '/')))));
  /* dati: { id?, nome, cliente, inizio, fine, budget, finanziato, contributo } e, per il timesheet, { acronimo, codice, cup, responsabile, wp: [{ id?, nome }] }.
     I campi del timesheet non passati restano come sono. Restituisce { progetto } o { errore, campo }. */
  function salvaProgetto(stato, dati) {
    const nome = String(dati.nome || '').trim(), budget = round2(Number(dati.budget) || 0), contributo = dati.finanziato ? round2(Number(dati.contributo) || 0) : 0;
    if (!nome) return { errore: 'Scrivi il nome del progetto.', campo: 'nome' };
    if (tutti(stato).some((p) => p.id !== dati.id && C.norm(p.nome) === C.norm(nome))) return { errore: 'C\'è già un progetto con questo nome.', campo: 'nome' };
    if (budget < 0) return { errore: 'Il budget non può essere negativo.', campo: 'budget' };
    if (dati.inizio && dati.fine && dati.fine < dati.inizio) return { errore: 'La fine viene prima dell\'inizio.', campo: 'fine' };
    if (dati.finanziato && !(contributo > 0)) return { errore: 'Scrivi il contributo previsto.', campo: 'contributo' };
    if (contributo && budget && contributo > budget) return { errore: 'Il contributo supera il budget: controlla i due importi.', campo: 'contributo' };
    const campi = { nome, cliente: String(dati.cliente || '').trim(), inizio: dati.inizio || '', fine: dati.fine || '', budget, finanziato: !!dati.finanziato, contributo };
    let progetto = dati.id && trova(stato, dati.id);
    ['acronimo', 'codice', 'cup', 'responsabile'].forEach((k) => { if (dati[k] !== undefined) campi[k] = String(dati[k] || '').trim(); });
    if (dati.wp) {
      campi.wp = dati.wp.map((w) => ({ id: w.id || uid(), nome: String(w.nome || '').trim() })).filter((w) => w.nome);
      const persi = ((progetto && progetto.wp) || []).filter((w) => !campi.wp.some((x) => x.id === w.id) && haOre(stato, progetto.id, w.id));
      if (persi.length) return { errore: `${persi[0].nome} ha ore nel timesheet: puoi cambiargli nome, ma non toglierlo.`, campo: 'wp' };
    }
    if (progetto) Object.assign(progetto, campi);
    else { progetto = { id: uid(), ...campi, chiuso: false }; stato.progetti = tutti(stato).concat(progetto); }
    return { progetto };
  }
  const chiudi = (p, oggi) => { p.chiuso = true; p.chiusoIl = oggi; };
  const riapri = (p) => { p.chiuso = false; delete p.chiusoIl; };
  function inUso(stato, id) {
    return stato.movimenti.some((m) => m.progettoId === id || (m.parti || []).some((q) => q.progettoId === id))
      || (stato.fatture || []).some((f) => f.progettoId === id) || (stato.buste || []).some((b) => (b.progetti || []).some((q) => q.progettoId === id)) || haOre(stato, id);
  }
  function togli(stato, id) {
    if (inUso(stato, id)) return false;
    stato.progetti = tutti(stato).filter((p) => p.id !== id); return true;
  }

  // ---------- attribuzione ----------
  const eBusta = (doc) => !!doc && !!doc.mese;
  /* Quote di un movimento con il loro progetto. Un movimento abbinato a una busta non ne ha: conta la busta. */
  function quote(m, doc) {
    if (eBusta(doc)) return [];
    const base = (doc ? doc.progettoId : m.progettoId) || null;
    return C.quote(m).map((q) => ({ ...q, progettoId: m.parti && q.progettoId !== undefined ? q.progettoId || null : base }));
  }
  /* Il progetto di un movimento intero: null se nessuno, undefined se le parti ne hanno di diversi. */
  function progettoDi(m, doc) {
    const ids = [...new Set(quote(m, doc).map((q) => q.progettoId))];
    return ids.length > 1 ? undefined : ids[0] || null;
  }
  const interno = (stato, voceId) => { const v = stato.voci.find((x) => x.id === voceId); return !!v && v.tipo === 'giroconto'; };
  // un movimento che paga più fatture segue i progetti delle fatture
  const attribuibile = (stato, m, doc) => !eBusta(doc) && !F.condiviso(doc, m.id) && !C.quote(m).every((q) => interno(stato, q.voceId));
  function assegnaFattura(stato, f, id) {
    f.progettoId = id || null; delete f.progettoDa;
    // i pagamenti seguono la fattura, e restano sul progetto anche se poi vengono separati
    stato.movimenti.filter((m) => f.movimenti.includes(m.id)).forEach((m) => { if (F.condiviso(f, m.id)) F.allinea(stato, m); else if (!m.parti) m.progettoId = f.progettoId; });
  }
  /* Restituisce falso se il movimento non si può attribuire. */
  function assegna(stato, m, id, doc) {
    if (!attribuibile(stato, m, doc)) return false;
    if (m.parti) m.parti.forEach((q) => { q.progettoId = id || ''; });
    else if (doc) assegnaFattura(stato, doc, id);
    else m.progettoId = id || null;
    return true;
  }

  // ---------- personale ----------
  const quotaDi = (b, id) => ((b.progetti || []).find((q) => q.progettoId === id) || { quota: 0 }).quota;
  const struttura = (b) => round2(100 - (b.progetti || []).reduce((s, q) => s + q.quota, 0));
  /* Percentuale del costo di una busta su un progetto. Restituisce l'errore, o null. */
  function impostaQuota(b, id, quota) {
    if (!(quota >= 0 && quota <= 100)) return 'Scrivi una percentuale tra 0 e 100.';
    const altre = (b.progetti || []).filter((q) => q.progettoId !== id), usata = round2(altre.reduce((s, q) => s + q.quota, 0));
    if (round2(usata + quota) > 100) return `Per ${b.nome} hai già attribuito il ${String(usata).replace('.', ',')}%: puoi arrivare al ${String(round2(100 - usata)).replace('.', ',')}%.`;
    b.progetti = quota ? altre.concat({ progettoId: id, quota: round2(quota) }) : altre;
    return null;
  }
  /* Riprende le percentuali dall'ultima busta precedente della stessa persona. Non tocca le buste già ripartite
     e lascia fuori i progetti chiusi. */
  function copiaQuote(stato, mese) {
    const esito = { copiate: 0, chiusi: 0 }, vivi = new Set(aperti(stato).map((p) => p.id));
    const stessa = (a, b) => (a.cf && b.cf ? a.cf === b.cf : C.norm(a.nome) === C.norm(b.nome));
    (stato.buste || []).filter((b) => b.mese === mese && !(b.progetti || []).length).forEach((b) => {
      const prima = stato.buste.filter((x) => x.mese < mese && stessa(x, b) && (x.progetti || []).length).sort((x, y) => y.mese.localeCompare(x.mese))[0];
      if (!prima) return;
      const buone = prima.progetti.filter((q) => vivi.has(q.progettoId));
      esito.chiusi += prima.progetti.length - buone.length;
      if (buone.length) { b.progetti = buone.map((q) => ({ ...q })); esito.copiate++; }
    });
    return esito;
  }

  // ---------- conti ----------
  const senzaIva = (stato) => (stato.progettiSenzaIva == null ? C.modelloDi(stato) === 'impresa' : stato.progettiSenzaIva);
  /* Da quanto si paga a quanto costa: toglie l'IVA se richiesto e rimette la ritenuta, che si versa con l'F24. */
  function fattore(stato, f) {
    if (!f) return 1;
    const inFattura = round2(f.totale - f.ritenuta);
    const scissa = f.iva > 0 && Math.abs(f.daPagare - (inFattura - f.iva)) < 0.02; // l'IVA la versa il cliente
    const pagato = scissa ? f.daPagare : inFattura;
    const x = (senzaIva(stato) ? f.imponibile : pagato + f.ritenuta) / pagato;
    return isFinite(x) && x > 0 ? x : 1;
  }
  /* Tutti i progetti, con le righe che li compongono. Importi delle righe: positivi le entrate, negativi le spese. */
  function conti(stato) {
    const voci = new Map(stato.voci.map((v) => [v.id, v])), docs = F.fatturaDelMovimento(stato), netto = senzaIva(stato);
    const out = new Map(tutti(stato).map((p) => [p.id, { progetto: p, righe: [], entrate: 0, spese: 0, personale: 0, daPagare: 0, daIncassare: 0, daClassificare: 0, senzaFattura: 0, senzaContributi: 0 }]));
    stato.movimenti.forEach((m) => {
      const suo = docs.get(m.id);
      // pagamento di più fatture: ognuna porta la sua parte, con la sua IVA e il suo progetto
      const pezzi = F.condiviso(suo, m.id) && m.origine !== 'manuale'
        ? F.documentiDi(stato, m.id).filter((d) => F.condiviso(d, m.id)).map((d) => ({ doc: d, qq: [{ voceId: d.voceId || m.voceId, importo: d.importi[m.id], nota: '', progettoId: d.progettoId || null }] }))
        : [{ doc: suo, qq: quote(m, suo) }];
      pezzi.forEach(({ doc, qq }) => qq.forEach((q) => {
        const k = fattore(stato, eBusta(doc) ? null : doc);
        const r = out.get(q.progettoId), v = voci.get(q.voceId);
        if (!r || (v && v.tipo === 'giroconto')) return;
        const importo = round2(q.importo * k), entrata = v ? v.tipo === 'entrata' : doc ? doc.direzione === 'emessa' : q.importo > 0;
        if (entrata) r.entrate += importo; else r.spese -= importo;
        if (!v) r.daClassificare++;
        if (netto && !doc) r.senzaFattura++;
        r.righe.push({ tipo: entrata ? 'entrata' : 'spesa', data: C.dataContabile(m), descrizione: m.descrizione, fattura: doc ? `${doc.numero} - ${doc.controparte}` : '', voce: v ? C.nomeVoce(stato, v) : 'DA CLASSIFICARE', movimentato: q.importo, importo, nota: q.nota || m.nota || '' });
      }));
    });
    (stato.fatture || []).forEach((f) => {
      const r = out.get(f.progettoId); if (!r) return;
      const p = F.statoPagamento(stato, f); if (p.stato === 'saldata') return;
      const importo = round2(p.residuo * fattore(stato, f) * F.segnoAtteso(f)), v = voci.get(f.voceId);
      if (f.direzione === 'emessa') r.daIncassare += importo; else r.daPagare -= importo;
      r.righe.push({ tipo: f.direzione === 'emessa' ? 'da incassare' : 'da pagare', data: f.scadenza || f.data, descrizione: f.controparte, fattura: `${f.numero} - ${f.controparte}`, voce: v ? C.nomeVoce(stato, v) : 'DA CLASSIFICARE', movimentato: null, importo, nota: f.nota || '' });
    });
    (stato.buste || []).forEach((b) => (b.progetti || []).forEach((q) => {
      const r = out.get(q.progettoId); if (!r) return;
      const importo = round2(B.costo(b) * q.quota / 100);
      r.personale += importo; if (b.contributiAzienda == null) r.senzaContributi++;
      r.righe.push({ tipo: 'personale', data: b.data, descrizione: `${b.nome}, ${b.mensilita.toLowerCase()}: ${String(q.quota).replace('.', ',')}% di ${B.costo(b).toFixed(2).replace('.', ',')} €`, fattura: '', voce: 'Personale', movimentato: null, importo: -importo, nota: b.contributiAzienda == null ? 'mancano i contributi dell\'azienda' : '' });
    }));
    return [...out.values()].map((r) => {
      ['entrate', 'spese', 'personale', 'daPagare', 'daIncassare'].forEach((k) => (r[k] = round2(r[k])));
      const p = r.progetto;
      r.costo = round2(r.spese + r.personale); r.risultato = round2(r.entrate - r.costo);
      r.usato = p.budget ? r.costo / p.budget : null;
      if (p.finanziato) {
        // entro il budget il contributo copre la sua percentuale; ciò che supera il budget non lo copre nessuno
        const coperto = p.budget ? Math.min(p.contributo, Math.max(0, r.costo) * p.contributo / p.budget) : Math.min(p.contributo, Math.max(0, r.costo));
        r.scopertoOggi = round2(r.costo - coperto);
        r.scopertoPrevisto = p.budget ? round2(p.budget - p.contributo) : null;
        r.contributoDaRicevere = round2(Math.max(0, p.contributo - r.entrate));
      }
      r.righe.sort((a, b) => a.data.localeCompare(b.data));
      return r;
    }).sort((a, b) => (a.progetto.chiuso ? 1 : 0) - (b.progetto.chiuso ? 1 : 0) || perNome(a.progetto, b.progetto));
  }
  /* Nomi dei fogli Excel: 31 caratteri al massimo, senza segni vietati e tutti diversi. */
  function nomiFogli(nomi, presi = ['Riepilogo']) {
    const usati = new Set(presi.map((x) => x.toLowerCase()));
    return nomi.map((n) => {
      const base = n.replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').replace(/\s+/g, ' ').trim() || 'Progetto';
      let x = base.slice(0, 31).trim();
      for (let i = 2; usati.has(x.toLowerCase()); i++) x = `${base.slice(0, 27).trim()} ${i}`;
      usati.add(x.toLowerCase()); return x;
    });
  }

  const Progetti = { trova, aperti, salvaProgetto, chiudi, riapri, inUso, togli, eBusta, quote, progettoDi, attribuibile, assegna, assegnaFattura, quotaDi, struttura, impostaQuota, copiaQuote, senzaIva, fattore, conti, nomiFogli };
  if (nodo) module.exports = Progetti; else root.Progetti = Progetti;
})(typeof window !== 'undefined' ? window : globalThis);
