import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

const filename = new URL("../data/tac_full.csv", import.meta.url);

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

async function* csvRows() {
  const lines = createInterface({ input: createReadStream(filename), crlfDelay: Infinity });
  let pending = "";
  for await (const line of lines) {
    pending = pending ? `${pending}\n${line}` : line;
    const parsed = parseCsvRecord(pending);
    if (!parsed.complete) continue;
    yield parsed.fields;
    pending = "";
  }
  if (pending) throw new Error("The TAC CSV ends inside a quoted field.");
}

function normalizeTac(value) {
  const tac = String(value ?? "").trim();
  return /^\d{6,8}$/.test(tac) ? tac.padStart(8, "0") : null;
}

async function loadPhoneCatalog() {
  const rows = csvRows();
  const header = await rows.next();
  const columns = header.done
    ? []
    : header.value.map((value) => value.replace(/^\uFEFF/, "").trim().toLowerCase());
  if (columns.length !== 3 || columns[0] !== "brand" || columns[1] !== "tac" || columns[2] !== "specs") {
    throw new Error("The phone TAC CSV must have the columns Brand,TAC,SPECS.");
  }

  const catalog = new Map();
  let skipped = 0;
  let duplicates = 0;
  let rowNumber = 1;
  for await (const row of rows) {
    rowNumber += 1;
    if (row.length !== 3) {
      throw new Error(`Malformed phone TAC CSV row ${rowNumber}: expected 3 columns, got ${row.length}.`);
    }
    const brand = String(row[0] || "").trim();
    const tac = normalizeTac(row[1]);
    const modelDetails = String(row[2] || "").trim();
    if (!brand || !tac || !modelDetails) {
      skipped += 1;
      continue;
    }
    if (catalog.has(tac)) duplicates += 1;
    catalog.set(tac, {
      brand: brand.slice(0, 150),
      model_details: modelDetails.slice(0, 2000),
    });
  }

  if (catalog.size === 0) throw new Error("The phone TAC CSV contains no usable records.");
  console.info(
    `Loaded ${catalog.size} phone TAC records (${skipped} skipped; ${duplicates} duplicate TACs, last row wins).`
  );
  return catalog;
}

const phoneCatalog = await loadPhoneCatalog();

export function findPhoneByTac(value) {
  const tac = normalizeTac(value);
  return tac ? phoneCatalog.get(tac) ?? null : null;
}
