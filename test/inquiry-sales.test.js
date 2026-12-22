import test from "node:test";
import assert from "node:assert/strict";
import { completeInquirySale } from "../src/inquiry-sales.js";

const inquiry = {
  id: "11111111-1111-4111-8111-111111111111",
  inquiry_status: "contacted",
  buyer_id: "22222222-2222-4222-8222-222222222222",
  product_id: "33333333-3333-4333-8333-333333333333",
  title: "Phone",
  currency: "RWF",
  product_status: "available",
  buyer_name: "Customer One",
  buyer_phone: "+250788123456",
  buyer_email: "customer@example.test",
};

function fakeConnection({ inquiryRow = inquiry, productAffectedRows = 1 } = {}) {
  const calls = [];
  return {
    calls,
    async beginTransaction() {
      calls.push({ type: "begin" });
    },
    async commit() {
      calls.push({ type: "commit" });
    },
    async rollback() {
      calls.push({ type: "rollback" });
    },
    async execute(sql, params) {
      calls.push({ type: "execute", sql, params });
      if (sql.includes("FROM product_inquiries i")) return [[inquiryRow], []];
      if (sql.includes("FROM users WHERE role = 'admin'")) {
        return [[{ id: "44444444-4444-4444-8444-444444444444" }], []];
      }
      if (sql.startsWith("UPDATE products SET status = 'sold'")) {
        return [{ affectedRows: productAffectedRows }, []];
      }
      if (sql.startsWith("UPDATE product_inquiries SET status = 'closed' WHERE id =")) {
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 1 }, []];
    },
  };
}

test("completing an accepted inquiry records a sale, closes the listing, and notifies buyer and admins", async () => {
  const connection = fakeConnection();
  const completed = await completeInquirySale(connection, {
    inquiryId: inquiry.id,
    commissionerId: "55555555-5555-4555-8555-555555555555",
    commissionerName: "Commissioner One",
    amount: 125000,
  });

  assert.equal(completed, true);
  assert.ok(connection.calls.some((call) =>
    call.type === "execute" && call.sql.includes("INSERT INTO company_transactions") &&
    call.sql.includes("'sale'") && call.params[7] === 125000 && call.params[8] === "RWF"
  ));
  assert.ok(connection.calls.some((call) =>
    call.type === "execute" && call.sql.startsWith("UPDATE products SET status = 'sold'")
  ));
  const notifications = connection.calls.filter((call) =>
    call.type === "execute" && call.sql.startsWith("INSERT INTO notifications")
  );
  assert.equal(notifications.length, 2);
  assert.ok(notifications.some((call) => call.params[1] === inquiry.buyer_id));
  assert.ok(notifications.some((call) => call.params[2] === "inquiry_sale_recorded"));
  assert.ok(connection.calls.some((call) => call.type === "commit"));
});

test("an inquiry that is not accepted or a product that is unavailable cannot be recorded as a sale", async (t) => {
  for (const inquiryRow of [
    { ...inquiry, inquiry_status: "pending" },
    { ...inquiry, product_status: "sold" },
  ]) {
    await t.test(inquiryRow.inquiry_status === "pending" ? "pending inquiry" : "sold listing", async () => {
      const connection = fakeConnection({ inquiryRow });
      const completed = await completeInquirySale(connection, {
        inquiryId: inquiry.id,
        commissionerId: "55555555-5555-4555-8555-555555555555",
        commissionerName: "Commissioner One",
        amount: 125000,
      });

      assert.equal(completed, false);
      assert.ok(connection.calls.some((call) => call.type === "rollback"));
      assert.equal(connection.calls.some((call) =>
        call.type === "execute" && call.sql.includes("INSERT INTO company_transactions")
      ), false);
    });
  }
});

test("a failed product status update rolls the sale transaction back", async () => {
  const connection = fakeConnection({ productAffectedRows: 0 });

  await assert.rejects(completeInquirySale(connection, {
    inquiryId: inquiry.id,
    commissionerId: "55555555-5555-4555-8555-555555555555",
    commissionerName: "Commissioner One",
    amount: 125000,
  }), /could not mark its product as sold/);

  assert.ok(connection.calls.some((call) => call.type === "rollback"));
  assert.equal(connection.calls.some((call) => call.type === "commit"), false);
});
