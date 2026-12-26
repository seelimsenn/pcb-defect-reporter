// Says in plain sentences what the results mean. Everything here is computed from the numbers.
import { decimal, percent, typeName } from "./texts.js";

/** The evaluation skips a system that has no answers yet; the comparison needs all three. */
export function isMeasured(summary) {
  return ["majority", "base", "tuned"].every((system) => summary?.systems?.[system]);
}

function weakestType({ systems, types, confusion }) {
  const scores = systems.tuned.per_type_f1;
  const type = types.reduce((low, t) => (scores[t] < scores[low] ? t : low));
  const row = confusion?.tuned?.[types.indexOf(type)] ?? [];
  const total = row.reduce((sum, count) => sum + count, 0);
  let worst = -1;
  row.forEach((count, column) => {
    if (types[column] !== type && count > (row[worst] ?? 0)) worst = column;
  });
  return { type, score: scores[type], total, count: row[worst] ?? 0, saidAs: types[worst] ?? null };
}

/** "above", "level" (the 95% interval still holds the fixed answer) or "below". */
function against({ tuned, majority }) {
  if (tuned.macro_f1 <= majority.macro_f1) return "below";
  return tuned.macro_f1_ci[0] <= majority.macro_f1 ? "level" : "above";
}

const WORDS = {
  en: {
    valid: (from, to) => `Valid reports went from ${from} before training to ${to} after it.`,
    change: { up: "rose", down: "fell" },
    f1: (verb, from, to) => `The average type score (macro F1) ${verb} from ${from} to ${to}.`,
    same: (at) => `The average type score (macro F1) stayed at ${at}.`,
    above: (f) => `That is above the fixed answer, which scores ${f}.`,
    level: (f) => `That is not clearly above the fixed answer, which scores ${f}.`,
    below: (f) => `That does not beat the fixed answer, which scores ${f}.`,
    named: () => "Before training the model writes no report, so its earlier type score is read from the type names in its text.",
    placeWeak: (n, fixed) => `Placing is weak: the box landed on the labelled spot for ${n} of defects (fixed answer: ${fixed}).`,
    place: (n, fixed) => `The box landed on the labelled spot for ${n} of defects (fixed answer: ${fixed}).`,
    middle: (n, labels) => `It leans on the middle: ${n} of its boxes are in the centre cell, against ${labels} of the labelled ones.`,
    weakest: (type, f) => `The model is weakest on ${type} (F1 ${f}).`,
    mistaken: (said, n, all) => `Where that is the only defect, it wrote ${said} first in ${n} of ${all} photos.`,
    silent: (n, all) => `Where that is the only defect, it gave no valid report in ${n} of ${all} photos.`,
  },
  tr: {
    valid: (from, to) => `Geçerli rapor oranı eğitimden önce ${from}, eğitimden sonra ${to}.`,
    change: { up: "çıktı", down: "düştü" },
    f1: (verb, from, to) => `Türlerin ortalama puanı (makro F1) ${from} değerinden ${to} değerine ${verb}.`,
    same: (at) => `Türlerin ortalama puanı (makro F1) ${at} değerinde kaldı.`,
    above: (f) => `Bu, ${f} alan sabit cevabın üstünde.`,
    level: (f) => `Bu, ${f} alan sabit cevabın belirgin biçimde üstünde değil.`,
    below: (f) => `Bu, ${f} alan sabit cevabı geçemiyor.`,
    named: () => "Eğitimden önce model rapor yazmıyor; o yüzden önceki tür puanı, yazdığı metindeki tür adları okunarak hesaplandı.",
    placeWeak: (n, fixed) => `Yer bulma zayıf: kutu etiketli yere ${n} oranında oturuyor (sabit cevap: ${fixed}).`,
    place: (n, fixed) => `Kutu etiketli yere ${n} oranında oturuyor (sabit cevap: ${fixed}).`,
    middle: (n, labels) => `Kutular ortaya yığılıyor: modelin kutularının ${n} kadarı orta gözde, etiketlerde bu oran ${labels}.`,
    weakest: (type, f) => `Modelin en zayıf olduğu tür: ${type} (F1 ${f}).`,
    mistaken: (said, n, all) => `Yalnız bu hatanın bulunduğu ${all} fotoğrafın ${n} tanesinde ilk sıraya ${said} yazdı.`,
    silent: (n, all) => `Yalnız bu hatanın bulunduğu ${all} fotoğrafın ${n} tanesinde geçerli rapor veremedi.`,
  },
};

/** @returns {string[]} sentences, most important first */
export function explainResults(summary, lang) {
  const words = WORDS[lang];
  const { base, tuned, majority } = summary.systems;
  const before = { ...base, ...base.named };
  const [from, to] = [decimal(before.macro_f1, lang), decimal(tuned.macro_f1, lang)];
  const verb = words.change[tuned.macro_f1 > before.macro_f1 ? "up" : "down"];
  const weak = weakestType(summary);
  const name = (type) => typeName(type, lang);
  const sentences = [
    words.valid(percent(base.valid_json, lang), percent(tuned.valid_json, lang)),
    from === to ? words.same(to) : words.f1(verb, from, to),
    words[against(summary.systems)](decimal(majority.macro_f1, lang)),
    ...(base.named ? [words.named()] : []),
    words[tuned.location.hit_rate < 0.5 ? "placeWeak" : "place"](
      percent(tuned.location.hit_rate, lang),
      percent(majority.location.hit_rate, lang),
    ),
    ...(tuned.boxes
      ? [words.middle(percent(tuned.boxes.center_share, lang), percent(tuned.boxes.label_center_share, lang))]
      : []),
    words.weakest(name(weak.type), decimal(weak.score, lang)),
  ];
  if (weak.count > 0) {
    sentences.push(
      weak.saidAs
        ? words.mistaken(name(weak.saidAs), weak.count, weak.total)
        : words.silent(weak.count, weak.total),
    );
  }
  return sentences;
}
