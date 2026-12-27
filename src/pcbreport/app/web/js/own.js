// Your own photos: chosen here, inspected one by one by the finder on this computer, then put
// on the two inspection screens. The progress shown is the number of answers that have come back.

import { sortFiles, squared } from "./rules.js";
import { $, make, state, t } from "./shared.js";

const view = $(".own");
const files = $(".files", view), folder = $(".folder", view), drop = $(".drop", view);
const statusBox = $(".status", view), saying = $(".state", view), meter = $(".meter", view), thumbs = $(".thumbs", view);
const stopButton = $("[data-act=stop]", view), seeButton = $("[data-act=see]", view), skippedBox = $(".skipped", view);

let ready = false, run = 0, stopping = false;
let job = null; // {total, photos, skipped, seconds, busy, stopped, shown}
let show = () => {}, shownUrls = [];

/** A photo as the middle of a square, so that both screens can treat it like the examples. */
async function square(bitmap, side) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const scale = side / Math.max(bitmap.width, bitmap.height);
  const w = bitmap.width * scale, h = bitmap.height * scale;
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, (side - w) / 2, (side - h) / 2, w, h);
  const blob = await new Promise((done) => canvas.toBlob(done, "image/webp", 0.9));
  return URL.createObjectURL(blob);
}

async function photoFrom(file, name, data) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(948, Math.max(474, bitmap.width, bitmap.height));
  const [image, small] = [await square(bitmap, side), await square(bitmap, 316)];
  bitmap.close();
  const place = (box) => squared(box, data.width, data.height).map((v) => Math.round(v * 10) / 10);
  return {
    id: name,
    image,
    small,
    new: data.found.map((d) => ({ type: d.type, score: d.score, box: place(d.box) })),
    truth: null,
    proposed: data.proposed,
    candidates: data.candidates.map(place),
  };
}

async function inspect(file) {
  const form = new FormData();
  form.append("photo", file);
  const response = await fetch("/api/inspect", { method: "POST", body: form });
  const data = await response.json();
  // The name said it was a photo, so a file the finder cannot read is broken or misnamed.
  const code = data.code === "unsupported_type" ? "unreadable" : data.code;
  if (!response.ok) throw Object.assign(new Error(code), { code });
  return data;
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const results = () => ({ photos: job.photos, own: true, seconds: median(job.seconds) });

function open() {
  const set = results();
  const old = shownUrls;
  shownUrls = job.photos.flatMap((p) => [p.image, p.small]);
  job.shown = true;
  show(set);
  old.filter((url) => !shownUrls.includes(url)).forEach((url) => URL.revokeObjectURL(url));
  render();
}

async function start(chosen) {
  if (!chosen.length) return;
  const { take, skipped } = sortFiles(chosen);
  if (job && !job.shown) job.photos.forEach((p) => [p.image, p.small].forEach((u) => URL.revokeObjectURL(u)));
  const mine = ++run;
  stopping = false;
  job = { total: take.length, answered: 0, photos: [], skipped, seconds: [], busy: ready && take.length > 0, stopped: false, shown: false };
  thumbs.replaceChildren();
  render();
  if (!job.busy) return;
  for (const { file, name } of take) {
    if (stopping || mine !== run) break;
    try {
      const data = await inspect(file);
      const photo = await photoFrom(file, name, data).catch(() => { throw Object.assign(new Error(), { code: "unreadable" }); });
      if (mine !== run) return;
      job.photos.push(photo);
      job.seconds.push(data.seconds);
      const thumb = make("img", photo.new.length ? "found" : "", thumbs);
      thumb.src = photo.small;
      thumb.alt = "";
    } catch (error) {
      if (mine !== run) return;
      job.skipped.push({ name, code: error.code ?? "failed" });
    }
    job.answered += 1;
    render();
  }
  job.busy = false;
  job.stopped = stopping;
  // With nothing to report, go straight to the result.
  if (job.photos.length && !job.skipped.length && !job.stopped && !view.hidden) open();
  else render();
}

export function render() {
  const text = t();
  statusBox.hidden = !job && ready;
  stopButton.hidden = !job?.busy;
  seeButton.hidden = !job || job.busy || !job.photos.length;
  for (const button of view.querySelectorAll("[data-pick]")) button.disabled = !ready || !!job?.busy;
  meter.hidden = !job?.busy;
  thumbs.hidden = !job?.photos.length;
  skippedBox.hidden = !job?.skipped.length;
  if (!ready) { saying.textContent = text.notReady; return; }
  if (!job) return;
  if (job.busy) {
    saying.textContent = text.progress(job.answered, job.total);
    meter.style.setProperty("--p", job.answered / job.total);
    meter.setAttribute("aria-valuemax", job.total);
    meter.setAttribute("aria-valuenow", job.answered);
  } else if (job.stopped) saying.textContent = text.stopped(job.photos.length, job.total);
  else saying.textContent = job.photos.length ? text.progress(job.photos.length, job.total) : text.noneUsable;
  seeButton.textContent = text.showResults(job.photos.length);
  $("p", skippedBox).textContent = text.skippedTitle(job.skipped.length);
  $("ul", skippedBox).replaceChildren(...job.skipped.slice(0, 40).map(({ name, code }) => {
    const item = document.createElement("li");
    item.append(Object.assign(document.createElement("span"), { textContent: name }), `: ${text.errors[code] ?? text.errors.failed}`);
    return item;
  }));
  if (job.skipped.length > 40) $("ul", skippedBox).append(Object.assign(document.createElement("li"), { textContent: "…" }));
}

/** Every file under what was dropped, folders included. */
async function walk(entries, into = []) {
  for (const entry of entries) {
    if (into.length >= 5000) break;
    if (entry.isFile) into.push(await new Promise((done, fail) => entry.file(done, fail)));
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const part = await new Promise((done, fail) => reader.readEntries(done, fail));
        if (!part.length) break;
        await walk(part, into);
      }
    }
  }
  return into;
}

export function setup(isReady, onResults) {
  ready = isReady;
  show = onResults;
  for (const button of view.querySelectorAll("[data-pick]")) {
    button.addEventListener("click", () => (button.dataset.pick === "folder" ? folder : files).click());
  }
  for (const input of [files, folder]) {
    input.addEventListener("change", () => {
      const chosen = [...input.files];
      input.value = "";
      start(chosen);
    });
  }
  stopButton.addEventListener("click", () => (stopping = true));
  seeButton.addEventListener("click", open);
  // A file dropped beside the target must not make the browser leave the page.
  addEventListener("dragover", (e) => e.preventDefault());
  addEventListener("drop", (e) => e.preventDefault());
  view.addEventListener("dragover", () => drop.classList.add("dropping"));
  view.addEventListener("dragleave", (e) => { if (!view.contains(e.relatedTarget)) drop.classList.remove("dropping"); });
  view.addEventListener("drop", async (e) => {
    e.preventDefault();
    drop.classList.remove("dropping");
    if (!ready || job?.busy) return;
    const entries = [...e.dataTransfer.items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
    const loose = [...e.dataTransfer.files];
    start(entries.length ? await walk(entries) : loose);
  });
  document.documentElement.lang = state.lang;
  render();
}
