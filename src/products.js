import pool from "./db.js";
import { html, icons } from "./html.js";
import { mediaUrl } from "./storage.js";

const PHONE_SPECS_MARKER = "Verified phone model: ";

export function extractPhoneSpecs(description) {
  const text = String(description || "");
  const markerIndex = text.lastIndexOf(PHONE_SPECS_MARKER);
  if (markerIndex < 0) return "";
  return text.slice(markerIndex + PHONE_SPECS_MARKER.length)
    .replace(/\s*\(TAC \d{8}\)\s*$/, "")
    .trim();
}

export function withoutPhoneSpecs(description) {
  const text = String(description || "");
  const markerIndex = text.lastIndexOf(PHONE_SPECS_MARKER);
  return markerIndex < 0 ? text : text.slice(0, markerIndex).trimEnd();
}

export function normalizeWhatsAppPhone(phone) {
  let digits = String(phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = `250${digits.slice(1)}`;
  else if (digits.length === 9) digits = `250${digits}`;
  return digits;
}

function ratingStars(rating) {
  const filled = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return "★".repeat(filled) + "☆".repeat(5 - filled);
}

export function productPurchaseInquiryAction(productId, title) {
  return html`<form action="/products/${productId}/inquiries" method="post" class="product-purchase-form">
    <input type="hidden" name="message" value="I am interested in purchasing ${title}. Please contact me to arrange payment and collection.">
    <button class="btn product-purchase-action" type="submit">${icons.tag(17)}<span>Purchase</span></button>
  </form>`;
}

export function productContactActions(phone, title, { purchaseAction = "" } = {}) {
  const whatsappPhone = normalizeWhatsAppPhone(phone);
  if (!whatsappPhone && !purchaseAction) return html``;

  const message = encodeURIComponent(`Hello, I am interested in: ${title}`);
  const layoutClass = purchaseAction
    ? ` product-contact-actions-purchase${whatsappPhone ? "" : " product-purchase-only"}`
    : "";
  return html`<div class="product-contact-actions${layoutClass}">
    ${whatsappPhone ? html`<a class="btn product-call-action" href="tel:+${whatsappPhone}" aria-label="Call seller">
      ${icons.phoneCall(17)}<span>Call</span></a>
    <a class="btn product-whatsapp-action" href="https://wa.me/${whatsappPhone}?text=${message}"
       target="_blank" rel="noopener noreferrer" aria-label="Contact seller on WhatsApp">
      ${icons.whatsapp(20)}<span>WhatsApp</span></a>` : ""}
    ${purchaseAction}
  </div>`;
}

/** Products (with category name and first image) for cards on home / sold pages. */
export async function fetchProductCards(status, limit) {
  const safeLimit = Math.max(1, Math.min(Math.trunc(limit), 100));
  const [rows] = await pool.query(
    `SELECT p.id, p.title, p.description, p.price, p.currency, p.status, p.\`condition\` AS product_condition,
            CASE WHEN p.status = 'available' AND u.role = 'seller' THEN COALESCE(sr.phone, u.phone)
                 WHEN p.status = 'available' AND u.phone_public = 1 THEN u.phone
                 ELSE NULL END AS contact_phone,
            u.id AS seller_id, u.role AS seller_role,
            COALESCE(sp.nickname, sr.registered_name, u.display_name, 'WasaFi seller') AS seller_name,
            COALESCE(r.average_rating, 0) AS average_rating,
            COALESCE(r.rating_count, 0) AS rating_count,
            c.name AS category_name,
            (SELECT img.storage_path FROM product_images img
               WHERE img.product_id = p.id
               ORDER BY img.sort_order ASC LIMIT 1) AS storage_path
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN users u ON u.id = p.seller_id
     LEFT JOIN seller_profiles sp ON sp.user_id = u.id
     LEFT JOIN seller_registry sr ON sr.employee_id = sp.employee_registry_id
     LEFT JOIN (
       SELECT member_id, AVG(rating) AS average_rating, COUNT(*) AS rating_count
       FROM member_reviews GROUP BY member_id
     ) r ON r.member_id = u.id
     WHERE p.status = ?
       AND (p.status <> 'available' OR u.status = 'active')
       AND (p.status <> 'available' OR u.role <> 'seller'
         OR (u.status = 'active' AND sp.verification_status = 'verified' AND sr.company_status = 'active'))
     ORDER BY p.created_at DESC
     LIMIT ${safeLimit}`,
    [status]
  );
  return rows;
}

export function productCard(row, { selectable = false, currentUserId = null } = {}) {
  const condition = String(row.product_condition || "used").replaceAll("_", " ");
  const currency = row.currency || "RWF";
  const imageUrl = mediaUrl(row.storage_path);
  const purchaseAction = row.status === "available" && currentUserId && currentUserId !== row.seller_id
    ? productPurchaseInquiryAction(row.id, row.title)
    : "";
  const contactActions = row.contact_phone || purchaseAction
    ? productContactActions(row.contact_phone, row.title, { purchaseAction })
    : "";
  const whatsappPhone = normalizeWhatsAppPhone(row.contact_phone);
  const price = `${currency} ${Number(row.price).toLocaleString("en-RW", { maximumFractionDigits: 0 })}`;
  const phoneSpecs = row.category_name === "Phones and smartphones" ? extractPhoneSpecs(row.description) : "";
  const ratingCount = Number(row.rating_count) || 0;
  const averageRating = Number(row.average_rating) || 0;
  const ratingLabel = ratingCount
    ? `Average commissioner rating ${averageRating.toFixed(1)} out of 5 from ${ratingCount} ratings`
    : "This commissioner has no ratings yet";
  const rating = row.seller_role === "seller"
    ? html`<p class="product-rating"><span class="product-rating-label">Commissioner rating</span>
      <span class="rating-display" aria-label="${ratingLabel}">${ratingStars(averageRating)}</span>
      <span class="product-rating-count">${ratingCount
        ? `${averageRating.toFixed(1)} · ${ratingCount} rating${ratingCount === 1 ? "" : "s"}`
        : "No ratings yet"}</span></p>`
    : "";
  const cartData = row.status === "available"
    ? html`data-marketplace-product data-product-id="${row.id}" data-product-title="${row.title}"
      data-product-seller="${row.seller_name || "WasaFi seller"}" data-product-phone="${whatsappPhone}"
      data-product-price="${price}"`
    : "";
  return html`<article class="product-card" ${cartData}>
  <div class="product-card-image-wrap">
  <a href="/products/${row.id}" class="product-image-link" aria-label="View ${row.title}">
    ${imageUrl
      ? html`<img src="${imageUrl}" alt="${row.title}" class="product-image" loading="lazy">`
      : html`<div class="product-placeholder"><span>WASAFI</span><small>Product photo coming soon</small></div>`}
  </a>
  ${selectable && row.status === "available"
    ? html`<button class="product-cart-toggle" type="button" aria-label="Add ${row.title} to buy list" aria-pressed="false" data-cart-toggle><span aria-hidden="true">♡</span></button>`
    : ""}
  </div>
  <div class="product-info">
    <span class="eyebrow">${row.category_name ?? "Marketplace"}</span>
    <h3><a href="/products/${row.id}">${row.title}</a></h3>
    <p class="price">${price}</p>
    ${phoneSpecs ? html`<p class="product-card-phone-specs"><strong>Phone specs</strong><span>${phoneSpecs}</span></p>` : ""}
    <div class="product-meta"><span>${condition}</span><span>View listing ↗</span></div>
    ${rating}
    ${contactActions}
  </div>
</article>`;
}

export function productGrid(rows, emptyText, { selectable = false, currentUserId = null } = {}) {
  return rows.length
    ? html`<div class="product-grid">${rows.map((row) => productCard(row, { selectable, currentUserId }))}</div>`
    : html`<div class="empty">${emptyText}</div>`;
}
