import { Router } from "express";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { createRemoteJWKSet, jwtVerify } from "jose";
import pool, { isDuplicateEntry } from "../db.js";
import { SITE_URL, IS_PROD } from "../config.js";
import { createSession, destroySession } from "../auth.js";
import { html, icons, raw } from "../html.js";
import { sendPage } from "../layout.js";
import { isStrongPassword } from "../passwords.js";

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const qs = (v) => (typeof v === "string" ? v : "");
const go = (res, path, key, msg) => res.redirect(`${path}?${key}=${encodeURIComponent(msg)}`);

const GOOGLE_ICON = raw('<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.8 6.1C12.3 13.2 17.6 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.1 5.3-4.5 6.9l7.3 5.7c4.3-4 6.9-9.9 6.9-17.1Z"/><path fill="#FBBC05" d="M10.4 28.6a14.5 14.5 0 0 1 0-9.2l-7.8-6.1a24 24 0 0 0 0 21.4l7.8-6.1Z"/><path fill="#34A853" d="M24 48c6.5 0 12-2.1 16-5.8l-7.3-5.7c-2 1.4-4.7 2.3-8.7 2.3-6.4 0-11.7-3.7-13.6-9l-7.8 6.1C6.5 43.1 14.6 48 24 48Z"/></svg>');
const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const googleButton = googleConfigured
  ? html`<form action="/auth/google" method="post" class="auth-google-form"><button class="google-btn" type="submit">${GOOGLE_ICON}Continue with Google</button></form>`
  : html`<div class="auth-google-form"><button class="google-btn" type="button" disabled>${GOOGLE_ICON}Google sign-in not configured</button><p class="google-setup-note">An administrator needs to configure Google sign-in before it can be used.</p></div>`;

// In-process fallback throttle. For multiple app instances, use a shared store.
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_TRACKED_KEYS = 20_000;
let lastPruneAt = 0;

function recentFailures(key, now) {
  const record = attempts.get(key);
  if (!record) return [];
  const recent = record.failures.filter((time) => now - time < WINDOW_MS);
  if (recent.length) attempts.set(key, { failures: recent, lastSeen: now });
  else attempts.delete(key);
  return recent;
}

function pruneAttempts(now) {
  for (const [key, record] of attempts) {
    if (now - record.lastSeen >= WINDOW_MS) attempts.delete(key);
  }
}

function throttleKeys(ip, email) {
  return [
    { key: `pair:${ip}|${email}`, limit: 8 },
    { key: `email:${email}`, limit: 20 },
    { key: `ip:${ip}`, limit: 40 },
  ];
}

function throttled(keys) {
  const now = Date.now();
  if (now - lastPruneAt > 60_000) {
    pruneAttempts(now);
    lastPruneAt = now;
  }
  return keys.some(({ key, limit }) => recentFailures(key, now).length >= limit);
}

function recordFailure(keys) {
  const now = Date.now();
  for (const { key } of keys) {
    const failures = recentFailures(key, now);
    if (!attempts.has(key) && attempts.size >= MAX_TRACKED_KEYS) {
      pruneAttempts(now);
      if (attempts.size >= MAX_TRACKED_KEYS) attempts.delete(attempts.keys().next().value);
    }
    attempts.set(key, { failures: [...failures, now], lastSeen: now });
  }
}

// ---------- Login ----------
router.get("/login", (req, res) => {
  if (req.user) return res.redirect("/dashboard");
  sendPage(res, req, {
    title: "Sign in",
    body: html`<main class="auth-page"><div class="auth-shell">
<aside class="auth-story">
<div class="auth-story-header"><a class="auth-story-brand" href="/" aria-label="WasaFi Light Market home"><img class="auth-story-mark" src="/logo/wasafi-shop-icon.svg" alt="" width="43" height="43"><span>WasaFi <b>Light Market</b></span></a><img class="auth-story-phone" src="/images/banners/google-pixel-5-cutout.png" alt="" width="217" height="349"></div>
<div class="auth-story-main"><span class="auth-story-kicker">RWANDA'S LOCAL MARKETPLACE</span>
<h2>Find good things.<br><span>Meet good people.</span></h2>
<p>Discover trusted local products and connect directly with people across Rwanda.</p>
<div class="auth-story-categories" aria-label="Marketplace categories">
<div>${icons.house(19)}<span>Houses</span></div><div>${icons.car(19)}<span>Vehicles</span></div><div>${icons.smartphone(19)}<span>Phones</span></div><div>${icons.speaker(19)}<span>Speakers</span></div><div>${icons.laptop(19)}<span>Computers</span></div>
</div></div>
<div class="auth-story-foot"><span class="auth-story-spark">✦</span> Local discovery, made simple.</div>
</aside>
<section class="auth-panel"><div class="auth-form-wrap">
<a class="auth-form-brand" href="/" aria-label="WasaFi Light Market home"><img src="/logo/wasafi-shop-icon.svg" alt="" width="46" height="46"><span>WasaFi <b>Light Market</b></span></a>
<span class="auth-form-kicker">MEMBER ACCESS</span><h1>Welcome back</h1><p class="auth-form-intro">Sign in to your WasaFi account and pick up where you left off.</p>
${qs(req.query.message) ? html`<div class="notice auth-alert" role="status">${qs(req.query.message)}</div>` : ""}
${qs(req.query.error) ? html`<div class="notice auth-alert" role="alert">${qs(req.query.error)}</div>` : ""}
<form action="/login" method="post" class="auth-form">
<div class="field"><label for="login-email">Email address</label><input id="login-email" type="email" name="email" placeholder="you@example.com" required autocomplete="email"></div>
<div class="field"><label for="login-password">Password</label><div class="password-control"><input id="login-password" type="password" name="password" placeholder="Enter your password" required autocomplete="current-password"><button class="password-toggle" type="button" data-password-toggle="login-password" aria-label="Show password" aria-pressed="false">Show</button></div></div>
<button class="btn auth-submit" type="submit">Sign in</button>
</form>
<div class="auth-divider"><span>or sign in with</span></div>${googleButton}
<p class="auth-switch">New to WasaFi? <a href="/register">Create an account</a></p>
</div></section></div></main>`,
  });
});

router.post("/login", wrap(async (req, res) => {
  const email = qs(req.body.email).trim().toLowerCase();
  const password = qs(req.body.password);
  if (!email || !password) return go(res, "/login", "error", "Enter email and password");

  const keys = throttleKeys(req.ip, email);
  if (throttled(keys)) return go(res, "/login", "error", "Too many attempts. Try again in a few minutes");

  const [rows] = await pool.execute("SELECT id, password_hash, status FROM users WHERE email = ? LIMIT 1", [email]);
  const user = rows[0];
  const ok = user && user.password_hash && user.status === "active" && (await bcrypt.compare(password, user.password_hash));
  if (!ok) {
    recordFailure(keys);
    return go(res, "/login", "error", "Invalid email or password");
  }

  attempts.delete(`pair:${req.ip}|${email}`);
  attempts.delete(`email:${email}`);
  await createSession(res, user.id);
  res.redirect("/dashboard");
}));

router.post("/logout", (req, res) => {
  destroySession(res);
  res.redirect("/login");
});

// ---------- Register ----------
router.get("/register", (req, res) => {
  if (req.user) return res.redirect("/dashboard");
  sendPage(res, req, {
    title: "Create account",
    body: html`<main class="auth-page auth-register-page"><div class="auth-shell">
<aside class="auth-story auth-story-register">
<div class="auth-story-header"><a class="auth-story-brand" href="/" aria-label="WasaFi Light Market home"><img class="auth-story-mark" src="/logo/wasafi-shop-icon.svg" alt="" width="43" height="43"><span>WasaFi <b>Light Market</b></span></a><img class="auth-story-phone" src="/images/banners/google-pixel-5-cutout.png" alt="" width="217" height="349"></div>
<div class="auth-story-main"><span class="auth-story-kicker">A MARKETPLACE THAT FEELS LOCAL</span>
<h2>Your next great find<br><span>is closer than you think.</span></h2>
<p>Create an account to browse, buy, and list products with a community built around local connections.</p>
<div class="auth-story-categories" aria-label="Marketplace categories">
<div>${icons.house(19)}<span>Houses</span></div><div>${icons.car(19)}<span>Vehicles</span></div><div>${icons.smartphone(19)}<span>Phones</span></div><div>${icons.speaker(19)}<span>Speakers</span></div><div>${icons.laptop(19)}<span>Computers</span></div>
</div></div>
<div class="auth-story-foot"><span class="auth-story-spark">✦</span> Simple, local, and made for you.</div>
</aside>
<section class="auth-panel"><div class="auth-form-wrap">
<a class="auth-form-brand" href="/" aria-label="WasaFi Light Market home"><img src="/logo/wasafi-shop-icon.svg" alt="" width="46" height="46"><span>WasaFi <b>Light Market</b></span></a>
<span class="auth-form-kicker">GET STARTED</span><h1>Create your account</h1>
<p class="auth-form-intro">Join WasaFi to explore the marketplace and manage your products.</p>
${qs(req.query.error) ? html`<div class="notice auth-alert" role="alert">${qs(req.query.error)}</div>` : ""}
<form action="/register" method="post" class="auth-form" data-register-form>
<div class="field"><label for="display_name">Full name</label><input id="display_name" name="display_name" placeholder="Your full name" required maxlength="100" autocomplete="name"></div>
<div class="field"><label for="email">Email address</label><input id="email" name="email" type="email" placeholder="you@example.com" required maxlength="254" autocomplete="email"></div>
<div class="field"><label for="phone">Phone number</label><input id="phone" name="phone" type="tel" required maxlength="40" placeholder="+250..." autocomplete="tel"></div>
<div class="field"><label for="password">Password</label><div class="password-control"><input id="password" name="password" type="password" minlength="12" maxlength="200" placeholder="Create a strong password" required autocomplete="new-password" data-password-strength-input><button class="password-toggle" type="button" data-password-toggle="password" aria-label="Show password" aria-pressed="false">Show</button></div>
<div class="password-strength" data-password-strength aria-live="polite"><span class="password-strength-track"><span data-password-strength-bar></span></span><small data-password-strength-text>Use 12+ characters with uppercase, lowercase, a number, and a symbol.</small></div></div>
<div class="field"><label for="password_confirm">Confirm password</label><div class="password-control"><input id="password_confirm" name="password_confirm" type="password" minlength="12" maxlength="200" placeholder="Enter your password again" required autocomplete="new-password" data-password-confirm><button class="password-toggle" type="button" data-password-toggle="password_confirm" aria-label="Show password" aria-pressed="false">Show</button></div><small class="password-confirm-message" data-password-confirm-message aria-live="polite"></small></div>
<button class="btn auth-submit" type="submit">Create buyer account</button>
</form>
<div class="auth-divider"><span>or sign up with</span></div>${googleButton}
<p class="auth-switch">Already registered? <a href="/login">Sign in</a></p>
</div></section></div></main>`,
  });
});

router.post("/register", wrap(async (req, res) => {
  const displayName = qs(req.body.display_name).trim();
  const email = qs(req.body.email).trim().toLowerCase();
  const password = qs(req.body.password);
  const passwordConfirm = qs(req.body.password_confirm);
  const phone = qs(req.body.phone).trim();

  if (!displayName || !email || !password) return go(res, "/register", "error", "Complete all required fields");
  if (displayName.length > 100 || email.length > 254 || phone.length > 40 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return go(res, "/register", "error", "Invalid registration details");
  }
  if (password !== passwordConfirm) return go(res, "/register", "error", "Passwords do not match");
  if (!isStrongPassword(password)) {
    return go(res, "/register", "error", "Use a password with 12+ characters, uppercase and lowercase letters, a number, and a symbol");
  }

  try {
    const hash = await bcrypt.hash(password, 12);
    // Seller access can only be granted by the admin approval procedure.
    await pool.execute(
      `INSERT INTO users (id, email, password_hash, display_name, phone, phone_public, role, status)
       VALUES (?, ?, ?, ?, ?, 0, 'buyer', 'active')`,
      [randomUUID(), email, hash, displayName, phone || null]
    );
  } catch (error) {
    if (isDuplicateEntry(error)) return go(res, "/register", "error", "An account with this email already exists");
    console.error("REGISTRATION ERROR:", error);
    return go(res, "/register", "error", "Registration failed");
  }
  go(res, "/login", "message", "Account created. You can now sign in");
}));

// ---------- Google sign-in (direct OAuth 2.0 / OpenID Connect) ----------
const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const OAUTH_COOKIE = "wasafi_oauth";
const redirectUri = () => new URL("/auth/callback", SITE_URL).toString();

router.post("/auth/google", (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) {
    return go(res, "/login", "error", "Google sign-in is not configured yet");
  }
  const state = randomUUID();
  const nonce = randomUUID();
  res.cookie(OAUTH_COOKIE, JSON.stringify({ state, nonce }), {
    httpOnly: true, secure: IS_PROD, sameSite: "lax", path: "/auth", maxAge: 10 * 60 * 1000,
  });
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri(), response_type: "code",
    scope: "openid email profile", state, nonce, prompt: "select_account",
  }).toString();
  res.redirect(url.toString());
});

router.get("/auth/callback", wrap(async (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return go(res, "/login", "error", "Google sign-in is not configured yet");

  const code = qs(req.query.code);
  const state = qs(req.query.state);
  if (!code || !state) return go(res, "/login", "error", "Google sign-in was cancelled or failed");

  let saved = {};
  try { saved = JSON.parse(req.cookies?.[OAUTH_COOKIE] || "{}"); } catch { saved = {}; }
  res.clearCookie(OAUTH_COOKIE, { path: "/auth" });
  if (!saved.state || saved.state !== state || !saved.nonce) {
    return go(res, "/login", "error", "Google sign-in session expired. Please try again");
  }

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: clientId, client_secret: clientSecret,
        redirect_uri: redirectUri(), grant_type: "authorization_code",
      }),
    });
    if (!tokenResponse.ok) throw new Error(`Token exchange failed (${tokenResponse.status})`);
    const tokens = await tokenResponse.json();
    if (!tokens.id_token) throw new Error("No id_token returned");

    const { payload } = await jwtVerify(tokens.id_token, GOOGLE_JWKS, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: clientId,
    });
    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
    if (payload.nonce !== saved.nonce || payload.email_verified !== true || !email) {
      return go(res, "/login", "error", "Could not verify your Google account");
    }
    const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 100) : "";

    const [rows] = await pool.execute("SELECT id, status, display_name FROM users WHERE email = ? LIMIT 1", [email]);
    let userId;
    if (rows[0]) {
      if (rows[0].status !== "active") return go(res, "/login", "error", "This account is not active");
      userId = rows[0].id;
      if (!rows[0].display_name && name) {
        await pool.execute("UPDATE users SET display_name = ? WHERE id = ?", [name, userId]);
      }
    } else {
      userId = randomUUID();
      await pool.execute(
        `INSERT INTO users (id, email, password_hash, display_name, phone_public, role, status)
         VALUES (?, ?, NULL, ?, 0, 'buyer', 'active')`,
        [userId, email, name || email.split("@")[0]]
      );
    }
    await createSession(res, userId);
  } catch (error) {
    console.error("GOOGLE CALLBACK ERROR:", error);
    return go(res, "/login", "error", "Could not complete Google sign-in");
  }
  res.redirect("/dashboard");
}));

export default router;
