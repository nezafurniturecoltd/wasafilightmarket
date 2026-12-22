import { SignJWT, jwtVerify } from "jose";
import { IS_PROD } from "./config.js";
import pool from "./db.js";

const COOKIE_NAME = "wasafi_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;

function secretKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must contain at least 32 characters.");
  return new TextEncoder().encode(secret);
}

export async function createSession(res, userId) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_SECONDS}s`)
    .sign(secretKey());

  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: IS_PROD,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_SECONDS * 1000,
  });
}

export function destroySession(res) {
  res.clearCookie(COOKIE_NAME, { path: "/" });
}

/** Middleware: sets req.user (or null) from the session cookie. */
export async function attachUser(req, _res, next) {
  req.user = null;
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return next();
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (payload.sub) {
      const [rows] = await pool.execute(
        "SELECT id, email, display_name, role, status, avatar_path FROM users WHERE id = ? LIMIT 1",
        [payload.sub]
      );
      if (rows[0] && rows[0].status === "active") req.user = rows[0];
    }
  } catch {
    req.user = null;
  }
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.redirect("/login");
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.redirect("/login");
  if (req.user.role !== "admin") return res.redirect("/dashboard");
  next();
}

export async function requireSeller(req, res, next) {
  if (!req.user) return res.redirect("/login");
  if (req.user.role === "admin") return next();
  if (req.user.role !== "seller") {
    return res.redirect("/dashboard/seller-verification");
  }
  try {
    const [rows] = await pool.execute(
      `SELECT sp.verification_status, sr.company_status
       FROM seller_profiles sp
       JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
       WHERE sp.user_id = ? LIMIT 1`,
      [req.user.id]
    );
    if (rows[0]?.verification_status !== "verified" || rows[0]?.company_status !== "active") {
      return res.redirect("/dashboard/seller-verification");
    }
    next();
  } catch (error) {
    next(error);
  }
}
