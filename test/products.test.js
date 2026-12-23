import test from "node:test";
import assert from "node:assert/strict";
import { normalizeWhatsAppPhone, productCard, productContactActions, productPurchaseInquiryAction } from "../src/products.js";
import { toString } from "../src/html.js";

test("WhatsApp phone normalization handles Rwanda local and international numbers", () => {
  assert.equal(normalizeWhatsAppPhone("+250 788 123 456"), "250788123456");
  assert.equal(normalizeWhatsAppPhone("0788-123-456"), "250788123456");
  assert.equal(normalizeWhatsAppPhone("0044 20 1234 5678"), "442012345678");
  assert.equal(normalizeWhatsAppPhone("not a phone"), "");
});

test("product contact actions link to phone and WhatsApp with a listing message", () => {
  const actions = toString(productContactActions("0788 123 456", "Blue phone & case"));

  assert.match(actions, /href="tel:\+250788123456"/);
  assert.match(actions, /aria-label="Call seller"/);
  assert.match(actions, /<svg[^>]*>[\s\S]*<\/svg><span>Call<\/span>/);
  assert.match(actions, /href="https:\/\/wa\.me\/250788123456\?text=Hello%2C%20I%20am%20interested%20in%3A%20Blue%20phone%20%26%20case"/);
  assert.match(actions, /aria-label="Contact seller on WhatsApp"/);
  assert.match(actions, /<svg[^>]*>[\s\S]*<\/svg><span>WhatsApp<\/span>/);
  assert.match(actions, /target="_blank" rel="noopener noreferrer"/);
});

test("product detail purchase action submits a purchase inquiry without a public phone number", () => {
  const productId = "11111111-1111-4111-8111-111111111111";
  const purchase = productPurchaseInquiryAction(productId, "Blue phone & case");
  const actions = toString(productContactActions("", "Blue phone & case", { purchaseAction: purchase }));

  assert.match(actions, /class="product-contact-actions product-contact-actions-purchase product-purchase-only"/);
  assert.match(actions, new RegExp(`action="/products/${productId}/inquiries"`));
  assert.match(actions, /name="message"/);
  assert.match(actions, /I am interested in purchasing Blue phone &amp; case/);
  assert.match(actions, /class="btn product-purchase-action"[^>]*>[\s\S]*<span>Purchase<\/span>/);

  const allActions = toString(productContactActions("0788 123 456", "Blue phone & case", { purchaseAction: purchase }));
  assert.match(allActions, /class="product-contact-actions product-contact-actions-purchase"/);
  assert.match(allActions, /<span>Call<\/span>[\s\S]*<span>WhatsApp<\/span>[\s\S]*<span>Purchase<\/span>/);
});

test("marketplace cards include commissioner stars, public contact, purchase inquiry, and buy-list controls", () => {
  const card = toString(productCard({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Phone & case",
    price: 250000,
    currency: "RWF",
    status: "available",
    product_condition: "used",
    category_name: "Electronics",
    seller_id: "22222222-2222-4222-8222-222222222222",
    seller_role: "seller",
    seller_name: "Commissioner One",
    contact_phone: "0788 123 456",
    average_rating: 4.5,
    rating_count: 2,
  }, { selectable: true, currentUserId: "33333333-3333-4333-8333-333333333333" }));

  assert.match(card, /Average commissioner rating 4\.5 out of 5 from 2 ratings/);
  assert.match(card, /★{5}/);
  assert.match(card, /href="https:\/\/wa\.me\/250788123456\?/);
  assert.match(card, /data-product-phone="250788123456"/);
  assert.match(card, /aria-label="Add Phone &amp; case to buy list" aria-pressed="false"/);
  assert.match(card, /action="\/products\/11111111-1111-4111-8111-111111111111\/inquiries"/);
  assert.match(card, /product-purchase-action/);

  const sellerCard = toString(productCard({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Phone & case",
    price: 250000,
    status: "available",
    seller_id: "22222222-2222-4222-8222-222222222222",
    contact_phone: "0788 123 456",
  }, { currentUserId: "22222222-2222-4222-8222-222222222222" }));
  assert.doesNotMatch(sellerCard, /product-purchase-action/);

  const guestCard = toString(productCard({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Phone & case",
    status: "available",
    seller_id: "22222222-2222-4222-8222-222222222222",
    contact_phone: "0788 123 456",
  }));
  assert.doesNotMatch(guestCard, /product-purchase-action/);

  const noPhoneCard = toString(productCard({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Phone & case",
    status: "available",
    seller_id: "22222222-2222-4222-8222-222222222222",
  }, { currentUserId: "33333333-3333-4333-8333-333333333333" }));
  assert.match(noPhoneCard, /product-purchase-action/);
  assert.doesNotMatch(noPhoneCard, /product-call-action|product-whatsapp-action/);

  const soldCard = toString(productCard({
    id: "11111111-1111-4111-8111-111111111111",
    title: "Phone & case",
    status: "sold",
    seller_id: "22222222-2222-4222-8222-222222222222",
    contact_phone: "0788 123 456",
  }, { currentUserId: "33333333-3333-4333-8333-333333333333" }));
  assert.doesNotMatch(soldCard, /product-purchase-action/);
});
