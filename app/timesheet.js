/* Mini gestionale - timesheet mensile per i progetti, senza interfaccia.
   Un foglio per persona e mese: { personaId, mese, giorni, firmato, copia, storia }.
   giorni['3'] = { ore: { 'idProgetto/idWP': 2.5 }, altre, assenze, note: { idProgetto: 'testo' } }.
   Le ore le scrive una persona: l'app non le ricava mai dalle percentuali del personale.
   Regole UE: Annotated Grant Agreement 3.0 (1 nov 2026), articoli 6.2.A.1 e 20. */
(function (root) {
  'use strict';
  const nodo = typeof module !== 'undefined' && module.exports;
  const C = nodo ? require('./core.js') : root.Core;
  const { round2, uid } = C, GIORNI_UE = 215;
  const it = (n) => String(n).replace('.', ',');
  const due = (n) => String(n).padStart(2, '0');

  /* "2,5", "2.5" e "2:30" valgono 2,5. Restituisce null se non sono ore di un giorno. */
  function leggiOre(testo) {
    const t = String(testo == null ? '' : testo).trim(); if (!t) return 0;
    const m = t.match(/^(\d{1,2}):([0-5]\d)$/), n = m ? Number(m[1]) + Number(m[2]) / 60 : /^\d{1,2}([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : NaN;
    return n >= 0 && n <= 24 ? round2(n) : null;
  }

  // ---------- calendario ----------
  const FISSE = { '01-01': 'Capodanno', '01-06': 'Epifania', '04-25': 'Liberazione', '05-01': 'Festa del lavoro', '06-02': 'Festa della Repubblica', '08-15': 'Ferragosto', '11-01': 'Ognissanti', '12-08': 'Immacolata', '12-25': 'Natale', '12-26': 'Santo Stefano' };
  function pasqua(a) { // calendario gregoriano, metodo di Butcher
    const b = a % 19, c = Math.floor(a / 100), d = a % 100, e = Math.floor(c / 4), f = c % 4, g = Math.floor((c - Math.floor((c + 8) / 25) + 1) / 3);
    const h = (19 * b + c - e - g + 15) % 30, l = (32 + 2 * f + 2 * Math.floor(d / 4) - h - (d % 4)) % 7, m = Math.floor((b + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
    return Date.UTC(a, Math.floor(n / 31) - 1, (n % 31) + 1);
  }
  /* Nome della festa nazionale, o ''. I patroni locali non ci sono. */
  function festa(data) {
    const a = Number(data.slice(0, 4)), md = data.slice(5);
    if (md === '10-04' && a >= 2026) return 'San Francesco'; // legge 151/2025
    const p = pasqua(a), giorno = Date.UTC(a, Number(md.slice(0, 2)) - 1, Number(md.slice(3)));
    return FISSE[md] || (giorno === p ? 'Pasqua' : giorno === p + 864e5 ? 'Lunedì dell\'Angelo' : '');
  }
  function giorni(mese) {
    const [a, m] = mese.split('-').map(Number), quanti = new Date(Date.UTC(a, m, 0)).getUTCDate();
    return Array.from({ length: quanti }, (_, i) => {
      const data = `${mese}-${due(i + 1)}`, n = new Date(Date.UTC(a, m - 1, i + 1)).getUTCDay(), f = festa(data);
      return { giorno: i + 1, data, settimana: ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'][n], festa: f, libero: n === 0 || n === 6 || !!f };
    });
  }

  // ---------- persone ----------
  const persone = (stato) => stato.persone || [];
  const persona = (stato, id) => persone(stato).find((p) => p.id === id) || null;
  /* dati: { id?, nome, ruolo, rapporto, oreGiorno, partTime }. oreGiorno è sempre quello del tempo pieno. */
  function salvaPersona(stato, dati) {
    const nome = String(dati.nome || '').trim(), oreGiorno = dati.oreGiorno == null ? 8 : Number(dati.oreGiorno), partTime = dati.partTime == null ? 100 : Number(dati.partTime);
    if (!nome) return { errore: 'Scrivi nome e cognome.', campo: 'nome' };
    if (persone(stato).some((p) => p.id !== dati.id && C.norm(p.nome) === C.norm(nome))) return { errore: 'C\'è già una persona con questo nome.', campo: 'nome' };
    if (!(oreGiorno > 0 && oreGiorno <= 12)) return { errore: 'Scrivi le ore di una giornata a tempo pieno, per esempio 8.', campo: 'ore' };
    if (!(partTime > 0 && partTime <= 100)) return { errore: 'Scrivi una percentuale tra 1 e 100. Il tempo pieno è 100.', campo: 'partTime' };
    const campi = { nome, ruolo: String(dati.ruolo || '').trim(), rapporto: String(dati.rapporto || '').trim(), oreGiorno: round2(oreGiorno), partTime: round2(partTime) };
    let p = dati.id && persona(stato, dati.id);
    if (p) Object.assign(p, campi); else { p = { id: uid(), ...campi }; stato.persone = persone(stato).concat(p); }
    return { persona: p };
  }
  const vuoto = (g) => !g.altre && !g.assenze && !Object.keys(g.ore).length && !Object.keys(g.note).length;
  const pieno = (f) => !!f && Object.values(f.giorni).some((g) => !vuoto(g));
  function togliPersona(stato, id) {
    const suoi = fogli(stato).filter((f) => f.personaId === id);
    if (suoi.some((f) => pieno(f) || f.storia.length)) return false;
    stato.timesheet = fogli(stato).filter((f) => f.personaId !== id); stato.persone = persone(stato).filter((p) => p.id !== id); return true;
  }

  // ---------- fogli ----------
  const fogli = (stato) => stato.timesheet || [];
  const foglio = (stato, personaId, mese) => fogli(stato).find((f) => f.personaId === personaId && f.mese === mese) || null;
  /* campo: { tipo: 'progetto', progettoId, wpId } | { tipo: 'altre' } | { tipo: 'assenze' } | { tipo: 'nota', progettoId }.
     Restituisce l'errore, o null. */
  function scrivi(stato, personaId, mese, giorno, campo, valore) {
    let f = foglio(stato, personaId, mese);
    if (f && f.firmato) return 'Questo mese è firmato: per correggerlo, prima riaprilo.';
    if (!f) { f = { personaId, mese, giorni: {}, firmato: null, storia: [] }; stato.timesheet = fogli(stato).concat(f); }
    const g = f.giorni[giorno] || { ore: {}, altre: 0, assenze: 0, note: {} };
    const metti = (dove, chiave, v) => { if (v) dove[chiave] = v; else delete dove[chiave]; };
    if (campo.tipo === 'progetto') metti(g.ore, `${campo.progettoId}/${campo.wpId || ''}`, valore);
    else if (campo.tipo === 'nota') metti(g.note, campo.progettoId, String(valore || '').trim());
    else g[campo.tipo] = valore || 0;
    if (vuoto(g)) delete f.giorni[giorno]; else f.giorni[giorno] = g;
    return null;
  }
  const somma = (x) => round2(x.reduce((t, n) => t + n, 0));
  const oreDi = (g, id) => somma(Object.entries(g.ore).filter(([k]) => k.startsWith(id + '/')).map(([, v]) => v));
  // dopo la firma nomi e orario sono quelli di quel giorno, anche se l'anagrafica cambia
  const personaDi = (stato, f, id) => (f && f.firmato ? f.copia.persona : persona(stato, id));
  const progettoDi = (stato, f, id) => (f && f.firmato && f.copia.progetti.find((p) => p.id === id)) || (stato.progetti || []).find((p) => p.id === id) || null;
  const inGiorni = (ore, p) => Math.round(ore / p.oreGiorno * 1e4) / 1e4; // il mezzo giorno si arrotonda solo nel rendiconto

  /* Un mese di una persona visto da un progetto: è quello che si compila e che si stampa. */
  function vista(stato, personaId, mese, progettoId) {
    const f = foglio(stato, personaId, mese), chi = personaDi(stato, f, personaId), progetto = progettoDi(stato, f, progettoId);
    const colonne = (progetto.wp || []).map((w) => ({ id: w.id, nome: w.nome })), noti = new Set(colonne.map((w) => w.id));
    const sciolte = f && Object.values(f.giorni).some((g) => g.ore[progettoId + '/']);
    if (!noti.size) colonne.push({ id: '', nome: 'Ore sul progetto' }); else if (sciolte) colonne.push({ id: '', nome: 'Senza WP' });
    const righe = giorni(mese).map((d) => {
      const g = (f && f.giorni[d.giorno]) || { ore: {}, altre: 0, assenze: 0, note: {} };
      const suProgetto = oreDi(g, progettoId), tutte = somma(Object.values(g.ore));
      return { ...d, ore: colonne.map((w) => g.ore[`${progettoId}/${w.id}`] || 0), progetto: suProgetto, altriProgetti: round2(tutte - suProgetto), altre: g.altre, assenze: g.assenze, lavoro: round2(tutte + g.altre), totale: round2(tutte + g.altre + g.assenze), nota: g.note[progettoId] || '' };
    });
    const totali = { ore: colonne.map((_, i) => somma(righe.map((r) => r.ore[i]))) };
    ['progetto', 'altriProgetti', 'altre', 'assenze', 'totale'].forEach((k) => { totali[k] = somma(righe.map((r) => r[k])); });
    return { persona: chi, progetto, mese, colonne, righe, totali, giorniEq: inGiorni(totali.progetto, chi), firmato: (f && f.firmato) || null, storia: (f && f.storia) || [] };
  }

  /* Giorni-equivalenti dell'anno sui progetti finanziati, con il tetto UE in proporzione al part-time. */
  function anno(stato, personaId, a) {
    const finanziati = (stato.progetti || []).filter((p) => p.finanziato).map((p) => p.id);
    const g = fogli(stato).filter((f) => f.personaId === personaId && f.mese.startsWith(a)).reduce((t, f) => t + somma(Object.values(f.giorni).flatMap((x) => finanziati.map((id) => oreDi(x, id)))) / personaDi(stato, f, personaId).oreGiorno, 0);
    return { giorni: round2(g), tetto: round2(GIORNI_UE * persona(stato, personaId).partTime / 100) };
  }

  /* errori: impediscono la firma. avvisi: da guardare, ma possono essere giusti. */
  function controlli(stato, personaId, mese, oggi) {
    const f = foglio(stato, personaId, mese), chi = personaDi(stato, f, personaId), dd = giorni(mese), errori = [], avvisi = [];
    const usati = (stato.progetti || []).filter((p) => f && Object.values(f.giorni).some((g) => oreDi(g, p.id)));
    const righe = dd.map((d) => { const g = (f && f.giorni[d.giorno]) || { ore: {}, altre: 0, assenze: 0, note: {} }, lavoro = round2(somma(Object.values(g.ore)) + g.altre); return { ...d, g, lavoro, totale: round2(lavoro + g.assenze) }; });
    const elenco = (x) => { const n = x.map((r) => r.giorno); return (n.length === 1 ? 'il giorno ' : 'nei giorni ') + n.join(', '); };
    const se = (dove, tipo, trovati, testo) => { if (trovati.length) dove.push({ tipo, testo: testo(elenco(trovati)) }); };
    if (!pieno(f)) errori.push({ tipo: 'vuoto', testo: 'Il mese è vuoto.' });
    else if (oggi < dd[dd.length - 1].data) errori.push({ tipo: 'mese', testo: 'Il mese non è finito: il foglio si firma dall\'ultimo giorno in poi.' });
    se(errori, '24', righe.filter((r) => r.totale > 24), (x) => `Più di 24 ore ${x}.`);
    usati.forEach((p) => se(errori, 'date', righe.filter((r) => oreDi(r.g, p.id) && ((p.inizio && r.data < p.inizio) || (p.fine && r.data > p.fine))), (x) => `${p.nome}: ore fuori dalle date del progetto ${x}.`));
    se(avvisi, 'orario', righe.filter((r) => r.totale > chi.oreGiorno && r.totale <= 24), (x) => `Più di ${it(chi.oreGiorno)} ore ${x}.`);
    se(avvisi, 'assenza', righe.filter((r) => r.g.assenze && r.lavoro), (x) => `Lavoro e assenza insieme ${x}.`);
    se(avvisi, 'festivo', righe.filter((r) => r.libero && r.lavoro), (x) => `Lavoro nel fine settimana o in un giorno festivo ${x}.`);
    usati.forEach((p) => se(avvisi, 'descrizione', righe.filter((r) => oreDi(r.g, p.id) && !r.g.note[p.id]), (x) => `${p.nome}: manca la descrizione ${x}.`));
    const contratto = round2(dd.filter((d) => !d.libero).length * chi.oreGiorno * chi.partTime / 100), tot = somma(righe.map((r) => r.totale));
    if (tot > contratto) avvisi.push({ tipo: 'contratto', testo: `Il mese ha ${it(tot)} ore, il contratto ne prevede circa ${it(contratto)}.` });
    const a = anno(stato, personaId, mese.slice(0, 4));
    if (a.giorni > a.tetto) avvisi.push({ tipo: '215', testo: `Nel ${mese.slice(0, 4)} i progetti finanziati fanno ${it(a.giorni)} giorni. Per i progetti UE il massimo è ${it(a.tetto)}, meno se il rapporto di lavoro non copre tutto l'anno.` });
    return { errori, avvisi };
  }

  /* Blocca il mese dopo la firma su carta o sul PDF. Restituisce l'errore, o null. */
  function firma(stato, personaId, mese, oggi) {
    const { errori } = controlli(stato, personaId, mese, oggi); if (errori.length) return errori[0].testo;
    const f = foglio(stato, personaId, mese);
    f.copia = JSON.parse(JSON.stringify({ persona: persona(stato, personaId), progetti: (stato.progetti || []).filter((p) => Object.values(f.giorni).some((g) => oreDi(g, p.id))) }));
    f.firmato = oggi; return null;
  }
  function riapri(stato, personaId, mese, oggi) {
    const f = foglio(stato, personaId, mese); if (!f || !f.firmato) return;
    f.storia.push({ firmato: f.firmato, riaperto: oggi }); f.firmato = null; delete f.copia;
  }

  const Timesheet = { leggiOre, festa, giorni, persone, persona, salvaPersona, togliPersona, foglio, scrivi, vista, anno, controlli, firma, riapri };
  if (nodo) module.exports = Timesheet; else root.Timesheet = Timesheet;
})(typeof window !== 'undefined' ? window : globalThis);
