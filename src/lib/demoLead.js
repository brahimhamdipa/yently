import { supabase, NOTIFY_EMAIL } from './supabaseClient'

// Private-demo lead flow (approved 2026-12-26). The 12 Business
// Systems with private demo copies; every other system (the Kids
// subject pages) keeps the old interest flow. systemName values are
// the exact strings the ad pages pass to DemoInterestPopup today, so
// no ad page changes are needed. Keys are the owner_type / folder
// names (addonSystems.js), folders match the keys, and the query
// params are the ones each folder app reads its slug from
// (middleware.js PARAM_BY_SYSTEM). Order matches addonSystems.js.
export const DEMO_SYSTEMS = {
  'Restaurant ordering page': { key: 'diner', label: 'Restaurant', url: (slug) => `https://yently.com/diner/?r=${slug}` },
  'Point of sale page': { key: 'pos', label: 'POS', url: (slug) => `https://yently.com/pos/?s=${slug}` },
  'Barbershop booking page': { key: 'barbers', label: 'Barber', url: (slug) => `https://yently.com/barbers/?s=${slug}` },
  'Dealer website': { key: 'dealer', label: 'Dealer', url: (slug) => `https://yently.com/dealer/?d=${slug}` },
  'Employee time page': { key: 'employee', label: 'Employee', url: (slug) => `https://yently.com/employee/?e=${slug}` },
  'Bodyshop management': { key: 'bodyshop', label: 'Bodyshop', url: (slug) => `https://yently.com/bodyshop/?b=${slug}` },
  'Houses page': { key: 'houses', label: 'Houses', url: (slug) => `https://yently.com/houses/?h=${slug}` },
  'Doctor booking page': { key: 'doctor', label: 'Doctor', url: (slug) => `https://yently.com/doctor/?doc=${slug}` },
  'Holiday rentals page': { key: 'holiday', label: 'Holiday', url: (slug) => `https://yently.com/holiday/?hol=${slug}` },
  'Car rental page': { key: 'rentals', label: 'Car Rental', url: (slug) => `https://yently.com/rentals/?c=${slug}` },
  'Laundry page': { key: 'laundry', label: 'Laundry', url: (slug) => `https://yently.com/laundry/?l=${slug}` },
  'Gym page': { key: 'gym', label: 'Gym', url: (slug) => `https://yently.com/gym/?s=${slug}` },
}

export const demoUrl = (systemKey, slug) => {
  const sys = Object.values(DEMO_SYSTEMS).find(s => s.key === systemKey)
  return sys ? sys.url(slug) : ''
}

async function sendEmail(to, subject, record) {
  // Existing send-notification Edge Function: `to` is honoured, plain
  // layout renders every record field as a labelled row and linkifies
  // URLs. Best-effort: a failed email never blocks the demo (the
  // on-screen success view carries the same details). Until the
  // Jan 3 Resend domain fix, mail to anyone but the owner is rejected
  // by Resend — expected, and harmless here.
  try {
    await supabase.functions.invoke('send-notification', {
      body: { to, subject, table: 'demo_leads', record },
    })
  } catch (e) {
    console.warn('Demo email failed:', e.message)
  }
}

// Creates the private copy + lead row (request_demo_copy RPC), then
// emails the lead to Yently and the demo details to the visitor.
// Returns the copy details for the on-screen success view.
export async function requestDemoCopy({ systemName, name, email, phone, comment }) {
  const sys = DEMO_SYSTEMS[systemName]
  if (!sys) throw new Error('Demo copies are not available for this system yet.')
  const { data, error } = await supabase.rpc('request_demo_copy', {
    p_system: sys.key,
    p_name: name.trim(),
    p_email: email.trim(),
    p_phone: (phone || '').trim(),
    p_comment: (comment || '').trim(),
  })
  if (error) throw error
  const copy = { ...data, system: sys.key, label: sys.label, url: sys.url(data.slug) }
  const expiresText = new Date(copy.expires_at).toLocaleString()

  // Yently's lead email: who, what they need, which demo, when it
  // expires. No passwords — they are readable in Admin (All Passes /
  // Demo Leads slug) if the visitor loses them, and keeping them out
  // of this email means one less copy floating around.
  await sendEmail(NOTIFY_EMAIL, `New demo lead — ${sys.label} — ${name.trim()}`, {
    name: name.trim(),
    email: email.trim(),
    phone: (phone || '').trim(),
    system: sys.label,
    demo_link: copy.url,
    demo_slug: copy.slug,
    demo_expires: expiresText,
    message: (comment || '').trim() || '(no comment)',
  })

  // Visitor's copy: everything spelled out, exactly as on screen.
  await sendEmail(email.trim(), `Your private Yently ${sys.label} demo`, {
    name: name.trim(),
    email: email.trim(),
    your_private_demo_link: copy.url,
    setup_username: copy.username,
    setup_password: copy.password,
    employee_password: copy.employee_password,
    demo_expires: expiresText,
    message: 'This is your own private demo — change anything you like, nothing you change affects anyone else. It deletes itself in 48 hours. Use the Setup username and password to edit your demo, and the employee password for staff sign-in. Keep this email so you can find your demo again.',
  })

  return copy
}
