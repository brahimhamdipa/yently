import { useEffect, useRef, useState } from 'react'
import { BusinessTopBar } from './BusinessMenu'
import { submitAndNotify } from '../lib/notify'

// Voice message recorder (optional): records with the device microphone
// and attaches the audio to the emailed request. Picks the first audio
// format the browser supports (Safari uses mp4, Chrome/Firefox webm).
function VoiceRecorder({ value, onChange }) {
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState('')
  const recRef = useRef(null)
  const streamRef = useRef(null)
  const chunksRef = useRef([])
  const startRef = useRef(0)
  const timerRef = useRef(null)

  useEffect(() => () => {
    clearInterval(timerRef.current)
    if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop())
    if (value?.url) URL.revokeObjectURL(value.url)
  }, [])

  const pickMime = () => {
    if (typeof MediaRecorder === 'undefined') return ''
    for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']) {
      if (MediaRecorder.isTypeSupported(m)) return m
    }
    return ''
  }

  const start = async () => {
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      chunksRef.current = []
      const mime = pickMime()
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      recRef.current = rec
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data) }
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop())
        const type = mime.split(';')[0] || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type })
        const secs = Math.max(1, Math.round((Date.now() - startRef.current) / 1000))
        if (blob.size > 10 * 1024 * 1024) {
          setError('That recording is too long — please keep it under a couple of minutes.')
          return
        }
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
        onChange({ blob, ext, seconds: secs, url: URL.createObjectURL(blob) })
      }
      startRef.current = Date.now()
      setSeconds(0)
      timerRef.current = setInterval(() => setSeconds(Math.round((Date.now() - startRef.current) / 1000)), 500)
      rec.start()
      setRecording(true)
    } catch (e) {
      setError('Microphone access was not allowed. You can still send your message as text.')
    }
  }

  const stop = () => {
    clearInterval(timerRef.current)
    setRecording(false)
    if (recRef.current && recRef.current.state !== 'inactive') recRef.current.stop()
  }

  const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

  return (
    <div className="voice-box">
      <label>Voice message <span className="hint">(optional)</span></label>
      {!value && !recording && (
        <>
          <button type="button" className="voice-btn" onClick={start}>🎤 Record a voice message</button>
          <p className="hint">Tap, allow microphone access, speak — your recording is sent with this form.</p>
        </>
      )}
      {recording && (
        <div className="voice-recording">
          <span className="rec-dot" /> Recording… {fmt(seconds)}
          <button type="button" className="voice-btn stop" onClick={stop}>⏹ Stop</button>
        </div>
      )}
      {value && !recording && (
        <div className="voice-done">
          <audio controls src={value.url} />
          <p className="hint">✓ Voice message recorded ({fmt(value.seconds)}). It will be sent with your request.</p>
          <button type="button" className="voice-btn plain" onClick={() => onChange(null)}>Remove voice message</button>
        </div>
      )}
      {error && <p className="hint">{error}</p>}
    </div>
  )
}

const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).split(',')[1])
  r.onerror = reject
  r.readAsDataURL(blob)
})

export default function ServicesPage({ go }) {
  const [form, setForm] = useState({ name: '', email: '', phone: '', company: '', companyUrl: '', language: '', message: '' })
  const [voice, setVoice] = useState(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  const handleSubmit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setStatus('Sending your request...')
    try {
      let attachment = null
      if (voice) {
        const content = await blobToBase64(voice.blob)
        attachment = { filename: `voice-message.${voice.ext}`, content }
      }
      const emailExtras = {}
      if (form.company.trim()) emailExtras.company_name = form.company.trim()
      if (form.companyUrl.trim()) emailExtras.company_url = form.companyUrl.trim()
      if (form.language.trim()) emailExtras.preferred_language = form.language.trim()
      if (voice) emailExtras.voice_message = `Yes — voice message attached (${voice.seconds}s)`
      await submitAndNotify({
        table: 'car_inquiries',
        data: { car_id: null, car_name: 'Services Request', name: form.name, email: form.email, phone: form.phone, message: form.message },
        subject: `Services request — ${form.name}`,
        emailExtras,
        attachment,
      })
      setStatus('✓ Sent! Thanks — our Custom Coding team will get back to you shortly.')
      setForm({ name: '', email: '', phone: '', company: '', companyUrl: '', language: '', message: '' })
      setVoice(null)
    } catch (err) {
      setStatus('Error: ' + err.message)
    }
    setBusy(false)
  }

  return (
    <div>
      <BusinessTopBar go={go} />
      <div className="hero-card" style={{ background: 'linear-gradient(160deg, #1d2658 0%, #161d44 55%, #10163a 100%)', color: '#fff', textAlign: 'center', padding: '40px 24px 34px' }}>
        <p style={{ margin: '0 0 10px', letterSpacing: 3, fontSize: 12, fontWeight: 700, color: '#f5c542' }}>CUSTOM CODING BY YENTLY</p>
        <h2 style={{ color: '#fff', fontSize: 30, lineHeight: 1.25, margin: '0 auto 14px', maxWidth: 640 }}>Software built around your business.<br />Not the other way around.</h2>
        <p style={{ fontSize: 19, fontWeight: 700, color: '#f5c542', margin: '0 0 14px' }}>Custom systems and software — projects start at $5,000.</p>
        <p style={{ maxWidth: 620, margin: '0 auto 20px', lineHeight: 1.65, color: '#e7eaf6' }}>
          When your business has outgrown spreadsheets, paper notebooks and off-the-shelf tools,
          we design and build the system your operation actually needs — bookings, orders, inventory,
          staff, customers, reports — shaped to the way you already work, and explained to you in plain words
          from the first message to launch day.
        </p>
        <p style={{ display: 'inline-block', margin: 0, padding: '10px 22px', borderRadius: 999, background: 'linear-gradient(180deg, #f5c542, #e0a81e)', color: '#161d44', fontWeight: 800, fontSize: 16 }}>
          Fixed-price projects · From $5,000
        </p>
        <p style={{ margin: '18px 0 0', fontSize: 13.5, color: '#aab3d9' }}>Everything you need, gently in one place</p>
      </div>

      <div className="form-card wide">
        <h3>A serious project, priced seriously</h3>
        <p style={{ lineHeight: 1.65 }}>
          We will say it plainly, so nobody wastes time: <b>custom projects at Yently start at $5,000.</b>
          That is the level at which we can give a project the design, building, testing and support it deserves —
          and the level at which the result is worth far more to your business than it costs.
        </p>
        <p style={{ lineHeight: 1.65 }}>
          There is no hourly meter running and no surprise bill at the end. Before any work begins,
          you receive a written proposal that says exactly what will be built, what it costs as one fixed price,
          and when it will be ready. If the number does not work for you, you walk away owing nothing.
          If it does, that number is the number — it only changes if you ask for something new, and then
          only after we quote it and you approve it.
        </p>
      </div>

      <div aria-hidden="true" style={{ height: 1, background: '#e5e7eb', margin: '36px 0 28px' }} />

      <div className="form-card wide">
        <h3>What we build</h3>
        <p style={{ lineHeight: 1.65 }}>If your team repeats it every day, it can probably be a system. The projects we take on look like these:</p>
        <ul className="steps">
          <li><b>Operations systems</b> — the daily work of your business in one place, instead of five apps and a notebook.</li>
          <li><b>Bookings and scheduling</b> — appointments, reservations, rentals, classes, with confirmations your customers receive automatically.</li>
          <li><b>Orders and inventory</b> — stock that updates itself, orders your team sees the moment they arrive.</li>
          <li><b>Staff and employee tools</b> — shifts, time tracking, tasks and records, each person seeing only what they should.</li>
          <li><b>Customer portals</b> — a private page where your customers book, order, follow their account, and stop calling you for updates.</li>
          <li><b>Dashboards and reports</b> — your numbers, clear and current, ready to print or save whenever you need them.</li>
          <li><b>Replacing the spreadsheet</b> — the file only one person understands becomes a system the whole team can use safely.</li>
          <li><b>Connecting your tools</b> — the software you already use, finally talking to each other instead of making you copy numbers between them.</li>
        </ul>
        <p style={{ lineHeight: 1.65 }}>
          Every system runs from one link, on any phone, tablet or computer — no app-store delays,
          nothing for your customers or your team to install.
        </p>
      </div>

      <div aria-hidden="true" style={{ height: 1, background: '#e5e7eb', margin: '36px 0 28px' }} />

      <div className="form-card wide">
        <h3>Who this is for — and who it is not for</h3>
        <p style={{ lineHeight: 1.65 }}>
          <b>This is for established businesses</b> with a real process to systemize: a team that loses hours
          every week to manual work, customers who should be booking and ordering online, records that must
          be accurate and safe. If a problem costs you money every month, a system built once — properly —
          pays for itself.
        </p>
        <p style={{ lineHeight: 1.65 }}>
          <b>It is not for small fixes or cheap websites.</b> We do not take on $200 websites, quick patches
          to someone else&apos;s code, or &quot;just a simple app&quot; projects. That is not a judgement —
          it is honesty about where our time creates value, and it protects your project from being squeezed
          between small jobs.
        </p>
        <p style={{ lineHeight: 1.65 }}>
          If what you need is smaller, you are still in the right place: our ready-made business systems —
          Restaurant, POS, Barber, Dealer and more — start from $20/month with the first month free,
          and one of them may already do exactly what you need.
        </p>
        <button type="button" onClick={() => go && go('business-hub')} style={{ alignSelf: 'flex-start', background: '#161d44', color: '#f5c542', fontWeight: 700, padding: '12px 20px', borderRadius: 10 }}>
          See the ready-made business systems
        </button>
      </div>

      <div aria-hidden="true" style={{ height: 1, background: '#e5e7eb', margin: '36px 0 28px' }} />

      <div className="form-card wide">
        <h3>🌍 You don&apos;t need technical words</h3>
        <p style={{ lineHeight: 1.65 }}>
          The biggest barrier between a business and good software is not money — it is language.
          Developers speak in jargon, owners nod along, and months later the result is not what anyone wanted.
          We removed that barrier.
        </p>
        <ul className="steps">
          <li><b>Explain it like you would to a person.</b> &quot;Customers call to book, my team writes it in a book, and half the time two people get the same hour&quot; — that sentence is a perfect brief. We ask the questions; translating your words into software is our job, not yours.</li>
          <li><b>Speak your own language.</b> Tell us what you need in the language you are comfortable in — write it, or simply record a voice message in the form below. We work with translators and reply in the language you choose.</li>
          <li><b>No jargon in meetings or proposals.</b> Every document we send you is written so a busy owner can read it once and understand it fully.</li>
          <li><b>You approve screens, not specifications.</b> As we build, you see the actual pages your team and customers will use, on your own phone. If a screen does not make sense to you, it does not ship.</li>
        </ul>
      </div>

      <div aria-hidden="true" style={{ height: 1, background: '#e5e7eb', margin: '36px 0 28px' }} />

      <div className="form-card wide">
        <h3>How it works</h3>
        <ol className="steps">
          <li><b>Tell us what you need.</b> Use the form at the bottom of this page. A few lines or a few pages, written or recorded — describe the problem the way you live it every day.</li>
          <li><b>Free discovery, in writing.</b> Tell us in plain language — by the form below, a voice message, email or WhatsApp message — about your business and what the system must do. We ask the questions in writing; you just answer as the expert on your own operation. If we are not the right fit, we will tell you honestly and for free. No live calls needed.</li>
          <li><b>Written proposal.</b> Exactly what will be built, screen by screen, as one fixed price starting from $5,000, with a timeline and payment milestones. No work begins, and no money is due, until you approve this document.</li>
          <li><b>Built in stages, approved by you.</b> We build in stages and show you working screens at each one. You tap through them on your phone, ask for changes while they are still easy, and approve each stage before we move on. No big reveal at the end, no surprises.</li>
          <li><b>Launch and training.</b> We put the system live, move your existing data in where needed, and train your team until using it feels ordinary. Your customers get one clean link; your team gets logins that protect what each person should — and should not — see.</li>
          <li><b>Support after launch.</b> Software is a living thing. After launch we stay available for fixes, questions and improvements. New features are quoted plainly before any work, at the same fixed-price honesty as the original project.</li>
        </ol>
      </div>

      <div aria-hidden="true" style={{ height: 1, background: '#e5e7eb', margin: '36px 0 28px' }} />

      <div className="form-card wide">
        <h3>Payments, ownership, and no lock-in</h3>
        <ul className="steps">
          <li><b>Milestone payments, never everything up front.</b> A typical project is 30% to start, 40% across the approved building stages, and the final 30% only when the system is live and your team is trained. You always hold the balance until you hold the result.</li>
          <li><b>Your data is yours.</b> Your customers, your records, your numbers — they belong to your business, can be exported, and are never held hostage.</li>
          <li><b>No lock-in.</b> Hosting, security and your domain are explained in plain words in the proposal, including what they cost each month. If you ever choose to leave, you leave with your data and our respect.</li>
          <li><b>Security is not an extra.</b> Owner logins, staff passwords, protected records and a secure connection are part of every build from day one — the same standard we hold our own systems to.</li>
          <li><b>Changes are quoted, not improvised.</b> After launch, every improvement gets a plain written quote first. You decide with the number in front of you, every time.</li>
        </ul>
      </div>

      <div aria-hidden="true" style={{ height: 1, background: '#e5e7eb', margin: '36px 0 28px' }} />

      <div className="form-card wide">
        <h3>Why Yently</h3>
        <p style={{ lineHeight: 1.65 }}>
          You do not have to imagine whether we can build a serious system — you can open ours.
          The Restaurant, POS, Barber, Dealer, Employee and Yently Kids systems on this site are our own work,
          designed, built and running today: menus and kitchen orders, barcode sales and stock, bookings with
          live queues, test drives and trade-ins, staff time tracking, and a nine-subject learning system
          for families. The same team that built those builds yours, to the same standard:
          one link, any phone, records protected, and an owner who stays in control through a Setup page
          they actually understand.
        </p>
        <p style={{ lineHeight: 1.65 }}>
          We are a business that sells systems to businesses. We know what a missed booking costs,
          what a wrong stock count does to a Saturday, and why your team must love using the thing
          or it will not be used at all. That is the thinking your project gets.
        </p>
      </div>

      <div aria-hidden="true" style={{ height: 1, background: '#e5e7eb', margin: '36px 0 28px' }} />

      <div className="form-card wide">
        <h3>Questions, answered plainly</h3>
        <p style={{ lineHeight: 1.65 }}><b>Why does it start at $5,000?</b><br />
          Because below that level, a custom system cannot be designed, built, tested and supported properly —
          and a half-built system costs a business more than none. The starting price is also a filter that
          protects you: your project will never wait behind small jobs.</p>
        <p style={{ lineHeight: 1.65 }}><b>What will my project actually cost?</b><br />
          It depends on what it must do, and you will know before you commit: the written proposal gives one
          fixed price. Simple, focused systems sit near the starting level; larger operations cost more.
          The discovery and the proposal are free either way.</p>
        <p style={{ lineHeight: 1.65 }}><b>How long does it take?</b><br />
          The proposal states the timeline in weeks, stage by stage, before you sign anything.
          You see working screens throughout — progress you can tap, not promises you must trust.</p>
        <p style={{ lineHeight: 1.65 }}><b>I am not technical. Is that a problem?</b><br />
          It is the normal case, and the reason this page exists. You explain your business in your words,
          in your language if you prefer; we handle every technical decision and explain each one back to you
          in plain language.</p>
        <p style={{ lineHeight: 1.65 }}><b>Who owns the system and the data?</b><br />
          Your business owns its data, always, with export available. Ownership and hosting terms for the
          system itself are written plainly in your proposal before work begins — no fine print, no lock-in.</p>
        <p style={{ lineHeight: 1.65 }}><b>What happens after launch?</b><br />
          Training for your team is included in the launch. After that, support and improvements are available
          whenever you need them, each quoted in writing first. Many clients simply run their system for years;
          others grow it stage by stage. Both are fine.</p>
        <p style={{ lineHeight: 1.65 }}><b>My budget is smaller than $5,000. Should I still write?</b><br />
          Please look at the ready-made business systems first — from $20/month, first month free, one of them
          may solve your problem this week. If none of them fits and your project will grow to the custom level,
          write to us and say so honestly; we would rather plan it properly with you than sell you something
          too small.</p>
      </div>

      <div aria-hidden="true" style={{ height: 1, background: '#e5e7eb', margin: '36px 0 28px' }} />

      <div className="form-card wide" style={{ background: '#161d44', color: '#fff', textAlign: 'center' }}>
        <h3 style={{ color: '#f5c542' }}>If your project is at this level, we should talk</h3>
        <p style={{ lineHeight: 1.65, color: '#e7eaf6', maxWidth: 600, margin: '0 auto' }}>
          Tell us what your business needs, in your own words and your own language.
          The discovery is free, the proposal is free, and the price — starting from $5,000 —
          is fixed in writing before any work begins.
        </p>
      </div>

      <div aria-hidden="true" style={{ height: 1, background: '#e5e7eb', margin: '36px 0 28px' }} />

      <form className="form-card wide" onSubmit={handleSubmit}>
        <h3>Tell us what you need</h3>
        <div className="row">
          <input required placeholder="Your name" value={form.name} onChange={set('name')} />
          <input required placeholder="Email" type="email" value={form.email} onChange={set('email')} />
        </div>
        <input required placeholder="Phone" value={form.phone} onChange={set('phone')} />
        <div className="row">
          <input placeholder="Company name (optional)" value={form.company} onChange={set('company')} />
          <input placeholder="Company URL (optional)" value={form.companyUrl} onChange={set('companyUrl')} />
        </div>
        <input placeholder="Preferred language (optional) — the language you'd like us to reply in" value={form.language} onChange={set('language')} />
        <VoiceRecorder value={voice} onChange={setVoice} />
        <textarea required className="big-message" placeholder="Your message — a few lines or a few pages, tell us everything" value={form.message} onChange={set('message')} />
        <button type="submit" disabled={busy}>Send request</button>
        {status && <p className="status">{status}</p>}
      </form>
    </div>
  )
}
