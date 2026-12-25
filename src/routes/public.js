import { Router } from "express";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pool from "../db.js";
import { html, icons } from "../html.js";
import { sendPage, notFoundPage } from "../layout.js";
import { fetchProductCards, productGrid, productContactActions, productPurchaseInquiryAction, extractPhoneSpecs, withoutPhoneSpecs } from "../products.js";
import { MAIN_CATEGORIES, UUID_RE } from "../constants.js";
import { MIME_BY_EXT, PUBLIC_MEDIA_ROOT, mediaUrl, resolveInside } from "../storage.js";
import { requireUser } from "../auth.js";
import { insertNotification, notifyCommissionerRating } from "../notifications.js";

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const qs = (v) => (typeof v === "string" ? v : "");
const ratingStars = (rating) => {
  const filled = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return "★".repeat(filled) + "☆".repeat(5 - filled);
};

const categoryGrid = html`<div class="category-grid">${MAIN_CATEGORIES.map((category) => html`
  <a class="category-card" href="/categories/${category.slug}">${icons[category.icon](28)}<h3>${category.name}</h3>
  <p>${category.description}</p><span>${category.subs.length} subcategories · Explore →</span></a>
`)}</div>`;

// ---------- Home ----------
router.get("/", wrap(async (req, res) => {
  const products = await fetchProductCards("available", 4);
  sendPage(res, req, {
    body: html`<section class="hero"><div class="container hero-grid">
<div class="hero-copy"><span class="hero-kicker">RWANDA'S DIGITAL MARKETPLACE</span><h1>Find what matters.<br><span>Trade with confidence.</span></h1><p>Discover trusted listings across electronics, property, vehicles, home, agriculture, fashion and local services. Compare options and connect directly.</p><div class="hero-actions"><a class="btn" href="/products">${icons.search(17)} Explore marketplace</a><a class="btn secondary" href="/register">Start selling</a>${req.user ? "" : html`<a class="hero-login-link" href="/login" data-i18n="signin">Sign in</a>`}</div></div>
<div class="hero-phone-panel"><div class="hero-phone-copy"><div class="hero-panel-head">A smarter way to discover</div><strong class="hero-phone-title">Google Pixel 5</strong><a class="hero-phone-link" href="/sold" data-i18n="sold">Sold items</a></div><img class="hero-phone-image" src="/images/banners/google-pixel-5-cutout.png" alt="Google Pixel 5 smartphone" width="217" height="349"><span class="hero-phone-stamp">SOLD</span></div>
</div></section>
<section class="section"><div class="container"><div class="section-head"><div><h2>Explore categories</h2><p>Browse by what you are looking for.</p></div><a class="section-link" href="/categories">All categories →</a></div>${categoryGrid}</div></section>
<section class="section section-soft"><div class="container"><div class="section-head"><div><h2>Recently listed</h2><p>Latest available products from sellers.</p></div><a class="section-link" href="/products">View all →</a></div>${productGrid(products, "No live listings yet. Available listings appear here after publication.", { currentUserId: req.user?.id })}</div></section>`,
  });
}));

// ---------- Marketplace ----------
router.get("/products", wrap(async (req, res) => {
  const category = qs(req.query.category);
  const subcategory = qs(req.query.subcategory);
  const search = qs(req.query.search).trim();

  const conditions = [
    "p.status = ?",
    "u.status = 'active'",
    "(u.role <> 'seller' OR (sp.verification_status = 'verified' AND sr.company_status = 'active'))",
  ];
  const values = ["available"];
  const NONE = "00000000-0000-0000-0000-000000000000";

  if (search) {
    conditions.push("p.title LIKE ?");
    values.push(`%${search.replace(/[\\%_]/g, "\\$&")}%`);
  }

  if (category) {
    const [parents] = await pool.execute("SELECT id FROM categories WHERE slug = ? LIMIT 1", [category]);
    const parent = parents[0];
    if (!parent) {
      conditions.push("p.category_id = ?"); values.push(NONE);
    } else if (subcategory) {
      const [kids] = await pool.execute("SELECT id FROM categories WHERE parent_id = ? AND name = ? LIMIT 1", [parent.id, subcategory]);
      conditions.push("p.category_id = ?"); values.push(kids[0]?.id ?? NONE);
    } else {
      const [kids] = await pool.execute("SELECT id FROM categories WHERE parent_id = ?", [parent.id]);
      const ids = [parent.id, ...kids.map((k) => k.id)];
      conditions.push(`p.category_id IN (${ids.map(() => "?").join(",")})`);
      values.push(...ids);
    }
  }

  const [rows] = await pool.query(
    `SELECT p.id, p.title, p.description, p.price, p.currency, p.status, p.\`condition\` AS product_condition,
            CASE WHEN u.role = 'seller' THEN COALESCE(sr.phone, u.phone)
                 WHEN u.phone_public = 1 THEN u.phone ELSE NULL END AS contact_phone,
            u.id AS seller_id, u.role AS seller_role,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'WasaFi seller') AS seller_name,
            COALESCE(r.average_rating, 0) AS average_rating,
            COALESCE(r.rating_count, 0) AS rating_count,
            c.name AS category_name,
            (SELECT img.storage_path FROM product_images img
               WHERE img.product_id = p.id ORDER BY img.sort_order ASC LIMIT 1) AS storage_path
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     JOIN users u ON u.id = p.seller_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     LEFT JOIN (
       SELECT member_id, AVG(rating) AS average_rating, COUNT(*) AS rating_count
       FROM member_reviews GROUP BY member_id
     ) r ON r.member_id = u.id
     WHERE ${conditions.join(" AND ")}
     ORDER BY p.created_at DESC
     LIMIT 60`,
    values
  );

  sendPage(res, req, {
    title: "Available products",
    body: html`<div class="container page-top"><h1>Available products</h1><p class="muted">Select products with the heart, then contact sellers on WhatsApp where available or open a listing to send an inquiry.</p>
<form class="search-form" action="/products" method="get">
${category ? html`<input type="hidden" name="category" value="${category}">` : ""}
${subcategory ? html`<input type="hidden" name="subcategory" value="${subcategory}">` : ""}
<div class="field"><input name="search" placeholder="Search products..." value="${search}"></div>
<button class="btn">Search</button></form></div>
<div class="container content">${productGrid(rows, "No available products found.", { selectable: true, currentUserId: req.user?.id })}
${rows.length ? html`<aside class="marketplace-cart" data-marketplace-cart role="region" aria-label="Selected products" hidden>
<div class="marketplace-cart-summary"><div><strong><span data-cart-count>0</span> selected</strong>
<p data-cart-preview>Select products with the heart to start your buy list.</p></div>
<div class="marketplace-cart-actions"><button class="btn" type="button" data-cart-buy aria-expanded="false" aria-controls="marketplace-cart-contact-list">Buy selected</button>
<button class="btn secondary" type="button" data-cart-clear>Clear selection</button></div></div>
<div id="marketplace-cart-contact-list" class="marketplace-cart-contact-list" data-cart-contact-list hidden aria-live="polite">
<p>Products are grouped by seller. Contact each seller separately to arrange your purchase.</p>
<div class="marketplace-cart-contact-options" data-cart-contact-options></div></div>
</aside>` : ""}</div>`,
  });
}));

// ---------- Product detail ----------
router.get("/products/:id", wrap(async (req, res) => {
  const { id } = req.params;
  if (!UUID_RE.test(id)) return notFoundPage(req, res);

  const [productRows] = await pool.execute(
    `SELECT p.*, c.name AS category_name, owner.role AS seller_role
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     JOIN users owner ON owner.id = p.seller_id
     WHERE p.id = ? LIMIT 1`,
    [id]
  );
  const p = productRows[0];
  if (!p) return notFoundPage(req, res);
  const isPhoneListing = p.category_name === "Phones and smartphones";
  const phoneSpecs = isPhoneListing ? extractPhoneSpecs(p.description) : "";
  const visibleDescription = isPhoneListing ? withoutPhoneSpecs(p.description) : p.description;

  // Client listings remain private until a commissioner completes a purchase.
  let activeMember = false;
  if (req.user?.role === "seller") {
    const [memberships] = await pool.execute(
      `SELECT sp.user_id FROM seller_profiles sp
       JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
       WHERE sp.user_id = ? AND sp.verification_status = 'verified'
         AND sr.company_status = 'active' LIMIT 1`,
      [req.user.id]
    );
    activeMember = memberships.length > 0;
  }
  if (p.status !== "available" && p.status !== "sold") {
    const v = req.user;
    if (!v || (v.role !== "admin" && v.id !== p.seller_id && !activeMember)) return notFoundPage(req, res);
  }

  const [acceptedDeals] = p.status === "pending_approval"
    ? await pool.execute("SELECT id FROM client_product_deals WHERE product_id = ? AND status = 'accepted' LIMIT 1", [id])
    : [[]];
  const listingLocked = acceptedDeals.length > 0;
  const [memberDeals] = activeMember && p.status === "pending_approval" && p.seller_role === "buyer"
    ? await pool.execute("SELECT status FROM client_product_deals WHERE product_id = ? AND member_id = ? LIMIT 1", [id, req.user.id])
    : [[]];
  const memberDealStatus = memberDeals[0]?.status ?? null;

  const [imageRows] = await pool.execute(
    "SELECT id, storage_path, image_name FROM product_images WHERE product_id = ? ORDER BY sort_order ASC",
    [id]
  );
  const images = imageRows
    .map((r) => ({ id: r.id, url: mediaUrl(r.storage_path), name: r.image_name || "Product image" }))
    .filter((i) => i.url);

  const [sellerRows] = await pool.execute(
    `SELECT u.id, u.display_name, u.phone, u.email, u.phone_public, u.role, u.status,
            sr.registered_name, sr.company_status, sp.nickname, sp.verification_status
     FROM users u
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     WHERE u.id = ? LIMIT 1`,
    [p.seller_id]
  );
  const seller = sellerRows[0] ?? null;
  if (p.status === "available" && seller?.status !== "active") return notFoundPage(req, res);
  if (p.status === "available" && seller?.role === "seller" &&
      (seller.company_status !== "active" || seller.verification_status !== "verified")) {
    return notFoundPage(req, res);
  }
  const sellerName = seller?.role === "seller"
    ? (seller.nickname || seller.registered_name || seller.display_name)
    : (seller?.display_name || "WasaFi seller");
  const contactPhone = seller?.role === "seller" || seller?.phone_public ||
    (p.status === "pending_approval" && (activeMember || req.user?.role === "admin")) ? seller?.phone : null;
  const purchaseAction = req.user && req.user.id !== p.seller_id && p.status === "available"
    ? productPurchaseInquiryAction(p.id, p.title)
    : "";

  const gallery = images.length
    ? html`<div class="product-gallery" data-gallery data-gallery-title="${p.title}">
        <div class="gallery-main"><img src="${images[0].url}" alt="${p.title} - photo 1" data-gallery-main>
        ${images.length > 1 ? html`<button class="gallery-nav gallery-prev" type="button" data-gallery-step="-1" aria-label="Previous photo"><span aria-hidden="true">←</span></button>
        <button class="gallery-nav gallery-next" type="button" data-gallery-step="1" aria-label="Next photo"><span aria-hidden="true">→</span></button>` : ""}</div>
        ${images.length > 1 ? html`<div class="gallery-thumbnails">${images.map((img, i) => html`<button type="button" class="${i === 0 ? "active" : ""}" data-src="${img.url}" data-index="${i}" aria-label="View photo ${i + 1}"><img src="${img.url}" alt="${img.name}"></button>`)}</div>` : ""}
        <div class="gallery-caption"><span data-gallery-counter data-total="${images.length}" aria-live="polite" aria-atomic="true">Photo 1 of ${images.length}</span><span>${images.length} photo${images.length === 1 ? "" : "s"}</span></div>
      </div>`
    : html`<div class="product-placeholder gallery-empty"><span>WASAFI</span><small>No product photos uploaded yet</small></div>`;

  sendPage(res, req, {
    title: p.title,
    body: html`<main class="container page-top product-detail">
<div class="product-detail-heading"><span class="eyebrow">${p.category_name ?? "Marketplace"}</span><span class="product-detail-status status-${p.status}">${String(p.status).replaceAll("_", " ")}</span></div>
<h1 class="product-detail-title">${p.title}</h1>
<div class="product-detail-grid">
<section class="panel product-gallery-panel" aria-label="Product photos">${gallery}</section>
<section class="panel product-detail-info">
${qs(req.query.message) === "inquiry_sent" ? html`<div class="notice" role="status">Your purchase inquiry was sent to the seller.</div>` : ""}
${qs(req.query.error) === "invalid_inquiry" ? html`<div class="form-error" role="alert">Enter a message up to 2,000 characters.</div>` : ""}
<div class="product-price-block"><span class="eyebrow">LISTING PRICE</span><h2>${p.currency} ${Number(p.price).toLocaleString("en-RW")}</h2></div>
<div class="product-facts">
<div><span>Location</span><strong>${p.location || "Not provided"}</strong></div>
<div><span>Condition</span><strong>${String(p.condition).replaceAll("_", " ")}</strong></div>
<div><span>Availability</span><strong>${String(p.status).replaceAll("_", " ")}</strong></div>
<div><span>Listed</span><strong>${new Date(p.created_at).toLocaleDateString("en-RW")}</strong></div>
</div>
${phoneSpecs ? html`<section class="product-description product-phone-specs-detail"><h3>Phone specifications</h3><p>${phoneSpecs}</p></section>` : ""}
<section class="product-description"><h3>Product details</h3><p>${visibleDescription || "No description provided."}</p></section>
<section class="product-seller-card"><div><span class="eyebrow">LISTED BY</span><strong>${sellerName || "WasaFi seller"}</strong></div>
${seller?.role === "seller" ? html`<a href="/members/${seller.id}">View commissioner profile →</a>` : ""}</section>
${contactPhone || purchaseAction
  ? productContactActions(contactPhone, p.title, { purchaseAction })
  : html`<p class="muted">Seller contact details have not been shared.</p>`}
${p.status === "pending_approval" && req.user?.id === p.seller_id
  ? listingLocked
    ? html`<div class="notice">A commissioner accepted your offer. Editing is locked until the deal is completed or cancelled.</div>`
    : html`<p><a class="btn secondary" href="/dashboard/products/${p.id}/edit">Edit listing</a></p>`
  : ""}
${activeMember && p.status === "pending_approval" && p.seller_role === "buyer"
  ? memberDealStatus === "accepted"
    ? html`<div class="notice">You accepted the offer. The client listing is locked.</div>
<form action="/dashboard/member/products/${p.id}/purchase" method="post" class="form-card"><label for="detail-purchase-amount">Purchase price paid to client (RWF)</label><input id="detail-purchase-amount" name="amount" type="number" min="0.01" step="0.01" required><button class="btn">Complete purchase</button></form>
<form action="/dashboard/member/products/${p.id}/deal" method="post"><button class="btn secondary" name="decision" value="cancel">Cancel deal</button></form>`
    : listingLocked
    ? html`<p class="muted">Another commissioner has accepted this deal.</p>`
    : memberDealStatus === "interested"
    ? html`<p class="status">You have expressed interest. The client will choose a commissioner to receive an offer.</p>`
    : memberDealStatus === "offer_sent"
    ? html`<form action="/dashboard/member/products/${p.id}/deal" method="post"><button class="btn" name="decision" value="accept">Accept client's offer</button><button class="btn secondary" name="decision" value="decline">Decline offer</button></form>`
    : html`<form action="/dashboard/member/products/${p.id}/interest" method="post"><button class="btn">Express interest in this product</button></form>`
  : ""}
${req.user?.id === p.seller_id && req.user.role === "seller" && ["available", "suspended"].includes(p.status)
  ? html`<p><a class="btn secondary" href="/dashboard/products/${p.id}/edit">Edit listing (condition cannot be changed)</a></p>`
  : ""}
${req.user && req.user.id !== p.seller_id && p.status === "available"
  ? html`<form action="/products/${p.id}/inquiries" method="post" class="form-card product-inquiry-form">
<label for="inquiry-message">Interested in this product?</label><textarea id="inquiry-message" name="message" required maxlength="2000" placeholder="Tell the seller what you would like to know or arrange."></textarea>
<button class="btn" type="submit">Send purchase inquiry</button></form>`
  : !req.user && p.status === "available"
  ? html`<p class="muted"><a href="/login">Sign in</a> to send a purchase inquiry.</p>` : ""}
<p style="margin-top:14px"><a class="muted" href="/report?product=${p.id}">Report this listing</a></p>
</section></div></main>`,
  });
}));

router.post("/products/:id/inquiries", requireUser, wrap(async (req, res) => {
  const productId = req.params.id;
  const message = qs(req.body.message).trim();
  if (!UUID_RE.test(productId) || !message || message.length > 2000) {
    return res.redirect(`/products/${encodeURIComponent(productId)}?error=invalid_inquiry`);
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT p.id, p.seller_id, p.title, u.role AS seller_role
       FROM products p JOIN users u ON u.id = p.seller_id
       WHERE p.id = ? AND p.status = 'available' LIMIT 1 FOR UPDATE`,
      [productId]
    );
    if (!rows.length || rows[0].seller_id === req.user.id) {
      await connection.rollback();
      return notFoundPage(req, res);
    }
    await connection.execute(
      "INSERT INTO product_inquiries (id, product_id, buyer_id, message) VALUES (?, ?, ?, ?)",
      [randomUUID(), productId, req.user.id, message]
    );
    await insertNotification(connection, {
      userId: rows[0].seller_id,
      type: "product_inquiry",
      title: "New purchase inquiry",
      message: `${req.user.display_name || "A customer"} asked about "${rows[0].title}".`,
      href: rows[0].seller_role === "seller" ? "/dashboard/member" : "/dashboard/products",
    });
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect(`/products/${productId}?message=inquiry_sent`);
}));

router.get("/members", wrap(async (req, res) => {
  const [members] = await pool.execute(
    `SELECT u.id, u.avatar_path, sr.registered_name, sp.nickname, sp.location, sp.bio,
            AVG(mr.rating) AS average_rating, COUNT(mr.id) AS rating_count
     FROM users u
     JOIN seller_profiles sp ON sp.user_id = u.id AND sp.verification_status = 'verified'
     JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id AND sr.company_status = 'active'
     LEFT JOIN member_reviews mr ON mr.member_id = u.id
     WHERE u.role = 'seller' AND u.status = 'active'
     GROUP BY u.id, sr.registered_name, sp.nickname, sp.location, sp.bio
     ORDER BY sr.registered_name`
  );
  sendPage(res, req, {
    title: "Commissioners",
    body: html`<div class="container page-top"><span class="eyebrow">WASAFI TEAM</span><h1>Commissioners</h1><p class="muted">Meet the verified commissioners who help clients complete deals and prepare products for resale.</p>
<div class="dashboard-grid">${members.length ? members.map((m) => html`<article class="dashboard-tile commissioner-directory-card">
${mediaUrl(m.avatar_path) ? html`<button type="button" class="commissioner-avatar-view-button" data-image-viewer-trigger aria-label="View profile photo" title="View profile photo"><img class="commissioner-directory-avatar" src="${mediaUrl(m.avatar_path)}" alt="${m.nickname || m.registered_name} profile photo" loading="lazy"></button>` : html`<span class="commissioner-directory-avatar commissioner-directory-avatar-fallback" aria-hidden="true">${(m.nickname || m.registered_name || "W").slice(0, 1).toUpperCase()}</span>`}
<a class="commissioner-directory-link" href="/members/${m.id}">
<h2>${m.nickname || m.registered_name}</h2><p class="muted">${m.location || "Location not provided"}</p>
<p>${m.average_rating ? html`<span class="rating-display" aria-label="Average rating ${Number(m.average_rating).toFixed(1)} out of 5">${ratingStars(m.average_rating)}</span>` : "Not rated yet"} · ${m.rating_count} ratings</p>
<p class="muted">${m.bio || ""}</p></a></article>`) : html`<div class="empty">No commissioner profiles are available yet.</div>`}</div></div>`,
  });
}));

router.get("/members/:id", wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return notFoundPage(req, res);
  const [rows] = await pool.execute(
    `SELECT u.id, u.phone, u.email, u.avatar_path, sr.registered_name, sp.nickname, sp.location, sp.bio,
            AVG(mr.rating) AS average_rating, COUNT(mr.id) AS rating_count
     FROM users u
     JOIN seller_profiles sp ON sp.user_id = u.id AND sp.verification_status = 'verified'
     JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id AND sr.company_status = 'active'
     LEFT JOIN member_reviews mr ON mr.member_id = u.id
     WHERE u.id = ? AND u.role = 'seller' AND u.status = 'active'
     GROUP BY u.id, u.phone, u.email, sr.registered_name, sp.nickname, sp.location, sp.bio
     LIMIT 1`,
    [req.params.id]
  );
  const member = rows[0];
  if (!member) return notFoundPage(req, res);
  const [reviews] = await pool.execute(
    `SELECT mr.rating, mr.comment, mr.created_at, mr.updated_at, u.display_name AS reviewer_name
     FROM member_reviews mr JOIN users u ON u.id = mr.reviewer_id
     WHERE mr.member_id = ? ORDER BY mr.created_at DESC LIMIT 100`,
    [member.id]
  );
  const [products] = await pool.execute(
    `SELECT p.id, p.title, p.price, p.currency,
            (SELECT pi.storage_path FROM product_images pi
             WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC LIMIT 1) AS image_path
     FROM products p WHERE p.seller_id = ? AND p.status = 'available' ORDER BY p.created_at DESC LIMIT 30`,
    [member.id]
  );
  sendPage(res, req, {
    title: member.nickname || member.registered_name,
    body: html`<main class="container page-top commissioner-public-profile"><span class="eyebrow">VERIFIED WASAFI COMMISSIONER</span>
<div class="commissioner-public-heading">${mediaUrl(member.avatar_path) ? html`<button type="button" class="commissioner-avatar-view-button commissioner-avatar-view-button-inline" data-image-viewer-trigger aria-label="View profile photo" title="View profile photo"><img class="commissioner-public-avatar" src="${mediaUrl(member.avatar_path)}" alt="${member.nickname || member.registered_name} profile photo"></button>` : html`<span class="commissioner-public-avatar commissioner-directory-avatar-fallback" aria-hidden="true">${(member.nickname || member.registered_name || "W").slice(0, 1).toUpperCase()}</span>`}<div><h1>${member.nickname || member.registered_name}</h1><p>${member.nickname ? `Registered name: ${member.registered_name}` : ""}</p></div></div>
${qs(req.query.message) === "rating_saved" ? html`<div class="notice" role="status">Your rating was saved.</div>` : ""}
${qs(req.query.error) === "invalid_review" ? html`<div class="form-error" role="alert">Choose a rating from 1 to 5 and check your comment.</div>` : ""}
<p class="muted">${member.location || "Location not provided"} · ${member.average_rating
    ? html`<span class="rating-display" aria-label="Average rating ${Number(member.average_rating).toFixed(1)} out of 5">${ratingStars(member.average_rating)}</span>`
    : "Not rated yet"} (${member.rating_count} ratings)</p>
<div class="panel"><p>${member.bio || "No bio has been added."}</p><p><a href="tel:${member.phone}">${member.phone || ""}</a></p><p><a href="mailto:${member.email}">${member.email}</a></p></div>
${req.user?.role === "buyer" ? html`<form action="/members/${member.id}/reviews" method="post" class="form-card commissioner-review-form">
<h2>Rate this commissioner</h2><fieldset class="field rating-field"><legend>Rating</legend><div class="rating-stars" data-rating-stars role="radiogroup" aria-label="Choose a rating">
${[5, 4, 3, 2, 1].map((rating) => html`<label class="rating-star-option" data-rating-value="${rating}">
<input type="radio" name="rating" value="${rating}" required aria-label="${rating} star${rating === 1 ? "" : "s"}"><span aria-hidden="true">★</span></label>`)}
</div></fieldset>
<div class="field"><label for="review-comment">Comment (optional)</label><textarea id="review-comment" name="comment" maxlength="1000"></textarea></div><button class="btn">Save rating</button></form>` : ""}
<section class="commissioner-profile-section"><div class="dashboard-section-heading"><div><span class="eyebrow">CURRENT CATALOG</span><h2>Available products</h2><p class="muted">Products currently listed by this commissioner.</p></div></div>
<div class="product-grid">${products.length ? products.map((p) => html`<article class="product-card">
<a class="product-image-link" href="/products/${p.id}" aria-label="View ${p.title}">${p.image_path ? html`<img src="${mediaUrl(p.image_path)}" alt="${p.title}" class="product-image" loading="lazy">` : html`<div class="product-placeholder"><span>WASAFI</span><small>Product photo coming soon</small></div>`}</a>
<div class="product-info"><h3><a href="/products/${p.id}">${p.title}</a></h3><p class="price">${p.currency} ${Number(p.price).toLocaleString("en-RW")}</p><a class="commissioner-view-link" href="/products/${p.id}">View listing →</a></div></article>`) : html`<div class="empty">No products are currently listed by this commissioner.</div>`}</div></section>
<section class="commissioner-profile-section"><div class="dashboard-section-heading"><div><span class="eyebrow">CLIENT FEEDBACK</span><h2>Rating history</h2></div></div>
<div class="panel">${reviews.length ? reviews.map((r) => html`<div class="employee-row"><div><strong>${r.reviewer_name || "WasaFi client"} · <span class="rating-display" aria-label="${r.rating} out of 5">${ratingStars(r.rating)}</span></strong><span>${new Date(r.created_at).toLocaleDateString("en-RW")}${r.updated_at > r.created_at ? " · updated" : ""}</span><p>${r.comment}</p></div></div>`) : html`<p class="muted">No ratings yet.</p>`}</div></section></main>`,
  });
}));

router.post("/members/:id/reviews", requireUser, wrap(async (req, res) => {
  const memberId = req.params.id;
  const rating = Number(req.body.rating);
  const comment = qs(req.body.comment).trim();
  if (req.user.role !== "buyer" || !UUID_RE.test(memberId) || !Number.isInteger(rating) ||
      rating < 1 || rating > 5 || comment.length > 1000) {
    return res.redirect(`/members/${encodeURIComponent(memberId)}?error=invalid_review`);
  }
  const [members] = await pool.execute(
    `SELECT u.id FROM users u
     JOIN seller_profiles sp ON sp.user_id = u.id AND sp.verification_status = 'verified'
     JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id AND sr.company_status = 'active'
     WHERE u.id = ? AND u.role = 'seller' AND u.status = 'active' LIMIT 1`,
    [memberId]
  );
  if (!members.length || memberId === req.user.id) return notFoundPage(req, res);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO member_reviews (id, member_id, reviewer_id, rating, comment)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE rating = VALUES(rating), comment = VALUES(comment)`,
      [randomUUID(), memberId, req.user.id, rating, comment]
    );
    if (result.affectedRows > 0) {
      await notifyCommissionerRating(connection, memberId, rating);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.redirect(`/members/${memberId}?message=rating_saved`);
}));

// ---------- Categories ----------
router.get("/categories", (req, res) => {
  sendPage(res, req, {
    title: "Categories",
    body: html`<div class="container page-top"><span class="eyebrow">DISCOVER</span><h1>Explore marketplace categories</h1><p class="muted">Choose a category or browse a subcategory to find exactly what you need.</p></div>
<div class="container content">${categoryGrid}<div class="category-sections">${MAIN_CATEGORIES.map((category) => html`<section class="category-section">
  <div class="category-section-heading"><div><span class="eyebrow">${category.subs.length} SUBCATEGORIES</span><h2>${category.name}</h2><p class="muted">${category.description}</p></div>
  <a class="section-link" href="/categories/${category.slug}">Browse all ${category.name} →</a></div>
  <div class="sub-list">${category.subs.map((subcategory) => html`<a href="/products?category=${encodeURIComponent(category.slug)}&amp;subcategory=${encodeURIComponent(subcategory)}">${subcategory}</a>`)}</div>
</section>`)}</div></div>`,
  });
});

router.get("/categories/:slug", (req, res) => {
  const cat = MAIN_CATEGORIES.find((c) => c.slug === req.params.slug);
  if (!cat) return notFoundPage(req, res);
  sendPage(res, req, {
    title: cat.name,
    body: html`<div class="container page-top category-page-heading"><span class="eyebrow">MARKETPLACE CATEGORY</span><h1>${cat.name}</h1><p class="muted">${cat.description}. Choose a subcategory to refine your search.</p></div>
<div class="container content"><div class="category-subcategory-grid">${cat.subs.map((subcategory) => html`<a class="subcategory-card" href="/products?category=${cat.slug}&amp;subcategory=${encodeURIComponent(subcategory)}"><span>${icons[cat.icon](20)}</span><strong>${subcategory}</strong><small>Explore listings ${icons.chevronDown(13)}</small></a>`)}</div></div>`,
  });
});

// ---------- Sold ----------
router.get("/sold", wrap(async (req, res) => {
  const products = await fetchProductCards("sold", 60);
  sendPage(res, req, {
    title: "Sold products",
    body: html`<div class="container page-top"><h1>Sold products</h1><p class="muted">See products marked as sold by their sellers.</p></div><div class="container content">${productGrid(products, "No sold listings are available to display yet.")}</div>`,
  });
}));

// ---------- Static pages ----------
router.get("/about", (req, res) => {
  sendPage(res, req, {
    title: "About",
    description: "Learn how WasaFi Light Market connects buyers, clients and verified commissioners across Rwanda, and how the marketplace handles listings and deals.",
    body: html`<div class="container page-top"><h1>About WasaFi Light Market</h1>
<div class="panel"><p>WasaFi Light Market is a Rwanda-focused online marketplace for discovering electronics, vehicles, property, home and garden goods, agricultural products, fashion and local services.</p>
<h2>How the marketplace works</h2>
<p>Visitors can browse public categories and available listings. A client creates an account to publish a product for review and to manage its sale. Client listings remain private to the client, verified commissioners and administrators until a commissioner completes the purchase.</p>
<p>Verified commissioners can express interest in a client listing. The client chooses a commissioner and sends an offer. Once the commissioner accepts, the deal is locked while the purchase is completed. After recording the purchase, the commissioner can prepare and publish the item for resale. Buyers can then contact the seller, ask questions and arrange the transaction directly.</p>
<p>Clients and buyers can review commissioner profiles and ratings. WasaFi provides marketplace tools and does not guarantee a product's ownership, condition, listing accuracy or transaction outcome. Always inspect items and verify important details before paying.</p>
<p>Platform design and development: <a href="https://github.com/vainqueurkaro" rel="me">Vainqueur Karo</a>.</p></div></div>`,
  });
});

const steps = [
  ["1. Create a client account", "Sign up to browse, buy, and list products for WasaFi commissioners."],
  ["2. Publish a client product", "Add the product details, price and contact information. Only verified commissioners and administrators can view it."],
  ["3. Choose a commissioner", "Commissioners can express interest. Choose one commissioner and send them an offer."],
  ["4. Confirm the deal", "When the selected commissioner accepts, your listing locks so it cannot be edited while the deal is active."],
  ["5. Complete the purchase", "After the commissioner records the purchase, the product moves into their company listings and becomes available for resale."],
  ["6. Customize and resell", "The commissioner can update the product listing and price, but its condition cannot be changed."],
  ["7. Rate a commissioner", "Clients can view commissioner profiles, contact information and dated rating history."],
];
router.get("/how-it-works", (req, res) => {
  sendPage(res, req, {
    title: "How it works",
    body: html`<div class="container page-top"><h1>How WasaFi works</h1><div class="dashboard-grid">${steps.map(([h, p]) => html`<div class="dashboard-tile"><h3>${h}</h3><p class="muted">${p}</p></div>`)}</div><div class="notice">Client product listings are not public until a commissioner buys them and lists them for resale.</div></div>`,
  });
});

// ---------- Uploaded images (/media/products/..., /media/avatars/...) ----------
router.get("/media/*", wrap(async (req, res) => {
  const relativePath = String(req.params[0] || "");
  const segments = relativePath.split("/");
  const abs = resolveInside(PUBLIC_MEDIA_ROOT, relativePath);
  const mime = MIME_BY_EXT[relativePath.split(".").pop()?.toLowerCase() ?? ""];
  if (!abs || !mime) return res.sendStatus(404);

  let isPublic = false;
  if (segments[0] === "avatars" && segments.length === 3) {
    isPublic = true;
  } else if (segments[0] === "products" && segments.length === 4) {
    const [rows] = await pool.execute(
      `SELECT p.status, p.seller_id FROM product_images pi
       JOIN products p ON p.id = pi.product_id
       WHERE pi.storage_path = ? LIMIT 1`,
      [relativePath]
    );
    const product = rows[0];
    if (!product) return res.sendStatus(404);
    if (product.status === "available" || product.status === "sold") {
      isPublic = true;
    } else {
      let activeMember = false;
      if (req.user?.role === "seller") {
        const [memberships] = await pool.execute(
          `SELECT sp.user_id FROM seller_profiles sp
           JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
           WHERE sp.user_id = ? AND sp.verification_status = 'verified'
             AND sr.company_status = 'active' LIMIT 1`,
          [req.user.id]
        );
        activeMember = memberships.length > 0;
      }
      if (!req.user || (req.user.role !== "admin" && req.user.id !== product.seller_id && !activeMember)) {
        return res.sendStatus(404);
      }
    }
  } else {
    return res.sendStatus(404);
  }

  let data;
  try { data = await readFile(abs); } catch { return res.sendStatus(404); }
  res.set({
    "Content-Type": mime,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": isPublic ? "public, max-age=3600" : "private, no-store",
  });
  res.send(data);
}));

export default router;
