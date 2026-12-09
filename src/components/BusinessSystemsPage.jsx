import { useEffect, useState } from 'react'
import { BusinessTopBar } from './BusinessMenu'
import { loadSystemSwitches, isSystemOff } from '../lib/systemSwitches'

// Business Systems hub page — the first nav button and the default
// tab. Every system and add-on in one place, each row linking to its
// own ad page. Prices match the ad pages exactly (Restaurant $40,
// POS $50, Barber $20, Dealer $20, Employee $20, Bodyshop $20, Houses $20,
// Doctor $20, Holiday $20, Car Rental $20, Laundry $20, Gym $20,
// Simple Website $10, TV Gallery $2, Live Chat $3, Clean Link $5 — all per month,
// first month free). Extra Students is a Kids add-on: $1/month per
// extra student beyond the first 3 included in the $5/month Kids
// price — first month free on the bundle. No Add to cart here on purpose: each ad page
// has its own. Bundle tiers (2 plans 10% off, 3 plans 15% off, 4+
// plans 20% off) apply automatically in My Cart. "Learning Systems"
// below Add-ons mirrors the Kids ☰ submenu (KidsMenu.jsx): every
// Kids menu row except My Cart, with the same destinations and the
// same "More Subjects" branch opening in place.
const SYSTEMS = [
  { key: 'diner', name: 'Restaurant', price: 40, blurb: 'Your own ordering page — menu, live kitchen, and orders.', tab: 'restaurants', video: true },
  { key: 'pos', name: 'POS', price: 50, blurb: 'Your own register — stock, sales, and receipts.', tab: 'pos', video: true },
  { key: 'barbers', name: 'Barber', price: 20, blurb: 'Your own booking page — live queue and a stopwatch for every cut.', tab: 'barbers', video: true },
  { key: 'dealer', name: 'Dealer', price: 20, blurb: 'Your own dealer page — vehicles, test drives, and trade-ins.', tab: 'dealer', video: true },
  { key: 'employee', name: 'Employee', price: 20, blurb: 'Your own employee time page — log time and keep records.', tab: 'employee', video: true },
  { key: 'bodyshop', name: 'Bodyshop', price: 20, blurb: 'Your own bodyshop page — estimates, jobs, and loan cars.', tab: 'bodyshop', video: true },
  { key: 'houses', name: 'Houses', price: 20, blurb: 'Your own houses page — listings, photos, and a mortgage calculator.', tab: 'houses', video: true },
  { key: 'doctor', name: 'Doctor', price: 20, blurb: 'Your own clinic page — doctors, prices, and appointments.', tab: 'doctor', video: true },
  { key: 'holiday', name: 'Holiday', price: 20, blurb: 'Your own holiday rentals page — properties, dates, and bookings.', tab: 'holiday', video: true },
  { key: 'rentals', name: 'Car Rental', price: 20, blurb: 'Your own car rental page — cars, drivers, and bookings.', tab: 'rentals', video: true },
  { key: 'laundry', name: 'Laundry', price: 20, blurb: 'Your own laundry page — services, prices, and orders with pickup or delivery.', tab: 'laundry', video: true },
  { key: 'gym', name: 'Gym', price: 20, blurb: 'Your own gym page — memberships, classes, trainers, and check-ins.', tab: 'gym', video: true },
  { name: 'Simple Website', price: 10, blurb: 'Any website, built for you — your name, logo, services, and pictures.', tab: 'simple-barbershop' },
]

const ADDONS = [
  { name: 'Clean Link', price: 5, blurb: 'Your shop at a clean address — yently.com/your-name. Golden Link and Your Own Domain coming soon.', tab: 'clean-link' },
  { name: 'TV Gallery', price: 2, blurb: 'Your pictures on the big screen — slideshow and one-picture display.', tab: 'tv-gallery' },
  { name: 'Live Chat', price: 3, blurb: 'A chat bubble on your website — every message to your email.', tab: 'live-chat' },
  { name: 'Extra Students', price: 1, blurb: '$1/month per extra student — the first 3 are included in the $5/month Kids Bundle price.', href: '/extra-students' },
  { name: 'Direct Upload', price: 5, blurb: 'Your uploads go live straight away — no waiting for approval.', tab: 'direct-upload' },
  { name: 'Reports', price: 5, blurb: 'Your orders and bookings, counted and totalled — with dates, filters, print and PDF.', tab: 'reports' },
  { name: 'Remove Branding', price: 5, blurb: 'Take the "Powered by Yently" banners off the top and bottom of your page — your page, nothing about Yently.', tab: 'branding' },
]

// "Learning Systems" expander — the Kids submenu rows except My
// Cart, as a dropdown on the Systems page. Destinations match the
// Kids ☰ submenu exactly (KidsMenu.jsx): Yently Kids opens the hub,
// each subject opens its ad page.
const LEARNING_ROWS = [
  { label: 'Yently Kids', tab: 'kids-hub' },
  { label: 'Math', tab: 'kids-math' },
  { label: 'English', tab: 'kids-english' },
  { label: 'Arabic', tab: 'kids-arabic' },
]
const MORE_SUBJECTS = [
  { label: 'French', tab: 'kids-french' },
  { label: 'Spanish', tab: 'kids-spanish' },
  { label: 'Science', tab: 'kids-science' },
  { label: 'Geography', tab: 'kids-geography' },
  { label: 'Coding', tab: 'kids-coding' },
  { label: 'Reading', tab: 'kids-reading' },
]

function LearningSystems({ go }) {
  const [open, setOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  // A Kids subject switched Off in Admin disappears from this list too.
  const [switches, setSwitches] = useState(null)
  useEffect(() => { loadSystemSwitches().then(setSwitches) }, [])
  const visibleRows = LEARNING_ROWS.filter(r => !isSystemOff(switches, r.tab))
  const visibleMore = MORE_SUBJECTS.filter(r => !isSystemOff(switches, r.tab))
  const rowStyle = { display: 'block', width: '100%', background: 'white', color: '#111827', textAlign: 'left', padding: '12px 16px', borderRadius: 0, fontSize: '14.5px', fontWeight: 400, borderTop: '1px solid #f1f2f5' }
  const subRowStyle = { ...rowStyle, padding: '12px 16px 12px 32px' }
  return (
    <div className="hero-card" style={{ padding: 0, overflow: 'hidden' }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', background: 'white', color: '#111827', textAlign: 'left', padding: '20px 24px', borderRadius: 0, fontSize: 18, fontWeight: 700 }}
      >
        <span>🧒 Learning Systems</span>
        <span aria-hidden="true" style={{ fontSize: 16 }}>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div>
          {visibleRows.map(r => (
            <button key={r.tab} type="button" onClick={() => go && go(r.tab)} style={rowStyle}>{r.label}</button>
          ))}
          {visibleMore.length > 0 && (
            <button type="button" onClick={() => setMoreOpen(o => !o)} aria-expanded={moreOpen} style={rowStyle}>More Subjects {moreOpen ? '▾' : '▸'}</button>
          )}
          {moreOpen && visibleMore.map(r => (
            <button key={r.tab} type="button" onClick={() => go && go(r.tab)} style={subRowStyle}>{r.label}</button>
          ))}
        </div>
      )}
    </div>
  )
}

function SystemRow({ item, first, go }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: first ? 'none' : '1px solid #f1f2f5' }}>
      <div>
        <b>{item.name} — ${item.price}/month</b>
        <p style={{ margin: '4px 0 0' }}>{item.blurb}</p>
        {item.video && (
          <p style={{ margin: '6px 0 0' }}>
            <a href="#" onClick={(e) => { e.preventDefault(); if (go) go(item.tab) }} style={{ color: '#2563eb', fontWeight: 700, textDecoration: 'none' }}>▶ Watch the video — 2 min</a>
          </p>
        )}
      </div>
      {/* Extra Students is a real route (/extra-students), not a tab,
          so its row links straight there instead of calling go(). */}
      {item.href ? (
        <a href={item.href} style={{ flexShrink: 0, display: 'inline-block', background: '#2563eb', color: '#fff', padding: '12px 22px', borderRadius: 10, fontWeight: 700, textDecoration: 'none' }}>See it →</a>
      ) : (
        <button type="button" onClick={() => go && go(item.tab)} style={{ flexShrink: 0 }}>See it →</button>
      )}
    </div>
  )
}

export default function BusinessSystemsPage({ go }) {
  // A system switched Off in Admin disappears from this hub (Simple
  // Website has no switch — it is not a folder-app system).
  const [switches, setSwitches] = useState(null)
  useEffect(() => { loadSystemSwitches().then(setSwitches) }, [])
  const visibleSystems = SYSTEMS.filter(s => !s.key || !isSystemOff(switches, s.key))
  return (
    <div>
      <BusinessTopBar go={go} />
      <div className="hero-card" style={{ background: '#161d44', color: '#fff', textAlign: 'center' }}>
        <h2 style={{ color: '#fff' }}>🏢 Business Systems</h2>
        <p style={{ fontSize: 18, color: '#f5c542' }}>Everything your business runs on, in one place.</p>
        <p>We build it, host it, and keep it running — you just use it. First month free on every business system. No setup fee.</p>
      </div>

      <div className="hero-card">
        <h3>Systems</h3>
        {visibleSystems.map((s, i) => (
          <SystemRow key={s.tab} item={s} first={i === 0} go={go} />
        ))}
      </div>

      <div className="hero-card">
        <h3>Add-ons</h3>
        <p className="hint">Add one to any system — or get one on its own.</p>
        <h4 style={{ margin: '14px 0 6px' }}>🎥 What are Add-Ons? — 2 minutes</h4>
        <p className="hint" style={{ margin: '0 0 10px' }}>A quick video guide — the add-ons explained, with TV Gallery and the others as examples.</p>
        <video controls preload="metadata" poster="/videos/addons-guide-poster.jpg" src="/videos/addons-guide.mp4" style={{ width: '100%', maxWidth: 720, borderRadius: 10, background: '#000' }} />
        <p style={{ marginTop: 10 }}>Prefer to read it? <a href="/guides/addons-guide.pdf" target="_blank" rel="noreferrer" style={{ color: '#2563eb', fontWeight: 700 }}>Download the step-by-step guide (PDF)</a> — TV Gallery, Live Chat and Clean Link, explained.</p>
        {ADDONS.map((s, i) => (
          <SystemRow key={s.tab} item={s} first={i === 0} go={go} />
        ))}
      </div>

      <LearningSystems go={go} />

      <div className="hero-card">
        <h3>Yently Kids Systems</h3>
        <p style={{ margin: '4px 0 12px' }}>Learning that feels like play — all 9 subjects for $5/month or $50/year, first month free.</p>
        <button type="button" onClick={() => go && go('kids-hub')}>See Yently Kids →</button>
      </div>

      <div className="hero-card" style={{ textAlign: 'center' }}>
        <h3>Bundle &amp; save</h3>
        <p>2 systems 10% off, 3 systems 15% off, 4+ systems 20% off — your saving is applied automatically, no code needed.</p>
        <button onClick={() => go && go('business-cart')}>Go to My Cart</button>
      </div>
    </div>
  )
}
