import { supabase, NOTIFY_EMAIL } from './supabaseClient'
import { jsPDF } from 'jspdf'

// Data layer for the table-driven Stores system (replaces Stores/* folders).
// Tables: store_providers, store_items, store_orders, store_holds,
// category, subCategory, store_item_categories, store_item_fromdel,
// store_item_topick, fromDel, toPick. Public reads; orders and holds go
// through security-definer RPCs so totals are always computed from
// database prices.
//
// NOTE: store_categories is GONE. Items link to categories ONLY through
// the store_item_categories junction (item_id, category_id). Variants are
// EFFECTIVE per category (see loadItemVariants): for each linked category,
// the item's explicitly picked subcategories in that category
// (store_item_subcategories) if it picked any, otherwise ALL subCategory
// rows of that category.

// Visibility (2026-11-26): effective visibility is computed at READ
// time, never materialised. A store's Off never rewrites its products'
// flags, so switching it back on restores each product's own state.
// The public loaders filter by default (visibleOnly, true); Admin and
// the seller dashboard pass visibleOnly: false so they see every row.
// A store with no visible value yet (paste 7 not landed) counts as
// shown — fail-open.
export async function loadProviders({ visibleOnly = true } = {}) {
  const { data, error } = await supabase.from('store_providers').select('*').order('name')
  if (error) throw error
  let providers = data || []
  if (visibleOnly) providers = providers.filter(p => p.visible !== false)
  return providers
}

// A hidden store throws, exactly like a missing one — the callers'
// "not found" cards cover both.
export async function loadProvider(id) {
  const { data, error } = await supabase.from('store_providers').select('*').eq('id', id).single()
  if (error) throw error
  if (data && data.visible === false) throw new Error('Store not found')
  return data
}

// Attach each item's categories (junction + category table), sorted by
// label, as item.categories = [{ id, slug, label }]. Items with no links
// get an empty array.
async function attachItemCategories(items) {
  if (!items || items.length === 0) return items || []
  const ids = items.map(i => i.id)
  const { data: links, error } = await supabase.from('store_item_categories').select('item_id, category_id').in('item_id', ids)
  if (error) throw error
  const catIds = [...new Set((links || []).map(r => r.category_id))]
  let catsById = {}
  if (catIds.length) {
    const { data: cats, error: catErr } = await supabase.from('category').select('id, slug, label').in('id', catIds)
    if (catErr) throw catErr
    catsById = Object.fromEntries((cats || []).map(c => [c.id, c]))
  }
  const perItem = {}
  for (const r of links || []) {
    const cat = catsById[r.category_id]
    if (!cat) continue
    if (!perItem[r.item_id]) perItem[r.item_id] = []
    if (!perItem[r.item_id].some(c => c.id === cat.id)) perItem[r.item_id].push(cat)
  }
  for (const item of items) {
    item.categories = (perItem[item.id] || []).sort((a, b) => (a.label || '').localeCompare(b.label || ''))
  }
  return items
}

// Items with their provider joined + categories attached. Filters:
// providerId, activeOnly (default true), visibleOnly (default true).
// visibleOnly hides products whose store is Off — a product shows iff
// its own is_active flag is on AND its store's visible flag is on (an
// orphan item, store row missing, is governed by its own flag only).
// No category or online filtering here — the Products page filters
// client-side from item.categories.
export async function loadItems({ providerId, activeOnly = true, visibleOnly = true } = {}) {
  let q = supabase.from('store_items')
    .select('*, provider:store_providers(id, name, country, city, visible)')
    .order('name')
  if (providerId) q = q.eq('provider_id', providerId)
  if (activeOnly) q = q.eq('is_active', true)
  const { data, error } = await q
  if (error) throw error
  let items = data || []
  if (visibleOnly) items = items.filter(it => it.provider?.visible !== false)
  return attachItemCategories(items)
}

// A Yently Bag's recipe: one row per slot in store_bag_slots
// (bag_item_id, slot_no, slot_label, category_slug, qty). The slot's
// choices are the active store items in that category — loaded with
// loadItems, not here. Empty input -> [].
export async function loadBagSlots(bagIds) {
  if (!bagIds || bagIds.length === 0) return []
  const { data, error } = await supabase.from('store_bag_slots')
    .select('*').in('bag_item_id', bagIds).order('bag_item_id').order('slot_no')
  if (error) throw error
  return data || []
}

// A slot's explicit product picks: rows of store_bag_slot_items
// (bag_item_id, slot_no, item_id). When a slot has picks, the shop
// shows ONLY those products for it; when it has none, the slot falls
// back to every active item in its category. Empty input -> [].
export async function loadBagSlotItems(bagIds) {
  if (!bagIds || bagIds.length === 0) return []
  const { data, error } = await supabase.from('store_bag_slot_items')
    .select('*').in('bag_item_id', bagIds).order('bag_item_id').order('slot_no')
  if (error) throw error
  return data || []
}

// One item with provider + categories attached (the item detail page).
// The store's visible flag rides along so the page can show its
// "not available" card when the store is Off.
export async function loadItem(id) {
  const { data, error } = await supabase.from('store_items')
    .select('*, provider:store_providers(id, name, country, city, phone, address, visible)')
    .eq('id', id)
    .single()
  if (error) throw error
  return (await attachItemCategories([data]))[0]
}

// Store items by id (used by the unified cart to resolve its lines),
// with categories attached. Hidden stores' items are dropped by
// default (visibleOnly, true) — a store switched Off after the
// customer added to the cart can no longer be checked out.
export async function loadItemsByIds(ids, { visibleOnly = true } = {}) {
  if (!ids || ids.length === 0) return []
  const { data, error } = await supabase.from('store_items')
    .select('*, provider:store_providers(id, name, country, city, visible)')
    .in('id', ids)
  if (error) throw error
  let items = data || []
  if (visibleOnly) items = items.filter(it => it.provider?.visible !== false)
  return attachItemCategories(items)
}

// An item's variants, grouped per item id: { itemId: [subCategory rows] }.
// Effective variants are PER-CATEGORY: for each category the item is
// linked to, if the item has explicitly picked subcategories in that
// category (store_item_subcategories) those are its variants for that
// category, otherwise ALL subCategory rows of that category are. Items with
// no linked categories, or categories with no subCategory rows, get an
// empty array. Empty input -> {}.
export async function loadItemVariants(itemIds) {
    if (!itemIds || itemIds.length === 0) return {}
    const { data: links, error } = await supabase.from('store_item_categories').select('item_id, category_id').in('item_id', itemIds)
    if (error) throw error
    const { data: subLinks, error: subLinkErr } = await supabase.from('store_item_subcategories').select('item_id, subcategory_id').in('item_id', itemIds)
    if (subLinkErr) throw subLinkErr
    const catIds = [...new Set((links || []).map(r => r.category_id))]
    if (catIds.length === 0) return {}
    const { data: rows, error: subErr } = await supabase.from('subCategory').select('*').in('category_id', catIds)
    if (subErr) throw subErr
    const rowById = Object.fromEntries((rows || []).map(r => [r.id, r]))
    const rowsByCat = {}
    for (const row of rows || []) {
          if (!rowsByCat[row.category_id]) rowsByCat[row.category_id] = []
          rowsByCat[row.category_id].push(row)
    }
    const catsOfItem = {}
    for (const r of links || []) {
          if (!catsOfItem[r.item_id]) catsOfItem[r.item_id] = new Set()
          catsOfItem[r.item_id].add(r.category_id)
    }
    const explicitByItemCat = {}
    for (const r of subLinks || []) {
          const row = rowById[r.subcategory_id]
          if (!row) continue
          const key = r.item_id + ':' + row.category_id
          if (!explicitByItemCat[key]) explicitByItemCat[key] = new Set()
          explicitByItemCat[key].add(r.subcategory_id)
    }
    const out = {}
    for (const id of itemIds) {
          const seen = new Set()
          const list = []
          for (const catId of catsOfItem[id] || []) {
                  // Only the subcategories EXPLICITLY linked to this item
                  // count as its variants. An item with no links has no
                  // variants — it must NOT inherit the whole category
                  // (that put the Monster flavors on the Orange Juice).
                  const explicit = explicitByItemCat[id + ':' + catId]
                  const pool = explicit
                    ? (rowsByCat[catId] || []).filter(r => explicit.has(r.id))
                    : []
                  for (const row of pool) {
                            if (seen.has(row.id)) continue
                            seen.add(row.id)
                            list.push(row)
                  }
          }
          out[id] = list
    }
    return out
}


// One-line label for a subCategory row, joining only the fields that are
// set, in this order: flavor, color, size, "Pack of <packof>",
// "<weight> <unit>". Examples: "Mango · Pack of 12", "Red · M".
export function formatVariant(row) {
  if (!row) return ''
  const parts = []
  if (row.flavor) parts.push(String(row.flavor))
  if (row.color) parts.push(String(row.color))
  if (row.size) parts.push(String(row.size))
  if (row.packof !== null && row.packof !== undefined && row.packof !== '') parts.push(`Pack of ${row.packof}`)
  if (row.weight !== null && row.weight !== undefined && row.weight !== '') {
    parts.push(String(row.weight) + (row.unit ? ` ${row.unit}` : ''))
  }
  return parts.join(' · ')
}

// Delivery/pickup locations linked to items, grouped per item id:
// { fromdel: { itemId: [fromDel rows] }, topick: { itemId: [toPick rows] } }.
// Used by the checkout popups. Empty input -> empty maps.
export async function loadItemLocations(itemIds) {
  if (!itemIds || itemIds.length === 0) return { fromdel: {}, topick: {} }
  const [fd, tp] = await Promise.all([
    supabase.from('store_item_fromdel').select('item_id, fromdel_id').in('item_id', itemIds),
    supabase.from('store_item_topick').select('item_id, topick_id').in('item_id', itemIds),
  ])
  if (fd.error) throw fd.error
  if (tp.error) throw tp.error
  const fromIds = [...new Set((fd.data || []).map(r => r.fromdel_id))]
  const toIds = [...new Set((tp.data || []).map(r => r.topick_id))]
  const [fromRows, toRows] = await Promise.all([
    fromIds.length ? supabase.from('fromDel').select('*').in('id', fromIds) : Promise.resolve({ data: [] }),
    toIds.length ? supabase.from('toPick').select('*').in('id', toIds) : Promise.resolve({ data: [] }),
  ])
  if (fromRows.error) throw fromRows.error
  if (toRows.error) throw toRows.error
  const fromById = Object.fromEntries((fromRows.data || []).map(r => [r.id, r]))
  const toById = Object.fromEntries((toRows.data || []).map(r => [r.id, r]))
  const fromdel = {}
  const topick = {}
  for (const r of fd.data || []) {
    const row = fromById[r.fromdel_id]
    if (!row) continue
    if (!fromdel[r.item_id]) fromdel[r.item_id] = []
    fromdel[r.item_id].push(row)
  }
  for (const r of tp.data || []) {
    const row = toById[r.topick_id]
    if (!row) continue
    if (!topick[r.item_id]) topick[r.item_id] = []
    topick[r.item_id].push(row)
  }
  return { fromdel, topick }
}

// New location/category tables (admin lists + checkout popups).
// NOTE: category here is the NEW item-category table, not store_categories.
export async function loadItemCategories() {
  const { data, error } = await supabase.from('category').select('*').order('label')
  if (error) throw error
  return data || []
}

export async function loadFromDel() {
  const { data, error } = await supabase.from('fromDel').select('*').order('fname')
  if (error) throw error
  return data || []
}

export async function loadToPick() {
  const { data, error } = await supabase.from('toPick').select('*').order('tname')
  if (error) throw error
  return data || []
}

export async function loadSubCategories() {
  const { data, error } = await supabase.from('subCategory').select('*').order('id')
  if (error) throw error
  return data || []
}

// Replace one item's links wholesale: delete all its junction rows, then
// insert the given ids (empty arrays insert nothing). Admin use only.
export async function syncItemLinks(itemId, { categoryIds = [], fromdelIds = [], topickIds = [] , subcategoryIds = []} = {}) {
  const dels = await Promise.all([
    supabase.from('store_item_categories').delete().eq('item_id', itemId),
    supabase.from('store_item_fromdel').delete().eq('item_id', itemId),
    supabase.from('store_item_topick').delete().eq('item_id', itemId),
        supabase.from('store_item_subcategories').delete().eq('item_id', itemId),
  ])
  for (const d of dels) if (d.error) throw d.error
  const inserts = []
  if (categoryIds.length) inserts.push(supabase.from('store_item_categories').insert(categoryIds.map(category_id => ({ item_id: itemId, category_id }))))
  if (fromdelIds.length) inserts.push(supabase.from('store_item_fromdel').insert(fromdelIds.map(fromdel_id => ({ item_id: itemId, fromdel_id }))))
  if (topickIds.length) inserts.push(supabase.from('store_item_topick').insert(topickIds.map(topick_id => ({ item_id: itemId, topick_id }))))
    if (subcategoryIds.length) inserts.push(supabase.from('store_item_subcategories').insert(subcategoryIds.map(subcategory_id => ({ item_id: itemId, subcategory_id }))))
  for (const ins of inserts) {
    const { error } = await ins
    if (error) throw error
  }
}

// One item's explicitly picked subcategory ids (store_item_subcategories),
// as a plain id array. Used by the admin/provider item forms to pre-check
// the subcategory boxes under each linked category.
export async function loadItemSubcategoryIds(itemId) {
    if (!itemId) return []
        const { data, error } = await supabase.from('store_item_subcategories').select('subcategory_id').eq('item_id', itemId)
            if (error) throw error
                return (data || []).map(r => r.subcategory_id)
}
export async function placeStoreOrder({ providerId, name, email, phone, fulfillment, deliveryAddress, cart }) {
  const { data, error } = await supabase.rpc('place_store_order', {
    p_provider_id: providerId,
    p_customer_name: name,
    p_customer_email: email,
    p_customer_phone: phone || '',
    p_fulfillment: fulfillment,
    p_delivery_address: deliveryAddress || '',
    p_items: cart.map(c => ({ id: c.id, qty: c.qty, variant: c.variant || null })),
  })
  if (error) throw error
  return data
}

export async function placeStoreHold({ itemId, name, email, phone }) {
  const { data, error } = await supabase.rpc('place_store_hold', {
    p_item_id: itemId,
    p_customer_name: name,
    p_customer_email: email,
    p_customer_phone: phone || '',
  })
  if (error) throw error
  return data
}

// Hold a whole cart section with one store: same arguments as
// placeStoreOrder, but the order row is marked is_hold and no payment
// is expected — the customer pays at the store when arranging things.
export async function placeStoreHoldOrder({ providerId, name, email, phone, fulfillment, deliveryAddress, cart }) {
  const { data, error } = await supabase.rpc('place_store_hold_order', {
    p_provider_id: providerId,
    p_customer_name: name,
    p_customer_email: email,
    p_customer_phone: phone || '',
    p_fulfillment: fulfillment,
    p_delivery_address: deliveryAddress || '',
    p_items: cart.map(c => ({ id: c.id, qty: c.qty, variant: c.variant || null })),
  })
  if (error) throw error
  return data
}

// Email a receipt PDF to the store owner (the standing owner-email rule).
// The customer keeps the downloaded PDF; the owner gets the record + PDF.
export async function emailReceipt({ subject, record, pdfBase64, filename }) {
  await supabase.functions.invoke('send-notification', {
    body: {
      to: NOTIFY_EMAIL,
      subject,
      table: 'store_orders',
      record,
      attachment: pdfBase64 ? { filename, content: pdfBase64 } : undefined,
    },
  })
}

export function money(v) {
  return '$' + Number(v || 0).toFixed(2)
}

// Build a receipt PDF (jsPDF) and return it as a base64 string + a
// download helper. kind: 'order' | 'hold'.
export function buildReceiptPdf({ kind, refId, storeName, customer, lines, total, fulfillment, deliveryAddress, locationLabel }) {
  // Supermarket receipt: 80mm wide (standard thermal receipt paper),
  // height fitted to the content so nothing prints blank.
  const W = 80
  const M = 4
  const CW = W - M * 2
  const PRICE_W = 18 // room kept on an item line for the right-aligned price
  const lh = (size) => size * 0.5 // line height in mm for a font size in pt
  // The receipt as a list of entries. A text entry wraps to the content
  // width (leaving room for a right-aligned price when one is given).
  const entries = []
  const text = (str, size, opts) => entries.push({ text: String(str == null ? '' : str), size, ...(opts || {}) })
  const sep = () => entries.push({ sep: true })
  const gap = (h) => entries.push({ gap: h })

  text('Yently — Receipt', 14, { bold: true, align: 'center' })
  text(storeName || '', 11, { bold: true, align: 'center' })
  text(`${kind === 'hold' ? 'Hold' : 'Order'} #${refId}`, 10, { align: 'center' })
  sep()
  text(`Customer: ${customer.name} (${customer.email}${customer.phone ? ', ' + customer.phone : ''})`, 9)
  if (fulfillment) text(`Fulfillment: ${fulfillment}${deliveryAddress ? ' — ' + deliveryAddress : ''}`, 9)
  if (locationLabel) text(`Location: ${locationLabel}`, 9)
  sep()
  for (const l of lines) {
    const price = money((l.price || 0) * (l.qty || 1))
    text(`${l.name} x ${l.qty || 1}`, 9, { price })
  }
  sep()
  text(`Total: ${money(total)}`, 12, { bold: true })
  gap(2)
  if (kind === 'hold') {
    text('This item is held by the store until you contact them to arrange pickup or delivery. No payment was taken online — you pay the store when you make your arrangement.', 9, { align: 'center' })
  } else {
    text('Thank you for ordering with Yently.', 9, { align: 'center' })
  }
  text('Powered by YENTLY.com', 8, { align: 'center' })

  // Measure: wrap each entry and add up the height.
  const measure = new jsPDF({ unit: 'mm', format: [W, 297] })
  let totalH = M + 2
  const measured = entries.map((e) => {
    if (e.sep) { totalH += 4; return { ...e, lines: [] } }
    if (e.gap) { totalH += e.gap; return { ...e, lines: [] } }
    measure.setFontSize(e.size)
    measure.setFont('helvetica', e.bold ? 'bold' : 'normal')
    const wrapped = measure.splitTextToSize(e.text, e.price ? CW - PRICE_W : CW)
    totalH += wrapped.length * lh(e.size)
    return { ...e, lines: wrapped }
  })
  totalH += M + 2
  if (totalH < 50) totalH = 50

  // Render on an 80mm page exactly that tall.
  const doc = new jsPDF({ unit: 'mm', format: [W, totalH], orientation: 'portrait' })
  let y = M + 2
  for (const e of measured) {
    if (e.sep) {
      doc.setDrawColor(150)
      doc.setLineDashPattern([1, 1])
      doc.setLineWidth(0.2)
      doc.line(M, y + 1, W - M, y + 1)
      doc.setLineDashPattern([])
      y += 4
      continue
    }
    if (e.gap) { y += e.gap; continue }
    doc.setFontSize(e.size)
    doc.setFont('helvetica', e.bold ? 'bold' : 'normal')
    e.lines.forEach((t, i) => {
      const x = e.align === 'center' ? W / 2 : e.align === 'right' ? W - M : M
      doc.text(t, x, y, { align: e.align || 'left' })
      if (i === 0 && e.price) doc.text(e.price, W - M, y, { align: 'right' })
      y += lh(e.size)
    })
  }
  const base64 = doc.output('datauristring').split(',')[1]
  const download = (filename) => doc.save(filename)
  return { base64, download }
}
