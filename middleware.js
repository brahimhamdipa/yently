// Routing Middleware — clean links (yently.com/<slug>).
// When someone opens a single-segment path that is a paid clean link,
// rewrite (server-side, the browser URL stays clean) to the shop's
// real page: /<system>?<param>=<shop_slug> (e.g. /demo-pos ->
// /pos?s=demo-pos). The one exception is the live-chat demo:
// /demo-chat -> /demo-live-chat, the public chat demo page (no shop
// folder, no query param). A clean link's own files (style.css, app.js,
// html5-qrcode.min.js, …) are rewritten the same way:
// /<slug>/<file> -> /<system>/<file>, because the shop app's
// bootstrap loads its files relative to the URL it was opened at.
// Everything else passes through untouched (next()), so a bad lookup
// or a missing slug can never break the site — the SPA just handles
// the path as before.
//
// Fail-open by design: any error (Supabase down, bad row, unknown
// system) falls through to next(). Known routes, system folders and
// static assets are skipped before any database call.
//
// NOTE: a server-side rewrite does NOT change location.search in the
// browser, so each shop app also reads its slug from the last path
// segment when the query param is empty (see the SLUG fallback in
// public/<system>/app.js). The middleware + that fallback together
// make the clean link work.

import { next, rewrite } from '@vercel/functions'

export const config = {
  // A clean link page (one segment) and its files (slug + a path).
  matcher: ['/:slug', '/:slug/:path*'],
  runtime: 'nodejs',
}

const SUPABASE_URL = 'https://deykvlxikzwwrygmkdly.supabase.co'
const SUPABASE_ANON_KEY = 'sb_publishable_e2uwGgFB0SvVQS-TZahArQ_mjypz9Vr'

// Paths that are NOT clean links — skip before any database call.
// System folders (real static files), the SPA's own routes and its
// asset folder.
const KNOWN = new Set([
  'admin',
  'assets',
  'demo-live-chat',
  'demo-tv-gallery',
  'direct-upload',
  'track', // public order tracking — never a clean link (see /track route)
  'extra-students', // extra-student places — never a clean link
  'pass-recovery', // pass recovery — never a clean link (see /pass-recovery route)
  'flights', // Flights hub — never a clean link (see /flights route)
  'shop', // Shop hub — never a clean link (see /shop route)
  'cars', // Cars hub — never a clean link (see /cars route)
  'shoplogin', // shop seller login — never a clean link (see /shoplogin route)
  'carslogin', // car seller login — never a clean link (see /carslogin route)
  'sell-a-car', // Sell a Car page — never a clean link (see /sell-a-car route)
  'pos',
  'diner',
  'barbers',
  'dealer',
  'employee',
  'bodyshop',
  'houses',
  'doctor',
  'holiday',
  'rentals',
  'laundry',
  'gym',
  'kids', // Kids home page folder (public/kids/) — never a clean link
  'kids-math',
  'kids-english',
  'kids-arabic',
  'kids-french',
  'kids-spanish',
  'kids-science',
  'kids-geography',
  'kids-coding',
  'kids-reading',
])

// Query-param each system reads its slug from.
const PARAM_BY_SYSTEM = {
  pos: 's',
  diner: 'r',
  barbers: 's',
  dealer: 'd',
  employee: 'e',
  bodyshop: 'b',
  houses: 'h',
  doctor: 'doc',
  holiday: 'hol',
  rentals: 'c',
  laundry: 'l',
  gym: 's',
}

function paramFor(system) {
  if (PARAM_BY_SYSTEM[system]) return PARAM_BY_SYSTEM[system]
  if (system.startsWith('kids-')) return 's'
  return null // unknown system — do not rewrite
}

// Folder a system lives in, when it differs from the system key: a
// bundle Clean Link (system 'kids-bundle') opens the Kids home page
// folder 'kids' (public/kids/), not a 'kids-bundle' folder (none
// exists). Every other system lives in a folder of its own name.
const FOLDER_BY_SYSTEM = {
  'kids-bundle': 'kids',
}

function folderFor(system) {
  return FOLDER_BY_SYSTEM[system] || system
}

function isKnownSystem(system) {
  return Boolean(PARAM_BY_SYSTEM[system]) || system.startsWith('kids-') || system === 'live-chat'
}

// Cancelled-service gate (Phase 2): a service the owner has
// cancelled stays offline. The check FAILS OPEN — any error
// (network, non-OK response, bad JSON, missing table) returns false
// and the request proceeds exactly as if the service were not
// cancelled, so a failing check can never take a live service down.
async function isCancelledService(system, slug) {
  try {
    if (!system || !slug) return false
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/cancelled_services?system=eq.${encodeURIComponent(system)}&shop_slug=eq.${encodeURIComponent(slug)}&select=system,shop_slug&limit=1`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      },
    )
    if (!res.ok) return false
    const rows = await res.json()
    if (!Array.isArray(rows)) return false
    return rows.length > 0
  } catch (e) {
    return false
  }
}

// Branded offline page for a cancelled service: plain English, no
// slugs, system names, folder names or link patterns anywhere.
const OFFLINE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>This service is no longer available — Yently</title>
<style>
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #111827; background: #f9fafb; }
header { background: #059669; color: #fff; padding: 18px 20px; font-size: 22px; font-weight: 800; letter-spacing: 1px; }
main { max-width: 560px; margin: 48px auto; padding: 0 20px; text-align: center; }
h1 { font-size: 24px; margin: 0 0 12px; }
p { font-size: 16px; line-height: 1.6; color: #4b5563; margin: 0 0 20px; }
a { color: #059669; font-weight: 700; }
a:hover { color: #047857; }
.rule { width: 64px; height: 4px; background: #f5a623; border-radius: 2px; margin: 0 auto 24px; }
</style>
</head>
<body>
<header>YENTLY</header>
<main>
<div class="rule"></div>
<h1>This service is no longer available</h1>
<p>This service has been closed and is no longer available.</p>
<p><a href="https://yently.com">Back to Yently</a></p>
</main>
</body>
</html>`

function offlineResponse() {
  return new Response(OFFLINE_PAGE, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

// Branded page for a deleted clean link: the short link was removed
// with its shop, so the link itself is gone — plain English, no
// slugs, system names, folder names or link patterns anywhere.
const DELETED_LINK_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>This link is no longer available — Yently</title>
<style>
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #111827; background: #f9fafb; }
header { background: #059669; color: #fff; padding: 18px 20px; font-size: 22px; font-weight: 800; letter-spacing: 1px; }
main { max-width: 560px; margin: 48px auto; padding: 0 20px; text-align: center; }
h1 { font-size: 24px; margin: 0 0 12px; }
p { font-size: 16px; line-height: 1.6; color: #4b5563; margin: 0 0 20px; }
a { color: #059669; font-weight: 700; }
a:hover { color: #047857; }
.rule { width: 64px; height: 4px; background: #f5a623; border-radius: 2px; margin: 0 auto 24px; }
</style>
</head>
<body>
<header>YENTLY</header>
<main>
<div class="rule"></div>
<h1>This link is no longer available</h1>
<p>This link has been removed and is no longer available.</p>
<p><a href="https://yently.com">Back to Yently</a></p>
</main>
</body>
</html>`

function deletedLinkResponse() {
  return new Response(DELETED_LINK_PAGE, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

// Deleted-clean-link check: a short link whose row was removed with
// its shop leaves a tombstone in deleted_clean_links. FAILS OPEN —
// any error returns false and the request proceeds exactly as if the
// link never existed, so a failing check can never break the site.
async function isDeletedCleanLink(slug) {
  try {
    if (!slug) return false
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/deleted_clean_links?slug=eq.${encodeURIComponent(slug)}&select=slug&limit=1`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
        },
      },
    )
    if (!res.ok) return false
    const rows = await res.json()
    if (!Array.isArray(rows)) return false
    return rows.length > 0
  } catch (e) {
    return false
  }
}

export default async function middleware(request) {
  try {
    const url = new URL(request.url)
    const path = url.pathname.replace(/^\/+|\/+$/g, '')
    if (!path) return next()
    const parts = path.split('/')
    // A file at the root (favicon.ico, robots.txt, …) — not a clean
    // link. Only checked for single-segment paths: a clean link's
    // own files (/demo-pos/app.js) always contain a dot in the file
    // name, so they must not be skipped here.
    if (parts.length === 1 && parts[0].includes('.')) return next()
    const first = parts[0].toLowerCase()
    // Cancelled-service gate for known-system paths (Phase 2,
    // extended Phase 8 for the Kids Bundle): a single-segment
    // system page carrying its slug query param (e.g.
    // /diner?r=<slug>) goes offline when that service is
    // cancelled. Runs BEFORE the KNOWN early-return below, but ONLY
    // when the slug param is present and non-empty — with no slug
    // param, behaviour is exactly as before. Multi-segment paths
    // (system files) and non-system KNOWN entries ('track', 'admin',
    // …) are never checked: isKnownSystem is false for those, and
    // paramFor('live-chat') is null.
    // The Kids home page (/kids?s=<slug>) has no system of its own
    // in cancelled_services: a bundle cancellation is stored under
    // system 'kids-bundle' (see gate_cancel), so the home page
    // checks that system, not 'kids' — and 'kids' is NOT in
    // PARAM_BY_SYSTEM, so it is named here explicitly. A Kids
    // subject page (/kids-<subject>?s=<slug>) checks its own system
    // AND 'kids-bundle', so a cancelled bundle family goes offline
    // in every subject too — a bundle slug can never be a
    // per-subject shop slug (create_kids_bundle_account refuses a
    // slug taken in any of the 9 subject tables), so the second
    // check can never take a per-subject school down. Both checks
    // fail open inside isCancelledService, like the rest.
    if (parts.length === 1 && (isKnownSystem(first) || first === 'kids')) {
      const param = first === 'kids' ? 's' : paramFor(first)
      const slugParam = param ? url.searchParams.get(param) : null
      if (slugParam) {
        const systems = first === 'kids' ? ['kids-bundle'] : first.startsWith('kids-') ? [first, 'kids-bundle'] : [first]
        const checks = await Promise.all(systems.map((s) => isCancelledService(s, slugParam)))
        if (checks.some(Boolean)) {
          return offlineResponse()
        }
      }
    }
    if (KNOWN.has(first)) return next()
    const slug = first.replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '')
    if (!slug) return next()

    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/clean_links?slug=eq.${encodeURIComponent(slug)}&select=system,shop_slug`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      },
    )
    if (!res.ok) return next()
    const rows = await res.json()
    if (!Array.isArray(rows) || rows.length === 0) {
      // Deleted clean link: the short link was removed with its shop,
      // so show the branded "no longer available" page instead of
      // falling through to the SPA's provider-form lookup.
      if (await isDeletedCleanLink(slug)) return deletedLinkResponse()
      return next()
    }
    const row = rows[0]
    if (!row.system || !row.shop_slug || !isKnownSystem(row.system)) return next()

    if (parts.length === 1) {
      // Live-chat demo: /demo-chat -> /demo-live-chat (the public
      // chat demo page — no shop folder, no query param).
      if (row.system === 'live-chat') {
        return rewrite(new URL('/demo-live-chat', request.url))
      }
      // Cancelled-service gate for clean links (Phase 2): a paid
      // clean link whose service is cancelled goes offline instead
      // of rewriting. Fail-open: a failing check proceeds with the
      // rewrite exactly as if the service were not cancelled.
      if (await isCancelledService(row.system, row.shop_slug)) {
        return offlineResponse()
      }
      // Clean-link page: /<slug> -> /<system>?<param>=<shop_slug>.
      const param = paramFor(row.system)
      if (!param) return next()
      const target = new URL(`/${folderFor(row.system)}`, request.url)
      target.search = `?${param}=${encodeURIComponent(row.shop_slug)}`
      return rewrite(target)
    }

    // The live-chat demo has no files of its own — nothing to rewrite.
    if (row.system === 'live-chat') return next()

    // Clean-link file: /<slug>/<rest...> -> /<system>/<rest...>.
    // The shop app's bootstrap loads style.css, app.js and the
    // scanner library relative to the URL, so these must resolve to
    // the real system folder.
    const rest = parts.slice(1).join('/')
    if (!rest) return next()
    const target = new URL(`/${folderFor(row.system)}/${rest}`, request.url)
    target.search = url.search
    return rewrite(target)
  } catch (e) {
    // Fail open — never break the site because the lookup failed.
    return next()
  }
}
