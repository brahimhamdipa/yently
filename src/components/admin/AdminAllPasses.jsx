import { Fragment, useEffect, useState } from 'react'

import { supabase } from '../../lib/supabaseClient'

import DraftView from './DraftView'

// All Passes: every login the admin has handed out, in one place —
// the link, the username, the password, who uses it, and the note.
// Grouped by area (Stores, Diner, POS, Dealer, Employee, Bodyshop,
// Yently Kids, Barbers, Websites, Chat, Clean Links), with a search box over everything.
// Each group header has a ▾ / ▸ toggle that collapses just that
// group (all groups start expanded), with Collapse all / Expand all
// in the toolbar at the top.
// Passwords show readable here BY DESIGN, like everywhere else in
// Admin — this page is owner-only, and the whole point of it is that
// the admin can see what he gave out.
//
// This page is the ONE place for passes — no need to open the pass's
// own table anywhere else:
//   - ADD: "Add a pass" at the top. Pick the system, fill in its
//     fields, Save. Every system's create rules mirror AdminStoreManage
//     exactly (slug rules, cross-checks, fresh live_data for new shops,
//     the storage folder for upload forms, the fAllowed row for
//     employee passes).
//   - EDIT (pencil on a row): username, password, shop name and note
//     become inputs (plus the team/employee password on shop rows).
//     Slugs, links and folders are never editable here. Save writes
//     the row back to its own table by id.
//   - DELETE (trash on a row): asks in-page first (never a browser
//     popup — those are ignored on the live site). Deleting a shop
//     removes the whole shop; deleting an upload form removes its
//     picture folder too.
//   - APPROVE DRAFT: only on the dynamic shop rows (Diner, POS,
//     Dealer, Employee, Bodyshop, Barbers, and the nine Yently Kids
//     subjects) and only while that shop's
//     draft is pending — one tap makes the draft live, through the
//     same approve RPC AdminStoreManage uses. Any other draft state
//     shows as small "Draft: ..." text instead of a button.
//
//   - KIDS LIMITS: the Yently Kids group has one more column, Kids:
//     the school's live student count and its kid limit (3 included
//     + paid extras). The number input changes paid_extra_kids on
//     the school's own shops row — a direct owner update, the same
//     write path as Save above (every kids shops table has an
//     "owner all" policy for the admin email, so no RPC is needed) —
//     EXCEPT on a bundle-family row, where it calls
//     set_kids_bundle_paid_extra: one admin edit writes the bundle
//     account AND mirrors to all 9 subject schools in a single
//     transaction, so the family limit (3 + paid extra) never
//     desyncs between the family row and its schools.
//     The student count comes from live_data.students, fetched in a
//     separate query so a table that has not gained the
//     paid_extra_kids column yet cannot break the whole Kids group.
//     A bundle family's students come from its own students column
//     (kids_bundle_accounts has no live_data).
//
// AUTOMATIC: the page reads the pass tables live on every load, so a
// new pass in any system below appears here on its own, the moment it
// is created. A completely NEW kind of pass (a new system with its own
// table) needs one small addition here: one more map in the `all`
// array below, one more entry in CREATE_SYSTEMS, and a group above
// if it is a new group. Clean links are the exception: they carry no
// username or password, so they are listed here read-only (delete
// only) and are created from Admin → Clean Link Orders, not from
// Add a pass.
const GROUPS = [
  { key: 'stores', title: 'Stores' },
  { key: 'diner', title: 'Diner' },
  { key: 'pos', title: 'POS' },
  { key: 'dealer', title: 'Dealer' },
  { key: 'employee', title: 'Employee' },
  { key: 'bodyshop', title: 'Bodyshop' },
  { key: 'houses', title: 'Houses' },
  { key: 'doctor', title: 'Doctor' },
  { key: 'holiday', title: 'Holiday' },
  { key: 'rentals', title: 'Car Rental' },
  { key: 'laundry', title: 'Laundry' },
  { key: 'gym', title: 'Gym' },
  { key: 'kids', title: 'Yently Kids' },
  { key: 'barbers', title: 'Barbers' },
  { key: 'websites', title: 'Websites' },
  { key: 'chat', title: 'Chat' },
  { key: 'cleanlinks', title: 'Clean Links' },
]

// The dynamic shop tables — the only rows that carry a draft and
// can be approved, and the only rows with a team/employee password.
// The nine Kids tables work exactly like the other six: a school has
// a slug, a login, a teacher password (epass) and a draft.
const SHOP_TABLES = ['diner_restaurants', 'barbershop_shops', 'pos_stores', 'dealer_shops', 'employee_shops', 'bodyshop_shops', 'houses_shops', 'doctor_shops', 'holiday_shops', 'rentals_shops', 'laundry_shops', 'gym_shops', 'kids_math_shops', 'kids_english_shops', 'kids_arabic_shops', 'kids_french_shops', 'kids_spanish_shops', 'kids_science_shops', 'kids_geography_shops', 'kids_coding_shops', 'kids_reading_shops']

// The nine Kids school tables, for the separate paid-extra-kids
// fetch in load().
const KIDS_SHOP_TABLES = ['kids_math_shops', 'kids_english_shops', 'kids_arabic_shops', 'kids_french_shops', 'kids_spanish_shops', 'kids_science_shops', 'kids_geography_shops', 'kids_coding_shops', 'kids_reading_shops']

// A bundle-family row links to each subject school's page through
// the KIDS_SUBJECTS map below (yently.com/kids-<subject>?s=<slug>)
// — the subject rows themselves stay visible below the family row
// in this group.

// A bundle-family row (kids_bundle_accounts): one row per family in
// the Kids group. It is NOT a shop row — no draft, no approve — but
// it shares the shop rows' edit inputs (family name, owner email,
// teacher password) and its Kids number writes through the bundle
// RPCs. Delete goes through the cascade RPC
// delete_kids_bundle_account (Phase 8): bundle account + 9 subject
// schools + owner email + clean links + switches, in one call.
const isBundleRow = (r) => r && r.table === 'kids_bundle_accounts'
const isShopOrBundleRow = (r) => SHOP_TABLES.includes(r.table) || isBundleRow(r)

// Shop table -> the system key the recovery mapping uses
// (shop_owner_emails.owner_type, same keys as the Live Chat and
// Direct Upload switches: 'diner', 'kids-arabic', ...).
const SHOP_OWNER_TYPE = {
  diner_restaurants: 'diner',
  barbershop_shops: 'barbers',
  pos_stores: 'pos',
  dealer_shops: 'dealer',
  employee_shops: 'employee',
  bodyshop_shops: 'bodyshop',
  houses_shops: 'houses',
  doctor_shops: 'doctor',
  holiday_shops: 'holiday',
  rentals_shops: 'rentals',
  laundry_shops: 'laundry',
  gym_shops: 'gym',
  kids_math_shops: 'kids-math',
  kids_english_shops: 'kids-english',
  kids_arabic_shops: 'kids-arabic',
  kids_french_shops: 'kids-french',
  kids_spanish_shops: 'kids-spanish',
  kids_science_shops: 'kids-science',
  kids_geography_shops: 'kids-geography',
  kids_coding_shops: 'kids-coding',
  kids_reading_shops: 'kids-reading',
  kids_bundle_accounts: 'kids-bundle',
}

// Demo shop slug per shop table — a new shop starts with its demo's
// content (menu, items, vehicles, words...). Diner, barber and rental
// slugs are irregular; kids derive from the subject.
const DEMO_SLUG = {
  diner_restaurants: 'demo-restaurant',
  barbershop_shops: 'demo-barber',
  pos_stores: 'demo-pos',
  dealer_shops: 'demo-dealer',
  employee_shops: 'demo-employee',
  bodyshop_shops: 'demo-bodyshop',
  houses_shops: 'demo-houses',
  doctor_shops: 'demo-doctor',
  holiday_shops: 'demo-holiday',
  rentals_shops: 'demo-rental',
  laundry_shops: 'demo-laundry',
  gym_shops: 'demo-gym',
  kids_math_shops: 'demo-math',
  kids_english_shops: 'demo-english',
  kids_arabic_shops: 'demo-arabic',
  kids_french_shops: 'demo-french',
  kids_spanish_shops: 'demo-spanish',
  kids_science_shops: 'demo-science',
  kids_geography_shops: 'demo-geography',
  kids_coding_shops: 'demo-coding',
  kids_reading_shops: 'demo-reading',
}

// Approve RPCs, copied exactly from AdminStoreManage: diner takes
// p_restaurant_id, POS takes p_store_id, the other four — and all
// nine Kids subjects — take p_shop_id.
const APPROVE_RPC = {
  diner_restaurants: { rpc: 'approve_diner_draft', param: 'p_restaurant_id' },
  barbershop_shops: { rpc: 'approve_barbershop_draft', param: 'p_shop_id' },
  pos_stores: { rpc: 'approve_pos_draft', param: 'p_store_id' },
  dealer_shops: { rpc: 'approve_dealer_draft', param: 'p_shop_id' },
  employee_shops: { rpc: 'approve_employee_draft', param: 'p_shop_id' },
  bodyshop_shops: { rpc: 'approve_bodyshop_draft', param: 'p_shop_id' },
  houses_shops: { rpc: 'approve_houses_draft', param: 'p_shop_id' },
  doctor_shops: { rpc: 'approve_doctor_draft', param: 'p_shop_id' },
  holiday_shops: { rpc: 'approve_holiday_draft', param: 'p_shop_id' },
  rentals_shops: { rpc: 'approve_rentals_draft', param: 'p_shop_id' },
  laundry_shops: { rpc: 'approve_laundry_draft', param: 'p_shop_id' },
  gym_shops: { rpc: 'approve_gym_draft', param: 'p_shop_id' },
  kids_math_shops: { rpc: 'approve_kids_math_draft', param: 'p_shop_id' },
  kids_english_shops: { rpc: 'approve_kids_english_draft', param: 'p_shop_id' },
  kids_arabic_shops: { rpc: 'approve_kids_arabic_draft', param: 'p_shop_id' },
  kids_french_shops: { rpc: 'approve_kids_french_draft', param: 'p_shop_id' },
  kids_spanish_shops: { rpc: 'approve_kids_spanish_draft', param: 'p_shop_id' },
  kids_science_shops: { rpc: 'approve_kids_science_draft', param: 'p_shop_id' },
  kids_geography_shops: { rpc: 'approve_kids_geography_draft', param: 'p_shop_id' },
  kids_coding_shops: { rpc: 'approve_kids_coding_draft', param: 'p_shop_id' },
  kids_reading_shops: { rpc: 'approve_kids_reading_draft', param: 'p_shop_id' },
}

// Yently Kids: nine subjects, one shop table each. The folder is the
// public/ folder the school's link uses: yently.com/kids-math?s=slug.
const KIDS_SUBJECTS = {
  math: { label: 'Math', folder: 'kids-math' },
  english: { label: 'English', folder: 'kids-english' },
  arabic: { label: 'Arabic', folder: 'kids-arabic' },
  french: { label: 'French', folder: 'kids-french' },
  spanish: { label: 'Spanish', folder: 'kids-spanish' },
  science: { label: 'Science', folder: 'kids-science' },
  geography: { label: 'Geography', folder: 'kids-geography' },
  coding: { label: 'Coding', folder: 'kids-coding' },
  reading: { label: 'Reading', folder: 'kids-reading' },
}
const kidsOf = (table) => {
  const m = /^kids_(.+)_shops$/.exec(table || '')
  return m ? m[1] : null
}

// Every system a pass can be added to, in the page's group order.
const CREATE_SYSTEMS = [
  { value: 'providersForm', group: 'Stores', label: 'Store pass' },
  { value: 'diner_restaurants', group: 'Diner', label: 'Diner restaurant' },
  { value: 'pos_stores', group: 'POS', label: 'POS store' },
  { value: 'dealer_shops', group: 'Dealer', label: 'Dealer' },
  { value: 'employee_shops', group: 'Employee', label: 'Employee team' },
  { value: 'bodyshop_shops', group: 'Bodyshop', label: 'Bodyshop' },
  { value: 'houses_shops', group: 'Houses', label: 'Houses agency' },
  { value: 'doctor_shops', group: 'Doctor', label: 'Doctor clinic' },
  { value: 'holiday_shops', group: 'Holiday', label: 'Holiday rentals' },
  { value: 'rentals_shops', group: 'Car Rental', label: 'Car rental' },
  { value: 'laundry_shops', group: 'Laundry', label: 'Laundry' },
  { value: 'gym_shops', group: 'Gym', label: 'Gym' },
  { value: 'kids_bundle_accounts', group: 'Yently Kids', label: 'Kids Bundle family (all 9 subjects)' },
  { value: 'kids_math_shops', group: 'Yently Kids', label: 'Kids Math school' },
  { value: 'kids_english_shops', group: 'Yently Kids', label: 'Kids English school' },
  { value: 'kids_arabic_shops', group: 'Yently Kids', label: 'Kids Arabic school' },
  { value: 'kids_french_shops', group: 'Yently Kids', label: 'Kids French school' },
  { value: 'kids_spanish_shops', group: 'Yently Kids', label: 'Kids Spanish school' },
  { value: 'kids_science_shops', group: 'Yently Kids', label: 'Kids Science school' },
  { value: 'kids_geography_shops', group: 'Yently Kids', label: 'Kids Geography school' },
  { value: 'kids_coding_shops', group: 'Yently Kids', label: 'Kids Coding school' },
  { value: 'kids_reading_shops', group: 'Yently Kids', label: 'Kids Reading school' },
  { value: 'barbershop_shops', group: 'Barbers', label: 'Barbershop' },
  { value: 'barber_intake_forms', group: 'Websites', label: 'Barber intake form' },
  { value: 'upload_forms', group: 'Websites', label: 'Picture upload form' },
  { value: 'folder_passes', group: 'Websites', label: 'Folder pass' },
  { value: 'fPasses', group: 'Chat', label: 'Employee pass' },
]

const slugify = (s) => (s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

// Folder-pass rule, copied from AdminFolderPasses.
const FOLDER_RULE = /^[a-z0-9][a-z0-9-]*$/

const blankCreate = (system) => {
  if (system === 'kids_bundle_accounts') return { slug: '', name: '', u: '', p: '', epass: '', students: '', paidExtra: '', ownerEmail: '' }
  if (system === 'providersForm') return { provider_id: '', f: '', u: '', p: '', comment: '' }
  if (system === 'fPasses') return { employee_id: '', formName: '', u: '', p: '', note: '', chat: true }
  if (system === 'barber_intake_forms') return { f: '', u: '', p: '', note: '' }
  if (system === 'upload_forms') return { f: '', u: '', p: '', folder: '', note: '' }
  if (system === 'folder_passes') return { folder: '', username: '', password: '', note: '' }
  return { slug: '', name: '', u: '', p: '', epass: '', note: '', ownerEmail: '' }
}

// The fresh live_data AdminStoreManage sets when a shop is created.
// Diner and Barbershop are not here on purpose: their live_data column
// default already supplies the demo menu / demo services, and Manage
// sets nothing for them on create either.
const liveDataDefault = (table, name) => {
  if (table === 'pos_stores') return { name, taxRate: 0.08, address: '', phone: '', receiptMessage: 'Thank you for shopping with us!' }
  if (table === 'dealer_shops') return { name, address: '', phone: '', hours: '', about: '' }
  if (table === 'employee_shops') return { name, address: '', phone: '', hours: '', about: '', jobs: [] }
  if (table === 'bodyshop_shops') return { name, address: '', phone: '', hours: '', about: '' }
  if (table === 'houses_shops') return { name, address: '', phone: '', hours: '', about: '' }
  if (table === 'doctor_shops') return { name, address: '', phone: '', hours: '', about: '' }
  if (table === 'holiday_shops') return { name, address: '', phone: '', hours: '', about: '' }
  if (table === 'rentals_shops') return { name, address: '', phone: '', hours: '', about: '' }
  if (table === 'laundry_shops') return { name, address: '', phone: '', hours: '', about: '' }
  if (table === 'gym_shops') return { name, address: '', phone: '', hours: '', about: '' }
  return null
}

export default function AdminAllPasses() {
  const [rows, setRows] = useState(null)
  const [failed, setFailed] = useState([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('')
  const [storeList, setStoreList] = useState([])
  const [employeeList, setEmployeeList] = useState([])
  const [takenProviderIds, setTakenProviderIds] = useState([])

  // Edit state: which row is being edited, and its draft values.
  const [editingKey, setEditingKey] = useState(null)
  const [edit, setEdit] = useState({ user: '', pass: '', epass: '', schoolPass: '', customer: '', note: '', ownerEmail: '' })
  const [editError, setEditError] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  // Delete state: the row waiting for its in-page confirmation.
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)

  // Approve state: which row's draft is being approved right now.
  const [approving, setApproving] = useState(null)

  // Draft view state: which pending row's draft is open, the fetched
  // draft + live data per row, and per-row load errors. The draft is
  // fetched on first View tap only — the pass rows above do not carry
  // draft_data, so there is nothing to show until then.
  const [viewKey, setViewKey] = useState(null)
  const [viewData, setViewData] = useState({})
  const [viewError, setViewError] = useState({})
  const [viewLoading, setViewLoading] = useState(null)

  // Paid extra kids (Yently Kids only): per-row draft number, which
  // row is saving, and per-row errors.
  const [extraEdits, setExtraEdits] = useState({})
  const [savingExtra, setSavingExtra] = useState(null)
  const [extraErrors, setExtraErrors] = useState({})

  // Collapsed groups: per-group, default EXPANDED — an empty set
  // means every group shows its rows on first open. ▾ = open,
  // ▸ = collapsed. Collapse all / Expand all set or clear the set.
  const [collapsed, setCollapsed] = useState({})
  const toggleGroup = (key) => setCollapsed(prev => ({ ...prev, [key]: !prev[key] }))
  const collapseAllGroups = () => setCollapsed(Object.fromEntries(GROUPS.map(g => [g.key, true])))
  const expandAllGroups = () => setCollapsed({})

  // Create state: the "Add a pass" form.
  const [showCreate, setShowCreate] = useState(false)
  const [createSystem, setCreateSystem] = useState('')
  const [create, setCreate] = useState(blankCreate(''))
  const [createError, setCreateError] = useState('')
  const [creating, setCreating] = useState(false)

  // Change admin password: lives here at the bottom of All Passes,
  // not at the top of every admin page.
  const [newPassword, setNewPassword] = useState('')
  const [pwMsg, setPwMsg] = useState('')

  const load = async (silent) => {
    if (!silent) setLoading(true)
    const failedGroups = []
    const grab = async (key, q) => {
      const { data, error } = await q
      if (error) { failedGroups.push(key); return [] }
      return data || []
    }
    const [providers, formRows, employees, passRows, intakeRows, dinerRows, shopRows, uploadRows, folderRows, posRows, dealerRows, employeeRows, bodyshopRows, housesRows, doctorRows, holidayRows, rentalsRows, laundryRows, gymRows, kidsMathRows, kidsEnglishRows, kidsArabicRows, kidsFrenchRows, kidsSpanishRows, kidsScienceRows, kidsGeographyRows, kidsCodingRows, kidsReadingRows, kidsBundleRows, cleanLinkRows, ownerEmailRows] = await Promise.all([
      grab('stores', supabase.from('store_providers').select('id, name')),
      grab('stores', supabase.from('providersForm').select('id, provider_id, f, u, p, comment').order('f')),
      grab('chat', supabase.from('employees').select('id, firstName, lastName')),
      grab('chat', supabase.from('fPasses').select('id, employee_id, formName, u, p, note').order('formName')),
      grab('websites', supabase.from('barber_intake_forms').select('id, f, u, p, note').order('f')),
      grab('diner', supabase.from('diner_restaurants').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('barbers', supabase.from('barbershop_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('websites', supabase.from('upload_forms').select('id, f, u, p, folder, note').order('f')),
      grab('websites', supabase.from('folder_passes').select('id, folder, username, password, note').order('folder')),
      grab('pos', supabase.from('pos_stores').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('dealer', supabase.from('dealer_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('employee', supabase.from('employee_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('bodyshop', supabase.from('bodyshop_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('houses', supabase.from('houses_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('doctor', supabase.from('doctor_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('holiday', supabase.from('holiday_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('rentals', supabase.from('rentals_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('laundry', supabase.from('laundry_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('gym', supabase.from('gym_shops').select('id, slug, name, u, p, epass, note, draft_status').order('name')),
      grab('kids', supabase.from('kids_math_shops').select('id, slug, name, u, p, epass, school_pass, note, draft_status').order('name')),
      grab('kids', supabase.from('kids_english_shops').select('id, slug, name, u, p, epass, school_pass, note, draft_status').order('name')),
      grab('kids', supabase.from('kids_arabic_shops').select('id, slug, name, u, p, epass, school_pass, note, draft_status').order('name')),
      grab('kids', supabase.from('kids_french_shops').select('id, slug, name, u, p, epass, school_pass, note, draft_status').order('name')),
      grab('kids', supabase.from('kids_spanish_shops').select('id, slug, name, u, p, epass, school_pass, note, draft_status').order('name')),
      grab('kids', supabase.from('kids_science_shops').select('id, slug, name, u, p, epass, school_pass, note, draft_status').order('name')),
      grab('kids', supabase.from('kids_geography_shops').select('id, slug, name, u, p, epass, school_pass, note, draft_status').order('name')),
      grab('kids', supabase.from('kids_coding_shops').select('id, slug, name, u, p, epass, school_pass, note, draft_status').order('name')),
      grab('kids', supabase.from('kids_reading_shops').select('id, slug, name, u, p, epass, school_pass, note, draft_status').order('name')),
      // The bundle account has no note and no draft_status column —
      // only columns that exist are selected (a bad select here
      // would silently drop the whole family row: grab returns []).
      grab('kids', supabase.from('kids_bundle_accounts').select('id, slug, name, u, p, epass, school_pass').order('name')),
      grab('cleanlinks', supabase.from('clean_links').select('id, slug, system, shop_slug').order('slug')),
      grab('owneremails', supabase.from('shop_owner_emails').select('owner_type, owner_key, owner_email')),
    ])
    // Paid extra kids, fetched apart from the pass rows: if a school
    // table has not gained paid_extra_kids yet, that fetch fails and
    // the Kids column says so — the pass rows above still load.
    const kidsInfo = {}
    // The bundle accounts table carries students as a top-level JSON
    // column (it has no live_data) — the same loop counts it, keyed
    // 'kids_bundle_accounts:<id>' like the rest.
    const extras = await Promise.all([...KIDS_SHOP_TABLES, 'kids_bundle_accounts'].map(async (t) => {
      const cols = t === 'kids_bundle_accounts' ? 'id, students, paid_extra_kids' : 'id, live_data, paid_extra_kids'
      const { data, error } = await supabase.from(t).select(cols)
      if (error) return { table: t, rows: null }
      return { table: t, rows: data || [] }
    }))
    for (const { table, rows } of extras) {
      if (!rows) continue
      for (const r of rows) {
        const list = Array.isArray(r.students) ? r.students : (r.live_data && r.live_data.students)
        const students = Array.isArray(list) ? list.length : 0
        kidsInfo[table + ':' + r.id] = { students, paidExtra: Number(r.paid_extra_kids) || 0 }
      }
    }
    // Owner emails for the shops (Pass Recovery linkage): which
    // customer email each shop belongs to. A missing table or no
    // rows just means nothing is linked yet — the page works
    // without it, and the row shows "not linked".
    const ownerEmailByKey = {}
    for (const r of ownerEmailRows || []) {
      if (r.owner_type && r.owner_key) ownerEmailByKey[r.owner_type + '|' + r.owner_key] = r.owner_email || ''
    }
    setStoreList(providers)
    setEmployeeList(employees)
    setTakenProviderIds(formRows.map(r => r.provider_id))
    const providerName = (id) => providers.find(p => p.id === id)?.name || '—'
    const employeeName = (id) => {
      const e = employees.find(x => x.id === id)
      return e ? `${e.firstName} ${e.lastName || ''}`.trim() : '—'
    }
    const shopRow = (prefix, group, kind, table, linkPrefix, r) => ({
      key: prefix + '-' + r.id, group, kind,
      table, id: r.id,
      link: linkPrefix + r.slug, linkText: 'yently.com' + linkPrefix + r.slug,
      user: r.u, pass: r.p, epass: r.epass || '', schoolPass: r.school_pass || '', passExtra: (group === 'kids' ? [r.epass ? 'Teacher: ' + r.epass : '', r.school_pass ? 'School: ' + r.school_pass : ''].filter(Boolean).join(' · ') : (r.epass ? 'Team: ' + r.epass : '')),
      customer: r.name || '—', note: r.note || '', draftStatus: r.draft_status || 'editing',
      // Pass Recovery linkage: the system key + slug the mapping
      // uses, and the owner's email ('' when not linked yet).
      ownerType: SHOP_OWNER_TYPE[table] || '', ownerKey: r.slug || '', ownerEmail: ownerEmailByKey[(SHOP_OWNER_TYPE[table] || '') + '|' + (r.slug || '')] || '',
      // Kids only: { students, paidExtra } from the extras fetch
      // above; null on every other group, and null for a Kids school
      // whose table has not gained paid_extra_kids yet.
      kids: kidsInfo[table + ':' + r.id] || null,
    })
    const all = [
      ...formRows.map(r => ({
        key: 'store-' + r.id, group: 'stores', kind: 'Store pass',
        table: 'providersForm', id: r.id,
        link: '/' + r.f, linkText: 'yently.com/' + r.f,
        user: r.u, pass: r.p, passExtra: '', customer: providerName(r.provider_id), note: r.comment || '',
      })),
      ...dinerRows.map(r => shopRow('diner', 'diner', 'Diner pass', 'diner_restaurants', '/diner?r=', r)),
      ...posRows.map(r => shopRow('pos', 'pos', 'POS pass', 'pos_stores', '/pos?s=', r)),
      ...dealerRows.map(r => shopRow('dealer', 'dealer', 'Dealer pass', 'dealer_shops', '/dealer?d=', r)),
      ...employeeRows.map(r => shopRow('employee', 'employee', 'Employee pass', 'employee_shops', '/employee?e=', r)),
      ...bodyshopRows.map(r => shopRow('bodyshop', 'bodyshop', 'Bodyshop pass', 'bodyshop_shops', '/bodyshop?b=', r)),
      ...housesRows.map(r => shopRow('houses', 'houses', 'Houses pass', 'houses_shops', '/houses?h=', r)),
      ...doctorRows.map(r => shopRow('doctor', 'doctor', 'Doctor pass', 'doctor_shops', '/doctor?doc=', r)),
      ...holidayRows.map(r => shopRow('holiday', 'holiday', 'Holiday pass', 'holiday_shops', '/holiday?hol=', r)),
      ...rentalsRows.map(r => shopRow('rentals', 'rentals', 'Car Rental pass', 'rentals_shops', '/rentals?c=', r)),
      ...laundryRows.map(r => shopRow('laundry', 'laundry', 'Laundry pass', 'laundry_shops', '/laundry?l=', r)),
      ...gymRows.map(r => shopRow('gym', 'gym', 'Gym pass', 'gym_shops', '/gym?s=', r)),
      // One row per bundle family, FIRST in the Kids group — its
      // family login opens all 9 subjects, and its Kids number sets
      // the limit for all 9 schools at once (set_kids_bundle_paid_extra).
      ...kidsBundleRows.map(r => shopRow('kids-bundle', 'kids', 'Kids Bundle pass', 'kids_bundle_accounts', '/kids?s=', r)),
      ...kidsMathRows.map(r => shopRow('kids-math', 'kids', 'Kids Math pass', 'kids_math_shops', '/kids-math?s=', r)),
      ...kidsEnglishRows.map(r => shopRow('kids-english', 'kids', 'Kids English pass', 'kids_english_shops', '/kids-english?s=', r)),
      ...kidsArabicRows.map(r => shopRow('kids-arabic', 'kids', 'Kids Arabic pass', 'kids_arabic_shops', '/kids-arabic?s=', r)),
      ...kidsFrenchRows.map(r => shopRow('kids-french', 'kids', 'Kids French pass', 'kids_french_shops', '/kids-french?s=', r)),
      ...kidsSpanishRows.map(r => shopRow('kids-spanish', 'kids', 'Kids Spanish pass', 'kids_spanish_shops', '/kids-spanish?s=', r)),
      ...kidsScienceRows.map(r => shopRow('kids-science', 'kids', 'Kids Science pass', 'kids_science_shops', '/kids-science?s=', r)),
      ...kidsGeographyRows.map(r => shopRow('kids-geography', 'kids', 'Kids Geography pass', 'kids_geography_shops', '/kids-geography?s=', r)),
      ...kidsCodingRows.map(r => shopRow('kids-coding', 'kids', 'Kids Coding pass', 'kids_coding_shops', '/kids-coding?s=', r)),
      ...kidsReadingRows.map(r => shopRow('kids-reading', 'kids', 'Kids Reading pass', 'kids_reading_shops', '/kids-reading?s=', r)),
      ...shopRows.map(r => shopRow('barber', 'barbers', 'Barber pass', 'barbershop_shops', '/barbers?s=', r)),
      ...intakeRows.map(r => ({
        key: 'intake-' + r.id, group: 'websites', kind: 'Intake form',
        table: 'barber_intake_forms', id: r.id,
        link: '/barber-intake', linkText: 'yently.com/barber-intake (' + r.f + ')',
        user: r.u, pass: r.p, passExtra: '', customer: '—', note: r.note || '',
      })),
      ...uploadRows.map(r => ({
        key: 'upload-' + r.id, group: 'websites', kind: 'Upload form',
        table: 'upload_forms', id: r.id,
        link: '/' + r.f, linkText: 'yently.com/' + r.f,
        user: r.u, pass: r.p, passExtra: 'Folder: ' + r.folder, folder: r.folder, customer: '—', note: r.note || '',
      })),
      ...folderRows.map(r => ({
        key: 'folder-' + r.id, group: 'websites', kind: 'Folder pass',
        table: 'folder_passes', id: r.id,
        link: '/' + r.folder, linkText: 'yently.com/' + r.folder,
        user: r.username, pass: r.password, passExtra: '', customer: '—', note: r.note || '',
      })),
      ...passRows.map(r => ({
        key: 'emp-' + r.id, group: 'chat', kind: 'Employee pass',
        table: 'fPasses', id: r.id,
        link: '/' + r.formName, linkText: 'yently.com/' + r.formName,
        user: r.u, pass: r.p, passExtra: '', customer: employeeName(r.employee_id), note: r.note || '',
      })),
      // Clean links have no login — the link itself is the thing.
      // Customer shows where the link points (system — shop slug).
      // Read-only here: no edit (nothing to edit), delete only.
      ...cleanLinkRows.map(r => ({
        key: 'cleanlink-' + r.id, group: 'cleanlinks', kind: 'Clean Link',
        table: 'clean_links', id: r.id,
        link: '/' + r.slug, linkText: 'yently.com/' + r.slug,
        user: '—', pass: '—', passExtra: '', customer: (r.system || '') + ' — ' + (r.shop_slug || ''), note: '',
      })),
    ]
    setRows(all)
    setFailed(failedGroups)
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  // ----- Edit -----

  const startEdit = (r) => {
    setEditingKey(r.key)
    setEdit({ user: r.user || '', pass: r.pass || '', epass: r.epass || '', schoolPass: r.schoolPass || '', customer: r.customer === '—' ? '' : (r.customer || ''), note: r.note || '', ownerEmail: r.ownerEmail || '' })
    setEditError('')
  }

  const cancelEdit = () => {
    setEditingKey(null)
    setEditError('')
  }

  // Save writes the edited fields back to the row's own table, by id —
  // the same update AdminStoreManage does. Slugs, links and folders are
  // never edited here, so none of Manage's slug cross-checks apply.
  const saveEdit = async (r) => {
    if (!edit.user.trim() || !edit.pass) { setEditError('Username and password are both required.'); return }
    let fields
    if (r.table === 'providersForm') {
      // Manage also stamps updated_at on a provider-form update.
      fields = { u: edit.user.trim(), p: edit.pass, comment: edit.note, updated_at: new Date().toISOString() }
    } else if (isBundleRow(r)) {
      if (!edit.customer.trim()) { setEditError('The family name is required.'); return }
      // No direct write: the bundle account has no note column, and
      // its name + login are mirrored to all 9 subject schools by
      // RPC inside the try below. fields stays null to skip the
      // direct update.
      fields = null
    } else if (SHOP_TABLES.includes(r.table)) {
      if (!edit.customer.trim()) { setEditError('The shop name is required.'); return }
      fields = { u: edit.user.trim(), p: edit.pass, epass: edit.epass || '', name: edit.customer.trim(), note: edit.note, ...(KIDS_SHOP_TABLES.includes(r.table) ? { school_pass: edit.schoolPass || '' } : {}) }
    } else if (r.table === 'folder_passes') {
      fields = { username: edit.user.trim(), password: edit.pass, note: edit.note }
    } else {
      // fPasses, barber_intake_forms, upload_forms
      fields = { u: edit.user.trim(), p: edit.pass, note: edit.note }
    }
    setSavingEdit(true)
    try {
      if (isBundleRow(r)) {
        // Credentials go through set_kids_bundle_login so all 10
        // rows (bundle + 9 subject schools) stay in step — a direct
        // write here would desync the schools. The name goes through
        // set_kids_bundle_name for the same reason (it also rewrites
        // live_data/draft_data -> 'name' on the 9 schools).
        const credChanged = edit.user.trim() !== (r.user || '') || edit.pass !== (r.pass || '') || (edit.epass || '') !== (r.epass || '')
        if (credChanged) {
          const { error: loginErr } = await supabase.rpc('set_kids_bundle_login', { p_slug: r.ownerKey, p_u: r.user || '', p_p: r.pass || '', p_new_u: edit.user.trim(), p_new_p: edit.pass, p_new_epass: edit.epass || '' })
          if (loginErr) { setEditError('Cannot save the login: ' + loginErr.message); return }
        }
        if (edit.customer.trim() !== (r.customer || '')) {
          const { error: nameErr } = await supabase.rpc('set_kids_bundle_name', { p_slug: r.ownerKey, p_name: edit.customer.trim() })
          if (nameErr) { setEditError('Cannot save the family name: ' + nameErr.message); return }
        }
        if ((edit.schoolPass || '') !== (r.schoolPass || '')) {
          const { error: schoolErr } = await supabase.rpc('set_kids_bundle_school_pass', { p_slug: r.ownerKey, p_u: edit.user.trim(), p_p: edit.pass, p_school_pass: edit.schoolPass || '' })
          if (schoolErr) { setEditError('Cannot save the school password: ' + schoolErr.message); return }
        }
      } else {
        const { error } = await supabase.from(r.table).update(fields).eq('id', r.id)
        if (error) { setEditError('Cannot save: ' + error.message); return }
      }
      // The owner email lives in shop_owner_emails, not on the shop
      // row — saved through its own RPC (owner-only). A failure
      // here leaves the pass saved and says so.
      let emailNote = ''
      if (SHOP_TABLES.includes(r.table) || isBundleRow(r)) {
        const { error: emailErr } = await supabase.rpc('set_shop_owner_email', { p_owner_type: r.ownerType, p_owner_key: r.ownerKey, p_email: edit.ownerEmail || '' })
        if (emailErr) emailNote = ` The owner email was not saved (${emailErr.message}).`
      }
      setStatus('✓ Saved.' + emailNote)
      setEditingKey(null)
      setEditError('')
      await load(true)
    } catch (err) {
      setEditError('Cannot save: ' + err.message)
    } finally {
      setSavingEdit(false)
    }
  }

  // ----- Delete -----

  const deleteLabel = (r) => (r.customer && r.customer !== '—' ? r.customer + ' — ' + r.linkText : r.linkText)

  // The row delete is exactly AdminStoreManage's remove(): delete by id,
  // except an upload form first has its picture folder deleted from
  // storage — and the form itself is only deleted once the folder is
  // really empty, so pictures are never orphaned. The only difference
  // is the confirmation: in-page here, never window.confirm().
  const doDelete = async () => {
    const r = confirmDelete
    if (!r) return
    setDeleting(true)
    setDeleteError('')
    try {
      if (r.table === 'upload_forms' && r.folder) {
        let offset = 0
        for (;;) {
          const { data: files, error: listErr } = await supabase.storage.from('product-images').list('store/' + r.folder, { limit: 1000, offset })
          if (listErr) { setDeleteError(`Cannot delete: the folder "${r.folder}" could not be read (${listErr.message}) — the form was NOT deleted. Try again.`); return }
          const paths = (files || []).map(f => 'store/' + r.folder + '/' + f.name)
          if (paths.length > 0) {
            const { error: rmErr } = await supabase.storage.from('product-images').remove(paths)
            if (rmErr) { setDeleteError(`Cannot delete: the folder "${r.folder}" could not be deleted (${rmErr.message}) — the form was NOT deleted. Try again.`); return }
          }
          if ((files || []).length < 1000) break
          offset += 1000
        }
        // A storage delete can report no error and still leave files
        // behind, so check the folder is really empty before the form
        // itself is deleted — otherwise the pictures would be orphaned
        // with no form pointing at them.
        const { data: left, error: checkErr } = await supabase.storage.from('product-images').list('store/' + r.folder, { limit: 1 })
        if (checkErr) { setDeleteError(`Cannot delete: the folder "${r.folder}" could not be checked (${checkErr.message}) — the form was NOT deleted. Try again.`); return }
        if (left && left.length > 0) { setDeleteError(`Cannot delete: the pictures in "${r.folder}" could not be deleted — the form was NOT deleted. Try again.`); return }
      }
      if (isBundleRow(r)) {
        // A bundle family is ten rows plus its links and switches —
        // the cascade RPC removes them all in one call (it refuses
        // demo-kids, so the demo family can never be deleted from
        // here). Its orders stay in Systems Orders / All Orders as
        // history, like a deleted shop's orders.
        const { data: bundleRes, error: bundleErr } = await supabase.rpc('delete_kids_bundle_account', { p_slug: r.ownerKey })
        if (bundleErr) { setDeleteError('Cannot delete: ' + bundleErr.message); return }
        const n = bundleRes && typeof bundleRes.subjects_deleted === 'number' ? bundleRes.subjects_deleted : 9
        setStatus(`✓ Deleted "${deleteLabel(r)}" — the family and ${n} of its 9 schools are gone, with their links and switches.`)
        setConfirmDelete(null)
        if (editingKey === r.key) setEditingKey(null)
        await load(true)
        return
      }
      const { error } = await supabase.from(r.table).delete().eq('id', r.id)
      if (error) { setDeleteError('Cannot delete: ' + error.message); return }
      // A deleted shop must not leave its owner email behind for a
      // future shop that reuses the same slug.
      if (SHOP_TABLES.includes(r.table)) {
        await supabase.rpc('set_shop_owner_email', { p_owner_type: r.ownerType, p_owner_key: r.ownerKey, p_email: '' }).then(() => {}, () => {})
      }
      // A deleted shop must not leave its clean link behind either:
      // the short link would keep rewriting to a shop that no longer
      // exists. Best-effort — a link-cleanup failure never blocks the
      // shop delete. (The database trigger is the backstop, so deletes
      // from any path cascade too, and it leaves the tombstone the
      // middleware shows as "no longer available".)
      if (SHOP_TABLES.includes(r.table)) {
        await supabase.from('clean_links').delete().eq('system', r.ownerType).eq('shop_slug', r.ownerKey).then(() => {}, () => {})
      }
      setStatus(`✓ Deleted "${deleteLabel(r)}".`)
      setConfirmDelete(null)
      if (editingKey === r.key) setEditingKey(null)
      await load(true)
    } catch (err) {
      setDeleteError('Cannot delete: ' + err.message)
    } finally {
      setDeleting(false)
    }
  }

  // ----- Draft view -----

  // Opens (or closes) the read-only view of a pending draft, fetched
  // live from the row's own table on first tap. A fetch failure is
  // recorded per row and shown inside that row's panel.
  const toggleDraftView = async (r) => {
    if (viewKey === r.key) { setViewKey(null); return }
    setViewKey(r.key)
    if (viewData[r.key] || viewError[r.key]) return
    setViewLoading(r.key)
    try {
      const { data, error } = await supabase.from(r.table).select('draft_data, live_data').eq('id', r.id).maybeSingle()
      if (error) throw error
      setViewData(prev => ({ ...prev, [r.key]: { draft: data?.draft_data ?? null, live: data?.live_data ?? null } }))
    } catch (err) {
      setViewError(prev => ({ ...prev, [r.key]: 'Could not load the draft: ' + err.message }))
    } finally {
      setViewLoading(null)
    }
  }

  // ----- Approve -----

  // One tap makes a pending shop draft live, through the same approve
  // RPC AdminStoreManage uses for that system.
  const approveRow = async (r) => {
    const spec = APPROVE_RPC[r.table]
    if (!spec) return
    setApproving(r.key)
    try {
      const { error } = await supabase.rpc(spec.rpc, { [spec.param]: r.id })
      if (error) { setStatus('Cannot approve: ' + error.message); return }
      setStatus(`✓ Draft approved — ${r.customer} is live now.`)
      setViewKey(null)
      await load(true)
    } catch (err) {
      setStatus('Cannot approve: ' + err.message)
    } finally {
      setApproving(null)
    }
  }

  // ----- Paid extra kids (Yently Kids only) -----

  // Saves the paid-extras number for one school, straight onto its
  // shops row — a direct owner update, the same write path as
  // saveEdit: every kids shops table has an "owner all" policy for
  // the admin email (see kids_<subject>.sql), so no RPC is needed.
  // The limit the school gets is 3 + this number.
  const saveExtraKids = async (r) => {
    if (!r.kids) return
    const raw = extraEdits[r.key]
    if (raw === '') { setExtraErrors(prev => ({ ...prev, [r.key]: 'Type a whole number, 0 or more.' })); return }
    const n = raw === undefined ? r.kids.paidExtra : Number(raw)
    if (!Number.isInteger(n) || n < 0) { setExtraErrors(prev => ({ ...prev, [r.key]: 'Extra kids must be a whole number, 0 or more.' })); return }
    setSavingExtra(r.key)
    setExtraErrors(prev => ({ ...prev, [r.key]: '' }))
    try {
      // A bundle-family row writes through set_kids_bundle_paid_extra,
      // which mirrors the new limit to all 9 subject schools in one
      // transaction — a direct update here would leave the schools
      // behind. A subject row keeps its own direct update.
      if (isBundleRow(r)) {
        const { error } = await supabase.rpc('set_kids_bundle_paid_extra', { p_slug: r.ownerKey, p_paid_extra_kids: n })
        if (error) { setExtraErrors(prev => ({ ...prev, [r.key]: 'Cannot save: ' + error.message })); return }
      } else {
        const { error } = await supabase.from(r.table).update({ paid_extra_kids: n }).eq('id', r.id)
        if (error) { setExtraErrors(prev => ({ ...prev, [r.key]: 'Cannot save: ' + error.message })); return }
      }
      setExtraEdits(prev => { const next = { ...prev }; delete next[r.key]; return next })
      setStatus(`✓ Saved — ${r.customer} now allows ${n} extra kid${n === 1 ? '' : 's'} (limit ${3 + n})${isBundleRow(r) ? ' in all 9 subjects' : ''}.`)
      await load(true)
    } catch (err) {
      setExtraErrors(prev => ({ ...prev, [r.key]: 'Cannot save: ' + err.message }))
    } finally {
      setSavingExtra(null)
    }
  }

  // ----- Create -----

  // A form name is taken if another table already uses it — the same
  // checks AdminStoreManage runs, per table. A check that fails to run
  // behaves like Manage: it does not block the save.
  const nameTaken = async (table, col, val) => {
    const { data } = await supabase.from(table).select('id').eq(col, val)
    return data && data.length > 0
  }

  const saveCreate = async () => {
    const system = createSystem
    if (!system) { setCreateError('Pick a system first.'); return }
    setCreateError('')
    setCreating(true)
    try {
      const c = create
      let trialNote = ''
      let seedNote = ''
      if (system === 'kids_bundle_accounts') {
        // A bundle family: one RPC creates the family and seeds its
        // 9 subject schools from the demos (students, PINs and scores
        // stripped), and sets the owner email as owner_type
        // 'kids-bundle'. The RPC refuses a slug already taken in
        // ANY of the 9 subject tables or the bundle table, and
        // refuses more than 3 students — so the form checks both
        // first and says so plainly. The RPC always starts the
        // family at 0 paid extra places, so a family that bought
        // extras gets them switched on right after (see below).
        const slug = slugify(c.slug)
        if (!slug) { setCreateError('The slug has to contain a letter or number.'); return }
        if (slug === 'admin') { setCreateError('"admin" is reserved — pick another slug.'); return }
        if (!c.name?.trim() || !c.u?.trim() || !c.p) { setCreateError('Name, username and password are all required.'); return }
        if (!c.ownerEmail?.trim()) { setCreateError('Owner email is required — it is the email that can recover this family login.'); return }
        const students = String(c.students || '').split(',').map(s => s.trim()).filter(Boolean)
        if (students.length > 3) { setCreateError('Only the first 3 students fit at creation — add the rest in Setup after switching on extra places.'); return }
        const paidExtra = Math.max(0, parseInt(c.paidExtra, 10) || 0)
        const { error } = await supabase.rpc('create_kids_bundle_account', { p_slug: slug, p_name: c.name.trim(), p_u: c.u.trim(), p_p: c.p, p_epass: c.epass || '', p_students: students, p_pins: {}, p_email: c.ownerEmail.trim() })
        if (error) { setCreateError('Cannot add: ' + error.message); return }
        let extraNote = ''
        if (paidExtra > 0) {
          const { error: extraErr } = await supabase.rpc('set_kids_bundle_paid_extra', { p_slug: slug, p_paid_extra_kids: paidExtra })
          extraNote = extraErr
            ? ` The family was created, but the ${paidExtra} extra place${paidExtra === 1 ? '' : 's'} were not switched on (${extraErr.message}) — set the Kids number on the row below.`
            : ` ${paidExtra} extra place${paidExtra === 1 ? '' : 's'} switched on (limit ${3 + paidExtra}).`
        }
        setStatus(`✓ Bundle family added — the family logs in once at yently.com/kids?s=${slug} and opens all 9 subjects.${extraNote}`)
        setCreate(blankCreate(system))
        await load(true)
        return
      } else if (SHOP_TABLES.includes(system)) {
        const slug = slugify(c.slug)
        if (!slug) { setCreateError('The slug has to contain a letter or number.'); return }
        if (slug === 'admin') { setCreateError('"admin" is reserved — pick another slug.'); return }
        if (!c.name?.trim() || !c.u?.trim() || !c.p) { setCreateError('Name, username and password are all required.'); return }
        const fields = { slug, name: c.name.trim(), u: c.u.trim(), p: c.p, epass: c.epass || '', note: c.note || '' }
        const live = liveDataDefault(system, c.name.trim())
        if (live) fields.live_data = live
        const { error } = await supabase.from(system).insert(fields)
        if (error) { setCreateError('Cannot add: ' + error.message); return }
        // Direct Upload free for the first month of every new system:
        // switch it on now with a one-month trial. Best effort — a
        // failure leaves the pass added and says so in the status line.
        if (['diner', 'barbers', 'pos', 'dealer', 'employee', 'bodyshop', 'houses', 'doctor', 'holiday', 'rentals', 'laundry', 'gym'].includes(SHOP_OWNER_TYPE[system])) {
          const { error: trialErr } = await supabase.rpc('start_direct_upload_trial', { p_owner_type: SHOP_OWNER_TYPE[system], p_owner_key: slug })
          trialNote = trialErr
            ? ` Direct Upload trial was not started (${trialErr.message}).`
            : ' Direct Upload is on free for the first month.'
        }
        // Seed the new shop with its demo's content (menu, items,
        // vehicles, words...). Best effort — a failure leaves the pass
        // added and says so in the status line.
        if (DEMO_SLUG[system]) {
          const { error: seedErr } = await supabase.rpc('seed_shop_from_demo', { p_system: SHOP_OWNER_TYPE[system], p_demo_slug: DEMO_SLUG[system], p_new_slug: slug, p_new_name: c.name.trim() })
          seedNote = seedErr
            ? ` Demo content was not copied (${seedErr.message}).`
            : ' Demo content copied in — edit it in Setup.'
        }
        // Owner email for the new shop (Pass Recovery linkage),
        // through its own RPC — a failure leaves the pass added
        // and says so in the status line.
        if (c.ownerEmail && c.ownerEmail.trim()) {
          const { error: emailErr } = await supabase.rpc('set_shop_owner_email', { p_owner_type: SHOP_OWNER_TYPE[system], p_owner_key: slug, p_email: c.ownerEmail.trim() })
          if (emailErr) {
            setStatus(`✓ Pass added, but the owner email was not saved (${emailErr.message}) — set it from the row below.${trialNote}${seedNote}`)
            setCreate(blankCreate(system))
            await load(true)
            return
          }
        }
      } else if (system === 'providersForm') {
        if (!c.provider_id) { setCreateError('Pick a store first.'); return }
        const f = slugify(c.f)
        if (!f) { setCreateError('The form name has to contain a letter or number.'); return }
        if (f === 'admin') { setCreateError('"admin" is reserved — pick another form name.'); return }
        if (!c.u?.trim() || !c.p) { setCreateError('Username and password are both required.'); return }
        if (await nameTaken('fPasses', 'formName', f)) { setCreateError('That form name is already used by an employee pass — pick another.'); return }
        if (await nameTaken('website_domain', 'slug', f)) { setCreateError('That form name is already used by a barber website — pick another.'); return }
        if (await nameTaken('upload_forms', 'f', f)) { setCreateError('That form name is already used by a picture upload form — pick another.'); return }
        const { error } = await supabase.from('providersForm').insert({ provider_id: Number(c.provider_id), f, u: c.u.trim(), p: c.p, comment: c.comment || '' })
        if (error) { setCreateError('Cannot add: ' + error.message); return }
      } else if (system === 'fPasses') {
        const formName = slugify(c.formName)
        if (!formName) { setCreateError('The form name has to contain a letter or number.'); return }
        if (formName === 'admin') { setCreateError('"admin" is reserved — pick another form name.'); return }
        if (!c.employee_id) { setCreateError('Pick an employee first.'); return }
        if (!c.u?.trim() || !c.p) { setCreateError('Username and password are both required.'); return }
        if (await nameTaken('providersForm', 'f', formName)) { setCreateError('That form name is already used by a provider form — pick another.'); return }
        if (await nameTaken('website_domain', 'slug', formName)) { setCreateError('That form name is already used by a barber website — pick another.'); return }
        if (await nameTaken('upload_forms', 'f', formName)) { setCreateError('That form name is already used by a picture upload form — pick another.'); return }
        const { data, error } = await supabase.from('fPasses').insert({ employee_id: Number(c.employee_id), formName, u: c.u.trim(), p: c.p, note: c.note || '' }).select('id').single()
        if (error) { setCreateError('Cannot add: ' + error.message); return }
        const { error: allowErr } = await supabase.from('fAllowed').upsert({ pass_id: data.id, chat: c.chat !== false }, { onConflict: 'pass_id' })
        if (allowErr) {
          setStatus(`✓ Pass added, but the chat setting failed: ${allowErr.message}`)
          setCreate(blankCreate(system))
          await load(true)
          return
        }
      } else if (system === 'barber_intake_forms') {
        const f = slugify(c.f)
        if (!f) { setCreateError('The form name has to contain a letter or number.'); return }
        if (f === 'admin') { setCreateError('"admin" is reserved — pick another form name.'); return }
        if (!c.u?.trim() || !c.p) { setCreateError('Username and password are both required.'); return }
        if (await nameTaken('providersForm', 'f', f)) { setCreateError('That form name is already used by a provider form — pick another.'); return }
        if (await nameTaken('fPasses', 'formName', f)) { setCreateError('That form name is already used by an employee pass — pick another.'); return }
        if (await nameTaken('website_domain', 'slug', f)) { setCreateError('That form name is already used by a barber website — pick another.'); return }
        if (await nameTaken('upload_forms', 'f', f)) { setCreateError('That form name is already used by a picture upload form — pick another.'); return }
        const { error } = await supabase.from('barber_intake_forms').insert({ f, u: c.u.trim(), p: c.p, note: c.note || '' })
        if (error) { setCreateError('Cannot add: ' + error.message); return }
      } else if (system === 'upload_forms') {
        const f = slugify(c.f)
        if (!f) { setCreateError('The form name has to contain a letter or number.'); return }
        if (f === 'admin') { setCreateError('"admin" is reserved — pick another form name.'); return }
        if (!c.u?.trim() || !c.p) { setCreateError('Username and password are both required.'); return }
        const folder = slugify(c.folder)
        if (!folder) { setCreateError('The upload folder name has to contain a letter or number.'); return }
        if (await nameTaken('providersForm', 'f', f)) { setCreateError('That form name is already used by a provider form — pick another.'); return }
        if (await nameTaken('fPasses', 'formName', f)) { setCreateError('That form name is already used by an employee pass — pick another.'); return }
        if (await nameTaken('website_domain', 'slug', f)) { setCreateError('That form name is already used by a barber website — pick another.'); return }
        if (await nameTaken('barber_intake_forms', 'f', f)) { setCreateError('That form name is already used by a barber intake form — pick another.'); return }
        const { error } = await supabase.from('upload_forms').insert({ f, u: c.u.trim(), p: c.p, folder, note: c.note || '' })
        if (error) { setCreateError('Cannot add: ' + error.message); return }
        // Saving an upload form creates its folder for real in the
        // picture storage (an empty marker file), so the customer can
        // upload into it right away. Best effort: a storage failure
        // leaves the form saved and says so.
        let folderNote = ''
        const { error: folderErr } = await supabase.storage.from('product-images').upload('store/' + folder + '/.keep', new Blob([''], { type: 'text/plain' }), { upsert: true })
        if (folderErr) folderNote = ` The folder "${folder}" could not be created (${folderErr.message}) — the form is saved; save it again to retry.`
        setStatus('✓ Pass added.' + folderNote)
        setCreate(blankCreate(system))
        await load(true)
        return
      } else if (system === 'folder_passes') {
        const folder = (c.folder || '').trim().toLowerCase()
        if (!FOLDER_RULE.test(folder) || folder === 'admin') { setCreateError('Folder names can only use small letters, numbers and dashes, and cannot be "admin".'); return }
        if (!c.username?.trim() || !c.password) { setCreateError('Username and password are both required.'); return }
        const { error } = await supabase.from('folder_passes').upsert({ folder, username: c.username.trim(), password: c.password, note: (c.note || '').trim() }, { onConflict: 'folder' })
        if (error) { setCreateError('Cannot add: ' + error.message); return }
      }
      setStatus('✓ Pass added.' + trialNote + seedNote)
      setCreate(blankCreate(system))
      await load(true)
    } catch (err) {
      setCreateError('Cannot add: ' + err.message)
    } finally {
      setCreating(false)
    }
  }

  // ----- Change admin password -----

  // Changes the password used to log in to Admin. Store and shop
  // passwords are untouched — they live in their own tables.
  const changePassword = async (e) => {
    e.preventDefault()
    if (newPassword.length < 6) { setPwMsg('Password must be at least 6 characters.'); return }
    setPwMsg('Saving…')
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) { setPwMsg('Error: ' + error.message); return }
    setNewPassword('')
    setPwMsg('✓ Password changed.')
  }

  const createHint = () => {
    if (createSystem === 'kids_bundle_accounts') return 'The family logs in once at yently.com/kids?s=' + (slugify(create.slug) || 'slug') + ' and opens all 9 subjects. New families start with the demo subjects’ content. The first 3 students fit at creation — switch on extra places with the Kids number on the row.'
    const kid = kidsOf(createSystem)
    if (kid) return 'The customer shares yently.com/' + KIDS_SUBJECTS[kid].folder + '?s=' + (slugify(create.slug) || 'slug') + ' with their students. New schools start with the demo ' + KIDS_SUBJECTS[kid].label + ' content.'
    if (createSystem === 'diner_restaurants') return 'The customer shares yently.com/diner?r=' + (slugify(create.slug) || 'slug') + ' with their own customers. New restaurants start with the demo menu.'
    if (createSystem === 'barbershop_shops') return 'The customer shares yently.com/barbers?s=' + (slugify(create.slug) || 'slug') + ' with their own customers. New shops start with the demo services.'
    if (createSystem === 'pos_stores') return 'The customer shares yently.com/pos?s=' + (slugify(create.slug) || 'slug') + ' with their staff. New stores start empty — the owner adds items in Setup.'
    if (createSystem === 'dealer_shops') return 'The customer shares yently.com/dealer?d=' + (slugify(create.slug) || 'slug') + ' with their own customers. New dealers start empty — the owner adds vehicles in Setup.'
    if (createSystem === 'employee_shops') return 'The customer shares yently.com/employee?e=' + (slugify(create.slug) || 'slug') + ' with their staff. New teams start empty — the owner adds staff in Setup.'
    if (createSystem === 'bodyshop_shops') return 'The customer shares yently.com/bodyshop?b=' + (slugify(create.slug) || 'slug') + ' with their own customers. New bodyshops start empty.'
    if (createSystem === 'gym_shops') return 'The customer shares yently.com/gym?s=' + (slugify(create.slug) || 'slug') + ' with their own members. New gyms start empty — the owner adds plans, classes and trainers in Setup.'
    if (createSystem === 'providersForm') return 'The store will open yently.com/' + (slugify(create.f) || 'form-name') + ' and log in there.'
    if (createSystem === 'fPasses') return 'The employee logs in at yently.com/' + (slugify(create.formName) || 'form-name') + ' with this username and password.'
    if (createSystem === 'barber_intake_forms') return 'The barber logs in at yently.com/barber-intake with this form name, a username, and a password.'
    if (createSystem === 'upload_forms') return 'The customer logs in at yently.com/' + (slugify(create.f) || 'form-name') + ' with a username and a password. Saving creates the upload folder for real.'
    if (createSystem === 'folder_passes') return 'The folder\'s Setup tab will ask for this username and password. Leave the folder open by deleting the pass.'
    return ''
  }

  if (loading) return <div className="hero-card"><p>Loading all passes...</p></div>

  const q = search.trim().toLowerCase()
  const shown = (rows || []).filter(r => !q || [r.linkText, r.user, r.pass, r.customer, r.note, r.kind, r.ownerEmail].join(' ').toLowerCase().includes(q))
  const total = (rows || []).length
  const isShop = (r) => SHOP_TABLES.includes(r.table)

  return (
    <div>
      <style>{`.allpasses-table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.allpasses-table th { font-size: 12.5px; padding: 4px 8px; text-align: left; background: #f8fafc; }
.allpasses-table td { padding: 4px 8px; vertical-align: top; }`}</style>
      <div className="hero-card">
        <h2>🔑 All Passes {total > 0 && `(${total})`}</h2>
        <p>Every login you have handed out — the link, the username, the password, who uses it, and your note. Grouped by area — tap the ▾ beside a group name to collapse just that group, or Collapse all at the top; use the search to find one fast. Add, edit, delete and approve passes right here — no need to open their own tables. The owner email on a shop row is the email that can recover those logins on the Pass Recovery page — set it when you add a pass, or edit the row (blank clears it). Live clean links are listed under Clean Links below (view and delete only — add one from Admin → Clean Link Orders). For Yently Kids schools, the Kids column shows the live student count and the kid limit (3 included + paid extras) — change the number and Save to set the limit. Each bundle family also has one row at the top of the group — its family login opens all 9 subjects, and its Kids number sets the limit for all 9 schools at once.</p>
      </div>
      <div className="form-card">
        <input placeholder="Search link, username, customer, note..." value={search} onChange={e => setSearch(e.target.value)} />
        <button type="button" className="btn-soft" onClick={() => load()}>↻ Refresh</button>
        <button type="button" className="btn-soft" onClick={collapseAllGroups}>Collapse all</button>
        <button type="button" className="btn-soft" onClick={expandAllGroups}>Expand all</button>
        <button type="button" className="btn-primary" onClick={() => { setShowCreate(!showCreate); setCreateError('') }}>{showCreate ? 'Close add form' : '+ Add a pass'}</button>
      </div>
      {status && <p>{status}</p>}

      {showCreate && (
        <div className="form-card">
          <h3>Add a pass</h3>
          <select value={createSystem} onChange={e => { setCreateSystem(e.target.value); setCreate(blankCreate(e.target.value)); setCreateError('') }}>
            <option value="">— Pick a system —</option>
            {GROUPS.map(g => (
              <optgroup key={g.key} label={g.title}>
                {CREATE_SYSTEMS.filter(s => s.group === g.title).map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </optgroup>
            ))}
          </select>
          {createSystem && <p className="hint">{createHint()}</p>}
          {createSystem === 'kids_bundle_accounts' && (<>
            <input required placeholder="Slug — the word in the link" value={create.slug || ''} onChange={e => setCreate({ ...create, slug: e.target.value })} />
            <input required placeholder="Family / school name" value={create.name || ''} onChange={e => setCreate({ ...create, name: e.target.value })} />
            <input required placeholder="Username" value={create.u || ''} onChange={e => setCreate({ ...create, u: e.target.value })} />
            <input required placeholder="Password" value={create.p || ''} onChange={e => setCreate({ ...create, p: e.target.value })} />
            <input placeholder="Teacher password (optional — one shared password for the Teacher area)" value={create.epass || ''} onChange={e => setCreate({ ...create, epass: e.target.value })} />
            <input placeholder="Students — names separated by commas (first 3 fit at creation)" value={create.students || ''} onChange={e => setCreate({ ...create, students: e.target.value })} />
            <input type="number" min="0" step="1" placeholder="Paid extra kids (0 if the family bought none)" value={create.paidExtra || ''} onChange={e => setCreate({ ...create, paidExtra: e.target.value })} />
            <input type="email" required placeholder="Owner email (required — the email that can recover this login)" value={create.ownerEmail || ''} onChange={e => setCreate({ ...create, ownerEmail: e.target.value })} />
          </>)}
          {SHOP_TABLES.includes(createSystem) && (<>
            <input required placeholder="Slug — the word in the link" value={create.slug || ''} onChange={e => setCreate({ ...create, slug: e.target.value })} />
            <input required placeholder={kidsOf(createSystem) ? 'School name' : createSystem === 'employee_shops' ? 'Team name' : createSystem === 'dealer_shops' ? 'Dealer name' : createSystem === 'bodyshop_shops' ? 'Bodyshop name' : createSystem === 'pos_stores' ? 'Store name' : createSystem === 'barbershop_shops' ? 'Shop name' : 'Restaurant name'} value={create.name || ''} onChange={e => setCreate({ ...create, name: e.target.value })} />
            <input required placeholder="Username" value={create.u || ''} onChange={e => setCreate({ ...create, u: e.target.value })} />
            <input required placeholder="Password" value={create.p || ''} onChange={e => setCreate({ ...create, p: e.target.value })} />
            <input placeholder={kidsOf(createSystem) ? 'Teacher password (optional — one shared password for the Teacher area)' : 'Employee password (optional — one shared team password)'} value={create.epass || ''} onChange={e => setCreate({ ...create, epass: e.target.value })} />
            <input placeholder="Note for yourself (optional — not shown to the shop)" value={create.note || ''} onChange={e => setCreate({ ...create, note: e.target.value })} />
            <input type="email" placeholder="Owner email (optional — the email that can recover these logins)" value={create.ownerEmail || ''} onChange={e => setCreate({ ...create, ownerEmail: e.target.value })} />
          </>)}
          {createSystem === 'providersForm' && (<>
            <select required value={create.provider_id || ''} onChange={e => setCreate({ ...create, provider_id: e.target.value })}>
              <option value="">— Store provider —</option>
              {storeList.map(pr => {
                const taken = takenProviderIds.includes(pr.id)
                return <option key={pr.id} value={pr.id} disabled={taken}>{pr.name}{taken ? ' — already has a form' : ''}</option>
              })}
            </select>
            <input required placeholder="Form name — the word after yently.com/ (e.g. paris-form)" value={create.f || ''} onChange={e => setCreate({ ...create, f: e.target.value })} />
            <input required placeholder="Username for the store" value={create.u || ''} onChange={e => setCreate({ ...create, u: e.target.value })} />
            <input required placeholder="Password for the store" value={create.p || ''} onChange={e => setCreate({ ...create, p: e.target.value })} />
            <input placeholder="Note for yourself (optional — not shown to the store)" value={create.comment || ''} onChange={e => setCreate({ ...create, comment: e.target.value })} />
          </>)}
          {createSystem === 'fPasses' && (<>
            <select required value={create.employee_id || ''} onChange={e => setCreate({ ...create, employee_id: e.target.value })}>
              <option value="">— Employee —</option>
              {employeeList.map(emp => <option key={emp.id} value={emp.id}>{emp.firstName} {emp.lastName || ''}</option>)}
            </select>
            <input required placeholder="Form name (the link after yently.com/)" value={create.formName || ''} onChange={e => setCreate({ ...create, formName: e.target.value })} />
            <input required placeholder="Username" value={create.u || ''} onChange={e => setCreate({ ...create, u: e.target.value })} />
            <input required placeholder="Password (visible — the employee logs in with this)" value={create.p || ''} onChange={e => setCreate({ ...create, p: e.target.value })} />
            <input placeholder="Note" value={create.note || ''} onChange={e => setCreate({ ...create, note: e.target.value })} />
            <label><input type="checkbox" checked={create.chat !== false} onChange={e => setCreate({ ...create, chat: e.target.checked })} /> Allow chat</label>
          </>)}
          {createSystem === 'barber_intake_forms' && (<>
            <input required placeholder="Form name — given to the barber for login" value={create.f || ''} onChange={e => setCreate({ ...create, f: e.target.value })} />
            <input required placeholder="Username for the barber" value={create.u || ''} onChange={e => setCreate({ ...create, u: e.target.value })} />
            <input required placeholder="Password for the barber" value={create.p || ''} onChange={e => setCreate({ ...create, p: e.target.value })} />
            <input placeholder="Note for yourself (optional — not shown to the barber)" value={create.note || ''} onChange={e => setCreate({ ...create, note: e.target.value })} />
          </>)}
          {createSystem === 'upload_forms' && (<>
            <input required placeholder="Form name — the word in yently.com/form-name" value={create.f || ''} onChange={e => setCreate({ ...create, f: e.target.value })} />
            <input required placeholder="Username for the customer" value={create.u || ''} onChange={e => setCreate({ ...create, u: e.target.value })} />
            <input required placeholder="Password for the customer" value={create.p || ''} onChange={e => setCreate({ ...create, p: e.target.value })} />
            <input required placeholder="Upload folder name — where the pictures will go" value={create.folder || ''} onChange={e => setCreate({ ...create, folder: e.target.value })} />
            <input placeholder="Note for yourself (optional — not shown to the customer)" value={create.note || ''} onChange={e => setCreate({ ...create, note: e.target.value })} />
          </>)}
          {createSystem === 'folder_passes' && (<>
            <input required placeholder="Folder name — small letters, numbers and dashes" value={create.folder || ''} onChange={e => setCreate({ ...create, folder: e.target.value })} />
            <input required placeholder="Username" value={create.username || ''} onChange={e => setCreate({ ...create, username: e.target.value })} />
            <input required placeholder="Password" value={create.password || ''} onChange={e => setCreate({ ...create, password: e.target.value })} />
            <input placeholder="Note" value={create.note || ''} onChange={e => setCreate({ ...create, note: e.target.value })} />
          </>)}
          {createSystem && (
            <div className="store-actions">
              <button type="button" className="btn-primary" onClick={saveCreate} disabled={creating}>Save</button>
              <button type="button" className="btn-soft" onClick={() => { setShowCreate(false); setCreateSystem(''); setCreateError('') }}>Cancel</button>
            </div>
          )}
          {createError && <p className="hint">{createError}</p>}
        </div>
      )}

      {confirmDelete && (
        <div className="form-card">
          <h3>Delete {confirmDelete.kind}?</h3>
          <p>Delete “{deleteLabel(confirmDelete)}”?</p>
          {isShop(confirmDelete) && <p className="hint">Deleting this shop removes the whole shop — its page, its orders and bookings, and everything in it. This cannot be undone.</p>}
          {isBundleRow(confirmDelete) && <p className="hint">Deleting this family removes the family login, all 9 subject schools and their scores, the owner email, the clean link and the switches. Its orders stay in Systems Orders / All Orders as history. This cannot be undone.</p>}
          {confirmDelete.table === 'upload_forms' && confirmDelete.folder && <p className="hint">Its folder “{confirmDelete.folder}” and all the pictures in it will be deleted too. This cannot be undone.</p>}
          {confirmDelete.table === 'clean_links' && <p className="hint">The short link will stop working. The shop itself stays — only the link is removed. This cannot be undone.</p>}
          {!isShop(confirmDelete) && !isBundleRow(confirmDelete) && confirmDelete.table !== 'upload_forms' && confirmDelete.table !== 'clean_links' && <p className="hint">This login will stop working. This cannot be undone.</p>}
          <div className="store-actions">
            <button type="button" className="btn-primary" onClick={doDelete} disabled={deleting}>Delete</button>
            <button type="button" className="btn-soft" onClick={() => { setConfirmDelete(null); setDeleteError('') }}>Cancel</button>
          </div>
          {deleteError && <p className="hint">{deleteError}</p>}
        </div>
      )}

      {GROUPS.map(g => {
        const list = shown.filter(r => r.group === g.key)
        if (q && list.length === 0) return null
        const isCollapsed = !!collapsed[g.key]
        return (
          <div key={g.key}>
            <h3 style={{ margin: '10px 0 3px', fontSize: 16, lineHeight: 1.3 }}>
              <button type="button" className="btn-soft" onClick={() => toggleGroup(g.key)} aria-expanded={!isCollapsed} aria-label={(isCollapsed ? 'Expand ' : 'Collapse ') + g.title + ' passes'} style={{ padding: '2px 8px', marginRight: 6, fontSize: 13, lineHeight: 1.4 }}>{isCollapsed ? '▸' : '▾'}</button>
              <span onClick={() => toggleGroup(g.key)} style={{ cursor: 'pointer' }}>{g.title} ({list.length})</span>
            </h3>
            {failed.includes(g.key) && <p className="hint">Could not load this group — tap Refresh to try again.</p>}
            {!isCollapsed && list.length === 0 && !failed.includes(g.key) && <p className="hint">Nothing here yet.</p>}
            {!isCollapsed && list.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 4, maxHeight: 520, overflowY: 'auto' }}>
                <table className="allpasses-table">
                  <thead>
                    <tr><th>Link</th><th>Username</th><th>Password</th><th>Customer</th>{g.key === 'kids' && <th>Kids</th>}<th>Note</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {list.map(r => {
                      const editing = editingKey === r.key
                      const viewing = viewKey === r.key
                      const draft = viewData[r.key]
                      return (
                        <Fragment key={r.key}>
                        <tr>
                          <td>
                            <a href={r.link} target="_blank" rel="noreferrer">{r.linkText}</a><br /><span className="hint">{r.kind}</span>
                            {isBundleRow(r) && (
                              <><br /><span className="hint">Subjects:{' '}
                                {Object.entries(KIDS_SUBJECTS).map(([key, s], i) => (
                                  <span key={key}>{i > 0 ? ' · ' : ''}<a href={'https://yently.com/' + s.folder + '?s=' + r.ownerKey} target="_blank" rel="noreferrer">{s.label}</a></span>
                                ))}
                              </span></>
                            )}
                          </td>
                          <td>{editing ? <input style={{ width: '100%', padding: '6px 8px', fontSize: 13.5 }} value={edit.user} onChange={e => setEdit({ ...edit, user: e.target.value })} /> : r.user}</td>
                          <td>
                            {editing ? (
                              <>
                                <input style={{ width: '100%', padding: '6px 8px', fontSize: 13.5 }} value={edit.pass} onChange={e => setEdit({ ...edit, pass: e.target.value })} />
                                {isShopOrBundleRow(r) && <><br /><input style={{ width: '100%', padding: '6px 8px', fontSize: 13.5 }} placeholder={r.group === 'kids' ? 'Teacher password' : 'Team password'} value={edit.epass} onChange={e => setEdit({ ...edit, epass: e.target.value })} /></>}
                                {r.group === 'kids' && <><br /><input style={{ width: '100%', padding: '6px 8px', fontSize: 13.5 }} placeholder="School password" value={edit.schoolPass} onChange={e => setEdit({ ...edit, schoolPass: e.target.value })} /></>}
                              </>
                            ) : (
                              <>{r.pass}{r.passExtra && <><br /><span className="hint">{r.passExtra}</span></>}</>
                            )}
                          </td>
                          <td>
                            {editing && isShopOrBundleRow(r) ? <input style={{ width: '100%', padding: '6px 8px', fontSize: 13.5 }} value={edit.customer} onChange={e => setEdit({ ...edit, customer: e.target.value })} /> : r.customer}
                            {isShopOrBundleRow(r) && (
                              editing ? (
                                <><br /><input type="email" style={{ width: '100%', padding: '6px 8px', fontSize: 13.5, marginTop: 4 }} placeholder="Owner email (for pass recovery)" value={edit.ownerEmail} onChange={e => setEdit({ ...edit, ownerEmail: e.target.value })} /></>
                              ) : (
                                <><br /><span className="hint">Owner email: {r.ownerEmail || '— not linked —'}</span></>
                              )
                            )}
                          </td>
                          {g.key === 'kids' && (
                            <td>
                              {r.kids ? (
                                <>
                                  Students: {r.kids.students} · Limit: {3 + r.kids.paidExtra} (3 + {r.kids.paidExtra} extra)
                                  <br />
                                  <input type="number" min="0" step="1" style={{ width: 64, padding: '5px 6px', fontSize: 13.5 }} value={extraEdits[r.key] ?? r.kids.paidExtra} onChange={e => setExtraEdits(prev => ({ ...prev, [r.key]: e.target.value }))} aria-label="Paid extra kids" />{' '}
                                  <button type="button" className="btn-mini" onClick={() => saveExtraKids(r)} disabled={savingExtra === r.key}>Save</button>
                                  {extraErrors[r.key] && <><br /><span className="hint">{extraErrors[r.key]}</span></>}
                                </>
                              ) : (
                                <span className="hint">Extra-kids info not loaded — the database update has not landed yet.</span>
                              )}
                            </td>
                          )}
                          {/* The bundle account has no note column, so a
                              family row never gets a note input — its note
                              cell always shows '—'. */}
                          <td>{editing && !isBundleRow(r) ? <input style={{ width: '100%', padding: '6px 8px', fontSize: 13.5 }} value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} /> : (r.note || '—')}</td>
                          <td>
                            {editing ? (
                              <>
                                <button type="button" className="btn-primary" onClick={() => saveEdit(r)} disabled={savingEdit}>Save</button>{' '}
                                <button type="button" className="btn-soft" onClick={cancelEdit}>Cancel</button>
                                {editError && <><br /><span className="hint">{editError}</span></>}
                              </>
                            ) : (
                              <>
                                {r.table !== 'clean_links' && (<><button type="button" className="btn-mini" onClick={() => startEdit(r)}>✏️ Edit</button>{' '}</>)}
                                <button type="button" className="btn-mini" onClick={() => { setConfirmDelete(r); setDeleteError('') }}>🗑 Delete</button>
                                {isShop(r) && (
                                  r.draftStatus === 'pending'
                                    ? <>{' '}<button type="button" className="btn-mini" onClick={() => toggleDraftView(r)}>{viewing ? 'Hide' : 'View'}</button>{' '}<button type="button" className="btn-mini" onClick={() => approveRow(r)} disabled={approving === r.key}>Approve draft</button></>
                                    : <><br /><span className="hint">Draft: {r.draftStatus}</span></>
                                )}
                              </>
                            )}
                          </td>
                        </tr>
                        {isShop(r) && r.draftStatus === 'pending' && viewing && (
                          <tr>
                            <td colSpan={g.key === 'kids' ? 7 : 6}>
                              <p><b>What “{r.customer}” is asking to put live</b> — against what visitors see now:</p>
                              {viewLoading === r.key && <p className="hint">Loading the draft…</p>}
                              {viewError[r.key] && <p className="hint">{viewError[r.key]}</p>}
                              {draft && <DraftView draft={draft.draft} live={draft.live} />}
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )
      })}

      <div className="form-card" style={{ marginTop: 20 }}>
        <h3>🔑 Change your admin password</h3>
        <p className="hint">This changes the password you use to log in to Admin. It only changes it here — the store and shop passwords on the rows above stay as they are.</p>
        <form onSubmit={changePassword} className="pw-row" style={{ margin: 0 }}>
          <input type="password" placeholder="New password" style={{ maxWidth: 260 }} value={newPassword} onChange={e => setNewPassword(e.target.value)} />
          <button type="submit" className="btn-mini">Change password</button>
          {pwMsg && <span className="status">{pwMsg}</span>}
        </form>
      </div>
    </div>
  )
}
