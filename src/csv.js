import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

function parseCsvRecord(record) {
  const fields = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < record.length; i += 1) {
    const char = record[i];
    if (char === '"') {
      if (quoted && record[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }
  fields.push(field);
  return { fields, complete: !quoted };
}

export async function* readCsvRows(filename) {
  const lines = createInterface({ input: createReadStream(filename), crlfDelay: Infinity });
  let pending = "";
  for await (const line of lines) {
    pending = pending ? `${pending}\n${line}` : line;
    const parsed = parseCsvRecord(pending);
    if (!parsed.complete) continue;
    yield parsed.fields;
    pending = "";
  }
  if (pending) throw new Error("The CSV ends inside a quoted field.");
}
