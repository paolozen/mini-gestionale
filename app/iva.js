/* Mini gestionale - conto dell'IVA dalle fatture, senza interfaccia. È una stima per sapere quanto tenere da parte:
   la liquidazione la fa il commercialista. Conta la data della fattura, non il pagamento (niente IVA per cassa).
   Scadenze e interessi: ultima verifica 30 dicembre 2026, su fonti divulgative. */
(function (root) {
  'use strict';
  const nodo = typeof module !== 'undefined' && module.exports;
  const C = nodo ? require('./core.js') : root.Core, F = nodo ? require('./fatture.js') : root.Fatture, S = nodo ? require('./scadenze.js') : root.Scadenze;
  const { round2 } = C;
  const INTERESSI = 0.01; // chi sceglie di versare ogni trimestre paga l'1% in più
  const PERIODI = { mensile: 'ogni mese', trimestrale: 'ogni tre mesi' };

  /* Scelte: periodo ('' finché non si decide), interessi, detraibile (% di solito recuperata), credito e acconto per anno. */
  function scelte(stato) {
    const x = stato.iva || {};
    return { periodo: PERIODI[x.periodo] ? x.periodo : '', interessi: x.interessi !== false, detraibile: x.detraibile == null ? (C.modelloDi(stato) === 'ets' ? 0 : 100) : x.detraibile, credito: x.credito || {}, acconto: x.acconto || {}, versata: x.versata || {} };
  }
  function scegli(stato, dati) { stato.iva = { ...(stato.iva || {}), ...dati }; }
  const perAnno = (stato, campo, anno, importo) => scegli(stato, { [campo]: { ...scelte(stato)[campo], [anno]: round2(importo) } });

  // ---------- quanto conta ogni fattura ----------
  // integrazioni e autofatture per il reverse charge: l'IVA entra ed esce, quindi non cambia il saldo
  const NEUTRE = ['TD16', 'TD17', 'TD18', 'TD19'];
  // l'IVA la versa il cliente: detto nell'XML, o ricavato dall'importo da pagare
  const scissa = (f) => f.direzione === 'emessa' && f.iva > 0 && (!!f.scissione || Math.abs(f.daPagare - (f.totale - f.ritenuta - f.iva)) < 0.02);
  const meseDi = (f) => f.meseIva || f.data.slice(0, 7);
  const quotaDetraibile = (stato, f) => (f.ivaDetraibile == null ? scelte(stato).detraibile : f.ivaDetraibile);
  function righe(stato, anno) {
    return (stato.fatture || []).filter((f) => f.iva && meseDi(f).startsWith(anno)).map((f) => {
      const segno = F.eNota(f) ? -1 : 1, esclusa = NEUTRE.includes(f.tipoDoc) ? 'reverse charge' : scissa(f) ? 'la versa il cliente' : '';
      const conta = esclusa ? 0 : round2(segno * (f.direzione === 'emessa' ? f.iva : f.iva * quotaDetraibile(stato, f) / 100));
      return { f, mese: meseDi(f), esclusa, iva: round2(segno * f.iva), debito: f.direzione === 'emessa' ? conta : 0, credito: f.direzione === 'ricevuta' ? conta : 0 };
    }).sort((a, b) => a.f.data.localeCompare(b.f.data));
  }

  // ---------- periodi ----------
  const due = (n) => String(n).padStart(2, '0');
  function periodi(tipo, anno) {
    const a = Number(anno);
    if (tipo === 'trimestrale') return [1, 2, 3, 4].map((t) => ({ id: `${anno}-T${t}`, nome: `${['primo', 'secondo', 'terzo', 'quarto'][t - 1]} trimestre ${anno}`, mesi: [1, 2, 3].map((n) => `${anno}-${due((t - 1) * 3 + n)}`), scadenza: [`${a}-05-16`, `${a}-08-20`, `${a}-11-16`, `${a + 1}-03-16`][t - 1] }));
    return Array.from({ length: 12 }, (_, i) => ({ id: `${anno}-${due(i + 1)}`, nome: new Date(a, i, 15).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }), mesi: [`${anno}-${due(i + 1)}`], scadenza: i === 11 ? `${a + 1}-01-16` : i === 6 ? `${a}-08-20` : `${a}-${due(i + 2)}-16` }));
  }
  /* Un periodo per riga: IVA delle vendite meno IVA degli acquisti meno credito che arriva dal periodo prima. Un saldo a credito passa al periodo dopo. */
  function conto(stato, anno) {
    const s = scelte(stato); if (!s.periodo) return null;
    const tutte = righe(stato, anno); let riporto = round2(s.credito[anno] || 0);
    const righeConto = periodi(s.periodo, anno).map((p, i, elenco) => {
      const sue = tutte.filter((r) => p.mesi.includes(r.mese)), somma = (k) => round2(sue.reduce((t, r) => t + r[k], 0));
      const debito = somma('debito'), credito = somma('credito'), precedente = riporto, acconto = i === elenco.length - 1 ? round2(s.acconto[anno] || 0) : 0;
      const saldo = round2(debito - credito - precedente), interessi = s.periodo === 'trimestrale' && s.interessi && saldo - acconto > 0 ? round2((saldo - acconto) * INTERESSI) : 0;
      const dovuto = round2(Math.max(0, saldo - acconto) + interessi), aCredito = round2(Math.max(0, acconto - saldo)), versato = (s.versata[p.id] || {}).importo || 0;
      riporto = aCredito;
      return { ...p, scadenza: S.primoLavorativo(p.scadenza), debito, credito, precedente, acconto, saldo, interessi, dovuto, aCredito, versato, resta: round2(dovuto - versato), righe: sue };
    });
    return { righe: righeConto, creditoFinale: riporto, escluse: tutte.filter((r) => r.esclusa) };
  }
  function segnaVersata(stato, id, quando = new Date().toISOString()) {
    const x = (conto(stato, id.slice(0, 4)) || { righe: [] }).righe.find((r) => r.id === id); if (!x) return;
    scegli(stato, { versata: { ...scelte(stato).versata, [id]: { importo: x.dovuto, quando } } });
  }
  function annullaVersata(stato, id) { const v = { ...scelte(stato).versata }; delete v[id]; scegli(stato, { versata: v }); }

  const Iva = { PERIODI, scelte, scegli, perAnno, righe, scissa, meseDi, quotaDetraibile, periodi, conto, segnaVersata, annullaVersata };
  if (nodo) module.exports = Iva; else root.Iva = Iva;
})(typeof window !== 'undefined' ? window : globalThis);
