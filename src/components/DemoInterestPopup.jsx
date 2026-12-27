import { useState } from 'react'
import { submitCarInquiry } from './CarSection'
import { DEMO_SYSTEMS, requestDemoCopy } from '../lib/demoLead'

// Demo-interest popup for the Business Systems ad pages.
//
// Restaurant / POS / Barber / Dealer (private demo copies live since
// 2026-12-26): the form creates the visitor's own private demo copy
// (48h auto-delete) and a lead for Yently. Name + email required,
// phone + comment optional. The success view shows the private link
// and logins immediately; the same details are emailed to the
// visitor, and the lead is emailed to Yently.
//
// Every other system keeps the original flow: the inquiry lands in
// car_inquiries as "Demo Request — <system>" and emails the owner,
// exactly like a car inquiry, and no demo link is shown.
export default function DemoInterestPopup({ systemName, onClose }) {
  const isCopySystem = !!DEMO_SYSTEMS[systemName]
  const [form, setForm] = useState({
    name: '', email: '', phone: '',
    message: isCopySystem ? '' : `I'm interested in a demo of the ${systemName}.`,
  })
  const [status, setStatus] = useState('')
  const [sent, setSent] = useState(false)
  const [copy, setCopy] = useState(null)
  const [copied, setCopied] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setStatus(isCopySystem ? 'Creating your private demo...' : 'Sending...')
    try {
      if (isCopySystem) {
        const c = await requestDemoCopy({
          systemName, name: form.name, email: form.email,
          phone: form.phone, comment: form.message,
        })
        setCopy(c)
      } else {
        await submitCarInquiry({ carName: `Demo Request — ${systemName}`, ...form })
      }
      setSent(true)
      setStatus('')
    } catch (err) {
      setStatus('Error: ' + err.message)
    }
  }

  const copyText = async (label, text) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(label)
    } catch {
      setCopied('')
    }
  }

  const detailRow = (label, value) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid #eeeeee', textAlign: 'left' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, color: '#888' }}>{label}</div>
        <div style={{ fontSize: 15, fontWeight: 700, wordBreak: 'break-all' }}>{value}</div>
      </div>
      <button type="button" onClick={() => copyText(label, value)} style={{ flexShrink: 0 }}>
        {copied === label ? 'Copied ✓' : 'Copy'}
      </button>
    </div>
  )

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        {sent && copy ? (
          <div className="confirm">
            <h3>✓ Your private demo is ready!</h3>
            <p>Thanks {form.name.split(' ')[0] || 'there'} — this demo is yours alone. Change anything you like; nothing you change affects anyone else. <b>It deletes itself in 48 hours.</b> We also emailed these details to {form.email}.</p>
            {detailRow('Your private demo link', copy.url)}
            {detailRow('Setup username', copy.username)}
            {detailRow('Setup password', copy.password)}
            {detailRow('Employee password', copy.employee_password)}
            <p className="hint">Use the Setup username and password to edit your demo. The employee password is for staff sign-in.</p>
            <a href={copy.url} target="_blank" rel="noreferrer">
              <button type="button">Open my demo</button>
            </a>
            <button type="button" onClick={onClose}>Close</button>
          </div>
        ) : sent ? (
          <div className="confirm">
            <h3>✓ Sent!</h3>
            <p>Thanks {form.name.split(' ')[0] || 'there'} — your interest in the demo was sent. We'll be in touch shortly.</p>
            <button onClick={onClose}>Close</button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="modal-form">
            <h3>Interested in a demo — {systemName}</h3>
            {isCopySystem && (
              <p className="hint">Fill this in and your own private demo is created instantly — yours to change however you like, and it deletes itself in 48 hours.</p>
            )}
            <input required placeholder="Name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            <input required placeholder="Email" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
            <input placeholder={isCopySystem ? 'Tel (optional)' : 'Tel'} required={!isCopySystem} type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
            <textarea
              placeholder={isCopySystem ? 'What does your business need? (optional)' : 'Write us a message'}
              required={!isCopySystem}
              value={form.message}
              onChange={e => setForm({ ...form, message: e.target.value })}
            />
            {isCopySystem && <p className="hint">We'll only use this to send your demo.</p>}
            <button type="submit">{isCopySystem ? 'Create my private demo' : 'Submit'}</button>
            {status && <p className="hint">{status}</p>}
          </form>
        )}
      </div>
    </div>
  )
}
