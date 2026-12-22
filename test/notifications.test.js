import test from "node:test";
import assert from "node:assert/strict";
import { UUID_RE } from "../src/constants.js";
import {
  deleteNotifications,
  insertNotification,
  notifyAdministrators,
  notifyCommissionerRating,
} from "../src/notifications.js";

test("notification insertion uses a generated id and parameterized recipient data", async () => {
  const calls = [];
  const connection = { execute: async (...args) => calls.push(args) };

  await insertNotification(connection, {
    userId: "user-123",
    type: "member_interest",
    title: "A member is interested",
    message: "A member is interested in your product.",
    href: "/dashboard/products",
  });

  assert.equal(calls.length, 1);
  assert.match(calls[0][1][0], UUID_RE);
  assert.deepEqual(calls[0][1].slice(1), [
    "user-123",
    "member_interest",
    "A member is interested",
    "A member is interested in your product.",
    "/dashboard/products",
  ]);
});

test("notification insertion rejects external redirect targets", async () => {
  let called = false;
  const connection = { execute: async () => { called = true; } };

  await assert.rejects(
    insertNotification(connection, {
      userId: "user-123",
      type: "member_interest",
      title: "A member is interested",
      message: "A member is interested in your product.",
      href: "https://example.com",
    }),
    TypeError
  );
  assert.equal(called, false);
});

test("administrator alerts are sent only to active admin recipients", async () => {
  const calls = [];
  const connection = {
    execute: async (sql, params) => {
      calls.push({ sql, params });
      return sql.startsWith("SELECT id FROM users")
        ? [[{ id: "admin-one" }, { id: "admin-two" }]]
        : [{ affectedRows: 1 }];
    },
  };

  await notifyAdministrators(connection, {
    type: "new_report",
    title: "New marketplace report",
    message: "A user submitted a marketplace report.",
    href: "/admin#admin-reports",
  });

  const inserts = calls.filter(({ sql }) => sql.startsWith("INSERT INTO notifications"));
  assert.equal(inserts.length, 2);
  assert.deepEqual(inserts.map(({ params }) => params[1]), ["admin-one", "admin-two"]);
});

test("commissioner rating notifications link to the rated member's profile", async () => {
  const calls = [];
  const connection = { execute: async (...args) => calls.push(args) };
  const memberId = "33333333-3333-4333-8333-333333333333";

  await notifyCommissionerRating(connection, memberId, 5);

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1].slice(1), [
    memberId,
    "member_rating",
    "New rating on your commissioner profile",
    "A client left you a 5-star rating.",
    `/members/${memberId}`,
  ]);
});

test("notification deletion scopes selected IDs to the current user", async () => {
  const calls = [];
  const connection = { execute: async (...args) => calls.push(args) };
  const ids = [
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
  ];

  await deleteNotifications(connection, "user-123", ids);

  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /DELETE FROM notifications WHERE user_id = \? AND id IN \(\?, \?\)/);
  assert.deepEqual(calls[0][1], ["user-123", ...ids]);
});

test("delete-all notification action remains scoped to the current user", async () => {
  const calls = [];
  const connection = { execute: async (...args) => calls.push(args) };

  await deleteNotifications(connection, "user-123", null);

  assert.deepEqual(calls, [[
    "DELETE FROM notifications WHERE user_id = ?",
    ["user-123"],
  ]]);
});

test("notification deletion rejects invalid IDs before querying", async () => {
  let called = false;
  const connection = { execute: async () => { called = true; } };

  await assert.rejects(deleteNotifications(connection, "user-123", ["not-a-uuid"]), TypeError);
  assert.equal(called, false);
});
