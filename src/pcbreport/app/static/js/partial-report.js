// Reads a report while it is still being written.
// A field is returned only when its value is finished, so nothing on the page is ever taken back.

const TEXT_FIELDS = ["type", "region", "description"];

class Unfinished extends Error {}

class Reader {
  constructor(text, at) {
    this.text = text;
    this.at = at;
  }

  peek() {
    while (/\s/.test(this.text[this.at] ?? "")) this.at += 1;
    if (this.at >= this.text.length) throw new Unfinished();
    return this.text[this.at];
  }

  expect(symbol) {
    if (this.peek() !== symbol) throw new Unfinished();
    this.at += 1;
  }

  string() {
    this.expect('"');
    const start = this.at - 1;
    while (this.at < this.text.length) {
      const symbol = this.text[this.at];
      this.at += symbol === "\\" ? 2 : 1;
      if (symbol === '"') {
        try {
          return JSON.parse(this.text.slice(start, this.at));
        } catch {
          throw new Unfinished();
        }
      }
    }
    throw new Unfinished();
  }

  // Calls visit(key) with the reader placed at the value; visit must read the value.
  object(visit) {
    this.expect("{");
    if (this.peek() === "}") return void (this.at += 1);
    for (;;) {
      const key = this.string();
      this.expect(":");
      visit(key);
      if (this.peek() === "}") return void (this.at += 1);
      this.expect(",");
    }
  }

  array(visit) {
    this.expect("[");
    if (this.peek() === "]") return void (this.at += 1);
    for (;;) {
      visit();
      if (this.peek() === "]") return void (this.at += 1);
      this.expect(",");
    }
  }

  value() {
    const symbol = this.peek();
    if (symbol === '"') return this.string();
    if (symbol === "[") {
      const list = [];
      this.array(() => list.push(this.value()));
      return list;
    }
    if (symbol === "{") {
      const object = {};
      this.object((key) => (object[key] = this.value()));
      return object;
    }
    const word = /^[^\s,\]}]+/.exec(this.text.slice(this.at))?.[0] ?? "";
    // The next character decides whether "4" is 4 or the start of 42.
    if (this.at + word.length >= this.text.length) throw new Unfinished();
    this.at += word.length;
    try {
      return JSON.parse(word);
    } catch {
      throw new Unfinished();
    }
  }
}

function keep(item, key, value) {
  if (TEXT_FIELDS.includes(key) && typeof value === "string") item[key] = value;
  const isBox = Array.isArray(value) && value.length === 4 && value.every(Number.isFinite);
  if (key === "box" && isBox) item.box = value;
}

function readFrom(text, start) {
  const reader = new Reader(text, start);
  const items = [];
  let found = false;
  let complete = false;
  try {
    reader.object((key) => {
      if (key !== "defects" || reader.peek() !== "[") return reader.value();
      found = true;
      reader.array(() => {
        if (reader.peek() !== "{") return reader.value();
        const item = {};
        items.push(item);
        reader.object((field) => keep(item, field, reader.value()));
      });
    });
    complete = true;
  } catch (error) {
    if (!(error instanceof Unfinished)) throw error;
  }
  return { found, items, complete };
}

/** @returns {{items: object[], complete: boolean}} the finished fields of each defect so far */
export function readPartial(text) {
  for (let at = text.indexOf("{"); at !== -1; at = text.indexOf("{", at + 1)) {
    const { found, items, complete } = readFrom(text, at);
    if (found) return { items, complete };
  }
  return { items: [], complete: false };
}
