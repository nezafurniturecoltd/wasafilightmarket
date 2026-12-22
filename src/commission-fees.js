import { randomUUID } from "node:crypto";

export function calculateCommissionFee(amount, currency = "RWF") {
  const saleAmount = Number(amount);
  if (!Number.isFinite(saleAmount) || saleAmount <= 0) {
    throw new TypeError("Sale amount must be a positive number.");
  }
  if (currency !== "RWF") {
    throw new TypeError("Commission fees are currently calculated in RWF only.");
  }
  if (saleAmount < 1) return 0;
  if (saleAmount <= 10_000) return 500;
  if (saleAmount <= 100_000) return 1_000;
  if (saleAmount <= 500_000) return 2_000;
  if (saleAmount <= 1_000_000) return 5_000;
  if (saleAmount <= 10_000_000) return 15_000;
  return 30_000;
}

export async function insertCommissionFee(connection, {
  saleTransactionId,
  commissionerId,
  saleAmount,
  currency = "RWF",
}) {
  const feeAmount = calculateCommissionFee(saleAmount, currency);
  if (feeAmount === 0) return null;
  const feeId = randomUUID();
  await connection.execute(
    `INSERT INTO commission_fees
     (id, sale_transaction_id, commissioner_id, sale_amount, fee_amount, currency)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [feeId, saleTransactionId, commissionerId, saleAmount, feeAmount, currency]
  );
  return feeId;
}
