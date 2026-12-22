import test from "node:test";
import assert from "node:assert/strict";
import { calculateCommissionFee, insertCommissionFee } from "../src/commission-fees.js";

test("commission fee tiers are inclusive, continuous, and use the accepted RWF schedule", () => {
  const tiers = [
    [1, 500],
    [10_000, 500],
    [10_000.01, 1_000],
    [100_000, 1_000],
    [100_000.01, 2_000],
    [500_000, 2_000],
    [500_000.01, 5_000],
    [1_000_000, 5_000],
    [1_000_000.01, 15_000],
    [10_000_000, 15_000],
    [10_000_000.01, 30_000],
  ];

  for (const [amount, expectedFee] of tiers) {
    assert.equal(calculateCommissionFee(amount), expectedFee, `RWF ${amount}`);
  }
});

test("commission fee calculation rejects invalid amounts and unsupported currencies", () => {
  assert.throws(() => calculateCommissionFee(0), /positive number/);
  assert.throws(() => calculateCommissionFee(Number.NaN), /positive number/);
  assert.throws(() => calculateCommissionFee(50, "USD"), /RWF only/);
});

test("recording a sale fee creates a due company fee linked to that sale", async () => {
  let inserted;
  const connection = {
    async execute(sql, params) {
      inserted = { sql, params };
      return [{ affectedRows: 1 }, []];
    },
  };
  const feeId = await insertCommissionFee(connection, {
    saleTransactionId: "11111111-1111-4111-8111-111111111111",
    commissionerId: "22222222-2222-4222-8222-222222222222",
    saleAmount: 100_000,
  });

  assert.match(inserted.sql, /INSERT INTO commission_fees/);
  assert.deepEqual(inserted.params.slice(1), [
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
    100_000,
    1_000,
    "RWF",
  ]);
  assert.ok(feeId);
});
