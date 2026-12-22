import { Router } from "express";
import pool from "../db.js";
import { html } from "../html.js";
import { sendPage } from "../layout.js";
import { requireUser } from "../auth.js";
import { UUID_RE } from "../constants.js";
import { deleteNotifications } from "../notifications.js";

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const qs = (value) => (typeof value === "string" ? value : "");

function localHref(href) {
  return typeof href === "string" && href.startsWith("/") && !href.startsWith("//")
    ? href
    : "/notifications";
}

router.get("/notifications", requireUser, wrap(async (req, res) => {
  const [notifications] = await pool.execute(
    `SELECT id, type, title, message, href, read_at, created_at
     FROM notifications WHERE user_id = ?
     ORDER BY created_at DESC LIMIT 100`,
    [req.user.id]
  );
  const unreadCount = Number(req.user.unread_notification_count) || 0;
  sendPage(res, req, {
    title: "Notifications",
    body: html`<main class="container page-top notifications-page">
<div class="page-heading-row"><div><span class="eyebrow">YOUR ACCOUNT</span><h1>Notifications</h1><p class="muted">${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}</p></div>
${unreadCount ? html`<form action="/notifications/read-all" method="post"><button class="btn secondary">Mark all as read</button></form>` : ""}</div>
${qs(req.query.message) === "deleted" ? html`<div class="notice" role="status">Selected notifications deleted.</div>` : ""}
${qs(req.query.message) === "deleted_all" ? html`<div class="notice" role="status">All notifications deleted.</div>` : ""}
${qs(req.query.error) === "select_notifications" ? html`<div class="form-error" role="alert">Select one or more notifications to delete.</div>` : ""}
${notifications.length ? html`<div class="notification-toolbar">
<label class="notification-select-all"><input type="checkbox" data-notification-select-all> Select all notifications</label>
<form id="notification-delete-form" action="/notifications/delete" method="post" data-delete-notifications>
<input type="hidden" name="delete_all" value="1" data-delete-all disabled>
<button class="btn profile-delete-button" type="submit" data-delete-notifications-submit>Delete selected</button></form>
</div>` : ""}
<div class="notification-list">${notifications.length ? notifications.map((notification) => html`<article class="notification-card ${notification.read_at ? "is-read" : "is-unread"}">
<label class="notification-select"><input type="checkbox" form="notification-delete-form" name="notification_ids" value="${notification.id}" aria-label="Select notification: ${notification.title}" data-notification-select></label>
<div class="notification-card-copy"><div class="notification-card-heading"><h2>${notification.title}</h2>${notification.read_at ? "" : html`<span class="notification-unread-label">NEW</span>`}</div>
<p>${notification.message}</p><time datetime="${new Date(notification.created_at).toISOString()}">${new Date(notification.created_at).toLocaleString("en-RW")}</time></div>
${notification.read_at
  ? html`<a class="btn secondary" href="${localHref(notification.href)}">Open</a>`
  : html`<form action="/notifications/${notification.id}/read" method="post"><button class="btn">Open</button></form>`}
</article>`) : html`<div class="panel"><p class="muted">You don't have any notifications yet.</p></div>`}</div>
</main>`,
  });
}));

router.post("/notifications/read-all", requireUser, wrap(async (req, res) => {
  await pool.execute(
    "UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL",
    [req.user.id]
  );
  res.redirect("/notifications");
}));

router.post("/notifications/delete", requireUser, wrap(async (req, res) => {
  if (req.body.delete_all === "1") {
    await deleteNotifications(pool, req.user.id, null);
    return res.redirect("/notifications?message=deleted_all");
  }
  const submittedIds = Array.isArray(req.body.notification_ids)
    ? req.body.notification_ids
    : [req.body.notification_ids];
  if (submittedIds.some((id) => typeof id !== "string" || !UUID_RE.test(id))) {
    return res.redirect("/notifications?error=select_notifications");
  }
  const notificationIds = [...new Set(submittedIds)];
  if (!notificationIds.length || notificationIds.length > 100) {
    return res.redirect("/notifications?error=select_notifications");
  }
  await deleteNotifications(pool, req.user.id, notificationIds);
  res.redirect("/notifications?message=deleted");
}));

router.post("/notifications/:id/read", requireUser, wrap(async (req, res) => {
  const notificationId = req.params.id;
  if (!UUID_RE.test(notificationId)) return res.redirect("/notifications");
  const [rows] = await pool.execute(
    "SELECT href FROM notifications WHERE id = ? AND user_id = ? LIMIT 1",
    [notificationId, req.user.id]
  );
  if (!rows.length) return res.redirect("/notifications");
  await pool.execute(
    "UPDATE notifications SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP) WHERE id = ? AND user_id = ?",
    [notificationId, req.user.id]
  );
  res.redirect(localHref(rows[0].href));
}));

export default router;
