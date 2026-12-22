import { Router } from "express";
import pool from "../db.js";
import { html } from "../html.js";
import { sendPage } from "../layout.js";
import { requireUser } from "../auth.js";
import { UUID_RE } from "../constants.js";
import { notifyAdministrators } from "../notifications.js";

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const qs = (v) => (typeof v === "string" ? v : "");
const REASONS = ["suspected_scam", "misleading_information", "ownership_concern", "inappropriate_content", "other"];
const back = (res, key, msg) => res.redirect(`/report?${key}=${encodeURIComponent(msg)}`);

router.get("/report", requireUser, (req, res) => {
  const productId = UUID_RE.test(qs(req.query.product)) ? qs(req.query.product) : "";
  sendPage(res, req, {
    title: "Report a problem",
    body: html`<div class="container page-top"><form action="/report" method="post" class="form-card"><h1>Report a problem</h1><p class="muted">Help us review suspicious listings or account activity.</p>
${qs(req.query.message) ? html`<div class="notice">${qs(req.query.message)}</div>` : ""}
${qs(req.query.error) ? html`<div class="form-error" role="alert">${qs(req.query.error)}</div>` : ""}
<div class="field"><label>Product ID (if applicable)</label><input name="product_id" value="${productId}"></div>
<div class="field"><label>Reason</label><select name="reason"><option value="suspected_scam">Suspected scam</option><option value="misleading_information">Misleading information</option><option value="ownership_concern">Ownership concern</option><option value="inappropriate_content">Inappropriate content</option><option value="other">Other</option></select></div>
<div class="field"><label>Explain the problem</label><textarea name="description" required minlength="10"></textarea></div>
<button class="btn">Submit report</button></form></div>`,
  });
});

router.post("/report", requireUser, wrap(async (req, res) => {
  const productId = qs(req.body.product_id).trim();
  const reason = qs(req.body.reason);
  const description = qs(req.body.description).trim();
  if (!REASONS.includes(reason) || description.length < 10 || description.length > 5000) {
    return back(res, "error", "Please check the report details");
  }

  let sellerId = null;
  let validProduct = null;
  if (productId) {
    if (!UUID_RE.test(productId)) return back(res, "error", "Product ID is not valid");
    const [rows] = await pool.execute("SELECT id, seller_id FROM products WHERE id = ? LIMIT 1", [productId]);
    if (!rows.length) return back(res, "error", "Product ID was not found");
    validProduct = rows[0].id;
    sellerId = rows[0].seller_id;
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      "INSERT INTO reports (id, reporter_id, product_id, seller_id, reason, description, status) VALUES (UUID(), ?, ?, ?, ?, ?, 'open')",
      [req.user.id, validProduct, sellerId, reason, description]
    );
    await notifyAdministrators(connection, {
      type: "new_report",
      title: "New marketplace report",
      message: validProduct
        ? `A user submitted a report about listing ${validProduct}.`
        : "A user submitted a marketplace report.",
      href: "/admin#admin-reports",
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => {});
    console.error("REPORT ERROR:", error);
    return back(res, "error", "Could not submit report");
  } finally {
    connection.release();
  }
  back(res, "message", "Report submitted. Thank you");
}));

export default router;
