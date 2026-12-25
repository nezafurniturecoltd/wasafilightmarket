import { html, icons, toString } from "./html.js";
import { mediaUrl } from "./storage.js";
import { MAIN_CATEGORIES } from "./constants.js";

const categoryUrl = (category, subcategory) =>
  `/products?category=${encodeURIComponent(category.slug)}&subcategory=${encodeURIComponent(subcategory)}`;

function initials(name) {
  return (
    name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "U"
  );
}

function header(user) {
  const displayName = user?.display_name || user?.email?.split("@")[0] || "My account";
  const avatarUrl = mediaUrl(user?.avatar_path);
  const unreadCount = Math.max(0, Number(user?.unread_notification_count) || 0);
  const notificationLabel = unreadCount
    ? `Notifications, ${unreadCount} unread`
    : "Notifications";
  return html`<header class="site-header">
  <div class="container nav">
    <a href="/" class="brand" aria-label="WasaFi Light Market home">
      <img class="brand-mark" src="/logo/wasafi-shop-icon.svg" alt="" width="42" height="42">
      <span>WasaFi <b>Light Market</b></span>
    </a>
    <nav aria-label="Main navigation">
      <a href="/products" data-i18n="marketplace">Marketplace</a>
      <details class="nav-dropdown">
        <summary><span data-i18n="categories">Categories</span>${icons.chevronDown(13)}</summary>
        <div class="category-dropdown">
          <div class="category-dropdown-heading"><div><strong>Browse by category</strong><span>Find the right section for what you need.</span></div><a href="/categories">All categories</a></div>
          <div class="category-menu-grid">${MAIN_CATEGORIES.map((category) => html`<section class="category-menu-card">
            <a class="category-menu-title" href="/categories/${category.slug}">${icons[category.icon](19)}<span>${category.name}</span></a>
            <p>${category.description}</p>
            <div class="category-menu-links">${category.subs.slice(0, 3).map((subcategory) => html`<a href="${categoryUrl(category, subcategory)}">${subcategory}</a>`)}</div>
            ${category.subs.length > 3 ? html`<a class="category-menu-more" href="/categories/${category.slug}">See all ${category.subs.length} subcategories</a>` : ""}
          </section>`)}</div>
        </div>
      </details>
      <details class="nav-dropdown">
        <summary>Company ${icons.chevronDown(13)}</summary>
        <div class="nav-dropdown-panel">
          <a href="/members" data-nav="/members">Commissioners</a><a href="/sold" data-nav="/sold">Sold items</a>
          <a href="/how-it-works" data-nav="/how-it-works">How it works</a><a href="/about" data-nav="/about">About WasaFi</a>
        </div>
      </details>
      ${user?.role === "seller"
        ? html`<a class="nav-sell-link" href="/dashboard/member">Commissioner workspace</a>`
        : user?.role === "admin"
        ? html`<a class="nav-sell-link" href="/admin">Admin console</a>`
        : html`<a class="nav-sell-link" href="${user ? "/dashboard/products/new" : "/register"}" data-i18n="sell">Sell</a>`}
    </nav>
    <div class="nav-actions">
      <details class="language-menu">
        <summary aria-label="Choose language"><span data-language-label>EN</span>${icons.chevronDown(13)}</summary>
        <div class="language-options" role="group" aria-label="Language">
          <button type="button" data-language="en">English</button>
          <button type="button" data-language="rw">Kinyarwanda</button>
          <button type="button" data-language="fr">Francais</button>
        </div>
      </details>
      <button type="button" class="mode-toggle" data-mode-toggle aria-label="Switch to dark mode" title="Switch theme">
        <span data-mode-icon aria-hidden="true">☾</span>
      </button>
      <a class="icon-link" href="/products" aria-label="Search listings">${icons.search(19)}</a>
      ${user ? html`<a class="notification-link" href="/notifications" aria-label="${notificationLabel}" title="Notifications">
        ${icons.bell(19)}${unreadCount ? html`<span class="notification-badge" aria-hidden="true">${unreadCount > 99 ? "99+" : unreadCount}</span>` : ""}
      </a>` : ""}
      ${user ? html`<details class="profile-menu">
        <summary aria-label="Open account menu">
          <span class="profile-avatar" aria-hidden="true">${avatarUrl
            ? html`<img src="${avatarUrl}" alt="">`
            : initials(displayName)}</span>
          <span class="profile-name">${displayName}</span>
          ${icons.chevronDown(15)}
        </summary>
        <div class="profile-dropdown">
          <span class="profile-dropdown-user">
            <span class="profile-avatar profile-avatar-large" aria-hidden="true">${avatarUrl
              ? html`<img src="${avatarUrl}" alt="">`
              : initials(displayName)}</span>
            <span><strong>${displayName}</strong><span class="profile-email">${user.email}</span></span>
          </span>
          <span class="profile-dropdown-label">WORKSPACE</span>
          <a href="/dashboard">${icons.dashboard(16)} Dashboard</a>
          <a href="/dashboard/profile">${icons.user(16)} Profile settings</a>
          ${user.role !== "admin" ? html`<a href="/dashboard/products">${icons.search(16)} My listings</a>` : ""}
          <a href="/notifications">${icons.bell(16)} Notifications${unreadCount ? html`<span class="profile-notification-count">${unreadCount > 99 ? "99+" : unreadCount}</span>` : ""}</a>
          ${user.role === "buyer" ? html`<a href="/dashboard/seller-verification">${icons.shield(16)} Commissioner access</a>` : ""}
          ${user.role === "seller" ? html`<a href="/dashboard/member">${icons.briefcase(16)} Commissioner workspace</a><a href="/members/${user.id}">${icons.user(16)} Public profile</a>` : ""}
          ${user.role === "admin" ? html`<a href="/admin">${icons.shield(16)} Administrator console</a>` : ""}
          ${user.role !== "admin" ? html`<span class="profile-dropdown-label">SUPPORT</span><a href="/report">${icons.shield(16)} Report a problem</a>` : ""}
          <form method="post" action="/logout"><button type="submit" class="profile-logout">Log out</button></form>
        </div>
      </details>` : html`<a class="login-link" href="/login">${icons.user(16)} Sign in</a>`}
      <details class="mobile-menu">
        <summary aria-label="Open navigation menu">${icons.menu(21)}</summary>
        <nav aria-label="Mobile navigation">
          <div class="mobile-nav-primary">
            <a href="/products" data-i18n="marketplace">Marketplace</a>
            <details class="mobile-nav-group">
              <summary><span>Browse categories</span>${icons.chevronDown(15)}</summary>
              <div class="mobile-nav-panel">
                <a class="mobile-category-all" href="/categories">Browse all categories</a>
                ${MAIN_CATEGORIES.map((category) => html`<details class="mobile-category-group" name="mobile-category-groups">
                  <summary>${icons[category.icon](17)}<span>${category.name}<small>${category.subs.length} subcategories</small></span>${icons.chevronDown(14)}</summary>
                  <div class="mobile-category-sublist">
                    <a href="/categories/${category.slug}">All ${category.name}</a>
                    ${category.subs.map((subcategory) => html`<a href="${categoryUrl(category, subcategory)}">${subcategory}</a>`)}
                  </div>
                </details>`)}
              </div>
            </details>
            <details class="mobile-nav-group">
              <summary><span>Company</span>${icons.chevronDown(15)}</summary>
              <div class="mobile-nav-panel mobile-company-links">
                <a href="/members" data-nav="/members">Commissioners</a><a href="/sold" data-nav="/sold">Sold items</a>
                <a href="/how-it-works" data-nav="/how-it-works">How it works</a><a href="/about" data-nav="/about">About WasaFi</a>
              </div>
            </details>
            ${user?.role === "seller"
              ? html`<a class="mobile-nav-primary-action" href="/dashboard/member">Open commissioner workspace</a>`
              : user?.role === "admin"
              ? html`<a class="mobile-nav-primary-action" href="/admin">Open admin console</a>`
              : html`<a class="mobile-nav-primary-action" href="${user ? "/dashboard/products/new" : "/register"}">Sell on WasaFi</a>`}
          </div>
          ${user ? html`<div class="mobile-workspace-nav"><span class="mobile-nav-heading">YOUR WORKSPACE</span>
            <a href="/dashboard">${icons.dashboard(16)} Dashboard</a><a href="/dashboard/profile">${icons.user(16)} Profile settings</a>
            ${user.role !== "admin" ? html`<a href="/dashboard/products">${icons.search(16)} My listings</a>` : ""}
            <a href="/notifications">${icons.bell(16)} Notifications${unreadCount ? html` (${unreadCount > 99 ? "99+" : unreadCount})` : ""}</a>
            ${user.role === "buyer" ? html`<a href="/dashboard/seller-verification">${icons.shield(16)} Commissioner access</a>` : ""}
            ${user.role === "seller" ? html`<a href="/members/${user.id}">${icons.user(16)} Public profile</a>` : ""}
            ${user.role === "admin" ? html`<a href="/admin">${icons.shield(16)} Administrator console</a>` : ""}
          </div><form method="post" action="/logout"><button type="submit" class="mobile-logout">Log out</button></form>`
          : html`<div class="mobile-auth-links"><a href="/login">Sign in</a><a href="/register">Create account</a></div>`}
        </nav>
      </details>
    </div>
  </div>
</header>`;
}

function footer() {
  return html`<footer class="footer">
  <div class="container footer-inner">
    <div>
      <div class="footer-brand">WasaFi Light Market</div>
      <p>Connecting Rwanda to trusted local opportunities.</p>
    </div>
    <div class="footer-links">
      <a href="/about">About</a>
      <a href="/how-it-works">How it works</a>
      <a href="/report">Report a problem</a>
      <a href="/register">Join WasaFi</a>
    </div>
    <small><span style="display:inline-block;vertical-align:-2px;margin-right:6px">${icons.shield(14)}</span> <span data-i18n="copyright">Copyright</span> © ${new Date().getFullYear()} WasaFi Light Market. <span data-i18n="rightsReserved">All rights reserved.</span> <span data-i18n="developedBy">Developed by</span> 
    <a href="https://github.com/vainqueurkaro">VENDOR TECH HUB<a><sup>™</sup>. <span>Verify important details before every transaction.</span></small>
  </div>
</footer>`;
}

/** Wraps page content in the shared layout and sends it. */
export function sendPage(res, req, { title, body, status = 200, description }) {
  const siteUrl = "https://wasafilightmarket.wasmer.app";
  const fullTitle = title ? `${title} | WasaFi Light Market` : "WasaFi Light Market | Rwanda Marketplace";
  const desc = description || "Discover electronics, vehicles, property, home and garden goods, agricultural products, fashion and local services across Rwanda.";
  const pageUrl = new URL(req.path, siteUrl).href;
  const previewImage = `${siteUrl}/WSL%20Green%20Gold%20Market%20Logo.png`;
  const page = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="google-site-verification" content="VVan51phvu2iB-x0t4Z6IHV1bYOPM8-eCCRfmKbkOf0" />
<title>${fullTitle}</title>
<meta name="description" content="${desc}">
<meta name="author" content="Vainqueur Karo">
<link rel="canonical" href="${pageUrl}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="WasaFi Light Market">
<meta property="og:title" content="${fullTitle}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${pageUrl}">
<meta property="og:image" content="${previewImage}">
<meta property="og:image:alt" content="WasaFi Light Market logo">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${fullTitle}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${previewImage}">
<link rel="icon" href="/logo/wasafi-shop-icon.svg" type="image/svg+xml">
<link rel="shortcut icon" href="/logo/wasafi-shop-icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/logo/wasafi-shop-icon.svg">
<link rel="stylesheet" href="/css/style.css">
<script src="/js/app.js" defer></script>
</head>
<body>${header(req.user)}${body}<dialog class="profile-image-dialog" data-image-viewer aria-labelledby="image-viewer-title">
<div class="profile-image-dialog-content"><div class="profile-image-dialog-heading"><h2 id="image-viewer-title">Profile photo</h2><button type="button" class="profile-dialog-close" data-image-viewer-close aria-label="Close image">×</button></div>
<img data-image-viewer-image alt=""></div>
</dialog>${footer()}</body>
</html>`;
  res.status(status).type("html").send(toString(page));
}

export function notFoundPage(req, res) {
  sendPage(res, req, {
    title: "Not found",
    status: 404,
    body: html`<div class="container page-top"><h1>Not found</h1><p class="muted">The page or listing you requested does not exist.</p><a class="btn" href="/">Return home</a></div>`,
  });
}
