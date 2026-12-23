/* Mini gestionale - cruscotti da condividere, in sola lettura.
   Ogni cruscotto è una pagina HTML completa e ferma: niente programmi, niente collegamenti a internet.
   Contiene solo quello che si vede. Mai: singoli movimenti, buste paga, nomi dei dipendenti, note. */
(function (root) {
  'use strict';
  const nodo = typeof module !== 'undefined' && module.exports;
  const C = nodo ? require('./core.js') : root.Core, F = nodo ? require('./fatture.js') : root.Fatture, S = nodo ? require('./scadenze.js') : root.Scadenze;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const euro = (n) => (n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
  const dataIt = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
  const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  const somma = (a) => C.round2(a.reduce((t, x) => t + x, 0));

  const TIPI = {
    sintesi: { nome: 'Sintesi', per: 'Per soci e direttivo', spiega: 'Entrate, uscite, risultato, liquidità, grafico e totali per voce.' },
    completo: { nome: 'Andamento completo', per: 'Per direzione e commercialista', spiega: 'Come la Sintesi, con le sottovoci, la tabella mese per mese e il saldo di ogni conto.' },
    pagamenti: { nome: 'Incassi e pagamenti', per: 'Per l\'amministrazione', spiega: 'Fatture da incassare e da pagare, con i nomi di clienti e fornitori, e le scadenze dei prossimi 60 giorni.' },
  };

  // ---------- grafico, usato anche dal cruscotto dell'app ----------
  // valori tondi per l'asse: da 3 a 6 linee, sempre con lo zero
  function scala(min, max) {
    const grezzo = (max - min) / 4 || 1, base = 10 ** Math.floor(Math.log10(grezzo));
    const passo = [1, 2, 2.5, 5, 10].map((k) => k * base).find((p) => p >= grezzo - 1e-9), valori = [];
    for (let v = Math.floor(min / passo) * passo; v < max + passo - 1e-9; v += passo) valori.push(C.round2(v));
    return valori;
  }
  const colonna = (x, w, y0, y1) => { // angoli tondi solo dalla parte del valore
    const h = Math.abs(y1 - y0), r = Math.min(4, h, w / 2), s = y1 < y0 ? 1 : -1;
    return h < 0.5 ? '' : `M${x},${y0}V${y1 + s * r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + s * r}V${y0}Z`;
  };
  // le misure sono quelle reali sullo schermo (circa 530 px), così le scritte restano leggibili
  function grafico(mesi, fermo = false) { // fermo: per la pagina esportata, senza passaggi da tastiera
    const W = 540, H = 250, sin = 58, alto = 12, basso = 26, bw = 14, passo = (W - sin) / 12;
    const tutti = mesi.flatMap((m) => [m.entrate, m.uscite]), tacche = scala(Math.min(0, ...tutti), Math.max(1, ...tutti));
    const min = tacche[0], max = tacche[tacche.length - 1], y = (v) => alto + ((max - v) / (max - min)) * (H - alto - basso);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Entrate e uscite per mese, in euro. Gli importi sono anche in tabella.">`;
    tacche.forEach((v) => (s += `<line x1="${sin}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'asse' : 'tacca'}"/><text x="${sin - 8}" y="${y(v) + 4}" text-anchor="end">${v.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 2 })}</text>`));
    mesi.forEach((m, i) => {
      const x = sin + i * passo + passo / 2;
      s += `<g class="mese-grafico"${fermo ? '' : ` tabindex="0" data-mese="${i}"`} role="img" aria-label="${MESI[i]}: entrate ${euro(m.entrate)} €, uscite ${euro(m.uscite)} €"><rect class="fascia" x="${sin + i * passo}" y="${alto}" width="${passo}" height="${H - alto - basso}"/>
        <path class="col-entrate" d="${colonna(x - bw - 1, bw, y(0), y(m.entrate))}"/><path class="col-uscite" d="${colonna(x + 1, bw, y(0), y(m.uscite))}"/><text x="${x}" y="${H - 6}" text-anchor="middle">${MESI[i]}</text></g>`;
    });
    return s + '</svg>';
  }
  // ---------- spese del personale ----------
  const PAROLE = /personal|stipend|salari|dipendent|busta paga|buste paga|\btfr\b/i;
  function vociPersonale(stato) {
    const id = new Set((stato.buste || []).map((b) => b.voceId).filter(Boolean));
    const una = (v) => id.has(v.id) || PAROLE.test(v.nome) || PAROLE.test(v.gruppo || '');
    // se una sottovoce riguarda il personale conta tutta la voce: la riga del cruscotto è quella della madre
    return new Set(stato.voci.filter((v) => v.tipo === 'uscita' && una(v)).map((v) => v.madre || v.id));
  }
  /* Accorpa il personale alle voci di uscita minori (sotto il 5% del totale, almeno una):
     da solo l'importo si ricaverebbe per differenza. I totali non cambiano. */
  function preparaRighe(stato, rep, accorpa) {
    const pers = vociPersonale(stato);
    // i nomi delle sottovoci del personale possono essere nomi di persone
    let righe = rep.righe.map((r) => (pers.has(r.voce.id) ? { ...r, sotto: [] } : r));
    if (!accorpa || !righe.some((r) => pers.has(r.voce.id))) return righe;
    const altre = righe.filter((r) => r.voce.tipo === 'uscita' && !pers.has(r.voce.id)).sort((a, b) => Math.abs(a.totale) - Math.abs(b.totale));
    const minori = altre.filter((r, i) => i === 0 || Math.abs(r.totale) < rep.totali.usciteTotali * 0.05);
    const via = new Set([...righe.filter((r) => pers.has(r.voce.id)), ...minori]);
    const unite = [...via];
    righe = righe.filter((r) => !via.has(r));
    righe.push({ voce: { id: '', codice: '', nome: 'Personale e altre uscite', tipo: 'uscita', gruppo: 'Voci accorpate' }, totale: somma(unite.map((r) => r.totale)), mesi: MESI.map((_, i) => somma(unite.map((r) => r.mesi[i]))), n: 0, sotto: [] });
    return righe;
  }
  const haPersonale = (stato, anno) => { const p = vociPersonale(stato); return C.riepilogoAnno(stato, anno).righe.some((r) => p.has(r.voce.id)); };

  // ---------- parti della pagina ----------
  const numero = (titolo, valore, nota = '', cls = '') => `<div class="numero"><div class="tenue">${titolo}</div><div class="valore ${cls}">${euro(valore)} €</div>${nota ? `<div class="tenue piccolo">${nota}</div>` : ''}</div>`;
  const nomeVoce = (v, codici) => esc((codici && v.codice ? v.codice + ' ' : '') + v.nome);
  function tabellaVoci(righe, tipo, daClassificare, completo) {
    const sel = righe.filter((r) => r.voce.tipo === tipo), tot = C.round2(somma(sel.map((r) => r.totale)) + daClassificare);
    if (!sel.length && !daClassificare) return `<p class="tenue">Nessuna ${tipo}.</p>`;
    const quota = (x) => (tot > 0 && x >= 0 ? Math.round((x / tot) * 100) + '%' : '');
    let gruppo = null, h = '<table><thead><tr><th>Voce</th><th class="num">Euro</th><th class="num">Quota</th></tr></thead><tbody>';
    sel.forEach((r) => {
      if (r.voce.gruppo !== gruppo) { gruppo = r.voce.gruppo; h += `<tr class="gruppo"><td colspan="3">${esc(gruppo)}</td></tr>`; }
      h += `<tr><td>${nomeVoce(r.voce, completo)}</td><td class="num">${euro(r.totale)}</td><td class="num tenue">${quota(r.totale)}</td></tr>`;
      if (completo) r.sotto.forEach((x) => (h += `<tr class="sotto"><td>${x.voce.madre ? nomeVoce(x.voce, true) : 'Senza sottovoce'}</td><td class="num">${euro(x.totale)}</td><td></td></tr>`));
    });
    if (daClassificare) h += `<tr><td>Da classificare</td><td class="num">${euro(daClassificare)}</td><td class="num tenue">${quota(daClassificare)}</td></tr>`;
    return h + `<tr class="totale"><td>Totale</td><td class="num">${euro(tot)}</td><td></td></tr></tbody></table>`;
  }
  function tabellaAndamento(rep) {
    return `<table><thead><tr><th>Mese</th><th class="num">Entrate</th><th class="num">Uscite</th><th class="num">Risultato</th></tr></thead><tbody>${rep.mesi.map((m, i) => (m.entrate || m.uscite ? `<tr><td>${MESI[i]}</td><td class="num">${euro(m.entrate)}</td><td class="num">${euro(m.uscite)}</td><td class="num">${euro(C.round2(m.entrate - m.uscite))}</td></tr>` : '')).join('')}</tbody></table>`;
  }
  function tabellaMesi(righe, rep) {
    const riga = (nome, mesi, cls = '') => `<tr class="${cls}"><td>${nome}</td>${mesi.map((v) => `<td class="num">${v ? euro(v) : '–'}</td>`).join('')}<td class="num"><b>${euro(somma(mesi))}</b></td></tr>`;
    let h = `<table class="mesi"><thead><tr><th>Voce</th>${MESI.map((m) => `<th class="num">${m}</th>`).join('')}<th class="num">Anno</th></tr></thead><tbody>`;
    [['entrata', 'Entrate', 'entrate'], ['uscita', 'Uscite', 'uscite']].forEach(([tipo, titolo, k]) => {
      const sel = righe.filter((r) => r.voce.tipo === tipo), resto = rep.mesi.map((m, i) => C.round2(m[k] - somma(sel.map((r) => r.mesi[i]))));
      h += `<tr class="gruppo"><td colspan="14">${titolo}</td></tr>`;
      sel.forEach((r) => { h += riga(nomeVoce(r.voce, true), r.mesi); r.sotto.forEach((x) => (h += riga(x.voce.madre ? nomeVoce(x.voce, true) : 'Senza sottovoce', x.mesi, 'sotto'))); });
      if (rep.totali[tipo === 'entrata' ? 'nonClassificateEntrate' : 'nonClassificateUscite']) h += riga('Da classificare', resto);
    });
    return h + riga('Risultato del mese', rep.mesi.map((m) => C.round2(m.entrate - m.uscite)), 'totale') + '</tbody></table>';
  }

  function paginaAnno(stato, tipo, anno, oggi, accorpa) {
    const completo = tipo === 'completo', rep = C.riepilogoAnno(stato, anno), t = rep.totali, righe = preparaRighe(stato, rep, accorpa);
    const fine = anno + '-12-31' < oggi ? anno + '-12-31' : oggi, saldi = C.saldi(stato, fine), liquidita = somma(saldi.map((x) => x.saldo));
    const nc = rep.daClassificare;
    return `${nc ? `<p class="avviso">${nc === 1 ? 'Un movimento non ha ancora una voce' : `${nc} movimenti non hanno ancora una voce`}: gli importi per voce possono cambiare. I totali li comprendono già.</p>` : ''}
      <div class="numeri">${numero('Entrate ' + anno, t.entrateTotali, '', 'pos')}${numero('Uscite ' + anno, t.usciteTotali, '', 'neg')}${numero('Risultato di cassa', t.risultato, 'entrate meno uscite', t.risultato >= 0 ? 'pos' : 'neg')}${numero('Liquidità al ' + dataIt(fine), liquidita, 'somma dei saldi dei conti')}</div>
      <section><h2>Entrate e uscite per mese</h2>${rep.mesi.some((m) => m.entrate || m.uscite) ? `<div class="due"><div>${grafico(rep.mesi, true)}<p class="legenda"><span class="chiave-entrate">Entrate</span><span class="chiave-uscite">Uscite</span></p></div><div>${tabellaAndamento(rep)}</div></div>` : `<p class="tenue">Nessun movimento nel ${anno}.</p>`}</section>
      <div class="due"><section><h2>Entrate per voce</h2>${tabellaVoci(righe, 'entrata', t.nonClassificateEntrate, completo)}</section>
      <section><h2>Uscite per voce</h2>${tabellaVoci(righe, 'uscita', t.nonClassificateUscite, completo)}</section></div>
      ${completo ? `<section><h2>Mese per mese</h2><div class="scorre">${tabellaMesi(righe, rep)}</div></section>
      <section><h2>Saldi al ${dataIt(fine)}</h2><table><tbody>${saldi.map((x) => `<tr><td>${esc(x.conto.nome)}</td><td class="num">${euro(x.saldo)}</td></tr>`).join('')}<tr class="totale"><td>Totale</td><td class="num">${euro(liquidita)}</td></tr></tbody></table></section>` : ''}
      <p class="tenue piccolo">Dati di cassa: contano i soldi entrati e usciti dai conti, senza i passaggi da un conto all'altro. Non è un bilancio.</p>`;
  }
  function paginaPagamenti(stato, oggi) {
    const r = F.riepilogo(stato, oggi);
    const aperte = (dir) => (stato.fatture || []).filter((f) => f.direzione === dir).map((f) => ({ f, p: F.statoPagamento(stato, f, oggi), segno: F.NOTE_CREDITO.includes(f.tipoDoc) ? -1 : 1 }))
      .filter((x) => x.p.stato !== 'saldata').sort((a, b) => (a.f.scadenza || '9999').localeCompare(b.f.scadenza || '9999'));
    const tabella = (dir, chi) => {
      const e = aperte(dir); if (!e.length) return '<p class="tenue">Nessuna fattura aperta.</p>';
      return `<div class="scorre"><table><thead><tr><th>Scadenza</th><th>${chi}</th><th>Fattura</th><th class="num">Resta, euro</th></tr></thead><tbody>${e.map(({ f, p, segno }) => `<tr><td>${f.scadenza ? dataIt(f.scadenza) : 'non indicata'}${p.scaduta ? ' <b class="scaduta">scaduta</b>' : ''}</td><td>${esc(f.controparte)}</td><td>${segno < 0 ? 'Nota di credito ' : ''}${esc(f.numero)} del ${dataIt(f.data)}${p.stato === 'parziale' ? '<div class="tenue piccolo">pagata in parte</div>' : ''}</td><td class="num">${euro(p.residuo * segno)}</td></tr>`).join('')}
        <tr class="totale"><td colspan="3">Totale</td><td class="num">${euro(somma(e.map((x) => x.p.residuo * x.segno)))}</td></tr></tbody></table></div>`;
    };
    const scad = S.adempimenti(stato, oggi, 60).filter((x) => !x.compito && !x.fattura);
    return `<div class="numeri">${numero('Da incassare', r.emessa.residuo, '', 'pos')}${numero('di cui scadute', r.emessa.residuoScaduto)}${numero('Da pagare', r.ricevuta.residuo, '', 'neg')}${numero('di cui scadute', r.ricevuta.residuoScaduto)}</div>
      <section><h2>Da incassare</h2>${tabella('emessa', 'Cliente')}</section>
      <section><h2>Da pagare</h2>${tabella('ricevuta', 'Fornitore')}</section>
      <section><h2>Altre scadenze, prossimi 60 giorni</h2>${scad.length ? `<table><tbody>${scad.map((x) => `<tr><td>${dataIt(x.data)}${x.livello === 'scaduto' ? ' <b class="scaduta">scaduta</b>' : ''}</td><td>${esc(x.nome)}${x.dettaglio ? `<div class="tenue piccolo">${esc(x.dettaglio)}</div>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="tenue">Nessuna scadenza registrata.</p>'}</section>
      <p class="tenue piccolo">Comprende solo le fatture registrate nel gestionale. Una fattura resta aperta finché non viene abbinato il pagamento.</p>`;
  }

  const STILE = `*{box-sizing:border-box}body{margin:0;background:#f5f6f8;color:#1d2430;font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}
main{max-width:1240px;margin:0 auto;padding:24px 18px}h1{font-size:25px;margin:0}h2{font-size:17px;margin:0 0 12px}p{margin:0 0 10px}.tenue{color:#5f6b7a}.piccolo{font-size:13px}
header{margin-bottom:18px}header p{margin:4px 0 0}section,.numero{background:#fff;border:1px solid #dfe3e8;border-radius:10px;padding:16px 18px;margin-bottom:16px;min-width:0}
.numeri{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:16px}.numero{margin:0}.valore{font-size:23px;font-weight:700;font-variant-numeric:tabular-nums}
.pos{color:#2e7d5b}.neg{color:#b4532a}.scaduta{color:#b3261e}.avviso{background:#fff6e0;border:1px solid #f0d9a0;border-radius:10px;padding:10px 14px}
.due{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:16px;align-items:start}.due>*{min-width:0}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #dfe3e8;vertical-align:top}th{font-size:12px;color:#5f6b7a}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.gruppo td{background:#f5f6f8;font-weight:600;font-size:13px}.totale td{font-weight:700;border-top:2px solid #1d2430}.sotto td:first-child{padding-left:26px}.sotto td{color:#5f6b7a}
.scorre{overflow-x:auto}.mesi{font-size:12px}.mesi td,.mesi th{padding:6px 4px}.mesi td:first-child{min-width:140px}svg{width:100%;height:auto;display:block}svg text{font-size:12px;fill:#5f6b7a}.tacca{stroke:#e8ebef}.asse{stroke:#9aa5b1}.fascia{fill:transparent}
.col-entrate{fill:#0b7048}.col-uscite{fill:#d67a30}.legenda{display:flex;gap:16px;font-size:13px;margin-top:6px}.legenda span::before{content:"";display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;background:#0b7048}.legenda .chiave-uscite::before{background:#d67a30}
@media print{@page{size:A4 landscape;margin:12mm}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}body{background:#fff;font-size:11px}main{max-width:none;padding:0}section{break-inside:avoid-page}section,.numero{padding:9px 12px;margin-bottom:9px}.numero{margin:0}.numeri{gap:9px;margin-bottom:9px}header{margin-bottom:8px}table{font-size:10px}td,th{padding:3px 6px}.gruppo td{font-size:10px}.piccolo{font-size:10px}.valore{font-size:18px}h1{font-size:20px}h2{font-size:13px;margin-bottom:6px}.scorre{overflow:visible}.mesi,.mesi th,.mesi .gruppo td{font-size:8.5px}.mesi td,.mesi th{padding:2px 3px}.mesi td:first-child{min-width:0}}`;

  /* tipo: 'sintesi' | 'completo' | 'pagamenti'. accorpa: il personale in una riga insieme ad altre uscite. */
  function crea(stato, tipo, { anno, accorpa = true, adesso = new Date() } = {}) {
    const oggi = S.dataLocale(adesso), nome = TIPI[tipo].nome + (tipo === 'pagamenti' ? '' : ' ' + anno), azienda = stato.azienda.nome;
    const quando = adesso.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) + ', ore ' + adesso.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const html = `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(nome)} - ${esc(azienda)}</title><style>${STILE}</style></head>
<body><main><header><h1>${esc(nome)}</h1><p><b>${esc(azienda)}</b></p><p>Creato il ${quando}. I dati sono quelli di quel momento: per vederne di più recenti chiedi un nuovo file.</p></header>
${tipo === 'pagamenti' ? paginaPagamenti(stato, oggi) : paginaAnno(stato, tipo, anno, oggi, accorpa)}
</main></body></html>`;
    return { html, file: `${nome} - ${azienda} - ${oggi}.html`.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ') };
  }

  const Cruscotti = { TIPI, crea, grafico, haPersonale, vociPersonale };
  if (nodo) module.exports = Cruscotti;
  else root.Cruscotti = Cruscotti;
})(typeof window !== 'undefined' ? window : globalThis);
