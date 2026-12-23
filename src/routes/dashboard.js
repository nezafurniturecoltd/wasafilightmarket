import { Router } from "express";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import pool, { callProcResult } from "../db.js";
import { html, icons } from "../html.js";
import { sendPage } from "../layout.js";
import { requireUser, requireSeller, destroySession } from "../auth.js";
import { UUID_RE } from "../constants.js";
import { memory, upload } from "../uploads.js";
import { mediaUrl, saveImage, deleteFile, imageFileExists, PUBLIC_MEDIA_ROOT, PRIVATE_ROOT } from "../storage.js";
import { insertNotification, notifyAdministrators } from "../notifications.js";
import { completeInquirySale } from "../inquiry-sales.js";
import { insertCommissionFee } from "../commission-fees.js";
import { findPhoneByTac } from "../phone-catalog.js";
import {
  findLaptopModelById,
  formatLaptopSpecifications,
  searchLaptopModels,
} from "../laptop-catalog.js";

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const qs = (v) => (typeof v === "string" ? v : "");
const go = (res, p, key, msg) => res.redirect(`${p}?${key}=${encodeURIComponent(msg)}`);
const isValidImei = (imei) => {
  if (!/^\d{15}$/.test(imei)) return false;
  let sum = 0;
  for (let index = 0; index < imei.length; index += 1) {
    let digit = Number(imei[index]);
    if ((imei.length - 1 - index) % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
};
const phoneListingTitle = (brand, modelDetails) => {
  const model = String(modelDetails || "").split(",")[0].trim();
  const title = model.toLowerCase().startsWith(String(brand).toLowerCase()) ? model : `${brand} ${model}`;
  return title.slice(0, 140);
};
const requireListingAccount = (req, res, next) => {
  if (req.user?.role === "buyer") return next();
  return requireSeller(req, res, next);
};

// ---------- Dashboard home ----------
router.get("/dashboard", requireUser, wrap(async (req, res) => {
  const user = req.user;
  const role = user.role ?? "buyer";
  let stats;
  if (role === "admin") {
    const [clientRows, applicationRows, reportRows] = await Promise.all([
      pool.execute("SELECT COUNT(*) AS total FROM products WHERE status = 'pending_approval'"),
      pool.execute("SELECT COUNT(*) AS total FROM seller_profiles WHERE verification_status = 'pending'"),
      pool.execute("SELECT COUNT(*) AS total FROM reports WHERE status IN ('open', 'reviewing')"),
    ]);
    stats = [
      { label: "Client listings", value: Number(clientRows[0][0]?.total) || 0, icon: icons.search(19) },
      { label: "Commissioner applications", value: Number(applicationRows[0][0]?.total) || 0, icon: icons.user(19) },
      { label: "Open reports", value: Number(reportRows[0][0]?.total) || 0, icon: icons.shield(19) },
    ];
  } else {
    const [listingRows] = await pool.execute(
      `SELECT COUNT(*) AS total,
              SUM(status = 'available') AS active,
              SUM(status = 'pending_approval') AS pending
       FROM products WHERE seller_id = ?`,
      [user.id]
    );
    const listings = listingRows[0] ?? {};
    stats = [
      { label: "Total listings", value: Number(listings.total) || 0, icon: icons.search(19) },
      { label: role === "buyer" ? "My available listings" : "Company listings live", value: Number(listings.active) || 0, icon: icons.laptop(19) },
      { label: role === "buyer" ? "My listings open for deals" : "Client offers for me", value: Number(listings.pending) || 0, icon: icons.dashboard(19) },
    ];
    if (role === "seller") {
      const [dealRows] = await pool.execute(
        "SELECT COUNT(*) AS total FROM client_product_deals WHERE member_id = ? AND status = 'offer_sent'",
        [user.id]
      );
      stats[2].value = Number(dealRows[0]?.total) || 0;
    }
  }
  const workspaceHref = role === "admin" ? "/admin" : role === "seller" ? "/dashboard/member" : "/dashboard/products/new";
  const workspaceAction = role === "admin" ? "Open admin console" : role === "seller" ? "Open commissioner workspace" : "Create a listing";
  const workspaceDescription = role === "admin"
    ? "Review listings, applications, reports and business performance."
    : role === "seller"
    ? "Manage client deals, inquiries, company listings and transactions."
    : "Publish a product for verified commissioners or manage your existing listings.";
  sendPage(res, req, {
    title: "Dashboard",
    body: html`<main class="container dashboard-page">
<section class="dashboard-welcome"><div><span class="eyebrow">${role.toUpperCase()} WORKSPACE</span><h1>Welcome back, ${user.display_name || "WasaFi user"}</h1>
<p>${workspaceDescription}</p></div>
<a class="btn" href="${workspaceHref}">${workspaceAction}</a></section>
<section class="dashboard-stats" aria-label="${role === "admin" ? "Administration overview" : "Marketplace overview"}">
${stats.map((stat) => html`<article class="dashboard-stat"><span class="dashboard-stat-icon">${stat.icon}</span><div><span>${stat.label}</span><strong>${stat.value}</strong></div></article>`)}
</section>
<div class="dashboard-section-heading"><div><span class="eyebrow">YOUR WORKSPACE</span><h2>Quick access</h2><p class="muted">The tools and updates most relevant to your account.</p></div></div>
<div class="dashboard-grid dashboard-actions">
${role === "admin" ? html`<a class="dashboard-tile" href="/admin"><span class="dashboard-tile-icon">${icons.shield(20)}</span><h3>Administrator console</h3><p class="muted">Review new listings, commissioner applications and trust reports.</p><span class="dashboard-tile-link">Open control center →</span></a>` : ""}
${role === "seller" ? html`<a class="dashboard-tile" href="/dashboard/member"><span class="dashboard-tile-icon">${icons.briefcase(20)}</span><h3>Commissioner workspace</h3><p class="muted">Review client listings, offers, inquiries and company activity.</p><span class="dashboard-tile-link">Open workspace →</span></a>` : ""}
${role !== "admin" ? html`<a class="dashboard-tile" href="/dashboard/products"><span class="dashboard-tile-icon">${icons.search(20)}</span><h3>My listings</h3><p class="muted">Check listing status and manage your marketplace products.</p><span class="dashboard-tile-link">Manage listings →</span></a>` : ""}
${role === "buyer" ? html`<a class="dashboard-tile" href="/dashboard/products/new"><span class="dashboard-tile-icon">${icons.laptop(20)}</span><h3>Publish a product</h3><p class="muted">Share a product with verified commissioners for a deal.</p><span class="dashboard-tile-link">Create listing →</span></a><a class="dashboard-tile" href="/categories"><span class="dashboard-tile-icon">${icons.search(20)}</span><h3>Browse marketplace</h3><p class="muted">Explore products, categories and local services.</p><span class="dashboard-tile-link">Explore products →</span></a>` : ""}
${role === "seller" ? html`<a class="dashboard-tile" href="/members/${user.id}"><span class="dashboard-tile-icon">${icons.user(20)}</span><h3>Public profile</h3><p class="muted">Preview the commissioner profile clients can view.</p><span class="dashboard-tile-link">View profile →</span></a>` : ""}
<a class="dashboard-tile" href="/notifications"><span class="dashboard-tile-icon">${icons.bell(20)}</span><h3>Notifications</h3><p class="muted">Review deal updates, account alerts and important activity.</p><span class="dashboard-tile-link">Open inbox →</span></a>
<a class="dashboard-tile" href="/dashboard/profile"><span class="dashboard-tile-icon">${icons.user(20)}</span><h3>Profile & account</h3><p class="muted">Manage your profile photo and review account information.</p><span class="dashboard-tile-link">View account →</span></a>
${role === "admin" ? html`<a class="dashboard-tile" href="/admin/reports/export.xlsx"><span class="dashboard-tile-icon">${icons.dashboard(20)}</span><h3>Business reports</h3><p class="muted">Export an Excel workbook of recorded marketplace activity.</p><span class="dashboard-tile-link">Export workbook →</span></a>` : ""}
${role === "buyer" ? html`<a class="dashboard-tile" href="/dashboard/seller-verification"><span class="dashboard-tile-icon">${icons.shield(20)}</span><h3>Commissioner access</h3><p class="muted">Apply to join the verified WasaFi company team.</p><span class="dashboard-tile-link">View application →</span></a>` : ""}
${role !== "admin" ? html`<a class="dashboard-tile" href="/report"><span class="dashboard-tile-icon">${icons.shield(20)}</span><h3>Help & safety</h3><p class="muted">Report a listing or account concern to our team.</p><span class="dashboard-tile-link">Get support →</span></a>` : ""}
</div></main>`,
  });
}));

// ---------- Profile picture ----------
const profileMessages = {
  choose_image: "Choose an image first.",
  invalid_image: "Use a JPG, PNG or WebP image no larger than 3 MB.",
  save_failed: "The image could not be saved to your profile.",
};

router.get("/dashboard/profile", requireUser, wrap(async (req, res) => {
  const [rows] = await pool.execute(
    "SELECT display_name, email, avatar_path, phone, status, password_hash FROM users WHERE id = ? LIMIT 1",
    [req.user.id]
  );
  const profile = rows[0];
  const avatarUrl = mediaUrl(profile?.avatar_path);
  const error = qs(req.query.error);
  const displayName = profile?.display_name || "WasaFi user";
  const role = req.user.role ?? "buyer";
  const memberProfileRows = role === "seller"
    ? (await pool.execute(
      `SELECT sp.verification_status, sr.company_status FROM seller_profiles sp
       LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
       WHERE sp.user_id = ? LIMIT 1`,
      [req.user.id]
    ))[0]
    : [];
  const roleNames = { buyer: "Client account", seller: "Commissioner account", admin: "Administrator" };
  const roleDescriptions = {
    buyer: "Publish products for commissioner deals, follow offers and manage your marketplace activity.",
    seller: "Manage client deals, company listings, public profile details and recorded transactions.",
    admin: "Review marketplace activity, manage company access and monitor reports.",
  };
  const workspaceHref = role === "admin" ? "/admin" : role === "seller" ? "/dashboard/member" : "/dashboard/products";
  const workspaceAction = role === "admin" ? "Open admin console" : role === "seller" ? "Open commissioner workspace" : "Manage my listings";
  sendPage(res, req, {
    title: "Profile",
    body: html`<main class="container page-top account-page">
<div class="account-heading"><div><span class="eyebrow">ACCOUNT SETTINGS</span><h1>Your profile</h1><p class="muted">Update your profile photo and review your account information.</p></div>
<div class="account-heading-actions"><a class="btn secondary" href="/dashboard">${icons.dashboard(16)} Dashboard</a>
${role === "seller" ? html`<a class="btn" href="/members/${req.user.id}">${icons.user(16)} View public profile</a>` : role === "admin" ? html`<a class="btn" href="/admin">${icons.shield(16)} Admin console</a>` : ""}</div></div>
<div class="account-layout">
<nav class="account-nav" aria-label="Account settings">
<span class="account-nav-label">YOUR ACCOUNT</span>
<a class="active" href="/dashboard/profile" aria-current="page">${icons.user(17)} Profile</a>
<a href="/dashboard">${icons.dashboard(17)} Dashboard</a>
<a href="/notifications">${icons.bell(17)} Notifications</a>
${role !== "admin" ? html`<a href="/dashboard/products">${icons.search(17)} My listings</a>` : ""}
${role === "buyer" ? html`<a href="/dashboard/seller-verification">${icons.shield(17)} Commissioner access</a>` : ""}
${role === "seller" ? html`<a href="/dashboard/member">${icons.briefcase(17)} Commissioner workspace</a><a href="/dashboard/member/profile">${icons.user(17)} Edit commissioner profile</a><a href="/members/${req.user.id}">${icons.user(17)} Public profile</a>` : ""}
${role === "admin" ? html`<a href="/admin">${icons.shield(17)} Administrator console</a>` : ""}
</nav>
<div class="account-content">
<section class="profile-workspace-card"><div><span class="eyebrow">YOUR WORKSPACE</span><h2>${roleNames[role] || "WasaFi account"}</h2>
<p>${roleDescriptions[role] || "Manage your WasaFi account and marketplace activity."}</p></div>
<a class="btn" href="${workspaceHref}">${workspaceAction}</a></section>
<section class="form-card profile-card" aria-labelledby="profile-card-title">
<div class="profile-section-heading"><div><h2 id="profile-card-title">Profile photo</h2><p class="muted">A clear photo helps people recognize your account.</p></div><span class="profile-photo-status">${avatarUrl ? "PHOTO ADDED" : "NO PHOTO"}</span></div>
${["saved", "removed"].includes(qs(req.query.message)) ? html`<div class="notice" role="status">${qs(req.query.message) === "removed" ? "Profile photo removed." : "Profile photo updated successfully."}</div>` : ""}
${error ? html`<div class="form-error" role="alert">${profileMessages[error] || "Something went wrong."}</div>` : ""}
<form action="/dashboard/profile" method="post" enctype="multipart/form-data" data-avatar-form>
<div class="profile-upload-row">
<button class="profile-preview${avatarUrl ? " is-viewable" : ""}" type="button" data-avatar-preview aria-label="View profile photo" title="View profile photo"${avatarUrl ? "" : " disabled"}>
${avatarUrl ? html`<img class="profile-preview-image" src="${avatarUrl}" alt="${displayName} profile photo">` : html`<span class="profile-preview-fallback" aria-hidden="true">${displayName.slice(0, 1).toUpperCase()}</span>`}
</button>
<div class="profile-identity"><strong>${displayName}</strong><span>${profile?.email || req.user.email}</span><small>${role === "seller" ? "Visible on your account menu and public commissioner profile." : "Visible on your account menu."}</small><small>Click a photo to view it full size.</small></div>
<label class="btn secondary profile-change-button" for="avatar">Choose photo</label>
</div>
<div class="field profile-file-field"><label class="sr-only" for="avatar">Choose profile photo</label>
<input id="avatar" name="avatar" type="file" accept="image/jpeg,image/png,image/webp" required data-avatar-input>
<small class="muted">JPG, PNG or WebP. Maximum file size: 3 MB.</small>
<p class="form-error" data-avatar-warning hidden>Choose a JPG, PNG or WebP image no larger than 3 MB.</p>
<p class="profile-file-name" data-avatar-file-name aria-live="polite">No new photo selected</p></div>
<div class="profile-form-actions"><button class="btn" type="submit">Save profile photo</button>
${avatarUrl ? html`<button class="btn profile-remove-button" type="submit" formaction="/dashboard/profile/remove" formnovalidate data-remove-avatar>Remove photo</button>` : ""}</div>
</form>
<dialog class="profile-image-dialog" data-avatar-viewer aria-labelledby="profile-image-viewer-title">
<div class="profile-image-dialog-content">
<div class="profile-image-dialog-heading"><h2 id="profile-image-viewer-title">Profile photo</h2><button type="button" class="profile-dialog-close" data-avatar-viewer-close aria-label="Close image">×</button></div>
<img data-avatar-viewer-image alt="">
</div>
</dialog>
<dialog class="profile-crop-dialog" data-avatar-crop-dialog aria-labelledby="profile-crop-title">
<div class="profile-crop-content">
<div class="profile-image-dialog-heading"><h2 id="profile-crop-title">Crop profile photo</h2><button type="button" class="profile-dialog-close" data-avatar-crop-cancel aria-label="Cancel">×</button></div>
<p class="profile-crop-help">Drag the photo to position it, then adjust zoom.</p>
<p class="form-error profile-crop-warning" data-avatar-crop-warning hidden></p>
<canvas class="profile-crop-canvas" width="512" height="512" data-avatar-crop-canvas aria-label="Crop preview"></canvas>
<label class="profile-crop-zoom" for="profile-photo-zoom">Zoom<input id="profile-photo-zoom" type="range" min="1" max="3" step="0.01" value="1" data-avatar-zoom></label>
<div class="profile-crop-actions"><button type="button" class="btn secondary" data-avatar-crop-cancel>Cancel</button><button type="button" class="btn" data-avatar-crop-apply>Use this crop</button></div>
</div>
</dialog>
</section>
<section class="profile-account-card" aria-labelledby="account-details-title">
<div class="profile-section-heading"><div><h2 id="account-details-title">Account details</h2><p class="muted">Your sign-in information and marketplace role.</p></div></div>
${role !== "seller" && qs(req.query.message) === "details_saved" ? html`<div class="notice" role="status">Your account details were updated.</div>` : ""}
${role !== "seller" && qs(req.query.error) === "invalid_details" ? html`<div class="form-error" role="alert">Enter a name and a phone number no longer than 40 characters.</div>` : ""}
${role === "seller" ? html`<div class="profile-editor-handoff"><p>Your public nickname, contact details, bio and location are managed together in the commissioner profile editor.</p><a class="btn" href="/dashboard/member/profile">${icons.user(16)} Edit commissioner profile</a></div>` : html`<form action="/dashboard/profile/details" method="post" class="profile-details-form">
<div class="field"><label for="account-display-name">Full name</label><input id="account-display-name" name="display_name" value="${displayName}" required maxlength="150" autocomplete="name"></div>
<div class="field"><label for="account-phone">Phone number</label><input id="account-phone" name="phone" type="tel" value="${profile?.phone || ""}" maxlength="40" autocomplete="tel"></div>
<button class="btn" type="submit">Save account details</button></form>`}
<dl class="profile-details"><div><dt>Email address</dt><dd>${profile?.email || req.user.email}</dd></div>
${role === "seller" ? html`<div><dt>Public contact phone</dt><dd>${profile?.phone || "Not set"}</dd></div>` : ""}
<div><dt>Account type</dt><dd><span class="status">${roleNames[role] || role}</span></dd></div>
<div><dt>Account status</dt><dd><span class="status">${profile?.status || "Unknown"}</span></dd></div>
${role === "seller" ? html`<div><dt>Commissioner access</dt><dd><span class="status">${memberProfileRows[0]?.company_status || memberProfileRows[0]?.verification_status || "Status unavailable"}</span></dd></div>` : ""}</dl>
</section>
<section class="account-danger-card" aria-labelledby="delete-account-title">
<div><h2 id="delete-account-title">Delete account</h2><p>${role === "seller"
  ? "Deleting your account removes your commissioner profile and listings. Company transaction and fee records are retained for accounting, with your account details anonymized. This cannot be undone."
  : "Deleting your account permanently removes your listings, profile and account data. This cannot be undone."}</p></div>
${role === "admin"
  ? html`<p class="muted">Administrator accounts cannot be deleted here. Ask another administrator to manage this account.</p>`
  : html`<form action="/dashboard/profile/delete" method="post" class="delete-account-form">
<div class="field"><label for="delete-confirmation">Type DELETE to confirm</label><input id="delete-confirmation" name="confirmation" required autocomplete="off"></div>
${profile?.password_hash ? html`<div class="field"><label for="delete-password">Current password</label><input id="delete-password" name="password" type="password" required autocomplete="current-password"></div>` : html`<p class="muted">This account uses external sign-in. Type DELETE to confirm.</p>`}
${qs(req.query.error) === "invalid_delete" ? html`<p class="form-error" role="alert">Type DELETE exactly and provide the correct current password.</p>` : ""}
${qs(req.query.error) === "delete_failed" ? html`<p class="form-error" role="alert">The account could not be deleted. Contact an administrator for help.</p>` : ""}
<button class="btn profile-delete-button" type="submit">Delete account permanently</button></form>`}
</section></div></div></main>`,
  });
}));

router.post("/dashboard/profile/details", requireUser, wrap(async (req, res) => {
  if (req.user.role === "seller") return res.redirect("/dashboard/member/profile");
  const displayName = qs(req.body.display_name).trim();
  const phone = qs(req.body.phone).trim();
  if (!displayName || displayName.length > 150 || phone.length > 40) {
    return go(res, "/dashboard/profile", "error", "invalid_details");
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("UPDATE users SET display_name = ?, phone = ? WHERE id = ?", [
      displayName, phone || null, req.user.id,
    ]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  go(res, "/dashboard/profile", "message", "details_saved");
}));

router.post("/dashboard/profile/delete", requireUser, wrap(async (req, res) => {
  if (req.user.role === "admin") return res.redirect("/dashboard/profile");

  const connection = await pool.getConnection();
  let avatarPath = null;
  let sellerPhotoPath = null;
  let productImagePaths = [];
  try {
    await connection.beginTransaction();
    const [users] = await connection.execute(
      "SELECT password_hash, avatar_path FROM users WHERE id = ? FOR UPDATE",
      [req.user.id]
    );
    const account = users[0];
    if (!account || qs(req.body.confirmation) !== "DELETE" ||
        (account.password_hash && !(await bcrypt.compare(qs(req.body.password), account.password_hash)))) {
      await connection.rollback();
      return go(res, "/dashboard/profile", "error", "invalid_delete");
    }

    const [transactions] = await connection.execute(
      "SELECT id FROM company_transactions WHERE member_id = ? LIMIT 1",
      [req.user.id]
    );
    const retainCommissionerLedger = req.user.role === "seller" && transactions.length > 0;

    avatarPath = account.avatar_path;
    const [profiles] = await connection.execute(
      "SELECT profile_image_path FROM seller_profiles WHERE user_id = ? LIMIT 1",
      [req.user.id]
    );
    sellerPhotoPath = profiles[0]?.profile_image_path ?? null;
    const [images] = await connection.execute(
      `SELECT pi.storage_path FROM product_images pi
       JOIN products p ON p.id = pi.product_id WHERE p.seller_id = ?`,
      [req.user.id]
    );
    productImagePaths = images.map((image) => image.storage_path);

    if (retainCommissionerLedger) {
      // Keep the referenced user row as an anonymized tombstone so accounting
      // history and commissioner fee records remain valid after account removal.
      await connection.execute("DELETE FROM products WHERE seller_id = ?", [req.user.id]);
      await connection.execute("DELETE FROM seller_profiles WHERE user_id = ?", [req.user.id]);
      await connection.execute("DELETE FROM product_inquiries WHERE buyer_id = ?", [req.user.id]);
      await connection.execute("DELETE FROM client_product_deals WHERE member_id = ?", [req.user.id]);
      await connection.execute("DELETE FROM member_reviews WHERE member_id = ? OR reviewer_id = ?", [req.user.id, req.user.id]);
      await connection.execute("DELETE FROM business_expense_comments WHERE member_id = ?", [req.user.id]);
      await connection.execute("DELETE FROM business_expense_ideas WHERE member_id = ?", [req.user.id]);
      await connection.execute("DELETE FROM notifications WHERE user_id = ?", [req.user.id]);
      await connection.execute("DELETE FROM reports WHERE reporter_id = ?", [req.user.id]);
      await connection.execute("UPDATE reports SET seller_id = NULL WHERE seller_id = ?", [req.user.id]);
      await connection.execute("UPDATE business_expenses SET member_id = NULL WHERE member_id = ?", [req.user.id]);
      await connection.execute(
        "UPDATE company_transactions SET counterparty_id = NULL, counterparty_name = 'Deleted account', counterparty_contact = '' WHERE counterparty_id = ?",
        [req.user.id]
      );
      await connection.execute("UPDATE commission_fees SET reviewed_by = NULL WHERE reviewed_by = ?", [req.user.id]);
      await connection.execute(
        `UPDATE users SET email = ?, password_hash = NULL, display_name = 'Deleted commissioner',
         phone = NULL, phone_public = 0, avatar_path = NULL, status = 'inactive' WHERE id = ?`,
        [`deleted-${req.user.id}@account.invalid`, req.user.id]
      );
    } else {
      await connection.execute("DELETE FROM users WHERE id = ?", [req.user.id]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    console.error("ACCOUNT DELETION ERROR:", error);
    return go(res, "/dashboard/profile", "error", "delete_failed");
  } finally {
    connection.release();
  }

  if (avatarPath) await deleteFile(PUBLIC_MEDIA_ROOT, avatarPath);
  if (sellerPhotoPath) await deleteFile(PRIVATE_ROOT, sellerPhotoPath);
  await Promise.all(productImagePaths.map((imagePath) => deleteFile(PUBLIC_MEDIA_ROOT, imagePath)));
  destroySession(res);
  res.redirect("/login?message=Account%20deleted%20successfully");
}));

router.post("/dashboard/profile", requireUser, upload(memory(3, 1).single("avatar"), "/dashboard/profile", "invalid_image"), wrap(async (req, res) => {
  const file = req.file;
  if (!file || !file.size) return go(res, "/dashboard/profile", "error", "choose_image");

  const result = await saveImage(PUBLIC_MEDIA_ROOT, `avatars/${req.user.id}`, file.buffer, 3 * 1024 * 1024);
  if (!result.ok) return go(res, "/dashboard/profile", "error", "invalid_image");

  try {
    const [rows] = await pool.execute("SELECT avatar_path FROM users WHERE id = ? LIMIT 1", [req.user.id]);
    const oldPath = rows[0]?.avatar_path ?? null;
    await pool.execute("UPDATE users SET avatar_path = ? WHERE id = ?", [result.relativePath, req.user.id]);
    if (oldPath) await deleteFile(PUBLIC_MEDIA_ROOT, oldPath);
  } catch (error) {
    console.error("AVATAR SAVE ERROR (was users.avatar_path added?):", error);
    await deleteFile(PUBLIC_MEDIA_ROOT, result.relativePath);
    return go(res, "/dashboard/profile", "error", "save_failed");
  }
  go(res, "/dashboard/profile", "message", "saved");
}));

router.post("/dashboard/profile/remove", requireUser, wrap(async (req, res) => {
  const [rows] = await pool.execute("SELECT avatar_path FROM users WHERE id = ? LIMIT 1", [req.user.id]);
  const oldPath = rows[0]?.avatar_path;
  if (!oldPath) return go(res, "/dashboard/profile", "message", "removed");

  await pool.execute("UPDATE users SET avatar_path = NULL WHERE id = ?", [req.user.id]);
  await deleteFile(PUBLIC_MEDIA_ROOT, oldPath);
  go(res, "/dashboard/profile", "message", "removed");
}));

// ---------- My listings ----------
router.get("/dashboard/products", requireUser, wrap(async (req, res) => {
  const [data] = await pool.execute(
    `SELECT p.id, p.title, p.price, p.status, p.location, p.\`condition\` AS product_condition, p.created_at,
            (SELECT pi.storage_path FROM product_images pi
             WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC LIMIT 1) AS image_path
     FROM products p WHERE p.seller_id = ? ORDER BY p.created_at DESC`,
    [req.user.id]
  );
  const [deals] = await pool.execute(
    `SELECT d.id, d.product_id, d.member_id, d.status,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'Commissioner') AS member_name
     FROM client_product_deals d
     JOIN products p ON p.id = d.product_id AND p.seller_id = ?
    JOIN users u ON u.id = d.member_id AND u.role = 'seller' AND u.status = 'active'
    JOIN seller_profiles sp ON sp.user_id = u.id AND sp.verification_status = 'verified'
    JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id AND sr.company_status = 'active'
     WHERE p.status = 'pending_approval'
     ORDER BY d.created_at ASC`,
    [req.user.id]
  );
  const hasAcceptedDeal = (productId) => deals.some((deal) => deal.product_id === productId && deal.status === "accepted");
  const pendingProducts = data.filter((p) => p.status === "pending_approval");
  const availableProducts = data.filter((p) => p.status === "available");
  const roleIsClient = req.user.role === "buyer";
  sendPage(res, req, {
    title: "My listings",
    body: html`<main class="container page-top account-page">
<section class="dashboard-welcome"><div><span class="eyebrow">${roleIsClient ? "CLIENT WORKSPACE" : "COMMISSIONER WORKSPACE"}</span><h1>My listings</h1>
<p>${roleIsClient ? "Track interest, choose a commissioner and manage your product listings." : "Review and manage the products available in your company catalog."}</p></div>
<a class="btn" href="/dashboard/products/new">${icons.laptop(16)} List a product</a></section>
<section class="dashboard-stats" aria-label="Listing overview">
<article class="dashboard-stat"><span class="dashboard-stat-icon">${icons.search(19)}</span><div><span>Total listings</span><strong>${data.length}</strong></div></article>
<article class="dashboard-stat"><span class="dashboard-stat-icon">${icons.dashboard(19)}</span><div><span>${roleIsClient ? "Open for deals" : "Available for sale"}</span><strong>${roleIsClient ? pendingProducts.length : availableProducts.length}</strong></div></article>
<article class="dashboard-stat"><span class="dashboard-stat-icon">${icons.user(19)}</span><div><span>${roleIsClient ? "Commissioner offers" : "Completed sales"}</span><strong>${roleIsClient ? deals.filter((deal) => deal.status === "offer_sent").length : data.filter((p) => p.status === "sold").length}</strong></div></article>
</section>
<section class="listing-section"><div class="dashboard-section-heading"><div><span class="eyebrow">${roleIsClient ? "DEAL ACTIVITY" : "CATALOG"}</span>
<h2>${roleIsClient ? "Client listings open for deals" : "Company product listings"} <span class="section-count">${roleIsClient ? pendingProducts.length : availableProducts.length}</span></h2>
<p class="muted">${roleIsClient ? "Verified commissioners can express interest. You choose who receives an offer; an accepted offer locks the listing until the deal ends." : "Your active listings, with direct links to review or update their details."}</p></div></div>
<div class="listing-management-grid">${pendingProducts.length ? pendingProducts.map((p) => {
  const productDeals = deals.filter((deal) => deal.product_id === p.id);
  return html`<article class="listing-management-card">
<a class="listing-management-image" href="/products/${p.id}" aria-label="Preview ${p.title}">
${p.image_path ? html`<img src="${mediaUrl(p.image_path)}" alt="${p.title}" loading="lazy">` : html`<span>WASAFI</span>`}</a>
<div class="listing-management-content"><div class="listing-management-heading"><div><span class="eyebrow">CLIENT LISTING</span><h3><a href="/products/${p.id}">${p.title}</a></h3></div><span class="status">${p.status.replaceAll("_", " ")}</span></div>
<p class="listing-management-meta">RWF ${Number(p.price).toLocaleString("en-RW")} <span>·</span> ${p.location || "Location not provided"} <span>·</span> ${p.product_condition || "Condition not set"}</p>
<div class="listing-management-actions"><a class="btn secondary" href="/products/${p.id}">Preview listing</a>
${hasAcceptedDeal(p.id) ? html`<span class="notice">The selected commissioner accepted. Editing is locked until purchase or cancellation.</span>` : html`<a class="btn secondary" href="/dashboard/products/${p.id}/edit">Edit listing</a>`}</div>
<div class="listing-interest-list">${productDeals.length
  ? productDeals.map((deal) => html`<div class="listing-interest-row"><div><strong><a href="/members/${deal.member_id}">${deal.member_name}</a></strong><span>Interest: ${deal.status.replaceAll("_", " ")}</span></div>
${deal.status === "interested" && !productDeals.some((other) => ["offer_sent", "accepted"].includes(other.status))
  ? html`<form action="/dashboard/products/${p.id}/offers/${deal.id}" method="post"><button class="btn">Send offer</button></form>`
  : deal.status === "offer_sent" ? html`<form action="/dashboard/products/${p.id}/offers/${deal.id}/cancel" method="post"><span class="status">Awaiting response</span><button class="btn secondary">Withdraw offer</button></form>` : ""}</div>`)
  : html`<p class="muted">No commissioners have expressed interest yet.</p>`}</div></div></article>`;
}) : html`<div class="empty listing-empty"><strong>${roleIsClient ? "No listings are open for deals" : "No company listings yet"}</strong><p>${roleIsClient ? "Add product photos and details to invite commissioner interest." : "Products you purchase from clients will appear here."}</p></div>`}</div></section>
${data.some((p) => p.status !== "pending_approval") ? html`<section class="listing-section"><div class="dashboard-section-heading"><div><span class="eyebrow">HISTORY & INVENTORY</span><h2>${roleIsClient ? "Completed and unavailable listings" : "My company inventory"}</h2></div></div>
<div class="listing-history-list">${data.filter((p) => p.status !== "pending_approval").map((p) => html`<article class="listing-history-row">
<a class="listing-history-image" href="/products/${p.id}">${p.image_path ? html`<img src="${mediaUrl(p.image_path)}" alt="" loading="lazy">` : html`<span>W</span>`}</a>
<div><strong><a href="/products/${p.id}">${p.title}</a></strong><span>${p.location || "Location not provided"} · ${p.product_condition || "Condition not set"}</span></div>
<strong>RWF ${Number(p.price).toLocaleString("en-RW")}</strong><span class="status">${p.status.replaceAll("_", " ")}</span>
<div class="listing-history-actions"><a href="/products/${p.id}">Preview</a>${p.status === "available" ? html`<a href="/dashboard/products/${p.id}/edit">Edit</a>` : ""}</div>
</article>`)}</div></section>` : ""}
</main>`,
  });
}));

router.get("/dashboard/products/:id/edit", requireUser, requireListingAccount, wrap(async (req, res) => {
  const productId = req.params.id;
  if (!UUID_RE.test(productId) || !["buyer", "seller"].includes(req.user.role)) return notFoundPage(req, res);
  const [products] = await pool.execute(
    "SELECT id, title, description, location, category_id, price, `condition`, status FROM products WHERE id = ? AND seller_id = ? LIMIT 1",
    [productId, req.user.id]
  );
  const product = products[0];
  const canEdit = req.user.role === "buyer"
    ? product?.status === "pending_approval"
    : ["available", "suspended"].includes(product?.status);
  if (!canEdit) return notFoundPage(req, res);
  if (req.user.role === "buyer") {
    const [locked] = await pool.execute(
      "SELECT id FROM client_product_deals WHERE product_id = ? AND status = 'accepted' LIMIT 1",
      [productId]
    );
    if (locked.length) return res.redirect(`/products/${productId}`);
  }
  const [cats] = await pool.execute("SELECT id, name, parent_id FROM categories WHERE is_active = 1 ORDER BY name");
  const [imageCounts] = await pool.execute(
    "SELECT COUNT(*) AS image_count FROM product_images WHERE product_id = ?",
    [productId]
  );
  const imageCount = Number(imageCounts[0]?.image_count) || 0;
  const categoryOptions = cats.filter((category) => !category.parent_id).map((parent) => html`<optgroup label="${parent.name}">
    <option value="${parent.id}" ${product.category_id === parent.id ? "selected" : ""}>${parent.name} (all)</option>
    ${cats.filter((category) => category.parent_id === parent.id).map((subcategory) => html`<option value="${subcategory.id}" ${product.category_id === subcategory.id ? "selected" : ""}>${subcategory.name}</option>`)}
  </optgroup>`);
  const error = qs(req.query.error);
  const imageErrors = {
    no_images: "Select at least one photo to upload.",
    too_many_images: "A listing can have no more than 6 photos.",
    file_too_large: "Each photo must be 5 MB or smaller.",
    invalid_image: "Only JPEG, PNG and WebP photos are allowed.",
    upload_failed: "Photo upload failed. Try up to 6 photos, each 5 MB or smaller.",
    image_storage_unavailable: "No photo files could be verified in storage, so no entries were removed.",
  };
  const imageErrorMessage = Object.hasOwn(imageErrors, error) ? imageErrors[error] : "";
  const message = qs(req.query.message);
  const removedCount = Number(qs(req.query.removed));
  const imageStatusMessage = message === "photos_added"
    ? "Photos added to this listing."
    : message === "missing_photos_removed"
      ? Number.isSafeInteger(removedCount) && removedCount > 0
        ? `Removed ${removedCount} missing photo entr${removedCount === 1 ? "y" : "ies"}.`
        : "No missing photos were found."
      : "";
  sendPage(res, req, {
    title: "Edit product",
    body: html`<div class="container page-top"><form action="/dashboard/products/${product.id}/edit" method="post" class="form-card"><h1>Edit product listing</h1>
${error === "invalid" ? html`<div class="form-error" role="alert">Check the listing details and try again.</div>` : ""}
${imageErrorMessage ? html`<div class="form-error" role="alert">${imageErrorMessage}</div>` : ""}
${imageStatusMessage ? html`<div class="notice" role="status">${imageStatusMessage}</div>` : ""}
<div class="field"><label for="edit-title">Product title</label><input id="edit-title" name="title" value="${product.title}" required maxlength="160"></div>
<div class="field"><label for="edit-description">Description</label><textarea id="edit-description" name="description" required maxlength="5000">${product.description}</textarea></div>
<div class="field"><label for="edit-location">Location</label><input id="edit-location" name="location" value="${product.location || ""}" required maxlength="150"></div>
<div class="field"><label for="edit-category">Category / subcategory</label><select id="edit-category" name="category_id" required><option value="">Choose a category</option>${categoryOptions}</select></div>
<div class="field"><label for="edit-price">Price (RWF)</label><input id="edit-price" name="price" type="number" min="0" step="1" value="${product.price}" required></div>
<p class="muted"><b>Condition (fixed):</b> ${String(product.condition).replaceAll("_", " ")}. It cannot be changed.</p><button class="btn">Save changes</button></form>
${imageCount < 6 ? html`<section class="form-card" aria-labelledby="add-product-photos-title">
<h2 id="add-product-photos-title">Add product photos</h2>
<p class="muted">${imageCount} of 6 photos currently listed. New photos will be appended; existing photos will be kept.</p>
<form action="/dashboard/products/${product.id}/images" method="post" enctype="multipart/form-data">
<div class="field"><label for="additional-product-images">Choose more photos</label><input id="additional-product-images" name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple required></div>
<p class="muted">JPEG, PNG or WebP; up to 5 MB per photo. You can add ${6 - imageCount} more.</p>
<button class="btn" type="submit">Add photos</button></form></section>` : ""}
${imageCount > 0 ? html`<section class="form-card" aria-labelledby="remove-missing-photos-title">
<h2 id="remove-missing-photos-title">Repair missing photos</h2>
<p class="muted">Remove photo entries whose files are missing from storage. Working photos will be kept.</p>
<form action="/dashboard/products/${product.id}/images/remove-missing" method="post">
<button class="btn secondary" type="submit">Remove missing photos</button>
</form></section>` : ""}
</div>`,
  });
}));

router.post("/dashboard/products/:id/edit", requireUser, requireListingAccount, wrap(async (req, res) => {
  const productId = req.params.id;
  const title = qs(req.body.title).trim();
  const description = qs(req.body.description).trim();
  const location = qs(req.body.location).trim();
  const categoryId = qs(req.body.category_id);
  const price = Number(req.body.price);
  if (!UUID_RE.test(productId) || !["buyer", "seller"].includes(req.user.role) ||
      !title || title.length > 160 || !description || description.length > 5000 ||
      !location || location.length > 150 || !categoryId || !Number.isFinite(price) || price < 0 || price > 999999999999) {
    return res.redirect(`/dashboard/products/${encodeURIComponent(productId)}/edit?error=invalid`);
  }
  const [categories] = await pool.execute("SELECT id FROM categories WHERE id = ? AND is_active = 1 LIMIT 1", [categoryId]);
  if (!categories.length) return res.redirect(`/dashboard/products/${productId}/edit?error=invalid`);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [products] = await connection.execute(
      "SELECT id, status FROM products WHERE id = ? AND seller_id = ? FOR UPDATE",
      [productId, req.user.id]
    );
    const product = products[0];
    const canEdit = req.user.role === "buyer"
      ? product?.status === "pending_approval"
      : ["available", "suspended"].includes(product?.status);
    if (!canEdit) {
      await connection.rollback();
      return notFoundPage(req, res);
    }
    if (req.user.role === "buyer") {
      const [locked] = await connection.execute(
        "SELECT id FROM client_product_deals WHERE product_id = ? AND status = 'accepted' LIMIT 1 FOR UPDATE",
        [productId]
      );
      if (locked.length) {
        await connection.rollback();
        return res.redirect(`/products/${productId}`);
      }
    }
    await connection.execute(
      "UPDATE products SET title = ?, description = ?, location = ?, category_id = ?, price = ? WHERE id = ? AND seller_id = ?",
      [title, description, location, categoryId, price, productId, req.user.id]
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/products");
}));

router.post(
  "/dashboard/products/:id/images",
  requireUser,
  requireListingAccount,
  upload(memory(5, 6).array("images", 6), (req) => `/dashboard/products/${encodeURIComponent(req.params.id)}/edit`, "upload_failed"),
  wrap(async (req, res) => {
    const productId = req.params.id;
    const editPath = `/dashboard/products/${encodeURIComponent(productId)}/edit`;
    if (!UUID_RE.test(productId) || !["buyer", "seller"].includes(req.user.role)) return notFoundPage(req, res);

    const files = (req.files || []).filter((file) => file.size > 0);
    if (!files.length) return go(res, editPath, "error", "no_images");

    const connection = await pool.getConnection();
    const savedPaths = [];
    try {
      await connection.beginTransaction();
      const [products] = await connection.execute(
        "SELECT id, status FROM products WHERE id = ? AND seller_id = ? FOR UPDATE",
        [productId, req.user.id]
      );
      const product = products[0];
      const canEdit = req.user.role === "buyer"
        ? product?.status === "pending_approval"
        : ["available", "suspended"].includes(product?.status);
      if (!canEdit) {
        await connection.rollback();
        return notFoundPage(req, res);
      }
      if (req.user.role === "buyer") {
        const [locked] = await connection.execute(
          "SELECT id FROM client_product_deals WHERE product_id = ? AND status = 'accepted' LIMIT 1 FOR UPDATE",
          [productId]
        );
        if (locked.length) {
          await connection.rollback();
          return res.redirect(`/products/${productId}`);
        }
      }

      const [imageCounts] = await connection.execute(
        `SELECT COUNT(*) AS image_count, COALESCE(MAX(sort_order), -1) AS max_sort_order
         FROM product_images WHERE product_id = ?`,
        [productId]
      );
      const imageCount = Number(imageCounts[0]?.image_count) || 0;
      if (imageCount + files.length > 6) {
        await connection.rollback();
        return go(res, editPath, "error", "too_many_images");
      }

      let sortOrder = Number(imageCounts[0]?.max_sort_order ?? -1) + 1;
      for (const file of files) {
        const result = await saveImage(
          PUBLIC_MEDIA_ROOT,
          `products/${req.user.id}/${productId}`,
          file.buffer,
          5 * 1024 * 1024
        );
        if (!result.ok) {
          await connection.rollback();
          await Promise.all(savedPaths.map((imagePath) => deleteFile(PUBLIC_MEDIA_ROOT, imagePath)));
          return go(res, editPath, "error", result.reason === "too_large" ? "file_too_large" : "invalid_image");
        }
        savedPaths.push(result.relativePath);
        await connection.execute(
          "INSERT INTO product_images (id, product_id, storage_path, image_name, sort_order) VALUES (UUID(), ?, ?, ?, ?)",
          [productId, result.relativePath, String(file.originalname || "photo").slice(0, 255), sortOrder++]
        );
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      await Promise.all(savedPaths.map((imagePath) => deleteFile(PUBLIC_MEDIA_ROOT, imagePath)));
      throw error;
    } finally {
      connection.release();
    }

    res.redirect(`${editPath}?message=photos_added`);
  })
);

router.post("/dashboard/products/:id/images/remove-missing", requireUser, requireListingAccount, wrap(async (req, res) => {
  const productId = req.params.id;
  const editPath = `/dashboard/products/${encodeURIComponent(productId)}/edit`;
  if (!UUID_RE.test(productId) || !["buyer", "seller"].includes(req.user.role)) return notFoundPage(req, res);

  const connection = await pool.getConnection();
  let removedCount = 0;
  try {
    await connection.beginTransaction();
    const [products] = await connection.execute(
      "SELECT id, status FROM products WHERE id = ? AND seller_id = ? FOR UPDATE",
      [productId, req.user.id]
    );
    const product = products[0];
    const canEdit = req.user.role === "buyer"
      ? product?.status === "pending_approval"
      : ["available", "suspended"].includes(product?.status);
    if (!canEdit) {
      await connection.rollback();
      return notFoundPage(req, res);
    }
    if (req.user.role === "buyer") {
      const [locked] = await connection.execute(
        "SELECT id FROM client_product_deals WHERE product_id = ? AND status = 'accepted' LIMIT 1 FOR UPDATE",
        [productId]
      );
      if (locked.length) {
        await connection.rollback();
        return res.redirect(`/products/${productId}`);
      }
    }

    const [images] = await connection.execute(
      "SELECT id, storage_path FROM product_images WHERE product_id = ? ORDER BY sort_order ASC",
      [productId]
    );
    const missingImages = [];
    let availableImageCount = 0;
    for (const image of images) {
      const storagePath = String(image.storage_path || "");
      if (/^https?:\/\//i.test(storagePath) || storagePath.startsWith("/")) {
        availableImageCount += 1;
        continue;
      }
      if (await imageFileExists(PUBLIC_MEDIA_ROOT, image.storage_path)) {
        availableImageCount += 1;
        continue;
      }
      missingImages.push(image.id);
    }
    if (images.length > 0 && availableImageCount === 0) {
      await connection.rollback();
      return go(res, editPath, "error", "image_storage_unavailable");
    }
    for (const imageId of missingImages) {
      await connection.execute(
        "DELETE FROM product_images WHERE id = ? AND product_id = ?",
        [imageId, productId]
      );
    }
    removedCount = missingImages.length;
    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }

  res.redirect(`${editPath}?message=missing_photos_removed&removed=${removedCount}`);
}));

// ---------- New product ----------
router.get("/dashboard/products/new", requireUser, requireListingAccount, wrap(async (req, res) => {
  const [cats] = await pool.execute("SELECT id, name, parent_id FROM categories WHERE is_active = 1 ORDER BY name");
  const smartphoneCategoryId = cats.find((category) => category.name === "Phones and smartphones")?.id || "";
  const laptopCategoryId = cats.find((category) => category.name === "Laptops and computers")?.id || "";
  const categoryOptions = cats.filter((category) => !category.parent_id).map((parent) => html`<optgroup label="${parent.name}">
    <option value="${parent.id}">${parent.name} (all)</option>
    ${cats.filter((category) => category.parent_id === parent.id).map((subcategory) => html`<option value="${subcategory.id}">${subcategory.name}</option>`)}
  </optgroup>`);
  const error = qs(req.query.error);
  sendPage(res, req, {
    title: "New product",
    body: html`<main class="container page-top product-create-page">
<header class="product-create-heading"><div><span class="eyebrow">CLIENT PRODUCT</span><h1>Create a product listing</h1>
<p class="muted">Share clear details and photos so commissioners can review your product and make an offer.</p></div>
<a class="btn secondary" href="/dashboard/products">My listings</a></header>
<form action="/dashboard/products/new" method="post" enctype="multipart/form-data" class="form-card product-listing-form" data-product-upload-form novalidate>
<ol class="product-form-stepper" aria-label="Listing steps" data-form-stepper>
<li><button type="button" class="is-current" aria-current="step" data-form-step-link="1"><span>01</span>Category</button></li>
<li><button type="button" data-form-step-link="2" disabled><span>02</span>Details</button></li>
<li><button type="button" data-form-step-link="3" disabled><span>03</span>Photos &amp; publish</button></li>
</ol>
${error ? html`<div class="form-error product-form-error" role="alert">${error}</div>` : ""}
<section class="product-form-step" data-form-step="1" aria-labelledby="product-step-one-title">
<header class="product-form-step-heading"><span>STEP 1 OF 3</span><h2 id="product-step-one-title" tabindex="-1">Choose a category</h2><p>Choose a laptop to search model specifications, or a smartphone to verify its IMEI.</p></header>
<div class="field product-category-field"><label for="product-category">Category / subcategory</label><select id="product-category" name="category_id" required data-smartphone-category="${smartphoneCategoryId}" data-laptop-category="${laptopCategoryId}"><option value="">Choose a category</option>${categoryOptions}</select></div>
<div class="field product-phone-imei" data-phone-imei-section hidden><label for="product-imei">Phone IMEI</label><div class="product-phone-imei-controls"><input id="product-imei" name="phone_imei" inputmode="numeric" autocomplete="off" pattern="[0-9]{15}" minlength="15" maxlength="15" aria-describedby="phone-imei-help"><button class="btn secondary" type="button" data-phone-lookup>Verify IMEI</button></div><small id="phone-imei-help" class="muted">Enter the 15-digit IMEI. We check its first 8 digits against the phone catalog. The full IMEI is not saved.</small><p class="phone-lookup-status" data-phone-lookup-status aria-live="polite"></p><div class="product-phone-specs" data-phone-specs hidden><strong>Detected phone specs</strong><p data-phone-specs-value></p></div></div>
<div class="field product-laptop-model-field" data-laptop-model-section hidden><label for="laptop-model-search">Search laptop model</label><div class="laptop-search-control"><span class="laptop-search-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.2 4.2"></path></svg></span><input id="laptop-model-search" class="laptop-model-search-input" type="search" autocomplete="off" placeholder="Type a brand or model name" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="laptop-model-suggestions" aria-describedby="laptop-model-help"><div id="laptop-model-suggestions" class="laptop-model-suggestions" role="listbox" aria-label="Laptop model suggestions" hidden></div></div><input id="laptop-model-id" type="hidden" name="laptop_model_id"><small id="laptop-model-help" class="muted">Type at least two characters and choose a suggested model. Its non-price specifications are saved with the listing.</small><p class="laptop-lookup-status" data-laptop-lookup-status aria-live="polite"></p><div class="laptop-specs-preview" data-laptop-specs hidden><strong>Selected model specifications</strong><pre data-laptop-specs-value></pre></div></div>
<div class="notice product-private-notice">Your listing is shared privately with verified commissioners and administrators. You choose who receives an offer. Once the selected commissioner accepts, editing is locked until the deal is completed or cancelled.</div>
<div class="product-form-step-actions"><span>Choose a category to continue.</span><button class="btn" type="button" data-step-next="1">Continue to details</button></div>
</section>
<section class="product-form-step" data-form-step="2" aria-labelledby="product-step-two-title" hidden>
<header class="product-form-step-heading"><span>STEP 2 OF 3</span><h2 id="product-step-two-title" tabindex="-1">Add product details</h2><p>Enter clear, accurate information so commissioners can assess the listing.</p></header>
<div class="field" data-product-title-field><label for="product-title" data-product-title-label>Product title</label><input id="product-title" name="title" required maxlength="140"></div>
<div class="field product-description-field"><label for="product-description" data-product-description-label>Description</label><textarea id="product-description" name="description" required></textarea></div>
<div class="field"><label for="product-location">Location</label><input id="product-location" name="location" required maxlength="150"></div>
<div class="field"><label for="product-price">Price (RWF)</label><input id="product-price" name="price" type="number" min="0" step="1" required></div>
<div class="field"><label for="product-condition">Condition</label><select id="product-condition" name="condition" required><option value="used">Used</option><option value="new">New</option><option value="refurbished">Refurbished</option><option value="not_applicable">Not applicable</option></select></div>
<div class="product-form-step-actions"><button class="btn secondary" type="button" data-step-back="2">Back to category</button><button class="btn" type="button" data-step-next="2">Continue to photos</button></div>
</section>
<section class="product-form-step" data-form-step="3" aria-labelledby="product-step-three-title" hidden>
<header class="product-form-step-heading"><span>STEP 3 OF 3</span><h2 id="product-step-three-title" tabindex="-1">Photos and publish</h2><p>Photos help commissioners evaluate condition and detail. They are optional for IMEI-verified phones.</p></header>
<section class="product-photo-upload"><div class="product-photo-upload-heading"><div><h2>Product photos</h2>
<p class="muted">Add up to 6 images; two clear angles are recommended. Images are resized and compressed before upload.</p></div><span class="photo-upload-count">1–6 photos</span></div>
<p class="muted" data-phone-photo-note hidden>Photos are optional after the phone IMEI is verified.</p>
<input id="product-images" class="photo-file-input" type="file" name="images" accept="image/jpeg,image/png,image/webp" multiple required data-max="6" data-max-source-size="15728640">
<label class="photo-drop-zone" for="product-images"><span class="photo-upload-icon">${icons.laptop(24)}</span><strong>Choose product photos</strong><small>JPG, PNG or WebP · up to 15 MB per original photo</small></label>
<p class="upload-processing-status" data-image-status aria-live="polite">Photos are optimized in your browser before they are sent.</p>
<p class="form-error" data-image-warning role="alert" hidden>You selected more than 6 photos. Please select 6 or fewer.</p>
<div class="upload-preview-grid" data-image-previews></div>
</section><div class="product-form-step-actions product-form-final-actions"><button class="btn secondary" type="button" data-step-back="3">Back to details</button><button class="btn" type="submit" data-product-submit>Publish listing for commissioners</button></div>
</section></form></main>`,
  });
}));

router.get("/dashboard/products/laptop-suggestions", requireUser, requireListingAccount, (req, res) => {
  res.set("Cache-Control", "no-store");
  return res.json({ suggestions: searchLaptopModels(qs(req.query.q)) });
});

router.get("/dashboard/products/laptop-model/:id", requireUser, requireListingAccount, (req, res) => {
  res.set("Cache-Control", "no-store");
  const model = findLaptopModelById(req.params.id);
  if (!model) return res.status(404).json({ found: false, message: "Choose a laptop from the suggestions." });
  return res.json({
    found: true,
    id: model.id,
    name: model.name,
    specifications: formatLaptopSpecifications(model),
  });
});

router.post("/dashboard/products/phone-lookup", requireUser, requireListingAccount, wrap(async (req, res) => {
  const categoryId = qs(req.body.category_id);
  const imei = qs(req.body.imei).trim();
  res.set("Cache-Control", "no-store");
  if (!UUID_RE.test(categoryId) || !isValidImei(imei)) {
    return res.status(400).json({ found: false, message: "Enter a valid 15-digit IMEI." });
  }
  const [categories] = await pool.execute(
    "SELECT id FROM categories WHERE id = ? AND name = 'Phones and smartphones' AND is_active = 1 LIMIT 1",
    [categoryId]
  );
  if (!categories.length) return res.status(400).json({ found: false, message: "Choose Phones and smartphones first." });

  const device = await findPhoneByTac(imei.slice(0, 8));
  if (!device) {
    return res.status(404).json({
      found: false,
      message: "Phone model not found in our catalog. This phone cannot be listed online; please arrange an offline sale.",
    });
  }
  return res.json({
    found: true,
    brand: device.brand,
    modelDetails: device.model_details,
    title: phoneListingTitle(device.brand, device.model_details),
  });
}));

const CONDITIONS = ["new", "used", "refurbished", "not_applicable"];

router.post("/dashboard/products/new", requireUser, requireListingAccount, upload(memory(5, 6).array("images", 6), "/dashboard/products/new"), wrap(async (req, res) => {
  const back = (msg) => go(res, "/dashboard/products/new", "error", msg);
  const user = req.user;

  let title = qs(req.body.title).trim();
  let description = qs(req.body.description).trim();
  const location = qs(req.body.location).trim();
  const categoryId = qs(req.body.category_id);
  const phoneImei = qs(req.body.phone_imei).trim();
  const condition = qs(req.body.condition);
  const price = Number(req.body.price);
  const files = (req.files || []).filter((f) => f.size > 0);

  if (!location || location.length > 150 || !categoryId ||
      !CONDITIONS.includes(condition) || !Number.isFinite(price) || price < 0 || price > 999999999999) {
    return back("Please check the form");
  }

  const [cat] = await pool.execute("SELECT id, name FROM categories WHERE id = ? AND is_active = 1 LIMIT 1", [categoryId]);
  if (!cat.length) return back("Please choose a valid category");
  const isSmartphone = cat[0].name === "Phones and smartphones";
  const isLaptop = cat[0].name === "Laptops and computers";
  if (isLaptop) {
    const model = findLaptopModelById(qs(req.body.laptop_model_id));
    if (!model) return back("Choose a laptop from the suggestions.");
    title = model.name;
    description = [
      formatLaptopSpecifications(model),
      description ? `Seller notes:\n${description}` : "",
    ].filter(Boolean).join("\n\n");
    if (title.length > 160) return back("The selected laptop name is too long to save");
  } else if (isSmartphone) {
    if (!description) return back("Please enter a product description");
    if (!isValidImei(phoneImei)) return back("Enter a valid 15-digit phone IMEI");
    const device = await findPhoneByTac(phoneImei.slice(0, 8));
    if (!device) return back("Phone model not found in our catalog. Please arrange an offline sale.");
    title = phoneListingTitle(device.brand, device.model_details);
    description = `${description}\n\nVerified phone model: ${device.brand}. ${device.model_details} (TAC ${phoneImei.slice(0, 8)}).`;
    if (description.length > 5000) return back("Phone details and description are too long");
  } else {
    if (!description || description.length > 5000) return back("Please enter a valid product description");
    if (!title || title.length > 160) return back("Please enter a valid product title");
  }
  if (description.length > 5000) return back("Laptop specifications and listing notes are too long");
  if (files.length > 6 || (!isSmartphone && files.length < 1)) {
    return back(isSmartphone ? "Select no more than 6 photos" : "Select between 1 and 6 photos");
  }

  const productId = randomUUID();
  const saved = [];
  const records = [];
  let errorMessage = null;

  for (const file of files) {
    const result = await saveImage(PUBLIC_MEDIA_ROOT, `products/${user.id}/${productId}`, file.buffer, 5 * 1024 * 1024);
    if (!result.ok) {
      errorMessage = result.reason === "too_large" ? "Each photo must be 5MB or smaller" : "Only JPEG, PNG and WebP photos are allowed";
      break;
    }
    saved.push(result.relativePath);
    records.push({ path: result.relativePath, name: String(file.originalname || "photo").slice(0, 255) });
  }

  if (!errorMessage) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute(
        `INSERT INTO products (id, seller_id, category_id, title, description, location, price, currency, \`condition\`, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'RWF', ?, ?)`,
        [productId, user.id, categoryId, title, description, location, price, condition,
          user.role === "seller" || user.role === "admin" ? "available" : "pending_approval"]
      );
      for (const [i, r] of records.entries()) {
        await conn.execute(
          "INSERT INTO product_images (id, product_id, storage_path, image_name, sort_order) VALUES (UUID(), ?, ?, ?, ?)",
          [productId, r.path, r.name, i]
        );
      }
      if (user.role === "buyer") {
        const [members] = await conn.execute(
          `SELECT u.id FROM users u
           JOIN seller_profiles sp ON sp.user_id = u.id AND sp.verification_status = 'verified'
           JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id AND sr.company_status = 'active'
           WHERE u.role = 'seller' AND u.status = 'active'`
        );
        for (const member of members) {
          await insertNotification(conn, {
            userId: member.id,
            type: "client_product_created",
            title: "New client product",
            message: `A client listed "${title}" for commissioner deals.`,
            href: "/dashboard/member",
          });
        }
        await notifyAdministrators(conn, {
          type: "client_product_created",
          title: "New client product listing",
          message: `"${title}" was submitted for commissioner deals.`,
          href: "/admin#admin-client-products",
        });
      }
      await conn.commit();
    } catch (error) {
      await conn.rollback().catch(() => {});
      console.error("PRODUCT SAVE ERROR:", error);
      errorMessage = "Could not save product";
    } finally {
      conn.release();
    }
  }

  if (errorMessage) {
    await Promise.all(saved.map((p) => deleteFile(PUBLIC_MEDIA_ROOT, p)));
    return back(errorMessage);
  }
  res.redirect("/dashboard/products");
}));

// ---------- Commissioner workspace ----------
const requireCompanyMember = (req, res, next) => {
  if (req.user?.role !== "seller") return res.redirect("/dashboard");
  return requireSeller(req, res, next);
};

router.get("/dashboard/member", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const memberId = req.user.id;
  const memberMessages = {
    inquiry_accepted: "Inquiry accepted. When the deal is complete, enter the agreed sale amount to record the sale.",
    inquiry_closed: "The inquiry was closed.",
    inquiry_sale_recorded: "Deal completed. The sale was recorded and administrators were notified.",
    expense_comment_added: "Your expense comment was shared with administrators and commissioners.",
    expense_idea_added: "Your expense idea was shared with administrators and commissioners.",
    fee_submitted: "Your payment reference was submitted for administrator approval.",
    fee_notified: "The company fee was approved.",
    fee_rejected: "The payment needs attention. Review the administrator's note and resubmit.",
    interest_sent: "Your interest was sent to the client.",
    offer_accepted: "You accepted the client's offer. The listing is locked until you complete the purchase or cancel the deal.",
    offer_declined: "You declined the client's offer.",
    deal_cancelled: "The deal was cancelled and the client can edit the listing again.",
    purchase_recorded: "Purchase completed. The product is now available in your company listings.",
    sale_recorded: "Sale saved and product marked sold.",
    transaction_recorded: "Offline transaction saved.",
    expense_recorded: "Business expense saved.",
    listing_updated: "Listing status updated.",
    product_unavailable: "That product is no longer available for this action.",
    deal_unavailable: "That offer is no longer available.",
    purchase_already_used: "That purchase cost is already linked to a sale.",
  };
  const memberErrors = {
    invalid_expense_comment: "Enter an expense comment up to 2,000 characters.",
    invalid_expense_idea: "Enter an expense idea up to 2,000 characters.",
    invalid_fee_reference: "Enter a payment reference or note up to 255 characters.",
    fee_unavailable: "That company fee is not awaiting a payment update.",
    expense_unavailable: "That business expense is no longer available for comments.",
    invalid_inquiry_sale: "Enter a valid sale amount greater than zero.",
    inquiry_unavailable: "This inquiry or listing is no longer available for a sale.",
    inquiry_already_accepted: "Another inquiry has already been accepted for this listing.",
    invalid_purchase: "Enter a valid purchase amount.",
    invalid_sale: "Check the buyer name, contact, sale amount and purchase-cost selection.",
    invalid_status: "That listing status is not valid.",
    invalid_transaction: "Check the offline transaction details.",
    invalid_expense: "Check the expense details.",
  };
  const [inquiries] = await pool.execute(
    `SELECT i.id, i.message, i.status, i.created_at, p.id AS product_id, p.title, p.currency,
            u.id AS buyer_id, u.display_name, u.phone, u.email
     FROM product_inquiries i
     JOIN products p ON p.id = i.product_id
     JOIN users u ON u.id = i.buyer_id
     WHERE p.seller_id = ? AND i.status <> 'closed'
     ORDER BY i.created_at DESC LIMIT 100`,
    [memberId]
  );
  const [clientProducts] = await pool.execute(
    `SELECT p.id, p.title, p.price, p.currency, p.location, p.created_at,
            p.\`condition\` AS product_condition,
            (SELECT pi.storage_path FROM product_images pi
             WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC LIMIT 1) AS image_path,
            u.id AS client_id, u.display_name, u.phone, u.email,
            d.id AS deal_id, d.status AS deal_status,
            EXISTS (
              SELECT 1 FROM client_product_deals accepted
              WHERE accepted.product_id = p.id AND accepted.status = 'accepted'
            ) AS deal_locked
     FROM products p JOIN users u ON u.id = p.seller_id
     LEFT JOIN client_product_deals d ON d.product_id = p.id AND d.member_id = ?
     WHERE p.status = 'pending_approval' AND u.role = 'buyer' AND u.status = 'active'
     ORDER BY p.created_at ASC LIMIT 100`,
    [memberId]
  );
  const [myProducts] = await pool.execute(
    `SELECT p.id, p.title, p.price, p.currency, p.status, p.location,
            (SELECT pi.storage_path FROM product_images pi
             WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC LIMIT 1) AS image_path
     FROM products p WHERE p.seller_id = ? ORDER BY p.created_at DESC LIMIT 100`,
    [memberId]
  );
  const [purchases] = await pool.execute(
    `SELECT t.id, t.counterparty_name, t.amount, t.currency, t.occurred_at,
            COALESCE(p.title, t.item_description, 'Offline purchase') AS title
     FROM company_transactions t LEFT JOIN products p ON p.id = t.product_id
     WHERE t.member_id = ? AND t.direction = 'purchase'
       AND NOT EXISTS (SELECT 1 FROM company_transactions s WHERE s.purchase_transaction_id = t.id)
     ORDER BY t.occurred_at DESC`,
    [memberId]
  );
  const [transactions] = await pool.execute(
    `SELECT t.direction, t.counterparty_name, t.counterparty_contact, t.amount,
            t.currency, t.occurred_at, COALESCE(p.title, t.item_description, 'Offline transaction') AS title
     FROM company_transactions t LEFT JOIN products p ON p.id = t.product_id
     WHERE t.member_id = ? ORDER BY t.occurred_at DESC LIMIT 50`,
    [memberId]
  );
  const [businessExpenses] = await pool.execute(
    `SELECT e.id, e.description, e.amount, e.currency, e.expense_date,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'Company') AS created_by
     FROM business_expenses e
     LEFT JOIN users u ON u.id = e.member_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     ORDER BY e.expense_date DESC, e.created_at DESC LIMIT 100`
  );
  const [expenseComments] = await pool.execute(
    `SELECT c.expense_id, c.comment, c.created_at,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'Commissioner') AS member_name
     FROM business_expense_comments c
     JOIN users u ON u.id = c.member_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     ORDER BY c.created_at ASC LIMIT 500`
  );
  const [expenseIdeas] = await pool.execute(
    `SELECT i.idea, i.created_at,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'Commissioner') AS member_name
     FROM business_expense_ideas i
     JOIN users u ON u.id = i.member_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     ORDER BY i.created_at DESC LIMIT 100`
  );
  const [commissionFees] = await pool.execute(
    `SELECT f.id, f.sale_amount, f.fee_amount, f.currency, f.status, f.payment_reference,
            f.admin_note, f.created_at, f.submitted_at,
            COALESCE(p.title, t.item_description, 'Commissioner sale') AS sale_description
     FROM commission_fees f
     JOIN company_transactions t ON t.id = f.sale_transaction_id
     LEFT JOIN products p ON p.id = t.product_id
     WHERE f.commissioner_id = ? ORDER BY f.created_at DESC LIMIT 100`,
    [memberId]
  );

  sendPage(res, req, {
    title: "Commissioner workspace",
    body: html`<main class="container page-top account-page commissioner-workspace">
<section class="dashboard-welcome"><div><span class="eyebrow">COMMISSIONER DESK</span><h1>Commissioner workspace</h1>
<p>Manage client deals, review product inquiries and keep your company inventory moving.</p></div>
<div class="account-heading-actions"><a class="btn secondary" href="/dashboard/member/profile">${icons.user(16)} Edit public profile</a><a class="btn" href="/members/${memberId}">${icons.user(16)} Preview profile</a></div></section>
${memberMessages[qs(req.query.message)] ? html`<div class="notice" role="status">${memberMessages[qs(req.query.message)]}</div>` : ""}
${memberErrors[qs(req.query.error)] ? html`<div class="form-error" role="alert">${memberErrors[qs(req.query.error)]}</div>` : ""}
<section class="dashboard-stats commissioner-stats" aria-label="Commissioner activity">
<article class="dashboard-stat"><span class="dashboard-stat-icon">${icons.search(19)}</span><div><span>Client listings to review</span><strong>${clientProducts.length}</strong></div></article>
<article class="dashboard-stat"><span class="dashboard-stat-icon">${icons.bell(19)}</span><div><span>Offers awaiting you</span><strong>${clientProducts.filter((p) => p.deal_status === "offer_sent").length}</strong></div></article>
<article class="dashboard-stat"><span class="dashboard-stat-icon">${icons.user(19)}</span><div><span>Open inquiries</span><strong>${inquiries.length}</strong></div></article>
<article class="dashboard-stat"><span class="dashboard-stat-icon">${icons.laptop(19)}</span><div><span>Available inventory</span><strong>${myProducts.filter((p) => p.status === "available").length}</strong></div></article>
</section>
<section class="commissioner-dashboard-section"><div class="dashboard-section-heading"><div><span class="eyebrow">CLIENT DEALS</span><h2>Products open for a deal <span class="section-count">${clientProducts.length}</span></h2>
<p class="muted">Express interest in a client listing. The client selects one commissioner and sends an offer; only that commissioner can accept and complete the purchase.</p></div></div>
<div class="commissioner-deal-grid">
${clientProducts.length ? clientProducts.map((p) => html`<article class="commissioner-deal-card">
<a class="commissioner-deal-image" href="/products/${p.id}" aria-label="Preview ${p.title}">
${p.image_path ? html`<img src="${mediaUrl(p.image_path)}" alt="${p.title}" loading="lazy">` : html`<span>WASAFI</span>`}
</a><div class="commissioner-deal-body"><div class="listing-management-heading"><div><span class="eyebrow">CLIENT LISTING</span><h3>${p.title}</h3></div>
${p.deal_status === "offer_sent" ? html`<span class="status">OFFER RECEIVED</span>` : p.deal_status === "accepted" ? html`<span class="status">DEAL ACCEPTED</span>` : html`<span class="status">OPEN</span>`}</div>
<p class="commissioner-deal-price">${p.currency} ${Number(p.price).toLocaleString("en-RW")}</p>
<p class="listing-management-meta">${p.location || "Location not provided"} <span>·</span> ${p.product_condition || "Condition not set"}</p>
<p class="muted commissioner-client-meta">From ${p.display_name || "Client"} · ${p.phone || p.email || "No contact"} · ${new Date(p.created_at).toLocaleDateString("en-RW")}</p>
<a class="commissioner-view-link" href="/products/${p.id}">Review product details →</a>
${p.deal_status === "accepted" ? html`<p class="notice">Offer accepted. Client edits are locked.</p>
<form action="/dashboard/member/products/${p.id}/purchase" method="post" class="field"><label for="purchase-${p.id}">Purchase price paid to client (RWF)</label><input id="purchase-${p.id}" name="amount" type="number" min="0.01" step="0.01" required><button class="btn">Complete purchase and add to my listings</button></form>
<form action="/dashboard/member/products/${p.id}/deal" method="post"><button class="btn secondary" name="decision" value="cancel">Cancel deal</button></form>` :
  p.deal_locked ? html`<p class="muted">Another commissioner has accepted this deal.</p>` :
  p.deal_status === "interested" ? html`<p class="status">Interest sent to client</p>` :
  p.deal_status === "offer_sent" ? html`<form action="/dashboard/member/products/${p.id}/deal" method="post">
<button class="btn" name="decision" value="accept">Accept client's offer</button>
<button class="btn secondary" name="decision" value="decline">Decline offer</button></form>` :
  ["declined", "cancelled"].includes(p.deal_status) ? html`<p class="muted">Your previous interest is closed.</p><form action="/dashboard/member/products/${p.id}/interest" method="post"><button class="btn secondary">Express interest again</button></form>` :
  html`<form action="/dashboard/member/products/${p.id}/interest" method="post"><button class="btn">Express interest</button></form>`}</div></article>`)
  : html`<div class="empty"><strong>No client products are available right now</strong><p>We’ll notify you when a new listing is published.</p></div>`}</div></section>
<section class="commissioner-dashboard-section"><div class="dashboard-section-heading"><div><span class="eyebrow">CUSTOMER SUPPORT</span><h2>Purchase inquiries <span class="section-count">${inquiries.length}</span></h2><p class="muted">Follow up with clients interested in your company listings.</p></div></div><div class="panel">
${inquiries.length ? inquiries.map((i) => html`<div class="employee-row inquiry-management-row"><div><strong><a href="/products/${i.product_id}">${i.title}</a></strong>
<span>From ${i.display_name || "Client"} · ${i.phone || i.email} · ${new Date(i.created_at).toLocaleString("en-RW")}</span><p>${i.message}</p>
<span class="status">${i.status === "contacted" ? "Deal accepted · in progress" : "New inquiry"}</span></div>
${i.status === "contacted" ? html`<div class="inquiry-deal-actions">
<details class="inquiry-completion"><summary class="btn">Mark deal done</summary>
<form action="/dashboard/member/inquiries/${i.id}/complete" method="post" class="inquiry-sale-form">
<label for="inquiry-amount-${i.id}">Sale amount</label>
<input id="inquiry-amount-${i.id}" name="amount" type="number" min="0.01" step="0.01" placeholder="${i.currency || "RWF"}" required>
<button class="btn">Record sale</button></form></details>
<form action="/dashboard/member/inquiries/${i.id}/status" method="post"><input type="hidden" name="status" value="closed"><button class="btn secondary">Close without sale</button></form>
</div>` : html`<form action="/dashboard/member/inquiries/${i.id}/status" method="post" class="inquiry-deal-actions">
<button class="btn" name="status" value="contacted">Accept inquiry</button>
<button class="btn secondary" name="status" value="closed">Close inquiry</button></form>`}</div>`) : html`<p class="muted">No customers have asked about your listings yet.</p>`}
</div></section>
<section class="commissioner-dashboard-section"><div class="dashboard-section-heading"><div><span class="eyebrow">YOUR CATALOG</span><h2>Company inventory <span class="section-count">${myProducts.length}</span></h2><p class="muted">Products purchased for the company and available for resale.</p></div></div><div class="commissioner-inventory-list">${myProducts.length ? myProducts.map((p) => html`<article class="commissioner-inventory-row">
<a class="listing-history-image" href="/products/${p.id}">${p.image_path ? html`<img src="${mediaUrl(p.image_path)}" alt="" loading="lazy">` : html`<span>W</span>`}</a>
<div class="commissioner-inventory-copy"><strong><a href="/products/${p.id}">${p.title}</a></strong><span>${p.location || "Location not provided"} · ${p.status.replaceAll("_", " ")}</span></div>
<strong>${p.currency} ${Number(p.price).toLocaleString("en-RW")}</strong>
${["available", "suspended"].includes(p.status) ? html`<p><a class="btn secondary" href="/dashboard/products/${p.id}/edit">Edit listing (condition cannot be changed)</a></p>` : ""}
${p.status === "available" ? html`<form action="/dashboard/member/products/${p.id}/sold" method="post" class="employee-edit-form">
<input name="counterparty_name" required maxlength="150" placeholder="Buyer name"><input name="counterparty_contact" required maxlength="100" placeholder="Buyer phone/contact"><input name="amount" type="number" min="0.01" step="0.01" required placeholder="Sale amount">
<select name="purchase_transaction_id"><option value="">No recorded purchase cost</option>${purchases.map((purchase) => html`<option value="${purchase.id}">${purchase.title || "Offline purchase"} · ${purchase.counterparty_name} · ${Number(purchase.amount).toLocaleString("en-RW")} RWF</option>`)}</select>
<button class="btn">Record sale</button></form>` : ""}
${["available", "suspended"].includes(p.status) ? html`<form action="/dashboard/member/products/${p.id}/status" method="post">
<button class="btn secondary" name="status" value="${p.status === "available" ? "suspended" : "available"}">${p.status === "available" ? "Suspend listing" : "Make available"}</button>
<button class="btn secondary" name="status" value="reported">Report to admin</button></form>` : ""}</article>`) : html`<p class="muted">No company listings yet.</p>`}</div>
</section>
<section class="commissioner-dashboard-section"><div class="dashboard-section-heading"><div><span class="eyebrow">FINANCE</span><h2>Record an offline transaction</h2><p class="muted">Add purchases or sales completed outside the marketplace.</p></div></div><form action="/dashboard/member/transactions" method="post" class="form-card commissioner-form">
<div class="field"><label for="direction">Transaction</label><select id="direction" name="direction" required><option value="purchase">Company buys from a client</option><option value="sale">Company sells to a client</option></select></div>
<div class="field"><label for="offline-item">Product or item</label><input id="offline-item" name="item_description" required maxlength="500"></div>
<div class="field"><label for="counterparty_name">Client name</label><input id="counterparty_name" name="counterparty_name" required maxlength="150"></div>
<div class="field"><label for="counterparty_contact">Client contact</label><input id="counterparty_contact" name="counterparty_contact" required maxlength="100"></div>
<div class="field"><label for="transaction_amount">Amount (RWF)</label><input id="transaction_amount" name="amount" type="number" min="0.01" step="0.01" required></div>
<div class="field"><label for="purchase_transaction_id">Purchase cost link (for a resale, optional)</label><select id="purchase_transaction_id" name="purchase_transaction_id"><option value="">No linked purchase</option>${purchases.map((purchase) => html`<option value="${purchase.id}">${purchase.title || "Offline purchase"} · ${Number(purchase.amount).toLocaleString("en-RW")} RWF</option>`)}</select></div>
<div class="field"><label for="transaction_note">Notes</label><textarea id="transaction_note" name="note" maxlength="1000"></textarea></div>
<button class="btn">Save transaction</button></form></section>
<section class="commissioner-dashboard-section"><div class="dashboard-section-heading"><div><span class="eyebrow">SHARED BUSINESS EXPENSES</span><h2>Expenses and team ideas</h2><p class="muted">Administrators record expenses. Commissioners can comment and share ideas with the team.</p></div></div>
<div class="panel expense-community">
${businessExpenses.length ? businessExpenses.map((expense) => html`<article class="expense-community-item">
<div class="expense-community-heading"><div><strong>${expense.description}</strong><span>${expense.created_by} · ${new Date(expense.expense_date).toLocaleDateString("en-RW")}</span></div>
<strong>${expense.currency} ${Number(expense.amount).toLocaleString("en-RW")}</strong></div>
<div class="expense-community-comments">${expenseComments.filter((comment) => comment.expense_id === expense.id).map((comment) => html`<p><strong>${comment.member_name}</strong> · ${new Date(comment.created_at).toLocaleDateString("en-RW")}<br>${comment.comment}</p>`)}</div>
<form action="/dashboard/member/expenses/${expense.id}/comments" method="post" class="expense-feedback-form">
<label class="sr-only" for="expense-comment-${expense.id}">Comment on ${expense.description}</label>
<textarea id="expense-comment-${expense.id}" name="comment" maxlength="2000" required placeholder="Comment on this expense or suggest an improvement"></textarea>
<button class="btn secondary">Share comment</button></form></article>`) : html`<p class="muted">No business expenses have been recorded by an administrator yet.</p>`}
<form action="/dashboard/member/expense-ideas" method="post" class="expense-idea-form">
<label for="expense-idea">Share an expense idea</label><textarea id="expense-idea" name="idea" maxlength="2000" required placeholder="Suggest a cost-saving idea or a business expense for review"></textarea>
<button class="btn">Share idea with the team</button></form>
<section class="expense-ideas-list"><h3>Commissioner ideas</h3>
${expenseIdeas.length ? expenseIdeas.map((idea) => html`<article><strong>${idea.member_name}</strong><span>${new Date(idea.created_at).toLocaleString("en-RW")}</span><p>${idea.idea}</p></article>`) : html`<p class="muted">No expense ideas have been shared yet.</p>`}</section></div></section>
<section class="commissioner-dashboard-section"><div class="dashboard-section-heading"><div><span class="eyebrow">COMPANY FEES</span><h2>Commission fees</h2><p class="muted">RWF schedule: 1–10,000: 500; 10,001–100,000: 1,000; 100,001–500,000: 2,000; 500,001–1,000,000: 5,000; 1,000,001–10,000,000: 15,000; above 10,000,000: 30,000. Submit a payment reference for an administrator to verify.</p></div></div>
<div class="panel">${commissionFees.length ? commissionFees.map((fee) => html`<article class="commission-fee-member-row">
<div><strong>${fee.sale_description}</strong><span>Sale ${fee.currency} ${Number(fee.sale_amount).toLocaleString("en-RW")} · Fee ${fee.currency} ${Number(fee.fee_amount).toLocaleString("en-RW")}</span>
<span class="status">${fee.status.replaceAll("_", " ")}</span>
${fee.payment_reference ? html`<span>Submitted reference: ${fee.payment_reference}</span>` : ""}
${fee.admin_note ? html`<p class="form-error">Administrator note: ${fee.admin_note}</p>` : ""}</div>
${["due", "rejected"].includes(fee.status) ? html`<form action="/dashboard/member/fees/${fee.id}/submit" method="post" class="fee-payment-form">
<label for="fee-reference-${fee.id}">Payment reference or note</label><input id="fee-reference-${fee.id}" name="payment_reference" maxlength="255" required>
<button class="btn">Submit for approval</button></form>` : fee.status === "submitted" ? html`<p class="muted">Waiting for administrator verification.</p>` : html`<p class="status">Payment approved</p>`}</article>`) : html`<p class="muted">No company fees are due. Fees appear here when you record a sale.</p>`}</div></section>
<section class="commissioner-dashboard-section"><div class="dashboard-section-heading"><div><span class="eyebrow">LEDGER</span><h2>Recent transactions</h2><p class="muted">Your latest recorded company purchases and sales.</p></div></div><div class="panel">${transactions.length ? transactions.map((t) => html`<p><b>${t.direction === "purchase" ? "Bought from" : "Sold to"} ${t.counterparty_name}</b> — ${t.currency} ${Number(t.amount).toLocaleString("en-RW")} · ${t.title || "Offline transaction"} · ${new Date(t.occurred_at).toLocaleDateString("en-RW")}</p>`) : html`<p class="muted">No transactions recorded yet.</p>`}</div></section></main>`,
  });
}));

router.post("/dashboard/member/products/:id/interest", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const productId = req.params.id;
  if (!UUID_RE.test(productId)) return notFoundPage(req, res);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [products] = await connection.execute(
      `SELECT p.id, p.title, p.seller_id FROM products p JOIN users u ON u.id = p.seller_id
       WHERE p.id = ? AND p.status = 'pending_approval'
         AND u.role = 'buyer' AND u.status = 'active' FOR UPDATE`,
      [productId]
    );
    if (!products.length) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=product_unavailable");
    }
    const [accepted] = await connection.execute(
      "SELECT id FROM client_product_deals WHERE product_id = ? AND status = 'accepted' LIMIT 1 FOR UPDATE",
      [productId]
    );
    if (accepted.length) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=product_unavailable");
    }
    const [existing] = await connection.execute(
      "SELECT id, status FROM client_product_deals WHERE product_id = ? AND member_id = ? FOR UPDATE",
      [productId, req.user.id]
    );
    let shouldNotifyClient = false;
    if (!existing.length) {
      await connection.execute(
        "INSERT INTO client_product_deals (id, product_id, member_id, status) VALUES (?, ?, ?, 'interested')",
        [randomUUID(), productId, req.user.id]
      );
      shouldNotifyClient = true;
    } else if (["declined", "cancelled"].includes(existing[0].status)) {
      await connection.execute(
        "UPDATE client_product_deals SET status = 'interested' WHERE id = ?",
        [existing[0].id]
      );
      shouldNotifyClient = true;
    }
    if (shouldNotifyClient) {
      await insertNotification(connection, {
        userId: products[0].seller_id,
        type: "member_interest",
        title: "A commissioner is interested",
        message: `${req.user.display_name || "A commissioner"} is interested in "${products[0].title}".`,
        href: "/dashboard/products",
      });
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/member?message=interest_sent");
}));

router.post("/dashboard/products/:id/offers/:dealId", requireUser, wrap(async (req, res) => {
  const productId = req.params.id;
  const dealId = req.params.dealId;
  if (req.user.role !== "buyer" || !UUID_RE.test(productId) || !UUID_RE.test(dealId)) return notFoundPage(req, res);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [products] = await connection.execute(
      "SELECT id, title FROM products WHERE id = ? AND seller_id = ? AND status = 'pending_approval' FOR UPDATE",
      [productId, req.user.id]
    );
    if (!products.length) {
      await connection.rollback();
      return res.redirect("/dashboard/products");
    }
    const [activeDeals] = await connection.execute(
      "SELECT id FROM client_product_deals WHERE product_id = ? AND status IN ('offer_sent', 'accepted') LIMIT 1 FOR UPDATE",
      [productId]
    );
    const [interest] = await connection.execute(
      `SELECT d.id, d.member_id FROM client_product_deals d
       JOIN users u ON u.id = d.member_id AND u.role = 'seller' AND u.status = 'active'
       JOIN seller_profiles sp ON sp.user_id = u.id AND sp.verification_status = 'verified'
       JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id AND sr.company_status = 'active'
       WHERE d.id = ? AND d.product_id = ? AND d.status = 'interested' FOR UPDATE`,
      [dealId, productId]
    );
    if (activeDeals.length || !interest.length) {
      await connection.rollback();
      return res.redirect("/dashboard/products");
    }
    await connection.execute(
      "UPDATE client_product_deals SET status = 'offer_sent' WHERE id = ?",
      [dealId]
    );
    await insertNotification(connection, {
      userId: interest[0].member_id,
      type: "client_offer",
      title: "The client sent you an offer",
      message: `The client selected you for "${products[0].title}".`,
      href: "/dashboard/member",
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/products");
}));

router.post("/dashboard/products/:id/offers/:dealId/cancel", requireUser, wrap(async (req, res) => {
  const productId = req.params.id;
  const dealId = req.params.dealId;
  if (req.user.role !== "buyer" || !UUID_RE.test(productId) || !UUID_RE.test(dealId)) return notFoundPage(req, res);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [products] = await connection.execute(
      "SELECT id, title FROM products WHERE id = ? AND seller_id = ? AND status = 'pending_approval' FOR UPDATE",
      [productId, req.user.id]
    );
    let deals = [];
    if (products.length) {
      [deals] = await connection.execute(
        "SELECT id, member_id FROM client_product_deals WHERE id = ? AND product_id = ? AND status = 'offer_sent' FOR UPDATE",
        [dealId, productId]
      );
    }
    if (!products.length || !deals.length) {
      await connection.rollback();
      return res.redirect("/dashboard/products");
    }
    await connection.execute("UPDATE client_product_deals SET status = 'cancelled' WHERE id = ?", [dealId]);
    await insertNotification(connection, {
      userId: deals[0].member_id,
      type: "client_offer_withdrawn",
      title: "The client withdrew the offer",
      message: `The offer for "${products[0].title}" was withdrawn.`,
      href: "/dashboard/member",
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/products");
}));

router.post("/dashboard/member/products/:id/deal", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const productId = req.params.id;
  const decision = qs(req.body.decision);
  if (!UUID_RE.test(productId) || !["accept", "decline", "cancel"].includes(decision)) return notFoundPage(req, res);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [products] = await connection.execute(
      `SELECT p.id, p.title, p.seller_id FROM products p JOIN users u ON u.id = p.seller_id
       WHERE p.id = ? AND p.status = 'pending_approval'
         AND u.role = 'buyer' AND u.status = 'active' FOR UPDATE`,
      [productId]
    );
    if (!products.length) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=deal_unavailable");
    }
    const requiredStatus = decision === "cancel" ? "accepted" : "offer_sent";
    const [deals] = await connection.execute(
      "SELECT id FROM client_product_deals WHERE product_id = ? AND member_id = ? AND status = ? FOR UPDATE",
      [productId, req.user.id, requiredStatus]
    );
    if (!deals.length) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=deal_unavailable");
    }
    const nextStatus = decision === "accept" ? "accepted" : decision === "decline" ? "declined" : "cancelled";
    await connection.execute("UPDATE client_product_deals SET status = ? WHERE id = ?", [nextStatus, deals[0].id]);
    const notice = decision === "accept"
      ? {
        type: "member_accepted_offer",
        title: "A commissioner accepted your offer",
        message: `${req.user.display_name || "A commissioner"} accepted your offer for "${products[0].title}". The listing is locked.`,
      }
      : decision === "decline"
        ? {
          type: "member_declined_offer",
          title: "A commissioner declined your offer",
          message: `${req.user.display_name || "A commissioner"} declined your offer for "${products[0].title}".`,
        }
        : {
          type: "member_cancelled_deal",
          title: "A commissioner cancelled the deal",
          message: `${req.user.display_name || "A commissioner"} cancelled the deal for "${products[0].title}". You can edit the listing again.`,
        };
    await insertNotification(connection, {
      userId: products[0].seller_id,
      ...notice,
      href: "/dashboard/products",
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  const message = decision === "accept" ? "offer_accepted" : decision === "decline" ? "offer_declined" : "deal_cancelled";
  res.redirect(`/dashboard/member?message=${message}`);
}));

router.post("/dashboard/member/inquiries/:id/status", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const inquiryId = req.params.id;
  const status = qs(req.body.status);
  if (!UUID_RE.test(inquiryId) || !["contacted", "closed"].includes(status)) return notFoundPage(req, res);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT i.id, i.product_id, i.buyer_id, i.status, p.status AS product_status, p.title
       FROM product_inquiries i JOIN products p ON p.id = i.product_id
       WHERE i.id = ? AND p.seller_id = ? FOR UPDATE`,
      [inquiryId, req.user.id]
    );
    const inquiry = rows[0];
    if (!inquiry || !["pending", "contacted"].includes(inquiry.status) ||
        (status === "contacted" && (inquiry.status !== "pending" || inquiry.product_status !== "available"))) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=inquiry_unavailable");
    }
    if (status === "contacted") {
      const [accepted] = await connection.execute(
        `SELECT id FROM product_inquiries
         WHERE product_id = ? AND id <> ? AND status = 'contacted' LIMIT 1 FOR UPDATE`,
        [inquiry.product_id, inquiryId]
      );
      if (accepted.length) {
        await connection.rollback();
        return res.redirect("/dashboard/member?error=inquiry_already_accepted");
      }
    }
    const [updated] = await connection.execute(
      "UPDATE product_inquiries SET status = ? WHERE id = ? AND status = ?",
      [status, inquiryId, inquiry.status]
    );
    if (updated.affectedRows !== 1) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=inquiry_unavailable");
    }
    if (status === "contacted") {
      await insertNotification(connection, {
        userId: inquiry.buyer_id,
        type: "inquiry_accepted",
        title: "A commissioner accepted your inquiry",
        message: `${req.user.display_name || "A commissioner"} accepted your inquiry about "${inquiry.title}".`,
        href: `/products/${inquiry.product_id}`,
      });
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect(`/dashboard/member?message=${status === "contacted" ? "inquiry_accepted" : "inquiry_closed"}`);
}));

router.post("/dashboard/member/inquiries/:id/complete", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const inquiryId = req.params.id;
  const amount = Number(req.body.amount);
  if (!UUID_RE.test(inquiryId) || !Number.isFinite(amount) || amount <= 0 || amount > 999999999999) {
    return res.redirect("/dashboard/member?error=invalid_inquiry_sale");
  }
  const connection = await pool.getConnection();
  let completed;
  try {
    completed = await completeInquirySale(connection, {
      inquiryId,
      commissionerId: req.user.id,
      commissionerName: req.user.display_name,
      amount,
    });
  } finally {
    connection.release();
  }
  res.redirect(`/dashboard/member?${completed ? "message=inquiry_sale_recorded" : "error=inquiry_unavailable"}`);
}));

router.post("/dashboard/member/products/:id/purchase", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const productId = req.params.id;
  const amount = Number(req.body.amount);
  if (!UUID_RE.test(productId) || !Number.isFinite(amount) || amount <= 0 || amount > 999999999999) {
    return res.redirect("/dashboard/member?error=invalid_purchase");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [products] = await connection.execute(
      `SELECT p.id, p.seller_id, p.status, p.title, u.display_name, u.phone, u.email
       FROM products p JOIN users u ON u.id = p.seller_id
       WHERE p.id = ? AND p.status = 'pending_approval'
         AND u.role = 'buyer' AND u.status = 'active' FOR UPDATE`,
      [productId]
    );
    const product = products[0];
    if (!product) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=product_unavailable");
    }
    const [deals] = await connection.execute(
      `SELECT id FROM client_product_deals
       WHERE product_id = ? AND member_id = ? AND status = 'accepted' FOR UPDATE`,
      [productId, req.user.id]
    );
    if (!deals.length) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=deal_unavailable");
    }
    await connection.execute(
      `INSERT INTO company_transactions
       (id, member_id, product_id, item_description, counterparty_id, direction, counterparty_name, counterparty_contact, amount)
       VALUES (?, ?, ?, ?, ?, 'purchase', ?, ?, ?)`,
      [randomUUID(), req.user.id, product.id, product.title, product.seller_id, product.display_name || "Client",
        product.phone || product.email || "Not provided", amount]
    );
    const [transfer] = await connection.execute(
      `UPDATE products SET seller_id = ?, status = 'available'
       WHERE id = ? AND seller_id = ? AND status = 'pending_approval'`,
      [req.user.id, productId, product.seller_id]
    );
    if (transfer.affectedRows !== 1) {
      throw new Error("Purchased client listing could not be transferred to the handling member.");
    }
    await connection.execute(
      "UPDATE client_product_deals SET status = 'completed' WHERE id = ? AND status = 'accepted'",
      [deals[0].id]
    );
    await insertNotification(connection, {
      userId: product.seller_id,
      type: "client_product_purchased",
      title: "Your product was purchased",
      message: `${req.user.display_name || "A commissioner"} completed the purchase of "${product.title}".`,
      href: `/products/${product.id}`,
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/member?message=purchase_recorded");
}));

router.post("/dashboard/member/products/:id/sold", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const productId = req.params.id;
  const buyerName = qs(req.body.counterparty_name).trim();
  const buyerContact = qs(req.body.counterparty_contact).trim();
  const amount = Number(req.body.amount);
  const purchaseId = qs(req.body.purchase_transaction_id).trim() || null;
  if (!UUID_RE.test(productId) || !buyerName || buyerName.length > 150 || !buyerContact ||
      buyerContact.length > 100 || !Number.isFinite(amount) || amount <= 0 || amount > 999999999999 ||
      (purchaseId && !UUID_RE.test(purchaseId))) {
    return res.redirect("/dashboard/member?error=invalid_sale");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [products] = await connection.execute(
      "SELECT id, title, currency FROM products WHERE id = ? AND seller_id = ? AND status = 'available' FOR UPDATE",
      [productId, req.user.id]
    );
    if (!products.length) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=product_unavailable");
    }
    if (purchaseId) {
      const [purchases] = await connection.execute(
        `SELECT id FROM company_transactions p WHERE p.id = ? AND p.member_id = ? AND p.direction = 'purchase'
         AND NOT EXISTS (SELECT 1 FROM company_transactions s WHERE s.purchase_transaction_id = p.id) FOR UPDATE`,
        [purchaseId, req.user.id]
      );
      if (!purchases.length) {
        await connection.rollback();
        return res.redirect("/dashboard/member?error=purchase_already_used");
      }
    }
    const saleTransactionId = randomUUID();
    await connection.execute(
      `INSERT INTO company_transactions
       (id, member_id, product_id, item_description, direction, counterparty_name, counterparty_contact,
        amount, currency, purchase_transaction_id)
       VALUES (?, ?, ?, ?, 'sale', ?, ?, ?, ?, ?)`,
      [saleTransactionId, req.user.id, productId, products[0].title, buyerName, buyerContact,
        amount, products[0].currency || "RWF", purchaseId]
    );
    await insertCommissionFee(connection, {
      saleTransactionId,
      commissionerId: req.user.id,
      saleAmount: amount,
      currency: products[0].currency || "RWF",
    });
    await connection.execute("UPDATE products SET status = 'sold' WHERE id = ?", [productId]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/member?message=sale_recorded");
}));

router.post("/dashboard/member/products/:id/status", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const productId = req.params.id;
  const status = qs(req.body.status);
  if (!UUID_RE.test(productId) || !["available", "suspended", "reported"].includes(status)) {
    return res.redirect("/dashboard/member?error=invalid_status");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [products] = await connection.execute(
      "SELECT id, title FROM products WHERE id = ? AND seller_id = ? AND status IN ('available', 'suspended') FOR UPDATE",
      [productId, req.user.id]
    );
    if (!products.length) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=product_unavailable");
    }
    if (status === "reported") {
      await connection.execute(
        `INSERT INTO reports (id, reporter_id, product_id, seller_id, reason, description)
         VALUES (?, ?, ?, ?, 'other', 'Commissioner flagged this listing for administrator review.')`,
        [randomUUID(), req.user.id, productId, req.user.id]
      );
      await notifyAdministrators(connection, {
        type: "member_report",
        title: "A commissioner flagged a listing",
        message: `${req.user.display_name || "A commissioner"} flagged "${products[0].title}" for administrator review.`,
        href: "/admin#admin-reports",
      });
    }
    await connection.execute("UPDATE products SET status = ? WHERE id = ?", [status, productId]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/member?message=listing_updated");
}));

router.post("/dashboard/member/transactions", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const direction = qs(req.body.direction);
  const itemDescription = qs(req.body.item_description).trim();
  const name = qs(req.body.counterparty_name).trim();
  const contact = qs(req.body.counterparty_contact).trim();
  const amount = Number(req.body.amount);
  const purchaseId = qs(req.body.purchase_transaction_id).trim() || null;
  const note = qs(req.body.note).trim();
  if (!["purchase", "sale"].includes(direction) || !itemDescription || itemDescription.length > 500 || !name || name.length > 150 || !contact ||
      contact.length > 100 || !Number.isFinite(amount) || amount <= 0 || amount > 999999999999 ||
      note.length > 1000 || (direction !== "sale" && purchaseId) || (purchaseId && !UUID_RE.test(purchaseId))) {
    return res.redirect("/dashboard/member?error=invalid_transaction");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (purchaseId) {
      const [rows] = await connection.execute(
        `SELECT p.id FROM company_transactions p WHERE p.id = ? AND p.member_id = ? AND p.direction = 'purchase'
         AND NOT EXISTS (SELECT 1 FROM company_transactions s WHERE s.purchase_transaction_id = p.id) LIMIT 1 FOR UPDATE`,
        [purchaseId, req.user.id]
      );
      if (!rows.length) {
        await connection.rollback();
        return res.redirect("/dashboard/member?error=purchase_already_used");
      }
    }
    const transactionId = randomUUID();
    await connection.execute(
      `INSERT INTO company_transactions
       (id, member_id, direction, item_description, counterparty_name, counterparty_contact, amount, purchase_transaction_id, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [transactionId, req.user.id, direction, itemDescription, name, contact, amount, purchaseId, note || null]
    );
    if (direction === "sale") {
      await insertCommissionFee(connection, {
        saleTransactionId: transactionId,
        commissionerId: req.user.id,
        saleAmount: amount,
        currency: "RWF",
      });
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/member?message=transaction_recorded");
}));

router.post("/dashboard/member/expenses/:id/comments", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const expenseId = req.params.id;
  const comment = qs(req.body.comment).trim();
  if (!UUID_RE.test(expenseId) || !comment || comment.length > 2000) {
    return res.redirect("/dashboard/member?error=invalid_expense_comment");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [expenses] = await connection.execute(
      "SELECT id FROM business_expenses WHERE id = ? FOR UPDATE",
      [expenseId]
    );
    if (!expenses.length) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=expense_unavailable");
    }
    await connection.execute(
      "INSERT INTO business_expense_comments (id, expense_id, member_id, comment) VALUES (?, ?, ?, ?)",
      [randomUUID(), expenseId, req.user.id, comment]
    );
    await notifyAdministrators(connection, {
      type: "business_expense_comment",
      title: "A commissioner commented on a business expense",
      message: `${req.user.display_name || "A commissioner"} added a comment to a business expense.`,
      href: "/admin?section=admin-expenses",
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/member?message=expense_comment_added");
}));

router.post("/dashboard/member/expense-ideas", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const idea = qs(req.body.idea).trim();
  if (!idea || idea.length > 2000) return res.redirect("/dashboard/member?error=invalid_expense_idea");
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      "INSERT INTO business_expense_ideas (id, member_id, idea) VALUES (?, ?, ?)",
      [randomUUID(), req.user.id, idea]
    );
    await notifyAdministrators(connection, {
      type: "business_expense_idea",
      title: "A commissioner shared a business expense idea",
      message: `${req.user.display_name || "A commissioner"} shared an expense idea with the team.`,
      href: "/admin?section=admin-expenses",
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/member?message=expense_idea_added");
}));

router.post("/dashboard/member/fees/:id/submit", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const feeId = req.params.id;
  const paymentReference = qs(req.body.payment_reference).trim();
  if (!UUID_RE.test(feeId) || !paymentReference || paymentReference.length > 255) {
    return res.redirect("/dashboard/member?error=invalid_fee_reference");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [fees] = await connection.execute(
      "SELECT id, fee_amount, currency, status FROM commission_fees WHERE id = ? AND commissioner_id = ? FOR UPDATE",
      [feeId, req.user.id]
    );
    const fee = fees[0];
    if (!fee || !["due", "rejected"].includes(fee.status)) {
      await connection.rollback();
      return res.redirect("/dashboard/member?error=fee_unavailable");
    }
    await connection.execute(
      `UPDATE commission_fees
       SET status = 'submitted', payment_reference = ?, submitted_at = CURRENT_TIMESTAMP,
           admin_note = NULL, reviewed_by = NULL, reviewed_at = NULL
       WHERE id = ? AND commissioner_id = ?`,
      [paymentReference, feeId, req.user.id]
    );
    await notifyAdministrators(connection, {
      type: "commission_fee_payment_submitted",
      title: "Commissioner fee payment needs review",
      message: `${req.user.display_name || "A commissioner"} submitted a payment reference for ${fee.currency} ${Number(fee.fee_amount).toLocaleString("en-RW")}.`,
      href: "/admin?section=admin-fees",
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect("/dashboard/member?message=fee_submitted");
}));

router.get("/dashboard/member/profile", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT sr.employee_id, sr.registered_name, sr.phone, sp.nickname, sp.location, sp.bio
     FROM seller_profiles sp JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     WHERE sp.user_id = ? LIMIT 1`,
    [req.user.id]
  );
  const profile = rows[0];
  if (!profile) return res.redirect("/dashboard");
  sendPage(res, req, {
    title: "Commissioner profile",
    body: html`<main class="container page-top account-page">
<div class="account-heading"><div><span class="eyebrow">COMMISSIONER SETTINGS</span><h1>Edit commissioner profile</h1><p class="muted">Manage the details clients see on your public profile.</p></div>
<div class="account-heading-actions"><a class="btn secondary" href="/dashboard/member">${icons.briefcase(16)} Workspace</a><a class="btn" href="/members/${req.user.id}">${icons.user(16)} Preview profile</a></div></div>
<div class="account-layout">
<nav class="account-nav" aria-label="Commissioner settings">
<span class="account-nav-label">YOUR ACCOUNT</span>
<a href="/dashboard/profile">${icons.user(17)} Account settings</a>
<a href="/dashboard">${icons.dashboard(17)} Dashboard</a>
<a href="/notifications">${icons.bell(17)} Notifications</a>
<a href="/dashboard/products">${icons.search(17)} My listings</a>
<a href="/dashboard/member">${icons.briefcase(17)} Commissioner workspace</a>
<a class="active" href="/dashboard/member/profile" aria-current="page">${icons.user(17)} Commissioner profile</a>
<a href="/members/${req.user.id}">${icons.user(17)} Public profile</a>
</nav>
<div class="account-content"><section class="profile-account-card" aria-labelledby="commissioner-profile-title">
<div class="profile-section-heading"><div><h2 id="commissioner-profile-title">Public profile details</h2><p class="muted">Registered name and employee ID are fixed by WasaFi. Your phone is also used for public contact actions.</p></div></div>
${qs(req.query.message) === "saved" ? html`<div class="notice" role="status">Your commissioner profile was updated.</div>` : ""}
${qs(req.query.error) === "invalid_profile" ? html`<div class="form-error" role="alert">Nickname, location, bio or phone number exceeds its allowed length.</div>` : ""}
<form action="/dashboard/member/profile" method="post" class="profile-details-form">
<div class="field"><label>Company employee ID</label><input value="${profile.employee_id}" disabled></div>
<div class="field"><label>Registered name</label><input value="${profile.registered_name}" disabled></div>
<div class="field"><label for="nickname">Nickname (optional)</label><input id="nickname" name="nickname" value="${profile.nickname || ""}" maxlength="100"></div>
<div class="field"><label for="location">Location</label><input id="location" name="location" value="${profile.location || ""}" maxlength="150"></div>
<div class="field"><label for="bio">Bio</label><textarea id="bio" name="bio" maxlength="2000">${profile.bio || ""}</textarea></div>
<div class="field"><label for="phone">Public contact phone</label><input id="phone" name="phone" type="tel" value="${profile.phone || ""}" maxlength="40" autocomplete="tel"></div>
<div class="profile-form-actions"><button class="btn" type="submit">Save commissioner profile</button></div></form>
</section></div></div></main>`,
  });
}));

router.post("/dashboard/member/profile", requireUser, requireCompanyMember, wrap(async (req, res) => {
  const nickname = qs(req.body.nickname).trim();
  const location = qs(req.body.location).trim();
  const bio = qs(req.body.bio).trim();
  const phone = qs(req.body.phone).trim();
  if (nickname.length > 100 || location.length > 150 || bio.length > 2000 || phone.length > 40) {
    return res.redirect("/dashboard/member/profile?error=invalid_profile");
  }
  await pool.execute(
    "UPDATE seller_profiles SET nickname = ?, location = ?, bio = ? WHERE user_id = ?",
    [nickname || null, location || null, bio || null, req.user.id]
  );
  await pool.execute("UPDATE seller_registry SET phone = ? WHERE employee_id = (SELECT employee_registry_id FROM seller_profiles WHERE user_id = ?)", [phone || null, req.user.id]);
  await pool.execute("UPDATE users SET phone = ?, phone_public = 1 WHERE id = ?", [phone || null, req.user.id]);
  res.redirect("/dashboard/member/profile?message=saved");
}));

// ---------- Seller verification ----------
const verifyErrors = {
  employee_id_invalid: "Enter a valid employee ID (2–100 characters).",
  profile_photo_required: "Upload a profile photo.",
  invalid_image_file: "Use a JPG, PNG or WebP photo no larger than 3 MB.",
  not_eligible: "This account or employee ID is not eligible for seller access.",
  already_submitted: "You have already submitted an application.",
  rate_limited: "Too many attempts. Please try again in 24 hours.",
  invalid_image_path: "The photo could not be processed. Please try again.",
  submission_failed: "The application could not be submitted. Please try again.",
};

router.get("/dashboard/seller-verification", requireUser, wrap(async (req, res) => {
  const user = req.user;
  const [rows] = await pool.execute(
    `SELECT sp.verification_status, sp.employee_registry_id, sr.company_status
     FROM seller_profiles sp
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     WHERE sp.user_id = ? LIMIT 1`,
    [user.id]
  );
  const profile = rows[0];
  const status = profile?.verification_status ?? "not_submitted";
  const error = qs(req.query.error);

  const content = user.role === "seller" && status === "verified" && profile?.company_status === "active"
    ? html`<div class="panel"><p>Your commissioner access is active.</p><p><a class="btn" href="/dashboard/member">Open commissioner workspace</a></p></div>`
    : user.role === "admin"
    ? html`<div class="panel"><p class="muted">Administrator accounts do not need seller verification.</p></div>`
    : user.role === "seller"
    ? html`<div class="panel"><p class="muted">Commissioner access is not currently active. Contact a WasaFi administrator for help.</p></div>`
    : status === "pending"
    ? html`<div class="panel"><span class="status">PENDING REVIEW</span><p class="muted">Your company employee ID application is awaiting administrator approval.</p></div>`
    : html`<form action="/dashboard/seller-verification" method="post" enctype="multipart/form-data" class="form-card">
${status === "rejected" ? html`<div class="notice">Your previous application was rejected. You may apply again.</div>` : ""}
<p class="muted">Commissioner access is for authorized WasaFi employees. Enter your registered employee ID and upload a clear profile photo. An administrator will review your application. Clients do not need commissioner access to buy or list products.</p>
<div class="field"><label for="employee_id">Company employee ID</label><input id="employee_id" name="employee_id" required minlength="2" maxlength="100"></div>
<div class="field"><label for="profile_image">Profile photo</label><input id="profile_image" name="profile_image" type="file" accept="image/jpeg,image/png,image/webp" required><small class="muted">JPG, PNG or WebP · maximum 3 MB.</small></div>
<button class="btn" type="submit">Apply for commissioner access</button></form>`;

  sendPage(res, req, {
    title: "Commissioner access",
    body: html`<div class="container page-top"><span class="eyebrow">COMPANY MEMBER ACCESS</span><h1>Apply to join the company team</h1>
${qs(req.query.message) === "submitted" ? html`<div class="notice">Application submitted. An administrator will review it.</div>` : ""}
${error ? html`<div class="form-error" role="alert">${verifyErrors[error] ?? "Something went wrong."}</div>` : ""}
${content}</div>`,
  });
}));

router.post("/dashboard/seller-verification", requireUser, upload(memory(3, 1).single("profile_image"), "/dashboard/seller-verification", "invalid_image_file"), wrap(async (req, res) => {
  const back = (code) => go(res, "/dashboard/seller-verification", "error", code);
  const employeeId = qs(req.body.employee_id).trim();
  const file = req.file;

  if (req.user.role !== "buyer") return back("not_eligible");
  if (employeeId.length < 2 || employeeId.length > 100) return back("employee_id_invalid");
  if (!file || !file.size) return back("profile_photo_required");

  const saveResult = await saveImage(PRIVATE_ROOT, `seller-profiles/${req.user.id}`, file.buffer, 3 * 1024 * 1024);
  if (!saveResult.ok) return back("invalid_image_file");

  let result = null;
  try {
    result = await callProcResult("CALL submit_seller_application(?, ?, ?)", [req.user.id, employeeId, saveResult.relativePath]);
  } catch (error) {
    console.error("Seller application error:", error);
  }

  if (result !== "submitted") {
    await deleteFile(PRIVATE_ROOT, saveResult.relativePath);
    return back(result || "submission_failed");
  }
  try {
    await notifyAdministrators(pool, {
      type: "seller_application",
      title: "Commissioner application",
      message: `${req.user.display_name || "A client"} submitted a commissioner access application.`,
      href: "/admin#admin-applications",
    });
  } catch (error) {
    console.error("ADMIN APPLICATION NOTIFICATION ERROR:", error);
  }
  go(res, "/dashboard/seller-verification", "message", "submitted");
}));

export default router;
