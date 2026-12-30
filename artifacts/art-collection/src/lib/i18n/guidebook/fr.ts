import type { GuidebookContent } from "./types";

const ALL_ROLES = ["super_admin", "registrar", "curator", "conservator", "viewer"] as const;

export const frGuidebook: GuidebookContent = {
  permissionLabels: {
    canMutateCatalogue: "Créer et modifier les fiches du catalogue",
    canLogCondition: "Enregistrer constats d'état et conservation",
    canManageLoans: "Gérer prêts, mouvements et entrées/sorties",
    canViewValuations: "Consulter et gérer évaluations et assurances",
    canViewAuditLogs: "Consulter le journal d'audit institutionnel",
    canManageUsers: "Gérer les comptes et rôles du personnel",
    canManageSettings: "Modifier paramètres, langues et sauvegardes",
    canManageApiKeys: "Émettre et révoquer les clés API publiques",
  },
  roles: [
    {
      role: "super_admin",
      summary: "Contrôle institutionnel complet sur les comptes, paramètres régionaux, devise, sauvegardes chiffrées, mises à jour et procédures institutionnelles de régie.",
      responsibilities: [
        "Configurer la région, la devise de base, la langue et la terminologie institutionnelle personnalisée.",
        "Créer, modifier, désactiver les comptes et attribuer les rôles dans Utilisateurs et rôles.",
        "Gérer les sauvegardes AES-256-GCM, la synchronisation S3/R2 et les mises à jour signées.",
        "Approuver les opérations sensibles, cessions, migrations et publications publiques.",
      ],
    },
    {
      role: "registrar",
      summary: "Responsable opérationnel principal des inventaires, mouvements légaux, prêts, évaluations, migrations et gouvernance des procédures de régie.",
      responsibilities: [
        "Piloter l'acquisition, les bordereaux d'entrée/sortie, la localisation et les prêts entrants/sortants.",
        "Gérer évaluations, assurances, contrôles d'audit et registres institutionnels.",
        "Exécuter les imports CSV/XLSX et annulations dans Migration des données.",
        "N'a pas accès aux paramètres système, utilisateurs ni sauvegardes serveur.",
      ],
    },
    {
      role: "curator",
      summary: "Spécialiste scientifique et des expositions chargé du catalogage, de la provenance, des artistes et des expositions.",
      responsibilities: [
        "Créer et enrichir les fiches d'œuvres, biographies, techniques, dimensions et provenances.",
        "Consulter le catalogue, les localisations et les rapports autorisés.",
        "Ne peut pas modifier évaluations financières, restaurations, prêts ni paramètres système.",
      ],
    },
    {
      role: "conservator",
      summary: "Restaurateur responsable des constats d'état physiques, traitements de conservation et recommandations climatiques.",
      responsibilities: [
        "Consigner les constats d'état, évaluer la stabilité matérielle et documenter les interventions.",
        "Signaler les œuvres fragiles avant tout mouvement ou prêt.",
        "Ne peut pas modifier évaluations, prêts, propriété du catalogue ni paramètres système.",
      ],
    },
    {
      role: "viewer",
      summary: "Compte en lecture seule pour la direction, les auditeurs ou conseillers externes.",
      responsibilities: [
        "Consulter le tableau de bord, le catalogue, les localisations et les rapports autorisés.",
        "Aucune création, modification, validation ou accès aux évaluations confidentielles et paramètres.",
      ],
    },
  ],
  workflows: [
    {
      id: "wf-intake",
      title: "1. Entrée d'objet, acquisition et inscription à l'inventaire",
      roles: ["super_admin", "registrar", "curator"],
      steps: [
        "Enregistrez l'arrivée dans Entrée / Sortie (Procédure 01) avec déposant, motif, date et reçu.",
        "Lancez le Workflow d'admission (WF) pour relier l'acquisition, la provenance et le numéro d'inventaire.",
        "Assignez un emplacement initial dans Localisations (03) afin que la garde soit toujours tracée.",
      ],
      approvalChain: "Le conservateur ou régisseur prépare le dossier -> Le régisseur valide le titre et le numéro d'inventaire -> Le Super Admin approuve les acquisitions majeures.",
    },
    {
      id: "wf-condition",
      title: "2. Constat d'état et traitement de conservation",
      roles: ["super_admin", "registrar", "conservator"],
      steps: [
        "Ouvrez État et conservation (05) et sélectionnez l'œuvre.",
        "Enregistrez la note d'état, les observations structurelles et les recommandations climatiques.",
        "Documentez tout traitement proposé, les matériaux utilisés et la date de validation.",
      ],
      approvalChain: "Le restaurateur établit le constat -> Le régisseur vérifie l'aptitude au transport/prêt -> Le Super Admin supervise les interventions critiques.",
    },
    {
      id: "wf-loans",
      title: "3. Prêts entrants / sortants et mouvements",
      roles: ["super_admin", "registrar"],
      steps: [
        "Créez un dossier dans Prêts (07) avec institution, dates d'exposition et valeur d'assurance.",
        "Vérifiez un constat d'état récent (05) et une police d'assurance active avant expédition.",
        "Enregistrez le mouvement (03) et le bordereau de sortie (01).",
      ],
      approvalChain: "Le régisseur prépare et vérifie assurance/état -> Le Super Admin valide les prêts sortants.",
    },
    {
      id: "wf-admin",
      title: "4. Paramètres, langues, sauvegardes et mises à jour",
      roles: ["super_admin"],
      steps: [
        "Gérez région, devise, langue et terminologie dans Paramètres.",
        "Administrez comptes et rôles dans Utilisateurs et rôles.",
        "Pilotez sauvegardes chiffrées et mises à jour signées dans Opérations système.",
      ],
      approvalChain: "Strictement réservé au Super Admin avec ré-authentification par mot de passe pour les politiques critiques.",
    },
    {
      id: "backup-restore",
      title: "Sauvegarde chiffrée, vérification et restauration",
      roles: ["super_admin"],
      steps: [
        "Créer un instantané local chiffré AES-256-GCM dans Opérations Système (/system) avant toute opération majeure.",
        "Configurer la réplication quotidienne hors site (S3/R2/B2/Wasabi) et tester la connexion.",
        "Vérifier périodiquement l'intégrité SHA-256 et les compteurs d'enregistrement sur un hôte isolé avant toute restauration.",
      ],
      approvalChain: "Super Administrateur uniquement (ré-authentification requise pour les destinations hors site ; instantané de sécurité automatique avant restauration).",
    },
  ],
  pages: [
    { id: "page-overview", route: "/", code: "00", menuName: "Vue d'ensemble", roles: [...ALL_ROLES], summary: "Tableau de bord exécutif : effectifs, prêts actifs, alertes d'état et activité récente.", whatIsHere: ["Indicateurs clés", "Chronologie récente", "Accès rapide"], formsAndElements: ["Indicateurs en lecture seule et liens directs"] },
    { id: "page-intake", route: "/intake", code: "WF", menuName: "Workflow d'admission", roles: ["super_admin", "registrar", "curator"], summary: "Assistant d'inscription guidé capturant identité, artiste, technique, acquisition et localisation.", whatIsHere: ["Formulaire guidé", "Validation du numéro d'inventaire"], formsAndElements: ["Titre, numéro, artiste, date, technique, dimensions, acquisition, emplacement"] },
    { id: "page-catalogue", route: "/catalogue", code: "02", menuName: "Catalogue", roles: [...ALL_ROLES], summary: "Registre maître de toutes les œuvres avec recherche, filtres, dossier complet et médias.", whatIsHere: ["Tableau consultable", "Dossier détaillé", "Images et documents"], formsAndElements: ["Recherche, filtres, création/édition d'œuvre, téléversement"] },
    { id: "page-locations", route: "/locations", code: "03", menuName: "Localisations", roles: [...ALL_ROLES], summary: "Contrôle des réserves, salles, emplacements et mouvements physiques institutionnels.", whatIsHere: ["Liste des emplacements", "Journal des mouvements"], formsAndElements: ["Ajouter un emplacement, enregistrer un mouvement"] },
    { id: "page-entry-exit", route: "/entry-exit", code: "01", menuName: "Entrée / Sortie", roles: ["super_admin", "registrar", "curator", "viewer"], summary: "Bordereaux légaux de dépôt et de sortie pour chaque œuvre.", whatIsHere: ["Reçus d'entrée", "Autorisations de sortie"], formsAndElements: ["Formulaire entrée/sortie (direction, numéro, tiers, motif, œuvre, date)"] },
    { id: "page-condition", route: "/condition", code: "05", menuName: "État et conservation", roles: ["super_admin", "registrar", "conservator", "curator", "viewer"], summary: "Constats d'état, notes de conservation et historique des traitements.", whatIsHere: ["Journal des constats", "Badges de gravité"], formsAndElements: ["Formulaire constat d'état (œuvre, note, inspecteur, observations, traitement)"] },
    { id: "page-loans", route: "/loans", code: "07", menuName: "Prêts", roles: ["super_admin", "registrar", "curator", "viewer"], summary: "Gestion des prêts entrants et sortants, échéances et conventions.", whatIsHere: ["Tableau des prêts", "Alertes d'échéance"], formsAndElements: ["Formulaire de prêt (direction, institution, dates, valeur assurée, statut)"] },
    { id: "page-valuations", route: "/valuations", code: "08", menuName: "Évaluations", roles: ["super_admin", "registrar"], summary: "Historique confidentiel des expertises et valeurs d'assurance.", whatIsHere: ["Registre des évaluations", "Dates de renouvellement et traitement fiscal"], formsAndElements: ["Formulaire d'évaluation (œuvre, montant, expert, date)"], approvalsAndRules: "Réservé au Régisseur et au Super Admin." },
    { id: "page-audit", route: "/audit", code: "09", menuName: "Journal d'audit", roles: ["super_admin", "registrar"], summary: "La trace permanente de qui a fait quoi et quand.", whatIsHere: ["Événements avec auteur, heure et résumé","Filtres par texte, utilisateur, procédure et date","Export CSV"], formsAndElements: ["Recherche, filtres utilisateur, procédure et date ; export CSV"], approvalsAndRules: "Réservé au régisseur et au super administrateur. Les entrées ne peuvent être ni modifiées ni supprimées." },
    { id: "page-governance", route: "/governance", code: "10", menuName: "Gouvernance et récolement", roles: [...ALL_ROLES], summary: "Propositions d’acquisition, récolements, plans de documentation et incidents de dommage ou de perte.", whatIsHere: ["Propositions d’acquisition avec approbation et preuve de propriété","Récolements vérifiés par une seconde personne","Plans de documentation et incidents"], formsAndElements: ["Formulaires de proposition, de récolement, d’objectif et d’incident"] , approvalsAndRules: "Une proposition ou un récolement est approuvé par une autre personne que son auteur." },
    { id: "page-registers", route: "/registers", code: "11", menuName: "Usages, soins et politiques", roles: [...ALL_ROLES], summary: "Usage des collections, revues, traitements de conservation, polices d’assurance, plans d’urgence et reproductions.", whatIsHere: ["Six registres en onglets, chacun avec ses étapes"], formsAndElements: ["Ajoutez une fiche puis faites-la avancer avec les boutons de sa ligne"] , approvalsAndRules: "Les boutons n’apparaissent que pour les rôles autorisés. L’assurance n’est visible que par ceux qui peuvent voir les évaluations." },
    { id: "page-reports", route: "/reports", code: "12", menuName: "Rapports", roles: [...ALL_ROLES], summary: "Rapports imprimables et exports CSV/JSON filtrés selon les droits.", whatIsHere: ["Synthèse collection", "Exports CSV/Impression"], formsAndElements: ["Sélecteur de rapport et export"] },
    { id: "page-migrations", route: "/migrations", code: "AD", menuName: "Migration des données", roles: ["super_admin", "registrar"], summary: "Import CSV/XLSX sécurisé avec validation de devise, simulation et annulation.", whatIsHere: ["Import guidé", "Historique avec annulation"], formsAndElements: ["Import du fichier, choix du registre et de la source, correspondance des colonnes, boutons d’essai et d’import"] },
    { id: "page-publishing", route: "/publishing", code: "AD", menuName: "Publication et API", roles: ["super_admin"], adminOnly: true, summary: "Contrôlez les objets visibles dans l’API publique. Les clés se trouvent dans la section d’accès API et exigent un super administrateur.", whatIsHere: ["Validation de publication avec justificatifs","Clés API à portée limitée et révocables"], formsAndElements: ["Boutons de validation, choix des droits et section d’accès API"], approvalsAndRules: "Le régisseur ou le super administrateur valide la publication. Seul le super administrateur gère les clés." },
    { id: "page-users", route: "/users", code: "AD", menuName: "Utilisateurs et rôles", roles: ["super_admin"], adminOnly: true, summary: "Provisionnement des comptes, attribution des rôles et désactivation.", whatIsHere: ["Liste du personnel", "Création d'utilisateur"], formsAndElements: ["Nom, email, rôle, mot de passe temporaire"], approvalsAndRules: "Super Admin uniquement." },
    { id: "page-settings", route: "/settings", code: "AD", menuName: "Paramètres et langues", roles: ["super_admin"], adminOnly: true, summary: "Profil institutionnel, région, devise, langue et éditeur de terminologie / langues personnalisées.", whatIsHere: ["Configuration régionale", "Éditeur de traductions", "Import de nouvelle langue JSON"], formsAndElements: ["Paramètres généraux, éditeur de termes, panneau Ajouter une langue"], approvalsAndRules: "Super Admin uniquement." },
    { id: "page-system", route: "/system", code: "AD", menuName: "Sauvegardes et mises à jour", roles: ["super_admin"], adminOnly: true, summary: "Sauvegardes chiffrées AES-256-GCM, réplication S3/R2 et mises à jour signées.", whatIsHere: ["Score de sauvegarde", "Instantanés", "Mises à jour signées"], formsAndElements: ["Créer, vérifier, restaurer une sauvegarde, appliquer une mise à jour"], approvalsAndRules: "Super Admin uniquement." },
  ],
  howTos: [
    {
      id: "ht-backups",
      title: "Comment configurer les sauvegardes et une copie hors site",
      roles: ["super_admin"],
      adminOnly: true,
      steps: [
        "Ouvrez Sauvegardes et mises à jour et créez une clé de récupération. Conservez la clé téléchargée à l'écart de ce serveur : sans elle, une sauvegarde chiffrée ne peut être ouverte.",
        "Activez la sauvegarde quotidienne, choisissez l'heure et le nombre de jours de conservation des copies locales, puis enregistrez.",
        "Dans la console de votre fournisseur de stockage, créez un compartiment privé, activez le versionnage et ajoutez une règle de cycle de vie pour un dossier qui supprime les versions actuelles et antérieures après le nombre de jours souhaité.",
        "Créez une clé d'accès capable de lire et d'écrire dans ce compartiment et de lire ses règles de versionnage et de cycle de vie. Aucune autorisation de suppression n'est requise.",
        "Saisissez le fournisseur, le compartiment, la région, le dossier et le nombre de jours, activez la copie hors site, enregistrez, puis enregistrez les clés d'accès.",
        "Exécutez Écrire et lire pour tester un fichier. Répétez l'opération après avoir modifié la destination ou les clés. De temps à autre, vérifiez un fichier de sauvegarde et entraînez-vous à effectuer une restauration sur une installation distincte.",
      ],
    },
    {
      id: "ht-email",
      title: "Comment configurer l'e-mail",
      roles: ["super_admin"],
      adminOnly: true,
      steps: [
        "Ouvrez l'application à l'adresse que les utilisateurs emploieront, puis ouvrez la page E-mail.",
        "Saisissez le serveur de messagerie, le port, le chiffrement, le nom d'utilisateur, le mot de passe et l'adresse de l'expéditeur. Utilisez Tester ces paramètres avant d'enregistrer.",
        "Enregistrez. Les paramètres du serveur et l'adresse utilisée dans les liens sont enregistrés ensemble ou pas du tout.",
        "Désactivez l'e-mail pour suspendre l'envoi tout en conservant les paramètres. La suppression les efface.",
      ],
    },
    {
      id: "ht-arrivals",
      title: "Comment effectuer une arrivée et compter un emplacement",
      roles: ["super_admin","registrar"],
      steps: [
        "Enregistrez un reçu d'entrée. Pendant qu'il est ouvert, le constat d'état et le mouvement que vous enregistrez pour chaque objet comptent pour ce reçu.",
        "Terminez le reçu ouvert avant d'en émettre un autre pour le même objet.",
        "Pour un inventaire physique, marquez chaque objet comme vu ou manquant. Les objets non marqués ne sont pas examinés, ne sont jamais manquants et nécessitent un motif pour un comptage partiel.",
        "Une seconde personne vérifie le comptage.",
      ],
    },
    { id: "ht-add-artwork", title: "Enregistrer une nouvelle œuvre de bout en bout", roles: ["super_admin", "registrar", "curator"], steps: ["Ouvrez Workflow d'admission (WF).", "Saisissez le numéro d'inventaire, le titre, l'artiste, la technique et les dimensions.", "Choisissez le mode d'acquisition et l'emplacement initial.", "Enregistrez puis ajoutez les images haute résolution dans Catalogue (02)."] },
    { id: "ht-custom-lang", title: "Ajouter une langue personnalisée via JSON", roles: ["super_admin"], adminOnly: true, steps: ["Ouvrez Paramètres -> Éditeur de langues et de terminologie.", "Cliquez sur Modèle JSON, traduisez les valeurs dans 'strings'.", "Cliquez sur Ajouter une langue, importez le fichier et validez.", "Sélectionnez la nouvelle langue dans Paramètres -> Langue de l'interface."] },
    {
      id: "record-movement",
      title: "Enregistrer un mouvement sécurisé entre réserve et galerie",
      roles: ["super_admin", "registrar"],
      steps: [
        "Ouvrir Mouvements (/movements) et sélectionner l'œuvre ainsi que l'emplacement de destination.",
        "Indiquer le motif du déplacement, le responsable et la date d'exécution.",
        "Enregistrer le mouvement : l'emplacement actuel de l'œuvre et la piste d'audit sont mis à jour automatiquement.",
      ],
    },
    {
      id: "import-spreadsheet",
      title: "Importer un fichier Excel ou CSV en toute sécurité",
      roles: ["super_admin", "registrar"],
      steps: [
        "Ouvrir Migrations (/migrations) et télécharger le modèle officiel pour le type de fiche.",
        "Importer le fichier, associer les colonnes et vérifier la devise explicite des colonnes financières.",
        "Lancer la validation à blanc, corriger toute anomalie puis valider le lot (réversible si nécessaire).",
      ],
    },
    {
      id: "custom-language",
      title: "Ajouter une langue institutionnelle personnalisée via JSON",
      roles: ["super_admin"],
      adminOnly: true,
      steps: [
        "Ouvrir Paramètres (/settings) -> Éditeur de langue et cliquer sur Modèle JSON.",
        "Définir code, nom, direction (ltr/rtl) et traduire strings, enums, errors et guidebook.",
        "Cliquer sur Ajouter une langue, importer le JSON puis sélectionner la nouvelle langue dans Paramètres.",
      ],
    },
  
    {"id":"ht-backup","title":"Mettre en place et vérifier les sauvegardes","roles":["super_admin"],"adminOnly":true,"steps":["Ouvrez Sauvegardes et mises à jour puis Sauvegardes.","Définissez une phrase secrète et conservez-la en lieu sûr et séparé. Sans elle, la sauvegarde ne s’ouvre pas.","Réglez la planification et, au besoin, une copie hors site, puis créez une sauvegarde.","Vérifiez la sauvegarde. La vérification contrôle l’intégrité et ne remplace pas un essai de restauration."]},
    {"id":"ht-restore","title":"Restaurer à partir d’une sauvegarde","roles":["super_admin"],"adminOnly":true,"steps":["Ouvrez Sauvegardes et mises à jour puis Restauration.","Choisissez ou importez une sauvegarde et saisissez sa phrase secrète.","Lisez ce qui sera remplacé. Une restauration remplace les fiches actuelles.","Confirmez comme demandé, puis reconnectez-vous à la fin."]},
    {"id":"ht-roles","title":"Ajouter une personne et choisir son rôle","roles":["super_admin"],"adminOnly":true,"steps":["Ouvrez Utilisateurs et accès.","Saisissez nom et e-mail et choisissez un rôle. La liste des rôles précise les droits de chacun.","Remettez le mot de passe à usage unique. Il doit être changé à la première connexion.","Pour changer un rôle ou suspendre un compte, utilisez les boutons de sa ligne et confirmez."]},
  ],
};
