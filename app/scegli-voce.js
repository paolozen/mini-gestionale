/* Mini gestionale - ricerca nei menu delle voci. I menu restano normali <select>: qui si apre al loro posto
   un riquadro con un campo di ricerca. La scelta torna al <select> con un evento "change", quindi il resto
   dell'app non se ne accorge. Se questo file manca, si usa il menu del browser. */
(function (root) {
  'use strict';
  const MIN = 12, RECENTI = 5, TITOLO = 28; // altezza dei titoli fermi in cima all'elenco
  const piano = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

  /* voci: [{ valore, testo, madre, gruppo, opposto }]. Senza testo cercato: le recenti, poi tutte.
     Con un testo: quelle che contengono tutte le parole, nel nome proprio o in quello della voce madre. */
  function filtra(voci, cercato, recenti = []) {
    const parole = piano(cercato).split(' ').filter(Boolean);
    if (!parole.length) {
      const usate = recenti.map((id) => voci.find((v) => v.valore === id && !v.opposto)).filter(Boolean).slice(0, RECENTI);
      return [...usate.map((v) => ({ ...v, gruppo: 'Usate di recente', conMadre: true })), ...voci];
    }
    return voci.filter((v) => { const t = piano(v.madre + ' ' + v.testo); return parole.every((p) => t.includes(p)); }).map((v) => ({ ...v, conMadre: true }));
  }
  const Modulo = { filtra };
  if (typeof module !== 'undefined' && module.exports) { module.exports = Modulo; return; }

  let aperto = null; // { select, voci, elenco, attiva }
  let opzioni = { recenti: () => [], usata: () => {} };
  const adatto = (el) => el instanceof HTMLSelectElement && !el.disabled && el.options.length > MIN && (!!el.querySelector('optgroup') || el.hasAttribute('data-cerca'));

  function leggi(select) {
    let madre = '';
    return [...select.options].filter((o) => o.value || select.value).map((o) => {
      const sotto = /^\u00a0/.test(o.textContent), testo = o.textContent.replace(/\u00a0/g, ' ').trim(), g = o.parentElement;
      if (!sotto) madre = testo;
      return { valore: o.value, testo, madre: sotto ? madre : '', gruppo: g.tagName === 'OPTGROUP' ? g.label : '', opposto: g.dataset.opposto === '1' };
    });
  }
  const riquadro = document.createElement('div');
  riquadro.className = 'scegli-voce'; riquadro.hidden = true;
  riquadro.innerHTML = '<input type="text" id="svCerca" role="combobox" aria-expanded="true" aria-controls="svElenco" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Scrivi per cercare"><div id="svElenco" role="listbox" aria-label="Voci"></div><p class="tenue piccolo" id="svVuoto" role="status"></p>';
  document.body.appendChild(riquadro);
  const campo = riquadro.querySelector('input'), lista = riquadro.querySelector('#svElenco'), vuoto = riquadro.querySelector('#svVuoto');

  function attiva(i) {
    const righe = lista.querySelectorAll('[role=option]');
    if (!righe.length) { aperto.attiva = -1; campo.removeAttribute('aria-activedescendant'); return; }
    aperto.attiva = Math.max(0, Math.min(i, righe.length - 1));
    righe.forEach((r, n) => r.classList.toggle('attiva', n === aperto.attiva));
    campo.setAttribute('aria-activedescendant', righe[aperto.attiva].id);
    // scorre solo l'elenco: scrollIntoView muoverebbe anche la pagina
    const r = righe[aperto.attiva], su = r.offsetTop - lista.offsetTop - (aperto.attiva ? TITOLO : 2 * TITOLO), giu = r.offsetTop - lista.offsetTop + r.offsetHeight - lista.clientHeight;
    if (lista.scrollTop > su) lista.scrollTop = Math.max(0, su); else if (lista.scrollTop < giu) lista.scrollTop = giu;
  }
  function disegna(prima) {
    aperto.elenco = filtra(aperto.voci, campo.value, opzioni.recenti());
    lista.textContent = '';
    let gruppo = null;
    aperto.elenco.forEach((v, i) => {
      if (v.gruppo !== gruppo) {
        gruppo = v.gruppo;
        if (gruppo) { const t = document.createElement('div'); t.className = 'sv-gruppo'; t.setAttribute('role', 'presentation'); t.textContent = gruppo; lista.appendChild(t); }
      }
      const r = document.createElement('div');
      r.id = 'sv-' + i; r.setAttribute('role', 'option'); r.dataset.i = i;
      const scelta = v.valore === aperto.select.value;
      r.setAttribute('aria-selected', scelta);
      r.className = 'sv-voce' + (v.madre && !v.conMadre ? ' sotto' : '');
      r.textContent = v.testo;
      if (v.madre && v.conMadre) { const m = document.createElement('span'); m.className = 'sv-madre'; m.textContent = v.madre; r.appendChild(m); }
      lista.appendChild(r);
    });
    vuoto.textContent = aperto.elenco.length ? '' : `Nessuna voce con "${campo.value.trim()}". Puoi aggiungerla nella scheda Voci e regole.`;
    const gia = prima && aperto.select.value ? aperto.elenco.findIndex((v) => v.valore === aperto.select.value) : 0;
    attiva(Math.max(0, gia));
  }
  function apri(select, testo) {
    chiudi();
    aperto = { select, voci: leggi(select), elenco: [], attiva: 0 };
    campo.value = testo;
    campo.setAttribute('aria-label', 'Cerca una voce. ' + (select.getAttribute('aria-label') || (select.labels && select.labels[0] ? select.labels[0].firstChild.textContent.trim() : '')));
    riquadro.hidden = false;
    const r = select.getBoundingClientRect(), largo = Math.max(r.width, 380), ALTO = 380;
    const sotto = innerHeight - r.bottom, sopra = sotto < 240 && r.top > sotto; // sotto al menu, finché c'è un po' di spazio
    riquadro.style.width = largo + 'px';
    riquadro.style.left = Math.max(8, Math.min(r.left, document.documentElement.clientWidth - largo - 8)) + scrollX + 'px';
    lista.style.maxHeight = Math.max(140, Math.min(ALTO, sopra ? r.top - 70 : sotto) - 80) + 'px';
    disegna(!testo);
    riquadro.style.top = (sopra ? r.top - riquadro.offsetHeight - 4 : r.bottom + 4) + scrollY + 'px';
    aperto.sopra = sopra ? r.top + scrollY - 4 : null;
    campo.focus({ preventScroll: true });
  }
  // aperto verso l'alto, il riquadro resta attaccato al menu anche quando l'elenco si accorcia
  const riposiziona = () => { if (aperto && aperto.sopra != null) riquadro.style.top = aperto.sopra - riquadro.offsetHeight + 'px'; };
  function chiudi(torna) {
    if (!aperto) return;
    const { select } = aperto; aperto = null; riquadro.hidden = true;
    if (torna && select.isConnected) select.focus({ preventScroll: true });
  }
  function scegli(i) {
    const v = aperto.elenco[i], { select } = aperto;
    if (!v) return;
    chiudi(true);
    if (!select.isConnected || select.value === v.valore) return;
    select.value = v.valore;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    // se chi usa l'app non ha confermato, il menu è tornato com'era e la voce non conta come usata
    if (v.valore && select.value === v.valore && !select.hasAttribute('data-cerca')) opzioni.usata(v.valore);
  }

  document.addEventListener('mousedown', (e) => {
    if (e.button === 0 && adatto(e.target)) {
      e.preventDefault();
      if (aperto && aperto.select === e.target) chiudi(true); else apri(e.target, '');
    } else if (aperto && !riquadro.contains(e.target)) chiudi();
  });
  document.addEventListener('keydown', (e) => {
    if (!adatto(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    const lettera = e.key.length === 1 && e.key !== ' ';
    if (!lettera && !['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault(); apri(e.target, lettera ? e.key : '');
  });
  campo.addEventListener('input', () => { disegna(); riposiziona(); });
  campo.addEventListener('blur', () => { if (document.hasFocus()) chiudi(); });
  campo.addEventListener('keydown', (e) => {
    if (!aperto) return;
    const passo = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (passo) { e.preventDefault(); attiva(aperto.attiva + passo); }
    else if (e.key === 'Enter') { e.preventDefault(); scegli(aperto.attiva); }
    else if (e.key === 'Escape') { e.preventDefault(); chiudi(true); }
    else if (e.key === 'Tab') chiudi(true);
  });
  lista.addEventListener('mousedown', (e) => e.preventDefault()); // il campo non perde il fuoco
  lista.addEventListener('mousemove', (e) => { const r = e.target.closest('[role=option]'); if (r && Number(r.dataset.i) !== aperto.attiva) { aperto.attiva = Number(r.dataset.i); lista.querySelectorAll('.attiva').forEach((x) => x.classList.remove('attiva')); r.classList.add('attiva'); campo.setAttribute('aria-activedescendant', r.id); } });
  lista.addEventListener('click', (e) => { const r = e.target.closest('[role=option]'); if (r) scegli(Number(r.dataset.i)); });
  window.addEventListener('resize', () => chiudi());

  Modulo.avvia = (o) => { opzioni = o; };
  root.ScegliVoce = Modulo;
})(typeof window !== 'undefined' ? window : globalThis);
