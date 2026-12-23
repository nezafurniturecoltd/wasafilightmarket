import mysql from "mysql2/promise";
import "./config.js";

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || "wasafi_light_market",
  user: process.env.DB_USERNAME || process.env.DB_USER || "wasafi",
  password: process.env.DB_PASSWORD,
  // Wasmer's managed MySQL requires TLS and uses a private certificate authority.
  // Enable this only for that hosted connection so local XAMPP remains unchanged.
  ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

export default pool;

/**
 * Runs a stored procedure that ends with SELECT '<value>' AS result and
 * returns that value. mysql2 returns CALL results as [[rows], OkPacket].
 */
export async function callProcResult(sql, params) {
  const [raw] = await pool.query(sql, params);
  const first = Array.isArray(raw) ? raw[0] : undefined;
  const row = Array.isArray(first) ? first[0] : undefined;
  return row && typeof row.result === "string" ? row.result : null;
}

export function isDuplicateEntry(error) {
  return Boolean(error) && error.code === "ER_DUP_ENTRY";
}
