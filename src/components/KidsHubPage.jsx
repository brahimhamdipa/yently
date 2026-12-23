import { useEffect, useState } from 'react'
import { KidsTopBar } from './KidsMenu'
import { loadSystemSwitches, isSystemOff } from '../lib/systemSwitches'
import { useBusinessCart, KIDS_BUNDLE_PLAN_KEY, kidsBundleLinePrice } from '../lib/BusinessCartContext'
import KidsExtraStudents from './KidsExtraStudents'

// Yently Kids hub page — reached from Systems → Yently Kids Systems. Same
// shape as the Business Systems hub: every subject in one place,
// each row linking to its own ad page. The hub is the bundle home:
// ONE plan, $5/month or $50/year, covers all 9 subjects at once
// (first 3 kids included, +$1/month or +$10/year per extra kid,
// first month free) — the per-subject plans left sale with the
// bundle. The bundle counts as ONE plan toward the bundle tiers
// (2 plans 10% off, 3 plans 15% off, 4+ plans 20% off), same as one
// per-subject plan did before it.
const SUBJECTS = [
  { name: 'Math', blurb: 'Four games — adding, taking away, multiplying, and dividing — by level.', tab: 'kids-math' , video: true },
  { name: 'English', blurb: 'Spell it, pick the word, and what does it mean? — from your own word list.', tab: 'kids-english' , video: true },
  { name: 'Arabic', blurb: 'Letters, words, and numbers in Arabic — right-to-left, big and clear.', tab: 'kids-arabic' , video: true },
  { name: 'French', blurb: 'French words and meanings — spell them, pick them, know them.', tab: 'kids-french' , video: true },
  { name: 'Spanish', blurb: 'Spanish words and meanings — spell them, pick them, know them.', tab: 'kids-spanish' , video: true },
  { name: 'Science', blurb: 'Quizzes by topic — animals, space, the human body, and more.', tab: 'kids-science' , video: true },
  { name: 'Geography', blurb: 'Countries, capitals, and flags — a quiz that travels the world.', tab: 'kids-geography' , video: true },
  { name: 'Coding', blurb: 'Build a program from blocks and watch the robot run it.', tab: 'kids-coding' , video: true },
  { name: 'Reading', blurb: 'A bookshelf of your own — pick a book, read it, finish it.', tab: 'kids-reading' , video: true },
]

function SubjectRow({ item, first, go }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: first ? 'none' : '1px solid #f1f2f5' }}>
      <div>
        <b>{item.name}</b> <span className="hint">— included in the bundle</span>
        <p style={{ margin: '4px 0 0' }}>{item.blurb}</p>
        {item.video && (
          <a href="#" onClick={(e) => { e.preventDefault(); if (go) go(item.tab) }} style={{ color: '#2563eb', fontWeight: 700, textDecoration: 'none' }}>▶ Watch the video — about a minute</a>
        )}
      </div>
      <button type="button" onClick={() => go && go(item.tab)} style={{ flexShrink: 0 }}>See it →</button>
    </div>
  )
}

export default function KidsHubPage({ go }) {
  // A subject switched Off in Admin disappears from this hub (its ad
  // page shows "currently unavailable" instead).
  const [switches, setSwitches] = useState(null)
  useEffect(() => { loadSystemSwitches().then(setSwitches) }, [])
  const visibleSubjects = SUBJECTS.filter(s => !isSystemOff(switches, s.tab))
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
  return (
    <div>
      <KidsTopBar go={go} />
      <div style={{ margin: '0 0 12px' }}>
        <button type="button" className="link-btn" onClick={() => go && go('business-hub')}>← Back to Systems</button>
      </div>
      <div className="hero-card" style={{ background: '#161d44', color: '#fff', textAlign: 'center' }}>
        <h2 style={{ color: '#fff' }}>🧒 Yently Kids</h2>
        <p style={{ fontSize: 18, color: '#fff' }}>Learning that feels like play.</p>
        <p>Nine subjects, one login — we build it, host it, and keep it running. <b style={{ color: '#f5c542' }}>$5/month or $50/year for all 9 subjects</b> (first 3 kids included, +$1/month or +$10/year for each extra kid). First month free. Cancel free, any time. And we intend to never raise your price.</p>
      </div>

      <div className="hero-card">
        <h3>Subjects</h3>
        {visibleSubjects.map((s, i) => (
          <SubjectRow key={s.tab} item={s} first={i === 0} go={go} />
        ))}
      </div>

      <div className="hero-card" style={{ textAlign: 'center' }}>
        <h3>Yently Kids Bundle — all 9 subjects</h3>
        <p>One plan, one login for the whole family. The bundle counts as one plan toward the bundle tiers: 2 plans 10% off, 3 plans 15% off, 4+ plans 20% off — your saving is applied automatically, no code needed.</p>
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
    </div>
  )
}
