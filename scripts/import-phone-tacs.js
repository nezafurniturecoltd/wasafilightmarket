import "../src/config.js";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import mysql from "mysql2/promise";

const filename = new URL("../data/tac_full.csv", import.meta.url);
const connection = await mysql.createConnection({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || "wasafi_light_market",
  user: process.env.DB_USER || "wasafi",
  password: process.env.DB_PASSWORD,
});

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

const batch = [];
let imported = 0;
let skipped = 0;
const batchSize = 500;

async function flushBatch() {
  if (!batch.length) return;
  const values = batch.splice(0, batch.length);
  const placeholders = values.map(() => "(?, ?, ?)").join(",");
  await connection.execute(
    `INSERT INTO phone_tac_catalog (tac, brand, model_details)
     VALUES ${placeholders}
     ON DUPLICATE KEY UPDATE brand = VALUES(brand), model_details = VALUES(model_details)`,
    values.flat()
  );
  imported += values.length;
}

try {
  const rows = csvRows();
  await rows.next(); // Header row.
  for await (const row of rows) {
    const brand = String(row[0] || "").trim();
    const rawTac = String(row[1] || "").trim();
    const modelDetails = String(row[2] || "").trim();
    if (!brand || !modelDetails || !/^\d{6,8}$/.test(rawTac)) {
      skipped += 1;
      continue;
    }
    batch.push([rawTac.padStart(8, "0"), brand.slice(0, 150), modelDetails.slice(0, 2000)]);
    if (batch.length >= batchSize) await flushBatch();
  }
  await flushBatch();
  const [summary] = await connection.execute("SELECT COUNT(*) AS total FROM phone_tac_catalog");
  console.log(`Imported ${imported} TAC rows (${skipped} skipped); catalog now has ${summary[0].total} unique TACs.`);
} finally {
  await connection.end();
}
