import express from "express";
import cookieParser from "cookie-parser";
import { PORT, IS_PROD } from "./src/config.js";
import pool from "./src/db.js";
import { attachUser } from "./src/auth.js";
import { html } from "./src/html.js";
import { sendPage, notFoundPage } from "./src/layout.js";
import publicRoutes from "./src/routes/public.js";
import authRoutes from "./src/routes/auth.js";
import dashboardRoutes from "./src/routes/dashboard.js";
import notificationRoutes from "./src/routes/notifications.js";
import adminRoutes from "./src/routes/admin.js";
import reportRoutes from "./src/routes/report.js";
import { migrateLegacyUploads } from "./src/storage.js";

if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
  console.error("AUTH_SECRET must be set (at least 32 characters) in .env.local or .env");
  process.exit(1);
}

await migrateLegacyUploads();

const app = express();
app.disable("x-powered-by");

app.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'",
  });
  next();
});

app.use(express.static("public", { maxAge: IS_PROD ? "1h" : 0 }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));
app.use(cookieParser());
app.use(attachUser);
app.use(async (req, _res, next) => {
  if (!req.user) return next();
  try {
    const [rows] = await pool.execute(
      "SELECT COUNT(*) AS unread_count FROM notifications WHERE user_id = ? AND read_at IS NULL",
      [req.user.id]
    );
    req.user.unread_notification_count = Number(rows[0]?.unread_count) || 0;
    next();
  } catch (error) {
    next(error);
  }
});

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, database: "connected" });
  } catch {
    res.status(500).json({ ok: false, database: "unreachable" });
  }
});

app.use(publicRoutes);
app.use(authRoutes);
app.use(dashboardRoutes);
app.use(notificationRoutes);
app.use(adminRoutes);
app.use(reportRoutes);

app.use((req, res) => notFoundPage(req, res));

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, _next) => {
  console.error("UNHANDLED ERROR:", error);
  if (res.headersSent) return;
  sendPage(res, req, {
    title: "Something went wrong",
    status: 500,
    body: html`<div class="container page-top"><h1>Something went wrong</h1><p class="muted">Please try again in a moment.</p><a class="btn" href="/">Return home</a></div>`,
  });
});

app.listen(PORT, () => {
  console.log(`WasaFi Light Market running at http://localhost:${PORT}`);
});
