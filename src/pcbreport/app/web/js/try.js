// Your own photo goes to the finder on this computer.

import { Board } from "./board.js";
import { regionOf } from "./how.js";
import { TEXT, TYPES } from "./text.js";

const $ = (id) => document.getElementById(id);

export function setupTry(state, ready) {
  const figure = $("own-board");
  const board = new Board(figure);
  const answer = $("answer");
  let last = null; // what is on screen, so that a language change can rewrite it
  let url = null;
  let turn = 0;

  const line = (className, textContent) => Object.assign(document.createElement("p"), { className, textContent });

  const write = () => {
    const t = TEXT[state.lang];
    $("upload").textContent = last ? t.again : t.choose;
    $("upload").disabled = !ready;
    if (!ready) return answer.replaceChildren(line("plain", t.notReady));
    if (!last) return answer.replaceChildren();
    if (last.working) return answer.replaceChildren(line("plain", t.working));
    if (last.error) return answer.replaceChildren(line("", t.errors[last.error] ?? t.errors.failed));
    const found = last.data.found;
    board.draw(
      found.map((d, i) => ({ key: `own-${i}`, box: d.box, kind: "new", label: TYPES[d.type][state.lang][0] })),
      { animate: false },
    );
    const lines = found.length
      ? found.flatMap((d) => {
          const [name, what] = TYPES[d.type][state.lang];
          return [line("kind", name), line("plain", `${t.inPlace(t.where[regionOf(d.box)])}. ${what}`)];
        })
      : [line("kind", t.nothing), line("plain", t.nothingPlain)];
    answer.replaceChildren(...lines, line("fine", t.took(last.data.seconds.toLocaleString(state.lang))));
  };

  const send = async (file) => {
    if (!file || !ready) return;
    const mine = ++turn;
    board.clear();
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(file);
    figure.hidden = false;
    board.show(url, TEXT[state.lang].photo);
    last = { working: true };
    write();
    const form = new FormData();
    form.append("photo", file);
    let next;
    try {
      const response = await fetch("/api/inspect", { method: "POST", body: form });
      const data = await response.json();
      next = response.ok ? { data } : { error: data.code };
    } catch {
      next = { error: "failed" };
    }
    if (mine !== turn) return;
    last = next;
    if (next.error) figure.hidden = true;
    write();
  };

  $("upload").addEventListener("click", () => $("file").click());
  $("file").addEventListener("change", (event) => {
    send(event.target.files[0]);
    event.target.value = "";
  });
  const drop = $("drop");
  for (const name of ["dragenter", "dragover"]) {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.add("dropping");
    });
  }
  for (const name of ["dragleave", "drop"]) drop.addEventListener(name, () => drop.classList.remove("dropping"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    send(event.dataTransfer.files[0]);
  });

  new MutationObserver(write).observe(document.documentElement, { attributeFilter: ["lang"] });
  write();
}
