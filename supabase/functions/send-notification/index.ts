// Supabase Edge Function: send-notification
// Sends an email to brahimhamdipa@gmail.com on every submission.
// (v6, 2026-12-06: shop submissions ALSO email the shop owner — when that
// shop's email-notifications switch is ON (default) — so the owner can turn
// their copy off from Setup while Yently's copy always goes out. See the
// owner-copy block after the main send below.)
// Deploy: replace the WHOLE file in the Supabase dashboard
// (Edge Functions -> send-notification), then Deploy.
// Set secrets: supabase secrets set RESEND_API_KEY=re_xxx NOTIFY_TO=brahimhamdipa@gmail.com
// Pass Recovery also needs: supabase secrets set RECOVERY_SECRET=<the value
// stored in private_secrets by SQL paste 01> — the code branch below
// only sends when the caller proves it knows that secret, so the open
// owner-notification path can never be used to email a code to an
// arbitrary address.
//
// Owner emails come in three shapes:
//  - A System / Add-on JUST PURCHASED (the caller sends record.sold
//    with the plan name, e.g. "Restaurant ordering page"): a huge red
//    header with the system name in giant white bold type + "JUST
//    SOLD!", then the same information organised into labelled
//    sections — the customer's details in their own blue block, in a
//    different style and colour from the rest, so they stand out.
//  - A Shop order / hold (table store_orders or store_holds): a
//    green header with the order number and store, then the customer
//    block, an items table with a big total, and a fulfilment block
//    (pickup place or delivery address). No raw JSON dump.
//  - Every other submission: a SMALL banner on top — a different
//    colour (and icon) per type, so the kind of email is clear at
//    a glance — then the same organised layout below it: customer
//    block, labelled rows, items, a big Total, message as prose.
//    Shop 🛒 green, Cars 🚗 orange, Flights ✈️ blue, Cancellations
//    🚫 purple, everything else 📩 navy. The red header stays
//    reserved for a System / Add-on just sold. No raw JSON dump
//    anywhere. (v5, 2026-12-01: the plain layout used to be a
//    <pre> JSON dump — that is what this version replaces.)

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!
const NOTIFY_TO = Deno.env.get("NOTIFY_TO") ?? "brahimhamdipa@gmail.com"
const RECOVERY_SECRET = Deno.env.get("RECOVERY_SECRET") ?? ""

// Escape customer-entered text before it goes into the HTML email,
// so a "<" in a name or note can never break the layout.
function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

// Plan names arrive as e.g. "Restaurant ordering page" or
// "Extra students — Kids Math page" — the header shows the short
// system name: "Restaurant", "Extra students — Kids Math".
function soldDisplayName(raw: unknown): string {
  const name = String(raw || "").replace(/ ordering page$/i, "").replace(/ page$/i, "").trim()
  return name || "Yently"
}

// Small-banner style per email type (owner emails that are NOT a
// sale). Colour + icon carry the type; the banner text is the
// subject, so the email still reads as itself.
const BANNER_STYLES: Record<string, { bg: string; icon: string }> = {
  shop:    { bg: "#1e7d32", icon: "🛒" },
  cars:    { bg: "#c2410c", icon: "🚗" },
  flights: { bg: "#0369a1", icon: "✈️" },
  cancel:  { bg: "#6d28d9", icon: "🚫" },
  other:   { bg: "#1f2a44", icon: "📩" },
}

function bannerKind(table: unknown, subject: unknown): string {
  const t = String(table || "").toLowerCase()
  const s = String(subject || "").toLowerCase()
  if (t === "store_orders" || t === "store_holds") return "shop"
  if (t === "car_sell_requests") return "cars"
  if (t === "flight_bookings" || t === "traveler_pdf") return "flights"
  if (s.startsWith("pay flight") || s.startsWith("flight")) return "flights"
  if (s.startsWith("car") || s.startsWith("new car")) return "cars"
  if (s.startsWith("cancellation")) return "cancel"
  return "other"
}
function soldEmailHtml(subject: string, record: Record<string, any>): string {
  const soldName = soldDisplayName(record.sold || record.plan).toUpperCase()
  const price = record.price !== undefined && record.price !== null && record.price !== ""
    ? `$${Number(record.price) || record.price}/month`
    : ""

  // Labelled rows for the organised details section (only fields
  // that are actually present).
  const detailRows: Array<[string, string]> = []
  const addRow = (label: string, value: unknown) => {
    if (value === undefined || value === null || value === "") return
    detailRows.push([label, String(value)])
  }
  addRow("Bundle discount", record.bundle_discount)
  addRow("Extra kids", record.extra_kids)
  addRow("New monthly amount", record.new_monthly_total)
  addRow("System", record.systemLabel || record.system)
  addRow("Page", record.shop_slug ? `"${record.shop_slug}"` : "")
  addRow("Link name", record.clean_slug)
  addRow("School", record.school_slug)

  // Anything left in the record that was not rendered above is
  // listed under "More details", so no information is ever lost.
  const rendered = new Set([
    "sold", "customer_name", "customer_email", "customer_phone",
    "plan", "price", "note", "bundle_discount", "extra_kids",
    "new_monthly_total", "system", "systemLabel", "shop_slug",
    "clean_slug", "school_slug",
    // Routing markers only — their meaning is already shown above.
    "isExtraStudents", "isCleanAddon", "isDirectAddon",
  ])
  const extraRows: Array<[string, string]> = []
  for (const [key, value] of Object.entries(record || {})) {
    if (rendered.has(key) || value === undefined || value === null || value === "") continue
    const label = key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())
    extraRows.push([label, typeof value === "object" ? JSON.stringify(value) : String(value)])
  }

  const note = record.note ? esc(record.note).replace(/\n/g, "<br>") : ""

  return `
<div style="font-family:Arial,Helvetica,sans-serif;color:#222222;">
  <div style="background-color:#d60000;padding:36px 16px 32px;text-align:center;">
    <div style="color:#ffffff;font-size:46px;line-height:1.1;font-weight:900;">${esc(soldName)}</div>
    <div style="color:#ffffff;font-size:30px;line-height:1.2;font-weight:900;margin-top:8px;">JUST SOLD!</div>
  </div>
  <div style="max-width:600px;margin:0 auto;padding:20px 16px;">
    <div style="background-color:#eef4ff;border-left:5px solid #2f6fed;padding:14px 16px;">
      <div style="font-size:12px;letter-spacing:2px;color:#5b6b8c;font-weight:700;">CUSTOMER</div>
      ${record.customer_name ? `<div style="font-size:19px;font-weight:800;color:#16264c;margin-top:6px;">${esc(record.customer_name)}</div>` : ""}
      ${record.customer_email ? `<div style="font-size:16px;font-weight:700;color:#16264c;margin-top:3px;">${esc(record.customer_email)}</div>` : ""}
      ${record.customer_phone ? `<div style="font-size:16px;color:#16264c;margin-top:3px;">${esc(record.customer_phone)}</div>` : ""}
    </div>
    <div style="margin-top:22px;">
      <div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">PLAN</div>
      <div style="font-size:22px;font-weight:800;color:#111111;margin-top:4px;">${esc(record.plan || soldDisplayName(record.sold))}</div>
      ${price ? `<div style="font-size:18px;font-weight:800;color:#d60000;margin-top:2px;">${esc(price)}</div>` : ""}
    </div>
    ${note ? `<div style="margin-top:20px;"><div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">NOTE</div><div style="margin-top:6px;border:1px solid #e3e3e3;border-left:5px solid #d60000;padding:12px 14px;font-size:15px;line-height:1.5;color:#333333;">${note}</div></div>` : ""}
    ${detailRows.length > 0 ? `<div style="margin-top:20px;">${detailRows.map(([label, value]) => `<div style="padding:7px 0;border-bottom:1px solid #eeeeee;"><span style="font-size:13px;color:#8a8a8a;">${esc(label)}: </span><span style="font-size:16px;color:#222222;">${esc(value)}</span></div>`).join("")}</div>` : ""}
    ${extraRows.length > 0 ? `<div style="margin-top:20px;"><div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">MORE DETAILS</div>${extraRows.map(([label, value]) => `<div style="padding:5px 0;"><span style="font-size:13px;color:#8a8a8a;">${esc(label)}: </span><span style="font-size:14px;color:#555555;">${esc(value)}</span></div>`).join("")}</div>` : ""}
    <p style="font-size:12px;color:#999999;margin-top:24px;">${esc(subject)}<br>Time: ${new Date().toISOString()}</p>
  </div>
</div>
  `.trim()
}

function money(v: unknown): string {
  const n = Number(v)
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : ""
}

// A Shop order (or hold) from the cart: the caller sends a record
// with order_id, store, customer, customer_email, customer_phone,
// fulfillment ('delivery' | 'pickup'), delivery_address, items
// ([{ name, price, qty }], variant already folded into the name),
// total, and shipFrom (delivery) or pickupLocation (pickup).
// This renders it as a proper organised order email — items table,
// big total, customer block, fulfilment block — instead of the raw
// JSON dump the plain layout used to show.
function shopEmailHtml(subject: string, record: Record<string, any>): string {
  const isHold = record.is_hold === true
  const orderId = record.order_id ?? ""
  const store = record.store || "Shop"
  const items = Array.isArray(record.items) ? record.items : []
  const total = record.total !== undefined && record.total !== null && record.total !== ""
    ? money(record.total)
    : ""
  const fulfillment = String(record.fulfillment || "").toLowerCase()
  const isPickup = fulfillment === "pickup"

  const itemRows = items.map((it: any) => {
    const qty = Number(it?.qty) || 1
    const name = String(it?.name ?? "")
    const price = it?.price !== undefined && it?.price !== null && it?.price !== "" ? money(it.price) : ""
    const lineTotal = it?.price !== undefined && it?.price !== null && it?.price !== "" ? money(Number(it.price) * qty) : ""
    return { qty, name, price, lineTotal }
  })

  // Anything left in the record that was not rendered above is
  // listed under "More details", so no information is ever lost.
  const rendered = new Set([
    "order_id", "store", "customer", "customer_email", "customer_phone",
    "fulfillment", "delivery_address", "items", "total",
    "shipFrom", "pickupLocation", "is_hold", "note",
  ])
  const extraRows: Array<[string, string]> = []
  for (const [key, value] of Object.entries(record || {})) {
    if (rendered.has(key) || value === undefined || value === null || value === "") continue
    const label = key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())
    extraRows.push([label, typeof value === "object" ? JSON.stringify(value) : String(value)])
  }

  const note = record.note ? esc(record.note).replace(/\n/g, "<br>") : ""

  return `
<div style="font-family:Arial,Helvetica,sans-serif;color:#222222;">
  <div style="background-color:#1e7d32;padding:28px 16px 24px;text-align:center;">
    <div style="color:#ffffff;font-size:30px;line-height:1.1;font-weight:900;">🛒 ${isHold ? "NEW HOLD" : "NEW SHOP ORDER"}</div>
    <div style="color:#ffffff;font-size:22px;line-height:1.2;font-weight:800;margin-top:6px;">${orderId !== "" ? `Order #${esc(orderId)} — ` : ""}${esc(store)}</div>
    ${isHold ? `<div style="color:#e8f5e9;font-size:15px;margin-top:6px;">No payment taken online — the customer pays at the store.</div>` : ""}
  </div>
  <div style="max-width:600px;margin:0 auto;padding:20px 16px;">
    <div style="background-color:#eef4ff;border-left:5px solid #2f6fed;padding:14px 16px;">
      <div style="font-size:12px;letter-spacing:2px;color:#5b6b8c;font-weight:700;">CUSTOMER</div>
      ${record.customer ? `<div style="font-size:19px;font-weight:800;color:#16264c;margin-top:6px;">${esc(record.customer)}</div>` : ""}
      ${record.customer_email ? `<div style="font-size:16px;font-weight:700;color:#16264c;margin-top:3px;">${esc(record.customer_email)}</div>` : ""}
      ${record.customer_phone ? `<div style="font-size:16px;color:#16264c;margin-top:3px;">${esc(record.customer_phone)}</div>` : ""}
    </div>
    ${itemRows.length > 0 ? `
    <div style="margin-top:22px;">
      <div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">ITEMS</div>
      ${itemRows.map((r) => `
      <div style="display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid #eeeeee;">
        <div style="font-size:16px;color:#222222;"><b>${r.qty} ×</b> ${esc(r.name)}${r.price ? ` <span style="font-size:13px;color:#8a8a8a;">(${r.price} each)</span>` : ""}</div>
        ${r.lineTotal ? `<div style="font-size:16px;font-weight:700;color:#222222;white-space:nowrap;">${r.lineTotal}</div>` : ""}
      </div>`).join("")}
      ${total ? `<div style="display:flex;justify-content:space-between;padding:12px 0 0;"><span style="font-size:16px;font-weight:800;color:#111111;">Total</span><span style="font-size:20px;font-weight:900;color:#1e7d32;">${total}</span></div>` : ""}
    </div>` : ""}
    <div style="margin-top:22px;">
      <div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">${isPickup ? "PICKUP" : "DELIVERY"}</div>
      ${isPickup
        ? (record.pickupLocation
          ? `<div style="font-size:17px;font-weight:700;color:#111111;margin-top:4px;">📍 ${esc(record.pickupLocation)}</div><div style="font-size:14px;color:#555555;margin-top:4px;">The order will be delivered to the place the customer chose.</div>`
          : `<div style="font-size:16px;color:#111111;margin-top:4px;">Pickup — no location chosen.</div>`)
        : (record.delivery_address
          ? `<div style="font-size:17px;font-weight:700;color:#111111;margin-top:4px;">📍 ${esc(record.delivery_address)}</div>`
          : `<div style="font-size:16px;color:#111111;margin-top:4px;">Delivery — no address given.</div>`)
      }
      ${!isPickup && record.shipFrom ? `<div style="font-size:14px;color:#555555;margin-top:6px;">Ship from: ${esc(record.shipFrom)}</div>` : ""}
    </div>
    ${note ? `<div style="margin-top:20px;"><div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">NOTE</div><div style="margin-top:6px;border:1px solid #e3e3e3;border-left:5px solid #1e7d32;padding:12px 14px;font-size:15px;line-height:1.5;color:#333333;">${note}</div></div>` : ""}
    ${extraRows.length > 0 ? `<div style="margin-top:20px;"><div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">MORE DETAILS</div>${extraRows.map(([label, value]) => `<div style="padding:5px 0;"><span style="font-size:13px;color:#8a8a8a;">${esc(label)}: </span><span style="font-size:14px;color:#555555;">${esc(value)}</span></div>`).join("")}</div>` : ""}
    <p style="font-size:12px;color:#999999;margin-top:24px;">${esc(subject)}<br>Time: ${new Date().toISOString()}</p>
  </div>
</div>
  `.trim()
}

// Linkify bare URLs in escaped text, so pay links and addresses
// in a message are tappable instead of plain text.
function linkify(escapedText: string): string {
  return escapedText.replace(
    /(https?:\/\/[^\s<]+)/g,
    (url) => `<a href="${url}" style="color:#2f6fed;">${url}</a>`,
  )
}

// Every other submission: the same organised treatment as the sold
// and shop layouts — a blue CUSTOMER block when the record carries
// contact details, labelled detail rows for everything else, an
// items section when the record carries items, a big Total row when
// it carries a total, and long message/note text as a prose block.
// No raw JSON dump anywhere, and no field is ever dropped: every
// present value is rendered somewhere below.
function plainEmailHtml(subject: string, table: string, record: Record<string, any>, banner: { bg: string; icon: string }): string {
  const r = (record && typeof record === "object") ? record : {}
  const custName = r.customer_name ?? r.customer ?? r.name
  const custEmail = r.customer_email ?? r.email
  const custPhone = r.customer_phone ?? r.phone
  const hasCustomer = !!(custEmail || custPhone)
  const message = typeof r.message === "string" ? r.message : ""
  const note = typeof r.note === "string" ? r.note : ""
  const totalStr = money(r.total)

  // Fields shown elsewhere (customer block / items / total /
  // message prose) are skipped from the detail rows. The name is
  // only skipped when it is inside the customer block — for a
  // draft email the name is the shop name, and it stays a row.
  const skip = new Set(["message", "note", "total", "items"])
  if (hasCustomer) {
    for (const k of ["customer_name", "customer", "name", "customer_email", "email", "customer_phone", "phone"]) skip.add(k)
  }

  const detailRows: Array<[string, string]> = []
  for (const [key, value] of Object.entries(r)) {
    if (skip.has(key) || value === undefined || value === null || value === "") continue
    const label = key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())
    const text = typeof value === "object" ? JSON.stringify(value) : String(value)
    detailRows.push([label, text])
  }

  // Items: an array of { name, price, qty } (or plain strings), or
  // one string with lines already in it (laundry sends linesText).
  let itemsSection = ""
  const items = (r as any).items
  if (Array.isArray(items) && items.length > 0) {
    const rows = items.map((it: any) => {
      if (it && typeof it === "object") {
        const qty = Number(it.qty) || 1
        const nm = String(it.name ?? it.title ?? JSON.stringify(it))
        const pr = it.price !== undefined && it.price !== null && it.price !== "" ? money(it.price) : ""
        const lt = it.price !== undefined && it.price !== null && it.price !== "" ? money(Number(it.price) * qty) : ""
        return `<div style="display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid #eeeeee;"><div style="font-size:16px;color:#222222;"><b>${qty} ×</b> ${esc(nm)}${pr ? ` <span style="font-size:13px;color:#8a8a8a;">(${pr} each)</span>` : ""}</div>${lt ? `<div style="font-size:16px;font-weight:700;color:#222222;white-space:nowrap;">${lt}</div>` : ""}</div>`
      }
      return `<div style="padding:9px 0;border-bottom:1px solid #eeeeee;font-size:16px;color:#222222;">${esc(String(it))}</div>`
    }).join("")
    itemsSection = `<div style="margin-top:22px;"><div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">ITEMS</div>${rows}</div>`
  } else if (typeof items === "string" && items.trim() !== "") {
    itemsSection = `<div style="margin-top:22px;"><div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">ITEMS</div><div style="margin-top:6px;font-size:15px;line-height:1.6;color:#222222;">${linkify(esc(items).replace(/\n/g, "<br>"))}</div></div>`
  }

  const proseBlocks: Array<[string, string]> = []
  if (message) proseBlocks.push(["MESSAGE", message])
  if (note && note !== message) proseBlocks.push(["NOTE", note])

  return `
<div style="font-family:Arial,Helvetica,sans-serif;color:#222222;">
  <div style="background-color:${banner.bg};padding:14px 16px;text-align:center;">
    <div style="color:#ffffff;font-size:17px;font-weight:700;">${banner.icon} ${esc(subject || `New submission: ${table}`)}</div>
  </div>
  <div style="max-width:600px;margin:0 auto;padding:20px 16px;">
    <div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">NEW SUBMISSION: ${esc(String(table || "").toUpperCase())}</div>
    ${hasCustomer ? `
    <div style="background-color:#eef4ff;border-left:5px solid #2f6fed;padding:14px 16px;margin-top:14px;">
      <div style="font-size:12px;letter-spacing:2px;color:#5b6b8c;font-weight:700;">CUSTOMER</div>
      ${custName ? `<div style="font-size:19px;font-weight:800;color:#16264c;margin-top:6px;">${esc(custName)}</div>` : ""}
      ${custEmail ? `<div style="font-size:16px;font-weight:700;color:#16264c;margin-top:3px;">${esc(custEmail)}</div>` : ""}
      ${custPhone ? `<div style="font-size:16px;color:#16264c;margin-top:3px;">${esc(custPhone)}</div>` : ""}
    </div>` : ""}
    ${itemsSection}
    ${detailRows.length > 0 ? `<div style="margin-top:22px;">${detailRows.map(([label, value]) => `<div style="padding:7px 0;border-bottom:1px solid #eeeeee;"><span style="font-size:13px;color:#8a8a8a;">${esc(label)}: </span><span style="font-size:16px;color:#222222;">${linkify(esc(value).replace(/\n/g, "<br>"))}</span></div>`).join("")}</div>` : ""}
    ${totalStr ? `<div style="display:flex;justify-content:space-between;padding:12px 0 0;margin-top:8px;"><span style="font-size:16px;font-weight:800;color:#111111;">Total</span><span style="font-size:20px;font-weight:900;color:#1e7d32;">${totalStr}</span></div>` : ""}
    ${proseBlocks.map(([label, text]) => `<div style="margin-top:20px;"><div style="font-size:12px;letter-spacing:2px;color:#8a8a8a;font-weight:700;">${label}</div><div style="margin-top:6px;border:1px solid #e3e3e3;border-left:5px solid #2f6fed;padding:12px 14px;font-size:15px;line-height:1.5;color:#333333;">${linkify(esc(text).replace(/\n/g, "<br>"))}</div></div>`).join("")}
    <p style="font-size:12px;color:#999999;margin-top:24px;">${esc(subject)}<br>Time: ${new Date().toISOString()}</p>
  </div>
</div>
  `.trim()
}

// Shop-submission tables that get an owner copy (table -> system key used
// in shop_owner_emails and email_notification_switches). Drafts, purchases,
// Shop orders, admin mail and Pass Recovery are NOT in this map on purpose:
// the owner copy is only for submissions a shop owner must act on.
const SUBMISSION_SYSTEMS: Record<string, string> = {
  diner_order_fulfilled: "diner",
  barbershop_booking: "barbers",
  pos_sale: "pos",
  dealer_testdrive: "dealer",
  dealer_tradein: "dealer",
  employee_time: "employee",
  bodyshop_estimate: "bodyshop",
  houses_inquiry: "houses",
  doctor_booking: "doctor",
  holiday_booking: "holiday",
  rentals_booking: "rentals",
  laundry_order: "laundry",
  gym_shops: "gym",
  gym_bookings: "gym",
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } })
  }
  try {
    const { to, subject, table, record, attachment, code, recovery_secret } = await req.json()

    // --- Pass Recovery code branch ---
    // Called server-side by the request_recovery_code RPC (pg_net),
    // never from a browser. The shared secret is the gate: without
    // it, no code email goes out to anyone.
    if (code !== undefined) {
      if (!RECOVERY_SECRET || recovery_secret !== RECOVERY_SECRET) {
        return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        })
      }
      const email = String(to || "").trim()
      const digits = String(code || "").trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[0-9]{6}$/.test(digits)) {
        return new Response(JSON.stringify({ ok: false, error: "bad request" }), {
          status: 400,
          headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        })
      }
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "Yently <onboarding@resend.dev>",
          to: [email],
          subject: "Your Yently access code",
          html: `
      <h2>Your Yently access code</h2>
      <p>Your verification code is:</p>
      <p style="font-size: 32px; letter-spacing: 6px;"><b>${digits}</b></p>
      <p>This code expires in 15 minutes. If you did not ask for it, just ignore this email.</p>
      <p>— Yently</p>
    `,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        return new Response(JSON.stringify({ ok: false, error: "resend rejected the email", data }), {
          status: 502,
          headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        })
      }
      return new Response(JSON.stringify({ ok: true, data }), {
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      })
    }

    // --- Owner notification path ---
    const recipient = to || NOTIFY_TO

    // A System / Add-on just purchased carries record.sold (the plan
    // name, set by placeBusinessOrder). Those emails get the big red
    // header + organised layout. A Shop order / hold (table
    // store_orders or store_holds) gets the organised green shop
    // layout. Every other submission gets a SMALL banner on top — a
    // different colour + icon per type (shop, cars, flights,
    // cancellation, other) — and the organised plain layout below
    // it: customer block, labelled rows, items, total, message as
    // prose. No raw JSON dump anywhere.
    const isSold = record && typeof record.sold === "string" && record.sold.trim() !== ""
    const isShop = !isSold && record && (String(table).toLowerCase() === "store_orders" || String(table).toLowerCase() === "store_holds")
    const banner = BANNER_STYLES[bannerKind(table, subject)] || BANNER_STYLES.other
    const html = isSold ? soldEmailHtml(subject, record) : isShop ? shopEmailHtml(subject, record) : plainEmailHtml(subject, table, record, banner)

    const payload: Record<string, unknown> = {
      from: "Yently <onboarding@resend.dev>",
      to: [recipient],
      subject: subject || `New submission: ${table}`,
      html,
    }
    // Optional file attachment (e.g. the traveler-information PDF):
    // { filename: string, content: base64 string }
    if (attachment && attachment.content) {
      payload.attachments = [{
        filename: attachment.filename || "attachment.pdf",
        content: attachment.content,
      }]
    }

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    })

    const data = await res.json()

    // --- Owner + Yently copies for shop submissions (v6, 2026-12-06) ---
    // Rule: every shop submission emails Yently (NOTIFY_TO) and — when the
    // shop's email-notifications switch is ON (default) — the shop owner.
    // The main send above already went to `recipient` (to || NOTIFY_TO);
    // this block sends whichever copy is missing, best-effort, and never
    // blocks or changes the main send. The switch lives in
    // email_notification_switches (missing row = ON); the owner address
    // comes from shop_owner_emails. Drafts, purchases, Shop orders,
    // admin mail and Pass Recovery (early return above) get no owner copy.
    let ownerNotified = false
    let yentlyCopySent = false
    try {
      const system = SUBMISSION_SYSTEMS[String(table || "").toLowerCase()]
      const slug = record && typeof record.slug === "string" ? record.slug : ""
      if (system && slug) {
        const sb = createClient(
          Deno.env.get("SUPABASE_URL")!,
          Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
        )
        const { data: ownerRow } = await sb
          .from("shop_owner_emails")
          .select("owner_email")
          .eq("owner_type", system)
          .eq("owner_key", slug)
          .maybeSingle()
        const ownerEmail = String(ownerRow?.owner_email || "").trim()
        let ownerOn = true
        const { data: swRow } = await sb
          .from("email_notification_switches")
          .select("enabled")
          .eq("owner_type", system)
          .eq("owner_key", slug)
          .maybeSingle()
        if (swRow && swRow.enabled === false) ownerOn = false
        const extra: string[] = []
        if (recipient !== NOTIFY_TO) extra.push(NOTIFY_TO)
        if (ownerOn && ownerEmail && ownerEmail !== recipient && ownerEmail !== NOTIFY_TO) extra.push(ownerEmail)
        for (const addr of extra) {
          const r2 = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${RESEND_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: "Yently <onboarding@resend.dev>",
              to: [addr],
              subject: subject || `New submission: ${table}`,
              html,
            }),
          })
          if (r2.ok && addr === ownerEmail) ownerNotified = true
          if (r2.ok && addr === NOTIFY_TO) yentlyCopySent = true
        }
      }
    } catch {
      // Owner copy is best-effort; the main send already went out.
    }

    return new Response(JSON.stringify({ ok: true, data, ownerNotified, yentlyCopySent }), {
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    })
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 500 })
  }
})
