import { Router } from "express";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import bcrypt from "bcryptjs";
import { strToU8, zipSync } from "fflate";
import pool, { callProcResult, isDuplicateEntry } from "../db.js";
import { html } from "../html.js";
import { sendPage, notFoundPage } from "../layout.js";
import { requireAdmin } from "../auth.js";
import { UUID_RE } from "../constants.js";
import { MIME_BY_EXT, PRIVATE_ROOT, PUBLIC_MEDIA_ROOT, deleteFile, resolveInside } from "../storage.js";
import { insertNotification } from "../notifications.js";
import { isStrongPassword } from "../passwords.js";
import { calculateCommissionFee, insertCommissionFee } from "../commission-fees.js";

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const qs = (v) => (typeof v === "string" ? v : "");
const isISODate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const sectionByResult = {
  employee_added: "admin-team",
  employee_updated: "admin-team",
  employee_exists: "admin-team",
  employee_save_failed: "admin-team",
  invalid_employee: "admin-team",
  approved: "admin-applications",
  rejected: "admin-applications",
  invalid_review: "admin-applications",
  review_failed: "admin-applications",
  application_not_pending: "admin-applications",
  employee_not_active: "admin-applications",
  account_not_eligible: "admin-applications",
  member_added: "admin-members",
  invalid_member: "admin-members",
  member_name_mismatch: "admin-members",
  member_exists: "admin-members",
  member_create_failed: "admin-members",
  custom_notification_sent: "admin-members",
  custom_notification_invalid: "admin-members",
  custom_notification_recipient_invalid: "admin-members",
  custom_notification_no_recipients: "admin-members",
  product_rejected: "admin-client-products",
  product_not_pending: "admin-client-products",
  product_update_failed: "admin-client-products",
  invalid_report: "admin-reports",
  report_updated: "admin-reports",
  expense_recorded: "admin-expenses",
  invalid_expense: "admin-expenses",
  expense_updated: "admin-expenses",
  expense_update_failed: "admin-expenses",
  expense_delete_failed: "admin-expenses",
  expense_deleted: "admin-expenses",
  expense_delete_failed: "admin-expenses",
  transaction_updated: "admin-transactions",
  transaction_deleted: "admin-transactions",
  transaction_delete_blocked: "admin-transactions",
  transaction_edit_locked: "admin-transactions",
  transaction_delete_blocked: "admin-transactions",
  invalid_transaction_edit: "admin-transactions",
  employee_deleted: "admin-team",
  fee_approved: "admin-fees",
  fee_rejected: "admin-fees",
  fee_unavailable: "admin-fees",
  invalid_fee_review: "admin-fees",
};
const sectionIds = new Set([
  "admin-team", "admin-members", "admin-applications", "admin-client-products",
  "admin-finance", "admin-transactions", "admin-expenses", "admin-fees", "admin-reports",
]);
const to = (res, key, value, section = sectionByResult[value]) => {
  const sectionParam = sectionIds.has(section) ? `&section=${section}` : "";
  res.redirect(`/admin?${key}=${encodeURIComponent(value)}${sectionParam}`);
};
const xmlEscape = (value) => String(value ?? "")
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
  .replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  })[c]);

export function createExcelWorkbook(sheets) {
  const columnName = (number) => {
    let name = "";
    while (number > 0) {
      const remainder = (number - 1) % 26;
      name = String.fromCharCode(65 + remainder) + name;
      number = Math.floor((number - 1) / 26);
    }
    return name;
  };
  const worksheetXml = (rows) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
${rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, colIndex) => {
    const ref = `${columnName(colIndex + 1)}${rowIndex + 1}`;
    if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`;
    const text = value instanceof Date ? value.toISOString() : String(value ?? "");
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
  }).join("")}</row>`).join("")}
</sheetData></worksheet>`;
  const files = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}
</Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>
${sheets.map((sheet, i) => `<sheet name="${xmlEscape(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}
</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}
<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
    "xl/styles.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="1"><fill><patternFill patternType="none"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`),
  };
  sheets.forEach((sheet, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(worksheetXml(sheet.rows)); });
  return zipSync(files);
}

export function calculateIncomeStatement(revenue, costOfGoods, expenses, companyFeeIncome = 0) {
  const salesRevenue = Number(revenue);
  const goodsCost = Number(costOfGoods);
  const expenseTotal = Number(expenses);
  const feeIncome = Number(companyFeeIncome);
  return {
    revenue: salesRevenue,
    costOfGoods: goodsCost,
    grossProfit: salesRevenue - goodsCost,
    expenses: expenseTotal,
    companyFeeIncome: feeIncome,
    netIncome: salesRevenue + feeIncome - goodsCost - expenseTotal,
  };
}

async function loadBusinessReport() {
  const [totals] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN direction = 'sale' THEN amount ELSE 0 END), 0) AS revenue,
       SUM(direction = 'sale') AS sale_count,
       SUM(direction = 'purchase') AS purchase_count
     FROM company_transactions`
  );
  const [costRows] = await pool.execute(
    `SELECT COALESCE(SUM(p.amount), 0) AS cost_of_goods
     FROM company_transactions s
     JOIN company_transactions p ON p.id = s.purchase_transaction_id
     WHERE s.direction = 'sale'`
  );
  const [expenseRows] = await pool.execute(
    "SELECT COALESCE(SUM(amount), 0) AS expenses, COUNT(*) AS expense_count FROM business_expenses"
  );
  const [feeTotals] = await pool.execute(
    `SELECT COALESCE(SUM(CASE WHEN status = 'approved' THEN fee_amount ELSE 0 END), 0) AS approved_fee_income,
            SUM(status = 'submitted') AS submitted_fee_count
     FROM commission_fees`
  );
  const [transactions] = await pool.execute(
    `SELECT t.id, t.member_id, t.direction, t.counterparty_name, t.counterparty_contact, t.amount, t.currency,
            t.occurred_at, t.note,
            t.purchase_transaction_id,
            COALESCE(p.title, t.item_description, 'Offline transaction') AS title,
            COALESCE(sp.nickname, sr.registered_name, u.display_name) AS member_name,
            COALESCE(cost.amount, 0) AS purchase_cost
     FROM company_transactions t
     JOIN users u ON u.id = t.member_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     LEFT JOIN products p ON p.id = t.product_id
     LEFT JOIN company_transactions cost ON cost.id = t.purchase_transaction_id
     ORDER BY t.occurred_at DESC LIMIT 500`
  );
  const [expenses] = await pool.execute(
    `SELECT e.id, e.description, e.amount, e.currency, e.expense_date,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'Company') AS member_name
     FROM business_expenses e
     LEFT JOIN users u ON u.id = e.member_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     ORDER BY e.expense_date DESC`
  );
  const [expenseComments] = await pool.execute(
    `SELECT c.expense_id, c.comment, c.created_at,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'Commissioner') AS member_name
     FROM business_expense_comments c
     JOIN users u ON u.id = c.member_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     ORDER BY c.created_at ASC LIMIT 1000`
  );
  const [expenseIdeas] = await pool.execute(
    `SELECT i.idea, i.created_at,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'Commissioner') AS member_name
     FROM business_expense_ideas i
     JOIN users u ON u.id = i.member_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     ORDER BY i.created_at DESC LIMIT 200`
  );
  const [commissionFees] = await pool.execute(
    `SELECT f.id, f.sale_amount, f.fee_amount, f.currency, f.status, f.payment_reference,
            f.admin_note, f.created_at, f.submitted_at,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'Commissioner') AS commissioner_name,
            COALESCE(p.title, t.item_description, 'Commissioner sale') AS sale_description
     FROM commission_fees f
     JOIN company_transactions t ON t.id = f.sale_transaction_id
     JOIN users u ON u.id = f.commissioner_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     LEFT JOIN products p ON p.id = t.product_id
     ORDER BY f.created_at DESC LIMIT 500`
  );
  const statement = calculateIncomeStatement(
    totals[0]?.revenue || 0,
    costRows[0]?.cost_of_goods || 0,
    expenseRows[0]?.expenses || 0,
    feeTotals[0]?.approved_fee_income || 0
  );
  return {
    totals: {
      ...statement,
      saleCount: Number(totals[0]?.sale_count || 0),
      purchaseCount: Number(totals[0]?.purchase_count || 0),
      expenseCount: Number(expenseRows[0]?.expense_count || 0),
      submittedFeeCount: Number(feeTotals[0]?.submitted_fee_count || 0),
    },
    transactions,
    expenses,
    expenseComments,
    expenseIdeas,
    commissionFees,
  };
}

const reviewMessages = {
  review_failed: "The review could not be saved. Check the database function and try again.",
  product_not_pending: "This client listing is no longer available for moderation.",
  product_update_failed: "The product decision could not be saved.",
  application_not_pending: "This application is no longer pending.",
  employee_not_active: "The employee record is not active. The application was not approved.",
  account_not_eligible: "The applicant account is not eligible for commissioner approval.",
  invalid_review: "The review details are invalid.",
  invalid_employee: "Check the employee ID, name and phone details.",
  employee_exists: "That employee ID is already registered.",
  employee_save_failed: "Employee details could not be saved.",
  invalid_member: "Check the employee ID, name, email, phone and password.",
  member_name_mismatch: "That employee ID is already registered with a different name.",
  member_exists: "A commissioner account already exists for that employee ID or email.",
  member_create_failed: "The commissioner account could not be created.",
  custom_notification_invalid: "Enter a title and message, then choose a notification recipient.",
  custom_notification_recipient_invalid: "Choose an active, verified commissioner.",
  custom_notification_no_recipients: "There are no active, verified commissioners to notify.",
  invalid_report: "The report update details are invalid.",
  invalid_expense: "Check the expense description, amount and date.",
  expense_update_failed: "That expense could not be found or updated.",
  expense_delete_failed: "That expense could not be found or deleted.",
  invalid_transaction_edit: "Check the transaction amount, date and note.",
  transaction_edit_locked: "This sale has a submitted or approved fee payment, so its amount is locked to protect the fee ledger.",
  transaction_delete_blocked: "This ledger entry is linked to an active fee payment or a sale cost. Resolve the linked record before deleting it.",
  invalid_fee_review: "Add a note when rejecting a fee payment.",
  fee_unavailable: "That payment is no longer waiting for review.",
};
const notices = {
  employee_added: "Employee registered successfully.",
  employee_updated: "Employee status updated successfully.",
  employee_deleted: "Employee record deleted. Any linked commissioner account was deactivated; accounting history was retained.",
  approved: "Commissioner application approved.",
  rejected: "Commissioner application rejected.",
  product_rejected: "Product rejected.",
  member_added: "Verified commissioner account created.",
  custom_notification_sent: "Custom notification sent successfully.",
  report_updated: "Report status updated.",
  expense_recorded: "Business expense recorded.",
  expense_updated: "Business expense updated; income statement totals refreshed.",
  expense_deleted: "Business expense deleted; income statement totals refreshed.",
  transaction_updated: "Company transaction updated; income statement totals refreshed.",
  transaction_deleted: "Ledger entry deleted; income statement totals refreshed.",
  fee_approved: "Commissioner fee payment approved.",
  fee_rejected: "Payment submission rejected; the commissioner can update it.",
};

// ---------- Console ----------
router.get("/admin", requireAdmin, wrap(async (req, res) => {
  const errorKey = qs(req.query.error);
  const messageKey = qs(req.query.message);
  const notice = notices[messageKey] ?? "";
  const errorMessage = reviewMessages[errorKey] ?? (errorKey ? "An operation failed. Please check the details and try again." : "");
  const requestedSection = qs(req.query.section);
  const activeSection = sectionIds.has(requestedSection)
    ? requestedSection
    : sectionByResult[errorKey || messageKey] || "";

  const [appRows] = await pool.execute(
    `SELECT sp.user_id, sp.employee_registry_id, sp.profile_image_path,
            u.email, u.display_name, u.phone
     FROM seller_profiles sp JOIN users u ON u.id = sp.user_id
     WHERE sp.verification_status = 'pending' ORDER BY sp.created_at ASC`
  );
  const [employees] = await pool.execute(
    "SELECT employee_id, registered_name, phone, company_status FROM seller_registry ORDER BY created_at DESC"
  );
  const [pendingProducts] = await pool.execute(
    `SELECT p.id, p.title, p.price, p.location, u.display_name, u.phone, u.email
     FROM products p JOIN users u ON u.id = p.seller_id
     WHERE p.status = 'pending_approval' AND u.role = 'buyer'
     ORDER BY p.created_at ASC`
  );
  const [members] = await pool.execute(
    `SELECT u.id, u.email, u.status AS account_status, sr.employee_id, sr.registered_name,
            sr.company_status, sp.nickname
     FROM users u
     JOIN seller_profiles sp ON sp.user_id = u.id AND sp.verification_status = 'verified'
     JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     WHERE u.role = 'seller' ORDER BY sr.registered_name`
  );
  const [openReports] = await pool.execute(
    `SELECT r.id, r.description, r.created_at, r.status, p.id AS product_id, p.title, p.status AS product_status,
            u.display_name AS reporter_name
     FROM reports r
     LEFT JOIN products p ON p.id = r.product_id
     JOIN users u ON u.id = r.reporter_id
     WHERE r.status IN ('open', 'reviewing') ORDER BY r.created_at DESC LIMIT 100`
  );
  const businessReport = await loadBusinessReport();

  const employeeRows = employees.length
    ? employees.map((e) => html`<div class="employee-row">
<form action="/admin/employee/edit" method="post" class="employee-edit-form">
<input type="hidden" name="employee_id" value="${e.employee_id}">
<label class="sr-only" for="name-${e.employee_id}">Employee name</label>
<input id="name-${e.employee_id}" name="registered_name" value="${e.registered_name}" required maxlength="150">
<label class="sr-only" for="phone-${e.employee_id}">Employee phone</label>
<input id="phone-${e.employee_id}" name="phone" value="${e.phone ?? ""}" maxlength="40" placeholder="Phone (optional)">
<button class="btn secondary" type="submit">Update details</button></form>
<form action="/admin/employee/status" method="post" class="employee-status-form">
<input type="hidden" name="employee_id" value="${e.employee_id}"><input type="hidden" name="admin_section" value="admin-team">
<label class="sr-only" for="status-${e.employee_id}">Status for ${e.employee_id}</label>
<select id="status-${e.employee_id}" name="company_status">
${["active", "inactive", "suspended"].map((s) => html`<option value="${s}" ${e.company_status === s ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`)}
</select><button class="btn secondary" type="submit">Save</button></form>
<form action="/admin/employee/delete" method="post" class="employee-delete-form" data-confirm="Delete this employee record? Any linked commissioner account will be deactivated and historical transactions will remain in reports.">
<input type="hidden" name="employee_id" value="${e.employee_id}"><button class="btn admin-danger-button" type="submit">Delete employee</button></form></div>`)
    : html`<p class="muted">No employees registered yet.</p>`;

  const memberRows = members.length
    ? members.map((m) => html`<div class="employee-row"><div>
<strong>${m.nickname || m.registered_name}</strong><span>${m.registered_name} · ID ${m.employee_id} · ${m.email}</span>
<span>Company status: ${m.company_status} · Account: ${m.account_status}</span></div>
<form action="/admin/employee/status" method="post" class="employee-status-form">
<input type="hidden" name="employee_id" value="${m.employee_id}"><input type="hidden" name="admin_section" value="admin-members">
<label class="sr-only" for="member-status-${m.id}">Commissioner status for ${m.registered_name}</label>
<select id="member-status-${m.id}" name="company_status">${["active", "inactive", "suspended"].map((s) => html`<option value="${s}" ${m.company_status === s ? "selected" : ""}>${s}</option>`)}</select>
<button class="btn secondary">Save</button></form></div>`)
    : html`<p class="muted">No commissioner accounts have been added.</p>`;
  const notificationRecipients = members.filter(
    (member) => member.account_status === "active" && member.company_status === "active"
  );

  const reportedRows = openReports.length
    ? openReports.map((r) => html`<article class="admin-record admin-report-record"><div class="admin-record-copy">
<strong>${r.product_id ? html`<a href="/products/${r.product_id}">${r.title || "Reported listing"}</a>` : "Account report"}</strong>
<span class="admin-record-meta">Reported by ${r.reporter_name || "User"} · ${new Date(r.created_at).toLocaleString("en-RW")}</span><p>${r.description}</p>
</div><form action="/admin/report/status" method="post" class="admin-record-actions"><input type="hidden" name="report_id" value="${r.id}">
<select name="status"><option value="reviewing" ${r.status === "reviewing" ? "selected" : ""}>Reviewing</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option></select>
${r.product_id ? html`<select name="product_status"><option value="">Keep listing status</option>${r.product_status !== "pending_approval" ? html`<option value="available">Make available</option>` : ""}<option value="suspended">Suspend listing</option><option value="rejected">Remove listing</option></select>` : ""}
<button class="btn secondary">Update report</button></form></article>`)
    : html`<p class="muted">No open reports.</p>`;

  const activeMemberCount = notificationRecipients.length;
  const applications = appRows.length
    ? html`<div class="admin-application-grid">${appRows.map((a) => html`<section class="admin-application-card">
<div class="admin-applicant">
${a.profile_image_path ? html`<img src="/admin/seller-photo/${a.user_id}" alt="Applicant profile" width="88" height="88">` : html`<div class="product-placeholder admin-applicant-placeholder">PHOTO</div>`}
<div class="admin-applicant-copy">
<h3>${a.display_name || "Unnamed applicant"}</h3>
<p>${a.email ?? "Email unavailable"}</p>
<p>Phone: ${a.phone || "Not provided"}</p>
<p>Employee ID: <strong>${a.employee_registry_id}</strong></p>
<span class="status">PENDING REVIEW</span></div></div>
<form action="/admin/seller-review" method="post" class="admin-review-form">
<input type="hidden" name="user_id" value="${a.user_id}">
<div class="field"><label for="notes-${a.user_id}">Review notes (optional)</label><textarea id="notes-${a.user_id}" name="notes" maxlength="2000" placeholder="Record identity and employment checks."></textarea></div>
<div class="admin-action-row">
<button class="btn" type="submit" name="decision" value="approved">Approve commissioner</button>
<button class="btn secondary" type="submit" name="decision" value="rejected">Reject application</button></div></form></section>`)}</div>`
    : html`<div class="empty">There are no pending commissioner applications.</div>`;

  const products = pendingProducts.length
    ? pendingProducts.map((p) => html`<article class="admin-record">
<div class="admin-record-copy">
<strong><a href="/products/${p.id}">${p.title}</a></strong>
<span class="admin-record-meta">RWF ${Number(p.price).toLocaleString("en-RW")} · ${p.location || "Location not provided"}</span>
<span class="admin-record-meta">Client: ${p.display_name || "Client"} · ${p.phone || p.email || "No contact"}</span></div>
<form action="/admin/product-moderate" method="post" class="admin-record-actions">
<input type="hidden" name="product_id" value="${p.id}">
<a class="btn secondary" href="/products/${p.id}">View listing</a>
<button class="btn admin-danger-button" name="decision" value="rejected">Reject</button></form></article>`)
    : html`<p class="muted">No client products are currently open for commissioner deals.</p>`;

  const expenseRows = businessReport.expenses.length
    ? businessReport.expenses.map((expense) => html`<article class="admin-record">
<div class="admin-record-copy"><strong>${expense.description}</strong>
<span class="admin-record-meta">Recorded by ${expense.member_name} · ${new Date(expense.expense_date).toLocaleDateString("en-RW")}</span>
<details class="admin-inline-editor"><summary class="btn secondary">Edit expense</summary><form action="/admin/expenses/${expense.id}/edit" method="post" class="admin-expense-edit-form">
<div class="field"><label for="expense-edit-description-${expense.id}">Description</label><input id="expense-edit-description-${expense.id}" name="description" value="${expense.description}" required maxlength="500"></div>
<div class="field"><label for="expense-edit-amount-${expense.id}">Amount (RWF)</label><input id="expense-edit-amount-${expense.id}" name="amount" type="number" min="0.01" step="0.01" value="${Number(expense.amount)}" required></div>
<div class="field"><label for="expense-edit-date-${expense.id}">Date</label><input id="expense-edit-date-${expense.id}" name="expense_date" type="date" value="${new Date(expense.expense_date).toISOString().slice(0, 10)}" required></div>
<button class="btn secondary" type="submit">Save changes</button></form></details>
<form action="/admin/expenses/${expense.id}/delete" method="post" class="admin-inline-delete-form" data-confirm="Delete this expense permanently? The income statement totals will be recalculated."><button class="btn admin-danger-button" type="submit">Delete expense</button></form>
${businessReport.expenseComments.filter((comment) => comment.expense_id === expense.id).map((comment) => html`<p class="expense-comment-entry"><strong>${comment.member_name}</strong>: ${comment.comment}</p>`)}</div>
<strong class="admin-record-amount">${expense.currency} ${Number(expense.amount).toLocaleString("en-RW")}</strong></article>`)
    : html`<p class="muted">No business expenses recorded.</p>`;
  const feeRows = businessReport.commissionFees.length
    ? businessReport.commissionFees.map((fee) => html`<article class="admin-record commission-fee-admin-row">
<div class="admin-record-copy"><strong>${fee.commissioner_name} · ${fee.sale_description}</strong>
<span class="admin-record-meta">Sale ${fee.currency} ${Number(fee.sale_amount).toLocaleString("en-RW")} · Company fee ${fee.currency} ${Number(fee.fee_amount).toLocaleString("en-RW")} · ${fee.status.replaceAll("_", " ")}</span>
${fee.payment_reference ? html`<span class="admin-record-meta">Payment reference: ${fee.payment_reference}</span>` : ""}
${fee.admin_note ? html`<p class="form-error">Previous review: ${fee.admin_note}</p>` : ""}</div>
${fee.status === "submitted" ? html`<form action="/admin/commission-fees/${fee.id}/review" method="post" class="fee-review-form">
<label class="sr-only" for="fee-note-${fee.id}">Payment review note</label><input id="fee-note-${fee.id}" name="admin_note" maxlength="1000" placeholder="Required if rejecting">
<button class="btn" name="decision" value="approved">Approve payment</button>
<button class="btn secondary" name="decision" value="rejected">Reject payment</button></form>` : ""}</article>`)
    : html`<p class="muted">No commissioner fees have been recorded.</p>`;
  const expenseIdeas = businessReport.expenseIdeas.length
    ? businessReport.expenseIdeas.map((idea) => html`<article class="expense-idea-entry"><strong>${idea.member_name}</strong>
<span>${new Date(idea.created_at).toLocaleString("en-RW")}</span><p>${idea.idea}</p></article>`)
    : html`<p class="muted">No commissioner expense ideas have been shared.</p>`;

  sendPage(res, req, {
    title: "Administrator console",
    body: html`<main class="container page-top admin-console" data-admin-focus-section="${activeSection}">
<section class="admin-hero"><div><span class="eyebrow">WASAFI CONTROL CENTER</span><h1>Administrator console</h1>
<p>Review marketplace activity, manage your company team and monitor business performance.</p></div>
<div class="admin-hero-actions"><a class="btn secondary" href="/notifications">Open notifications</a><a class="btn" href="/admin/reports/export.xlsx">Export reports</a></div></section>
${notice ? html`<div class="notice">${notice}</div>` : ""}
${errorMessage ? html`<div class="notice" role="alert">${errorMessage}</div>` : ""}
<section class="admin-overview" aria-label="Administration overview">
<article class="admin-kpi"><span>Client listings</span><strong>${pendingProducts.length}</strong><small>Open for commissioner deals</small></article>
<article class="admin-kpi"><span>Commissioner applications</span><strong>${appRows.length}</strong><small>Awaiting review</small></article>
<article class="admin-kpi"><span>Active commissioners</span><strong>${activeMemberCount}</strong><small>Verified company accounts</small></article>
<article class="admin-kpi"><span>Open reports</span><strong>${openReports.length}</strong><small>Need administrator attention</small></article></section>
<details id="admin-team" class="admin-section admin-accordion" name="admin-console-sections" data-admin-accordion ${activeSection === "admin-team" ? "open" : ""}>
<summary class="admin-accordion-summary"><div class="admin-section-heading"><div><span class="eyebrow">COMPANY TEAM</span><h2>Employee management</h2><p class="muted">Register authorized WasaFi employees and maintain company records.</p></div><span class="status">${employees.length} REGISTERED</span></div></summary>
<div class="admin-accordion-content">
<form action="/admin/employee/add" method="post" class="employee-form admin-employee-form">
<div class="field"><label for="employee_id">Employee ID</label><input id="employee_id" name="employee_id" required minlength="2" maxlength="100" placeholder="e.g. WASAFI0002"></div>
<div class="field"><label for="registered_name">Employee full name</label><input id="registered_name" name="registered_name" required maxlength="150" placeholder="Full registered name"></div>
<div class="field"><label for="employee_phone">Phone (optional)</label><input id="employee_phone" name="phone" maxlength="40" placeholder="Employee phone"></div>
<button class="btn" type="submit">Register employee</button></form>
<div class="employee-list">${employeeRows}</div></div></details>
<details id="admin-members" class="admin-section admin-accordion" name="admin-console-sections" data-admin-accordion ${activeSection === "admin-members" ? "open" : ""}>
<summary class="admin-accordion-summary"><div class="admin-section-heading"><div><span class="eyebrow">COMMISSIONER ACCOUNTS</span><h2>Commissioner accounts</h2><p class="muted">Create verified commissioner logins and manage access for registered employees.</p></div><span class="status">${activeMemberCount} ACTIVE</span></div></summary>
<div class="admin-accordion-content">
<form action="/admin/member/add" method="post" class="employee-form admin-member-form">
<div class="field"><label for="member_employee_id">Employee ID</label><input id="member_employee_id" name="employee_id" required minlength="2" maxlength="100"></div>
<div class="field"><label for="member_name">Registered name</label><input id="member_name" name="registered_name" required maxlength="150"></div>
<div class="field"><label for="member_email">Login email</label><input id="member_email" name="email" type="email" required maxlength="254"></div>
<div class="field"><label for="member_phone">Contact phone</label><input id="member_phone" name="phone" required maxlength="40"></div>
<div class="field"><label for="member_password">Initial password (12+ characters, mixed case, number and symbol)</label><input id="member_password" name="password" type="password" minlength="12" maxlength="200" required autocomplete="new-password"></div>
<button class="btn">Create verified commissioner account</button></form>
<div class="employee-list">${memberRows}</div>
<div class="admin-notification-box"><div><span class="eyebrow">COMMISSIONER COMMUNICATION</span><h3>Send a custom notification</h3>
<p class="muted">Send an in-app alert to every active, verified commissioner or choose one person.</p></div>
<form action="/admin/notifications/send" method="post" class="admin-notification-form">
<div class="field"><label for="notification_recipient">Recipient</label><select id="notification_recipient" name="recipient" required>
<option value="all">All active, verified commissioners</option>
${notificationRecipients.map((m) => html`<option value="${m.id}">${m.nickname || m.registered_name} · ${m.employee_id}</option>`)}
</select></div>
<div class="field"><label for="notification_title">Title</label><input id="notification_title" name="title" required maxlength="180"></div>
<div class="field"><label for="notification_message">Message</label><textarea id="notification_message" name="message" required maxlength="500"></textarea></div>
<button class="btn">Send notification</button></form></div></div></details>
<details id="admin-applications" class="admin-section admin-accordion" name="admin-console-sections" data-admin-accordion ${activeSection === "admin-applications" ? "open" : ""}>
<summary class="admin-accordion-summary"><div class="admin-section-heading"><div><span class="eyebrow">VERIFICATION</span><h2>Commissioner applications</h2><p class="muted">Verify identity and active employment through an authorized company source before approval.</p></div><span class="status">${appRows.length} TO REVIEW</span></div></summary>
<div class="admin-accordion-content">${applications}</div></details>
<details id="admin-client-products" class="admin-section admin-accordion" name="admin-console-sections" data-admin-accordion ${activeSection === "admin-client-products" ? "open" : ""}>
<summary class="admin-accordion-summary"><div class="admin-section-heading"><div><span class="eyebrow">MARKETPLACE OPERATIONS</span><h2>Client listings for commissioner deals</h2><p class="muted">Client listings are shared with verified commissioners to start a deal.</p></div><span class="status">${pendingProducts.length} OPEN</span></div></summary>
<div class="admin-accordion-content"><div class="admin-record-list">${products}</div></div></details>
<details id="admin-finance" class="admin-section admin-accordion" name="admin-console-sections" data-admin-accordion ${activeSection === "admin-finance" ? "open" : ""}>
<summary class="admin-accordion-summary"><div class="admin-section-heading"><div><span class="eyebrow">BUSINESS PERFORMANCE</span><h2>Income statement</h2><p class="muted">Edit transaction and expense records in the sections below; statement totals recalculate from those records.</p></div><span class="status">${businessReport.totals.saleCount} SALES</span></div></summary>
<div class="admin-accordion-content">
<div class="admin-finance-grid">
<article class="admin-finance-card"><span>Sales revenue</span><strong>RWF ${businessReport.totals.revenue.toLocaleString("en-RW")}</strong></article>
<article class="admin-finance-card"><span>Company fees received</span><strong>RWF ${businessReport.totals.companyFeeIncome.toLocaleString("en-RW")}</strong><small>Approved payments</small></article>
<article class="admin-finance-card"><span>Cost of goods sold</span><strong>RWF ${businessReport.totals.costOfGoods.toLocaleString("en-RW")}</strong></article>
<article class="admin-finance-card"><span>Gross profit</span><strong>RWF ${businessReport.totals.grossProfit.toLocaleString("en-RW")}</strong></article>
<article class="admin-finance-card"><span>Business expenses</span><strong>RWF ${businessReport.totals.expenses.toLocaleString("en-RW")}</strong><small>${businessReport.totals.expenseCount} recorded</small></article>
<article class="admin-finance-card admin-finance-highlight"><span>Net income</span><strong>RWF ${businessReport.totals.netIncome.toLocaleString("en-RW")}</strong></article>
<article class="admin-finance-card"><span>Client purchases</span><strong>${businessReport.totals.purchaseCount}</strong><small>Purchases recorded</small></article></div>
<p class="admin-finance-note">Purchases not yet resold are not included in cost of goods sold. The statement is calculated from its source records.</p>
<div class="admin-finance-manage"><a class="btn secondary" href="#admin-transactions">Edit or delete income entries</a><a class="btn secondary" href="#admin-expenses">Edit or delete expenses</a></div></div></details>
<details id="admin-transactions" class="admin-section admin-accordion" name="admin-console-sections" data-admin-accordion ${activeSection === "admin-transactions" ? "open" : ""}>
<summary class="admin-accordion-summary"><div class="admin-section-heading"><div><span class="eyebrow">LEDGER</span><h2>Recent company transactions</h2><p class="muted">Purchases and sales recorded by commissioners.</p></div></div></summary>
<div class="admin-accordion-content">
<div class="admin-record-list">${businessReport.transactions.length ? businessReport.transactions.map((t) => html`<article class="admin-record">
<div class="admin-record-copy"><strong>${t.direction === "purchase" ? "Purchased from" : "Sold to"} ${t.counterparty_name}</strong>
<span class="admin-record-meta">${t.member_name} · ${t.title || "Offline transaction"} · ${new Date(t.occurred_at).toLocaleDateString("en-RW")}</span>
<details class="admin-inline-editor"><summary class="btn secondary">Edit entry</summary><form action="/admin/transactions/${t.id}/edit" method="post" class="admin-transaction-edit-form">
<div class="field"><label for="transaction-amount-${t.id}">Amount (${t.currency})</label><input id="transaction-amount-${t.id}" name="amount" type="number" min="0.01" step="0.01" value="${Number(t.amount)}" required></div>
<div class="field"><label for="transaction-date-${t.id}">Date</label><input id="transaction-date-${t.id}" name="occurred_at" type="date" value="${new Date(t.occurred_at).toISOString().slice(0, 10)}" required></div>
<div class="field"><label for="transaction-note-${t.id}">Admin note</label><input id="transaction-note-${t.id}" name="note" value="${t.note || ""}" maxlength="1000"></div>
<button class="btn secondary" type="submit">Save changes</button></form></details>
<form action="/admin/transactions/${t.id}/delete" method="post" class="admin-inline-delete-form" data-confirm="Delete this ledger entry permanently? This may remove its linked due fee record. The income statement will be recalculated."><button class="btn admin-danger-button" type="submit">Delete entry</button></form></div>
<strong class="admin-record-amount">${t.currency} ${Number(t.amount).toLocaleString("en-RW")}</strong></article>`) : html`<p class="muted">No company transactions recorded.</p>`}</div></div></details>
<details id="admin-expenses" class="admin-section admin-accordion" name="admin-console-sections" data-admin-accordion ${activeSection === "admin-expenses" ? "open" : ""}>
<summary class="admin-accordion-summary"><div class="admin-section-heading"><div><span class="eyebrow">COST CONTROL</span><h2>Business expenses</h2><p class="muted">Only administrators can add expenses. Commissioners can comment and submit ideas for the team.</p></div></div></summary>
<div class="admin-accordion-content">
<form action="/admin/expenses" method="post" class="employee-form admin-expense-form">
<div class="field"><label for="expense-description">Description</label><input id="expense-description" name="description" required maxlength="500"></div>
<div class="field"><label for="expense-amount">Amount (RWF)</label><input id="expense-amount" name="amount" type="number" min="0.01" step="0.01" required></div>
<div class="field"><label for="expense-date">Expense date</label><input id="expense-date" name="expense_date" type="date" required></div>
<button class="btn">Add business expense</button></form>
<div class="admin-record-list">${expenseRows}</div>
<section class="admin-expense-ideas"><h3>Commissioner expense ideas</h3>${expenseIdeas}</section>
</div></details>
<details id="admin-fees" class="admin-section admin-accordion" name="admin-console-sections" data-admin-accordion ${activeSection === "admin-fees" ? "open" : ""}>
<summary class="admin-accordion-summary"><div class="admin-section-heading"><div><span class="eyebrow">COMPANY FEES</span><h2>Commissioner payment approvals</h2>
<p class="muted">RWF tiers: 500 (1–10,000), 1,000 (10,001–100,000), 2,000 (100,001–500,000), 5,000 (500,001–1,000,000), 15,000 (1,000,001–10,000,000), then 30,000.</p></div>
<span class="status">${businessReport.totals.submittedFeeCount} TO REVIEW</span></div></summary>
<div class="admin-accordion-content"><div class="admin-record-list">${feeRows}</div></div></details>
<details id="admin-reports" class="admin-section admin-accordion" name="admin-console-sections" data-admin-accordion ${activeSection === "admin-reports" ? "open" : ""}>
<summary class="admin-accordion-summary"><div class="admin-section-heading"><div><span class="eyebrow">TRUST & SAFETY</span><h2>Reports to review</h2><p class="muted">Investigate marketplace reports and record the resolution.</p></div><span class="status">${openReports.length} OPEN</span></div></summary>
<div class="admin-accordion-content"><div class="admin-record-list">${reportedRows}</div></div></details></main>`,
  });
}));

// ---------- Actions ----------
router.post("/admin/expenses", requireAdmin, wrap(async (req, res) => {
  const description = qs(req.body.description).trim();
  const amount = Number(req.body.amount);
  const expenseDate = qs(req.body.expense_date);
  if (!description || description.length > 500 || !Number.isFinite(amount) || amount <= 0 ||
      amount > 999999999999 || !isISODate(expenseDate)) {
    return to(res, "error", "invalid_expense");
  }
  await pool.execute(
    `INSERT INTO business_expenses (id, member_id, description, amount, currency, expense_date)
     VALUES (?, ?, ?, ?, 'RWF', ?)`,
    [randomUUID(), req.user.id, description, amount, expenseDate]
  );
  to(res, "message", "expense_recorded");
}));

router.post("/admin/expenses/:id/edit", requireAdmin, wrap(async (req, res) => {
  const expenseId = req.params.id;
  const description = qs(req.body.description).trim();
  const amount = Number(req.body.amount);
  const expenseDate = qs(req.body.expense_date);
  if (!UUID_RE.test(expenseId) || !description || description.length > 500 ||
      !Number.isFinite(amount) || amount <= 0 || amount > 999999999999 || !isISODate(expenseDate)) {
    return to(res, "error", "invalid_expense");
  }
  const [existing] = await pool.execute("SELECT id FROM business_expenses WHERE id = ? LIMIT 1", [expenseId]);
  if (!existing.length) return to(res, "error", "expense_update_failed");
  await pool.execute(
    "UPDATE business_expenses SET description = ?, amount = ?, expense_date = ? WHERE id = ?",
    [description, amount, expenseDate, expenseId]
  );
  to(res, "message", "expense_updated");
}));

router.post("/admin/expenses/:id/delete", requireAdmin, wrap(async (req, res) => {
  const expenseId = req.params.id;
  if (!UUID_RE.test(expenseId)) return to(res, "error", "expense_delete_failed");
  const [result] = await pool.execute("DELETE FROM business_expenses WHERE id = ?", [expenseId]);
  if (!result.affectedRows) return to(res, "error", "expense_delete_failed");
  to(res, "message", "expense_deleted");
}));

router.post("/admin/transactions/:id/edit", requireAdmin, wrap(async (req, res) => {
  const transactionId = req.params.id;
  const amount = Number(req.body.amount);
  const occurredAt = qs(req.body.occurred_at);
  const note = qs(req.body.note).trim();
  if (!UUID_RE.test(transactionId) || !Number.isFinite(amount) || amount <= 0 ||
      amount > 999999999999 || !isISODate(occurredAt) || note.length > 1000) {
    return to(res, "error", "invalid_transaction_edit");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      "SELECT id, member_id, direction, currency FROM company_transactions WHERE id = ? FOR UPDATE",
      [transactionId]
    );
    const transaction = rows[0];
    if (!transaction) {
      await connection.rollback();
      return to(res, "error", "invalid_transaction_edit");
    }
    if (transaction.direction === "sale") {
      const [fees] = await connection.execute(
        "SELECT id, status FROM commission_fees WHERE sale_transaction_id = ? FOR UPDATE",
        [transactionId]
      );
      const fee = fees[0];
      if (fee && ["submitted", "approved"].includes(fee.status)) {
        await connection.rollback();
        return to(res, "error", "transaction_edit_locked");
      }
      const feeAmount = calculateCommissionFee(amount, transaction.currency);
      if (fee && feeAmount === 0) {
        await connection.execute("DELETE FROM commission_fees WHERE id = ?", [fee.id]);
      } else if (fee) {
        await connection.execute(
          `UPDATE commission_fees SET sale_amount = ?, fee_amount = ?, status = 'due',
           payment_reference = NULL, admin_note = 'Sale amount updated by administrator; resubmit payment.',
           submitted_at = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?`,
          [amount, feeAmount, fee.id]
        );
      } else if (feeAmount > 0) {
        await insertCommissionFee(connection, {
          saleTransactionId: transactionId,
          commissionerId: transaction.member_id,
          saleAmount: amount,
          currency: transaction.currency,
        });
      }
    }
    await connection.execute(
      "UPDATE company_transactions SET amount = ?, occurred_at = ?, note = ? WHERE id = ?",
      [amount, occurredAt, note || null, transactionId]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    console.error("ADMIN TRANSACTION EDIT ERROR:", error);
    return to(res, "error", "invalid_transaction_edit");
  } finally {
    connection.release();
  }
  to(res, "message", "transaction_updated");
}));

router.post("/admin/transactions/:id/delete", requireAdmin, wrap(async (req, res) => {
  const transactionId = req.params.id;
  if (!UUID_RE.test(transactionId)) return to(res, "error", "transaction_delete_blocked");
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      "SELECT id, direction FROM company_transactions WHERE id = ? FOR UPDATE",
      [transactionId]
    );
    const transaction = rows[0];
    if (!transaction) {
      await connection.rollback();
      return to(res, "error", "transaction_delete_blocked");
    }
    if (transaction.direction === "purchase") {
      const [linkedSales] = await connection.execute(
        "SELECT id FROM company_transactions WHERE purchase_transaction_id = ? LIMIT 1 FOR UPDATE",
        [transactionId]
      );
      if (linkedSales.length) {
        await connection.rollback();
        return to(res, "error", "transaction_delete_blocked");
      }
    }
    if (transaction.direction === "sale") {
      const [fees] = await connection.execute(
        "SELECT status FROM commission_fees WHERE sale_transaction_id = ? FOR UPDATE",
        [transactionId]
      );
      if (fees.some((fee) => ["submitted", "approved"].includes(fee.status))) {
        await connection.rollback();
        return to(res, "error", "transaction_delete_blocked");
      }
    }
    await connection.execute("DELETE FROM company_transactions WHERE id = ?", [transactionId]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    console.error("ADMIN TRANSACTION DELETE ERROR:", error);
    return to(res, "error", "transaction_delete_blocked");
  } finally {
    connection.release();
  }
  to(res, "message", "transaction_deleted");
}));

router.post("/admin/commission-fees/:id/review", requireAdmin, wrap(async (req, res) => {
  const feeId = req.params.id;
  const decision = qs(req.body.decision);
  const adminNote = qs(req.body.admin_note).trim();
  if (!UUID_RE.test(feeId) || !["approved", "rejected"].includes(decision) ||
      adminNote.length > 1000 || (decision === "rejected" && !adminNote)) {
    return to(res, "error", "invalid_fee_review");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [fees] = await connection.execute(
      "SELECT id, commissioner_id, fee_amount, currency, status FROM commission_fees WHERE id = ? FOR UPDATE",
      [feeId]
    );
    const fee = fees[0];
    if (!fee || fee.status !== "submitted") {
      await connection.rollback();
      return to(res, "error", "fee_unavailable");
    }
    await connection.execute(
      `UPDATE commission_fees
       SET status = ?, admin_note = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'submitted'`,
      [decision, adminNote || null, req.user.id, feeId]
    );
    const approved = decision === "approved";
    await insertNotification(connection, {
      userId: fee.commissioner_id,
      type: approved ? "commission_fee_approved" : "commission_fee_rejected",
      title: approved ? "Company fee payment approved" : "Company fee payment needs an update",
      message: approved
        ? `Your ${fee.currency} ${Number(fee.fee_amount).toLocaleString("en-RW")} company fee payment was approved.`
        : "Your company fee payment was rejected. Check your commissioner dashboard for the administrator's note.",
      href: "/dashboard/member",
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  to(res, "message", decision === "approved" ? "fee_approved" : "fee_rejected");
}));

router.post("/admin/notifications/send", requireAdmin, wrap(async (req, res) => {
  const recipient = qs(req.body.recipient);
  const title = qs(req.body.title).trim();
  const message = qs(req.body.message).trim();
  if (
    (!recipient || (recipient !== "all" && !UUID_RE.test(recipient))) ||
    !title || title.length > 180 || !message || message.length > 500
  ) {
    return to(res, "error", "custom_notification_invalid");
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const recipientFilter = recipient === "all" ? "" : " AND u.id = ?";
    const params = recipient === "all" ? [] : [recipient];
    const [recipients] = await connection.execute(
      `SELECT u.id FROM users u
       JOIN seller_profiles sp ON sp.user_id = u.id AND sp.verification_status = 'verified'
       JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id AND sr.company_status = 'active'
       WHERE u.role = 'seller' AND u.status = 'active'${recipientFilter}
       ORDER BY u.id`,
      params
    );
    if (!recipients.length) {
      await connection.rollback();
      return to(res, "error", recipient === "all"
        ? "custom_notification_no_recipients"
        : "custom_notification_recipient_invalid");
    }

    for (const member of recipients) {
      await insertNotification(connection, {
        userId: member.id,
        type: "admin_custom",
        title,
        message,
        href: "/dashboard/member",
      });
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
  to(res, "message", "custom_notification_sent");
}));

router.post("/admin/seller-review", requireAdmin, wrap(async (req, res) => {
  const userId = qs(req.body.user_id);
  const decision = qs(req.body.decision);
  const notes = qs(req.body.notes).trim();
  if (!UUID_RE.test(userId) || !["approved", "rejected"].includes(decision) || notes.length > 2000) {
    return to(res, "error", "invalid_review");
  }
  let result = null;
  try {
    result = await callProcResult("CALL admin_review_seller_application(?, ?, ?, ?)", [req.user.id, userId, decision, notes || null]);
  } catch (error) {
    console.error("REVIEW ERROR:", error);
    return to(res, "error", "review_failed");
  }
  if (result !== decision) return to(res, "error", result ?? "review_failed");
  to(res, "message", decision);
}));

router.post("/admin/member/add", requireAdmin, wrap(async (req, res) => {
  const employeeId = qs(req.body.employee_id).trim();
  const name = qs(req.body.registered_name).trim();
  const email = qs(req.body.email).trim().toLowerCase();
  const phone = qs(req.body.phone).trim();
  const password = qs(req.body.password);
  if (employeeId.length < 2 || employeeId.length > 100 || !name || name.length > 150 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      !phone || phone.length > 40 || !isStrongPassword(password)) {
    return to(res, "error", "invalid_member");
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existingEmployee] = await connection.execute(
      "SELECT registered_name FROM seller_registry WHERE employee_id = ? FOR UPDATE",
      [employeeId]
    );
    if (existingEmployee.length && existingEmployee[0].registered_name !== name) {
      await connection.rollback();
      return to(res, "error", "member_name_mismatch");
    }
    if (existingEmployee.length) {
      await connection.execute(
        "UPDATE seller_registry SET phone = ?, company_status = 'active' WHERE employee_id = ?",
        [phone, employeeId]
      );
    } else {
      await connection.execute(
        "INSERT INTO seller_registry (employee_id, registered_name, phone, company_status) VALUES (?, ?, ?, 'active')",
        [employeeId, name, phone]
      );
    }
    const userId = randomUUID();
    await connection.execute(
      `INSERT INTO users (id, email, password_hash, display_name, phone, phone_public, role, status)
       VALUES (?, ?, ?, ?, ?, 1, 'seller', 'active')`,
      [userId, email, passwordHash, name, phone]
    );
    await connection.execute(
      `INSERT INTO seller_profiles
       (user_id, employee_registry_id, verification_status, reviewed_by, reviewed_at)
       VALUES (?, ?, 'verified', ?, CURRENT_TIMESTAMP)`,
      [userId, employeeId, req.user.id]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return to(res, "error", "member_exists");
    console.error("MEMBER CREATE ERROR:", error);
    return to(res, "error", "member_create_failed");
  } finally {
    connection.release();
  }
  to(res, "message", "member_added");
}));

router.post("/admin/product-moderate", requireAdmin, wrap(async (req, res) => {
  const productId = qs(req.body.product_id);
  const decision = qs(req.body.decision);
  if (!UUID_RE.test(productId) || decision !== "rejected") return res.redirect("/admin");
  const [products] = await pool.execute(
    `SELECT p.seller_id, p.title FROM products p
     JOIN users u ON u.id = p.seller_id
     WHERE p.id = ? AND p.status = 'pending_approval' AND u.role = 'buyer' LIMIT 1`,
    [productId]
  );
  let result = null;
  try {
    result = await callProcResult("CALL admin_moderate_product(?, ?, ?)", [req.user.id, productId, decision]);
  } catch (error) {
    console.error("MODERATE ERROR:", error);
    return to(res, "error", "product_update_failed");
  }
  if (result !== decision) return to(res, "error", result ?? "product_update_failed");
  if (products.length) {
    await insertNotification(pool, {
      userId: products[0].seller_id,
      type: "client_product_rejected",
      title: "Your listing was rejected",
      message: `An administrator rejected "${products[0].title}".`,
      href: "/dashboard/products",
    });
  }
  to(res, "message", `product_${decision}`);
}));

router.post("/admin/report/status", requireAdmin, wrap(async (req, res) => {
  const reportId = qs(req.body.report_id);
  const status = qs(req.body.status);
  const productStatus = qs(req.body.product_status);
  if (!UUID_RE.test(reportId) || !["reviewing", "resolved", "dismissed"].includes(status) ||
      (productStatus && !["available", "suspended", "rejected"].includes(productStatus))) {
    return to(res, "error", "invalid_report");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [reports] = await connection.execute("SELECT product_id FROM reports WHERE id = ? FOR UPDATE", [reportId]);
    if (!reports.length) {
      await connection.rollback();
      return to(res, "error", "invalid_report");
    }
    if (productStatus === "available" && reports[0].product_id) {
      const [products] = await connection.execute(
        "SELECT status FROM products WHERE id = ? FOR UPDATE",
        [reports[0].product_id]
      );
      if (products[0]?.status === "pending_approval") {
        await connection.rollback();
        return to(res, "error", "invalid_report");
      }
    }
    await connection.execute("UPDATE reports SET status = ? WHERE id = ?", [status, reportId]);
    if (productStatus && reports[0].product_id) {
      await connection.execute(
        "UPDATE products SET status = ? WHERE id = ? AND status <> 'sold'",
        [productStatus, reports[0].product_id]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  to(res, "message", "report_updated");
}));

router.get("/admin/reports/export.xlsx", requireAdmin, wrap(async (_req, res) => {
  const report = await loadBusinessReport();
  const transactions = [
    ["Date", "Direction", "Product", "Commissioner", "From", "To", "Contact", "Amount (RWF)", "Linked purchase cost (RWF)", "Notes"],
    ...report.transactions.map((t) => [
      t.occurred_at, t.direction, t.title || "Offline transaction", t.member_name,
      t.direction === "purchase" ? t.counterparty_name : t.member_name,
      t.direction === "purchase" ? t.member_name : t.counterparty_name,
      t.counterparty_contact, Number(t.amount), Number(t.purchase_cost), t.note || "",
    ]),
  ];
  const expenses = [
    ["Date", "Description", "Recorded by", "Amount (RWF)"],
    ...report.expenses.map((e) => [e.expense_date, e.description, e.member_name, Number(e.amount)]),
  ];
  const incomeStatement = [
    ["WasaFi Light Market - Income Statement"],
    ["Currency", "RWF"],
    ["Recorded sale transactions", report.totals.saleCount],
    ["Sales revenue", report.totals.revenue],
    ["Approved commissioner fees", report.totals.companyFeeIncome],
    ["Cost of goods sold", report.totals.costOfGoods],
    ["Gross profit", report.totals.grossProfit],
    ["Recorded business expenses", report.totals.expenseCount],
    ["Expenses", report.totals.expenses],
    ["Net income", report.totals.netIncome],
    ["Calculation", "Sales revenue + approved commissioner fees - linked purchase costs - recorded expenses"],
  ];
  const commissionFees = [
    ["Date", "Commissioner", "Sale", "Sale amount (RWF)", "Company fee (RWF)", "Status", "Payment reference", "Administrator note"],
    ...report.commissionFees.map((fee) => [
      fee.created_at, fee.commissioner_name, fee.sale_description, Number(fee.sale_amount),
      Number(fee.fee_amount), fee.status, fee.payment_reference || "", fee.admin_note || "",
    ]),
  ];
  const buffer = createExcelWorkbook([
    { name: "Income Statement", rows: incomeStatement },
    { name: "Transactions", rows: transactions },
    { name: "Expenses", rows: expenses },
    { name: "Commission Fees", rows: commissionFees },
  ]);
  res.set({
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": 'attachment; filename="wasafi-business-income.xlsx"',
    "Cache-Control": "no-store",
  });
  res.send(Buffer.from(buffer));
}));

router.post("/admin/employee/add", requireAdmin, wrap(async (req, res) => {
  const employeeId = qs(req.body.employee_id).trim();
  const name = qs(req.body.registered_name).trim();
  const phone = qs(req.body.phone).trim();
  if (employeeId.length < 2 || employeeId.length > 100 || !name || name.length > 150 || phone.length > 40) {
    return to(res, "error", "invalid_employee");
  }
  try {
    await pool.execute(
      "INSERT INTO seller_registry (employee_id, registered_name, phone, company_status) VALUES (?, ?, ?, 'active')",
      [employeeId, name, phone || null]
    );
  } catch (error) {
    if (isDuplicateEntry(error)) return to(res, "error", "employee_exists");
    console.error("EMPLOYEE SAVE ERROR:", error);
    return to(res, "error", "employee_save_failed");
  }
  to(res, "message", "employee_added");
}));

router.post("/admin/employee/status", requireAdmin, wrap(async (req, res) => {
  const employeeId = qs(req.body.employee_id).trim();
  const status = qs(req.body.company_status);
  const section = ["admin-team", "admin-members"].includes(qs(req.body.admin_section))
    ? qs(req.body.admin_section)
    : "admin-team";
  if (!employeeId || !["active", "inactive", "suspended"].includes(status)) return to(res, "error", "invalid_employee", section);
  let result = null;
  try {
    result = await callProcResult("CALL admin_set_employee_status(?, ?, ?)", [req.user.id, employeeId, status]);
  } catch (error) {
    console.error("EMPLOYEE STATUS ERROR:", error);
  }
  if (result !== "updated") return to(res, "error", "employee_save_failed", section);
  to(res, "message", "employee_updated", section);
}));

router.post("/admin/employee/edit", requireAdmin, wrap(async (req, res) => {
  const employeeId = qs(req.body.employee_id).trim();
  const name = qs(req.body.registered_name).trim();
  const phone = qs(req.body.phone).trim();
  if (!employeeId || !name || name.length > 150 || phone.length > 40) return to(res, "error", "invalid_employee");
  try {
    await pool.execute("UPDATE seller_registry SET registered_name = ?, phone = ? WHERE employee_id = ?", [name, phone || null, employeeId]);
  } catch (error) {
    console.error("EMPLOYEE EDIT ERROR:", error);
    return to(res, "error", "employee_save_failed");
  }
  to(res, "message", "employee_updated");
}));

router.post("/admin/employee/delete", requireAdmin, wrap(async (req, res) => {
  const employeeId = qs(req.body.employee_id).trim();
  if (employeeId.length < 2 || employeeId.length > 100) return to(res, "error", "invalid_employee");
  const connection = await pool.getConnection();
  const accountFiles = [];
  let deleted = false;
  try {
    await connection.beginTransaction();
    const [employees] = await connection.execute(
      "SELECT employee_id FROM seller_registry WHERE employee_id = ? FOR UPDATE",
      [employeeId]
    );
    if (!employees.length) {
      await connection.rollback();
      return to(res, "error", "invalid_employee");
    }
    const [accounts] = await connection.execute(
      `SELECT u.id, u.avatar_path, sp.profile_image_path FROM seller_profiles sp
       JOIN users u ON u.id = sp.user_id WHERE sp.employee_registry_id = ? FOR UPDATE`,
      [employeeId]
    );
    for (const account of accounts) {
      if (account.avatar_path) accountFiles.push([PUBLIC_MEDIA_ROOT, account.avatar_path]);
      if (account.profile_image_path) accountFiles.push([PRIVATE_ROOT, account.profile_image_path]);
      await connection.execute(
        "UPDATE users SET status = 'inactive', display_name = 'Former employee', phone = NULL, phone_public = 0, avatar_path = NULL WHERE id = ?",
        [account.id]
      );
      await connection.execute("DELETE FROM notifications WHERE user_id = ?", [account.id]);
      await connection.execute("DELETE FROM seller_profiles WHERE user_id = ?", [account.id]);
    }
    await connection.execute("DELETE FROM seller_registry WHERE employee_id = ?", [employeeId]);
    await connection.commit();
    deleted = true;
  } catch (error) {
    await connection.rollback();
    console.error("EMPLOYEE DELETE ERROR:", error);
    return to(res, "error", "employee_save_failed");
  } finally {
    connection.release();
  }
  if (deleted) await Promise.all(accountFiles.map(([root, path]) => deleteFile(root, path)));
  to(res, "message", "employee_deleted");
}));

// ---------- Private seller verification photo (admin or the applicant only) ----------
router.get("/admin/seller-photo/:userId", wrap(async (req, res) => {
  const { userId } = req.params;
  if (!UUID_RE.test(userId) || !req.user || (req.user.role !== "admin" && req.user.id !== userId)) {
    return notFoundPage(req, res);
  }
  const [rows] = await pool.execute("SELECT profile_image_path FROM seller_profiles WHERE user_id = ? LIMIT 1", [userId]);
  const rel = rows[0]?.profile_image_path;
  if (!rel || !rel.startsWith("seller-profiles/")) return res.sendStatus(404);
  const abs = resolveInside(PRIVATE_ROOT, rel);
  const mime = MIME_BY_EXT[rel.split(".").pop()?.toLowerCase() ?? ""];
  if (!abs || !mime) return res.sendStatus(404);
  let data;
  try { data = await readFile(abs); } catch { return res.sendStatus(404); }
  res.set({ "Content-Type": mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" });
  res.send(data);
}));

export default router;
