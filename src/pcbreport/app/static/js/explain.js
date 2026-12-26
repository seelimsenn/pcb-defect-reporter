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
    forced: (f) => `The untrained model, forced to follow the report format, scores ${f}; that is the fairer "before".`,
    flat: (f) => `The untrained model, forced to follow the report format, draws boxes with no area; judged on types alone it scores ${f}. That is the fairer "before".`,
    placeWeak: (n, fixed) => `Placing is weak: the box landed on the labelled spot for ${n} of defects (fixed answer: ${fixed}).`,
    place: (n, fixed) => `The box landed on the labelled spot for ${n} of defects (fixed answer: ${fixed}).`,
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
    forced: (f) => `Eğitimsiz model rapor biçimine zorlanınca ${f} alıyor; daha adil "önce" budur.`,
    flat: (f) => `Eğitimsiz model rapor biçimine zorlanınca alanı olmayan kutular çiziyor; yalnız türlere bakılınca ${f} alıyor. Daha adil "önce" budur.`,
    placeWeak: (n, fixed) => `Yer bulma zayıf: kutu etiketli yere ${n} oranında oturuyor (sabit cevap: ${fixed}).`,
    place: (n, fixed) => `Kutu etiketli yere ${n} oranında oturuyor (sabit cevap: ${fixed}).`,
    weakest: (type, f) => `Modelin en zayıf olduğu tür: ${type} (F1 ${f}).`,
    mistaken: (said, n, all) => `Yalnız bu hatanın bulunduğu ${all} fotoğrafın ${n} tanesinde ilk sıraya ${said} yazdı.`,
    silent: (n, all) => `Yalnız bu hatanın bulunduğu ${all} fotoğrafın ${n} tanesinde geçerli rapor veremedi.`,
  },
};

function forcedSentence(words, forced, lang) {
  const loose = forced.forgiving;
  return loose ? words.flat(decimal(loose.macro_f1, lang)) : words.forced(decimal(forced.macro_f1, lang));
}

/** @returns {string[]} sentences, most important first */
export function explainResults(summary, lang) {
  const words = WORDS[lang];
  const { base, base_json: forced, tuned, majority } = summary.systems;
  const [from, to] = [decimal(base.macro_f1, lang), decimal(tuned.macro_f1, lang)];
  const verb = words.change[tuned.macro_f1 > base.macro_f1 ? "up" : "down"];
  const weak = weakestType(summary);
  const name = (type) => typeName(type, lang);
  const sentences = [
    words.valid(percent(base.valid_json, lang), percent(tuned.valid_json, lang)),
    from === to ? words.same(to) : words.f1(verb, from, to),
    ...(forced ? [forcedSentence(words, forced, lang)] : []),
    words[against(summary.systems)](decimal(majority.macro_f1, lang)),
    words[tuned.location.hit_rate < 0.5 ? "placeWeak" : "place"](
      percent(tuned.location.hit_rate, lang),
      percent(majority.location.hit_rate, lang),
    ),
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
