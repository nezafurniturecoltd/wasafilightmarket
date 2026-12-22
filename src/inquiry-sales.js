import { randomUUID } from "node:crypto";
import { insertNotification, notifyAdministrators } from "./notifications.js";
import { insertCommissionFee } from "./commission-fees.js";

export async function completeInquirySale(connection, {
  inquiryId,
  commissionerId,
  commissionerName,
  amount,
}) {
  await connection.beginTransaction();
  try {
    const [inquiries] = await connection.execute(
      `SELECT i.id, i.status AS inquiry_status, i.buyer_id,
              p.id AS product_id, p.title, p.currency, p.status AS product_status,
              buyer.display_name AS buyer_name, buyer.phone AS buyer_phone, buyer.email AS buyer_email
       FROM product_inquiries i
       JOIN products p ON p.id = i.product_id
       JOIN users buyer ON buyer.id = i.buyer_id
       WHERE i.id = ? AND p.seller_id = ? FOR UPDATE`,
      [inquiryId, commissionerId]
    );
    const inquiry = inquiries[0];
    if (!inquiry || inquiry.inquiry_status !== "contacted" || inquiry.product_status !== "available") {
      await connection.rollback();
      return false;
    }

    const currency = inquiry.currency || "RWF";
    const saleId = randomUUID();
    const buyerContact = inquiry.buyer_phone || inquiry.buyer_email?.slice(0, 100) || "Not provided";
    const formattedAmount = Number(amount).toLocaleString("en-RW", { maximumFractionDigits: 2 });
    await connection.execute(
      `INSERT INTO company_transactions
       (id, member_id, product_id, item_description, counterparty_id, direction,
        counterparty_name, counterparty_contact, amount, currency, note)
       VALUES (?, ?, ?, ?, ?, 'sale', ?, ?, ?, ?, ?)`,
      [
        saleId, commissionerId, inquiry.product_id, inquiry.title, inquiry.buyer_id,
        inquiry.buyer_name || "Customer", buyerContact, amount, currency,
        `Completed from product inquiry ${inquiryId}.`,
      ]
    );
    await insertCommissionFee(connection, {
      saleTransactionId: saleId,
      commissionerId,
      saleAmount: amount,
      currency,
    });
    const [productUpdate] = await connection.execute(
      "UPDATE products SET status = 'sold' WHERE id = ? AND seller_id = ? AND status = 'available'",
      [inquiry.product_id, commissionerId]
    );
    if (productUpdate.affectedRows !== 1) {
      throw new Error("Inquiry sale could not mark its product as sold.");
    }
    const [inquiryUpdate] = await connection.execute(
      "UPDATE product_inquiries SET status = 'closed' WHERE id = ? AND status = 'contacted'",
      [inquiryId]
    );
    if (inquiryUpdate.affectedRows !== 1) {
      throw new Error("Completed inquiry could not be closed.");
    }
    await connection.execute(
      `UPDATE product_inquiries SET status = 'closed'
       WHERE product_id = ? AND id <> ? AND status IN ('pending', 'contacted')`,
      [inquiry.product_id, inquiryId]
    );
    await insertNotification(connection, {
      userId: inquiry.buyer_id,
      type: "inquiry_sale_completed",
      title: "Your product inquiry was completed",
      message: `${commissionerName || "The commissioner"} marked "${inquiry.title}" as sold. Contact them to arrange payment and collection.`,
      href: `/products/${inquiry.product_id}`,
    });
    await notifyAdministrators(connection, {
      type: "inquiry_sale_recorded",
      title: "Sale recorded from a product inquiry",
      message: `${commissionerName || "A commissioner"} recorded "${inquiry.title}" as sold for ${currency} ${formattedAmount}.`,
      href: "/admin",
    });
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  }
}
