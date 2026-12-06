const keys = [
  'general','generation','playback','library','appearance','mcp','about',
  'search','empty','cover','coverHint','cpu','cpuHint','timeout','discard','save','saved',
  'configuration','synth','lm','gpu','models','language','manage','noModel','leave','stay',
  'studio','available','ahead','current','initial','checking','downloading','verifying','ready','launched',
  'installed','published','source','download','install','check','auto','daily','notes','allNotes','project','licenses',
  'unavailable','network','integrity','storage','launch','release','none','last','find','changes',
];
const copy={
  de:[
    'Allgemein','Musikerstellung','Wiedergabe','Bibliothek & Export','Darstellung','Integrationen','Über & Updates',
    'Einstellungen suchen','Keine passende Einstellung gefunden.','Songcover erstellen','Für neue Songs automatisch ein Cover erzeugen.','Bei reiner CPU-Berechnung','Verhalten bei mehr als 30 Schritten.','Zeitlimit pro Auftrag','Verwerfen','Änderungen speichern','Änderungen gespeichert.',
    'Aktive Konfiguration','Klangmodell','Musik-Sprachmodell','Grafikkarte','Modelle & Geräte öffnen','Sprache','Installierte Modelle verwalten','Kein Modell ausgewählt','Ungespeicherte Änderungen verwerfen?','Weiter bearbeiten',
    'Lokales Musikstudio für Windows','Update verfügbar','Du verwendest eine neuere lokale Version.','Du bist auf dem aktuellen Stand.','Studio-Updates','Suche nach Updates …','Update wird heruntergeladen …','Installer wird geprüft …','Update bereit zur Installation','Installer gestartet',
    'Installierte Version','Veröffentlichte Version','Quelle','Update herunterladen','Update installieren','Erneut prüfen','Beim Start nach Updates suchen','Höchstens einmal täglich.','Neu in','Alle Versionshinweise','GitHub-Projekt','Lizenzen & Mitwirkende',
    'Der Updatedienst antwortet noch nicht.','GitHub ist gerade nicht erreichbar.','Prüfsumme oder Dateigröße stimmt nicht. Bitte erneut prüfen.','Die Updatedatei konnte nicht gelesen oder gespeichert werden.','Der Installer konnte nicht gestartet werden.','Für dieses Release ist kein prüfbarer Windows-Installer verfügbar.','Noch keine Versionshinweise geladen.','Zuletzt geprüft','Nach Updates suchen','Ungespeicherte Änderungen'
  ],
  en:[
    'General','Music creation','Playback','Library & export','Appearance','Integrations','About & updates',
    'Search settings','No matching settings.','Create song covers','Generate a cover automatically for new songs.','When running on CPU only','Action when more than 30 steps are requested.','Time limit per job','Discard','Save changes','Changes saved.',
    'Active configuration','Sound model','Music language model','Graphics card','Open models & devices','Language','Manage installed models','No model selected','Discard unsaved changes?','Keep editing',
    'Local music studio for Windows','Update available','You are using a newer local version.','You are up to date.','Studio updates','Checking for updates …','Downloading update …','Verifying installer …','Update ready to install','Installer started',
    'Installed version','Published version','Source','Download update','Install update','Check again','Check for updates at startup','At most once a day.','New in','All release notes','GitHub project','Licenses & contributors',
    'The update service has not responded yet.','GitHub is currently unreachable.','Checksum or size mismatch. Check again.','Could not read or save the update.','Could not start the installer.','This release has no verifiable Windows installer.','Release notes have not been loaded yet.','Last checked','Check for updates','Unsaved changes'
  ],
  fr:[
    'Général','Création musicale','Lecture','Bibliothèque et export','Apparence','Intégrations','À propos et mises à jour',
    'Rechercher un réglage','Aucun réglage trouvé.','Créer les pochettes','Générer une pochette pour chaque nouveau morceau.','Calcul sur processeur seul','Comportement au-delà de 30 étapes.','Durée limite par tâche','Annuler les modifications','Enregistrer','Modifications enregistrées.',
    'Configuration active','Modèle sonore','Modèle de langage musical','Carte graphique','Ouvrir les modèles et appareils','Langue','Gérer les modèles installés','Aucun modèle sélectionné','Abandonner les modifications ?','Continuer',
    'Studio musical local pour Windows','Mise à jour disponible','Vous utilisez une version locale plus récente.','Vous êtes à jour.','Mises à jour','Recherche de mises à jour…','Téléchargement…','Vérification du programme…','Mise à jour prête','Installation lancée',
    'Version installée','Version publiée','Source','Télécharger','Installer','Vérifier à nouveau','Vérifier au démarrage','Au maximum une fois par jour.','Nouveautés de','Toutes les versions','Projet GitHub','Licences et contributeurs',
    'Le service de mise à jour ne répond pas encore.','GitHub est inaccessible.','La taille ou la somme de contrôle est incorrecte. Relancez la vérification.','Impossible de lire ou écrire le fichier.','Impossible de lancer l’installation.','Aucun programme Windows vérifiable pour cette version.','Les notes ne sont pas encore disponibles.','Dernière vérification','Rechercher des mises à jour','Modifications non enregistrées'
  ],
  es:[
    'General','Creación musical','Reproducción','Biblioteca y exportación','Apariencia','Integraciones','Acerca de y actualizaciones',
    'Buscar ajustes','No se encontraron ajustes.','Crear portadas','Generar una portada para cada canción nueva.','Cálculo solo en CPU','Comportamiento con más de 30 pasos.','Tiempo límite por tarea','Descartar','Guardar cambios','Cambios guardados.',
    'Configuración activa','Modelo de sonido','Modelo de lenguaje musical','Tarjeta gráfica','Abrir modelos y dispositivos','Idioma','Gestionar modelos instalados','Ningún modelo seleccionado','¿Descartar los cambios?','Seguir editando',
    'Estudio musical local para Windows','Actualización disponible','Usas una versión local más reciente.','Tienes la última versión.','Actualizaciones','Buscando actualizaciones…','Descargando…','Verificando el instalador…','Actualización lista','Instalador iniciado',
    'Versión instalada','Versión publicada','Fuente','Descargar actualización','Instalar','Volver a comprobar','Buscar al iniciar','Como máximo una vez al día.','Novedades de','Todas las versiones','Proyecto en GitHub','Licencias y colaboradores',
    'El servicio de actualización aún no responde.','GitHub no está disponible.','El tamaño o la suma de verificación es incorrecto. Vuelve a comprobarlo.','No se pudo leer o guardar el archivo.','No se pudo iniciar el instalador.','Esta versión no tiene un instalador verificable.','Aún no se han cargado las notas.','Última comprobación','Buscar actualizaciones','Cambios sin guardar'
  ],
  it:[
    'Generali','Creazione musicale','Riproduzione','Libreria ed esportazione','Aspetto','Integrazioni','Info e aggiornamenti',
    'Cerca impostazioni','Nessuna impostazione trovata.','Crea copertine','Genera una copertina per ogni nuovo brano.','Calcolo solo su CPU','Comportamento oltre 30 passaggi.','Tempo massimo per attività','Scarta','Salva modifiche','Modifiche salvate.',
    'Configurazione attiva','Modello sonoro','Modello linguistico musicale','Scheda grafica','Apri modelli e dispositivi','Lingua','Gestisci i modelli installati','Nessun modello selezionato','Scartare le modifiche?','Continua a modificare',
    'Studio musicale locale per Windows','Aggiornamento disponibile','Usi una versione locale più recente.','La versione è aggiornata.','Aggiornamenti','Ricerca aggiornamenti…','Download in corso…','Verifica del programma…','Aggiornamento pronto','Installazione avviata',
    'Versione installata','Versione pubblicata','Fonte','Scarica aggiornamento','Installa','Controlla di nuovo','Controlla all’avvio','Al massimo una volta al giorno.','Novità di','Tutte le versioni','Progetto GitHub','Licenze e collaboratori',
    'Il servizio aggiornamenti non ha ancora risposto.','GitHub non è raggiungibile.','Dimensione o checksum errati. Riprova.','Impossibile leggere o salvare il file.','Impossibile avviare il programma.','Nessun programma Windows verificabile per questa versione.','Le note non sono ancora disponibili.','Ultimo controllo','Cerca aggiornamenti','Modifiche non salvate'
  ],
  pt:[
    'Geral','Criação musical','Reprodução','Biblioteca e exportação','Aparência','Integrações','Sobre e atualizações',
    'Pesquisar definições','Nenhuma definição encontrada.','Criar capas','Gerar uma capa para cada nova música.','Cálculo apenas na CPU','Comportamento acima de 30 etapas.','Tempo limite por tarefa','Descartar','Guardar alterações','Alterações guardadas.',
    'Configuração ativa','Modelo de som','Modelo de linguagem musical','Placa gráfica','Abrir modelos e dispositivos','Idioma','Gerir modelos instalados','Nenhum modelo selecionado','Descartar as alterações?','Continuar a editar',
    'Estúdio musical local para Windows','Atualização disponível','Está a usar uma versão local mais recente.','A sua versão está atualizada.','Atualizações','A procurar atualizações…','A transferir…','A verificar o instalador…','Atualização pronta','Instalador iniciado',
    'Versão instalada','Versão publicada','Origem','Transferir atualização','Instalar','Verificar novamente','Procurar ao iniciar','No máximo uma vez por dia.','Novidades da versão','Todas as versões','Projeto no GitHub','Licenças e colaboradores',
    'O serviço de atualização ainda não respondeu.','O GitHub está inacessível.','O tamanho ou o checksum não corresponde. Verifique novamente.','Não foi possível ler ou guardar o ficheiro.','Não foi possível iniciar o instalador.','Esta versão não tem instalador Windows verificável.','As notas ainda não foram carregadas.','Última verificação','Procurar atualizações','Alterações por guardar'
  ],
};
export function settingsCopy(locale){
  const values=copy[locale]||copy.en;
  const format={de:'Exportformat',en:'Export format',fr:'Format d’export',es:'Formato de exportación',it:'Formato di esportazione',pt:'Formato de exportação'};
  return {...Object.fromEntries(keys.map((key,index)=>[key,values[index]])),exportFormat:format[locale]||format.en};
}
