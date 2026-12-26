// Every word on the page, in Turkish and English, and the tables that translate the report.
import { readPartial } from "./partial-report.js";

export const TYPES = {
  short: { en: "Short", tr: "Kısa devre" },
  spur: { en: "Spur", tr: "Çıkıntı" },
  spurious_copper: { en: "Spurious copper", tr: "Artık bakır" },
  open: { en: "Open", tr: "Açık devre" },
  mouse_bite: { en: "Mouse bite", tr: "Fare ısırığı" },
  hole_breakout: { en: "Hole breakout", tr: "Delik kaçıklığı" },
  conductor_scratch: { en: "Conductor scratch", tr: "İletken çiziği" },
  conductor_foreign_object: { en: "Conductor foreign object", tr: "İletkende yabancı madde" },
  base_material_foreign_object: { en: "Base material foreign object", tr: "Taban malzemesinde yabancı madde" },
};

// The dataset's own abbreviations, for narrow column heads.
export const CODES = {
  short: "SH",
  spur: "SP",
  spurious_copper: "SC",
  open: "OP",
  mouse_bite: "MB",
  hole_breakout: "HB",
  conductor_scratch: "CS",
  conductor_foreign_object: "CFO",
  base_material_foreign_object: "BMFO",
};

export const REGIONS = {
  "top left": "sol üst",
  "top center": "üst orta",
  "top right": "sağ üst",
  "middle left": "sol orta",
  center: "orta",
  "middle right": "sağ orta",
  "bottom left": "sol alt",
  "bottom center": "alt orta",
  "bottom right": "sağ alt",
};

const SIZES = { Small: "küçük", Medium: "orta boy", Large: "büyük" };

// English sentence without its size word, and the Turkish sentence with a place for the size.
const SENTENCES = {
  "copper bridge joining two conductors": (size) => `İki iletkeni birleştiren ${size} bakır köprü.`,
  "copper protrusion on the edge of a conductor": (size) => `İletkenin kenarında ${size} bakır çıkıntı.`,
  "stray patch of copper residue": (size) => `Tek başına duran ${size} bakır kalıntısı.`,
  "break that interrupts a conductor": (size) => `İletkeni kesen ${size} kopukluk.`,
  "notch in the edge of a conductor": (size) => `İletkenin kenarında ${size} çentik.`,
  "hole shifted to the edge of its pad": (size) => `Pedinin kenarına kaymış ${size} delik.`,
  "scratch marks on a conductor": (size) => `İletken üzerinde ${size} çizik izleri.`,
  "foreign material or stain on a conductor": (size) => `İletken üzerinde ${size} yabancı madde veya leke.`,
  "foreign material or stain on the base material": (size) =>
    `Taban malzemesi üzerinde ${size} yabancı madde veya leke.`,
};

export const STRINGS = {
  en: {
    title: "PCB defect reporter",
    skip: "Skip to the report",
    heading: "A small model writes a defect report for a circuit board photo",
    lead: "Each line of the report is wired to the spot the model points at, so you can check it yourself. It names the defect type far better than it finds the place.",
    toResults: "Results",
    language: "Language",
    testData: "Test data: these model answers were made up to test the page. They are not model output.",
    pickHeading: "Choose a photo",
    pickNote: "From the test set: for each defect type, one photo the model got fully right (type and place) and one it did not. Picked that way, so this is not a score.",
    example: (n, total) => `Example ${n} of ${total}`,
    upload: "Use your own photo",
    uploadLong: "JPEG, PNG or WebP, at most 10 MB",
    drop: "Drop the photo here",
    photoAlt: "Close-up photo of a bare circuit board",
    uploadedAlt: "The photo you chose",
    whichAnswer: "Which answer to show",
    base: "Before training",
    tuned: "After training",
    showTruth: "Show the true label",
    hideTruth: "Hide the true label",
    trueLabel: (type) => `Label: ${type}`,
    reportHeading: "Defect report",
    sourceSaved: "Precomputed: real output saved earlier, replayed.",
    sourceTest: "Test data: a made-up answer, replayed.",
    sourceLive: (seconds) => `Live: the model wrote this just now on this computer, in ${seconds} s.`,
    writing: "The model is writing.",
    waking: "Starting the model. The first answer takes longer because the model is loaded first.",
    showNow: "Show immediately",
    replay: "Replay",
    stop: "Stop",
    box: "Box",
    boxLong: (b) => `Box: from ${b[0]} to ${b[2]} percent across, from ${b[1]} to ${b[3]} percent down`,
    unknownType: "Unnamed defect",
    itemDone: (n, type, region) => `Defect ${n}: ${type}, ${region}.`,
    match: "Type correct, place correct",
    wrongType: (type) => `Place correct, type wrong: the label says ${type}`,
    placeOff: (share) => `Type correct, place off: overlap with the label is only ${share}`,
    placeWrong: (region) => `Type correct, place wrong: the label is at the ${region}`,
    bothWrong: (type, region) => `Type and place wrong: the label says ${type}, ${region}`,
    extra: "Not on the label: nothing is marked here",
    agreesFully: "The report agrees with the label.",
    agreesButMore: "Every labelled defect was found, but the report also lists something the label does not have.",
    agreesPartly: (m, n) => `${m} of ${n} labelled defects reported correctly.`,
    agreesNowhere: "Nothing in this report agrees with the label.",
    missed: (list) => `Not reported: ${list}.`,
    noLabel: "This photo has no true label, so nothing here can be checked against one.",
    uploadWarning:
      "The model was trained only on close-up photos of bare boards from one manufacturer's inspection machine. On any other photo it can be confidently wrong.",
    invalidHeading: "Not a valid report",
    invalidNote: "The trace stops short because this answer names no place that can be trusted.",
    notRunHeading: "No answer yet",
    notRun: {
      base: "The untrained model has not looked at this photo.",
      tuned: "The trained model has not looked at this photo.",
    },
    raw: "Raw answer",
    rawNote: "",
    errEmpty: "The model gave an empty answer.",
    errProse: "The answer is ordinary text, not a report.",
    errCut: "The answer stops before the report is finished.",
    errAround: "There is extra text around the report.",
    errSyntax: "The answer looks like a report, but its punctuation is broken and it cannot be read.",
    errTwice: "The answer writes the same field twice.",
    errCount: "The report must list between 1 and 4 defects.",
    errArea: (n) => `Defect ${n}: the box has no width or no height.`,
    errMissing: (n) => `Defect ${n}: a required field is missing.`,
    errField: (n, field) => `Defect ${n}: the ${field} is not one the report format allows.`,
    errOther: "The answer does not follow the report format.",
    fields: { type: "type", region: "region", box: "box", description: "description" },
    run: "Run the model on this photo",
    runAgain: "Run the model again",
    running: "The model is running",
    needPackages: "The model cannot run here yet: its Python packages are not installed.",
    needWeights: "The model cannot run here yet: its files (about 1 GB) are not downloaded.",
    needAdapter: "The model cannot run here yet: what it learned in training is not on this computer. Training creates it.",
    needOther: "The model cannot run here at the moment.",
    needHow: "Run this in the project folder, then reload the page:",
    restOk: "The saved examples work without it.",
    copy: "Copy",
    copied: "Copied",
    failures: {
      unsupported_type: "This file is not a JPEG, PNG or WebP photo. Choose another file.",
      too_large: "This file is larger than 10 MB. Choose a smaller one.",
      too_many_pixels: "This photo has too many pixels. Make it at most 6000 pixels on its long side.",
      unreadable: "This file could not be opened as a photo. Choose another file.",
      missing_photo: "No photo arrived. Choose a photo and try again.",
      busy: "The model is busy with another photo. Wait until it finishes, then try again.",
      not_ready: "The model is not ready on this computer. Reload the page to see what is missing.",
      failed: "The model stopped with an error. Try again; the terminal shows the details.",
      network: "The page cannot reach its server. Start it with uv run pcb-report, then try again.",
      stopped: "Stopped before the answer was finished.",
      image: "This photo could not be loaded. Choose another one.",
    },
    loading: "Loading the examples.",
    noExamples: "There are no saved examples yet.",
    noExamplesNote: "Choose a photo of your own to try the page.",
    resultsHeading: "What training changed",
    measuredOn: (n) => `Measured on ${n} test photos that were never used in training.`,
    resultsTest: "Test data: these numbers were made up to test the page.",
    notMeasured: "Not measured yet",
    notMeasuredNote: "The numbers appear here once results/summary.json holds all three scores: the fixed answer, before training and after training.",
    majority: "Fixed answer",
    majorityNote:
      "The fixed answer ignores the photo: it always names the most common type in the same place. A model that cannot beat it has learned nothing useful.",
    measure: "Measure",
    before: "Before",
    after: "After",
    validName: "Valid reports",
    validHint: "answers that follow the report format exactly",
    f1Name: "Types, macro F1",
    f1Hint: (low, high) => `average of the nine types, 1 is perfect; 95% interval ${low} to ${high}`,
    placeName: "Places found",
    placeHint: "labelled spots covered by a box, IoU 0.3 or more",
    perType: "F1 by defect type",
    matrixHeading: "What the model calls each defect",
    matrixNote:
      "Rows are the true type, columns the first type in the report, cells the number of photos that have only one defect type. Outlined cells are right; the last column counts answers that were not a valid report.",
    trueType: "True type",
    noReport: "No valid report",
    noReportShort: "none",
    cell: (count, truth, said) => `${count} photos labelled ${truth}, reported as ${said}`,
    cellNone: (count, truth) => `${count} photos labelled ${truth}, no valid report`,
    credits: "Photos: DsPCBSD+ by Lv and others, 2024, CC BY 4.0, cropped.",
    creditsPaper: "Read the dataset paper",
    creditsLetters:
      "Model: SmolVLM-500M-Instruct. Defect names are drawn with the Hershey Fonts, made by Dr. A. V. Hershey at the U.S. National Bureau of Standards.",
  },
  tr: {
    title: "Devre kartı hata raporu",
    skip: "Rapora geçin",
    heading: "Küçük bir model, devre kartı fotoğrafına bakıp hata raporu yazıyor",
    lead: "Raporun her satırı, modelin gösterdiği noktaya bakır bir yolla bağlı; doğru mu, kendiniz görebilirsiniz. Hatanın türünü, yerini bulduğundan çok daha iyi söylüyor.",
    toResults: "Sonuçlar",
    language: "Dil",
    testData: "Test verisi: buradaki cevaplar sayfayı denemek için uydurulmuştur, modelin cevabı değildir.",
    pickHeading: "Fotoğraf seçin",
    pickNote: "Test kümesinden: her hata türü için modelin türü ve yeri tam bildiği bir, bilemediği bir fotoğraf. Böyle seçildiği için başarı puanı değildir.",
    example: (n, total) => `Örnek ${n} / ${total}`,
    upload: "Kendi fotoğrafınızı seçin",
    uploadLong: "JPEG, PNG veya WebP, en fazla 10 MB",
    drop: "Fotoğrafı buraya bırakın",
    photoAlt: "Çıplak bir devre kartının yakın çekim fotoğrafı",
    uploadedAlt: "Seçtiğiniz fotoğraf",
    whichAnswer: "Gösterilecek cevap",
    base: "Eğitimden önce",
    tuned: "Eğitimden sonra",
    showTruth: "Gerçek etiketi göster",
    hideTruth: "Gerçek etiketi gizle",
    trueLabel: (type) => `Etiket: ${type}`,
    reportHeading: "Hata raporu",
    sourceSaved: "Önceden hesaplandı: modelin daha önce verdiği gerçek cevap.",
    sourceTest: "Test verisi: uydurulmuş bir cevap oynatılıyor.",
    sourceLive: (seconds) => `Canlı: model bunu bu bilgisayarda az önce yazdı, ${seconds} saniye sürdü.`,
    writing: "Model yazıyor.",
    waking: "Model başlatılıyor. İlk cevap daha uzun sürer, çünkü önce model yüklenir.",
    showNow: "Hemen göster",
    replay: "Yeniden oynat",
    stop: "Durdur",
    box: "Kutu",
    boxLong: (b) => `Kutu: soldan yüzde ${b[0]} ile ${b[2]} arası, yukarıdan yüzde ${b[1]} ile ${b[3]} arası`,
    unknownType: "Adı yazılmamış hata",
    itemDone: (n, type, region) => `${n}. hata: ${type}, ${region}.`,
    match: "Tür doğru, yer doğru",
    wrongType: (type) => `Yer doğru, tür yanlış. Etikette yazan: ${type}`,
    placeOff: (share) => `Tür doğru, yer kaymış. Etiketle örtüşme yalnızca ${share}`,
    placeWrong: (region) => `Tür doğru, yer yanlış. Etiketteki yer: ${region}`,
    bothWrong: (type, region) => `Tür de yer de yanlış. Etikette yazan: ${type}, ${region}`,
    extra: "Etikette yok: burada işaretli bir hata bulunmuyor",
    agreesFully: "Rapor etiketle uyuşuyor.",
    agreesButMore: "Etiketteki her hata bulundu, ama raporda etikette olmayan bir şey de var.",
    agreesPartly: (m, n) => `Etiketteki ${n} hatadan ${m} tanesi doğru yazıldı.`,
    agreesNowhere: "Bu raporda etiketle uyuşan satır yok.",
    missed: (list) => `Rapora girmeyen: ${list}.`,
    noLabel: "Bu fotoğrafın gerçek etiketi yok; bu yüzden rapor denetlenemez.",
    uploadWarning:
      "Model yalnızca tek bir üreticinin denetim makinesinden çıkan, yakın çekim çıplak kart fotoğraflarıyla eğitildi. Başka fotoğraflarda kendinden emin biçimde yanılabilir.",
    invalidHeading: "Geçerli bir rapor değil",
    invalidNote: "Bakır yol yarıda kalıyor, çünkü bu cevap güvenilir bir yer göstermiyor.",
    notRunHeading: "Henüz cevap yok",
    notRun: {
      base: "Eğitilmemiş model bu fotoğrafa bakmadı.",
      tuned: "Eğitilmiş model bu fotoğrafa bakmadı.",
    },
    raw: "Ham cevap",
    rawNote: "Model İngilizce yazar; sayfadaki Türkçe adlar bir tablodan gelir.",
    errEmpty: "Model boş bir cevap verdi.",
    errProse: "Cevap bir rapor değil, düz metin.",
    errCut: "Cevap, rapor bitmeden kesiliyor.",
    errAround: "Raporun çevresinde fazladan metin var.",
    errSyntax: "Cevap rapora benziyor ama yazımı bozuk; okunamıyor.",
    errTwice: "Cevapta aynı alan iki kez yazılmış.",
    errCount: "Raporda en az 1, en çok 4 hata olmalı.",
    errArea: (n) => `${n}. hata: kutunun genişliği veya yüksekliği yok.`,
    errMissing: (n) => `${n}. hata: zorunlu bir alan eksik.`,
    errField: (n, field) => `${n}. hata: ${field} alanı rapor biçimine uymuyor.`,
    errOther: "Cevap rapor biçimine uymuyor.",
    fields: { type: "tür", region: "bölge", box: "kutu", description: "açıklama" },
    run: "Modeli bu fotoğrafta çalıştır",
    runAgain: "Modeli yeniden çalıştır",
    running: "Model çalışıyor",
    needPackages: "Model bu bilgisayarda henüz çalışamıyor: Python paketleri kurulu değil.",
    needWeights: "Model bu bilgisayarda henüz çalışamıyor: dosyaları (yaklaşık 1 GB) indirilmemiş.",
    needAdapter:
      "Model bu bilgisayarda henüz çalışamıyor: eğitimde öğrendikleri burada yok. Bunları eğitim komutu oluşturur.",
    needOther: "Model şu anda bu bilgisayarda çalışamıyor.",
    needHow: "Proje klasöründe şu komutu çalıştırın, sonra sayfayı yenileyin:",
    restOk: "Kayıtlı örnekler onsuz da çalışır.",
    copy: "Kopyala",
    copied: "Kopyalandı",
    failures: {
      unsupported_type: "Bu dosya JPEG, PNG veya WebP değil. Başka bir dosya seçin.",
      too_large: "Bu dosya 10 MB sınırını aşıyor. Daha küçük bir dosya seçin.",
      too_many_pixels: "Bu fotoğraf çok büyük. Uzun kenarı en fazla 6000 piksel olmalı.",
      unreadable: "Bu dosya fotoğraf olarak açılamadı. Başka bir dosya seçin.",
      missing_photo: "Fotoğraf ulaşmadı. Bir fotoğraf seçip yeniden deneyin.",
      busy: "Model şu anda başka bir fotoğrafla meşgul. Bitmesini bekleyip yeniden deneyin.",
      not_ready: "Model bu bilgisayarda hazır değil. Neyin eksik olduğunu görmek için sayfayı yenileyin.",
      failed: "Model bir hatayla durdu. Yeniden deneyin; ayrıntı terminalde yazıyor.",
      network: "Sayfa sunucusuna ulaşamıyor. uv run pcb-report ile başlatıp yeniden deneyin.",
      stopped: "Cevap bitmeden durduruldu.",
      image: "Bu fotoğraf yüklenemedi. Başka birini seçin.",
    },
    loading: "Örnekler yükleniyor.",
    noExamples: "Henüz kayıtlı örnek yok.",
    noExamplesNote: "Sayfayı denemek için kendi fotoğrafınızı seçin.",
    resultsHeading: "Eğitim neyi değiştirdi",
    measuredOn: (n) => `Eğitimde hiç kullanılmamış ${n} test fotoğrafında ölçüldü.`,
    resultsTest: "Test verisi: buradaki sayılar sayfayı denemek için uydurulmuştur.",
    notMeasured: "Henüz ölçülmedi",
    notMeasuredNote: "results/summary.json dosyasında üç puanın hepsi (sabit cevap, eğitim öncesi ve eğitim sonrası) olunca sayılar burada görünecek.",
    majority: "Sabit cevap",
    majorityNote:
      "Sabit cevap fotoğrafa bakmaz: hep en sık görülen türü, hep aynı yeri yazar. Onu geçemeyen bir model işe yarar bir şey öğrenmemiştir.",
    measure: "Ölçü",
    before: "Önce",
    after: "Sonra",
    validName: "Geçerli rapor",
    validHint: "rapor biçimine tam uyan cevaplar",
    f1Name: "Türler, makro F1",
    f1Hint: (low, high) => `dokuz türün ortalaması, kusursuzu 1; %95 aralık ${low} ile ${high} arası`,
    placeName: "Bulunan yerler",
    placeHint: "bir kutunun örttüğü etiketli noktalar, IoU en az 0,3",
    perType: "Hata türüne göre F1",
    matrixHeading: "Model hangi hataya ne diyor",
    matrixNote:
      "Satırlar gerçek tür, sütunlar rapordaki ilk tür, hücreler yalnız tek hata türü olan fotoğrafların sayısı. Çerçeveli hücreler doğru cevaplar; son sütun geçerli rapor çıkmayan fotoğraflar.",
    trueType: "Gerçek tür",
    noReport: "Geçerli rapor yok",
    noReportShort: "yok",
    cell: (count, truth, said) => `Etiketi ${truth} olan ${count} fotoğrafa ${said} denmiş`,
    cellNone: (count, truth) => `Etiketi ${truth} olan ${count} fotoğrafta geçerli rapor yok`,
    credits: "Fotoğraflar: DsPCBSD+, Lv ve arkadaşları, 2024, CC BY 4.0, kırpılmış.",
    creditsPaper: "Veri kümesinin makalesi",
    creditsLetters:
      "Model: SmolVLM-500M-Instruct. Hata adları, Dr. A. V. Hershey'in ABD Ulusal Standartlar Bürosu'nda hazırladığı Hershey Fonts ile çizilir.",
  },
};

export const LANGUAGES = Object.keys(STRINGS);

export function pickLanguage(saved, browser) {
  if (LANGUAGES.includes(saved)) return saved;
  return String(browser ?? "").toLowerCase().startsWith("tr") ? "tr" : "en";
}

export const typeName = (type, lang) => TYPES[type]?.[lang] ?? type;
export const regionName = (region, lang) => (lang === "tr" ? REGIONS[region] : region) ?? region;

/** The description in the reader's language when it is one of the fixed sentences. */
export function describe(text, lang) {
  const [, size, rest] = /^(Small|Medium|Large) (.+)\.$/.exec(text) ?? [];
  const sentence = SENTENCES[rest];
  if (lang === "tr" && sentence) return { text: sentence(SIZES[size]), lang: "tr" };
  return { text, lang: "en" };
}

export function decimal(value, lang, digits = 2) {
  const options = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  return new Intl.NumberFormat(lang, options).format(value);
}

export function percent(value, lang) {
  const nearLimit = (value > 0 && value < 0.01) || (value > 0.99 && value < 1);
  const options = { style: "percent", maximumFractionDigits: nearLimit ? 1 : 0 };
  return new Intl.NumberFormat(lang, options).format(value);
}

/** What was wrong with an answer, in one plain sentence. */
export function explainError(error, raw, lang) {
  const t = STRINGS[lang];
  const text = (raw ?? "").trim();
  const message = error ?? "";
  if (!text) return t.errEmpty;
  if (message.startsWith("not JSON")) {
    if (!/[{[]/.test(text)) return t.errProse;
    if (/Extra data/.test(message) || readPartial(text).complete) return t.errAround;
    const at = Number(/at character (\d+)/.exec(message)?.[1] ?? 0);
    if (/Unterminated/.test(message) || at >= text.length - 1) return t.errCut;
    return text.startsWith("{") ? t.errSyntax : t.errProse;
  }
  if (/appears twice/.test(message)) return t.errTwice;
  if (/^defects: .*(too long|too short|non-empty)/.test(message)) return t.errCount;
  const [, index, field] = /^defects\.(\d+)(?:\.(\w+))?/.exec(message) ?? [];
  if (index === undefined) return t.errOther;
  const number = Number(index) + 1;
  if (/no area/.test(message)) return t.errArea(number);
  if (field) return t.errField(number, t.fields[field] ?? field);
  return /required/.test(message) ? t.errMissing(number) : t.errOther;
}
