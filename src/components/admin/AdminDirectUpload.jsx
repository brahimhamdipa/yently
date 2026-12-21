import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabaseClient'
import { fetchAll, fmtDate } from '../../lib/admin'

// Admin → menu 4 (Systems) → Add-ons → Direct Upload.
//
// Direct Upload is a $5/month add-on: once it is on for a customer,
// their uploads go live straight away, with no admin approval step.
// Every new shop gets it free for the first month automatically (a
// trial that ends by itself) — otherwise a customer can only get it
// by requesting it here, and the admin approves or denies the request.
//
// REQUESTS — every request, newest first. Pending rows get Approve
// (green) + Deny. Approving calls the review RPC (which flips the
// customer's switch ON) and emails the customer the approval with
// the pay link; denying emails a polite refusal. If the email fails,
// the review decision is still saved — the status line says so.
// SWITCHES — one row per customer with the switch on or off. The
// admin can flip a switch by hand or add one. OFF means uploads
// from that customer wait for approval, as always.
// ACTIVITY — every upload that went live straight away because the
// switch was on, newest first, so nothing is ever lost track of.
//
// Orders for Direct Upload go through the generic Manage table
// (direct_upload_orders), not this page.

const SYSTEM_OPTIONS = [
  'diner', 'pos', 'barbers', 'dealer', 'employee', 'bodyshop', 'houses',
  'doctor', 'holiday', 'rentals', 'laundry', 'gym', 'store',
  'car-seller',
  'kids-math', 'kids-english', 'kids-arabic', 'kids-french', 'kids-spanish',
  'kids-science', 'kids-geography', 'kids-coding', 'kids-reading',
]

const PAY_LINK = 'https://yently.com/direct-upload'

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

export default function AdminDirectUpload() {
  const [view, setView] = useState('requests')
  const [requests, setRequests] = useState(null)
  const [switches, setSwitches] = useState(null)
  const [activity, setActivity] = useState(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [confirmDeny, setConfirmDeny] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [switchForm, setSwitchForm] = useState({ owner_type: 'diner', owner_key: '', enabled: false })
  const [editSwitch, setEditSwitch] = useState(null) // { orig_type, orig_key, owner_type, owner_key, enabled, trial_until }
  const [confirmDeleteSwitch, setConfirmDeleteSwitch] = useState(null)
  const [switchBusy, setSwitchBusy] = useState(false)
  const [search, setSearch] = useState('')

  const loadRequests = async () => {
    try { setRequests(await fetchAll('direct_upload_requests')) }
    catch (e) { setError(e.message); setRequests([]) }
  }
  const loadSwitches = async () => {
    try {
      const { data, error: err } = await supabase
        .from('direct_upload_switches')
        .select('*')
        .order('updated_at', { ascending: false })
      if (err) throw err
      setSwitches(data || [])
    } catch (e) { setError(e.message); setSwitches([]) }
  }
  const loadActivity = async () => {
    try {
      const { data, error: err } = await supabase
        .from('direct_upload_activity')
        .select('*')
        .order('created_at', { ascending: false })
      if (err) throw err
      setActivity(data || [])
    } catch (e) { setError(e.message); setActivity([]) }
  }
  useEffect(() => { loadRequests(); loadSwitches(); loadActivity() }, [])

  const sendEmail = async ({ to, subject, record }) => {
    const { error: err } = await supabase.functions.invoke('send-notification', {
      body: { to, subject, table: 'direct_upload_requests', record },
    })
    if (err) throw err
  }

  const review = async (row, approve) => {
    setError('')
    setBusyId(row.id)
    setStatus(approve ? 'Approving...' : 'Denying...')
    const { error: rpcErr } = await supabase.rpc('review_direct_upload_request', {
      p_request_id: row.id,
      p_approve: approve,
    })
    if (rpcErr) { setStatus(''); setError(rpcErr.message); setBusyId(null); return }
    // The review is saved now. If the email fails, say so — the decision stands.
    try {
      if (approve) {
        await sendEmail({
          to: row.customer_email,
          subject: 'Your Direct Upload request is approved',
          record: {
            customer_name: row.customer_name,
            plan: 'Direct Upload',
            price: 5,
            pay_link: PAY_LINK,
            message: `Good news — your Direct Upload request is approved. Your uploads will now go live straight away, no waiting for approval. To finish, add Direct Upload to your cart here: ${PAY_LINK} — $5/month, first month free.`,
          },
        })
        setStatus('✓ Approved — switch is on and the customer has been emailed the pay link.')
      } else {
        await sendEmail({
          to: row.customer_email,
          subject: 'Your Direct Upload request',
          record: {
            customer_name: row.customer_name,
            plan: 'Direct Upload',
            message: "Thanks for asking about Direct Upload. We can't switch it on for your page right now, but nothing changes for you — just keep sending your uploads the usual way and Yently will check each one before it goes live, as always. If anything changes, ask again any time.",
          },
        })
        setStatus('✓ Denied — the customer has been emailed.')
      }
    } catch (e) {
      setStatus(approve
        ? '✓ Approved — the switch is on, but the email failed to send. The approval is saved; email the customer by hand.'
        : '✓ Denied — the refusal is saved, but the email failed to send. Email the customer by hand.')
      setError(`Email error: ${e.message}`)
    }
    setConfirmDeny(null)
    setBusyId(null)
    loadRequests()
    loadSwitches()
  }

  const deny = (row) => {
    if (confirmDeny !== row.id) { setConfirmDeny(row.id); return }
    setConfirmDeny(null)
    review(row, false)
  }

  const toggleSwitch = async (row, enabled) => {
    setError('')
    // Switching it on by hand means paid — end any free trial.
    const patch = { enabled, updated_at: new Date().toISOString() }
    if (enabled) patch.trial_until = null
    const { error: err } = await supabase
      .from('direct_upload_switches')
      .update(patch)
      .eq('owner_type', row.owner_type)
      .eq('owner_key', row.owner_key)
    if (err) { setError(err.message); return }
    setStatus(`✓ Switch for ${row.owner_key} (${row.owner_type}) is now ${enabled ? 'ON — uploads go live straight away.' : 'OFF — uploads wait for approval, as always.'}`)
    loadSwitches()
  }

  const addSwitch = async (e) => {
    e.preventDefault()
    setError('')
    setStatus('Saving switch...')
    const { error: err } = await supabase.from('direct_upload_switches').insert({
      owner_type: switchForm.owner_type,
      owner_key: switchForm.owner_key.trim(),
      enabled: switchForm.enabled,
    })
    if (err) { setStatus(''); setError(err.message); return }
    setStatus(`✓ Switch saved for ${switchForm.owner_key} (${switchForm.owner_type}) — ${switchForm.enabled ? 'ON' : 'OFF'}.`)
    setSwitchForm({ owner_type: 'diner', owner_key: '', enabled: false })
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
      enabled: !!row.enabled,
      trial_until: row.trial_until ? String(row.trial_until).slice(0, 10) : '',    })
  }
  const saveEditSwitch = async (e) => {
    e.preventDefault()
    if (!editSwitch) return
    setError('')
    if (!editSwitch.owner_key.trim()) { setError('Shop name (slug) cannot be empty.'); return }
    setSwitchBusy(true)
    const { data, error: err } = await supabase
      .from('direct_upload_switches')
      .update({
        owner_type: editSwitch.owner_type,
        owner_key: editSwitch.owner_key.trim(),
        enabled: editSwitch.enabled,
      trial_until: editSwitch.trial_until ? new Date(editSwitch.trial_until + 'T23:59:59').toISOString() : null,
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
  // Only the switch row is removed (including any free trial) — uploads wait for approval again, as always.
  const deleteSwitch = async (row) => {
    const key = `${row.owner_type}:${row.owner_key}`
    if (confirmDeleteSwitch !== key) { setConfirmDeleteSwitch(key); return }
    setConfirmDeleteSwitch(null)
    setError('')
    setSwitchBusy(true)
    const { data, error: err } = await supabase
      .from('direct_upload_switches')
      .delete()
      .eq('owner_type', row.owner_type)
      .eq('owner_key', row.owner_key)
      .select()
    setSwitchBusy(false)
    if (err) { setError(err.message); return }
    if (!data || data.length !== 1) { setError('Delete did not happen — the switch row is still there. Nothing was changed.'); return }
    if (editSwitch && editSwitch.orig_type === row.owner_type && editSwitch.orig_key === row.owner_key) setEditSwitch(null)
    setStatus(`✓ Switch deleted for ${row.owner_key} (${row.owner_type}). Only the switch row is removed (including any free trial) — uploads wait for approval again, as always.`)
    loadSwitches()
  }

  const pending = (requests || []).filter(r => r.status === 'pending')
  const decided = (requests || []).filter(r => r.status !== 'pending')

  // One search box filters whichever tab is open (name, email,
  // system, shop, message — whatever the row shows).
  const needle = search.trim().toLowerCase()
  const matches = (hay) => !needle || String(hay || '').toLowerCase().includes(needle)
  const shownPending = pending.filter(r => matches([r.customer_name, r.business_name, r.customer_email, r.customer_phone, r.system, r.shop_slug, r.message].join(' ')))
  const shownDecided = decided.filter(r => matches([r.customer_name, r.business_name, r.customer_email, r.system, r.shop_slug, r.status].join(' ')))
  const shownSwitches = (switches || []).filter(s => matches([s.owner_type, s.owner_key].join(' ')))
  const shownActivity = (activity || []).filter(a => matches([a.owner_type, a.owner_key, a.kind, a.detail].join(' ')))
  const countLine = (shown, total, word) => search.trim() ? `${shown} of ${total} ${word} match` : `${total} ${word}`

  return (
    <div>
      <div className="hero-card">
        <h2>⚡ Direct Upload</h2>
        <p>Direct Upload is a $5/month add-on. A customer requests it, you approve it here, and from then on their uploads go live straight away — no approval step. Every new shop gets it free for the first month automatically, and every straight-to-live upload is still listed under Activity, so nothing is lost track of.</p>
      </div>

      <div className="trip-tabs" style={{ marginBottom: 16 }}>
        <button type="button" className={view === 'requests' ? 'active' : ''} onClick={() => setView('requests')}>Requests {pending.length > 0 && `(${pending.length} pending)`}</button>
        <button type="button" className={view === 'switches' ? 'active' : ''} onClick={() => setView('switches')}>Switches</button>
        <button type="button" className={view === 'activity' ? 'active' : ''} onClick={() => setView('activity')}>Activity</button>
      </div>

      {status && <p className="status">{status}</p>}
      {error && <p className="status">Error: {error}</p>}

      <input placeholder={view === 'requests' ? 'Search requests — name, email, system, shop…' : view === 'switches' ? 'Search switches — system or shop…' : 'Search activity — system, shop, kind…'} style={{ fontSize: 16 }} value={search} onChange={e => setSearch(e.target.value)} />
      <p className="hint">{view === 'requests' ? countLine(shownPending.length + shownDecided.length, (requests || []).length, 'requests') : view === 'switches' ? countLine(shownSwitches.length, (switches || []).length, 'switches') : countLine(shownActivity.length, (activity || []).length, 'activity rows')}</p>
      {view === 'requests' && (requests || []).length === 500 && <p className="hint">Showing 500 requests — older ones may exist beyond this list.</p>}

      {view === 'requests' && (
        <div>
          {requests === null && <div className="hero-card"><p>Loading requests...</p></div>}
          {requests !== null && pending.length === 0 && <p className="hint">No requests waiting — everything has been decided.</p>}
          {shownPending.length > 0 && (
            <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
              <table className="admin-table">
                <thead>
                  <tr><th>Date</th><th>Customer</th><th>Business</th><th>Email</th><th>Phone</th><th>System</th><th>Shop</th><th>Message</th><th className="no-print"></th></tr>
                </thead>
                <tbody>
                  {shownPending.map(r => (
                    <tr key={r.id}>
                      <td>{fmtDate(r.created_at)}</td>
                      <td>{r.customer_name}</td>
                      <td>{r.business_name || ''}</td>
                      <td>{r.customer_email}</td>
                      <td>{r.customer_phone || ''}</td>
                      <td>{r.system}</td>
                      <td>{r.shop_slug}</td>
                      <td>{r.message || ''}</td>
                      <td className="no-print" style={{ whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn-mini"
                          style={{ background: '#16a34a', color: '#fff' }}
                          disabled={busyId === r.id}
                          onClick={() => review(r, true)}
                        >Approve</button>{' '}
                        <button
                          type="button"
                          className="btn-mini btn-danger"
                          disabled={busyId === r.id}
                          onClick={() => deny(r)}
                        >{confirmDeny === r.id ? 'Tap again to confirm' : 'Deny'}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {shownDecided.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <h3>Decided</h3>
              <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
                <table className="admin-table">
                  <thead>
                    <tr><th>Date</th><th>Customer</th><th>Business</th><th>Email</th><th>System</th><th>Shop</th><th>Status</th><th>Reviewed</th></tr>
                  </thead>
                  <tbody>
                    {shownDecided.map(r => (
                      <tr key={r.id}>
                        <td>{fmtDate(r.created_at)}</td>
                        <td>{r.customer_name}</td>
                        <td>{r.business_name || ''}</td>
                        <td>{r.customer_email}</td>
                        <td>{r.system}</td>
                        <td>{r.shop_slug}</td>
                        <td>{r.status}</td>
                        <td>{fmtDate(r.reviewed_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {view === 'switches' && (
        <div>
          <p className="hint">OFF means uploads from this customer wait for approval, as always. ON means their uploads go live straight away — and every one is still listed under Activity below, so nothing is lost track of.</p>

          <form className="form-card wide" onSubmit={addSwitch}>
            <h3>Add a switch</h3>
            <div className="row">
              <select value={switchForm.owner_type} onChange={e => setSwitchForm({ ...switchForm, owner_type: e.target.value })}>
                {SYSTEM_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <ShopSlugPicker id="shop-slugs-add" ownerType={switchForm.owner_type} value={switchForm.owner_key} switches={switches} onChange={v => setSwitchForm({ ...switchForm, owner_key: v })} />
            </div>
            <div className="row">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" checked={switchForm.enabled} onChange={e => setSwitchForm({ ...switchForm, enabled: e.target.checked })} />
                Switch on (uploads go live straight away)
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
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                Free until (trial end, empty = no trial)
                <input type="date" value={editSwitch.trial_until} onChange={e => setEditSwitch({ ...editSwitch, trial_until: e.target.value })} />
              </label>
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
          {switches !== null && switches.length === 0 && <p className="hint">No switches yet — new shops get Direct Upload free for the first month.</p>}
          {switches !== null && shownSwitches.length > 0 && (
            <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
              <table className="admin-table">
                <thead>
                  <tr><th>System</th><th>Shop</th><th>Switch</th><th>Free until</th><th>Updated</th><th></th></tr>
                </thead>
                <tbody>
                  {shownSwitches.map(s => (
                    <tr key={`${s.owner_type}:${s.owner_key}`}>
                      <td>{s.owner_type}</td>
                      <td>{s.owner_key}</td>
                      <td><Switch on={s.enabled} onToggle={v => toggleSwitch(s, v)} /></td>
                      <td>{s.trial_until && new Date(s.trial_until) > new Date() ? (<span>{fmtDate(s.trial_until)} <span style={{ background: '#fef3c7', color: '#92400e', borderRadius: 999, padding: '2px 8px', fontSize: 12, fontWeight: 700 }}>Trial</span></span>) : '—'}</td>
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

      {view === 'activity' && (
        <div>
          <p className="hint">Every upload that went live straight away, because the switch was on.</p>
          {activity === null && <div className="hero-card"><p>Loading activity...</p></div>}
          {activity !== null && activity.length === 0 && <p className="hint">Nothing has gone straight to live yet.</p>}
          {activity !== null && shownActivity.length > 0 && (
            <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
              <table className="admin-table">
                <thead>
                  <tr><th>Date</th><th>System</th><th>Shop</th><th>Kind</th><th>Detail</th></tr>
                </thead>
                <tbody>
                  {shownActivity.map(a => (
                    <tr key={a.id || `${a.created_at}:${a.owner_key}:${a.kind}`}>
                      <td>{fmtDate(a.created_at)}</td>
                      <td>{a.owner_type}</td>
                      <td>{a.owner_key}</td>
                      <td>{a.kind}</td>
                      <td>{a.detail || ''}</td>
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
