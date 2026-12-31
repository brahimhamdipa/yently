import { useEffect, useMemo, useState } from 'react'

import { Lightbox } from './CarSection'

import { GroceryTopBar } from './GroceryMenu'

import { useCart } from '../lib/CartContext'

import { loadProvider, loadItems, loadSubCategories, loadItemVariants, money } from '../lib/storeData'

import { StockLine, VariantMatrix } from './StoreBits'
import FilterPopup from './FilterPopup'
import ScrollTopButton from './ScrollTopButton'

// "Order from us" page for one store: ALL of this provider's active
// items (not just "Store products"), with a store-scoped filter popup to narrow down.
// Filter categories come from the items' attached categories arrays (the new
// category table, via store_item_categories) — one filter entry per distinct
// category across this store's items. Adding goes to the ONE site-wide
// cart (grouped by store at checkout).
// This fixes the old dead end where an item found on a category page
// vanished here because only "Store products" were listed.

function ItemCard({ item, rows, onAdded, onOpen, providerName }) {

  const [idx, setIdx] = useState(0)

  const [zoom, setZoom] = useState(false)

  // The variant this card's matrix has matched (a subCategory row, or
  // null while the choice is incomplete). Add to cart stays disabled
  // until the matrix has matched one (for items with 2+ variants);
  // items with 0 or 1 variant add straight.
  const [picked, setPicked] = useState(null)
  const { addStore } = useCart()

  const images = item.pics || []

  const n = images.length

  const out = item.stock !== null && item.stock !== undefined && item.stock <= 0
  const variantRows = rows || []
  const complete = variantRows.length < 2 || picked !== null
  const handleAdd = () => {
    const variant = picked || (variantRows.length === 1 ? variantRows[0] : null)
    addStore(item, 1, variant)
    if (onAdded) onAdded(item)
  }

  return (
    <div className="card">
      {n > 0 && (
      <div className="slideshow">
          <img src={images[idx]} alt={item.name} loading="lazy" onClick={() => setZoom(true)} title="Click to enlarge" />
        {n > 1 && (
          <>
            <button className="slide-btn prev" onClick={() => setIdx(i => (i - 1 + n) % n)} aria-label="Previous photo">‹</button>
            <button className="slide-btn next" onClick={() => setIdx(i => (i + 1 + n) % n)} aria-label="Next photo">›</button>
            <span className="slide-count">{idx + 1} / {n}</span>
          </>
        )}
      </div>
      )}
      <div className="card-body">
        <h3 className="clickable-title" onClick={onOpen}>{item.name}</h3>
        <p className="g-price">{money(item.price)}</p>
        <StockLine stock={item.stock} />
        {item.description && <p className="car-desc desc-clamp">{item.description}</p>}
        {item.categories && item.categories.length > 0 && <p className="hint">{item.categories.map(c => c.label).join(' · ')}</p>}
        <p className="item-badges">
          {item.delivery && <span className="badge">🚚 Delivery</span>}
          {item.pickup && <span className="badge">{/yently/i.test(providerName || '') ? '🏢 Workplace delivery' : '🏪 Pickup'}</span>}
        </p>
        {variantRows.length >= 2 && (
          <VariantMatrix rows={variantRows} onChange={setPicked} />
        )}
        <div className="item-actions">
          <button disabled={out || !complete} onClick={handleAdd}>{out ? 'Out of stock' : 'Add to cart'}</button>
          <button className="btn-soft" onClick={onOpen}>View details →</button>
        </div>
      </div>
      {zoom && n > 0 && <Lightbox images={images} start={idx} onClose={() => setZoom(false)} />}
    </div>
  )

}


export default function StoreOrderPage({ providerId, go, goBack }) {

  const [provider, setProvider] = useState(null)

  const [items, setItems] = useState(null)

  const [error, setError] = useState('')

  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [shown, setShown] = useState(50)

  const [selCats, setSelCats] = useState([])
  const [selSubs, setSelSubs] = useState([])
  const [filterOpen, setFilterOpen] = useState(false)
  const [itemVariants, setItemVariants] = useState(null) // null = not loaded yet → filter fails OPEN
  const [subcats, setSubcats] = useState([])

  const [justAdded, setJustAdded] = useState('')

  const { count } = useCart()

  useEffect(() => {
  setProvider(null); setItems(null); setError(''); setSelCats([]); setSelSubs([]); setFilterOpen(false); setJustAdded('')
    loadProvider(providerId).then(setProvider).catch(e => setError(e.message))
    loadItems({ providerId }).then(setItems).catch(e => setError(e.message))
  }, [providerId])
  useEffect(() => {
    loadSubCategories().then(setSubcats).catch(() => {})
  }, [])
  // Search waits 200ms after the last keystroke before filtering, so
  // typing does not re-render the whole grid on every letter.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 200)
    return () => clearTimeout(t)
  }, [query])
  // Paging: show 50 at a time; back to the first 50 when the search,
  // filters or store change.
  useEffect(() => { setShown(50) }, [debouncedQuery, selCats, selSubs, providerId])
  useEffect(() => {
    if (!items) return
    loadItemVariants(items.map(i => i.id)).then(setItemVariants).catch(() => {})
  }, [items])

  const categories = useMemo(() => {
    const map = {}
    for (const i of items || []) {
      for (const c of i.categories || []) map[c.id] = c
    }
    return Object.values(map).sort((a, b) => a.label.localeCompare(b.label))
  }, [items])
  const scopedSubcats = useMemo(() => {
    const ids = new Set(categories.map(c => c.id))
    return subcats.filter(s => ids.has(s.category_id))
  }, [categories, subcats])
  const filtered = useMemo(() => {
    if (!items) return []
    const needle = debouncedQuery.trim().toLowerCase()
    return items.filter(i =>
      (selCats.length === 0 || (i.categories || []).some(c => selCats.includes(c.id))) &&
      (selSubs.length === 0 || !itemVariants || (itemVariants[i.id] || []).some(v => selSubs.includes(v.id))) &&
      (!needle || [i.name, i.description, String(i.price), ...(i.categories || []).map(c => c.label), i.barCode || ''].join(' ').toLowerCase().includes(needle))
  )
  }, [items, debouncedQuery, selCats, selSubs, itemVariants])
  const toggle = (list, setList, id) =>
    setList(list.includes(id)? list.filter(x => x!== id): [...list, id])
  const toggleCat = (id) => toggle(selCats, setSelCats, id)
  const toggleSub = (id) => toggle(selSubs, setSelSubs, id)
    const clearFilters = () => { setSelCats([]); setSelSubs([])}
  const activeFilterCount = selCats.length + selSubs.length
      const onItemAdded = (item) => {
    setJustAdded(item.name)
    setTimeout(() => setJustAdded(''), 4000)
  }

  return (
    <div>
      <GroceryTopBar go={go} />

      <div className="hero-card">
        {goBack && <button className="link-btn" onClick={goBack}>← Back</button>}
        <h2>🛒 Order from {provider ? provider.name : 'this store'}</h2>
        <p>Everything this store sells — tap an item for details or add it to your cart. Your cart groups each store's items into their own section at checkout.</p>
        {count > 0 && (
          <p><button type="button" className="link-btn" onClick={() => go('grocery-cart')}>🛒 View My Cart ({count})</button></p>
        )}
        {justAdded && <p className="status">✓ "{justAdded}" added to your cart.</p>}
        <div className="filters">
            <button type="button" onClick={() => setFilterOpen(true)} aria-label="Filter items" title="Filter items">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 5h18" /><path d="M7 12h10" /><path d="M10 19h4" /></svg>
              {activeFilterCount > 0 && <span> ({activeFilterCount})</span>}
            </button>
          <input placeholder="Search items (e.g. bread, 8.50, barcode)" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        {items && <p className="hint">{filtered.length} item{filtered.length === 1 ? '' : 's'}</p>}
      </div>

      {error && (
        <div className="hero-card"><p>Couldn't load items: {error}. If the store tables are not set up yet, run <b>supabase/store-tables.sql</b> in the Supabase SQL editor.</p></div>
      )}
      {!error && items === null && <div className="hero-card"><p>Loading items...</p></div>}
      {!error && items && filtered.length === 0 && (
        <div className="hero-card"><p>No items match. This store has no items yet — add some from Admin.</p></div>
      )}

      <div className="grid">
        {filtered.slice(0, shown).map(item => (
          <ItemCard
            key={item.id}
            item={item}
            rows={(itemVariants?.[item.id]) || []}
            onAdded={onItemAdded}
            onOpen={() => go('item-detail', item.id)}
            providerName={provider?.name}
          />
        ))}
      </div>

      {filtered.length > shown && (
        <p style={{ textAlign: 'center' }}>
          <button type="button" onClick={() => setShown(s => s + 50)}>Show more ({filtered.length - shown} more)</button>
        </p>
      )}

      {filterOpen && (
        <FilterPopup
            title="Filter items"
          categories={categories}
          subcats={scopedSubcats}
          selCats={selCats}
          selSubs={selSubs}
          onToggleCat={toggleCat}
          onToggleSub={toggleSub}
          onClear={clearFilters}
          onClose={() => setFilterOpen(false)}
          />
      )}
      <ScrollTopButton />
    </div>
  )

}
