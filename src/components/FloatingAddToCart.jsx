import { useBusinessCart } from '../lib/BusinessCartContext'

// Floating Add to cart pill for the Business Systems ad pages —
// fixed bottom-right, gold, always visible, so the visitor never
// has to scroll back to the Add to cart card. The site's "↑ Top"
// pill already sits bottom-left, so this one takes the right side
// and never clashes with it. If the plan is already in the cart
// it says so and goes to My Cart instead of adding it twice.
// The tiny tag above the pill carries the bundle offer (2 systems
// 10% off, 3 systems 15% off, 4+ systems 20% off — see
// bundleFor in BusinessCartContext) — small on purpose, so the
// pill itself stays clean. It sits at the left end of the pill so
// it never hides under the chat bubble bottom-right.
// extraKids (Kids pages only) is the number of students beyond the
// first 3: it is passed to addPlan and folded into the line price
// (+$1 each). price must already be the TOTAL price for the term
// (base + extras) for Kids Bundle lines, the plan price otherwise.
// term ('monthly' by default, 'yearly' for the bundle) only changes
// the pill's $/month vs $/year label — the add itself goes through
// onAdd when the page passes one (the Kids pages do, carrying the
// term), or the plain addPlan call otherwise.
// ready (default true) gates the pill for the add-ons that need to
// know which system they are for first (Clean Link, Direct Upload,
// Live Chat): while the system is not picked yet the pill is greyed
// out, tapping it does nothing, and notReadyHint says what is
// missing. onAdd (optional) replaces the plain addPlan call — the
// add-on pages pass one that saves the system meta first, so the
// order knows which page it is for. System pages pass neither and
// behave exactly as before.
export default function FloatingAddToCart({ planKey, name, price, extraKids = 0, go, ready = true, notReadyHint = '', onAdd = null, term = 'monthly' }) {
  const { hasPlan, addPlan } = useBusinessCart()
  const inCart = hasPlan(planKey)
  const disabled = !ready && !inCart
  return (
    <div style={{ position: 'fixed', right: 12, bottom: 12, zIndex: 55, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
      <span style={{ alignSelf: 'flex-start', fontSize: 11, fontWeight: 700, color: '#92400e', background: '#fef3c7', border: '1px solid #fde68a', borderRadius: 999, padding: '3px 9px' }}>Bundle &amp; save up to 20%</span>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return
          if (inCart) { if (go) go('business-cart'); return }
          if (onAdd) { onAdd(); return }
          addPlan(planKey, extraKids)
        }}
        aria-label={inCart ? `${name} — in your cart, go to My Cart` : `Add ${name} to cart — $${price}/${term === 'yearly' ? 'year' : 'month'}`}
        style={{ background: disabled ? '#d1d5db' : '#f5a623', color: '#fff', border: 'none', borderRadius: 999, padding: '12px 18px', fontWeight: 700, fontSize: 15, boxShadow: '0 4px 14px rgba(0,0,0,.25)', cursor: disabled ? 'not-allowed' : 'pointer' }}
      >
        {inCart ? '✓ In your cart' : `🛒 Add to cart — $${price}/${term === 'yearly' ? 'year' : 'month'}`}
      </button>
      {disabled && notReadyHint && (
        <span style={{ alignSelf: 'flex-end', maxWidth: 260, textAlign: 'right', fontSize: 11, fontWeight: 600, color: '#92400e', background: '#fef3c7', border: '1px solid #fde68a', borderRadius: 8, padding: '4px 8px' }}>{notReadyHint}</span>
      )}
    </div>
  )
}
