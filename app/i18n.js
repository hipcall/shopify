// Admin UI translations. The language follows the merchant's Shopify admin
// language: Turkish for "tr", English for everything else.

const en = {
  nav: { settings: "Settings" },
  welcome: {
    heading: "Welcome! Let's get your chat online",
    body: "1. Enter your widget ID and secret key below and save. 2. Turn on the chat in your theme. 3. Add your store's domains to your Hipcall widget.",
  },
  widget: {
    heading: "Widget",
    region: "Region",
    regionGlobal: "Global (hipcall.com)",
    regionTr: "Türkiye (hipcall.com.tr)",
    widgetId: "Widget ID",
    widgetIdHelp: "Hipcall panel → Inbox → Webchat → widget settings.",
    trackerId: "Marketing Tracker ID (optional)",
  },
  identity: {
    heading: "Identity verification",
    intro:
      "When a customer is logged in to your store, their name and email are sent to the chat and signed with your secret key, so your team sees them as verified.",
    secretLabel: "Secret key:",
    saved: "Saved",
    notSet: "Not set",
    secret: "Secret key",
    replaceSecret: "Replace secret key",
    secretHelp: "Hipcall panel → widget settings → Identity verification.",
    keepSecretHelp: "The new key replaces the saved one when you save.",
    cancelReplace: "Keep the saved key",
    sendPhone: "Also send the customer's phone number",
  },
  save: "Save",
  saved: "Settings saved",
  saveFailed: "Settings could not be saved",
  errors: {
    invalid_widget_id: "Enter the widget ID from your Hipcall panel.",
    invalid_tracker_id: "Enter a valid tracker ID or leave this empty.",
  },
  embed: {
    heading: "Show the chat on your store",
    checking: "Checking your theme…",
    activeHeading: "Chat is turned on in your theme",
    activeBody: "Customers can see the chat on your store.",
    inactiveHeading: "Chat is not turned on in your theme yet",
    inactiveBody:
      "Open the theme editor, turn on Hipcall Live Chat under App embeds and click Save. If you change your theme later, turn it on again in the new theme.",
    unknownBody:
      "Open the theme editor, turn on Hipcall Live Chat under App embeds and click Save.",
    canvasNote:
      "Made your theme with Sidekick in Canvas? Shopify doesn't support app embeds in Canvas themes yet, so the chat can't be turned on there for now.",
    openEditor: "Open theme editor",
    checkAgain: "Check again",
  },
  domains: {
    heading: "Allowed domains",
    body: "If your widget only accepts listed domains, add these in your Hipcall panel under Widget security:",
  },
};

const tr = {
  nav: { settings: "Ayarlar" },
  welcome: {
    heading: "Hoş geldiniz! Canlı desteğinizi yayına alalım",
    body: "1. Widget ID ve gizli anahtarınızı aşağıya girip kaydedin. 2. Sohbeti temanızda açın. 3. Mağazanızın alan adlarını Hipcall widget'ınıza ekleyin.",
  },
  widget: {
    heading: "Widget",
    region: "Bölge",
    regionGlobal: "Global (hipcall.com)",
    regionTr: "Türkiye (hipcall.com.tr)",
    widgetId: "Widget ID",
    widgetIdHelp: "Hipcall paneli → Mesaj kutusu → Webchat → widget ayarları.",
    trackerId: "Pazarlama Takip ID'si (isteğe bağlı)",
  },
  identity: {
    heading: "Kimlik doğrulama",
    intro:
      "Mağazanızda oturum açmış bir müşterinin adı ve e-postası sohbete gönderilir ve gizli anahtarınızla imzalanır. Böylece ekibiniz müşteriyi doğrulanmış olarak görür.",
    secretLabel: "Gizli anahtar:",
    saved: "Kaydedildi",
    notSet: "Girilmedi",
    secret: "Gizli anahtar",
    replaceSecret: "Gizli anahtarı değiştir",
    secretHelp: "Hipcall paneli → widget ayarları → Kimlik doğrulama.",
    keepSecretHelp: "Kaydettiğinizde yeni anahtar eskisinin yerine geçer.",
    cancelReplace: "Kayıtlı anahtarı koru",
    sendPhone: "Müşterinin telefon numarasını da gönder",
  },
  save: "Kaydet",
  saved: "Ayarlar kaydedildi",
  saveFailed: "Ayarlar kaydedilemedi",
  errors: {
    invalid_widget_id: "Hipcall panelinizdeki widget ID'yi girin.",
    invalid_tracker_id: "Geçerli bir takip ID'si girin ya da boş bırakın.",
  },
  embed: {
    heading: "Sohbeti mağazanızda gösterin",
    checking: "Temanız kontrol ediliyor…",
    activeHeading: "Sohbet temanızda açık",
    activeBody: "Müşterileriniz sohbeti mağazanızda görebilir.",
    inactiveHeading: "Sohbet temanızda henüz açık değil",
    inactiveBody:
      "Tema düzenleyiciyi açın, Uygulama yerleştirmeleri altında Hipcall Live Chat'i açın ve Kaydet'e tıklayın. İleride temanızı değiştirirseniz yeni temada tekrar açın.",
    unknownBody:
      "Tema düzenleyiciyi açın, Uygulama yerleştirmeleri altında Hipcall Live Chat'i açın ve Kaydet'e tıklayın.",
    canvasNote:
      "Temanızı Sidekick ile Canvas'ta mı oluşturdunuz? Shopify, Canvas temalarında uygulama yerleştirmelerini henüz desteklemiyor; bu yüzden sohbet şimdilik bu temalarda açılamıyor.",
    openEditor: "Tema düzenleyiciyi aç",
    checkAgain: "Tekrar kontrol et",
  },
  domains: {
    heading: "İzin verilen alan adları",
    body: "Widget'ınız yalnızca listedeki alan adlarını kabul ediyorsa, bunları Hipcall panelinizde Widget güvenliği bölümüne ekleyin:",
  },
};

// Shopify opens embedded apps with ?locale=<admin language>, e.g. "tr" or
// "tr-TR". Falls back to the browser's Accept-Language header.
export function getLang(request) {
  const url = new URL(request.url);
  const locale =
    url.searchParams.get("locale") ||
    request.headers.get("accept-language") ||
    "";
  return locale.toLowerCase().startsWith("tr") ? "tr" : "en";
}

export function getStrings(lang) {
  return lang === "tr" ? tr : en;
}
