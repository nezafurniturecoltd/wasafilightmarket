// Usage: npm run create-admin
import "../src/config.js";
import readline from "node:readline/promises";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import pool from "../src/db.js";

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

try {
  const [admins] = await pool.query("SELECT COUNT(*) AS total FROM users WHERE role = 'admin'");
  if (Number(admins[0].total) > 0) {
    throw new Error("An administrator already exists. No changes made.");
  }

  const email = (await rl.question("Admin email: ")).trim().toLowerCase();
  const displayName = (await rl.question("Admin display name: ")).trim();
  const password = await rl.question("Admin password (min 8 characters): ");

  if (!email || !displayName || password.length < 8) {
    throw new Error("Enter valid details. Password must be at least 8 characters.");
  }

  const hash = await bcrypt.hash(password, 12);
  await pool.execute(
    "INSERT INTO users (id, email, password_hash, display_name, role, status) VALUES (?, ?, ?, ?, 'admin', 'active')",
    [randomUUID(), email, hash, displayName]
  );
  console.log("SUCCESS: administrator created:", email);
} catch (error) {
  console.error("ERROR:", error.message);
} finally {
  rl.close();
  await pool.end();
}
