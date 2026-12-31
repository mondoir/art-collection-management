// Translations of the catalogue's own controlled words, one row per word:
// ar, de, es, fa, fr, it, nl. English is made from the stored value itself.
const LANGUAGES = ["ar", "de", "es", "fa", "fr", "it", "nl"];
const WORDS: Record<string, string[]> = {
  "painting": ["لوحة","Gemälde","Pintura","نقاشی","Peinture","Dipinto","Schilderij"],
  "sculpture": ["منحوتة","Skulptur","Escultura","مجسمه","Sculpture","Scultura","Beeldhouwwerk"],
  "ceramics": ["خزف","Keramik","Cerámica","سفال و سرامیک","Céramique","Ceramica","Keramiek"],
  "photography": ["تصوير فوتوغرافي","Fotografie","Fotografía","عکاسی","Photographie","Fotografia","Fotografie"],
  "print": ["طبعة فنية","Druckgrafik","Obra gráfica","چاپ دستی","Estampe","Stampa","Prent"],
  "drawing": ["رسم","Zeichnung","Dibujo","طراحی","Dessin","Disegno","Tekening"],
  "works on paper": ["أعمال على الورق","Arbeiten auf Papier","Obra sobre papel","آثار کاغذی","Œuvres sur papier","Opere su carta","Werken op papier"],
  "calligraphy": ["خط عربي","Kalligrafie","Caligrafía","خوشنویسی","Calligraphie","Calligrafia","Kalligrafie"],
  "textile": ["منسوجات","Textil","Textil","منسوجات","Textile","Tessile","Textiel"],
  "decorative arts": ["فنون زخرفية","Angewandte Kunst","Artes decorativas","هنرهای تزیینی","Arts décoratifs","Arti decorative","Toegepaste kunst"],
  "manuscript": ["مخطوطة","Handschrift","Manuscrito","نسخه خطی","Manuscrit","Manoscritto","Handschrift"],
  "installation": ["عمل تركيبي","Installation","Instalación","چیدمان","Installation","Installazione","Installatie"],
  "new media": ["وسائط جديدة","Neue Medien","Nuevos medios","رسانه‌های نو","Nouveaux médias","Nuovi media","Nieuwe media"],
  "mixed media": ["وسائط مختلطة","Mischtechnik","Técnica mixta","تکنیک ترکیبی","Techniques mixtes","Tecnica mista","Gemengde techniek"],
  "artwork": ["عمل فني","Kunstwerk","Obra de arte","اثر هنری","Œuvre d'art","Opera d'arte","Kunstwerk"],
  "temporary deposit": ["إيداع مؤقت","Vorübergehendes Depositum","Depósito temporal","امانت موقت","Dépôt temporaire","Deposito temporaneo","Tijdelijke bewaargeving"],
  "temporary_deposit": ["إيداع مؤقت","Vorübergehendes Depositum","Depósito temporal","امانت موقت","Dépôt temporaire","Deposito temporaneo","Tijdelijke bewaargeving"],
  "unassessed": ["لم يُقيَّم","Nicht bewertet","Sin evaluar","ارزیابی‌نشده","Non évalué","Non valutato","Niet beoordeeld"],
  "quarantine": ["حجر","Quarantäne","Cuarentena","قرنطینه","Quarantaine","Quarantena","Quarantaine"],
  "tier_1_high_security": ["المستوى 1: أمن مشدد","Stufe 1: Hochsicherheit","Nivel 1: alta seguridad","سطح ۱: امنیت بالا","Niveau 1 : haute sécurité","Livello 1: alta sicurezza","Niveau 1: hoge beveiliging"],
  "tier_2_restricted": ["المستوى 2: دخول مقيد","Stufe 2: beschränkter Zugang","Nivel 2: acceso restringido","سطح ۲: دسترسی محدود","Niveau 2 : accès restreint","Livello 2: accesso limitato","Niveau 2: beperkte toegang"],
  "tier_3_standard": ["المستوى 3: عادي","Stufe 3: Standard","Nivel 3: estándar","سطح ۳: عادی","Niveau 3 : standard","Livello 3: standard","Niveau 3: standaard"],
  "none": ["لا يوجد","Keine","Ninguno","هیچ","Aucun","Nessuno","Geen"],
  "planned": ["مخطط","Geplant","Previsto","برنامه‌ریزی‌شده","Prévu","Pianificato","Gepland"],
  "routine": ["اعتيادي","Routine","Rutinario","عادی","Courant","Ordinario","Routine"],
  "market_appraisal": ["تقييم سوقي","Marktwertgutachten","Tasación de mercado","ارزیابی بازار","Estimation de marché","Stima di mercato","Markttaxatie"],
  "institutional_audit": ["تدقيق مؤسسي","Institutionelle Prüfung","Auditoría institucional","ممیزی سازمانی","Audit institutionnel","Verifica istituzionale","Institutionele controle"],
  "deposit": ["إيداع","Depositum","Depósito","امانت","Dépôt","Deposito","Bewaargeving"],
  "examination": ["فحص","Begutachtung","Examen","بررسی","Examen","Esame","Onderzoek"],
  "conservation": ["ترميم","Konservierung","Conservación","مرمت","Restauration","Conservazione","Conservering"],
  "return_to_owner": ["إعادة إلى المالك","Rückgabe an den Eigentümer","Devolución al propietario","بازگرداندن به مالک","Restitution au propriétaire","Restituzione al proprietario","Teruggave aan eigenaar"],
  "deaccession": ["إسقاط من المجموعة","Deakzession","Baja de la colección","خروج از مجموعه","Aliénation","Alienazione","Afstoting"],
  "dispatch": ["إرسال","Versand","Expedición","ارسال","Expédition","Spedizione","Verzending"],
  "standard institutional vat/tax basis": ["الأساس الضريبي المؤسسي المعتاد","Übliche institutionelle Steuerbasis","Base fiscal institucional habitual","مبنای مالیاتی معمول سازمان","Régime fiscal institutionnel courant","Regime fiscale istituzionale ordinario","Gebruikelijke institutionele belastinggrondslag"],
  "zero-rated cultural import / museum exemption": ["استيراد ثقافي بضريبة صفرية / إعفاء المتاحف","Kultureinfuhr zum Nullsatz / Museumsbefreiung","Importación cultural a tipo cero / exención museística","واردات فرهنگی با نرخ صفر / معافیت موزه","Importation culturelle à taux zéro / exonération muséale","Importazione culturale ad aliquota zero / esenzione museale","Culturele invoer tegen nultarief / museumvrijstelling"],
  "out of scope: permanent collection asset": ["خارج النطاق: من مقتنيات المجموعة الدائمة","Nicht steuerbar: Objekt der ständigen Sammlung","Fuera de ámbito: bien de la colección permanente","خارج از شمول: دارایی مجموعه دائمی","Hors champ : bien de la collection permanente","Fuori campo: bene della collezione permanente","Buiten toepassing: object uit de vaste collectie"],
  "free zone / customs bonded transfer": ["منطقة حرة / نقل تحت الرقابة الجمركية","Freizone / Transfer unter Zollverschluss","Zona franca / traslado bajo control aduanero","منطقه آزاد / انتقال تحت نظارت گمرک","Zone franche / transfert sous douane","Zona franca / trasferimento in regime doganale","Vrije zone / overbrenging onder douanetoezicht"],
  "institution-owned - cleared for publication": ["مملوك للمؤسسة: مصرح بنشره","Eigentum der Institution: zur Veröffentlichung freigegeben","Propiedad de la institución: autorizado para publicar","متعلق به سازمان: مجاز برای انتشار","Propriété de l'institution : publication autorisée","Di proprietà dell'istituzione: autorizzato alla pubblicazione","Eigendom van de instelling: vrijgegeven voor publicatie"],
  "licensed for publication - permission granted": ["مرخص للنشر: الإذن ممنوح","Zur Veröffentlichung lizenziert: Erlaubnis erteilt","Con licencia de publicación: permiso concedido","دارای مجوز انتشار: اجازه داده شده","Publication sous licence : autorisation accordée","Pubblicazione su licenza: permesso concesso","Gelicentieerd voor publicatie: toestemming verleend"],
  "in copyright - all rights reserved (not cleared for publication)": ["محمي بحقوق النشر: جميع الحقوق محفوظة (غير مصرح بنشره)","Urheberrechtlich geschützt: alle Rechte vorbehalten (nicht freigegeben)","Con derechos de autor: todos los derechos reservados (no autorizado)","دارای حق نشر: همه حقوق محفوظ (بدون مجوز انتشار)","Sous droit d'auteur : tous droits réservés (publication non autorisée)","Protetto da copyright: tutti i diritti riservati (non autorizzato)","Auteursrechtelijk beschermd: alle rechten voorbehouden (niet vrijgegeven)"],
  "in copyright - artist estate (not cleared for publication)": ["محمي بحقوق النشر: تركة الفنان (غير مصرح بنشره)","Urheberrechtlich geschützt: Künstlernachlass (nicht freigegeben)","Con derechos de autor: herederos del artista (no autorizado)","دارای حق نشر: ورثه هنرمند (بدون مجوز انتشار)","Sous droit d'auteur : succession de l'artiste (publication non autorisée)","Protetto da copyright: eredi dell'artista (non autorizzato)","Auteursrechtelijk beschermd: nalatenschap van de kunstenaar (niet vrijgegeven)"],
  "rights unknown - not cleared for publication": ["الحقوق غير معروفة: غير مصرح بنشره","Rechtslage unbekannt: nicht freigegeben","Derechos desconocidos: no autorizado","حقوق نامشخص: بدون مجوز انتشار","Droits inconnus : publication non autorisée","Diritti sconosciuti: non autorizzato","Rechten onbekend: niet vrijgegeven"],
};

export function catalogueEnums(lang: string): Record<string, string> {
  const at = LANGUAGES.indexOf(lang);
  return at < 0 ? {} : Object.fromEntries(Object.entries(WORDS).map(([word, texts]) => [word, texts[at]!]));
}
