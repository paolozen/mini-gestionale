/* Mini gestionale - testi della pagina Aiuto. Ogni sezione: [id, titolo, html]. */
window.AIUTO = [
  ['inizio', 'Primi passi', `
    <p>Le schede che usi di rado, cioè Conti, Voci e regole ed Esporta e backup, sono nel menu Impostazioni in alto.</p>
    <ol>
      <li><b>Aggiungi i conti.</b> Nella scheda Conti inserisci la banca, poi PayPal, le carte di credito e la cassa, se le usi. Per ogni conto scrivi il saldo iniziale e il giorno a cui si riferisce.</li>
      <li><b>Importa i movimenti.</b> Scarica l'elenco dal sito della banca in Excel o CSV e caricalo nella scheda Importa.</li>
      <li><b>Classifica.</b> Assegna una voce a ogni gruppo di movimenti simili.</li>
      <li><b>Verifica il saldo.</b> Nella scheda Conti scrivi il saldo che leggi sull'estratto: se coincide, i movimenti ci sono tutti.</li>
      <li><b>Controlla dove salvi i dati.</b> Con Chrome o Edge scegli una cartella e l'app salva da sola. Con Safari o Firefox salva un backup dalla scheda Esporta e backup.</li>
    </ol>`],
  ['mese', 'Ogni mese', `
    <ol>
      <li>Apri il Cruscotto e guarda i prossimi adempimenti.</li>
      <li>Importa i movimenti del mese finito, un conto alla volta. Se il periodo si sovrappone a quello già caricato, l'app salta i doppioni e ti mostra i movimenti che forse ci sono già.</li>
      <li>Classifica i movimenti che le regole non hanno riconosciuto.</li>
      <li>Nel Cruscotto controlla che non ci siano avvisi sulle copie di sicurezza. Se usi una chiavetta, collegala. Se usi Safari o Firefox, salva un backup.</li>
    </ol>`],
  ['cruscotto', 'Leggere il Cruscotto', `
    <p>In cima trovi entrate, uscite, risultato e liquidità dell'anno scelto in alto a destra. Sotto ci sono le cose da fare, con i pulsanti per aprirle.</p>
    <p><b>Il grafico</b> confronta entrate e uscite mese per mese. Passa il mouse su un mese, o raggiungilo con il tasto Tab, e sotto il grafico leggi i suoi importi.</p>
    <p><b>Entrate e uscite per voce.</b> Premi il nome di una voce per vedere i suoi movimenti. La riga "Da classificare" raccoglie quelli ancora senza voce: premila per sistemarli.</p>
    <p><b>Spese per fornitore.</b> Premi il pulsante accanto a "Uscite per voce" per vedere quanto hai pagato a ogni fornitore nell'anno scelto, IVA compresa e meno i rimborsi. L'app prende il nome dalla fattura collegata; se manca, lo ricava dalla descrizione del movimento. Apri un fornitore per vedere i pagamenti. Se lo trovi con due nomi, scrivi in uno il nome dell'altro: l'app li unisce. F24, spese di banca e buste paga stanno in fondo, su una riga a parte.</p>
    <p><b>Mese per mese.</b> Se i dodici mesi non entrano nello schermo, scorri la tabella di lato.</p>`],
  ['adempimenti', 'Prossimi adempimenti', `
    <p>Li trovi nel Cruscotto, sotto i numeri dell'anno. Prima ci sono le cose da fare, poi le tre scadenze più urgenti. Per vedere le altre premi "Tutte le scadenze". "Riduci" richiude l'elenco.</p>
    <p><b>Da fare:</b> l'app ti ricorda di importare i movimenti quando il mese è finito, classificare, verificare i saldi e, se non hai scelto una cartella, salvare il backup. Ti avvisa anche se manca la copia fuori dal computer o se si è fermata. Queste cose non hanno una data: falle quando puoi. Quando hai finito, la riga sparisce. Se in un mese un conto non ha avuto movimenti, premi "Fatto".</p>
    <p><b>Scadenze fiscali:</b> premi "Scegli le scadenze" e spunta quelle che ti riguardano. Se non sai quali sono, chiedi al commercialista. Dopo il versamento o l'invio premi "Fatto".</p>
    <p><b>Fatture:</b> una fattura con una scadenza compare 60 giorni prima e resta lì finché non abbini il pagamento. Le scadute da pagare stanno su una riga sola, con il totale; lo stesso vale per quelle da incassare. "Apri" ti porta alla scheda Fatture con l'elenco già filtrato.</p>
    <p>I colori delle scadenze indicano quanto manca:</p>
    <ul class="legenda-scadenze">
      <li><span class="scadenza scaduto">Scaduto</span> la data è passata</li>
      <li><span class="scadenza vicino">Vicino</span> scade entro 7 giorni</li>
      <li><span class="scadenza avvicina">Si avvicina</span> mancano da 8 a 30 giorni</li>
      <li><span class="scadenza lontano">Lontano</span> mancano più di 30 giorni</li>
    </ul>
    <p>Puoi aggiungere scadenze tue, anche ripetute ogni mese, trimestre o anno: un affitto, una rata, un'assicurazione.</p>
    <p class="aiuto"><b>Attenzione.</b> L'app usa le date ordinarie e le sposta al primo giorno lavorativo. Non conosce le proroghe e i casi particolari, e non controlla se hai pagato. Per le date definitive fa fede il commercialista.</p>`],
  ['importa', 'Importare i movimenti', `
    <p>L'app legge file Excel (.xlsx, .xls) e CSV. Scegli il conto, carica il file e controlla l'anteprima: sopra ogni colonna vedi come l'app la userà. Se una colonna ha il ruolo sbagliato, correggila. L'app ricorda la scelta per quel conto.</p>
    <p><b>PayPal:</b> scarica il report delle attività in CSV e caricalo sul conto PayPal. Se scegli un conto di altro tipo, l'app ti avvisa.</p>
    <p><b>Carte di credito:</b> indica la colonna con la data di addebito, se c'è. L'app conta la spesa nel giorno in cui i soldi escono dalla banca. Se il file scrive le spese in positivo, nell'anteprima trovi la spunta "Inverti i segni" già messa: controlla che l'esempio sia una spesa.</p>
    <p>Hai caricato il file sbagliato? Nella scheda Importa premi "Annulla" accanto a quell'importazione.</p>`],
  ['classifica', 'Classificare', `
    <p>La scheda Classifica raggruppa i movimenti simili. Scegli una voce e l'app la assegna a tutto il gruppo. Se lasci la spunta su "Ricorda", crea anche una regola: varrà per i prossimi movimenti che contengono il testo in grassetto.</p>
    <p><b>Cercare una voce.</b> Apri il menu e scrivi una parola, per esempio "luce", oppure il codice. Premi Invio per scegliere la voce evidenziata, Esc per chiudere. Se non scrivi niente, in cima trovi le voci che hai usato di recente.</p>
    <p>Dopo la scelta l'app ti porta al gruppo successivo: scrivi la prossima parola senza toccare il mouse.</p>
    <p>Se il testo in grassetto è troppo generico, per esempio "bonifico", l'app ti avvisa e toglie la spunta. Una regola così prenderebbe movimenti diversi. Trovi lo stesso avviso nella scheda Voci e regole, accanto alle regole che hai già creato.</p>
    <p><b>Uscite tra le entrate.</b> Se metti un'uscita in una voce di entrata, il totale delle entrate scende. L'app ti chiede conferma, e fa lo stesso per un'entrata in una voce di uscita. Conferma per un rimborso o uno storno.</p>
    <p>Se un gruppo contiene cose diverse, aprilo con la freccia e scegli la voce movimento per movimento. Succede spesso con gli F24, che possono contenere IVA, ritenute e contributi.</p>
    <p><b>Dividere un movimento su più voci.</b> Premi "Dividi", nella scheda Movimenti o nell'elenco aperto di un gruppo. Per un F24 copia dal modello gli importi di IVA, ritenute e contributi, e scegli la voce di ognuno. Puoi lasciare vuoto un importo: l'app ci mette il resto. I crediti compensati si scrivono con il meno, sulla voce a cui si riferiscono. Per salvare, la somma deve essere uguale al movimento.</p>
    <p>La volta dopo, su un movimento simile, l'app ripropone le stesse voci e tu scrivi solo gli importi. Per tornare indietro premi "Rimetti su una voce sola".</p>
    <p><b>Per classificarne molti insieme</b> vai nella scheda Movimenti, cerca una parola (per esempio "abbonamento"), scegli la voce e premi "Classifica tutti".</p>
    <p><b>Le sottovoci</b> mostrano il dettaglio di una voce, per esempio corsi e ritiri dentro i ricavi. Puoi usarle solo dove ti servono: il totale della voce le comprende. Nel Cruscotto premi la freccia accanto a una voce per vederle.</p>
    <p>Per dettagliare movimenti già classificati, vai in Movimenti e filtra per voce. Cerca una parola, scegli la sottovoce e premi "Assegna a tutti". Con "Ricorda" l'app fa lo stesso alle prossime importazioni.</p>
    <p>Nella scheda Voci e regole, alla parte Voci, puoi rinominare le sottovoci, toglierle o aggiungerne altre. Se ne togli una, i suoi movimenti tornano nella voce. Se il tuo archivio non ha ancora le sottovoci, lì trovi il pulsante "Aggiungi le sottovoci pronte".</p>
    <p><b>Soci e amministratori.</b> Il modello Piccola impresa ha una voce per i versamenti dei soci in capitale, una per i dividendi e una per il trattamento di fine mandato. Usale solo quando i soldi entrano o escono dal conto: mettere utili a riserva non è un movimento. Se un socio presta soldi alla società, usa "Finanziamenti ricevuti". Se le tre voci non ci sono, premi "Aggiungi le voci per le società" in Voci e regole.</p>
    <p>Puoi annullare l'ultima scelta con il pulsante che compare in alto. Trovi le regole nella scheda Voci e regole: se cambi la voce di una regola, l'app sposta i movimenti che quella regola aveva classificato. Le scelte fatte a mano restano come sono.</p>`],
  ['cassa', 'Cassa e contanti', `
    <p>Se vendi al dettaglio o paghi in contanti, aggiungi nella scheda Conti un conto di tipo "Cassa". Nel saldo iniziale scrivi i contanti che avevi quel giorno. Compare la scheda Cassa.</p>
    <p><b>Incassi e spese.</b> A fine giornata scrivi il totale incassato in contanti. Lascia fuori i pagamenti con carta: arrivano con l'estratto della banca e li conteresti due volte.</p>
    <p><b>Versamenti e prelievi.</b> Importa i movimenti della banca e l'app li riporta in cassa. Se la banca usa una descrizione che l'app non riconosce, assegna a quel movimento la voce "Contanti versati in banca o prelevati". Non riscriverli nella scheda Cassa.</p>
    <p><b>Contare i contanti.</b> Scrivi quanto c'è in cassa e l'app ti dice se manca qualcosa. Ti avvisa anche se il saldo di un giorno va sotto zero.</p>
    <p><b>Esportare i movimenti.</b> Sopra l'elenco premi "Esporta in Excel". Il file contiene tutti i movimenti di cassa dell'anno scelto in alto a destra, con il saldo iniziale, il saldo dopo ogni movimento e i totali. Se hai più casse, esporta quella che stai guardando.</p>
    <p class="aiuto"><b>Attenzione.</b> La scheda Cassa non sostituisce il registratore telematico né il registro dei corrispettivi. Gli importi comprendono l'IVA.</p>`],
  ['fatture', 'Fatture ricevute ed emesse', `
    <p>Nella scheda Fatture tieni il registro delle fatture che ricevi dai fornitori e di quelle che emetti ai clienti. Per ognuna vedi quanto resta da pagare o da incassare e se è scaduta.</p>
    <p><b>Fatture elettroniche.</b> Scarica gli XML dal cassetto fiscale o dal tuo programma di fatturazione e premi "Carica XML". Puoi caricare più file insieme, i file firmati (.p7m) e gli zip. Scrivi prima la partita IVA o il codice fiscale dell'azienda: l'app la usa per capire se una fattura l'hai ricevuta o emessa.</p>
    <p><b>Fatture in PDF</b>, per esempio quelle dei fornitori esteri: premi "Aggiungi a mano" e compila fornitore, numero, data e totale. Se c'è una ritenuta d'acconto, scrivila: l'app si aspetta un pagamento pari al totale meno la ritenuta. Se la fattura è in un'altra valuta, premi "Cerca l'importo tra i movimenti" per avere gli euro usciti dalla banca. Del PDF l'app tiene solo il nome, per ritrovarlo nella tua cartella.</p>
    <p><b>Abbinare i pagamenti.</b> Quando carichi le fatture o importi la banca, l'app abbina da sola i casi sicuri: stesso importo e nome della controparte nella descrizione. Accetta anche un pagamento fatto fino a 15 giorni prima della fattura, come al ristorante. Se trova più movimenti adatti e vicini tra loro, lascia scegliere a te. Per le altre premi "Abbina" sulla riga: l'app ti propone i movimenti con l'importo giusto. Se il pagamento è arrivato in più rate, cerca la controparte tra gli altri movimenti e abbinali uno alla volta.</p>
    <p><b>Un pagamento per più fatture.</b> Metti la spunta accanto alle fatture. L'app cerca un movimento con lo stesso totale, oppure con il nome della controparte e un importo vicino, e ti dice la differenza. Premi "Abbina a tutte". Se hai pagato meno del dovuto, l'app salda prima le fatture più vecchie e lascia la differenza sull'ultima. Se le fatture hanno voci diverse, il movimento si divide da solo.</p>
    <p><b>Importo diverso.</b> Se hai pagato 105 euro una fattura da 100, apri la fattura: trovi il movimento sotto "Stesso nome, importo diverso". Dopo averlo abbinato vedi i 5 euro in più. Premi "Accetta la differenza" se per te va bene così, oppure "Libera l'avanzo" se quei soldi pagano un'altra fattura. Con il filtro "Con differenze" vedi le fatture che non tornano.</p>
    <p><b>Note di credito.</b> Apri la nota e premi "Collega" accanto alla fattura che storna. Se l'XML della nota cita il numero della fattura, l'app le collega da sola. Dopo il collegamento guarda solo la fattura: su 100 euro con una nota da 80 ne restano 20. Se avevi già pagato 100, l'app segna 80 euro da rimborsare e abbina il rimborso alla nota quando arriva.</p>
    <p>Se dai una voce alla fattura, il movimento abbinato prende la stessa voce. Le regole non la cambiano. Una voce scelta a mano sul movimento resta com'è. Se la fattura non ha una voce, prende quella del movimento.</p>
    <p><b>Lettura dei PDF con l'AI</b> (modulo facoltativo: se il pulsante "Leggi PDF con l'AI" non c'è, il tuo programma non lo ha). Di solito te lo attiva chi ti ha fornito il programma; altrimenti, la prima volta, inserisci la tua chiave dell'API di Anthropic. Scegli uno o più PDF: l'AI ne legge controparte, numero, date, importi e propone una voce. Per ogni PDF si apre il modulo già compilato. Confrontalo con il documento, correggi e premi "Aggiungi", oppure "Salta questo PDF". Per le fatture in valuta estera l'app cerca il pagamento tra i movimenti: premi "Usa" accanto a quello giusto e inserisce il totale in euro. Se la banca non è ancora importata, importala prima o scrivi tu l'importo. I PDF escono dal computer e vanno ad Anthropic, e ogni lettura costa qualche centesimo.</p>
    <p>Le fatture con una scadenza compaiono anche tra i prossimi adempimenti del Cruscotto. Una fattura senza scadenza non risulta mai scaduta: se la conosci, scrivila con "Modifica".</p>`],
  ['doppioni', 'Doppioni e movimenti da togliere', `
    <p>Se ricarichi un file, l'app salta i movimenti identici a quelli che hai già: stesso conto, data, importo e descrizione. Alcune banche però cambiano il testo o spostano la data di qualche giorno, per esempio quando un pagamento passa da provvisorio a definitivo.</p>
    <p><b>Quando importi.</b> L'app elenca i movimenti che forse ci sono già, accanto a quelli registrati. Lascia fuori quelli con una descrizione simile. Se la descrizione è diversa li importa, perché possono essere due spese vere dello stesso importo. Controlla e cambia le spunte.</p>
    <p><b>Doppioni già importati.</b> In Movimenti compare un avviso: premi "Controlla" per vedere le coppie. Togli il movimento in più, oppure premi "Non è un doppione".</p>
    <p><b>Togliere un movimento.</b> Premi "Togli il movimento" sotto la voce. Il saldo del conto cambia e la fattura abbinata torna da saldare. Dopo, confronta il saldo con quello della banca. Se ricarichi il file, il movimento tolto resta fuori, a meno che tu non scelga di riprenderlo.</p>`],
  ['iva', 'Conto dell\'IVA', `
    <p>In Fatture scegli "IVA" nel menu in alto e indica se versi ogni mese o ogni tre mesi. Per ogni periodo l'app sottrae dall'IVA delle fatture emesse quella che recuperi sulle ricevute. Un credito passa al periodo dopo.</p>
    <p><b>Dati da scrivere.</b> Il credito che avevi a inizio anno, l'acconto versato a dicembre e la parte di IVA che recuperi di solito. Per una singola fattura, come un'auto o un ristorante, apri la fattura e cambia la percentuale. Lì puoi anche spostare l'IVA a un mese successivo.</p>
    <p><b>Versamento ogni tre mesi.</b> L'app aggiunge l'1% di interessi. Togli la spunta se il commercialista ti dice che non li devi.</p>
    <p><b>Segna versata.</b> L'app non legge gli F24: quando hai versato, segnalo tu. Se tra gli adempimenti del Cruscotto segui la scadenza dell'IVA, accanto alla data vedi l'importo stimato.</p>
    <p class="aiuto">È una stima. Conta la data della fattura e non segue l'IVA per cassa. Lascia fuori le fatture con IVA versata dal cliente, il reverse charge e i corrispettivi. L'importo da versare te lo dà il commercialista.</p>`],
  ['ritenute', 'Notule e ritenute', `
    <p><b>Notule.</b> Per una prestazione occasionale o un diritto d'autore premi "Aggiungi una notula", nella scheda Fatture. Scegli il tipo e scrivi il compenso lordo: l'app calcola la ritenuta e quanto devi pagare. Non c'è IVA. Aggiungi la marca da bollo solo se la rimborsi tu.</p>
    <p><b>Come calcola.</b> La ritenuta è il 20% del compenso per le prestazioni occasionali. Per il diritto d'autore è il 20% del 75% del compenso, oppure del 60% se chi lo cede ha meno di 35 anni. Se il commercialista ti indica un'altra cifra, scrivila al posto di quella calcolata.</p>
    <p><b>Notule già registrate come fatture.</b> Apri la fattura, premi "Modifica" e poi "È una notula". Il pagamento abbinato resta.</p>
    <p><b>Conto delle ritenute.</b> In Fatture scegli "Ritenute" nel menu in alto. L'app somma le ritenute in base al mese in cui hai pagato e indica la data dell'F24. Conta solo i pagamenti abbinati: se un documento è fuori dal conto, te lo dice. Quando hai versato, premi "Segna versate". Se poi abbini un altro pagamento di quel mese, vedi quanto resta.</p>
    <p><b>Ritenute subite.</b> Sono quelle che i clienti trattengono sulle tue fatture. Usale per controllare le certificazioni che ti mandano.</p>
    <p class="aiuto">Il conto non comprende le ritenute su dipendenti e amministratori, né i contributi INPS. Verifica gli importi con il commercialista prima di versare.</p>`],
  ['personale', 'Buste paga', `
    <p>Nella scheda Personale tieni le buste paga dei dipendenti e i compensi dell'amministratore. Per ogni mese vedi i netti da pagare, le trattenute da versare e il TFR.</p>
    <p><b>Leggere i PDF.</b> Premi "Leggi PDF" e scegli il file del consulente del lavoro, anche con più buste insieme. L'app lo legge su questo computer, senza AI e senza internet. Per ora riconosce le buste fatte con il programma JOB di Sistemi: il nome è scritto in fondo a ogni busta. Le altre e le scansioni si inseriscono con "Aggiungi a mano".</p>
    <p><b>Controllare.</b> L'app rifà le somme della busta e ti dice se i conti tornano. Se qualcosa non va, premi "Correggi". Confronta il netto con il PDF prima di aggiungere le buste.</p>
    <p><b>Abbinare i bonifici.</b> L'app cerca un'uscita uguale al netto, tra metà mese e circa il 20 del mese dopo. Se l'importo è diverso, per esempio perché hai pagato in due volte, apri "Dettagli" e scegli tu i movimenti. Un unico bonifico per più stipendi non si può ancora dividere.</p>
    <p><b>Costo del personale.</b> Comprende le competenze, senza i rimborsi spese, e il TFR maturato. I contributi dell'azienda di solito non sono in busta: chiedi al consulente il riepilogo mensile dei costi e scrivili con "Modifica". Finché mancano, l'app segnala che il costo è parziale.</p>
    <p><b>Fondo TFR.</b> È la somma dei fondi scritti nell'ultima busta di ogni persona. Quando qualcuno lascia l'azienda e il TFR è stato pagato, apri "Dettagli" della sua ultima busta e metti la spunta su "Rapporto finito, TFR pagato". Se una persona non ha buste da almeno due mesi e altre sì, l'app te lo segnala.</p>
    <p class="aiuto"><b>Riservatezza.</b> Il file dei dati contiene nomi, codici fiscali e stipendi. L'app non conserva il PDF né le singole righe della busta. Condividi la cartella solo con chi può vedere questi dati.</p>`],
  ['progetti', 'Progetti', `
    <p>Se lavori per progetti, o ricevi contributi per realizzarli, attiva la scheda: apri Impostazioni, Voci e regole, scegli "Progetti" nel menu in alto e premi "Attiva i progetti".</p>
    <p><b>Aggiungere un progetto.</b> Scrivi il nome. Cliente, date e budget sono facoltativi. Se c'è un contributo, metti la spunta e scrivi l'importo previsto: con il budget, l'app calcola la quota scoperta, cioè la parte del costo che paghi tu.</p>
    <p><b>Attribuire spese ed entrate.</b> In Movimenti e in Fatture scegli il progetto sotto la voce. Per attribuirne più d'uno, metti la spunta sui movimenti e scegli il progetto in alto. Se una spesa riguarda due progetti, premi "Dividi". Il pagamento di una fattura segue il progetto della fattura.</p>
    <p><b>Personale.</b> Nella scheda Progetti scrivi la percentuale di lavoro di ogni persona, mese per mese. "Copia dal mese prima" riprende le percentuali precedenti. L'app calcola il costo dalla busta paga: se attribuisci al progetto anche l'F24, lo conti due volte. Mancano i contributi dell'azienda? Scrivili nella busta, altrimenti il costo è parziale.</p>
    <p><b>IVA.</b> Se recuperi l'IVA, lascia la spunta "Conta gli importi senza IVA". L'app la toglie solo quando il movimento ha la fattura abbinata. Se non la recuperi, togli la spunta.</p>
    <p><b>Chiudere un progetto.</b> In "Dettagli" premi "Chiudi il progetto". Sparisce dai menu, ma i conti restano e puoi riaprirlo.</p>
    <p class="aiuto">Le spese generali, come affitto e utenze, non si ripartiscono da sole. L'Excel non sostituisce la rendicontazione: ogni bando ha le sue regole sulle spese ammesse. Contiene anche i nomi delle persone e il loro costo.</p>`],
  ['timesheet', 'Timesheet dei progetti', `
    <p>Serve a dimostrare quante ore una persona ha dedicato a un progetto finanziato. Lo trovi in fondo alla scheda Progetti.</p>
    <ol>
      <li><b>Completa il progetto.</b> In "Dettagli" premi "Modifica" e apri "Dati per il timesheet": acronimo, codice, CUP se previsto, work package e nome di chi controfirma.</li>
      <li><b>Aggiungi le persone.</b> Scrivi nome, ruolo e orario. Non servono le buste paga.</li>
      <li><b>Scrivi le ore.</b> Scegli persona, mese e progetto. Se la persona lavora a più progetti, cambia progetto e continua: le ore degli altri compaiono nella colonna "Altri progetti".</li>
      <li><b>Stampa e fai firmare.</b> A fine mese stampa un foglio per ogni progetto, o salvalo in PDF. Firmano la persona e chi la coordina, con la data vera.</li>
      <li><b>Blocca il mese.</b> Premi "Segna come firmato". Conserva i fogli firmati: l'app non li tiene.</li>
    </ol>
    <p><b>Quando scrivere le ore.</b> Ogni giorno o ogni settimana, da ciò che è stato fatto davvero. L'app non le ricava dalle percentuali del personale: un foglio ricostruito non regge a un controllo.</p>
    <p><b>Giorni-equivalenti.</b> Molti programmi europei contano i giorni. L'app divide le ore per quelle di una giornata a tempo pieno e non arrotonda. Nel rendiconto si arrotonda al mezzo giorno il totale del periodo.</p>
    <p><b>Massimo di 215 giorni.</b> Una persona a tempo pieno non può superarli in un anno, sommando i progetti UE. L'app somma tutti i progetti con un contributo, anche quelli non europei, quindi può avvisarti prima del necessario.</p>
    <p class="aiuto"><b>Prima di cominciare leggi le regole del tuo bando.</b> Alcuni enti impongono un modello loro: in quel caso usa questi numeri per compilarlo. Con i contributi a forfait il timesheet di solito non serve. Firmate su carta o con la firma digitale sul PDF: la spunta nell'app non vale come firma elettronica.</p>`],
  ['giroconti', 'Giroconti e carte di credito', `
    <p>Se sposti soldi da un tuo conto a un altro, usa la voce "Giroconto tra conti propri" per entrambi i movimenti. L'app li esclude da entrate e uscite.</p>
    <p>Quando aggiungi una carta di credito, l'app crea la voce "Addebito in banca della carta". Assegnala all'addebito mensile sul conto, così non conti due volte le spese della carta.</p>
    <p>Se l'app trova in banca un'uscita uguale al totale delle spese della carta, te la mostra nella scheda Classifica. Premi "Sì, è l'addebito" per confermare. Non cancellare quella riga dalla banca: senza, il saldo del conto non torna.</p>`],
  ['saldo', 'Se il saldo non torna', `
    <ul>
      <li>Controlla il saldo iniziale e la sua data: l'app conta i movimenti da quel giorno in poi.</li>
      <li>Cerca un periodo che non hai importato, per esempio tra un file e l'altro.</li>
      <li>Controlla di aver caricato ogni file sul conto giusto: lo vedi nell'elenco della scheda Importa.</li>
      <li>Se usi una carta di credito, verifica che l'addebito in banca abbia la voce della carta.</li>
      <li>Il saldo della carta dovrebbe essere zero o negativo. Se è positivo, in Conti leggi la causa probabile. Se l'app ha preso le spese per entrate, premi "Inverti i segni".</li>
    </ul>`],
  ['dati', 'Dove sono i dati e come salvarli', `
    <p><b>Con Chrome o Edge</b> l'app salva i dati in una cartella che scegli tu, nel file "dati mini gestionale.json". Lo aggiorna a ogni modifica: in alto a sinistra leggi l'ora dell'ultimo salvataggio. L'app non invia i dati a nessuno e funziona anche senza internet.</p>
    <p>Usa una cartella per ogni azienda. Quando riapri l'app, il browser può chiederti di confermare il permesso: premi "Apri i miei dati".</p>
    <p><b>Tornare indietro.</b> Hai cancellato o cambiato qualcosa per errore? Vai in Esporta e backup e premi "Vedi le copie". Scegli il giorno in cui era tutto a posto: per ogni copia leggi il numero di movimenti e il saldo dei conti. L'app conserva gli ultimi 30 giorni di lavoro e l'ultimo di ogni mese. Mette da parte anche i dati che stai sostituendo, così puoi ripensarci.</p>
    <p><b>Copia fuori dal computer.</b> Se il computer si rompe o viene rubato, perdi i dati e le copie che ci sono dentro. In Esporta e backup premi "Scegli un secondo posto" e indica una cartella di Google Drive, Dropbox, OneDrive o iCloud, oppure una chiavetta. L'app ci scrive una copia al giorno, da sola. Se la chiavetta è scollegata puoi continuare a lavorare: dopo 7 giorni senza copie l'app te lo ricorda nel Cruscotto.</p>
    <p>L'app non può sapere se il servizio ha caricato la copia online. Controllalo una volta dal telefono o dal suo sito. Le copie contengono tutti i movimenti e le buste paga: trattale come documenti riservati.</p>
    <p><b>Password delle copie.</b> Puoi proteggere le copie nel secondo posto con una password, che l'app crea per te. Stampa il foglio e conservalo lontano dal computer: senza la password nessuno può riaprirle. Per lavorare ogni giorno non serve. Se perdi il foglio ma hai ancora il computer, in Esporta e backup togli la password e mettine una nuova.</p>
    <p><b>Computer rotto o perso.</b> Apri l'app sul computer nuovo, premi "Recupera da una copia" e scegli la cartella delle copie. Poi scegli il giorno più recente e dove salvare i dati.</p>
    <p><b>Cambiare computer.</b> Copia la cartella sull'altro computer, apri l'app e premi "Apri la cartella dei dati".</p>
    <p><b>Più persone.</b> Potete usare la stessa cartella condivisa, una persona alla volta: prima di cominciare aspetta che la cartella sia sincronizzata. Se due persone modificano i dati insieme, l'app se ne accorge al salvataggio e ti chiede quale versione tenere. Non può unirle.</p>
    <p><b>Con Safari o Firefox</b> l'app non può scrivere in una cartella. I dati stanno nel browser e li perdi se cancelli i dati di navigazione: salva un backup a fine lavoro, dalla scheda Esporta e backup.</p>`],
  ['protezione', 'Proteggere i dati', `
    <p>Il file dei dati sul computer non ha una password: chi usa il tuo computer mentre è acceso può leggerlo. Controlla queste cose una volta.</p>
    <ul>
      <li><b>Password del computer.</b> Il computer deve chiederla all'accensione e quando torni dopo una pausa.</li>
      <li><b>Disco cifrato.</b> Se ti rubano il computer, chi lo prende non legge i file. Su Mac: Impostazioni di Sistema, Privacy e sicurezza, FileVault. Su Windows: Impostazioni, Privacy e sicurezza, "Crittografia dispositivo" o BitLocker. Quando attivi la cifratura ricevi una chiave di recupero: conservala fuori dal computer.</li>
      <li><b>Copie protette.</b> In Esporta e backup premi "Proteggi con una password", soprattutto se usi una chiavetta.</li>
      <li><b>Servizi online.</b> Per Google Drive, Dropbox e simili usa una password che non usi altrove e attiva la verifica in due passaggi. Controlla con chi hai condiviso la cartella.</li>
      <li><b>File che scarichi.</b> I backup e gli Excel finiscono nella cartella Download, senza password. Dopo averli usati, spostali o cancellali.</li>
    </ul>
    <p>Se registri le buste paga, qui ci sono dati personali dei dipendenti. Chiedi al tuo consulente quali misure servono.</p>`],
  ['condividere', 'Far vedere i numeri ad altri', `
    <p>In Esporta e backup premi "Scegli il cruscotto". L'app crea una pagina di sola lettura: chi la riceve la apre con un doppio clic, senza installare il gestionale e senza poter cambiare i tuoi dati.</p>
    <ul>
      <li><b>Sintesi,</b> per soci e direttivo: totali, liquidità, grafico, entrate e uscite per voce.</li>
      <li><b>Andamento completo,</b> per direzione e commercialista: aggiunge sottovoci, tabella mese per mese e saldo di ogni conto.</li>
      <li><b>Incassi e pagamenti,</b> per l'amministrazione: fatture aperte, con i nomi di clienti e fornitori, e scadenze dei prossimi 60 giorni.</li>
    </ul>
    <p><b>Spese del personale.</b> L'app le unisce alle uscite minori in una riga sola. Se vuoi mostrarle, togli la spunta nell'anteprima. L'app le riconosce dal nome della voce e dalle buste paga: se le hai messe in una voce con un altro nome, controlla l'anteprima.</p>
    <p><b>Prima di mandarlo</b> guarda l'anteprima: chi riceve il file vede le stesse cose e può inoltrarlo. Il file non ha password. Mettilo in una cartella condivisa solo con le persone giuste.</p>
    <p>I numeri restano quelli del giorno in cui crei il file. In cima alla pagina ci sono la data e l'ora.</p>`],
  ['commercialista', 'Per il commercialista', `
    <p>Nella scheda Esporta e backup scarica il file Excel dell'anno scelto in alto a destra. Contiene il riepilogo per voce e per mese, l'elenco dei movimenti e i saldi dei conti. Se usi le sottovoci, trovi anche un foglio con il loro dettaglio. Se hai registrato fatture, c'è anche il loro elenco con lo stato dei pagamenti, comprese quelle degli anni prima ancora da saldare.</p>
    <p>Nel modello Piccola impresa la colonna Bilancio indica la riga del conto economico (articolo 2425 del codice civile). Falla controllare al commercialista: puoi correggerla nella scheda Voci e regole.</p>
    <p>Il gestionale lavora per cassa: registra i soldi quando entrano o escono dai conti. Non sostituisce la contabilità e non calcola le imposte.</p>`],
];
