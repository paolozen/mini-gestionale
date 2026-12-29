/* Mini gestionale - modulo facoltativo: lettura dei PDF delle fatture con l'AI (Claude, API di Anthropic).
   Il programma funziona anche senza questo file: se manca, nella scheda Fatture resta solo l'inserimento a mano.
   Il modulo si registra in window.ModuliAI.pdfFatture. Non tocca i dati: restituisce i campi letti,
   che l'interfaccia mette nel modulo della fattura perché chi usa l'app li controlli prima di salvarli.
   La chiave dell'API arriva in due modi, mai nel backup:
   - fornita da chi vende il programma, nel file ai-config.js (window.ConfigAI): il cliente non vede né la chiave né il pannello;
   - inserita da chi usa l'app nel pannello, e salvata nel localStorage del browser.
   Chiamata con fetch e non con l'SDK di Anthropic: l'app si apre da file, senza installazioni né build. */
(function (root) {
  'use strict';
  const URL_API = 'https://api.anthropic.com/v1/messages';
  const MODELLO = 'claude-opus-5-5';
  const MAX_MB = 30; // il limite di una richiesta è 32 MB, e il base64 pesa un terzo in più
  const CHIAVE_IMPOSTAZIONI = 'gestionale-ai';

  // ---------- impostazioni (solo nel browser) ----------
  const memoria = () => { try { return root.localStorage || null; } catch (e) { return null; } };
  // chiave fornita da chi vende il programma: ha la precedenza e non si cambia dall'app
  const fornita = () => { const c = root.ConfigAI; return c && typeof c.chiave === 'string' && c.chiave.trim() ? c : null; };
  function impostazioni() {
    const c = fornita();
    if (c) return { chiave: c.chiave.trim(), modello: (c.modello || '').trim() || MODELLO, fornita: true, fornitore: (c.fornitore || '').trim() };
    const m = memoria(); let s = {};
    try { s = JSON.parse((m && m.getItem(CHIAVE_IMPOSTAZIONI)) || '{}'); } catch (e) { s = {}; }
    return { chiave: s.chiave || '', modello: s.modello || MODELLO, fornita: false, fornitore: '' };
  }
  function salvaImpostazioni({ chiave, modello }) {
    const m = memoria(); if (!m || fornita()) return;
    m.setItem(CHIAVE_IMPOSTAZIONI, JSON.stringify({ chiave: (chiave || '').trim(), modello: (modello || '').trim() || MODELLO }));
  }
  const configurato = () => !!impostazioni().chiave;
  // chi usa l'app deve sapere, una volta, che i PDF escono dal computer
  const informato = () => { const m = memoria(); return !!(m && m.getItem(CHIAVE_IMPOSTAZIONI + '-informato')); };
  const segnaInformato = () => { const m = memoria(); if (m) m.setItem(CHIAVE_IMPOSTAZIONI + '-informato', new Date().toISOString()); };

  // ---------- richiesta ----------
  const SCHEMA = {
    type: 'object',
    properties: {
      tipoDocumento: { type: 'string', enum: ['fattura', 'nota di credito', 'ricevuta o scontrino', 'altro'] },
      direzione: { type: 'string', enum: ['ricevuta', 'emessa', 'non so'] },
      controparte: { type: 'string' },
      idFiscaleControparte: { type: 'string' },
      numero: { type: 'string' },
      data: { type: 'string' },
      valuta: { type: 'string' },
      totale: { type: 'number' },
      imponibile: { type: 'number' },
      iva: { type: 'number' },
      ritenuta: { type: 'number' },
      scadenza: { type: 'string' },
      descrizione: { type: 'string' },
      voce: { type: 'string' },
      dubbi: { type: 'string' },
    },
    required: ['tipoDocumento', 'direzione', 'controparte', 'idFiscaleControparte', 'numero', 'data', 'valuta', 'totale', 'imponibile', 'iva', 'ritenuta', 'scadenza', 'descrizione', 'voce', 'dubbi'],
    additionalProperties: false,
  };
  function istruzioni(contesto) {
    const voci = (contesto.voci || []).map((v) => `- ${v.codice} (${v.tipo}): ${v.nome}`).join('\n');
    return `Leggi il documento allegato e restituisci i dati della fattura.

Chi usa il programma è ${contesto.azienda || "l'azienda"}${contesto.idFiscale ? `, partita IVA o codice fiscale ${contesto.idFiscale}` : ''}.
- direzione: "ricevuta" se l'ha emessa un fornitore verso di noi, "emessa" se l'abbiamo emessa noi; "non so" se dal documento non si capisce.
- controparte e idFiscaleControparte: l'altra parte (il fornitore per una ricevuta, il cliente per una emessa), con la sua partita IVA, VAT number o codice fiscale; stringa vuota se manca.
- data e scadenza nel formato AAAA-MM-GG; stringa vuota se non ci sono. La scadenza è la data entro cui pagare, se il documento la indica.
- valuta: codice ISO a tre lettere (EUR, USD, GBP...).
- totale: l'importo totale del documento, IVA compresa, nella valuta del documento. imponibile, iva e ritenuta d'acconto: 0 se non ci sono. Importi sempre positivi, anche per le note di credito.
- descrizione: in una riga, che cosa è stato venduto o comprato (per esempio "abbonamento mensile Zapier").
- voce: il codice della voce più adatta tra queste, oppure stringa vuota se nessuna va bene:
${voci || '(nessuna voce disponibile)'}
- dubbi: in italiano, che cosa non sei riuscito a leggere o hai dedotto; stringa vuota se è tutto chiaro.
Se il documento non è una fattura (per esempio una ricevuta di bonifico), indicalo in tipoDocumento e in dubbi.
Non inventare: un campo che non trovi resta vuoto o a 0.`;
  }
  function costruisciRichiesta(base64, contesto, modello = MODELLO) {
    return {
      model: modello,
      max_tokens: 16000,
      // se il modello rifiuta, l'API ripete la richiesta su un modello di riserva scelto da lei
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } },
          { type: 'text', text: istruzioni(contesto) },
        ],
      }],
    };
  }
  const intestazioni = (chiave) => ({
    'content-type': 'application/json',
    'x-api-key': chiave,
    'anthropic-version': '2026-10-21',
    'anthropic-beta': 'server-side-fallback-2026-07-01',
    'anthropic-dangerous-direct-browser-access': 'true', // l'app chiama l'API dal browser di chi la usa, con la sua chiave
  });

  // ---------- risposta ----------
  const dataValida = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') && !isNaN(Date.parse(d)) ? d : '');
  const importo = (n) => (typeof n === 'number' && isFinite(n) ? Math.round(Math.abs(n) * 100) / 100 : 0);
  function interpretaRisposta(risposta, contesto = {}) {
    if (risposta.stop_reason === 'refusal') throw new Error("L'AI si è rifiutata di leggere questo documento.");
    if (risposta.stop_reason === 'max_tokens') throw new Error("La risposta dell'AI si è interrotta prima della fine. Riprova.");
    const testo = (risposta.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    let x;
    try { x = JSON.parse(testo); } catch (e) { throw new Error("La risposta dell'AI non è leggibile."); }
    const avvisi = [];
    const notaCredito = x.tipoDocumento === 'nota di credito';
    if (x.tipoDocumento === 'ricevuta o scontrino' || x.tipoDocumento === 'altro') avvisi.push(`Secondo l'AI non è una fattura (${x.tipoDocumento}).`);
    let direzione = String(x.direzione || '').toLowerCase();
    if (direzione !== 'ricevuta' && direzione !== 'emessa') { direzione = 'ricevuta'; avvisi.push("L'AI non ha capito se la fattura è ricevuta o emessa: controlla il tipo."); }
    const valuta = String(x.valuta || 'EUR').toUpperCase().trim() || 'EUR';
    const estera = valuta !== 'EUR';
    const tot = importo(x.totale);
    if (estera) avvisi.push(`Importi in ${valuta}: serve il totale in euro, come è stato addebitato. Sceglilo tra i movimenti proposti o scrivilo.`);
    if (!tot && !estera) avvisi.push("L'AI non ha trovato il totale.");
    const data = dataValida(x.data);
    if (!data) avvisi.push("L'AI non ha trovato la data.");
    if (x.dubbi) avvisi.push('Dubbi dell\'AI: ' + x.dubbi);
    const tipo = notaCredito ? null : direzione === 'ricevuta' ? 'uscita' : 'entrata';
    const voce = (contesto.voci || []).find((v) => v.codice === x.voce && (!tipo || v.tipo === tipo));
    const nota = [x.descrizione, estera && tot ? `totale ${tot.toFixed(2).replace('.', ',')} ${valuta}` : ''].filter(Boolean).join('; ');
    return {
      dati: {
        direzione, tipoDoc: notaCredito ? 'TD04' : 'TD01',
        controparte: String(x.controparte || '').trim(), idFiscale: String(x.idFiscaleControparte || '').trim(),
        numero: String(x.numero || '').trim(), data, scadenza: dataValida(x.scadenza),
        totale: estera ? '' : tot, iva: estera ? '' : importo(x.iva), ritenuta: estera ? '' : importo(x.ritenuta),
        voceId: voce ? voce.id : null, nota,
        ...(estera ? { valuta, totaleValuta: tot, ivaValuta: importo(x.iva), ritenutaValuta: importo(x.ritenuta) } : {}),
      },
      avvisi,
    };
  }

  // ---------- lettura di un file ----------
  function inBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return root.btoa ? root.btoa(s) : Buffer.from(s, 'binary').toString('base64');
  }
  async function messaggioErrore(r) {
    let dettaglio = '';
    try { const j = await r.json(); dettaglio = (j.error && j.error.message) || ''; } catch (e) { /* risposta senza JSON */ }
    const imp = impostazioni(), chi = imp.fornitore || 'chi ti ha fornito il programma';
    // con la chiave fornita il cliente non può rimediare da solo: gli si dice a chi rivolgersi
    if (r.status === 401) return imp.fornita ? `La lettura con l'AI non è attiva. Avvisa ${chi}.` : 'La chiave dell\'API non è valida. Controllala nelle impostazioni.';
    if (r.status === 403) return imp.fornita ? `La lettura con l'AI è sospesa. Avvisa ${chi}.` : 'La chiave dell\'API non ha il permesso per questa richiesta.';
    if (r.status === 429) return 'Troppe richieste in poco tempo. Aspetta un minuto e riprova.';
    if (r.status === 413) return 'Il file è troppo grande.';
    if (/credit balance|spend limit|usage limit/i.test(dettaglio)) return imp.fornita ? `Le letture con l'AI disponibili sono finite. Avvisa ${chi}.` : 'Il credito dell\'account Anthropic è finito.';
    if (r.status >= 500) return 'Il servizio di Anthropic non risponde. Riprova più tardi.';
    return `Errore ${r.status}${dettaglio ? ': ' + dettaglio : ''}`;
  }
  /* file: { name, bytes: Uint8Array }. contesto: { azienda, idFiscale, voci: [{id, codice, nome, tipo}] } */
  async function leggiPDF(file, contesto) {
    const { chiave, modello } = impostazioni();
    if (!chiave) throw new Error('Manca la chiave dell\'API di Anthropic.');
    if (!/\.pdf$/i.test(file.name)) throw new Error('Non è un PDF.');
    if (file.bytes.length > MAX_MB * 1024 * 1024) throw new Error(`Il file supera i ${MAX_MB} MB.`);
    let r, risposta;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), Modulo.attesaMassima);
    try {
      r = await Modulo.fetch(URL_API, { method: 'POST', headers: intestazioni(chiave), body: JSON.stringify(costruisciRichiesta(inBase64(file.bytes), contesto, modello)), signal: stop.signal });
      if (r.ok) risposta = await r.json();
    } catch (e) {
      throw new Error(stop.signal.aborted ? `Anthropic non ha risposto entro ${Math.round(Modulo.attesaMassima / 1000)} secondi. Riprova.` : 'Nessuna connessione con Anthropic. Controlla internet.');
    } finally { clearTimeout(timer); }
    if (!r.ok) throw new Error(await messaggioErrore(r));
    const esito = interpretaRisposta(risposta, contesto);
    esito.dati.file = file.name;
    return esito;
  }

  const Modulo = {
    nome: 'Lettura dei PDF con l\'AI', MODELLO, impostazioni, salvaImpostazioni, configurato, informato, segnaInformato,
    costruisciRichiesta, interpretaRisposta, leggiPDF, SCHEMA,
    fetch: (...a) => root.fetch(...a), // sostituibile nel collaudo
    attesaMassima: 120000, // millisecondi
  };
  root.ModuliAI = root.ModuliAI || {};
  root.ModuliAI.pdfFatture = Modulo;
  if (typeof module !== 'undefined' && module.exports) module.exports = Modulo;
})(typeof window !== 'undefined' ? window : globalThis);
