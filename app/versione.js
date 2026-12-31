/* Mini gestionale - numero di versione e novità. La prima riga dell'elenco è la versione in uso:
   il numero in testata e la sezione Versioni dell'Aiuto si leggono da qui.
   Numeri: 0.6.0 = funzioni nuove, 0.5.1 = solo correzioni, 1.0.0 = la prima data a un cliente. */
(function (root) {
  'use strict';
  const VERSIONI = [
    { numero: '0.19.0', data: '2026-12-31', novita: [
      'Spese per fornitore: dal Cruscotto vedi quanto hai pagato a ogni fornitore nell\'anno scelto. Puoi cercare un nome, filtrare per voce, aprire i singoli pagamenti ed esportare in Excel.',
      'Non servono le fatture: se mancano, l\'app ricava il nome dalla descrizione del movimento. Il totale coincide con le uscite del Cruscotto.',
      'Se un fornitore compare con due nomi, scrivi lo stesso nome e l\'app li unisce, anche per i prossimi movimenti. Puoi tornare indietro.'] },
    { numero: '0.18.0', data: '2026-12-30', novita: [
      'Timesheet per i progetti finanziati: in Progetti scrivi le ore di ogni persona, giorno per giorno, divise per work package, altri progetti, altre attività e assenze. Non servono le buste paga.',
      'Stampi il foglio del mese, o lo salvi in PDF, con lo spazio per le due firme. In fondo trovi ore e giorni-equivalenti. C\'è anche l\'Excel.',
      'L\'app ti segnala ore fuori dalle date del progetto, giornate oltre l\'orario, lavoro nei festivi, descrizioni mancanti e più di 215 giorni in un anno.',
      'Dopo la firma blocchi il mese. Se lo riapri per correggerlo, la riapertura resta scritta.'] },
    { numero: '0.17.0', data: '2026-12-30', novita: [
      'Puoi togliere un movimento della banca: in Movimenti premi "Togli il movimento". Se ricarichi lo stesso file non rientra.',
      'Doppioni: a volte la banca cambia il testo o la data di un movimento e l\'app lo prendeva per nuovo. Ora ti avvisa quando importi il file e ti mostra le coppie sospette in Movimenti.',
      'Note di credito: colleghi la nota alla fattura che storna. La fattura mostra quanto resta da pagare e, se l\'avevi già saldata, quanto ti devono rimborsare.',
      'Un pagamento per più fatture: metti la spunta sulle fatture e scegli il movimento. Se hai pagato di più o di meno, l\'app ti dice di quanto.',
      'Differenze: vedi le fatture pagate in parte o in più del dovuto. Puoi accettare la differenza, oppure usare l\'avanzo per un\'altra fattura.',
      'Conto dell\'IVA: in Fatture scegli "IVA", poi se versi ogni mese o ogni tre mesi. L\'app stima quanto tenere da parte ed entro quando versarlo.'] },
    { numero: '0.16.0', data: '2026-12-30', novita: [
      'Notule: in Fatture premi "Aggiungi una notula" per prestazioni occasionali e diritti d\'autore. Scrivi il compenso e l\'app calcola ritenuta e importo da pagare, senza IVA. Ogni tipo ha la sua voce.',
      'Conto delle ritenute: in Fatture scegli "Ritenute". Vedi quanto versare con l\'F24 per ogni mese di pagamento, diviso tra occasionali, diritto d\'autore e professionisti, e segni i mesi già versati.',
      'Nello stesso conto trovi le ritenute che i clienti hanno trattenuto a te. L\'Excel dell\'anno ha un foglio Ritenute.'] },
    { numero: '0.15.2', data: '2026-12-29', novita: [
      'Voci e regole ha un menu in alto: scegli tra Regole, Voci e Progetti senza scorrere tutta la pagina.'] },
    { numero: '0.15.1', data: '2026-12-29', novita: [
      'Corretto: molte carte di credito scrivono le spese in positivo e l\'app le prendeva per entrate. Ora se ne accorge quando importi il file e propone di invertire i segni.',
      'Se hai già importato una carta con i segni sbagliati, premi "Inverti i segni" accanto a quell\'importazione. Le voci scelte a mano restano.',
      'Se il saldo di una carta è positivo, l\'app ti avvisa nel Cruscotto e in Conti ti dice la causa probabile.'] },
    { numero: '0.15.0', data: '2026-12-29', novita: [
      'Progetti: per ognuno vedi entrate, spese, personale, risultato e budget usato. Se il progetto riceve un contributo, vedi anche la quota che resta scoperta. Li attivi da Impostazioni, in Voci e regole.',
      'Attribuisci a un progetto i movimenti, uno alla volta o più insieme, e le fatture. Se una spesa riguarda più progetti, la dividi.',
      'Ripartisci il lavoro delle persone in percentuale, mese per mese. Il costo viene dalla busta paga.',
      'Quando un progetto finisce lo chiudi: sparisce dai menu e conserva i suoi conti. Puoi esportare i progetti in Excel.'] },
    { numero: '0.14.0', data: '2026-12-29', novita: [
      'L\'app abbina anche le fatture emesse fino a 15 giorni dopo il pagamento, come al ristorante, se trova lo stesso importo e il nome del fornitore. Cerca gli abbinamenti anche dopo l\'importazione della banca e quando aggiungi una fattura a mano.',
      'Una fattura senza voce prende quella del movimento che la paga: non devi più sceglierla due volte.',
      'Se un\'uscita della banca è uguale al totale delle spese della carta, nella scheda Classifica l\'app ti chiede se è l\'addebito della carta. Con un clic eviti di contare due volte le spese.',
      'Fatture in dollari o altra valuta: l\'app cerca il pagamento tra i movimenti e ti propone l\'importo in euro.',
      'Se separi una fattura da un movimento, l\'app non li abbina di nuovo da sola.'] },
    { numero: '0.13.0', data: '2026-12-28', novita: [
      'Nella scheda Cassa puoi esportare in Excel i movimenti dell\'anno, con saldo iniziale, entrate, uscite, saldo dopo ogni movimento e totali.'] },
    { numero: '0.12.0', data: '2026-12-24', novita: [
      'Tre voci nuove per le società: versamenti dei soci in capitale, dividendi ai soci, trattamento di fine mandato. Se usi già il modello Piccola impresa, le aggiungi con un pulsante in Voci e regole.',
      'Fondo TFR: quando una persona lascia l\'azienda e il TFR è stato pagato, metti la spunta sulla sua ultima busta e il totale si aggiorna. Se qualcuno non ha buste da almeno due mesi, l\'app te lo segnala.',
      'Corretto: una busta scritta a mano non fa più contare due volte il fondo TFR di chi ha già buste lette da PDF.'] },
    { numero: '0.11.0', data: '2026-12-23', novita: [
      'Puoi condividere i numeri con chi non usa il gestionale: in Esporta e backup scegli tra Sintesi, Andamento completo e Incassi e pagamenti. L\'app crea una pagina di sola lettura, con l\'anteprima prima di salvarla.',
      'Corretto: nella scheda Fatture le note di credito aperte si tolgono dal totale da pagare o da incassare. Prima si sommavano.'] },
    { numero: '0.10.0', data: '2026-12-23', novita: [
      'Puoi proteggere con una password le copie fuori dal computer. La crea l\'app, con un foglio da stampare e conservare. Per lavorare ogni giorno non serve.',
      'Nell\'Aiuto trovi "Proteggere i dati", con le cose da controllare sul computer e sui servizi online.'] },
    { numero: '0.9.1', data: '2026-12-23', novita: [
      'Le istruzioni per scegliere dove tenere le copie sono diverse per Windows e per Mac.'] },
    { numero: '0.9.0', data: '2026-12-23', novita: [
      'Copia fuori dal computer: scegli Google Drive, Dropbox, OneDrive, iCloud o una chiavetta e l\'app ci scrive una copia al giorno. Se le copie si fermano, te lo dice nel Cruscotto.',
      'Per tornare indietro scegli il giorno da un elenco, con il numero di movimenti e il saldo dei conti.',
      'Oltre agli ultimi 30 giorni di lavoro, l\'app conserva l\'ultima copia di ogni mese.',
      'Con un computer nuovo ritrovi i dati premendo "Recupera da una copia". Se il file dei dati si rovina, riparti da una copia con un clic.'] },
    { numero: '0.8.0', data: '2026-12-23', novita: [
      'Menu più corto: Conti, Voci e regole ed Esporta e backup sono sotto Impostazioni.',
      'Nel Cruscotto le cose da fare stanno a parte e non hanno più una data. Le date restano solo alle scadenze vere: fiscali, fatture e quelle che aggiungi tu.',
      'Se hai nascosto la guida iniziale, puoi riaprirla da Aiuto, in "Primi passi".',
      'I bordi dei campi si vedono meglio.',
      'Le conferme in basso non bloccano più i pulsanti che coprono.'] },
    { numero: '0.7.1', data: '2026-12-23', novita: [
      'I messaggi di errore restano a schermo finché li chiudi o correggi. Il campo da sistemare ha un bordo rosso e il cursore è già lì.',
      'Chi usa un lettore di schermo sente i messaggi e il nome di ogni campo.',
      'Puoi raggiungere da tastiera i pulsanti per caricare i file.'] },
    { numero: '0.7.0', data: '2026-12-23', novita: [
      'Ricerca nei menu delle voci: scrivi una parola o un codice. In cima trovi le voci che hai usato di recente.',
      'In Classifica, dopo ogni scelta il cursore passa al gruppo successivo. Puoi fare tutto da tastiera.'] },
    { numero: '0.6.0', data: '2026-12-23', novita: [
      'Cruscotto riordinato: i numeri in cima e le cose da fare in un solo riquadro.',
      'Grafico con i valori sull\'asse, colori più facili da distinguere e importi del mese al passaggio del mouse.',
      'Tabella "Mese per mese": la voce e il totale dell\'anno restano fermi mentre scorri i mesi.',
      'I movimenti da classificare hanno una riga nelle tabelle per voce, e il totale coincide con quello in cima.'] },
    { numero: '0.5.1', data: '2026-12-22', novita: [
      'Le regole nate da un gruppo usano il nome di chi paga o incassa. Se il testo è troppo generico, come "bonifico a favore", l\'app ti avvisa e toglie la spunta da "Ricorda".',
      'L\'app chiede conferma prima di mettere un\'uscita in una voce di entrata, o il contrario.'] },
    { numero: '0.5.0', data: '2026-12-22', novita: [
      'Dati salvati in una cartella scelta da te, con una copia per ogni giorno di lavoro (Chrome ed Edge).',
      'Scheda Personale: lettura delle buste paga in PDF.',
      'Pulsante "Dividi" per ripartire un movimento su più voci.',
      'Sottovoci e, nel modello Piccola impresa, riga del conto economico per ogni voce.',
      'Scheda Cassa per chi vende al dettaglio.',
      'Numero di versione accanto al nome dell\'app.'] },
    { numero: '0.4.0', data: '2026-12-21', novita: [
      'Scheda Fatture: lettura degli XML e abbinamento ai pagamenti.',
      'Lettura delle fatture in PDF con l\'AI, facoltativa.',
      'Prossimi adempimenti in forma compatta, con le fatture da saldare.'] },
    { numero: '0.3.0', data: '2026-12-20', novita: [
      'Prossimi adempimenti nel Cruscotto.',
      'Classificazione in blocco dalla scheda Movimenti.',
      'Riconoscimento dell\'elenco di PayPal.',
      'Pagina Aiuto.'] },
    { numero: '0.2.0', data: '2026-12-18', novita: [
      'Percorso guidato per cominciare.',
      'Scheda Classifica, con i movimenti simili raggruppati.',
      'Regole già incluse e promemoria del backup.'] },
    { numero: '0.1.0', data: '2026-12-17', novita: [
      'Prima versione: conti, importazione da Excel e CSV, carte di credito, voci e regole, cruscotto, esportazione in Excel e backup.'] },
  ];
  const VERSIONE = VERSIONI[0].numero;
  if (typeof module !== 'undefined' && module.exports) { module.exports = { VERSIONE, VERSIONI }; return; }
  root.VERSIONE = VERSIONE;
  const giorno = (d) => new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
  root.AIUTO.push(['versioni', 'Versioni', `
    <p>Stai usando la versione <b>${VERSIONE}</b>. Se segnali un problema, scrivi anche questo numero.</p>
    ${VERSIONI.map((v) => `<p><b>${v.numero}</b> <span class="tenue">- ${giorno(v.data)}</span></p><ul>${v.novita.map((n) => `<li>${n}</li>`).join('')}</ul>`).join('')}`]);
})(typeof window !== 'undefined' ? window : globalThis);
