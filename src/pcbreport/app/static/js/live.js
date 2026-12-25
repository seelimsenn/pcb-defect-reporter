// Asks the local server to run the model on a photo and reads the answer while it is written.

export class Failure extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function* finishedEvents(buffer) {
  let end;
  while ((end = buffer.text.indexOf("\n\n")) !== -1) {
    const lines = buffer.text.slice(0, end).split("\n");
    buffer.text = buffer.text.slice(end + 2);
    const field = (name) => lines.find((line) => line.startsWith(name))?.slice(name.length);
    yield { name: field("event: "), data: JSON.parse(field("data: ")) };
  }
}

/** @returns the finished answer {raw, valid, error, report, seconds}; throws Failure otherwise */
export async function inspect(photo, system, { signal, onText }) {
  const body = new FormData();
  body.append("photo", photo, "photo");
  body.append("system", system);
  try {
    const response = await fetch("/api/inspect", { method: "POST", body, signal });
    if (!response.ok) {
      const { code } = await response.json().catch(() => ({}));
      throw new Failure(code ?? "failed");
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    const buffer = { text: "" };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) throw new Failure("network");
      buffer.text += value;
      for (const { name, data } of finishedEvents(buffer)) {
        if (name === "text") onText(data.text);
        if (name === "failed") throw new Failure(data.reason);
        if (name === "done") return data;
      }
    }
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure(error.name === "AbortError" ? "stopped" : "network");
  }
}
