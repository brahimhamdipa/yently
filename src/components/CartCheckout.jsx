import { useEffect, useMemo, useState } from 'react'

import { supabase, NOTIFY_EMAIL } from '../lib/supabaseClient'

import { useCart } from '../lib/CartContext'

import { loadItemsByIds, loadProviders, loadItemLocations, loadItemVariants, formatVariant, placeStoreOrder, placeStoreHoldOrder, emailReceipt, buildReceiptPdf, money } from '../lib/storeData'

import { createOrderTracking, storeTrackingCodes } from '../lib/orderTracking'

export { money }

export const priceOf = (p) => Number(p.sale_price ?? p.price)

// Cart keys for store items: 's:<itemId>' for a plain add, or
// 's:<itemId>:v<variantRowId>' when the customer picked a variant
// (a subCategory row of one of the item's categories) before adding.
// The variant part is the subCategory row id; the label is resolved
// at display time via loadItemVariants, and sent to the order RPCs
// as the per-line 'variant' text. A Yently Bag line is
// 's:<bagId>:b<pickId>-<pickId>...' — one picked component item id
// per slot, in slot order (see bagKey in CartContext); its label is
// the picked products' names joined with ' · ', resolved via
// loadItemsByIds, and it travels the same 'variant' path into the
// order, receipt and owner email.
const parseStoreKey = (k) => {
  const m = k.slice(2).match(/^(\d+)(?::v(\d+)|:b([\d-]+))?$/)
  if (!m) return { id: Number(k.slice(2)), variantId: null, bagPickIds: null }
  return {
    id: Number(m[1]),
    variantId: m[2] ? Number(m[2]) : null,
    bagPickIds: m[3] ? m[3].split('-').map(Number).filter(n => n > 0) : null,
  }
}

// The unified "Your cart" section: EVERYTHING the customer added —
// grocery products and store items alike — grouped into sections, one
// per store (plus an "Online Store" section for grocery products). Each
// section has its own lines, totals, Delivery/Pickup choice and its own
// "Place order" button, because each store's order is placed separately
// (and each store's items only offer the fulfillment they support).
// Used BOTH on the Groceries shop page and on the My Cart page so the
// two never drift apart.
//
// Variant lines show as "<item name> (<variant label>)" and the label
// travels into the order (RPC p_items 'variant', receipt PDF, owner
// email). Delivery coverage: when the customer already typed an
// address and the section's items have linked delivery locations, the
// Delivery popup only offers locations whose city or zip appears in
// that address; if none match, the choice is refused and the covered
// areas are listed, so the customer can switch to Pickup instead.
export default function CartCheckout({ products, onOrderPlaced }) {

  const { cart, setQty, removeSection, lastOrder, setLastOrder } = useCart()

  const [customer, setCustomer] = useState({ name: '', email: '', phone: '', address: '' })

  const [chosen, setChosen] = useState({}) // sectionKey -> 'delivery' | 'pickup' (nothing chosen by default)

  const [placing, setPlacing] = useState({})

  const [sectionStatus, setSectionStatus] = useState({})

  const [storeItems, setStoreItems] = useState([])
    // Key of the store ids whose load last succeeded ('': nothing loaded yet).
    // The purge effect below only runs when this matches the current ids.
    const [loadedStoreKey, setLoadedStoreKey] = useState('')

  const [providers, setProviders] = useState([])

  // Linked delivery/pickup locations per store item, for the popups:
  // { fromdel: { itemId: [rows] }, topick: { itemId: [rows] } }.
  const [itemLocs, setItemLocs] = useState({ fromdel: {}, topick: {} })

  // Whether the location load for the current cart items finished
  // (true) or is still running / failed (false / 'error'). The
  // Delivery/Pickup buttons must not silently select a mode before
  // this is true: with no locations loaded yet there is no list to
  // show, and the order would go through with no location chosen.
  const [itemLocsState, setItemLocsState] = useState('loading')

  // Variant (subCategory) rows per store item, for variant cart lines:
  // { itemId: [rows] }.
  const [itemVariants, setItemVariants] = useState({})

  // Picked component items of Yently Bag lines, for their labels:
  // the bag line's key only carries the pick ids (see parseStoreKey).
  const [pickItems, setPickItems] = useState([])

  // sectionKey -> { mode, label } once a popup location is picked.
  const [selectedLoc, setSelectedLoc] = useState({})

  // Open popup: { sectionKey, mode, rows } or null. Search text for it.
  const [popup, setPopup] = useState(null)

  const [popupQuery, setPopupQuery] = useState('')

  // The cart reads each store's order-mode flags: holdorder shows the
  // gray Hold button, payorder shows the blue Place-order button.
  useEffect(() => {
    loadProviders().then(setProviders).catch(() => {})
  }, [])

  const providerFlags = useMemo(
    () => Object.fromEntries(providers.map(p => [p.id, { holdorder: !!p.holdorder, payorder: p.payorder !== false }])),
    [providers]
  )

  const groceryById = useMemo(() => Object.fromEntries((products || []).map(p => [p.id, p])), [products])

  const groceryLines = Object.entries(cart)
    .filter(([k]) => k.startsWith('g:'))
    .map(([k, qty]) => ({ key: k, product: groceryById[k.slice(2)], qty }))
    .filter(x => x.product && x.qty > 0)

  const storeIds = useMemo(
    () => [...new Set(Object.keys(cart).filter(k => k.startsWith('s:')).map(k => parseStoreKey(k).id))],
    [cart]
  )

  useEffect(() => {
        if (storeIds.length === 0) { setStoreItems([]); setLoadedStoreKey(''); return }
    let alive = true
        loadItemsByIds(storeIds).then(data => { if (alive) { setStoreItems(data); setLoadedStoreKey(storeIds.join(',')) } }).catch(() => {})
    return () => { alive = false }
  }, [storeIds.join(',')])

  const storeById = useMemo(() => Object.fromEntries(storeItems.map(i => [i.id, i])), [storeItems])
    // Drop cart keys whose item/product is gone (deleted from the catalog):
        // they render no line but still inflate the cart badge. Only runs after
    // a successful load for the current ids (see loadedStoreKey), never on
    // a failed load. Removing the keys also fixes the badge, which counts
    // the same cart object.
    useEffect(() => {
          if (loadedStoreKey !== storeIds.join(',')) return
          const dead = Object.keys(cart).filter(k => {
                  if (k.startsWith('s:')) return !storeById[parseStoreKey(k).id]
                  if (k.startsWith('g:')) return !groceryById[k.slice(2)]
                  return false
          })
          if (dead.length > 0) removeSection(dead)
    }, [loadedStoreKey, storeItems, cart, groceryById])
  
  

  const storeLines = Object.entries(cart)
    .filter(([k]) => k.startsWith('s:'))
    .map(([k, qty]) => { const { id, variantId, bagPickIds } = parseStoreKey(k); return { key: k, item: storeById[id], qty, variantId, bagPickIds } })
    .filter(x => x.item && x.qty > 0)

  // Store item ids currently in the cart (deduped — one item can sit
  // on several variant lines).
  const cartStoreItemIds = useMemo(
    () => [...new Set(storeLines.map(l => l.item.id))],
    [storeLines]
  )

  // Locations for every store item currently in the cart.
  useEffect(() => {
    if (cartStoreItemIds.length === 0) { setItemLocs({ fromdel: {}, topick: {} }); setItemLocsState('ready'); return }
    let alive = true
    setItemLocsState('loading')
    loadItemLocations(cartStoreItemIds)
      .then(d => { if (alive) { setItemLocs(d); setItemLocsState('ready') } })
      .catch(() => { if (alive) setItemLocsState('error') })
    return () => { alive = false }
  }, [cartStoreItemIds.join(',')])

  // Variants for every store item currently in the cart.
  useEffect(() => {
    if (cartStoreItemIds.length === 0) { setItemVariants({}); return }
    let alive = true
    loadItemVariants(cartStoreItemIds).then(d => { if (alive) setItemVariants(d) }).catch(() => {})
    return () => { alive = false }
  }, [cartStoreItemIds.join(',')])

  // Label for one variant line, or null when there is no variant (or
  // its row is gone — the line then just shows the plain item name).
  const variantLabelFor = (itemId, variantId) => {
    if (!variantId) return null
    const row = (itemVariants[itemId] || []).find(r => r.id === variantId)
    return row ? formatVariant(row) : null
  }

  // Component item ids picked on Yently Bag lines (deduped), and their
  // names — the bag label is the picked products' names in slot order.
  const bagPickIds = useMemo(
    () => [...new Set(storeLines.flatMap(l => l.bagPickIds || []))],
    [storeLines]
  )
  useEffect(() => {
    if (bagPickIds.length === 0) { setPickItems([]); return }
    let alive = true
    loadItemsByIds(bagPickIds).then(d => { if (alive) setPickItems(d) }).catch(() => {})
    return () => { alive = false }
  }, [bagPickIds.join(',')])
  const pickById = useMemo(() => Object.fromEntries(pickItems.map(i => [i.id, i])), [pickItems])
  const bagPickLabelFor = (pickIds) => {
    if (!pickIds || pickIds.length === 0) return null
    const names = pickIds.map(id => pickById[id]?.name).filter(Boolean)
    return names.length > 0 ? names.join(' · ') : null
  }

  // Sections: grocery first, then one per store, in cart order.
  const sections = useMemo(() => {
    const out = []
    if (groceryLines.length > 0) {
      out.push({
        key: 'grocery', kind: 'grocery', title: 'Online Store', providerId: null,
        lines: groceryLines.map(l => ({
          key: l.key, name: l.product.name, unit: l.product.unit,
          price: priceOf(l.product), qty: l.qty, stock: l.product.stock,
          delivery: true, pickup: true,
          delivery_address: l.product.delivery_address, pickup_address: l.product.pickup_address,
        })),
      })
    }
    const byProvider = {}
    for (const l of storeLines) {
      const pid = l.item.provider_id
      if (!byProvider[pid]) {
        byProvider[pid] = {
          key: 'store-' + pid, kind: 'store', title: l.item.provider?.name || 'Store', providerId: pid, lines: [],
        }
        out.push(byProvider[pid])
      }
      const variantLabel = l.bagPickIds ? bagPickLabelFor(l.bagPickIds) : variantLabelFor(l.item.id, l.variantId)
      byProvider[pid].lines.push({
        key: l.key, itemId: l.item.id, variantId: l.variantId, variantLabel,
        name: variantLabel ? `${l.item.name} (${variantLabel})` : l.item.name, unit: null,
        price: Number(l.item.price), qty: l.qty, stock: l.item.stock,
        delivery: l.item.delivery, pickup: l.item.pickup,
        delivery_address: l.item.delivery_address, pickup_address: l.item.pickup_address,
      })
    }
    return out
  }, [groceryLines, storeLines, itemVariants, pickById])

  // No default fulfillment: null until the customer picks a mode the
  // section's lines all support.
  const effFulfillment = (section) => {
    const canDeliver = section.lines.every(l => l.delivery)
    const canPickup = section.lines.every(l => l.pickup)
    const want = chosen[section.key]
    if (want === 'delivery' && canDeliver) return 'delivery'
    if (want === 'pickup' && canPickup) return 'pickup'
    return null
  }

  // One-line display of a location row, as listed in the popup.
  const locDisplay = (row, mode) => mode === 'delivery'
    ? [row.fname, row.faddress, row.fcity, row.fstate, row.fzip, row.fcountry].filter(Boolean).join(', ')
    : [row.tname, row.taddress, row.tcity, row.tstate, row.tzip, row.tcountry].filter(Boolean).join(', ')

  // Popup rows for a section + mode, or null when the button should
  // just select the mode (no linked locations, or no location shared
  // by every constrained item). Items with no links don't narrow it
  // down: only items that HAVE links take part in the intersection.
  const popupCandidates = (section, mode) => {
    const map = mode === 'delivery' ? itemLocs.fromdel : itemLocs.topick
    const perItem = section.lines.map(l => map[l.itemId] || [])
    const constrained = perItem.filter(a => a.length > 0)
    if (constrained.length === 0) return null
    const idSets = constrained.map(a => new Set(a.map(r => r.id)))
    const common = new Set([...idSets[0]].filter(id => idSets.every(s => s.has(id))))
    if (common.size === 0) return null
    const seen = new Set()
    const rows = []
    for (const a of constrained) for (const r of a) {
      if (common.has(r.id) && !seen.has(r.id)) { seen.add(r.id); rows.push(r) }
    }
    return rows
  }

  // True when at least one item in the section has linked locations
  // for this mode (so a location choice exists to make).
  const hasLinkedLocs = (section, mode) => {
    const map = mode === 'delivery' ? itemLocs.fromdel : itemLocs.topick
    return section.lines.some(l => (map[l.itemId] || []).length > 0)
  }

  // Yently's own stores deliver to participating workplaces, where
  // employees pick their orders up (break room). For those sections
  // the wording names the workplace instead of "pickup", which would
  // wrongly suggest driving to a store. Other stores keep Pickup.
  const isWorkplace = (section) => section.kind === 'store' && /yently/i.test(section.title || '')

  // Order guard: when locations exist for the chosen mode, one must
  // be picked before the order/hold can be placed. Reopens the list
  // so the customer can pick right away. Returns true when placing
  // may continue (location picked, or the store lists no locations
  // for this mode at all — then the store arranges it with the
  // customer, as before).
  const locationGuardOk = (section, fulfillment) => {
    const sel = selectedLoc[section.key]
    if (sel && sel.mode === fulfillment) return true
    if (itemLocsState !== 'ready') {
      setSectionStatus(s => ({ ...s, [section.key]: itemLocsState === 'error'
        ? 'We could not load the locations. Please refresh the page and try again.'
        : 'Loading locations — please wait a moment, then tap ' + (fulfillment === 'pickup' ? 'Pickup' : 'Delivery') + ' again.' }))
      return false
    }
    if (!hasLinkedLocs(section, fulfillment)) return true
    const rows = popupCandidates(section, fulfillment)
    if (!rows) {
      setSectionStatus(s => ({ ...s, [section.key]: fulfillment === 'pickup'
        ? 'These items do not share a common pickup location. Please order them separately, or choose Delivery.'
        : 'These items do not share a common delivery location. Please order them separately, or choose Pickup.' }))
      return false
    }
    setSectionStatus(s => ({ ...s, [section.key]: fulfillment === 'pickup'
      ? isWorkplace(section) ? 'Please choose your workplace first.' : 'Please choose a pickup location first.'
      : 'Please choose a delivery location first.' }))
    setPopup({ sectionKey: section.key, mode: fulfillment, rows }); setPopupQuery('')
    return false
  }

  const handleFulfillClick = (section, mode) => {
    // Locations not loaded yet (or failed): say so instead of just
    // darkening the button with no list and no message.
    if (itemLocsState !== 'ready') {
      setSectionStatus(s => ({ ...s, [section.key]: itemLocsState === 'error'
        ? 'We could not load the locations. Please refresh the page and try again.'
        : 'Loading locations — please wait a moment, then tap ' + (mode === 'pickup' ? 'Pickup' : 'Delivery') + ' again.' }))
      return
    }
    const rows = popupCandidates(section, mode)
    // Delivery coverage: the customer already typed an address and the
    // section's items have linked delivery locations — only offer the
    // locations whose city or zip appears in that address. If none
    // match, refuse the choice (chosen stays untouched, no popup) and
    // list the covered areas so the customer can try Pickup instead.
    // With no typed address, or no linked locations, behavior is
    // exactly as before (popup with all intersected rows, or fallback).
    if (mode === 'delivery' && rows && customer.address.trim()) {
      const addr = customer.address.toLowerCase()
      const covered = rows.filter(r =>
        (r.fcity && addr.includes(r.fcity.toLowerCase())) ||
        (r.fzip && addr.includes(String(r.fzip).toLowerCase()))
      )
      if (covered.length === 0) {
        const areas = [...new Set(rows.map(r => r.fcity).filter(Boolean))].join(', ')
        setSectionStatus(s => ({ ...s, [section.key]: `We don't deliver to that area yet. Covered areas for these items: ${areas || 'the delivery locations for these items'}. Try Pickup instead.` }))
        return
      }
      setChosen(c => ({ ...c, [section.key]: mode }))
      setSectionStatus(s => ({ ...s, [section.key]: '' }))
      setPopup({ sectionKey: section.key, mode, rows: covered }); setPopupQuery('')
      return
    }
    if (!rows && hasLinkedLocs(section, mode)) {
      // Locations exist but no single one covers every item: refuse
      // the choice with a clear message instead of selecting silently.
      setSectionStatus(s => ({ ...s, [section.key]: mode === 'pickup'
        ? 'These items do not share a common pickup location. Please order them separately, or choose Delivery.'
        : 'These items do not share a common delivery location. Please order them separately, or choose Pickup.' }))
      return
    }
    setChosen(c => ({ ...c, [section.key]: mode }))
    if (rows) {
      setSectionStatus(s => ({ ...s, [section.key]: '' }))
      setPopup({ sectionKey: section.key, mode, rows }); setPopupQuery('')
    } else {
      // The store lists no locations for this mode: select it, but
      // tell the customer the store will arrange it with them.
      setSectionStatus(s => ({ ...s, [section.key]: mode === 'pickup'
        ? (isWorkplace(section) ? 'No workplaces are listed for these items yet — we will contact you to arrange delivery to your workplace.' : 'No pickup locations are listed for these items yet — the store will contact you to arrange pickup.')
        : 'No delivery locations are listed for these items yet — the store will contact you to arrange delivery.' }))
    }
  }

  // Grocery sections have no popups: picking a mode just selects it
  // (and clears any stale notice from an earlier Place attempt).
  const handleGroceryClick = (section, mode) => {
    setChosen(c => ({ ...c, [section.key]: mode }))
    setSectionStatus(s => ({ ...s, [section.key]: '' }))
  }

  // X closes the popup with no half-state: the mode choice goes back
  // to unselected, and any picked location for the section is dropped.
  const closePopup = () => {
    if (popup) {
      const key = popup.sectionKey
      setChosen(c => { const n = { ...c }; delete n[key]; return n })
      setSelectedLoc(s => { const n = { ...s }; delete n[key]; return n })
    }
    setPopup(null)
  }

  // Escape closes the location popup too, the same as the X and a
  // click outside the panel (backdrop onClick below).
  useEffect(() => {
    if (!popup) return
    const onKey = (e) => { if (e.key === 'Escape') closePopup() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [popup])

  const selectPopupRow = (row) => {
    if (!popup) return
    setSelectedLoc(s => ({ ...s, [popup.sectionKey]: { mode: popup.mode, label: locDisplay(row, popup.mode) } }))
    setPopup(null)
  }

  // Forget a section's fulfillment choice + picked location (used after
  // a successful place/hold, alongside removeSection).
  const clearSectionChoice = (key) => {
    setChosen(c => { const n = { ...c }; delete n[key]; return n })
    setSelectedLoc(s => { const n = { ...s }; delete n[key]; return n })
  }

  const placeGrocery = async (section) => {
    const fulfillment = effFulfillment(section)
    if (!fulfillment) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Please choose Delivery or Pickup first.' }))
      return
    }
    if (!customer.name.trim() || !customer.email.trim()) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Please enter your name and email.' }))
      return
    }
    if (fulfillment === 'delivery' && !customer.address.trim()) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Please enter your delivery address.' }))
      return
    }
    setPlacing(p => ({ ...p, [section.key]: true }))
    setSectionStatus(s => ({ ...s, [section.key]: 'Placing your order...' }))
    try {
      const { data, error } = await supabase.rpc('place_grocery_order', {
        p_customer_name: customer.name,
        p_customer_email: customer.email,
        p_customer_phone: customer.phone,
        p_fulfillment: fulfillment,
        p_delivery_address: fulfillment === 'delivery' ? customer.address : '',
        p_items: section.lines.map(l => ({ id: Number(l.key.slice(2)), qty: l.qty })),
      })
      if (error) throw error
      try {
        await supabase.functions.invoke('send-notification', {
          body: {
            to: NOTIFY_EMAIL,
            subject: `New grocery order #${data.order_id} — ${money(data.total)}`,
            table: 'grocery_orders',
            record: {
              order_id: data.order_id, customer_name: customer.name, customer_email: customer.email,
              customer_phone: customer.phone, fulfillment,
              delivery_address: fulfillment === 'delivery' ? customer.address : '',
              items: data.items, total: data.total,
            },
          },
        })
      } catch (mailErr) {
        console.warn('Order email failed:', mailErr.message)
      }
      // Tracking row for this grocery order. createOrderTracking never
      // throws and returns null on failure — the order is already
      // placed and stays placed either way.
      const trackingCode = await createOrderTracking({
        kind: 'shop', plan: 'shop', orderTable: 'grocery_orders', orderId: data.order_id,
        name: customer.name, email: customer.email, phone: customer.phone, price: data.total, shopSlug: null,
      })
      if (trackingCode) storeTrackingCodes([trackingCode])
      setLastOrder(prev => [...(prev || []), { kind: 'grocery', id: data.order_id, total: data.total, fulfillment, trackingCode }])
      removeSection(section.lines.map(l => l.key))
      clearSectionChoice(section.key)
      setSectionStatus(s => ({ ...s, [section.key]: '' }))
      if (onOrderPlaced) onOrderPlaced()
    } catch (err) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Error: ' + err.message }))
      if (onOrderPlaced) onOrderPlaced()
    }
    setPlacing(p => ({ ...p, [section.key]: false }))
  }

  const placeStore = async (section) => {
    const fulfillment = effFulfillment(section)
    if (!fulfillment) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Please choose Delivery or Pickup first.' }))
      return
    }
    if (!customer.name.trim() || !customer.email.trim()) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Please enter your name and email.' }))
      return
    }
    if (fulfillment === 'delivery' && !customer.address.trim()) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Please enter your delivery address.' }))
      return
    }
    if (!locationGuardOk(section, fulfillment)) return
    setPlacing(p => ({ ...p, [section.key]: true }))
    setSectionStatus(s => ({ ...s, [section.key]: 'Placing your order...' }))
    try {
      // A picked popup location: delivery keeps the customer's address
      // as the destination (the label is the ship-from); pickup sends
      // the label as the address. Without a pick, exactly as before.
      const sel = selectedLoc[section.key]
      const locLabel = sel && sel.mode === fulfillment ? sel.label : null
      const res = await placeStoreOrder({
        providerId: section.providerId, name: customer.name, email: customer.email, phone: customer.phone,
        fulfillment, deliveryAddress: fulfillment === 'pickup' && locLabel ? locLabel : customer.address,
        cart: section.lines.map(l => ({ id: l.itemId, qty: l.qty, variant: l.variantLabel || null })),
      })
      // The RPC lines carry the per-line variant: fold it into the
      // display name so the receipt PDF and the owner email both say
      // which variant was ordered.
      const displayItems = (res.items || []).map(it => it.variant ? { ...it, name: `${it.name} (${it.variant})` } : it)
      const pdf = buildReceiptPdf({
        kind: 'order', refId: res.order_id, storeName: section.title,
        customer, lines: displayItems, total: res.total,
        fulfillment, deliveryAddress: customer.address,
        locationLabel: locLabel || undefined,
      })
      const record = {
        order_id: res.order_id, store: section.title, customer: customer.name,
        customer_email: customer.email, customer_phone: customer.phone,
        fulfillment, delivery_address: customer.address, items: displayItems, total: res.total,
        ...(locLabel ? (fulfillment === 'delivery' ? { shipFrom: locLabel } : { pickupLocation: locLabel }) : {}),
      }
      try {
        await emailReceipt({ subject: `New store order #${res.order_id} — ${section.title}`, record, pdfBase64: pdf.base64, filename: `receipt-order-${res.order_id}.pdf` })
      } catch { /* order is saved; email retry is a bonus */ }
      // Tracking row for this store order (res.order_id is known from
      // the RPC). createOrderTracking never throws and returns null on
      // failure — the order is already placed and stays placed either way.
      const trackingCode = await createOrderTracking({
        kind: 'shop', plan: 'shop', orderTable: 'store_orders', orderId: res.order_id,
        name: customer.name, email: customer.email, phone: customer.phone, price: res.total, shopSlug: null,
      })
      if (trackingCode) storeTrackingCodes([trackingCode])
      setLastOrder(prev => [...(prev || []), { kind: 'store', id: res.order_id, total: res.total, fulfillment, storeName: section.title, pdf, record, trackingCode }])
      removeSection(section.lines.map(l => l.key))
      clearSectionChoice(section.key)
      setSectionStatus(s => ({ ...s, [section.key]: '' }))
    } catch (err) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Error: ' + err.message }))
    }
    setPlacing(p => ({ ...p, [section.key]: false }))
  }

  // Hold a whole store section: same checks as placing the order, but
  // the row is a hold — no payment is taken online, the customer pays
  // at the store when arranging delivery/pickup.
  const placeHold = async (section) => {
    const fulfillment = effFulfillment(section)
    if (!fulfillment) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Please choose Delivery or Pickup first.' }))
      return
    }
    if (!customer.name.trim() || !customer.email.trim()) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Please enter your name and email.' }))
      return
    }
    if (fulfillment === 'delivery' && !customer.address.trim()) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Please enter your delivery address.' }))
      return
    }
    if (!locationGuardOk(section, fulfillment)) return
    setPlacing(p => ({ ...p, [section.key]: true }))
    setSectionStatus(s => ({ ...s, [section.key]: 'Placing your hold...' }))
    try {
      const sel = selectedLoc[section.key]
      const locLabel = sel && sel.mode === fulfillment ? sel.label : null
      const res = await placeStoreHoldOrder({
        providerId: section.providerId, name: customer.name, email: customer.email, phone: customer.phone,
        fulfillment, deliveryAddress: fulfillment === 'pickup' && locLabel ? locLabel : customer.address,
        cart: section.lines.map(l => ({ id: l.itemId, qty: l.qty, variant: l.variantLabel || null })),
      })
      // Same variant folding as placeStore: the receipt and the owner
      // email show "<name> (<variant>)" for variant lines.
      const displayItems = (res.items || []).map(it => it.variant ? { ...it, name: `${it.name} (${it.variant})` } : it)
      const pdf = buildReceiptPdf({
        kind: 'hold', refId: res.order_id, storeName: section.title,
        customer, lines: displayItems, total: res.total,
        fulfillment, deliveryAddress: customer.address,
        locationLabel: locLabel || undefined,
      })
      const record = {
        order_id: res.order_id, store: section.title, customer: customer.name,
        customer_email: customer.email, customer_phone: customer.phone,
        fulfillment, delivery_address: customer.address, items: displayItems, total: res.total, is_hold: true,
        ...(locLabel ? (fulfillment === 'delivery' ? { shipFrom: locLabel } : { pickupLocation: locLabel }) : {}),
      }
      try {
        await emailReceipt({ subject: `New hold order #${res.order_id} — ${section.title}`, record, pdfBase64: pdf.base64, filename: `receipt-hold-${res.order_id}.pdf` })
      } catch { /* hold is saved; email retry is a bonus */ }
      // NO tracking row for holds: a hold is arranged with the
      // customer later (pickup/delivery + payment at the store), not
      // fulfilled — there is nothing to track yet, so no
      // createOrderTracking call here and no trackingCode on the entry.
      setLastOrder(prev => [...(prev || []), { kind: 'store', hold: true, id: res.order_id, total: res.total, fulfillment, storeName: section.title, pdf, record }])
      removeSection(section.lines.map(l => l.key))
      clearSectionChoice(section.key)
      setSectionStatus(s => ({ ...s, [section.key]: '' }))
    } catch (err) {
      setSectionStatus(s => ({ ...s, [section.key]: 'Error: ' + err.message }))
    }
    setPlacing(p => ({ ...p, [section.key]: false }))
  }

  const resendReceipt = async (r) => {
    const file = r.hold ? `receipt-hold-${r.id}.pdf` : `receipt-order-${r.id}.pdf`
    await emailReceipt({
      subject: `Receipt ${r.hold ? 'hold' : 'order'} #${r.id} — ${r.storeName}`,
      record: r.record, pdfBase64: r.pdf.base64, filename: file,
    })
    alert('Receipt emailed to the store owner.')
  }

  const receipts = lastOrder || []
  if (sections.length === 0 && receipts.length === 0) return null

  return (
    <div>
      {receipts.length > 0 && (
        <div className="hero-card receipt">
          {receipts.map((r, i) => (
            <div key={i}>
              <h3>✓ {r.hold ? `Hold #${r.id}` : `Order #${r.id}`} received!</h3>
              <p>
                Thank you — your {r.kind === 'store' ? `${r.storeName} ` : ''}{r.hold ? 'hold' : 'order'} total is <b>{money(r.total)}</b> ({r.fulfillment}).
                {r.hold
                  ? ` No payment was taken online — you pay at the store when you arrange ${r.fulfillment === 'delivery' ? 'your delivery' : 'your pickup'}.`
                  : ` We've emailed the details to our team and will contact you shortly to confirm ${r.fulfillment === 'delivery' ? 'your delivery' : 'your pickup'} and payment.`}
              </p>
              {r.trackingCode && (
                <p>Your tracking number: <b>{r.trackingCode}</b>{' '}
                  <a href="/track">Track your order</a>
                </p>
              )}
              {r.kind === 'store' && (
                <div className="store-actions">
                  <button type="button" onClick={() => r.pdf.download(r.hold ? `receipt-hold-${r.id}.pdf` : `receipt-order-${r.id}.pdf`)}>⬇️ Download receipt</button>
                  <button type="button" className="btn-soft" onClick={() => resendReceipt(r)}>✉️ Email receipt</button>
                </div>
              )}
            </div>
          ))}
          <div className="store-actions">
            <button type="button" className="btn-soft" onClick={() => setLastOrder(null)}>Continue shopping</button>
          </div>
        </div>
      )}

      {sections.length > 0 && (
        <div className="form-card wide cart-card">
          <h3>🛒 Your cart</h3>
          <p className="hint">Everything you've added, grouped by store. Each store's order is placed separately.</p>
          <div className="row">
            <input required placeholder="Your name" value={customer.name} onChange={e => setCustomer({ ...customer, name: e.target.value })} />
            <input required placeholder="Email" type="email" value={customer.email} onChange={e => setCustomer({ ...customer, email: e.target.value })} />
          </div>
          <input placeholder="Phone" value={customer.phone} onChange={e => setCustomer({ ...customer, phone: e.target.value })} />
          {sections.some(s => s.lines.every(l => l.delivery)) && (
            <textarea placeholder="Your delivery address (needed for delivery orders)" value={customer.address} onChange={e => setCustomer({ ...customer, address: e.target.value })} />
          )}
          {sections.map(section => {
            const fulfillment = effFulfillment(section)
            const canDeliver = section.lines.every(l => l.delivery)
            const canPickup = section.lines.every(l => l.pickup)
            const total = section.lines.reduce((s, l) => s + l.price * l.qty, 0)
            const pickupAddresses = [...new Set(section.lines.map(l => l.pickup_address).filter(Boolean))]
            const deliveryFrom = [...new Set(section.lines.map(l => l.delivery_address).filter(Boolean))]
            const sel = selectedLoc[section.key]
            return (
              <div key={section.key} className="cart-section">
                <h4>🏬 {section.title}</h4>
                {section.lines.map(l => (
                  <div key={l.key} className="cart-row">
                    <span className="cart-name">{l.name} <small>({money(l.price)}{l.unit ? ` / ${l.unit}` : ''})</small></span>
                    <span className="qty-stepper">
                      <button type="button" onClick={() => setQty(l.key, l.qty - 1, l.stock ?? undefined)} aria-label="Less">−</button>
                      <span>{l.qty}</span>
                      <button type="button" onClick={() => setQty(l.key, l.qty + 1, l.stock ?? undefined)} aria-label="More">+</button>
                    </span>
                    <span className="cart-line-total">{money(l.price * l.qty)}</span>
                    <button type="button" className="cart-remove" onClick={() => setQty(l.key, 0)}>Remove</button>
                  </div>
                ))}
                <p className="cart-total">Section total: <b>{money(total)}</b></p>
                {!canDeliver && canPickup && <p className="hint">{isWorkplace(section) ? 'We deliver to participating workplaces. Choose your workplace below — your order will be brought there for you to pick up.' : 'Pickup only for this store. Click Pickup below to choose the place where you want your order delivered.'}</p>}
                <div className="trip-tabs fulfill-tabs">
                  {canDeliver && <button type="button" className={chosen[section.key] === 'delivery' ? 'active' : ''} onClick={() => section.kind === 'grocery' ? handleGroceryClick(section, 'delivery') : handleFulfillClick(section, 'delivery')}>🚚 Delivery</button>}
                  {canPickup && <button type="button" className={chosen[section.key] === 'pickup' ? 'active' : ''} onClick={() => section.kind === 'grocery' ? handleGroceryClick(section, 'pickup') : handleFulfillClick(section, 'pickup')}>{isWorkplace(section) ? '🏢 Choose workplace' : '🏪 Pickup'}</button>}
                </div>
                {!canDeliver && !canPickup && <p className="hint">Nothing in this section supports delivery or pickup — remove those items to continue.</p>}
                {sel && sel.mode === fulfillment && (
                  <div className="addr-box">
                    <b>{sel.mode === 'delivery' ? 'Delivery to:' : isWorkplace(section) ? 'Your workplace:' : 'Pickup at:'}</b>
                    <p>📍 {sel.label}</p>
                  </div>
                )}
                {!sel && fulfillment === 'pickup' && pickupAddresses.length > 0 && (
                  <div className="addr-box">
                    <b>Pickup address{pickupAddresses.length > 1 ? 'es' : ''}:</b>
                    {pickupAddresses.map(a => <p key={a}>📍 {a}</p>)}
                  </div>
                )}
                {!sel && fulfillment === 'delivery' && deliveryFrom.length > 0 && (
                  <div className="addr-box">
                    <b>Your order ships from:</b>
                    {deliveryFrom.map(a => <p key={a}>📍 {a}</p>)}
                  </div>
                )}
                {section.kind === 'grocery' ? (
                  <button
                    type="button"
                    disabled={placing[section.key] || (!canDeliver && !canPickup)}
                    onClick={() => placeGrocery(section)}
                  >
                    {placing[section.key] ? 'Placing order...' : `Place ${section.title} order — ${money(total)}`}
                  </button>
                ) : (() => {
                  const flags = providerFlags[section.providerId] || { holdorder: false, payorder: true }
                  const busy = placing[section.key] || (!canDeliver && !canPickup)
                  return (
                    <div className="cart-order-btns">
                      {flags.payorder && (
                        <button type="button" disabled={busy} onClick={() => placeStore(section)}>
                          {placing[section.key] ? 'Placing order...' : `Place ${section.title} order — ${money(total)}`}
                        </button>
                      )}
                      {flags.holdorder && (
                        <button type="button" className="btn-soft" disabled={busy} onClick={() => placeHold(section)}>
                          {placing[section.key] ? 'Placing hold...' : `Hold Order/Pay at ${section.title} Store — ${money(total)}`}
                        </button>
                      )}
                      {!flags.payorder && !flags.holdorder && (
                        <p className="hint">This store doesn't take orders online right now — please contact the store directly.</p>
                      )}
                    </div>
                  )
                })()}
                {sectionStatus[section.key] && <p className="status">{sectionStatus[section.key]}</p>}
              </div>
            )
          })}
        </div>
      )}

      {popup && (() => {
        const popupSection = sections.find(sec => sec.key === popup.sectionKey)
        const workplacePopup = popup.mode === 'pickup' && popupSection && isWorkplace(popupSection)
        const needle = popupQuery.trim().toLowerCase()
        const rows = needle ? popup.rows.filter(r => JSON.stringify(r).toLowerCase().includes(needle)) : popup.rows
        return (
          <div onClick={closePopup} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 12, padding: 20, width: '100%', maxWidth: 520, maxHeight: '80vh', overflowY: 'auto', position: 'relative' }}>
              <button type="button" onClick={closePopup} aria-label="Close" style={{ position: 'absolute', top: 8, right: 12, fontSize: 20, lineHeight: 1, background: 'none', border: 'none', cursor: 'pointer' }}>✕</button>
              <h3 style={{ marginTop: 0, paddingRight: 24 }}>{popup.mode === 'delivery' ? 'Choose a delivery location' : workplacePopup ? 'Choose your workplace' : 'Choose a pickup location'}</h3>
              {popup.mode === 'pickup' && <p className="hint" style={{ marginTop: 4 }}>{workplacePopup ? 'We deliver your order to your workplace — pick it up there, in the break room.' : 'Choose the place where you want your order delivered — your order will be brought there.'}</p>}
              <input placeholder="Search locations..." value={popupQuery} onChange={e => setPopupQuery(e.target.value)} autoFocus style={{ width: '100%', boxSizing: 'border-box', fontSize: 16 }} />
              <div style={{ marginTop: 12 }}>
                {rows.length === 0 && <p className="hint">No locations match.</p>}
                {rows.map((r, i) => (
                  <div key={r.id} onClick={() => selectPopupRow(r)} style={{ padding: '10px 0', borderBottom: i === rows.length - 1 ? 'none' : '1px solid #e5e7eb', cursor: 'pointer' }}>
                    {locDisplay(r, popup.mode)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
