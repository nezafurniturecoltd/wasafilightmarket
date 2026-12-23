import { readCsvRows } from "./csv.js";

const filename = new URL("../data/tac_full.csv", import.meta.url);

function normalizeTac(value) {
  const tac = String(value ?? "").trim();
  return /^\d{6,8}$/.test(tac) ? tac.padStart(8, "0") : null;
}

async function loadPhoneCatalog() {
  const rows = readCsvRows(filename);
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

let phoneCatalogPromise;

export async function findPhoneByTac(value) {
  const tac = normalizeTac(value);
  if (!tac) return null;
  phoneCatalogPromise ??= loadPhoneCatalog();
  const phoneCatalog = await phoneCatalogPromise;
  return phoneCatalog.get(tac) ?? null;
}
