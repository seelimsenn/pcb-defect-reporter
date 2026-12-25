// The list of report items, and the same items as spots on the photo.
import { el, svg } from "./dom.js";
import { canDraw, letter, writeIn } from "./lettering.js";
import { STRINGS, describe, percent, regionName, typeName } from "./texts.js";

const CAP = 21;

/** What the check against the label says about one item, in words. */
export function checkWords(check, truth, lang) {
  const t = STRINGS[lang];
  const label = truth.defects[check.label];
  const type = label && typeName(label.type, lang);
  const region = label && regionName(label.region, lang);
  if (check.kind === "match") return t.match;
  if (check.kind === "type") return t.wrongType(type);
  if (check.kind === "place") {
    return check.overlap > 0 ? t.placeOff(percent(check.overlap, lang)) : t.placeWrong(region);
  }
  return check.kind === "both" ? t.bothWrong(type, region) : t.extra;
}

const padGlyph = (match) =>
  svg(
    "svg",
    { viewBox: "0 0 16 16", "aria-hidden": "true" },
    svg("circle", { cx: 8, cy: 8, r: match ? 7 : 5.5, class: match ? "solid" : "ring" }),
  );

function setText(element, text, lang) {
  if (element.textContent === text && element.lang === lang) return;
  const appearing = element.textContent !== text;
  element.textContent = text;
  element.lang = lang;
  if (!appearing || !text) return;
  element.classList.remove("appear");
  void element.offsetWidth; // restart the short fade
  element.classList.add("appear");
}

class Row {
  constructor(index, onPoint) {
    this.nameText = el("span", { class: "hidden" });
    this.name = el("button", { class: "name", type: "button", "aria-pressed": "false" }, this.nameText);
    this.region = el("span");
    this.box = el("span", { class: "box" });
    this.boxLong = el("span", { class: "hidden" });
    this.words = el("p", { class: "words" });
    this.check = el("p", { class: "check" });
    this.anchor = el("span", { class: "anchor" });
    this.node = el(
      "li",
      { class: "item" },
      this.anchor,
      this.name,
      el("p", { class: "where" }, this.region, this.box, this.boxLong),
      this.words,
      this.check,
    );
    this.node.style.setProperty("--n", index);
    this.spot = el("button", { class: "spot", type: "button", "aria-pressed": "false" });
    for (const target of [this.node, this.spot]) {
      target.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && onPoint(index, "over"));
      target.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && onPoint(index, "out"));
      target.addEventListener("focusin", (e) => e.target.matches(":focus-visible") && onPoint(index, "over"));
      target.addEventListener("focusout", () => onPoint(index, "out"));
      target.addEventListener("click", () => onPoint(index, "pin"));
    }
  }

  update(item, check, truth, lang, number, { rewrite }) {
    const name = item.type === undefined ? "" : typeName(item.type, lang);
    this.#writeName(name, rewrite);
    setText(this.region, item.region === undefined ? "" : regionName(item.region, lang), lang);
    const t = STRINGS[lang];
    setText(this.box, item.box ? `${t.box} ${item.box.join(", ")} %` : "", lang);
    this.box.setAttribute("aria-hidden", "true");
    this.boxLong.textContent = item.box ? t.boxLong(item.box) : "";
    const words = item.description === undefined ? { text: "", lang } : describe(item.description, lang);
    setText(this.words, words.text, words.lang);
    this.#writeCheck(check, truth, lang);
    this.#place(item, `${number}. ${name || t.unknownType}, ${regionName(item.region ?? "", lang)}`);
  }

  #writeName(name, rewrite) {
    const width = Math.floor(this.node.clientWidth);
    if (this.drawn?.name === name && this.drawn.width === width) return;
    const isNew = this.drawn?.name !== name;
    this.drawn = { name, width };
    this.nameText.textContent = name;
    this.name.querySelector(".lettering, .plain")?.remove();
    if (!name) return;
    if (!canDraw(name)) {
      this.name.append(el("span", { class: "plain", "aria-hidden": "true" }, name));
      return;
    }
    const picture = letter(name, { width: width - 4, cap: CAP });
    this.name.append(picture);
    if (isNew && rewrite) writeIn(picture);
  }

  #writeCheck(check, truth, lang) {
    const words = check && truth ? checkWords(check, truth, lang) : "";
    if (this.check.textContent === words) return;
    this.check.replaceChildren();
    if (!words) return;
    const text = el("span", {});
    this.check.append(padGlyph(check.kind === "match"), text);
    setText(text, words, lang);
  }

  #place(item, label) {
    this.spot.hidden = !item.box;
    this.spot.setAttribute("aria-label", label);
    if (!item.box) return;
    const [x1, y1, x2, y2] = item.box;
    const { style } = this.spot;
    [style.left, style.top] = [`${x1}%`, `${y1}%`];
    [style.width, style.height] = [`${Math.max(x2 - x1, 0)}%`, `${Math.max(y2 - y1, 0)}%`];
  }
}

export class ReportView {
  constructor({ list, spots, onPoint }) {
    this.list = list;
    this.spots = spots;
    this.onPoint = onPoint;
    this.rows = [];
  }

  /** @param items finished fields so far @param checks one result of judge() per item, or null */
  show({ items, checks, truth, lang, rewrite = true }) {
    for (const row of this.rows.splice(items.length)) {
      row.node.remove();
      row.spot.remove();
    }
    items.forEach((item, i) => {
      if (!this.rows[i]) {
        this.rows[i] = new Row(i, this.onPoint);
        this.list.append(this.rows[i].node);
        this.spots.append(this.rows[i].spot);
      }
      this.rows[i].update(item, checks?.[i], truth, lang, i + 1, { rewrite });
    });
    this.list.hidden = items.length === 0;
  }

  highlight(index, pinned) {
    this.rows.forEach((row, i) => {
      row.node.classList.toggle("is-focus", i === index);
      row.name.setAttribute("aria-pressed", String(i === pinned));
      row.spot.setAttribute("aria-pressed", String(i === pinned));
    });
  }
}
