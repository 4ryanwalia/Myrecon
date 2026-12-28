/* Localized interactive Link Checker (client-side URL forensics + live RDAP/DNS)
 * and native localized Username / Reverse Email scanner forms for MyRecon i18n pages.
 * CSP-compliant: zero inline handlers, zero network requests to untrusted target URLs.
 */
(function (global) {
  'use strict';

  const SHORTENERS = new Set([
    'bit.ly', 'tinyurl.com', 't.co', 'rb.gy', 'is.gd', 'ow.ly', 'cutt.ly',
    'shorturl.at', 'rebrand.ly', 'lnkd.in', 'buff.ly', 'goo.gl', 'v.gd',
    's.id', 'clck.ru', 'vk.cc', 'tiny.cc', 'bl.ink', 'soo.gd', 'u.to',
    'adf.ly', 'bc.vc', 'shrtco.de', 't.ly', 'x.co', 'short.io', 'wa.me',
  ]);

  const HIGH_ABUSE_TLDS = new Set([
    'zip', 'mov', 'tk', 'ml', 'ga', 'cf', 'gq', 'top', 'click', 'loan',
    'work', 'buzz', 'icu', 'rest', 'cfd', 'sbs', 'quest', 'cam', 'xin',
    'men', 'date', 'racing', 'download', 'stream', 'party', 'bid', 'win',
  ]);

  const BRAND_ROOTS = {
    paypal: ['paypal.com', 'paypal.me'],
    apple: ['apple.com', 'icloud.com'],
    google: ['google.com', 'google.de', 'google.fr', 'google.es', 'google.nl', 'google.ru', 'accounts.google.com', 'googleapis.com'],
    microsoft: ['microsoft.com', 'live.com', 'outlook.com', 'office.com', 'microsoftonline.com'],
    amazon: ['amazon.com', 'amazon.de', 'amazon.fr', 'amazon.es', 'amazon.nl', 'amazon.co.uk', 'amzn.to'],
    netflix: ['netflix.com'],
    instagram: ['instagram.com'],
    facebook: ['facebook.com', 'fb.com'],
    whatsapp: ['whatsapp.com', 'whatsapp.net'],
    telegram: ['telegram.org', 't.me'],
    github: ['github.com'],
    discord: ['discord.com', 'discord.gg'],
    dhl: ['dhl.com', 'dhl.de', 'dhl.nl', 'dhl.fr', 'dhl.es'],
    sparkasse: ['sparkasse.de'],
    postbank: ['postbank.de'],
    chronopost: ['chronopost.fr'],
    laposte: ['laposte.fr', 'laposte.net'],
    ameli: ['ameli.fr'],
    impots: ['impots.gouv.fr'],
    sberbank: ['sberbank.ru', 'sber.ru'],
    gosuslugi: ['gosuslugi.ru'],
    postnl: ['postnl.nl'],
    rabobank: ['rabobank.nl'],
    ing: ['ing.nl', 'ing.com', 'ing.de', 'ing.es'],
    digid: ['digid.nl'],
    correos: ['correos.es'],
    bbva: ['bbva.es', 'bbva.com', 'bbva.mx'],
    santander: ['bancosantander.es', 'santander.com'],
    aramex: ['aramex.com'],
    stc: ['stc.com.sa'],
    absher: ['absher.sa'],
  };

  const REDIRECT_PARAMS = new Set([
    'url', 'redirect', 'redirect_uri', 'redirect_url', 'next', 'goto',
    'target', 'dest', 'destination', 'return', 'return_to', 'continue',
    'redir', 'forward', 'out', 'link', 'u', 'r',
  ]);

  const TRACKING_PARAMS = new Set([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'utm_id', 'fbclid', 'gclid', 'dclid', 'msclkid', 'twclid', 'yclid',
    'mc_cid', 'mc_eid', 'igshid', 'si', 'ref', 'ref_src', 'spm',
  ]);

  const I18N_STRINGS = {
    en: {
      localeTag: 'en-US',
      invalidUrl: 'Enter a valid web address (e.g. https://example.com).',
      emptyBulk: 'Paste at least one URL (up to 25 lines) to run a bulk check.',
      checking: 'Inspecting URL structure and querying public RDAP/DNS records...',
      doneSingle: 'Zero-contact URL inspection complete.',
      doneBulk: 'Bulk screening complete ({count} URLs analyzed).',
      verdictOk: 'No structural red flags observed',
      verdictWarn: 'Caution: review flagged signals before opening',
      verdictDanger: 'High-risk structural signals detected',
      verdictNote: 'Zero-contact analysis checks URL syntax, public registration (RDAP), and DNS records without loading the target page. It cannot inspect live HTML or guarantee a site is free of malware.',
      sectionOverview: 'URL breakdown',
      sectionSignals: 'Observed structural signals',
      sectionInfra: 'Live domain & DNS context',
      sectionCleaned: 'Tracking parameters removed',
      sectionNext: 'Next verification steps',
      labelNormalized: 'Normalized URL',
      labelHost: 'Hostname',
      labelProtocol: 'Protocol',
      labelPort: 'Port',
      labelDepth: 'Subdomain depth',
      labelParams: 'Query parameters',
      labelRegistrar: 'Registrar',
      labelCreated: 'Registered (UTC)',
      labelAge: 'Domain age',
      labelExpires: 'Expiry (UTC)',
      labelDnsA: 'A / AAAA records',
      labelDnsMx: 'MX mail servers',
      labelSpf: 'SPF record',
      labelDmarc: 'DMARC record',
      present: 'Published',
      missing: 'Not found',
      notReturned: 'Not returned',
      infraLoading: 'Loading public RDAP and DNS records...',
      infraUnavailable: 'Live RDAP/DNS lookup unavailable right now; client-side URL checks remain complete.',
      infraSkippedIp: 'RDAP/DNS domain age lookup skipped because the host is an IP address.',
      copyClean: 'Copy cleaned URL',
      copyReport: 'Copy text summary',
      copyBulk: 'Copy bulk table (TSV)',
      copied: 'Copied to clipboard.',
      copyFailed: 'Clipboard unavailable. Select and copy manually.',
      bulkUrlCol: 'URL',
      bulkHostCol: 'Host',
      bulkStatusCol: 'Risk level',
      bulkFlagsCol: 'Flagged signals',
      riskLow: 'Low',
      riskMedium: 'Caution',
      riskHigh: 'High',
      noFlags: 'No structural flags',
      followWhois: 'Open full WHOIS lookup',
      followDns: 'Open full DNS lookup',
      followGsb: 'Check Google Safe Browsing',
      followVt: 'Check domain on VirusTotal',
      daysOld: '{days} days',
      monthsOld: '{months} months',
      yearsOld: '{years} years',
      sigDangerousScheme: 'Dangerous protocol scheme ({scheme}) can execute code or load local payloads.',
      sigHttp: 'Uses unencrypted HTTP instead of HTTPS.',
      sigHttpsOk: 'Uses HTTPS transport protocol.',
      sigCredentials: 'Contains "@" userinfo in the URL authority, a classic technique to disguise the real destination host.',
      sigIpHost: 'Uses a raw IP address instead of a registered domain name.',
      sigPunycode: 'Contains Punycode (xn--) or mixed Unicode scripts, which can imitate trusted brand domains (IDN homograph).',
      sigBrandSpoof: 'Brand name "{brand}" appears outside its official root domain ({host}). Verify carefully for phishing.',
      sigShortener: 'Known URL shortener ({host}) hides the final destination until followed.',
      sigAbuseTld: 'Uses a TLD (.{tld}) frequently abused in phishing and spam campaigns.',
      sigOpenRedirect: 'Contains an open-redirect parameter ({param}) pointing to another URL.',
      sigDeepSubdomain: 'Deep subdomain chain ({count} labels) can hide the true registered domain on the right.',
      sigLongUrl: 'Unusually long URL ({len} characters), often used to obscure suspicious hosts or payloads.',
      sigNonStandardPort: 'Uses a non-standard network port ({port}).',
      sigTracking: 'Contains {count} marketing/tracking parameter(s): {params}.',
      sigNewDomain: 'Newly registered domain ({age} old). Domains under 90 days old carry higher phishing risk.',
      sigDomainAgeOk: 'Domain registration age: {age}.',
      sigNoMailAuth: 'Neither SPF nor DMARC email authentication records were returned for this domain.',
      sigCleanStruct: 'No obvious phishing or obfuscation patterns were found in the URL syntax.',
      truncatedNote: 'Showing the first 25 URLs (limit per batch).',
    },
    de: {
      localeTag: 'de-DE',
      invalidUrl: 'Bitte eine gültige Webadresse eingeben (z. B. https://example.com).',
      emptyBulk: 'Bitte mindestens eine URL (bis zu 25 Zeilen) für die Sammelprüfung einfügen.',
      checking: 'URL-Struktur wird geprüft und öffentliche RDAP-/DNS-Daten werden abgefragt...',
      doneSingle: 'Kontaktlose URL-Prüfung abgeschlossen.',
      doneBulk: 'Sammelprüfung abgeschlossen ({count} URLs analysiert).',
      verdictOk: 'Keine strukturellen Warnsignale erkannt',
      verdictWarn: 'Vorsicht: Markierte Signale vor dem Öffnen prüfen',
      verdictDanger: 'Hohe strukturelle Risikohinweise erkannt',
      verdictNote: 'Die kontaktlose Prüfung analysiert URL-Syntax, öffentliche Registrierungsdaten (RDAP) und DNS-Einträge, ohne die Zielseite zu laden. Sie ersetzt keinen Live-Virenscan.',
      sectionOverview: 'URL-Aufschlüsselung',
      sectionSignals: 'Erkannte Struktursignale',
      sectionInfra: 'Live-Domain- & DNS-Kontext',
      sectionCleaned: 'Tracking-Parameter entfernt',
      sectionNext: 'Nächste Prüfschritte',
      labelNormalized: 'Normalisierte URL',
      labelHost: 'Hostname',
      labelProtocol: 'Protokoll',
      labelPort: 'Port',
      labelDepth: 'Subdomain-Tiefe',
      labelParams: 'Query-Parameter',
      labelRegistrar: 'Registrar',
      labelCreated: 'Registriert (UTC)',
      labelAge: 'Domain-Alter',
      labelExpires: 'Ablaufdatum (UTC)',
      labelDnsA: 'A- / AAAA-Einträge',
      labelDnsMx: 'MX-Mailserver',
      labelSpf: 'SPF-Eintrag',
      labelDmarc: 'DMARC-Eintrag',
      present: 'Vorhanden',
      missing: 'Nicht gefunden',
      notReturned: 'Nicht geliefert',
      infraLoading: 'Öffentliche RDAP- und DNS-Einträge werden geladen...',
      infraUnavailable: 'Live-RDAP/DNS-Abfrage derzeit nicht erreichbar; die lokale URL-Analyse bleibt vollständig.',
      infraSkippedIp: 'RDAP/DNS-Domainprüfung übersprungen, da der Host eine IP-Adresse ist.',
      copyClean: 'Bereinigte URL kopieren',
      copyReport: 'Textbericht kopieren',
      copyBulk: 'Tabelle kopieren (TSV)',
      copied: 'In die Zwischenablage kopiert.',
      copyFailed: 'Zwischenablage nicht verfügbar. Bitte manuell kopieren.',
      bulkUrlCol: 'URL',
      bulkHostCol: 'Host',
      bulkStatusCol: 'Risikostufe',
      bulkFlagsCol: 'Auffälligkeiten',
      riskLow: 'Niedrig',
      riskMedium: 'Vorsicht',
      riskHigh: 'Hoch',
      noFlags: 'Keine Struktur-Warnungen',
      followWhois: 'Vollständige WHOIS-Abfrage öffnen',
      followDns: 'Vollständige DNS-Abfrage öffnen',
      followGsb: 'Bei Google Safe Browsing prüfen',
      followVt: 'Domain bei VirusTotal prüfen',
      daysOld: '{days} Tage',
      monthsOld: '{months} Monate',
      yearsOld: '{years} Jahre',
      sigDangerousScheme: 'Gefährliches Protokollschema ({scheme}) kann Code ausführen oder lokale Daten laden.',
      sigHttp: 'Nutzt unverschlüsseltes HTTP statt HTTPS.',
      sigHttpsOk: 'Nutzt das verschlüsselte HTTPS-Protokoll.',
      sigCredentials: 'Enthält "@" in der Host-Angabe, ein bekannter Trick zur Verschleierung der echten Zieldomain.',
      sigIpHost: 'Verwendet eine direkte IP-Adresse statt eines registrierten Domainnamens.',
      sigPunycode: 'Enthält Punycode (xn--) oder gemischte Zeichensysteme (mögliche IDN-Homograph-Nachahmung).',
      sigBrandSpoof: 'Markenname "{brand}" erscheint außerhalb der offiziellen Hauptdomain ({host}). Phishing-Risiko prüfen.',
      sigShortener: 'Bekannter Link-Kürzer ({host}) verbirgt das tatsächliche Ziel vor dem Klick.',
      sigAbuseTld: 'Verwendet eine Domain-Endung (.{tld}), die häufig für Phishing und Spam missbraucht wird.',
      sigOpenRedirect: 'Enthält einen Weiterleitungsparameter ({param}), der auf eine andere URL verweist.',
      sigDeepSubdomain: 'Verschachtelte Subdomain-Kette ({count} Ebenen) kann die echte Hauptdomain rechts verbergen.',
      sigLongUrl: 'Ungewöhnlich lange URL ({len} Zeichen), oft zur Verschleierung verdächtiger Ziele eingesetzt.',
      sigNonStandardPort: 'Nutzt einen unüblichen Netzwerk-Port ({port}).',
      sigTracking: 'Enthält {count} Tracking-/Marketing-Parameter: {params}.',
      sigNewDomain: 'Sehr junge Domain (Alter: {age}). Domains unter 90 Tagen bergen ein erhöhtes Phishing-Risiko.',
      sigDomainAgeOk: 'Registrierungsalter der Domain: {age}.',
      sigNoMailAuth: 'Für diese Domain wurden weder SPF- noch DMARC-Einträge zurückgegeben.',
      sigCleanStruct: 'Keine offensichtlichen Phishing- oder Verschleierungsmuster in der URL-Syntax gefunden.',
      truncatedNote: 'Es werden die ersten 25 URLs angezeigt (Limit pro Durchlauf).',
    },
    fr: {
      localeTag: 'fr-FR',
      invalidUrl: 'Saisissez une adresse web valide (ex. https://example.com).',
      emptyBulk: 'Collez au moins une URL (jusqu\'à 25 lignes) pour lancer l\'analyse groupée.',
      checking: 'Analyse de la structure de l\'URL et interrogation RDAP/DNS en cours...',
      doneSingle: 'Vérification de lien sans contact terminée.',
      doneBulk: 'Analyse groupée terminée ({count} URL vérifiées).',
      verdictOk: 'Aucun signal structurel suspect détecté',
      verdictWarn: 'Prudence : vérifiez les signaux avant d\'ouvrir ce lien',
      verdictDanger: 'Signaux structurels à haut risque détectés',
      verdictNote: 'L\'analyse sans contact inspecte la syntaxe de l\'URL, l\'enregistrement RDAP et les enregistrements DNS sans charger la page cible. Elle ne remplace pas un antivirus temps réel.',
      sectionOverview: 'Détail de l\'URL',
      sectionSignals: 'Signaux structurels observés',
      sectionInfra: 'Domaine et DNS en direct',
      sectionCleaned: 'Paramètres de suivi supprimés',
      sectionNext: 'Étapes de vérification suivantes',
      labelNormalized: 'URL normalisée',
      labelHost: 'Nom d\'hôte',
      labelProtocol: 'Protocole',
      labelPort: 'Port',
      labelDepth: 'Sous-domaines',
      labelParams: 'Paramètres d\'URL',
      labelRegistrar: 'Bureau d\'enregistrement',
      labelCreated: 'Création (UTC)',
      labelAge: 'Âge du domaine',
      labelExpires: 'Expiration (UTC)',
      labelDnsA: 'Enregistrements A / AAAA',
      labelDnsMx: 'Serveurs mail MX',
      labelSpf: 'Enregistrement SPF',
      labelDmarc: 'Enregistrement DMARC',
      present: 'Publié',
      missing: 'Absent',
      notReturned: 'Non retourné',
      infraLoading: 'Chargement des données publiques RDAP et DNS...',
      infraUnavailable: 'Requête RDAP/DNS en direct indisponible pour le moment ; l\'analyse locale de l\'URL reste complète.',
      infraSkippedIp: 'Consultation RDAP/DNS ignorée car l\'hôte est une adresse IP.',
      copyClean: 'Copier l\'URL nettoyée',
      copyReport: 'Copier le résumé',
      copyBulk: 'Copier le tableau (TSV)',
      copied: 'Copié dans le presse-papiers.',
      copyFailed: 'Presse-papiers indisponible. Copiez le texte manuellement.',
      bulkUrlCol: 'URL',
      bulkHostCol: 'Hôte',
      bulkStatusCol: 'Niveau de risque',
      bulkFlagsCol: 'Signaux relevés',
      riskLow: 'Faible',
      riskMedium: 'Prudence',
      riskHigh: 'Élevé',
      noFlags: 'Aucun signal suspect',
      followWhois: 'Ouvrir l\'outil WHOIS complet',
      followDns: 'Ouvrir l\'outil DNS complet',
      followGsb: 'Vérifier sur Google Safe Browsing',
      followVt: 'Vérifier le domaine sur VirusTotal',
      daysOld: '{days} jours',
      monthsOld: '{months} mois',
      yearsOld: '{years} ans',
      sigDangerousScheme: 'Schéma de protocole dangereux ({scheme}) pouvant exécuter du code ou charger des données locales.',
      sigHttp: 'Utilise HTTP non chiffré au lieu de HTTPS.',
      sigHttpsOk: 'Utilise le protocole chiffré HTTPS.',
      sigCredentials: 'Contient "@" dans l\'adresse hôte, une ruse fréquente pour masquer le véritable domaine de destination.',
      sigIpHost: 'Utilise une adresse IP directe plutôt qu\'un nom de domaine enregistré.',
      sigPunycode: 'Contient du Punycode (xn--) ou des scripts mixtes pouvant imiter un domaine connu (homographe IDN).',
      sigBrandSpoof: 'La marque "{brand}" apparaît hors de son domaine officiel ({host}). Risque élevé d\'hameçonnage.',
      sigShortener: 'Raccourcisseur de lien connu ({host}) qui masque l\'adresse finale avant le clic.',
      sigAbuseTld: 'Utilise une extension (.{tld}) fréquemment exploitée dans les campagnes de phishing et de spam.',
      sigOpenRedirect: 'Contient un paramètre de redirection ouverte ({param}) pointant vers une autre URL.',
      sigDeepSubdomain: 'Chaîne de sous-domaines profonde ({count} niveaux) pouvant masquer le vrai domaine à droite.',
      sigLongUrl: 'URL anormalement longue ({len} caractères), souvent employée pour dissimuler une destination suspecte.',
      sigNonStandardPort: 'Utilise un port réseau non standard ({port}).',
      sigTracking: 'Contient {count} paramètre(s) de suivi marketing : {params}.',
      sigNewDomain: 'Domaine enregistré très récemment ({age}). Les domaines de moins de 90 jours présentent un risque accru.',
      sigDomainAgeOk: 'Âge d\'enregistrement du domaine : {age}.',
      sigNoMailAuth: 'Aucun enregistrement SPF ni DMARC n\'a été retourné pour ce domaine.',
      sigCleanStruct: 'Aucun motif évident d\'hameçonnage ou d\'obfuscation détecté dans la syntaxe de l\'URL.',
      truncatedNote: 'Affichage limité aux 25 premières URL par lot.',
    },
    ru: {
      localeTag: 'ru-RU',
      invalidUrl: 'Введите корректный веб-адрес (например, https://example.com).',
      emptyBulk: 'Вставьте хотя бы одну ссылку (до 25 строк) для массовой проверки.',
      checking: 'Проверяем структуру URL и запрашиваем публичные записи RDAP/DNS...',
      doneSingle: 'Бесконтактная проверка ссылки завершена.',
      doneBulk: 'Массовая проверка завершена (проанализировано ссылок: {count}).',
      verdictOk: 'Структурных признаков риска не выявлено',
      verdictWarn: 'Осторожно: проверьте отмеченные сигналы перед переходом',
      verdictDanger: 'Обнаружены структурные признаки высокого риска',
      verdictNote: 'Бесконтактная проверка анализирует синтаксис URL, данные регистрации RDAP и DNS без открытия целевого сайта. Она не заменяет антивирусную проверку содержимого страницы.',
      sectionOverview: 'Разбор URL',
      sectionSignals: 'Обнаруженные сигналы',
      sectionInfra: 'Данные домена и DNS',
      sectionCleaned: 'Параметры отслеживания удалены',
      sectionNext: 'Дальнейшие шаги проверки',
      labelNormalized: 'Нормализованный URL',
      labelHost: 'Хост (домен)',
      labelProtocol: 'Протокол',
      labelPort: 'Порт',
      labelDepth: 'Уровней поддоменов',
      labelParams: 'Параметры запроса',
      labelRegistrar: 'Регистратор',
      labelCreated: 'Дата регистрации (UTC)',
      labelAge: 'Возраст домена',
      labelExpires: 'Истекает (UTC)',
      labelDnsA: 'Записи A / AAAA',
      labelDnsMx: 'Почтовые серверы MX',
      labelSpf: 'Запись SPF',
      labelDmarc: 'Запись DMARC',
      present: 'Опубликована',
      missing: 'Не найдена',
      notReturned: 'Нет данных',
      infraLoading: 'Загружаем публичные записи RDAP и DNS...',
      infraUnavailable: 'Сервис RDAP/DNS временно недоступен; локальный анализ URL выполнен полностью.',
      infraSkippedIp: 'Проверка возраста домена RDAP/DNS пропущена, так как указан IP-адрес.',
      copyClean: 'Копировать очищенный URL',
      copyReport: 'Копировать отчет',
      copyBulk: 'Копировать таблицу (TSV)',
      copied: 'Скопировано в буфер обмена.',
      copyFailed: 'Буфер обмена недоступен. Скопируйте текст вручную.',
      bulkUrlCol: 'Ссылка',
      bulkHostCol: 'Домен',
      bulkStatusCol: 'Риск',
      bulkFlagsCol: 'Сигналы',
      riskLow: 'Низкий',
      riskMedium: 'Осторожно',
      riskHigh: 'Высокий',
      noFlags: 'Без предупреждений',
      followWhois: 'Открыть полную проверку WHOIS',
      followDns: 'Открыть полную проверку DNS',
      followGsb: 'Проверить в Google Safe Browsing',
      followVt: 'Проверить домен на VirusTotal',
      daysOld: '{days} дн.',
      monthsOld: '{months} мес.',
      yearsOld: '{years} г.',
      sigDangerousScheme: 'Опасная схема протокола ({scheme}) может выполнять код или открывать локальные ресурсы.',
      sigHttp: 'Используется незашифрованный HTTP вместо HTTPS.',
      sigHttpsOk: 'Используется защищенный протокол HTTPS.',
      sigCredentials: 'Символ "@" в адресе хоста часто используется для маскировки настоящего домена.',
      sigIpHost: 'Вместо зарегистрированного домена указан прямой IP-адрес.',
      sigPunycode: 'Обнаружен Punycode (xn--) или смешение алфавитов (возможная IDN-подмена домена).',
      sigBrandSpoof: 'Название бренда "{brand}" встречается вне его официального домена ({host}). Возможен фишинг.',
      sigShortener: 'Сервис сокращения ссылок ({host}) скрывает конечный адрес до перехода.',
      sigAbuseTld: 'Доменная зона (.{tld}) часто используется в фишинговых и спам-рассылках.',
      sigOpenRedirect: 'Найден параметр перенаправления ({param}), указывающий на другой URL.',
      sigDeepSubdomain: 'Многоуровневый поддомен ({count} частей) может скрывать реальный корневой домен справа.',
      sigLongUrl: 'Необычно длинный URL ({len} символов) нередко применяется для маскировки адреса.',
      sigNonStandardPort: 'Используется нестандартный сетевой порт ({port}).',
      sigTracking: 'Обнаружено параметров отслеживания ({count}): {params}.',
      sigNewDomain: 'Недавно зарегистрированный домен (возраст: {age}). Домены младше 90 дней несут повышенный риск фишинга.',
      sigDomainAgeOk: 'Возраст регистрации домена: {age}.',
      sigNoMailAuth: 'Для этого домена не найдены записи почтовой аутентификации SPF и DMARC.',
      sigCleanStruct: 'Явных признаков фишинга или маскировки в синтаксисе URL не обнаружено.',
      truncatedNote: 'Показаны первые 25 ссылок (лимит на одну проверку).',
    },
    nl: {
      localeTag: 'nl-NL',
      invalidUrl: 'Voer een geldig webadres in (bijv. https://example.com).',
      emptyBulk: 'Plak minstens één URL (tot 25 regels) om een bulkcontrole te starten.',
      checking: 'URL-structuur wordt geanalyseerd en openbare RDAP/DNS-records worden opgevraagd...',
      doneSingle: 'Contactloze URL-controle voltooid.',
      doneBulk: 'Bulkcontrole voltooid ({count} URL\'s geanalyseerd).',
      verdictOk: 'Geen structurele waarschuwingssignalen gevonden',
      verdictWarn: 'Let op: bekijk de gemarkeerde signalen voordat je opent',
      verdictDanger: 'Structurele signalen met hoog risico gevonden',
      verdictNote: 'Contactloze controle onderzoekt URL-syntaxis, openbare RDAP-registratie en DNS-records zonder de doelpagina te laden. Het vervangt geen live malware-scanner.',
      sectionOverview: 'URL-overzicht',
      sectionSignals: 'Waargenomen structuursignalen',
      sectionInfra: 'Live domein- & DNS-gegevens',
      sectionCleaned: 'Trackingparameters verwijderd',
      sectionNext: 'Volgende controlestappen',
      labelNormalized: 'Genormaliseerde URL',
      labelHost: 'Hostnaam',
      labelProtocol: 'Protocol',
      labelPort: 'Poort',
      labelDepth: 'Subdomein-diepte',
      labelParams: 'Queryparameters',
      labelRegistrar: 'Registrar',
      labelCreated: 'Geregistreerd (UTC)',
      labelAge: 'Domeinleeftijd',
      labelExpires: 'Vervaldatum (UTC)',
      labelDnsA: 'A / AAAA-records',
      labelDnsMx: 'MX-mailservers',
      labelSpf: 'SPF-record',
      labelDmarc: 'DMARC-record',
      present: 'Aanwezig',
      missing: 'Niet gevonden',
      notReturned: 'Niet beschikbaar',
      infraLoading: 'Openbare RDAP- en DNS-records worden geladen...',
      infraUnavailable: 'Live RDAP/DNS-controle tijdelijk niet bereikbaar; de lokale URL-analyse is wel compleet.',
      infraSkippedIp: 'RDAP/DNS-domeincontrole overgeslagen omdat de host een IP-adres is.',
      copyClean: 'Schone URL kopiëren',
      copyReport: 'Samenvatting kopiëren',
      copyBulk: 'Bulktabel kopiëren (TSV)',
      copied: 'Gekopieerd naar klembord.',
      copyFailed: 'Klembord niet beschikbaar. Kopieer de tekst handmatig.',
      bulkUrlCol: 'URL',
      bulkHostCol: 'Host',
      bulkStatusCol: 'Risiconiveau',
      bulkFlagsCol: 'Gevonden signalen',
      riskLow: 'Laag',
      riskMedium: 'Let op',
      riskHigh: 'Hoog',
      noFlags: 'Geen structuurmeldingen',
      followWhois: 'Volledige WHOIS-lookup openen',
      followDns: 'Volledige DNS-lookup openen',
      followGsb: 'Controleer bij Google Safe Browsing',
      followVt: 'Controleer domein op VirusTotal',
      daysOld: '{days} dagen',
      monthsOld: '{months} maanden',
      yearsOld: '{years} jaar',
      sigDangerousScheme: 'Gevaarlijk protocol ({scheme}) kan code uitvoeren of lokale bestanden aanspreken.',
      sigHttp: 'Gebruikt onversleuteld HTTP in plaats van HTTPS.',
      sigHttpsOk: 'Gebruikt het versleutelde HTTPS-protocol.',
      sigCredentials: 'Bevat "@" in het hostgedeelte, een bekende truc om het echte doeldomein te verbergen.',
      sigIpHost: 'Gebruikt een direct IP-adres in plaats van een geregistreerde domeinnaam.',
      sigPunycode: 'Bevat Punycode (xn--) of gemengde tekensets (mogelijke IDN-homograaf-spoofing).',
      sigBrandSpoof: 'Merknaam "{brand}" staat buiten het officiële hoofddomein ({host}). Controleer op phishing.',
      sigShortener: 'Bekende linkverkorter ({host}) verbergt het uiteindelijke webadres tot je klikt.',
      sigAbuseTld: 'Gebruikt een extensie (.{tld}) die vaak voorkomt bij phishing en inkomende spamlinks.',
      sigOpenRedirect: 'Bevat een doorverwijsparameter ({param}) naar een andere URL.',
      sigDeepSubdomain: 'Diepe subdomeinketen ({count} delen) kan het echte hoofddomein rechts verhullen.',
      sigLongUrl: 'Ongewoon lange URL ({len} tekens), vaak gebruikt om verdachte adressen te maskeren.',
      sigNonStandardPort: 'Gebruikt een niet-standaard netwerkpoort ({port}).',
      sigTracking: 'Bevat {count} tracking- of marketingparameter(s): {params}.',
      sigNewDomain: 'Zeer jong domein ({age} oud). Domeinen jonger dan 90 dagen hebben een verhoogd phishingrisico.',
      sigDomainAgeOk: 'Leeftijd van domeinregistratie: {age}.',
      sigNoMailAuth: 'Er zijn geen SPF- of DMARC-records teruggevonden voor dit domein.',
      sigCleanStruct: 'Geen duidelijke phishing- of verhullingspatronen gevonden in de URL-syntaxis.',
      truncatedNote: 'De eerste 25 URL\'s worden getoond (limiet per reeks).',
    },
    ar: {
      localeTag: 'ar',
      invalidUrl: 'أدخل رابط موقع صالح (مثال: https://example.com).',
      emptyBulk: 'ألصق رابطاً واحداً على الأقل (حتى 25 سطراً) لبدء الفحص الجماعي.',
      checking: 'جارٍ فحص بنية الرابط والاستعلام عن سجلات RDAP وDNS العامة...',
      doneSingle: 'اكتمل فحص الرابط بدون فتح الصفحة.',
      doneBulk: 'اكتمل الفحص الجماعي (تم تحليل {count} روابط).',
      verdictOk: 'لم يتم رصد مؤشرات خطر بنيوية واضحة',
      verdictWarn: 'تنبيه: راجع المؤشرات المرصودة قبل فتح الرابط',
      verdictDanger: 'تم رصد مؤشرات خطر بنيوية عالية',
      verdictNote: 'يفحص التحليل الصامت بنية الرابط وبيانات تسجيل النطاق (RDAP) وسجلات DNS دون فتح الصفحة المستهدفة. لا يغني هذا الفحص عن برامج مكافحة الفيروسات الحية.',
      sectionOverview: 'تفاصيل الرابط',
      sectionSignals: 'المؤشرات البنيوية المرصودة',
      sectionInfra: 'بيانات النطاق وDNS المباشرة',
      sectionCleaned: 'تمت إزالة معاملات التتبع',
      sectionNext: 'خطوات التحقق التالية',
      labelNormalized: 'الرابط الموحّد',
      labelHost: 'اسم المضيف',
      labelProtocol: 'البروتوكول',
      labelPort: 'المنفذ',
      labelDepth: 'مستويات النطاق الفرعي',
      labelParams: 'معاملات الاستعلام',
      labelRegistrar: 'المسجّل',
      labelCreated: 'تاريخ التسجيل (UTC)',
      labelAge: 'عمر النطاق',
      labelExpires: 'تاريخ الانتهاء (UTC)',
      labelDnsA: 'سجلات A / AAAA',
      labelDnsMx: 'خوادم البريد MX',
      labelSpf: 'سجل SPF',
      labelDmarc: 'سجل DMARC',
      present: 'منشور',
      missing: 'غير موجود',
      notReturned: 'غير متوفر',
      infraLoading: 'جارٍ تحميل سجلات RDAP وDNS العامة...',
      infraUnavailable: 'تعذّر الوصول لخدمة RDAP/DNS حالياً، لكن الفحص المحلي لبنية الرابط مكتمل.',
      infraSkippedIp: 'تم تخطي فحص عمر النطاق لأن العنوان عبارة عن رقم IP مباشر.',
      copyClean: 'نسخ الرابط النظيف',
      copyReport: 'نسخ ملخص التقرير',
      copyBulk: 'نسخ جدول النتائج (TSV)',
      copied: 'تم النسخ إلى الحافظة.',
      copyFailed: 'الحافظة غير متاحة. يرجى النسخ يدوياً.',
      bulkUrlCol: 'الرابط',
      bulkHostCol: 'النطاق',
      bulkStatusCol: 'مستوى الخطر',
      bulkFlagsCol: 'المؤشرات المرصودة',
      riskLow: 'منخفض',
      riskMedium: 'تنبيه',
      riskHigh: 'مرتفع',
      noFlags: 'لا توجد مؤشرات بنيوية',
      followWhois: 'فتح أداة فحص WHOIS الكاملة',
      followDns: 'فتح أداة فحص DNS الكاملة',
      followGsb: 'فحص عبر Google Safe Browsing',
      followVt: 'فحص النطاق عبر VirusTotal',
      daysOld: '{days} يوماً',
      monthsOld: '{months} شهراً',
      yearsOld: '{years} سنوات',
      sigDangerousScheme: 'بروتوكول خطير ({scheme}) قد ينفّذ شيفرات برمجية أو يحمّل ملفات محلية.',
      sigHttp: 'يستخدم بروتوكول HTTP غير المشفّر بدلاً من HTTPS.',
      sigHttpsOk: 'يستخدم بروتوكول HTTPS المشفّر.',
      sigCredentials: 'يحتوي الرابط على الرمز "@" لإخفاء النطاق الحقيقي الذي سينقلك إليه.',
      sigIpHost: 'يستخدم عنوان IP رقمياً مباشراً بدلاً من اسم نطاق مسجل.',
      sigPunycode: 'يحتوي على ترميز Punycode (xn--) أو أحرف مختلطة قد تقلد نطاقات موثوقة.',
      sigBrandSpoof: 'اسم العلامة "{brand}" يظهر خارج نطاقها الرسمي ({host}). تحقق لاحتمال التصيد.',
      sigShortener: 'رابط مختصر معروف ({host}) يخفي العنوان النهائي قبل النقر عليه.',
      sigAbuseTld: 'يستخدم امتداد نطاق (.{tld}) يكثر استغلاله في حملات التصيد والروابط المزعجة.',
      sigOpenRedirect: 'يحتوي على معامل إعادة توجيه مفتوح ({param}) يشير إلى رابط خارجي آخر.',
      sigDeepSubdomain: 'سلسلة نطاقات فرعية طويلة ({count} أجزاء) قد تخفي النطاق الرئيسي الحقيقي.',
      sigLongUrl: 'رابط طويل بشكل غير معتاد ({len} حرفاً)، وهو أسلوب شائع لإخفاء الوجهات المشبوهة.',
      sigNonStandardPort: 'يستخدم منفذ شبكة غير قياسي ({port}).',
      sigTracking: 'يحتوي على {count} من معاملات التتبع التسويقي: {params}.',
      sigNewDomain: 'نطاق مسجل حديثاً (العمر: {age}). النطاقات الأحدث من 90 يوماً تحمل خطر تصيد أعلى.',
      sigDomainAgeOk: 'عمر تسجيل النطاق: {age}.',
      sigNoMailAuth: 'لم يتم العثور على سجلات مصادقة البريد SPF أو DMARC لهذا النطاق.',
      sigCleanStruct: 'لم تظهر أنماط تصيد أو تمويه واضحة في بنية الرابط.',
      truncatedNote: 'يتم عرض أول 25 رابطاً فقط (الحد الأقصى للدفعة الواحدة).',
    },
    es: {
      localeTag: 'es-ES',
      invalidUrl: 'Introduce una dirección web válida (p. ej. https://example.com).',
      emptyBulk: 'Pega al menos una URL (hasta 25 líneas) para iniciar el análisis masivo.',
      checking: 'Analizando la estructura de la URL y consultando registros RDAP/DNS públicos...',
      doneSingle: 'Verificación de enlace sin contacto completada.',
      doneBulk: 'Análisis masivo completado ({count} URLs revisadas).',
      verdictOk: 'Sin señales estructurales de riesgo detectadas',
      verdictWarn: 'Precaución: revisa las señales marcadas antes de abrir',
      verdictDanger: 'Señales estructurales de alto riesgo detectadas',
      verdictNote: 'El análisis sin contacto inspecciona la sintaxis de la URL, el registro público RDAP y los registros DNS sin cargar la página destino. No sustituye a un antivirus en vivo.',
      sectionOverview: 'Desglose de la URL',
      sectionSignals: 'Señales estructurales observadas',
      sectionInfra: 'Datos en vivo de dominio y DNS',
      sectionCleaned: 'Parámetros de rastreo eliminados',
      sectionNext: 'Siguientes pasos de verificación',
      labelNormalized: 'URL normalizada',
      labelHost: 'Nombre de host',
      labelProtocol: 'Protocolo',
      labelPort: 'Puerto',
      labelDepth: 'Niveles de subdominio',
      labelParams: 'Parámetros de consulta',
      labelRegistrar: 'Registrador',
      labelCreated: 'Registrado (UTC)',
      labelAge: 'Edad del dominio',
      labelExpires: 'Vencimiento (UTC)',
      labelDnsA: 'Registros A / AAAA',
      labelDnsMx: 'Servidores de correo MX',
      labelSpf: 'Registro SPF',
      labelDmarc: 'Registro DMARC',
      present: 'Publicado',
      missing: 'No encontrado',
      notReturned: 'No devuelto',
      infraLoading: 'Cargando registros públicos RDAP y DNS...',
      infraUnavailable: 'Consulta RDAP/DNS en vivo no disponible ahora; el análisis local de la URL sigue completo.',
      infraSkippedIp: 'Consulta RDAP/DNS omitida porque el host es una dirección IP.',
      copyClean: 'Copiar URL limpia',
      copyReport: 'Copiar resumen',
      copyBulk: 'Copiar tabla (TSV)',
      copied: 'Copiado al portapapeles.',
      copyFailed: 'Portapapeles no disponible. Copia el texto manualmente.',
      bulkUrlCol: 'URL',
      bulkHostCol: 'Host',
      bulkStatusCol: 'Nivel de riesgo',
      bulkFlagsCol: 'Señales detectadas',
      riskLow: 'Bajo',
      riskMedium: 'Precaución',
      riskHigh: 'Alto',
      noFlags: 'Sin alertas estructurales',
      followWhois: 'Abrir consulta WHOIS completa',
      followDns: 'Abrir consulta DNS completa',
      followGsb: 'Comprobar en Google Safe Browsing',
      followVt: 'Revisar dominio en VirusTotal',
      daysOld: '{days} días',
      monthsOld: '{months} meses',
      yearsOld: '{years} años',
      sigDangerousScheme: 'Esquema de protocolo peligroso ({scheme}) capaz de ejecutar código o cargar datos locales.',
      sigHttp: 'Usa HTTP sin cifrar en lugar de HTTPS.',
      sigHttpsOk: 'Usa el protocolo cifrado HTTPS.',
      sigCredentials: 'Incluye "@" en la autoridad de la URL, un truco clásico para ocultar el host real de destino.',
      sigIpHost: 'Usa una dirección IP directa en vez de un nombre de dominio registrado.',
      sigPunycode: 'Contiene Punycode (xn--) o alfabetos mixtos que pueden imitar dominios legítimos (homógrafo IDN).',
      sigBrandSpoof: 'La marca "{brand}" aparece fuera de su dominio oficial ({host}). Revisa un posible phishing.',
      sigShortener: 'Acortador de enlaces conocido ({host}) que oculta el destino final hasta hacer clic.',
      sigAbuseTld: 'Usa una extensión (.{tld}) abusada con frecuencia en campañas de phishing y spam.',
      sigOpenRedirect: 'Contiene un parámetro de redirección abierta ({param}) apuntando a otra URL.',
      sigDeepSubdomain: 'Cadena larga de subdominios ({count} niveles) que puede disimular el dominio real a la derecha.',
      sigLongUrl: 'URL inusualmente larga ({len} caracteres), usada a menudo para ocultar hosts sospechosos.',
      sigNonStandardPort: 'Utiliza un puerto de red no estándar ({port}).',
      sigTracking: 'Contiene {count} parámetro(s) de seguimiento: {params}.',
      sigNewDomain: 'Dominio registrado recientemente ({age}). Los dominios con menos de 90 días conllevan mayor riesgo.',
      sigDomainAgeOk: 'Antigüedad de registro del dominio: {age}.',
      sigNoMailAuth: 'No se devolvieron registros SPF ni DMARC de autenticación de correo para este dominio.',
      sigCleanStruct: 'No se observaron patrones obvios de phishing ni ofuscación en la sintaxis de la URL.',
      truncatedNote: 'Mostrando las primeras 25 URLs (límite por lote).',
    },
  };

  function getStrings(lang) {
    return I18N_STRINGS[lang] || I18N_STRINGS.en;
  }

  function fmt(template, vars) {
    return String(template).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? String(vars[k]) : ''));
  }

  function isIpHost(host) {
    if (!host) return false;
    if (host.startsWith('[') && host.endsWith(']')) return true;
    return /^(\d{1,3}\.){3}\d{1,3}$/.test(host);
  }

  function hasMixedScripts(raw) {
    const hasLatin = /[A-Za-z]/.test(raw);
    const hasCyrillic = /[\u0400-\u04FF]/.test(raw);
    const hasGreek = /[\u0370-\u03FF]/.test(raw);
    return (hasLatin && hasCyrillic) || (hasLatin && hasGreek) || (hasCyrillic && hasGreek);
  }

  function cleanTrackingUrl(parsed) {
    const copy = new URL(parsed.href);
    const removed = [];
    for (const key of [...copy.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
        removed.push(key);
        copy.searchParams.delete(key);
      }
    }
    return { cleaned: copy.href, removed };
  }

  function analyzeUrl(rawInput, lang) {
    const t = getStrings(lang);
    const raw = String(rawInput || '').trim();
    if (!raw || /[\u0000-\u001f\u007f]/.test(raw)) {
      return { valid: false, error: t.invalidUrl };
    }

    const schemeMatch = raw.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    if (schemeMatch && !['http', 'https'].includes(schemeMatch[1].toLowerCase())) {
      const scheme = schemeMatch[1].toLowerCase() + ':';
      return {
        valid: true,
        dangerousScheme: true,
        normalized: raw,
        protocol: scheme,
        host: '',
        port: '',
        labels: [],
        paramCount: 0,
        cleanedUrl: raw,
        removedTracking: [],
        risk: 'danger',
        signals: [{ level: 'danger', code: 'dangerous_scheme', text: fmt(t.sigDangerousScheme, { scheme }) }],
        canQueryInfra: false,
      };
    }

    let parsed;
    try {
      const candidate = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
      parsed = new URL(candidate);
    } catch {
      return { valid: false, error: t.invalidUrl };
    }

    const host = parsed.hostname.replace(/\.$/, '').toLowerCase();
    const isIp = isIpHost(host);
    const labels = host ? host.split('.') : [];
    if (!host || (!isIp && (labels.length < 2 || host.length > 253 || !labels.every((l) => /^[a-z0-9-]+$/i.test(l))))) {
      return { valid: false, error: t.invalidUrl };
    }

    const signals = [];
    let score = 0;

    if (parsed.protocol === 'http:') {
      score += 1;
      signals.push({ level: 'warn', code: 'http', text: t.sigHttp });
    } else {
      signals.push({ level: 'ok', code: 'https', text: t.sigHttpsOk });
    }

    if (parsed.username || parsed.password) {
      score += 3;
      signals.push({ level: 'danger', code: 'credentials', text: t.sigCredentials });
    }

    if (isIp) {
      score += 3;
      signals.push({ level: 'danger', code: 'ip_host', text: t.sigIpHost });
    }

    const rawHostMatch = raw.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
    if (host.includes('xn--') || hasMixedScripts(rawHostMatch)) {
      score += 3;
      signals.push({ level: 'danger', code: 'punycode', text: t.sigPunycode });
    }

    if (!isIp) {
      const rootDomain = labels.slice(-2).join('.');
      if (SHORTENERS.has(host) || SHORTENERS.has(rootDomain)) {
        score += 2;
        signals.push({ level: 'warn', code: 'shortener', text: fmt(t.sigShortener, { host }) });
      }

      const tld = labels[labels.length - 1];
      if (HIGH_ABUSE_TLDS.has(tld)) {
        score += 2;
        signals.push({ level: 'warn', code: 'abuse_tld', text: fmt(t.sigAbuseTld, { tld }) });
      }

      for (const [brand, officialDomains] of Object.entries(BRAND_ROOTS)) {
        const matchesOfficial = officialDomains.some((d) => host === d || host.endsWith('.' + d));
        if (!matchesOfficial) {
          const brandRegex = new RegExp(`(^|[.-])${brand}([.-]|$)`, 'i');
          if (brandRegex.test(host)) {
            score += 3;
            signals.push({ level: 'danger', code: 'brand_spoof', text: fmt(t.sigBrandSpoof, { brand, host }) });
            break;
          }
        }
      }

      if (labels.length >= 4) {
        score += 1;
        signals.push({ level: 'warn', code: 'deep_subdomain', text: fmt(t.sigDeepSubdomain, { count: labels.length }) });
      }
    }

    if (parsed.port && !['80', '443'].includes(parsed.port)) {
      score += 2;
      signals.push({ level: 'warn', code: 'nonstandard_port', text: fmt(t.sigNonStandardPort, { port: parsed.port }) });
    }

    for (const [k, v] of parsed.searchParams.entries()) {
      const kl = k.toLowerCase();
      if (REDIRECT_PARAMS.has(kl) && /^(https?:\/\/|\/\/|%2f%2f)/i.test(v)) {
        score += 2;
        signals.push({ level: 'warn', code: 'open_redirect', text: fmt(t.sigOpenRedirect, { param: k }) });
        break;
      }
    }

    if (parsed.href.length > 160) {
      score += 1;
      signals.push({ level: 'warn', code: 'long_url', text: fmt(t.sigLongUrl, { len: parsed.href.length }) });
    }

    const { cleaned, removed } = cleanTrackingUrl(parsed);
    if (removed.length > 0) {
      signals.push({ level: 'info', code: 'tracking', text: fmt(t.sigTracking, { count: removed.length, params: removed.join(', ') }) });
    }

    const nonOkFlags = signals.filter((s) => s.level === 'warn' || s.level === 'danger');
    if (nonOkFlags.length === 0) {
      signals.push({ level: 'ok', code: 'clean', text: t.sigCleanStruct });
    }

    const risk = score >= 3 ? 'danger' : score >= 1 ? 'warn' : 'ok';

    return {
      valid: true,
      dangerousScheme: false,
      normalized: parsed.href,
      protocol: parsed.protocol,
      host,
      isIp,
      port: parsed.port || (parsed.protocol === 'https:' ? '443' : '80'),
      labels,
      paramCount: [...parsed.searchParams.keys()].length,
      cleanedUrl: cleaned,
      removedTracking: removed,
      risk,
      score,
      signals,
      canQueryInfra: !isIp,
    };
  }

  function analyzeBulkUrls(rawText, lang) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const truncated = lines.length > 25;
    const slice = lines.slice(0, 25);
    const items = slice.map((line) => ({ input: line, result: analyzeUrl(line, lang) }));
    return { items, truncated, totalLines: lines.length };
  }

  function domainAgeDetails(createdValue, lang) {
    const t = getStrings(lang);
    const date = new Date(createdValue || NaN);
    const now = new Date();
    if (!Number.isFinite(date.getTime()) || date > now) return { label: t.notReturned, days: null };
    const days = Math.floor((now.getTime() - date.getTime()) / 86400000);
    if (days < 60) return { label: fmt(t.daysOld, { days }), days };
    if (days < 365) return { label: fmt(t.monthsOld, { months: Math.floor(days / 30) }), days };
    const years = Math.floor(days / 365);
    return { label: fmt(t.yearsOld, { years }), days };
  }

  function formatUtcDate(value, lang) {
    const t = getStrings(lang);
    const date = new Date(value || NaN);
    if (!Number.isFinite(date.getTime())) return t.notReturned;
    try {
      return new Intl.DateTimeFormat(t.localeTag, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
    } catch {
      return date.toISOString().slice(0, 10);
    }
  }

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  async function fetchJsonEndpoint(endpointPath, payload, signal) {
    const cfg = global.MYRECON;
    if (!cfg || !endpointPath) return null;
    const response = await fetch((cfg.apiBase || '') + endpointPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    if (!response.ok) return null;
    return response.json();
  }

  async function fetchInfra(host, signal) {
    const cfg = global.MYRECON;
    if (!cfg || !cfg.endpoints) return null;
    const [whoisRes, dnsRes] = await Promise.allSettled([
      fetchJsonEndpoint(cfg.endpoints.whois, { domain: host }, signal),
      fetchJsonEndpoint(cfg.endpoints.dns, { domain: host, exact_host: true }, signal),
    ]);
    const whoisData = whoisRes.status === 'fulfilled' && whoisRes.value
      ? whoisRes.value.cards?.find((c) => c && c.kind === 'whois')?.data || null
      : null;
    const dnsData = dnsRes.status === 'fulfilled' && dnsRes.value
      ? dnsRes.value.cards?.find((c) => c && c.kind === 'dns')?.data || null
      : null;
    const mailData = dnsRes.status === 'fulfilled' && dnsRes.value
      ? dnsRes.value.cards?.find((c) => c && c.kind === 'mail_security')?.data || null
      : null;
    if (!whoisData && !dnsData && !mailData) return null;
    return { whoisData, dnsData, mailData };
  }

  function copyWithFeedback(button, text, t) {
    const feedback = el('span', '', 'i18n-copy-note');
    feedback.setAttribute('role', 'status');
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        feedback.textContent = t.copied;
      } catch {
        feedback.textContent = t.copyFailed;
      }
    });
    return feedback;
  }

  function initLinkChecker(root) {
    const lang = root.dataset.locale || document.documentElement.lang || 'en';
    const t = getStrings(lang);

    const tabs = [...root.querySelectorAll('[data-lc-tab]')];
    const panels = [...root.querySelectorAll('[data-lc-panel]')];
    for (const tab of tabs) {
      tab.addEventListener('click', () => {
        const target = tab.dataset.lcTab;
        for (const item of tabs) {
          const active = item.dataset.lcTab === target;
          item.setAttribute('aria-selected', String(active));
          item.classList.toggle('is-active', active);
        }
        for (const panel of panels) {
          panel.hidden = panel.dataset.lcPanel !== target;
        }
      });
    }

    const singleForm = root.querySelector('[data-lc-single-form]');
    const urlInput = singleForm?.querySelector('input[name="url"]');
    const singleStatus = root.querySelector('[data-lc-single-status]');
    const singleOutput = root.querySelector('[data-lc-single-output]');
    const sampleButtons = [...root.querySelectorAll('[data-lc-sample]')];

    for (const btn of sampleButtons) {
      btn.addEventListener('click', () => {
        if (!urlInput || !singleForm) return;
        urlInput.value = btn.dataset.lcSample || '';
        singleForm.requestSubmit();
      });
    }

    let activeController = null;

    if (singleForm && urlInput && singleOutput && singleStatus) {
      singleForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (activeController) activeController.abort();

        singleOutput.hidden = true;
        singleOutput.replaceChildren();
        const analysis = analyzeUrl(urlInput.value, lang);
        if (!analysis.valid) {
          urlInput.setAttribute('aria-invalid', 'true');
          singleStatus.textContent = analysis.error;
          singleStatus.dataset.state = 'error';
          urlInput.focus();
          return;
        }

        urlInput.removeAttribute('aria-invalid');
        singleStatus.textContent = analysis.canQueryInfra ? t.checking : t.doneSingle;
        singleStatus.dataset.state = 'working';

        const banner = el('div', '', `i18n-verdict i18n-verdict--${analysis.risk}`);
        const bannerTitle = el('strong', analysis.risk === 'danger' ? t.verdictDanger : analysis.risk === 'warn' ? t.verdictWarn : t.verdictOk);
        const bannerNote = el('p', t.verdictNote);
        banner.append(bannerTitle, bannerNote);

        const overviewCard = el('section', '', 'i18n-card');
        overviewCard.append(el('h3', t.sectionOverview));
        const kv = el('dl', '', 'i18n-kv');
        const rows = [
          [t.labelNormalized, analysis.normalized],
          [t.labelHost, analysis.host || t.notReturned],
          [t.labelProtocol, analysis.protocol],
          [t.labelPort, analysis.port || t.notReturned],
          [t.labelDepth, String(analysis.labels.length)],
          [t.labelParams, String(analysis.paramCount)],
        ];
        for (const [k, v] of rows) {
          const item = el('div');
          item.append(el('dt', k), el('dd', v));
          kv.append(item);
        }
        overviewCard.append(kv);

        const signalsCard = el('section', '', 'i18n-card');
        signalsCard.append(el('h3', t.sectionSignals));
        const signalList = el('ul', '', 'i18n-signal-list');
        for (const sig of analysis.signals) {
          signalList.append(el('li', sig.text, `i18n-sig i18n-sig--${sig.level}`));
        }
        signalsCard.append(signalList);

        const infraCard = el('section', '', 'i18n-card');
        infraCard.append(el('h3', t.sectionInfra));
        const infraBody = el('div');
        infraBody.append(el('p', analysis.canQueryInfra ? t.infraLoading : t.infraSkippedIp, 'i18n-muted'));
        infraCard.append(infraBody);

        const actionsRow = el('div', '', 'i18n-actions');
        const summaryLines = [
          `URL: ${analysis.normalized}`,
          `Host: ${analysis.host}`,
          ...analysis.signals.map((s) => `- [${s.level}] ${s.text}`),
        ];
        const copyReportBtn = el('button', t.copyReport, 'btn btn-sm btn-ghost');
        copyReportBtn.type = 'button';
        actionsRow.append(copyReportBtn, copyWithFeedback(copyReportBtn, summaryLines.join('\n'), t));

        if (analysis.removedTracking.length > 0) {
          const cleanBtn = el('button', t.copyClean, 'btn btn-sm');
          cleanBtn.type = 'button';
          actionsRow.append(cleanBtn, copyWithFeedback(cleanBtn, analysis.cleanedUrl, t));
        }

        const nextCard = el('section', '', 'i18n-card');
        nextCard.append(el('h3', t.sectionNext));
        const nextList = el('ul', '', 'i18n-next-links');
        const links = [
          ['/whois-lookup.html', t.followWhois, false],
          ['/dns-lookup.html', t.followDns, false],
        ];
        if (analysis.host) {
          links.push([`https://transparencyreport.google.com/safe-browsing/search?url=${encodeURIComponent(analysis.normalized)}`, t.followGsb, true]);
          links.push([`https://www.virustotal.com/gui/domain/${encodeURIComponent(analysis.host)}`, t.followVt, true]);
        }
        for (const [href, label, external] of links) {
          const li = el('li');
          const a = el('a', label);
          a.href = href;
          if (external) {
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
          }
          li.append(a);
          nextList.append(li);
        }
        nextCard.append(nextList);

        singleOutput.append(banner, overviewCard, signalsCard, infraCard, actionsRow, nextCard);
        singleOutput.hidden = false;

        if (!analysis.canQueryInfra) {
          singleStatus.textContent = t.doneSingle;
          singleStatus.dataset.state = 'done';
          return;
        }

        activeController = new AbortController();
        const timer = setTimeout(() => activeController.abort(), 20000);
        try {
          const infra = await fetchInfra(analysis.host, activeController.signal);
          infraBody.replaceChildren();
          if (!infra) {
            infraBody.append(el('p', t.infraUnavailable, 'i18n-muted'));
          } else {
            const w = infra.whoisData || {};
            const d = infra.dnsData || {};
            const m = infra.mailData || {};
            const age = domainAgeDetails(w.created, lang);
            const aRecords = [...(d.records?.A || []), ...(d.records?.AAAA || [])].map((r) => r.value).filter(Boolean);
            const mxRecords = (d.records?.MX || []).map((r) => r.value).filter(Boolean);
            const spf = m.spf?.record ? t.present : t.missing;
            const dmarc = m.dmarc?.record ? t.present : t.missing;

            const infraKv = el('dl', '', 'i18n-kv');
            const infraRows = [
              [t.labelRegistrar, w.registrar || t.notReturned],
              [t.labelCreated, formatUtcDate(w.created, lang)],
              [t.labelAge, age.label],
              [t.labelExpires, formatUtcDate(w.expires, lang)],
              [t.labelDnsA, aRecords.length ? aRecords.slice(0, 4).join(', ') : t.notReturned],
              [t.labelDnsMx, mxRecords.length ? mxRecords.slice(0, 3).join(', ') : t.notReturned],
              [t.labelSpf, spf],
              [t.labelDmarc, dmarc],
            ];
            for (const [k, v] of infraRows) {
              const row = el('div');
              row.append(el('dt', k), el('dd', v));
              infraKv.append(row);
            }
            infraBody.append(infraKv);

            if (age.days != null && age.days < 90) {
              signalList.append(el('li', fmt(t.sigNewDomain, { age: age.label }), 'i18n-sig i18n-sig--danger'));
              if (analysis.risk !== 'danger') {
                banner.className = 'i18n-verdict i18n-verdict--danger';
                bannerTitle.textContent = t.verdictDanger;
              }
            } else if (age.days != null) {
              signalList.append(el('li', fmt(t.sigDomainAgeOk, { age: age.label }), 'i18n-sig i18n-sig--ok'));
            }
            if (!m.spf?.record && !m.dmarc?.record && (aRecords.length || mxRecords.length)) {
              signalList.append(el('li', t.sigNoMailAuth, 'i18n-sig i18n-sig--info'));
            }
          }
        } catch {
          infraBody.replaceChildren(el('p', t.infraUnavailable, 'i18n-muted'));
        } finally {
          clearTimeout(timer);
          singleStatus.textContent = t.doneSingle;
          singleStatus.dataset.state = 'done';
        }
      });
    }

    const bulkForm = root.querySelector('[data-lc-bulk-form]');
    const bulkInput = bulkForm?.querySelector('textarea[name="urls"]');
    const bulkStatus = root.querySelector('[data-lc-bulk-status]');
    const bulkOutput = root.querySelector('[data-lc-bulk-output]');
    const bulkSampleBtn = root.querySelector('[data-lc-bulk-sample]');

    if (bulkSampleBtn && bulkInput && bulkForm) {
      bulkSampleBtn.addEventListener('click', () => {
        bulkInput.value = [
          'https://www.myrecon.xyz/guides/',
          'http://paypal.com.verify-login.top/account?redirect=https://example.com',
          'https://bit.ly/3example?utm_source=newsletter',
          'https://xn--pple-43d.com/login',
        ].join('\n');
        bulkForm.requestSubmit();
      });
    }

    if (bulkForm && bulkInput && bulkOutput && bulkStatus) {
      bulkForm.addEventListener('submit', (event) => {
        event.preventDefault();
        bulkOutput.hidden = true;
        bulkOutput.replaceChildren();
        const { items, truncated } = analyzeBulkUrls(bulkInput.value, lang);
        if (!items.length) {
          bulkStatus.textContent = t.emptyBulk;
          bulkStatus.dataset.state = 'error';
          bulkInput.focus();
          return;
        }

        const wrap = el('div', '', 'discovery-table-wrap');
        const table = el('table');
        const thead = el('thead');
        const headRow = el('tr');
        for (const h of [t.bulkUrlCol, t.bulkHostCol, t.bulkStatusCol, t.bulkFlagsCol]) {
          const th = el('th', h);
          th.scope = 'col';
          headRow.append(th);
        }
        thead.append(headRow);
        const tbody = el('tbody');
        const tsvRows = [[t.bulkUrlCol, t.bulkHostCol, t.bulkStatusCol, t.bulkFlagsCol].join('\t')];

        for (const { input, result } of items) {
          const tr = el('tr');
          const riskLabel = !result.valid ? t.riskHigh : result.risk === 'danger' ? t.riskHigh : result.risk === 'warn' ? t.riskMedium : t.riskLow;
          const flagsText = !result.valid
            ? result.error
            : result.signals.filter((s) => s.level === 'warn' || s.level === 'danger').map((s) => s.text).join(' | ') || t.noFlags;
          const tdUrl = el('td');
          tdUrl.append(el('code', input));
          const tdHost = el('td', result.valid ? result.host || result.protocol : '-');
          const tdRisk = el('td');
          tdRisk.append(el('span', riskLabel, `i18n-badge i18n-badge--${result.valid ? result.risk : 'danger'}`));
          const tdFlags = el('td', flagsText);
          tr.append(tdUrl, tdHost, tdRisk, tdFlags);
          tbody.append(tr);
          tsvRows.push([input, result.valid ? result.host || result.protocol : '-', riskLabel, flagsText].join('\t'));
        }

        table.append(thead, tbody);
        wrap.append(table);
        if (truncated) bulkOutput.append(el('p', t.truncatedNote, 'i18n-muted'));
        bulkOutput.append(wrap);

        const copyRow = el('div', '', 'i18n-actions');
        const copyBtn = el('button', t.copyBulk, 'btn btn-sm btn-ghost');
        copyBtn.type = 'button';
        copyRow.append(copyBtn, copyWithFeedback(copyBtn, tsvRows.join('\n'), t));
        bulkOutput.append(copyRow);
        bulkOutput.hidden = false;

        bulkStatus.textContent = fmt(t.doneBulk, { count: items.length });
        bulkStatus.dataset.state = 'done';
      });
    }
  }

  function initScannerForms() {
    const forms = document.querySelectorAll('[data-i18n-scanner-form]');
    for (const form of forms) {
      const tool = form.dataset.tool === 'email' ? 'email' : 'username';
      const input = form.querySelector('input[type="text"], input[type="email"]');
      const linkedBox = form.querySelector('input[name="linked"]');
      const sampleBtn = form.querySelector('[data-scanner-sample]');

      const launch = (rawVal) => {
        const trimmed = String(rawVal || '').trim();
        const value = tool === 'email' ? trimmed : trimmed.replace(/^@/, '');
        if (!value) return;
        global.MyReconAnalytics?.toolCtaSubmit?.(tool, 'i18n_landing_form');
        const params = new URLSearchParams({ tool, q: value });
        if (tool === 'email' && linkedBox) {
          params.set('linked', linkedBox.checked ? '1' : '0');
        }
        global.location.assign(`/#${params.toString()}`);
      };

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!input) return;
        launch(input.value);
      });

      if (sampleBtn && input) {
        sampleBtn.addEventListener('click', () => {
          const sample = sampleBtn.dataset.scannerSample || '';
          input.value = sample;
          launch(sample);
        });
      }
    }
  }

  function boot() {
    if (typeof document === 'undefined') return;
    for (const root of document.querySelectorAll('[data-i18n-link-checker]')) {
      initLinkChecker(root);
    }
    initScannerForms();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
      boot();
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { analyzeUrl, analyzeBulkUrls, cleanTrackingUrl, domainAgeDetails, I18N_STRINGS };
  }
})(typeof window !== 'undefined' ? window : globalThis);
