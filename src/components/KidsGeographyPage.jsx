import { useState } from 'react'
import { submitAndNotify } from '../lib/notify'
import { useBusinessCart, KIDS_BUNDLE_PLAN_KEY, kidsBundleLinePrice } from '../lib/BusinessCartContext'
import KidsExtraStudents from './KidsExtraStudents'
import { KidsTopBar } from './KidsMenu'
import FloatingAddToCart from './FloatingAddToCart'
import DemoInterestPopup from './DemoInterestPopup'

// Sales page for the Kids Geography page (reached from More ▾ → Yently
// Kids → Geography). One product only: a learning page for children, with
// a Play area for the kids, a Teacher area with every score, and a Setup
// the owner edits (draft → approval, like the other folder systems).
// $5/month or $50/year for all 9 subjects — first 3 students included, +$1/month or +$10/year for each extra student. First month free. No card payment is taken here — the
// request form emails the owner, who then creates the school page and
// its link by hand, and the Add to cart card puts a kids_bundle_order row
// in front of the owner the same way (shared Business cart,
// BusinessCartContext + kids_bundle_order table, same pattern as the
// other Business Systems pages). Nothing on this page promises instant
// signup. Connecting carts to the bank comes later.
export default function KidsGeographyPage({ go }) {
  const { cart, hasPlan, addPlan, updateExtraKids, updateBundleTerm } = useBusinessCart()
  const inCart = hasPlan(KIDS_BUNDLE_PLAN_KEY)
  const cartLine = cart.find(i => i.key === KIDS_BUNDLE_PLAN_KEY)
  const [extraKids, setExtraKids] = useState(0)
  const [term, setTerm] = useState(cartLine && cartLine.term === 'yearly' ? 'yearly' : 'monthly')
  const totalPrice = kidsBundleLinePrice(extraKids, term)
  const changeExtraKids = (n) => {
    const next = Math.max(0, Number(n) || 0)
    setExtraKids(next)
    if (inCart) updateExtraKids(KIDS_BUNDLE_PLAN_KEY, next)
  }
  const changeTerm = (next) => {
    setTerm(next)
    if (inCart) updateBundleTerm(KIDS_BUNDLE_PLAN_KEY, next)
  }
  const [form, setForm] = useState({ name: '', school: '', email: '', phone: '', message: '' })
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [demoOpen, setDemoOpen] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  const handleSubmit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setStatus('Sending your request...')
    try {
      await submitAndNotify({
        table: 'car_inquiries',
        data: { car_id: null, car_name: 'Kids Geography Request', name: form.name, email: form.email, phone: form.phone, message: form.message },
        subject: `Kids Geography request — ${form.name}`,
        emailExtras: { school_name: form.school.trim() },
      })
      setStatus('✓ Sent! Thanks — Yently will be in touch to set up your Kids Geography page.')
      setForm({ name: '', school: '', email: '', phone: '', message: '' })
    } catch (err) {
      setStatus('Error: ' + err.message)
    }
    setBusy(false)
  }

  return (
    <div>
      <KidsTopBar go={go} />
      <div className="hero-card" style={{ background: '#161d44', color: '#fff', textAlign: 'center' }}>
        <h2 style={{ color: '#fff' }}>🌍 A quiz that travels the world</h2>
        <p style={{ fontSize: 18, color: '#f5c542' }}>All 9 Kids subjects — $5/month or $50/year, first month free — countries, capitals, and flags, from your own list.</p>
        <p>Learning that feels like play — your children learn, you see every score.</p>
      </div>

      <div className="hero-card" style={{ textAlign: 'center' }}>
        <h3>🎥 Watch how it works — about a minute</h3>
        <p>See what you get, how to get it, and how to use it — a quick video guide for parents and teachers.</p>
        <video controls preload="metadata" poster="/videos/kids-geography-guide-poster.jpg" src="/videos/kids-geography-guide.mp4" style={{ width: '100%', maxWidth: 720, borderRadius: 10, background: '#000' }} />
        <p style={{ marginTop: 10 }} >Prefer to read it? <a href="/guides/kids-geography-guide.pdf" target="_blank" rel="noreferrer" style={{ color: '#2563eb', fontWeight: 700 }} >Download the step-by-step guide (PDF)</a> &mdash; from buying it to your children's first game.</p>
      </div>

      <div className="hero-card">
        <h3>What you get</h3>
        <ul>
          <li><b>Three games</b> — Capitals, Flags, and Continents — from your own country list.</li>
          <li><b>Flags as big pictures</b> — no downloads, the flags show right on the page.</li>
          <li><b>Two levels</b> — Easy for the famous countries, Hard for the whole world.</li>
          <li><b>Your countries, your list</b> — add countries in Setup with their capital, continent, and flag.</li>
          <li><b>See every score</b> — the Teacher area shows who played and how they did.</li>
          <li><b>Your own private link</b> — you'll get your own private link by email. Only people you share it with can open your school page.</li>
        </ul>
      </div>

      <div className="hero-card">
        <h3>How it works</h3>
        <ol className="steps">
          <li><b>Tell Yently you want it</b> — fill in the form below, or simply Add to cart.</li>
          <li><b>You get your link and login</b> — your own school page, plus the teacher login.</li>
          <li><b>Add your students in Setup, share the link, and the kids start playing</b> — scores appear in the Teacher area.</li>
        </ol>
      </div>

      <div className="hero-card">
        <h3>Simple, honest pricing</h3>
        <p><b>$5/month or $50/year for all 9 subjects — first 3 students included, +$1/month or +$10/year for each extra student. First month free.</b> Cancel free, any time. And we intend to never raise your price.</p>
        <p className="hint">Send your request below and Yently will be in touch to set up your Yently Kids Bundle.</p>
      </div>

      <div className="hero-card" style={{ textAlign: 'center' }}>
        <h3>Yently Kids Bundle — all 9 subjects</h3>
        <div style={{ display: 'inline-flex', gap: 8, margin: '10px 0' }}>
          <button type="button" onClick={() => changeTerm('monthly')} disabled={term === 'monthly'} style={{ fontWeight: term === 'monthly' ? 700 : 400, opacity: term === 'monthly' ? 1 : 0.7 }}>Monthly — $5/month</button>
          <button type="button" onClick={() => changeTerm('yearly')} disabled={term === 'yearly'} style={{ fontWeight: term === 'yearly' ? 700 : 400, opacity: term === 'yearly' ? 1 : 0.7 }}>Yearly — $50/year</button>
        </div>
        <KidsExtraStudents extraKids={extraKids} onChange={changeExtraKids} term={term} />
        {inCart ? (
          <div>
            <p>✓ In your cart — ${totalPrice}/{term === 'yearly' ? 'year' : 'month'}.</p>
            <button onClick={() => go && go('business-cart')}>Go to My Cart</button>
          </div>
        ) : (
          <button onClick={() => addPlan(KIDS_BUNDLE_PLAN_KEY, extraKids, '', { term })}>Add to cart — ${totalPrice}/{term === 'yearly' ? 'year' : 'month'}</button>
        )}
      </div>

      <div className="hero-card" style={{ textAlign: 'center' }}>
        <h3>Try the demo school</h3>
        <p>See the Kids Geography page working before you ask for one — tap below and we'll send you the demo link.</p>
        <button type="button" onClick={() => setDemoOpen(true)}>Interested in a demo?</button>
      </div>

      {demoOpen && <DemoInterestPopup systemName="Kids Geography page" onClose={() => setDemoOpen(false)} />}

      <form className="form-card wide" onSubmit={handleSubmit}>
        <h3>Get your Kids Geography page</h3>
        <div className="row">
          <input required placeholder="Your name" value={form.name} onChange={set('name')} />
          <input placeholder="School name (optional)" value={form.school} onChange={set('school')} />
        </div>
        <div className="row">
          <input required placeholder="Email" type="email" value={form.email} onChange={set('email')} />
          <input required placeholder="Phone" value={form.phone} onChange={set('phone')} />
        </div>
        <textarea className="big-message" placeholder="Tell us about your class (optional) — how many children, what ages, anything that helps" value={form.message} onChange={set('message')} />
        <button type="submit" disabled={busy}>Send request</button>
        {status && <p className="status">{status}</p>}
      </form>

      <FloatingAddToCart planKey={KIDS_BUNDLE_PLAN_KEY} name="Yently Kids Bundle" price={totalPrice} extraKids={extraKids} go={go} term={term} onAdd={() => addPlan(KIDS_BUNDLE_PLAN_KEY, extraKids, '', { term })} />
    </div>
  )
}
