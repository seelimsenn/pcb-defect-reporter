// Puts the page together: which photo, which answer, and what is on screen at this moment.
import { $, calm, el } from "./dom.js";
import { judge } from "./judge.js";
import { Failure, inspect } from "./live.js";
import { readPartial } from "./partial-report.js";
import { ReportView, checkWords } from "./report-view.js";
import { renderResults } from "./results.js";
import { placeTag } from "./place-tag.js";
import { planRoutes, tracePoints } from "./route.js";
import { STRINGS, decimal, explainError, pickLanguage, regionName, typeName } from "./texts.js";
import { Copper } from "./traces.js";

const LETTERS_PER_SECOND = 130;
const LANDING_MS = 500; // after the last letter, let the last trace arrive before judging it
const MAX_BYTES = 10 * 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const OUTLINE_SPACE = 6; // the outline stays this far outside the box, so the defect stays visible
const SAVED_LANGUAGE = "pcb-report.language";
const COMMANDS = {
  packages: "uv sync --extra model",
  weights: "uv run python -m pcbreport.model download",
  adapter: "uv run python -m pcbreport.train",
};

const state = {
  lang: pickLanguage(readSavedLanguage(), navigator.language),
  gallery: null, // {items, created}
  photo: null, // {id, url, file, truth, answers: {base, tuned}}
  system: "tuned",
  showTruth: false,
  writing: null, // {kind: "replay" | "live", text, stop}
  status: null, // answer of /api/status
  results: null,
  failure: null, // code of the last failed run
  pickFailure: null, // code of the last refused upload
  pointed: null,
  pinned: null,
};

const text = () => STRINGS[state.lang];
const wide = matchMedia("(min-width: 54rem)");
const copper = new Copper($("traces"));
const view = new ReportView({ list: $("items"), spots: $("spots"), onPoint: pointAt });

function readSavedLanguage() {
  try {
    return localStorage.getItem(SAVED_LANGUAGE);
  } catch {
    return null; // storage can be switched off; the browser language still works
  }
}

// --- what the page shows ---------------------------------------------------------------------

/** The items on screen, and how they compare with the label. */
function currentReport() {
  const { photo, system, writing } = state;
  const answer = photo?.answers[system];
  if (writing) return { items: readPartial(writing.text).items, checks: null, answer: null };
  if (!answer?.valid) return { items: [], checks: null, answer };
  const verdict = photo.truth && judge(answer.report, photo.truth);
  return { items: answer.report.defects, checks: verdict?.items ?? null, verdict, answer };
}

function render() {
  const t = text();
  document.documentElement.lang = state.lang;
  document.title = t.title;
  for (const node of document.querySelectorAll("[data-t]")) node.textContent = t[node.dataset.t];
  for (const input of document.querySelectorAll('[name="language"]')) input.checked = input.value === state.lang;
  for (const input of document.querySelectorAll('[name="system"]')) {
    input.checked = input.value === state.system;
    input.disabled = state.writing?.kind === "live";
  }
  $("test-note").hidden = state.gallery?.created !== "FIXTURE";
  $("pick-note").textContent = state.pickFailure ? t.failures[state.pickFailure] : t.pickNote;
  $("pick-note").classList.toggle("is-failure", Boolean(state.pickFailure));
  renderThumbs();
  renderPhoto();
  renderReport();
  renderResults($("results"), state.results, state.lang);
}

function renderThumbs() {
  const items = state.gallery?.items ?? [];
  const thumbs = [...$("thumbs").children];
  $("pick-note").hidden = !items.length && !state.pickFailure;
  thumbs.forEach((thumb, i) => {
    const chosen = items[i].id === state.photo?.id;
    thumb.setAttribute("aria-checked", String(chosen));
    thumb.tabIndex = chosen || (i === 0 && !items.some((item) => item.id === state.photo?.id)) ? 0 : -1;
    thumb.setAttribute("aria-label", text().example(i + 1, items.length));
  });
}

function renderPhoto() {
  const t = text();
  const { photo, showTruth } = state;
  $("photo-image").alt = photo ? (photo.file ? t.uploadedAlt : t.photoAlt) : "";
  $("photo").classList.toggle("is-empty", Boolean(state.gallery) && !photo);
  $("truth").hidden = !photo?.truth;
  $("truth").setAttribute("aria-pressed", String(showTruth));
  $("truth-text").textContent = showTruth ? t.hideTruth : t.showTruth;
}

function renderReport({ rewrite = true } = {}) {
  const t = text();
  const { photo, writing, lang } = state;
  const { items, checks, verdict, answer } = currentReport();
  view.show({ items, checks, truth: photo?.truth, lang, rewrite });

  const nothingYet = Boolean(photo) && !writing && !answer;
  const isInvalid = Boolean(answer) && !answer.valid;
  $("invalid").hidden = !(isInvalid || nothingYet || (state.gallery && !photo));
  $("invalid").classList.toggle("is-quiet", !isInvalid);
  if (isInvalid) {
    $("invalid-heading").textContent = t.invalidHeading;
    $("invalid-reason").textContent = explainError(answer.error, answer.raw, lang);
    $("invalid-note").textContent = t.invalidNote;
  } else {
    $("invalid-heading").textContent = photo ? t.notRunHeading : t.noExamples;
    $("invalid-reason").textContent = photo ? t.notRun[state.system] : t.noExamplesNote;
    $("invalid-note").textContent = "";
  }

  $("verdict").hidden = !verdict;
  if (verdict) $("verdict").textContent = verdictWords(verdict, photo.truth);

  const prose = writing && !items.length && writing.text.length > 24;
  $("raw").hidden = !(answer || prose);
  $("raw-text").textContent = answer?.raw ?? writing?.text ?? "";
  if ($("raw-box").dataset.for !== String(isInvalid || prose)) {
    $("raw-box").dataset.for = String(isInvalid || prose);
    $("raw-box").open = Boolean(isInvalid || prose);
  }
  renderSource(answer);
  renderLive(answer);
  layout();
}

function renderSource(answer) {
  const t = text();
  const { writing, gallery, photo } = state;
  const isTest = gallery?.created === "FIXTURE";
  let words = state.gallery ? "" : t.loading;
  if (writing?.kind === "live") words = writing.text ? t.writing : t.waking;
  else if (writing || answer?.source === "saved") words = isTest ? t.sourceTest : t.sourceSaved;
  else if (answer) words = t.sourceLive(decimal(answer.seconds, state.lang, 1));
  $("source").textContent = words;
  $("source-row").hidden = !words;
  $("systems").hidden = !photo;
  $("pace").hidden = calm() || !(writing?.kind === "replay" || (!writing && answer));
  $("pace").textContent = writing ? t.showNow : t.replay;
}

function renderLive(answer) {
  const t = text();
  const { photo, status, writing, failure } = state;
  const running = writing?.kind === "live";
  $("live").hidden = !photo;
  $("live-warning").hidden = !photo?.file;
  $("live-warning").textContent = `${t.noLabel} ${t.uploadWarning}`;
  $("failure").hidden = !failure;
  $("failure").textContent = failure ? (t.failures[failure] ?? t.failures.failed) : "";
  $("live-ready").hidden = !status?.ready;
  $("run").disabled = running;
  $("run").textContent = running ? t.running : answer?.source === "live" ? t.runAgain : t.run;
  $("stop").hidden = !running;
  $("live-missing").hidden = !status || status.ready;
  if (status && !status.ready) {
    const reasons = { packages: t.needPackages, weights: t.needWeights, adapter: t.needAdapter };
    $("missing-reason").textContent = reasons[status.reason] ?? t.needOther;
    $("command").textContent = COMMANDS[status.reason] ?? "uv run python -m pcbreport.model status";
  }
}

function verdictWords({ items, matched, missed }, truth) {
  const t = text();
  const total = truth.defects.length;
  const words = [];
  if (matched === 0) words.push(t.agreesNowhere);
  else if (matched === total) words.push(items.length > total ? t.agreesButMore : t.agreesFully);
  else words.push(t.agreesPartly(matched, total));
  const list = missed.map((i) => {
    const { type, region } = truth.defects[i];
    return `${typeName(type, state.lang)}, ${regionName(region, state.lang)}`;
  });
  if (list.length) words.push(t.missed(list.join("; ")));
  return words.join(" ");
}

// --- copper ----------------------------------------------------------------------------------

function pixelBox([x1, y1, x2, y2], photo, space) {
  const across = (x) => photo.x1 + (x / 100) * (photo.x2 - photo.x1);
  const down = (y) => photo.y1 + (y / 100) * (photo.y2 - photo.y1);
  return {
    x1: Math.max(across(x1) - space, photo.x1 + 2),
    y1: Math.max(down(y1) - space, photo.y1 + 2),
    x2: Math.min(across(x2) + space, photo.x2 - 2),
    y2: Math.min(down(y2) + space, photo.y2 - 2),
  };
}

function layout({ layoutOnly = false } = {}) {
  const { photo, writing } = state;
  const origin = $("stage").getBoundingClientRect();
  const relative = (node) => {
    const r = node.getBoundingClientRect();
    return { x1: r.left - origin.left, y1: r.top - origin.top, x2: r.right - origin.left, y2: r.bottom - origin.top };
  };
  const frame = relative($("photo"));
  const { items, checks, answer } = currentReport();
  const claims = items.map((item, i) => {
    const usable = item.box && item.box[2] > item.box[0] && item.box[3] > item.box[1];
    return {
      anchor: view.rows[i].anchor,
      box: usable ? pixelBox(item.box, frame, OUTLINE_SPACE) : null,
      state: usable ? "joined" : writing ? "waiting" : "open",
      end: checks ? (checks[i].kind === "match" ? "match" : "miss") : null,
      key: `${photo.id} ${item.box}`,
    };
  });
  if (answer && !answer.valid) {
    claims.push({ anchor: $("invalid").querySelector(".anchor"), box: null, state: "open", end: null, key: photo.id });
  }
  const starts = claims.map(({ anchor }) => {
    const { x1, y1 } = relative(anchor);
    return { x: x1, y: y1 };
  });
  const boxes = claims.map((claim) => claim.box);
  const beside = wide.matches;
  const routes = claims.length
    ? planRoutes({ starts, boxes, photo: frame, axis: beside ? "x" : "y", clear: beside ? undefined : 48 })
    : [];
  copper.aim(claims.map((claim, i) => ({ ...claim, route: routes[i] })), { layoutOnly });
  showLabels(frame, routes);
  showFocus();
}

/** The dataset's label: thin tin outlines, each with its name where there is room for it. */
function showLabels(frame, routes) {
  const { photo, showTruth, lang } = state;
  const labels = showTruth && photo?.truth ? photo.truth.defects : [];
  const boxes = labels.map(({ box }) => pixelBox(box, frame, 1));
  copper.showLabels(boxes);
  const roomy = frame.x2 - frame.x1 > 480;
  const tags = labels.map(({ type }) => {
    const name = typeName(type, lang);
    return el("span", { class: "label-tag" }, roomy ? text().trueLabel(name) : name);
  });
  $("labels").replaceChildren(...tags);
  const places = [...boxes];
  const copperRuns = routes.flatMap((route) => {
    const points = tracePoints(route);
    return points.slice(1).map((b, i) => ({
      x1: Math.min(points[i].x, b.x) - 2,
      y1: Math.min(points[i].y, b.y) - 2,
      x2: Math.max(points[i].x, b.x) + 2,
      y2: Math.max(points[i].y, b.y) + 2,
    }));
  });
  tags.forEach((tag, i) => {
    const size = { width: tag.offsetWidth, height: tag.offsetHeight };
    const spot = placeTag(boxes[i], size, frame, { places, copper: copperRuns });
    places.push(spot);
    tag.style.transform = `translate(${Math.round(spot.x1)}px, ${Math.round(spot.y1)}px)`;
  });
}

function pointAt(index, how) {
  if (how === "pin") state.pinned = state.pinned === index ? null : index;
  else state.pointed = how === "over" ? index : null;
  showFocus();
}

function showFocus() {
  const count = view.rows.length;
  const valid = (index) => (index !== null && index < count ? index : null);
  // While the report grows it slides under a resting pointer; that is not pointing.
  const pointed = state.writing ? null : valid(state.pointed);
  const index = pointed ?? valid(state.pinned);
  $("stage").classList.toggle("has-focus", index !== null);
  view.highlight(index, valid(state.pinned));
  copper.highlight(index);
}

// --- showing an answer -----------------------------------------------------------------------

function announcer() {
  // Say each finished item once, not every letter.
  let said = 0;
  return (items) => {
    const t = text();
    while (items[said]?.description !== undefined) {
      const { type, region } = items[said];
      said += 1;
      $("announcer").textContent = t.itemDone(said, typeName(type, state.lang) ?? t.unknownType, regionName(region ?? "", state.lang));
    }
  };
}

function announceResult() {
  const { items, checks, verdict, answer } = currentReport();
  if (!answer) return;
  const { truth } = state.photo;
  const words = answer.valid
    ? [...(checks ?? []).map((c, i) => `${i + 1}. ${typeName(items[i].type, state.lang)}: ${checkWords(c, truth, state.lang)}.`), verdict ? verdictWords(verdict, truth) : text().noLabel]
    : [text().invalidHeading, explainError(answer.error, answer.raw, state.lang)];
  $("announcer").textContent = words.join(" ");
}

function stopWriting() {
  state.writing?.stop();
  state.writing = null;
}

/** Plays a finished answer through the same reader the live model uses. */
function replay(answer) {
  stopWriting();
  if (calm()) {
    renderReport();
    announceResult();
    return;
  }
  const announce = announcer();
  let frame = 0;
  let begin = null;
  const writing = { kind: "replay", text: "", stop: () => cancelAnimationFrame(frame) };
  const tick = (time) => {
    begin ??= time;
    const length = Math.floor(((time - begin) / 1000) * LETTERS_PER_SECOND);
    const over = time - begin - (answer.raw.length / LETTERS_PER_SECOND) * 1000;
    if (over >= (view.rows.length ? LANDING_MS : 0)) return finish();
    writing.text = answer.raw.slice(0, length);
    announce(readPartial(writing.text).items);
    renderReport();
    frame = requestAnimationFrame(tick);
  };
  const finish = () => {
    stopWriting();
    renderReport();
    announceResult();
  };
  writing.finish = finish;
  state.writing = writing;
  renderReport();
  frame = requestAnimationFrame(tick);
}

async function runLive() {
  const { photo, system } = state;
  stopWriting();
  const cancel = new AbortController();
  const writing = { kind: "live", text: "", stop: () => cancel.abort() };
  const announce = announcer();
  Object.assign(state, { writing, failure: null, pinned: null });
  render();
  try {
    const file = photo.file ?? (await (await fetch(photo.url)).blob());
    const answer = await inspect(file, system, {
      signal: cancel.signal,
      onText(piece) {
        writing.text += piece;
        announce(readPartial(writing.text).items);
        if (state.writing === writing) renderReport();
      },
    });
    photo.answers[system] = { ...answer, source: "live" };
  } catch (error) {
    if (state.photo === photo) state.failure = error instanceof Failure ? error.code : "failed";
  }
  if (state.writing !== writing) return; // another photo was chosen meanwhile
  state.writing = null;
  render();
  announceResult();
}

// --- choosing --------------------------------------------------------------------------------

function showPhoto(photo) {
  stopWriting();
  Object.assign(state, { photo, failure: null, pickFailure: null, pointed: null, pinned: null });
  if (photo.file) state.showTruth = false;
  const image = $("photo-image");
  image.src = photo.url;
  image.hidden = false;
  $("photo").style.setProperty("--ratio", photo.ratio);
  $("photo").classList.remove("is-new");
  void image.offsetWidth;
  $("photo").classList.add("is-new");
  copper.aim([]);
  view.show({ items: [], checks: null, lang: state.lang });
  const answer = photo.answers[state.system];
  if (answer) replay(answer);
  render();
}

function showExample(item) {
  const saved = (output) => output && { ...output, source: "saved" };
  showPhoto({
    id: item.id,
    url: `/gallery/${item.image}`,
    ratio: item.width / item.height,
    truth: item.truth ?? null,
    answers: { base: saved(item.outputs?.base), tuned: saved(item.outputs?.tuned) },
  });
}

async function showUpload(file) {
  const refuse = (code) => {
    state.pickFailure = code;
    render();
  };
  if (file.type && !PHOTO_TYPES.includes(file.type)) return refuse("unsupported_type");
  if (file.size > MAX_BYTES) return refuse("too_large");
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    return refuse("unreadable");
  }
  if (state.photo?.file) URL.revokeObjectURL(state.photo.url);
  const ratio = image.naturalWidth / image.naturalHeight;
  showPhoto({ id: `upload ${url}`, url, file, ratio, truth: null, answers: {} });
}

function buildThumbs() {
  const items = state.gallery.items;
  const thumbs = items.map((item) => {
    const picture = el("img", { src: `/gallery/${item.image}`, alt: "", width: 72, height: 72, draggable: "false" });
    const thumb = el("button", { class: "thumb", type: "button", role: "radio" }, picture);
    thumb.addEventListener("click", () => showExample(item));
    return thumb;
  });
  $("thumbs").replaceChildren(...thumbs);
  $("thumbs").addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const from = thumbs.indexOf(event.target);
    if (!step || from === -1) return;
    event.preventDefault();
    const next = (from + step + thumbs.length) % thumbs.length;
    thumbs[next].focus();
    thumbs[next].click();
  });
}

// --- events ----------------------------------------------------------------------------------

for (const input of document.querySelectorAll('[name="system"]')) {
  input.addEventListener("change", () => {
    stopWriting();
    Object.assign(state, { system: input.value, failure: null, pinned: null });
    render();
    announceResult();
  });
}
for (const input of document.querySelectorAll('[name="language"]')) {
  input.addEventListener("change", () => {
    state.lang = input.value;
    try {
      localStorage.setItem(SAVED_LANGUAGE, state.lang);
    } catch {
      // Not remembered; the choice still holds until the page is closed.
    }
    render();
  });
}
$("truth").addEventListener("click", () => {
  state.showTruth = !state.showTruth;
  renderPhoto();
  layout();
});
$("pace").addEventListener("click", () => {
  if (state.writing) state.writing.finish();
  else {
    copper.aim([]);
    view.show({ items: [], checks: null, lang: state.lang });
    replay(state.photo.answers[state.system]);
  }
});
$("run").addEventListener("click", runLive);
$("stop").addEventListener("click", () => state.writing?.stop());
$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("command").textContent);
  $("copy").textContent = text().copied;
  setTimeout(() => ($("copy").textContent = text().copy), 1600);
});
$("file").addEventListener("change", () => {
  const [file] = $("file").files;
  $("file").value = "";
  if (file) showUpload(file);
});
addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || state.pinned === null) return;
  state.pinned = null;
  showFocus();
});

let dragDepth = 0;
const dragging = (depth) => {
  dragDepth = depth;
  $("photo").classList.toggle("is-dragging", depth > 0);
};
const hasFile = (event) => event.dataTransfer?.types.includes("Files");
addEventListener("dragenter", (event) => hasFile(event) && dragging(dragDepth + 1));
addEventListener("dragleave", (event) => hasFile(event) && dragging(Math.max(dragDepth - 1, 0)));
addEventListener("dragover", (event) => hasFile(event) && event.preventDefault());
addEventListener("drop", (event) => {
  if (!hasFile(event)) return;
  event.preventDefault();
  dragging(0);
  const [file] = event.dataTransfer.files;
  if (file) showUpload(file);
});

// The photo stays in view while a long report scrolls, so the copper has to follow.
let photoTop = 0;
addEventListener("scroll", () => {
  const top = $("photo").getBoundingClientRect().top - $("stage").getBoundingClientRect().top;
  if (Math.abs(top - photoTop) < 0.5) return;
  photoTop = top;
  if (state.photo) layout({ layoutOnly: true });
}, { passive: true });
let stageSize = "";
new ResizeObserver(() => {
  const size = `${$("stage").clientWidth} ${$("stage").clientHeight} ${$("photo").clientWidth}`;
  if (size === stageSize || !state.photo) return;
  const widthChanged = size.split(" ")[0] !== stageSize.split(" ")[0];
  stageSize = size;
  if (widthChanged) renderReport({ rewrite: false });
  layout({ layoutOnly: true });
}).observe($("stage"));

// --- start -----------------------------------------------------------------------------------

async function load(path, otherwise) {
  try {
    const response = await fetch(path);
    return response.ok ? await response.json() : otherwise;
  } catch {
    return otherwise;
  }
}

render();
const [gallery, status, results] = await Promise.all([
  load("/api/gallery", { items: [] }),
  load("/api/status", { ready: false, reason: "other" }),
  load("/api/results", null),
  document.fonts.ready,
]);
Object.assign(state, { gallery, status, results });
buildThumbs();
if (gallery.items.length) showExample(gallery.items[0]);
else render();

// Let the results draw themselves once, when they first come into view.
const seen = new IntersectionObserver((entries) => {
  if (!entries.some((entry) => entry.isIntersecting)) return;
  $("results").classList.add("is-seen");
  seen.disconnect();
}, { threshold: 0.2 });
seen.observe($("results"));
