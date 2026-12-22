import { randomUUID } from "node:crypto";
import { UUID_RE } from "./constants.js";

export async function insertNotification(connection, { userId, type, title, message, href }) {
  if (!userId || !type || type.length > 50 || !title || title.length > 180 ||
      !message || message.length > 500 || !href || href.length > 500 ||
      !href.startsWith("/") || href.startsWith("//")) {
    throw new TypeError("Notification details are invalid.");
  }
  await connection.execute(
    `INSERT INTO notifications (id, user_id, type, title, message, href)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [randomUUID(), userId, type, title, message, href]
  );
}

export async function notifyAdministrators(connection, notification) {
  const [admins] = await connection.execute(
    "SELECT id FROM users WHERE role = 'admin' AND status = 'active'"
  );
  for (const admin of admins) {
    await insertNotification(connection, { ...notification, userId: admin.id });
  }
}

export async function notifyCommissionerRating(connection, memberId, rating) {
  if (!UUID_RE.test(memberId) || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new TypeError("Commissioner rating notification is invalid.");
  }
  await insertNotification(connection, {
    userId: memberId,
    type: "member_rating",
    title: "New rating on your commissioner profile",
    message: `A client left you a ${rating}-star rating.`,
    href: `/members/${memberId}`,
  });
}

export async function deleteNotifications(connection, userId, notificationIds) {
  if (typeof userId !== "string" || !userId) {
    throw new TypeError("Notification recipient is required.");
  }
  if (notificationIds === null) {
    await connection.execute("DELETE FROM notifications WHERE user_id = ?", [userId]);
    return;
  }
  if (!Array.isArray(notificationIds) || notificationIds.length < 1 ||
      notificationIds.length > 100 || notificationIds.some((id) => !UUID_RE.test(id))) {
    throw new TypeError("Notification IDs are invalid.");
  }
  const placeholders = notificationIds.map(() => "?").join(", ");
  await connection.execute(
    `DELETE FROM notifications WHERE user_id = ? AND id IN (${placeholders})`,
    [userId, ...notificationIds]
  );
}
