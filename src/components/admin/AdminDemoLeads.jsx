import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabaseClient'
import { demoUrl } from '../../lib/demoLead'

// Admin → menu 5 → Demo Leads.
// Everyone who asked for a private demo copy from the website form:
// name, email, phone, what they wrote, which system, their demo link
// and when it expires. Newest first. Mark contacted as you follow up
// — the follow-up moment is before the 48h expiry. Passwords are not
// stored here; if a visitor loses theirs, the copy's passes are in
// All Passes under its slug (readable by design, like every shop).
const LABELS = { diner: 'Restaurant', pos: 'POS', barbers: 'Barber', dealer: 'Dealer', employee: 'Employee', bodyshop: 'Bodyshop', houses: 'Houses', doctor: 'Doctor', holiday: 'Holiday', rentals: 'Car Rental', laundry: 'Laundry', gym: 'Gym' }

export default function AdminDemoLeads() {
  const [leads, setLeads] = useState(null)
  const [msg, setMsg] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)

  const load = async () => {
    const { data, error } = await supabase
      .from('demo_leads')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) { setMsg('Error: ' + error.message); setLeads([]); return }
    setLeads(data || [])
  }

  useEffect(() => { load() }, [])

  const setStatus = async (lead, status) => {
    const { error } = await supabase.from('demo_leads').update({ status }).eq('id', lead.id)
    if (error) { setMsg('Error: ' + error.message); return }
    setLeads(leads.map(l => (l.id === lead.id ? { ...l, status } : l)))
  }

  const deleteLead = async (lead) => {
    if (confirmDeleteId !== lead.id) { setConfirmDeleteId(lead.id); return }
    const { error } = await supabase.from('demo_leads').delete().eq('id', lead.id)
    if (error) { setMsg('Error: ' + error.message); return }
    setConfirmDeleteId(null)
    setLeads(leads.filter(l => l.id !== lead.id))
    setMsg(`Lead deleted: ${lead.name} (${lead.email}). Their demo copy itself stays until it expires.`)
  }

  if (leads === null) return <div className="hero-card"><p>Loading demo leads...</p></div>

  const newCount = leads.filter(l => l.status === 'new').length

  return (
    <div>
      <div className="hero-card">
        <h2>Demo Leads</h2>
        <p>People who created a private demo from the website.{newCount > 0 ? ` ${newCount} new.` : ''} Follow up before their demo expires (48 hours after they asked).</p>
        {msg && <p className="status">{msg}</p>}
      </div>
      {leads.length === 0 && <div className="hero-card"><p>No demo leads yet.</p></div>}
      {leads.map(lead => {
        const expired = lead.expires_at && new Date(lead.expires_at) <= new Date()
        return (
          <div className="hero-card" key={lead.id} style={{ opacity: lead.status === 'contacted' ? 0.65 : 1 }}>
            <h3 style={{ marginBottom: 4 }}>
              {lead.name} — {LABELS[lead.system] || lead.system}
              {lead.status === 'new' && <span style={{ color: '#d60000' }}> • NEW</span>}
            </h3>
            <p style={{ margin: '2px 0' }}>
              <a href={`mailto:${lead.email}`}>{lead.email}</a>
              {lead.phone ? <> • <a href={`tel:${lead.phone}`}>{lead.phone}</a></> : null}
            </p>
            {lead.comment && <p style={{ margin: '6px 0' }}>“{lead.comment}”</p>}
            <p className="hint" style={{ margin: '2px 0' }}>
              Asked {new Date(lead.created_at).toLocaleString()} • Demo {expired ? 'expired' : 'expires'} {lead.expires_at ? new Date(lead.expires_at).toLocaleString() : ''}
            </p>
            <p style={{ margin: '6px 0' }}>
              <a href={demoUrl(lead.system, lead.demo_slug)} target="_blank" rel="noreferrer">Open their demo</a>
              <span className="hint"> ({lead.demo_slug})</span>
            </p>
            {lead.status === 'new' ? (
              <button type="button" onClick={() => setStatus(lead, 'contacted')}>Mark contacted</button>
            ) : (
              <button type="button" onClick={() => setStatus(lead, 'new')}>Mark new again</button>
            )}
            {' '}
            <button
              type="button"
              onClick={() => deleteLead(lead)}
              style={confirmDeleteId === lead.id ? { background: '#d60000', color: '#fff' } : undefined}
            >
              {confirmDeleteId === lead.id ? 'Tap again to delete this lead' : 'Delete'}
            </button>
            {confirmDeleteId === lead.id && (
              <span className="hint"> Deletes the lead only — their demo copy stays until it expires.</span>
            )}
          </div>
        )
      })}
    </div>
  )
}
