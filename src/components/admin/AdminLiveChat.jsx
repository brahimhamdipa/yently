import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabaseClient'
import { fetchAll, fmtDate } from '../../lib/admin'

// Admin → menu 4 (Systems) → Add-ons → Live Chat Orders.
//
// Live Chat is a $3/month add-on: once it is on for a customer's
// page, the chat bubble appears on that page and their visitors can
// message them; the customer answers from the Chats tab in their
// Setup page. It is OFF by default for everyone — a customer can
// only get it by ordering it, and the admin switches it on here.
//
// ORDERS — every Live Chat order, newest first. An order row only
// carries the customer's name, email, phone, plan, price and
// checkout note — it does NOT say which system or shop the chat
// goes on, so there is no Approve button here: the admin turns a
// shop on from the Switches tab, by adding a switch for that
// shop's system + slug.
// SWITCHES — one row per shop with the switch on or off. The admin
// can flip a switch by hand or add one. OFF means no chat bubble
// on that shop's page. ON means the bubble is there and the owner
// answers from the Chats tab in Setup.
//
// Orders for Live Chat live in live_chat_order (singular) — the
// plural 'live_chat_orders' is only the menu key in AdminPage.jsx
// and the Manage-table key in AdminStoreManage.jsx; the real table
// the cart writes to is live_chat_order (see liveChatData.js).

const SYSTEM_OPTIONS = [
  'diner', 'pos', 'barbers', 'dealer', 'employee', 'bodyshop', 'houses',
  'doctor', 'holiday', 'rentals', 'laundry', 'gym', 'store',
  'car-seller',
  'kids-math', 'kids-english', 'kids-arabic', 'kids-french', 'kids-spanish',
  'kids-science', 'kids-geography', 'kids-coding', 'kids-reading',
]

function Switch({ on, disabled, onToggle }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.6 : 1 }}>
      <input
        type="checkbox"
        checked={!!on}
        disabled={disabled}
        onChange={e => onToggle(e.target.checked)}
        style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }}
      />
      <span style={{
        display: 'inline-block', width: 44, height: 24, borderRadius: 999,
        background: on ? '#16a34a' : '#d1d5db', position: 'relative',
        transition: 'background 0.2s', flexShrink: 0,
      }}>
        <span style={{
          position: 'absolute', top: 3, left: on ? 23 : 3, width: 18, height: 18,
          borderRadius: '50%', background: '#fff', transition: 'left 0.2s',
          boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
        }} />
      </span>
      <b style={{ color: on ? '#16a34a' : '#6b7280' }}>{on ? 'ON' : 'OFF'}</b>
    </label>
  )
}


// Shop-picker: real shop slugs for the selected system, so a switch
// is added by picking (demo-rental) instead of typing (demo-rentals).
// Mapping verified from AdminAllPasses SHOP_OWNER_TYPE + its selects
// (slug column on every shop table; Store slug is providersForm.f).
const SHOP_SLUG_TABLES = {
  diner: ['diner_restaurants', 'slug'], barbers: ['barbershop_shops', 'slug'],
  pos: ['pos_stores', 'slug'], dealer: ['dealer_shops', 'slug'],
  employee: ['employee_shops', 'slug'], bodyshop: ['bodyshop_shops', 'slug'],
  houses: ['houses_shops', 'slug'], doctor: ['doctor_shops', 'slug'],
  holiday: ['holiday_shops', 'slug'], rentals: ['rentals_shops', 'slug'],
  laundry: ['laundry_shops', 'slug'], gym: ['gym_shops', 'slug'],
  'kids-math': ['kids_math_shops', 'slug'], 'kids-english': ['kids_english_shops', 'slug'],
  'kids-arabic': ['kids_arabic_shops', 'slug'], 'kids-french': ['kids_french_shops', 'slug'],
  'kids-spanish': ['kids_spanish_shops', 'slug'], 'kids-science': ['kids_science_shops', 'slug'],
  'kids-geography': ['kids_geography_shops', 'slug'], 'kids-coding': ['kids_coding_shops', 'slug'],
  'kids-reading': ['kids_reading_shops', 'slug'], store: ['providersForm', 'f'],
  // 'car-seller' has no shop table here: falls back to existing switch keys.
}

function ShopSlugPicker({ id, ownerType, value, onChange, switches }) {
  const [slugs, setSlugs] = useState(null)
  useEffect(() => {
    let alive = true
    setSlugs(null)
    const src = SHOP_SLUG_TABLES[ownerType]
    const fallback = [...new Set((switches || []).filter(s => s.owner_type === ownerType).map(s => s.owner_key).filter(Boolean))]
    if (!src) { setSlugs(fallback.sort()); return }
    supabase.from(src[0]).select(src[1]).order(src[1]).then(({ data, error }) => {
      if (!alive) return
      const real = error ? [] : (data || []).map(r => r[src[1]]).filter(Boolean)
      // Real shop list is authoritative when it loads: merging existing
      // switch keys would hide a misspelled slug already on file (the
      // demo-rentals bug) from the warning below. Fallback only if the
      // shop fetch came back empty/errored.
      setSlugs(real.length ? [...new Set(real)].sort() : fallback.sort())
    }, () => { if (alive) setSlugs(fallback.sort()) })
    return () => { alive = false }
  }, [ownerType]) // eslint-disable-line react-hooks/exhaustive-deps
  const typed = (value || '').trim()
  const unknown = typed && slugs && !slugs.includes(typed) && !slugs.some(s => s.startsWith(typed))
  return (
    <>
      <input required list={id} placeholder="Shop — start typing to pick (e.g. demo-rental)" style={{ fontSize: 16 }} value={value} onChange={e => onChange(e.target.value)} />
      <datalist id={id}>
        {(slugs || []).map(s => <option key={s} value={s} />)}
      </datalist>
      {unknown && (
        <p className="hint" style={{ color: '#b45309' }}>
          ⚠️ “{typed}” is not a known shop for this system — check the spelling (pick from the list if you can). You can still save if the shop was just created.
        </p>
      )}
    </>
  )
}

export default function AdminLiveChat() {
  const [view, setView] = useState('orders')
  const [orders, setOrders] = useState(null)
  const [switches, setSwitches] = useState(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [switchForm, setSwitchForm] = useState({ owner_type: 'diner', owner_key: '', notify_email: '', enabled: false })
  const [editSwitch, setEditSwitch] = useState(null) // { orig_type, orig_key, owner_type, owner_key, enabled, notify_email }
  const [confirmDeleteSwitch, setConfirmDeleteSwitch] = useState(null)
  const [switchBusy, setSwitchBusy] = useState(false)
  const [search, setSearch] = useState('')

  const loadOrders = async () => {
    try { setOrders(await fetchAll('live_chat_order')) }
    catch (e) { setError(e.message); setOrders([]) }
  }
  const loadSwitches = async () => {
    try {
      const { data, error: err } = await supabase
        .from('shop_chat_switches')
        .select('*')
        .order('updated_at', { ascending: false })
      if (err) throw err
      setSwitches(data || [])
    } catch (e) { setError(e.message); setSwitches([]) }
  }
  useEffect(() => { loadOrders(); loadSwitches() }, [])

  const toggleSwitch = async (row, enabled) => {
    setError('')
    const { error: err } = await supabase
      .from('shop_chat_switches')
      .update({ enabled, updated_at: new Date().toISOString() })
      .eq('owner_type', row.owner_type)
      .eq('owner_key', row.owner_key)
    if (err) { setError(err.message); return }
    setStatus(`✓ Chat for ${row.owner_key} (${row.owner_type}) is now ${enabled ? 'ON — the bubble appears on their page and they answer from the Chats tab in Setup.' : 'OFF — no chat bubble on their page.'}`)
    loadSwitches()
  }

  const addSwitch = async (e) => {
    e.preventDefault()
    setError('')
    setStatus('Saving switch...')
    const { error: err } = await supabase.from('shop_chat_switches').insert({
      owner_type: switchForm.owner_type,
      owner_key: switchForm.owner_key.trim(),
      notify_email: switchForm.notify_email.trim(),
      enabled: switchForm.enabled,
    })
    if (err) { setStatus(''); setError(err.message); return }
    setStatus(`✓ Chat switch saved for ${switchForm.owner_key} (${switchForm.owner_type}) — ${switchForm.enabled ? 'ON' : 'OFF'}.`)
    setSwitchForm({ owner_type: 'diner', owner_key: '', notify_email: '', enabled: false })
    loadSwitches()
  }


  // Edit one switch row in place. The update is pinned to the
  // row's ORIGINAL owner_type + owner_key, so it can only ever
  // touch that exact row; changing the system/shop moves the
  // switch to that shop (the old shop returns to OFF by default).
  const startEditSwitch = (row) => {
    setConfirmDeleteSwitch(null)
    setEditSwitch({
      orig_type: row.owner_type, orig_key: row.owner_key,
      owner_type: row.owner_type, owner_key: row.owner_key,
      enabled: !!row.enabled, notify_email: row.notify_email || '',
    })
  }
  const saveEditSwitch = async (e) => {
    e.preventDefault()
    if (!editSwitch) return
    setError('')
    if (!editSwitch.owner_key.trim()) { setError('Shop name (slug) cannot be empty.'); return }
    if (editSwitch.notify_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editSwitch.notify_email.trim())) { setError('Notify email does not look like an email address.'); return }
    setSwitchBusy(true)
    const { data, error: err } = await supabase
      .from('shop_chat_switches')
      .update({
        owner_type: editSwitch.owner_type,
        owner_key: editSwitch.owner_key.trim(),
        enabled: editSwitch.enabled,
      notify_email: editSwitch.notify_email.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('owner_type', editSwitch.orig_type)
      .eq('owner_key', editSwitch.orig_key)
      .select()
    setSwitchBusy(false)
    if (err) { setError(err.message); return }
    if (!data || data.length !== 1) { setError('Edit did not save — the switch row was not updated. Nothing was changed.'); return }
    setStatus(`✓ Switch updated for ${editSwitch.owner_key.trim()} (${editSwitch.owner_type}) — ${editSwitch.enabled ? 'ON' : 'OFF'}.`)
    setEditSwitch(null)
    loadSwitches()
  }
  // Delete exactly one switch row (two taps, in-page confirm).
  // Past chats stay saved — only the switch row is removed, so the shop is OFF by default again.
  const deleteSwitch = async (row) => {
    const key = `${row.owner_type}:${row.owner_key}`
    if (confirmDeleteSwitch !== key) { setConfirmDeleteSwitch(key); return }
    setConfirmDeleteSwitch(null)
    setError('')
    setSwitchBusy(true)
    const { data, error: err } = await supabase
      .from('shop_chat_switches')
      .delete()
      .eq('owner_type', row.owner_type)
      .eq('owner_key', row.owner_key)
      .select()
    setSwitchBusy(false)
    if (err) { setError(err.message); return }
    if (!data || data.length !== 1) { setError('Delete did not happen — the switch row is still there. Nothing was changed.'); return }
    if (editSwitch && editSwitch.orig_type === row.owner_type && editSwitch.orig_key === row.owner_key) setEditSwitch(null)
    setStatus(`✓ Switch deleted for ${row.owner_key} (${row.owner_type}). Past chats stay saved — only the switch row is removed, so the shop is OFF by default again.`)
    loadSwitches()
  }

  // One search box filters whichever tab is open.
  const needle = search.trim().toLowerCase()
  const matches = (hay) => !needle || String(hay || '').toLowerCase().includes(needle)
  const shownOrders = (orders || []).filter(o => matches([o.customer_name, o.customer_email, o.customer_phone, o.plan, o.note].join(' ')))
  const shownSwitches = (switches || []).filter(s => matches([s.owner_type, s.owner_key, s.notify_email].join(' ')))

  return (
    <div>
      <div className="hero-card">
        <h2>💬 Live Chat</h2>
        <p>Live Chat is a $3/month add-on, first month free. When it is switched on for a customer's page, the chat bubble appears on that page and their visitors can message them — the owner answers from the Chats tab in their Setup page, and every message also reaches them by email. It is OFF by default for everyone.</p>
      </div>

      <div className="trip-tabs" style={{ marginBottom: 16 }}>
        <button type="button" className={view === 'orders' ? 'active' : ''} onClick={() => setView('orders')}>Orders</button>
        <button type="button" className={view === 'switches' ? 'active' : ''} onClick={() => setView('switches')}>Switches</button>
      </div>

      {status && <p className="status">{status}</p>}
      {error && <p className="status">Error: {error}</p>}

      <input placeholder={view === 'orders' ? 'Search orders — name, email, plan…' : 'Search switches — system, shop, notify email…'} style={{ fontSize: 16 }} value={search} onChange={e => setSearch(e.target.value)} />
      <p className="hint">{view === 'orders' ? (search.trim() ? `${shownOrders.length} of ${(orders || []).length} orders match` : `${(orders || []).length} orders`) : (search.trim() ? `${shownSwitches.length} of ${(switches || []).length} switches match` : `${(switches || []).length} switches`)}</p>
      {view === 'orders' && (orders || []).length === 500 && <p className="hint">Showing 500 orders — older ones may exist beyond this list.</p>}

      {view === 'orders' && (
        <div>
          <p className="hint">An order row does not say which page the chat goes on — it only has the customer's name, email and phone. To switch a shop on, go to the Switches tab and add a switch for that shop's system and slug.</p>
          {orders === null && <div className="hero-card"><p>Loading orders...</p></div>}
          {orders !== null && orders.length === 0 && <p className="hint">No Live Chat orders yet.</p>}
          {orders !== null && orders.length > 0 && (
            <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
              <table className="admin-table">
                <thead>
                  <tr><th>Date</th><th>Customer</th><th>Email</th><th>Phone</th><th>Plan</th><th>Price</th><th>Note</th></tr>
                </thead>
                <tbody>
                  {shownOrders.map(o => (
                    <tr key={o.id}>
                      <td>{fmtDate(o.created_at)}</td>
                      <td>{o.customer_name}</td>
                      <td>{o.customer_email}</td>
                      <td>{o.customer_phone || ''}</td>
                      <td>{o.plan}</td>
                      <td>{o.price != null ? `$${o.price}` : ''}</td>
                      <td>{o.note || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {view === 'switches' && (
        <div>
          <p className="hint">OFF means no chat bubble on that shop's page. ON means the bubble appears on their page — and the owner answers their visitors from the Chats tab in their Setup page. Visitor messages also go to the notify email on the switch (or the email in the shop's own record, when it has one).</p>

          <form className="form-card wide" onSubmit={addSwitch}>
            <h3>Add a switch</h3>
            <div className="row">
              <select value={switchForm.owner_type} onChange={e => setSwitchForm({ ...switchForm, owner_type: e.target.value })}>
                {SYSTEM_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <ShopSlugPicker id="shop-slugs-add" ownerType={switchForm.owner_type} value={switchForm.owner_key} switches={switches} onChange={v => setSwitchForm({ ...switchForm, owner_key: v })} />
            </div>
            <div className="row">
              <input type="email" placeholder="Notify email — where visitor messages go (from the Live Chat order)" value={switchForm.notify_email} onChange={e => setSwitchForm({ ...switchForm, notify_email: e.target.value })} />
            </div>
            <div className="row">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={switchForm.enabled} onChange={e => setSwitchForm({ ...switchForm, enabled: e.target.checked })} />
                Switch on (the chat bubble appears on their page)
              </label>
            </div>
            <button type="submit">Save switch</button>
          </form>

          {editSwitch && (
          <form className="form-card wide" onSubmit={saveEditSwitch}>
            <h3>Edit switch — {editSwitch.orig_key} ({editSwitch.orig_type})</h3>
            <p className="hint">Changing the system or shop moves this switch to that shop — the old shop returns to OFF by default. Nothing else is touched.</p>
            <div className="row">
              <select value={editSwitch.owner_type} onChange={e => setEditSwitch({ ...editSwitch, owner_type: e.target.value })}>
                {SYSTEM_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <ShopSlugPicker id="shop-slugs-edit" ownerType={editSwitch.owner_type} value={editSwitch.owner_key} switches={switches} onChange={v => setEditSwitch({ ...editSwitch, owner_key: v })} />
            </div>
            <div className="row">
              <input type="email" placeholder="Notify email — where visitor messages go" value={editSwitch.notify_email} onChange={e => setEditSwitch({ ...editSwitch, notify_email: e.target.value })} />
            </div>
            <div className="row">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={editSwitch.enabled} onChange={e => setEditSwitch({ ...editSwitch, enabled: e.target.checked })} />
                Switch on
              </label>
            </div>
            <div className="row">
              <button type="submit" disabled={switchBusy}>Save changes</button>
              <button type="button" className="btn-mini" disabled={switchBusy} onClick={() => setEditSwitch(null)}>Cancel</button>
            </div>
          </form>
          )}

          {switches === null && <div className="hero-card"><p>Loading switches...</p></div>}
          {switches !== null && switches.length === 0 && <p className="hint">No switches yet — every shop is OFF by default.</p>}
          {switches !== null && switches.length > 0 && (
            <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
              <table className="admin-table">
                <thead>
                  <tr><th>System</th><th>Shop</th><th>Notify email</th><th>Switch</th><th>Updated</th><th></th></tr>
                </thead>
                <tbody>
                  {shownSwitches.map(s => (
                    <tr key={`${s.owner_type}:${s.owner_key}`}>
                      <td>{s.owner_type}</td>
                      <td>{s.owner_key}</td>
                      <td>{s.notify_email || ''}</td>
                      <td><Switch on={s.enabled} onToggle={v => toggleSwitch(s, v)} /></td>
                      <td>{fmtDate(s.updated_at)}</td>
                      <td>
                        <button type="button" className="btn-mini" disabled={switchBusy} onClick={() => startEditSwitch(s)}>Edit</button>{' '}
                        <button type="button" className="btn-mini btn-danger" disabled={switchBusy} onClick={() => deleteSwitch(s)}>{confirmDeleteSwitch === `${s.owner_type}:${s.owner_key}` ? 'Tap again to confirm' : 'Delete'}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
