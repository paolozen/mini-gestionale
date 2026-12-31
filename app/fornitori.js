/* Mini gestionale - quanto si è speso con ogni fornitore, senza interfaccia.
   Conta le stesse uscite del Cruscotto (C.riepilogoAnno): il totale deve coincidere.
   Il nome viene dalla fattura abbinata, altrimenti dalla descrizione del movimento.
   Le correzioni stanno in stato.fornitori: { chiave del nome trovato: nome scelto }. */
(function (root) {
  'use strict';
  const nodo = typeof module !== 'undefined' && module.exports;
  const C = nodo ? require('./core.js') : root.Core, F = nodo ? require('./fatture.js') : root.Fatture;
  const { round2, norm } = C;

  // ---------- nomi ----------
  const FORME = /\s(s ?r ?l ?s?|s ?p ?a|s ?n ?c|s ?a ?s|inc|ltd|llc|gmbh|limited)$/;
  /* Due nomi con la stessa chiave sono lo stesso fornitore. */
  function chiave(nome) {
    const pulita = norm(nome).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return pulita.replace(FORME, '').trim() || pulita;
  }
  // il nome trovato dice che cosa è stato pagato, non a chi
  const SENZA_NOME = /^(delega|deleghe|f ?24|commission\w*|competenz\w*|interess[ie]|impost[ae]|bollo|canone|spese|rettifica|oneri|preliev\w*|conversione|pagament[oi]|rimborso|bonific\w*|disposizion\w*|addebit\w*|accredit\w*|operazione|altro|varie)( |$)/;
  function nomeDalMovimento(descrizione) {
    const d = C.pulisci(descrizione), parti = d.split(' · ');
    const favore = d.match(/A FAVORE DI (.+?)(?: C\. BENEF| NOTE\b|$)/i);
    if (favore) return favore[1].split(' ').slice(0, 8).join(' ');
    // PayPal scrive il nome intero nella seconda parte, anche nei rimborsi
    if (parti.length > 1 && /^(pagamento (express checkout|preautorizzato utenza|su sito web)|rimborso di pagamento)$/i.test(parti[0])) return parti[1];
    // carta: "Spesa · Nome Città"
    return C.suggerisciParola(parti.length > 1 && /^spesa$/i.test(parti[0]) ? parti.slice(1).join(' · ') : d);
  }
  /* Stessa partita IVA, stesso fornitore: vale il nome della fattura più recente. */
  const ident = (id) => norm(id || '').replace(/^it(?=\d{11}$)/, '');
  function nomiPerPartitaIva(stato) {
    const out = new Map();
    (stato.fatture || []).slice().sort((a, b) => a.data.localeCompare(b.data)).forEach((f) => { if (f.idFiscale && f.controparte) out.set(ident(f.idFiscale), f.controparte); });
    return out;
  }
  const eBusta = (doc) => !!(doc && doc.mese);

  // ---------- righe ----------
  /* Una riga per ogni parte di spesa. trovata: chiave del nome ricavato dall'app, '' se non c'è. */
  function righe(stato, anno) {
    const voci = new Map(stato.voci.map((v) => [v.id, v])), docs = F.fatturaDelMovimento(stato), perId = nomiPerPartitaIva(stato), out = [];
    const nomeDoc = (f) => perId.get(ident(f.idFiscale)) || f.controparte;
    stato.movimenti.forEach((m) => {
      if (anno && C.dataContabile(m).slice(0, 4) !== String(anno)) return;
      const doc = docs.get(m.id), insieme = F.condiviso(doc, m.id) ? F.documentiDi(stato, m.id).filter((f) => F.condiviso(f, m.id)) : [];
      C.quote(m).forEach((q) => {
        const voce = voci.get(q.voceId) || null;
        if (voce ? voce.tipo !== 'uscita' : q.importo > 0) return;
        const metti = (d, importo) => {
          const nome = eBusta(d) ? '' : (d && nomeDoc(d)) || nomeDalMovimento(m.descrizione), k = chiave(nome);
          const senza = !k || (!d && (SENZA_NOME.test(k) || C.testoGenerico(nome)));
          out.push({ movimento: m, voce, importo: round2(-importo), nome, trovata: k, senza });
        };
        if (!insieme.length) return metti(doc, q.importo);
        // pagamento di più fatture: le fatture di questa voce, se tornano; altrimenti tutte in proporzione
        const sue = insieme.filter((f) => f.voceId === q.voceId), somma = (x) => round2(x.reduce((s, f) => s + f.importi[m.id], 0));
        const quali = sue.length && somma(sue) === round2(q.importo) ? sue : insieme, tot = somma(quali);
        if (!tot) return metti(doc, q.importo);
        let resto = q.importo;
        quali.forEach((f, i) => {
          const parte = i === quali.length - 1 ? round2(resto) : round2(q.importo * f.importi[m.id] / tot);
          resto = round2(resto - parte); metti(f, parte);
        });
      });
    });
    return out;
  }

  // ---------- elenco ----------
  const TUTTO_MAIUSCOLO = (s) => s === s.toUpperCase();
  const scelti = (stato) => stato.fornitori || {};
  const suoNome = (stato, r) => (Object.hasOwn(scelti(stato), r.trovata) ? scelti(stato)[r.trovata] : null);
  /* voce: id di una voce di uscita (comprende le sue sottovoci), '__nessuna' per i movimenti da classificare, '' per tutte.
     Restituisce { fornitori: [{ id, nome, totale, movimenti, righe, corretto }], senza: { ... }, totale }. */
  function elenco(stato, anno, { voce = '' } = {}) {
    const gruppi = new Map(), nuovo = (id) => ({ id, nome: '', totale: 0, righe: [], corretto: false, varianti: new Map() }), senza = nuovo('');
    let totale = 0;
    righe(stato, anno).forEach((r) => {
      if (voce === '__nessuna' ? r.voce : voce && !(r.voce && (r.voce.id === voce || r.voce.madre === voce))) return;
      const nome = suoNome(stato, r), id = nome ? chiave(nome) : r.senza ? '' : r.trovata;
      if (id && !gruppi.has(id)) gruppi.set(id, nuovo(id));
      const g = id ? gruppi.get(id) : senza;
      if (nome) { g.nome = nome; g.corretto = true; } else g.varianti.set(r.nome, (g.varianti.get(r.nome) || 0) + 1);
      g.righe.push(r); g.totale += r.importo; totale += r.importo;
    });
    const chiudi = ({ varianti, ...g }) => ({
      ...g, totale: round2(g.totale), movimenti: new Set(g.righe.map((r) => r.movimento.id)).size,
      righe: g.righe.sort((a, b) => C.dataContabile(a.movimento).localeCompare(C.dataContabile(b.movimento))),
      // tra le varianti trovate, prima quelle non tutte in maiuscolo, poi la più frequente
      nome: g.nome || [...varianti].sort((a, b) => TUTTO_MAIUSCOLO(a[0]) - TUTTO_MAIUSCOLO(b[0]) || b[1] - a[1])[0]?.[0] || '',
    });
    return { fornitori: [...gruppi.values()].map(chiudi).sort((a, b) => b.totale - a.totale || a.nome.localeCompare(b.nome)), senza: chiudi(senza), totale: round2(totale) };
  }

  // ---------- correzioni ----------
  /* I nomi trovati dall'app che oggi finiscono in questo fornitore, in tutti gli anni. */
  function nomiUniti(stato, id) {
    const out = new Set(Object.keys(scelti(stato)).filter((k) => chiave(scelti(stato)[k]) === id));
    if (!Object.hasOwn(scelti(stato), id)) out.add(id);
    return out;
  }
  /* Con il nome di un altro fornitore, li unisce. Restituisce l'errore, o null. */
  function rinomina(stato, id, nome) {
    const n = C.pulisci(nome);
    if (!chiave(n)) return 'Scrivi il nome del fornitore.';
    const nomi = nomiUniti(stato, id);
    // se il nome è già di un altro, anche lui prende questa grafia
    if (chiave(n) !== id) nomiUniti(stato, chiave(n)).forEach((k) => nomi.add(k));
    stato.fornitori = { ...scelti(stato) };
    nomi.forEach((k) => { stato.fornitori[k] = n; });
    return null;
  }
  /* Dà un nome a un movimento che non ne ha: vale per tutti quelli con la stessa descrizione di partenza. */
  function assegna(stato, trovata, nome) {
    const n = C.pulisci(nome);
    if (!trovata || !chiave(n)) return 'Scrivi il nome del fornitore.';
    stato.fornitori = { ...scelti(stato), [trovata]: n };
    return null;
  }
  /* Torna ai nomi trovati dall'app, separando i fornitori uniti. */
  function ripristina(stato, id) {
    stato.fornitori = Object.fromEntries(Object.entries(scelti(stato)).filter(([, n]) => chiave(n) !== id));
  }

  const Fornitori = { chiave, nomeDalMovimento, righe, elenco, nomiUniti, rinomina, assegna, ripristina };
  if (nodo) module.exports = Fornitori; else root.Fornitori = Fornitori;
})(typeof window !== 'undefined' ? window : globalThis);
