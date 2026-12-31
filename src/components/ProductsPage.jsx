import { useEffect, useMemo, useState } from 'react'
import { GroceryTopBar } from './GroceryMenu'
import { useCart } from '../lib/CartContext'
import { loadItems, loadItemCategories, loadSubCategories, loadItemVariants, money } from '../lib/storeData'
import { StockLine, CardSlideshow, VariantMatrix, BarcodeScanner } from './StoreBits'
import FilterPopup from './FilterPopup'
import ScrollTopButton from './ScrollTopButton'
import { useCountryFilter, matchesCountry } from '../lib/countryFilter'

// Products page: EVERY active store item, from every store, in one
// place — the same look as a store's order page (search + cards), but
// with no category tabs under the search bar. Instead, a filter icon
// on the left of the search bar opens a popup where the customer
// picks categories (from the category table) and, under each checked
// category, its variants (from subCategory). An item shows when it
// matches the search AND (no category checked OR it is linked to a
// checked category) AND (no variant checked OR one of its linked
// categories offers a checked variant). Items are also filtered by the
// browsing country (top bar): an item shows only when its provider's
// country matches, and a provider with no country set is hidden while
// any country filter is active.
export default function ProductsPage({ go }) {
  const [items, setItems] = useState(null)
  const [categories, setCategories] = useState([])
  const [subcats, setSubcats] = useState([])
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [shown, setShown] = useState(50)
  const [justAdded, setJustAdded] = useState(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const [selCats, setSelCats] = useState([])
  const [selSubs, setSelSubs] = useState([])
  const { count, addStore } = useCart()
  const { country, countryName } = useCountryFilter()
  // The variant each item's matrix has matched (item id -> subCategory
  // row, or null while the choice is incomplete). Add to cart stays
  // disabled until the matrix has matched one (for items with 2+
  // variants); items with 0 or 1 variant add straight.
  const [picked, setPicked] = useState({})
  const [scanStatus, setScanStatus] = useState('')

  useEffect(() => {
    loadItems({}).then(setItems).catch(e => setError(e.message))
    loadItemCategories().then(setCategories).catch(() => {})
    loadSubCategories().then(setSubcats).catch(() => {})
  }, [])
  // Search waits 200ms after the last keystroke before filtering, so
  // typing does not re-render the whole grid on every letter.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 200)
    return () => clearTimeout(t)
  }, [query])
  // Paging: show 50 at a time; back to the first 50 when the search,
  // filters or country change.
  useEffect(() => { setShown(50) }, [debouncedQuery, selCats, selSubs, country])
    // Effective variants per item (see loadItemVariants). Null until loaded:
    // while null, the subcategory filter is skipped (fail open) so a slow
    // load can never empty the list.
    const [itemVariants, setItemVariants] = useState(null)
    useEffect(() => {
          if (!items) return
          loadItemVariants(items.map(i => i.id)).then(setItemVariants).catch(() => {})
    }, [items])

  // Country filter first: only items whose provider's country matches
  // the browsing country survive. '' (show all) keeps everything.
  const countryItems = useMemo(() => {
    if (!items) return null
    return items.filter(i => matchesCountry(i.provider?.country, country))
  }, [items, country])

    // Filter categories come from the available products themselves
  // (same as a Shop-with-us page): only categories that have products
  // appear, and only their subcategories are offered.
    const prodCategories = useMemo(() => {
    const map = {}
    for (const i of countryItems || []) {
      for (const c of i.categories || []) map[c.id] = c
                                 }
return Object.values(map).sort((a, b) => a.label.localeCompare(b.label))
    }, [countryItems])
  const prodSubcats = useMemo(() => {
    const ids = new Set(prodCategories.map(c => c.id))
    return subcats.filter(s => ids.has(s.category_id))
  }, [prodCategories, subcats])

    
  const filtered = useMemo(() => {
    if (!countryItems) return []
    const needle = debouncedQuery.trim().toLowerCase()
    
    return countryItems.filter(i => {
      // Yently Bags live on their own page (flavor picking happens
      // there) — they never list here, where Add to cart would add
      // a bag with no picks.
      if ((i.categories || []).some(c => c.slug === 'yently-bags')) return false
      if (needle && ![i.name, i.description, String(i.price), i.provider?.name, i.barCode || ''].join(' ').toLowerCase().includes(needle)) return false
      const cats = i.categories || []
      if (selCats.length > 0 && !cats.some(c => selCats.includes(c.id))) return false
      if (selSubs.length > 0 && itemVariants && !(itemVariants[i.id] || []).some(v => selSubs.includes(v.id))) return false
      return true
    })
    }, [countryItems, debouncedQuery, selCats, selSubs, subcats, itemVariants])

  const toggle = (list, setList, id) =>
    setList(list.includes(id) ? list.filter(x => x !== id) : [...list, id])

  const clearFilters = () => { setSelCats([]); setSelSubs([]) }
  const activeFilterCount = selCats.length + selSubs.length

  const addToCart = (item) => {
    const rows = (itemVariants?.[item.id]) || []
    const variant = picked[item.id] || (rows.length === 1 ? rows[0] : null)
    addStore(item, 1, variant)
    setJustAdded(item.id)
    setTimeout(() => setJustAdded(null), 4000)
  }

  // A scanned barcode opens the matching item's detail page; when no
  // item has that barcode, the code goes into the search box so the
  // customer sees the empty result and the reason.
  const onScan = (code) => {
    const found = (items || []).find(i => (i.barCode || '').trim() === code)
    if (found) {
      setScanStatus('')
      go('item-detail', found.id)
    } else {
      setQuery(code)
      setScanStatus('No item found with barcode ' + code + '.')
    }
  }

  return (
    <div>
      <GroceryTopBar go={go} />
      <div className="hero-card">
        <h2>🛍️ Products</h2>
        <p>Every item from every store, in one place. Search, filter by category, and add to your cart — your cart groups each store's items into their own section at checkout.</p>
        {count > 0 && (
          <p><button type="button" className="link-btn" onClick={() => go('grocery-cart')}>🛒 View My Cart ({count})</button></p>
        )}
        <div className="filters">
          <button type="button" onClick={() => setFilterOpen(true)} aria-label="Filter products" title="Filter products">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 5h18" /><path d="M7 12h10" /><path d="M10 19h4" /></svg>
            {activeFilterCount > 0 && <span> ({activeFilterCount})</span>}
          </button>
          <input placeholder="Search products (e.g. bread, 8.50, Paris, barcode)" value={query} onChange={e => setQuery(e.target.value)} />
          <BarcodeScanner onScan={onScan} />
        </div>
        {scanStatus && <p className="status">{scanStatus}</p>}
        {items && <p className="hint">{filtered.length} item{filtered.length === 1 ? '' : 's'}{country ? ` in ${countryName || country}` : ''}</p>}
      </div>

      {error && (
        <div className="hero-card"><p>Couldn't load products: {error}.</p></div>
      )}
      {!error && items === null && <div className="hero-card"><p>Loading products...</p></div>}
      {!error && items && filtered.length === 0 && (
        <div className="hero-card"><p>No products match.{country ? ` Nothing is listed for ${countryName || country} yet — try switching country in the bar above, or tap “All” above.` : ''} Try a different search, clear the filters, or add some items from Admin.</p></div>
      )}

      <div className="grid">
        {filtered.slice(0, shown).map(item => {
          const images = item.pics || []
          const out = item.stock !== null && item.stock !== undefined && item.stock <= 0
          const rows = (itemVariants?.[item.id]) || []
          const complete = rows.length < 2 || !!picked[item.id]
          return (
            <div className="card" key={item.id}>
              <CardSlideshow images={images} name={item.name} />
              <div className="card-body">
                <h3 className="clickable-title" onClick={() => go('item-detail', item.id)}>{item.name}</h3>
                <p className="g-price">{money(item.price)}</p>
                <StockLine stock={item.stock} />
                {item.description && <p className="car-desc desc-clamp">{item.description}</p>}
                {item.provider && <p className="hint">🏬 {item.provider.name}{item.provider.country ? ` · ${item.provider.country}` : ''}</p>}
                {item.barCode && <p className="hint">Barcode: {item.barCode}</p>}
                <p className="item-badges">
                  {item.delivery && <span className="badge">🚚 Delivery</span>}
                  {item.pickup && <span className="badge">{/yently/i.test(item.provider?.name || '') ? '🏢 Workplace delivery' : '🏪 Pickup'}</span>}
                </p>
                {rows.length >= 2 && (
                  <VariantMatrix rows={rows} onChange={(row) => setPicked(prev => ({ ...prev, [item.id]: row }))} />
                )}
                <div className="item-actions">
                  <button disabled={out || !complete} onClick={() => addToCart(item)}>{out ? 'Out of stock' : 'Add to cart'}</button>
                  <button className="btn-soft" onClick={() => go('item-detail', item.id)}>View details →</button>
                </div>
                {justAdded === item.id && (
                  <p className="status">
                    ✓ Added to your cart. <button type="button" className="link-btn" onClick={() => go('grocery-cart')}>View My Cart ({count})</button>
                  </p>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {filtered.length > shown && (
        <p style={{ textAlign: 'center' }}>
          <button type="button" onClick={() => setShown(s => s + 50)}>Show more ({filtered.length - shown} more)</button>
        </p>
      )}

            <ScrollTopButton />

      {filterOpen && (
              <FilterPopup
                        title="Filter products"
                        categories={prodCategories}
                        subcats={prodSubcats}
                        selCats={selCats}
                        selSubs={selSubs}
                        onToggleCat={(id) => toggle(selCats, setSelCats, id)}
                        onToggleSub={(id) => toggle(selSubs, setSelSubs, id)}
                        onClear={clearFilters}
                        onClose={() => setFilterOpen(false)}
                        />
            )}
    </div>
  )
}
