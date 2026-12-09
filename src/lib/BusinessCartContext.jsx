import { createContext, useContext, useEffect, useState } from 'react'
import { ADDON_SYSTEM_OPTIONS, ADDON_SYSTEM_KEYS, REPORTS_SYSTEM_KEYS, BRANDING_SYSTEM_KEYS } from './addonSystems'

// The ONE cart for all Business Systems website plans — this REPLACES
// the seven separate website carts:
//   'autofly-restaurant-cart' (RestaurantCartContext, 'r:website')
//   'autofly-pos-cart' (PosCartContext, 'p:website')
//   'autofly-dealer-cart' (DealerCartContext, 'd:website')
//   'autofly-employee-cart' (EmployeeCartContext, 'e:website')
//   'autofly-bodyshop-cart' (BodyshopCartContext, 'bs:website')
//   'autofly-barber-cart' (BarberCartContext, 'b:website')
//   (the barbershop booking page, 'bb:website', never had a cart)
// One shared "My Cart" now serves every Business Systems page, because
// they are all the same kind of product: a website page AutoFly builds
// for a business. Checkout still inserts one row per plan into that
// plan's own order table and emails the owner once per plan — the
// tables and the follow-ups are unchanged, only the cart is shared.
//
// The shopping cart (CartContext, 'autofly-grocery-cart') stays
// separate on purpose: its checkout can only process store items,
// never a website plan, so mixing them would strand a website order
// with nowhere to go. No payment is taken here — placing the order
// inserts the order rows and emails the owner, who then sets each
// page up. Connecting carts to the bank comes later.
//
// The cart is an array of {key, name, price, extraKids, term,
// schoolSlug, isAddon, cleanSystem, cleanShopSlug, cleanSlug,
// directSystem, directShopSlug, reportsSystem, reportsShopSlug,
// tvSystem, tvShopSlug, chatSystem, chatShopSlug,
// brandingSystem, brandingShopSlug} —
// one of each plan max. A website plan is one line, quantity 1:
// buying it twice is two separate orders, not quantity 2 of one site.
// extraKids is only ever non-zero on the Kids Bundle line (students
// beyond the first 3, at +$1/month or +$10/year each, folded into
// that line's price — see kidsBundleLinePrice) and on Extra Students
// lines (the number of extra places themselves, at $1 each — see
// kidsExtraLinePrice). Extra kids are part of the plan's price,
// never separate plans, so they never change how many plans the
// bundle tiers count. term is only ever set on the Kids Bundle line:
// 'monthly' or 'yearly'. schoolSlug is
// only ever set on Extra Students lines: the school the places are
// for (from the ?slug= deep link or the /extra-students page).
// isAddon is only ever true on a Clean Link, Golden Link, Your Own
// Domain, Direct Upload, Reports, TV Gallery, Live Chat or Remove
// Branding line added
// from a shop's Setup page
// (?add=<plan>&shop=<system-key>&slug=<SLUG>&addon=1): it is an
// add-on to the payment the customer already has — free for the rest
// of this month, $5/month (Clean Link), $10/month (Golden Link),
// $20/month (Your Own Domain), $5/month (Direct Upload), $5/month
// (Reports, first month free), $2/month (TV Gallery, first month
// free), $3/month (Live Chat, first month free) or $5/month
// (Remove Branding, first month free) from the next
// payment — so it never
// counts toward the bundle tiers and is never discounted, like an
// Extra Students line. cleanSystem is the
// system key (diner, kids-arabic, …), cleanShopSlug the shop's slug,
// and cleanSlug the short link word (the shop's slug by default) —
// all three travel on a Clean Link line so checkout can write the
// order row without the localStorage side-channel the ad page uses.
// The same three fields travel on a Golden Link line (cleanSlug is
// the name before .yently.com) and a Your Own Domain line
// (cleanSlug is the domain name itself).
// A Direct Upload line carries directSystem + directShopSlug
// instead (no cleanSlug analog — the switch is keyed by
// system + slug). A Reports line carries reportsSystem +
// reportsShopSlug the same way (the switch is keyed by system +
// slug, and Reports covers the 12 Business Systems only — see
// REPORTS_SYSTEM_KEYS in addonSystems.js). A TV Gallery line
// carries tvSystem + tvShopSlug the same way (12 Business Systems
// only, like Reports). A Live Chat line carries chatSystem +
// chatShopSlug the same way (any of the 23 add-on systems, like
// Direct Upload). A Remove Branding line carries brandingSystem +
// brandingShopSlug the same way (any of the 21 folder-app systems
// — the 12 Business Systems + the 9 Kids subjects, like the
// banner itself).
const BusinessCartCtx = createContext(null)

const STORAGE_KEY = 'autofly-business-cart'

export const RESTAURANT_PLAN_KEY = 'r:website'
export const RESTAURANT_PLAN_NAME = 'Restaurant ordering page'
export const RESTAURANT_PLAN_PRICE = 40

export const POS_PLAN_KEY = 'p:website'
export const POS_PLAN_NAME = 'Point of sale page'
export const POS_PLAN_PRICE = 50

export const BARBERSHOP_PLAN_KEY = 'bb:website'
export const BARBERSHOP_PLAN_NAME = 'Barbershop booking page'
export const BARBERSHOP_PLAN_PRICE = 20

export const DEALER_PLAN_KEY = 'd:website'
export const DEALER_PLAN_NAME = 'Dealer website'
export const DEALER_PLAN_PRICE = 20

export const EMPLOYEE_PLAN_KEY = 'e:website'
export const EMPLOYEE_PLAN_NAME = 'Employee time page'
export const EMPLOYEE_PLAN_PRICE = 20

export const BODYSHOP_PLAN_KEY = 'bs:website'
export const BODYSHOP_PLAN_NAME = 'Bodyshop management'
export const BODYSHOP_PLAN_PRICE = 20

export const HOUSES_PLAN_KEY = 'h:website'
export const HOUSES_PLAN_NAME = 'Houses page'
export const HOUSES_PLAN_PRICE = 20

export const DOCTOR_PLAN_KEY = 'dr:website'
export const DOCTOR_PLAN_NAME = 'Doctor booking page'
export const DOCTOR_PLAN_PRICE = 20

export const HOLIDAY_PLAN_KEY = 'hol:website'
export const HOLIDAY_PLAN_NAME = 'Holiday rentals page'
export const HOLIDAY_PLAN_PRICE = 20

export const RENTALS_PLAN_KEY = 'cr:website'
export const RENTALS_PLAN_NAME = 'Car rental page'
export const RENTALS_PLAN_PRICE = 20

export const LAUNDRY_PLAN_KEY = 'la:website'
export const LAUNDRY_PLAN_NAME = 'Laundry page'
export const LAUNDRY_PLAN_PRICE = 20

export const GYM_PLAN_KEY = 'gy:website'
export const GYM_PLAN_NAME = 'Gym page'
export const GYM_PLAN_PRICE = 20

export const SAMPLE_PLAN_KEY = 'b:website'
export const SAMPLE_PLAN_NAME = 'Simple website'
export const SAMPLE_PLAN_PRICE = 10

export const TV_PLAN_KEY = 'tv:website'
export const TV_PLAN_NAME = 'TV Gallery page'
export const TV_PLAN_PRICE = 2

export const CHAT_PLAN_KEY = 'chat:website'
export const CHAT_PLAN_NAME = 'Live chat page'
export const CHAT_PLAN_PRICE = 3

export const CLEAN_PLAN_KEY = 'clean:website'
export const CLEAN_PLAN_NAME = 'Clean Link'
export const CLEAN_PLAN_PRICE = 5

// Golden Link — <name>.yently.com — and Your Own Domain —
// <name>.com (or any other extension). Same product family as
// Clean Link (a short address for the shop the customer already
// has), same add-on rules, different price. All three land in the
// same clean_link_order table (see businessData.js). Fully wired
// (cart, checkout, deep links, admin) — only their Add to cart
// buttons are disabled for now ("Available soon" on the Clean Link
// page and in the Setup dropdowns); enabling them later is
// removing `disabled` on those buttons.
export const CLEAN_GOLDEN_PLAN_KEY = 'clean:golden'
export const CLEAN_GOLDEN_PLAN_NAME = 'Golden Link'
export const CLEAN_GOLDEN_PLAN_PRICE = 10

export const CLEAN_DOMAIN_PLAN_KEY = 'clean:domain'
export const CLEAN_DOMAIN_PLAN_NAME = 'Your Own Domain'
export const CLEAN_DOMAIN_PLAN_PRICE = 20

// Every Clean Link type, for the cart's add-on branches (addPlan
// and the stored-cart rebuild below treat all three the same way).
export const CLEAN_PLAN_KEYS = new Set([
  CLEAN_PLAN_KEY,
  CLEAN_GOLDEN_PLAN_KEY,
  CLEAN_DOMAIN_PLAN_KEY,
])

export function isCleanPlanKey(key) {
  return CLEAN_PLAN_KEYS.has(key)
}

export const DIRECT_PLAN_KEY = 'direct:website'
export const DIRECT_PLAN_NAME = 'Direct Upload'
export const DIRECT_PLAN_PRICE = 5

// Reports — a clear view of a shop's own orders and bookings, in a
// popup on the shop's Setup page. $5/month, first month free.
// Same add-on rules as Direct Upload: free for the rest of this
// month from a shop's Setup page, $5/month from the next payment,
// never in the bundle tiers. The 12 Business Systems only.
export const REPORTS_PLAN_KEY = 'reports:website'
export const REPORTS_PLAN_NAME = 'Reports'
export const REPORTS_PLAN_PRICE = 5

// Remove Branding — take the "Powered by Yently" banner off the
// bottom of a shop's page. $5/month, first month free. Same add-on
// rules as Direct Upload: free for the rest of this month from a
// shop's Setup page, $5/month from the next payment, never in the
// bundle tiers. The 21 folder-app systems only (the 12 Business
// Systems + the 9 Kids subjects): Store and Car sellers have no
// folder-app page and no banner to remove, so they are not here.
export const BRANDING_PLAN_KEY = 'branding:website'
export const BRANDING_PLAN_NAME = 'Remove Branding'
export const BRANDING_PLAN_PRICE = 5

// Cars — two ways to sell. Path A: one-time seller (an individual
// selling one car) — $5 per car, one time, no monthly commitment; one
// $5 order pays for ONE car listing, and another car needs another
// $5 order (the cart holds one of each plan max — repeat checkout
// per car, same rule as every other plan). Path B: YENTLY seller
// (a dealer) — $20/month, first month free, unlimited listings while
// subscribed; ends by cancellation in Admin → Systems Orders. Both
// are plain billable lines, so they count toward the bundle tiers
// like the other systems. The seller record (path + country) lives on
// car_sellers and is set by the admin when the seller is created
// (Admin → menu 2 → Cars → Sellers) — the plan keys only carry the
// price and the order row.
export const CAR_ONETIME_PLAN_KEY = 'car:onetime'
export const CAR_ONETIME_PLAN_NAME = 'One-time car listing'
export const CAR_ONETIME_PLAN_PRICE = 5

export const CAR_MONTHLY_PLAN_KEY = 'car:monthly'
export const CAR_MONTHLY_PLAN_NAME = 'YENTLY Car Seller — monthly'
export const CAR_MONTHLY_PLAN_PRICE = 20

export const KIDS_BASE_PRICE = 5
export const KIDS_INCLUDED_STUDENTS = 3
export const KIDS_EXTRA_KID_PRICE = 1

// Yently Kids Bundle — one plan for all 9 subjects. It REPLACES the
// 9 per-subject Kids plans, which left sale with the bundle (their
// keys are no longer in BUSINESS_PLANS, INSERT_BY_KEY or
// TABLE_BY_KEY). $5/month or $50/year for the first 3 students;
// each extra student is +$1/month or +$10/year. First month free,
// then the chosen term starts. One family login opens all 9
// subjects. The bundle line counts as ONE billable plan toward the
// bundle tiers (like one per-subject plan did before it).
export const KIDS_BUNDLE_PLAN_KEY = 'kids-bundle'
export const KIDS_BUNDLE_PLAN_NAME = 'Yently Kids Bundle'
export const KIDS_BUNDLE_MONTHLY_PRICE = 5
export const KIDS_BUNDLE_YEARLY_PRICE = 50
export const KIDS_BUNDLE_EXTRA_KID_YEARLY_PRICE = 10

export function isKidsBundlePlanKey(key) {
  return key === KIDS_BUNDLE_PLAN_KEY
}

// Normalise a stored or passed term: only 'yearly' survives,
// anything else is monthly.
export function normaliseBundleTerm(term) {
  return term === 'yearly' ? 'yearly' : 'monthly'
}

export const KIDS_MATH_PLAN_KEY = 'kids-math'
export const KIDS_MATH_PLAN_NAME = 'Kids Math page'
export const KIDS_MATH_PLAN_PRICE = KIDS_BASE_PRICE

export const KIDS_ENGLISH_PLAN_KEY = 'kids-english'
export const KIDS_ENGLISH_PLAN_NAME = 'Kids English page'
export const KIDS_ENGLISH_PLAN_PRICE = KIDS_BASE_PRICE

export const KIDS_ARABIC_PLAN_KEY = 'kids-arabic'
export const KIDS_ARABIC_PLAN_NAME = 'Kids Arabic page'
export const KIDS_ARABIC_PLAN_PRICE = KIDS_BASE_PRICE

export const KIDS_FRENCH_PLAN_KEY = 'kids-french'
export const KIDS_FRENCH_PLAN_NAME = 'Kids French page'
export const KIDS_FRENCH_PLAN_PRICE = KIDS_BASE_PRICE

export const KIDS_SPANISH_PLAN_KEY = 'kids-spanish'
export const KIDS_SPANISH_PLAN_NAME = 'Kids Spanish page'
export const KIDS_SPANISH_PLAN_PRICE = KIDS_BASE_PRICE

export const KIDS_SCIENCE_PLAN_KEY = 'kids-science'
export const KIDS_SCIENCE_PLAN_NAME = 'Kids Science page'
export const KIDS_SCIENCE_PLAN_PRICE = KIDS_BASE_PRICE

export const KIDS_GEOGRAPHY_PLAN_KEY = 'kids-geography'
export const KIDS_GEOGRAPHY_PLAN_NAME = 'Kids Geography page'
export const KIDS_GEOGRAPHY_PLAN_PRICE = KIDS_BASE_PRICE

export const KIDS_CODING_PLAN_KEY = 'kids-coding'
export const KIDS_CODING_PLAN_NAME = 'Kids Coding page'
export const KIDS_CODING_PLAN_PRICE = KIDS_BASE_PRICE

export const KIDS_READING_PLAN_KEY = 'kids-reading'
export const KIDS_READING_PLAN_NAME = 'Kids Reading page'
export const KIDS_READING_PLAN_PRICE = KIDS_BASE_PRICE

// Extra Students: one cart plan per subject, for a school that
// ALREADY has that subject's Kids page. Base price $0 — the line
// only adds student places, at $1/month each, so the line price is
// $1 x the number of places (see kidsExtraLinePrice). It is a
// separate plan from the Kids Bundle itself: the school's bundle
// price ($5/month or $50/year, first 3 students) is a different
// line, already in the cart or already paid for. No first month
// free on Extra Students lines.
// The places are free for the rest of this month — the new amount
// ($5 + $1 x places a month, or $50 + $10 x places a year) starts
// with the NEXT payment (see
// businessData.js); nothing is charged here, carts record orders +
// email only. (The Kids Bundle itself DOES have a first month free
// — that is the bundle line, not an Extra Students line.)
export const KIDS_EXTRA_MATH_PLAN_KEY = 'kids-extra-math'
export const KIDS_EXTRA_MATH_PLAN_NAME = 'Extra students — Kids Math page'
export const KIDS_EXTRA_MATH_PLAN_PRICE = 0

export const KIDS_EXTRA_ENGLISH_PLAN_KEY = 'kids-extra-english'
export const KIDS_EXTRA_ENGLISH_PLAN_NAME = 'Extra students — Kids English page'
export const KIDS_EXTRA_ENGLISH_PLAN_PRICE = 0

export const KIDS_EXTRA_ARABIC_PLAN_KEY = 'kids-extra-arabic'
export const KIDS_EXTRA_ARABIC_PLAN_NAME = 'Extra students — Kids Arabic page'
export const KIDS_EXTRA_ARABIC_PLAN_PRICE = 0

export const KIDS_EXTRA_FRENCH_PLAN_KEY = 'kids-extra-french'
export const KIDS_EXTRA_FRENCH_PLAN_NAME = 'Extra students — Kids French page'
export const KIDS_EXTRA_FRENCH_PLAN_PRICE = 0

export const KIDS_EXTRA_SPANISH_PLAN_KEY = 'kids-extra-spanish'
export const KIDS_EXTRA_SPANISH_PLAN_NAME = 'Extra students — Kids Spanish page'
export const KIDS_EXTRA_SPANISH_PLAN_PRICE = 0

export const KIDS_EXTRA_SCIENCE_PLAN_KEY = 'kids-extra-science'
export const KIDS_EXTRA_SCIENCE_PLAN_NAME = 'Extra students — Kids Science page'
export const KIDS_EXTRA_SCIENCE_PLAN_PRICE = 0

export const KIDS_EXTRA_GEOGRAPHY_PLAN_KEY = 'kids-extra-geography'
export const KIDS_EXTRA_GEOGRAPHY_PLAN_NAME = 'Extra students — Kids Geography page'
export const KIDS_EXTRA_GEOGRAPHY_PLAN_PRICE = 0

export const KIDS_EXTRA_CODING_PLAN_KEY = 'kids-extra-coding'
export const KIDS_EXTRA_CODING_PLAN_NAME = 'Extra students — Kids Coding page'
export const KIDS_EXTRA_CODING_PLAN_PRICE = 0

export const KIDS_EXTRA_READING_PLAN_KEY = 'kids-extra-reading'
export const KIDS_EXTRA_READING_PLAN_NAME = 'Extra students — Kids Reading page'
export const KIDS_EXTRA_READING_PLAN_PRICE = 0

// Per-subject Kids plans ($5/month each, first 3 students,
// +$1/month per extra student, no free month) — RETIRED from sale
// with the Yently Kids Bundle (see KIDS_BUNDLE_PLAN_KEY above).
// The constants, this set and isKidsPlanKey stay exported so older
// references keep compiling; the keys are no longer in
// BUSINESS_PLANS, so they can no longer be added to the cart and a
// stored line naming one is dropped on load.
export const KIDS_PLAN_KEYS = new Set([
  KIDS_MATH_PLAN_KEY,
  KIDS_ENGLISH_PLAN_KEY,
  KIDS_ARABIC_PLAN_KEY,
  KIDS_FRENCH_PLAN_KEY,
  KIDS_SPANISH_PLAN_KEY,
  KIDS_SCIENCE_PLAN_KEY,
  KIDS_GEOGRAPHY_PLAN_KEY,
  KIDS_CODING_PLAN_KEY,
  KIDS_READING_PLAN_KEY,
])

export function isKidsPlanKey(key) {
  return KIDS_PLAN_KEYS.has(key)
}

export const KIDS_EXTRA_PLAN_KEYS = new Set([
  KIDS_EXTRA_MATH_PLAN_KEY,
  KIDS_EXTRA_ENGLISH_PLAN_KEY,
  KIDS_EXTRA_ARABIC_PLAN_KEY,
  KIDS_EXTRA_FRENCH_PLAN_KEY,
  KIDS_EXTRA_SPANISH_PLAN_KEY,
  KIDS_EXTRA_SCIENCE_PLAN_KEY,
  KIDS_EXTRA_GEOGRAPHY_PLAN_KEY,
  KIDS_EXTRA_CODING_PLAN_KEY,
  KIDS_EXTRA_READING_PLAN_KEY,
])

export function isKidsExtraPlanKey(key) {
  return KIDS_EXTRA_PLAN_KEYS.has(key)
}

// System keys an add-on deep link may name (?shop=): every system
// in the shared list (src/lib/addonSystems.js — one row there adds
// the system here, in the dropdowns and in the owner-email labels
// too). Anything else falls back to a plain line (see
// DeepLinkCartAdder in App.jsx).
export const ADDON_SYSTEMS = ADDON_SYSTEM_KEYS

// System keys a Reports deep link may name (?shop=): the 12
// Business Systems ONLY (src/lib/addonSystems.js
// REPORTS_SYSTEM_KEYS). A Reports link naming a Kids school, Store
// or Cars falls back to a plain line — and the checkout insert
// refuses that line outright (see reportsData.js).
export const REPORTS_SYSTEMS = REPORTS_SYSTEM_KEYS

// System keys a Remove Branding deep link may name (?shop=): the
// 21 folder-app systems ONLY (src/lib/addonSystems.js
// BRANDING_SYSTEM_KEYS). A Remove Branding link naming Store or
// Cars falls back to a plain line — and the checkout insert
// refuses that line outright (see brandingData.js).
export const BRANDING_SYSTEMS = BRANDING_SYSTEM_KEYS

// The same list in dropdown shape, for the add-on pages.
export { ADDON_SYSTEM_OPTIONS }

// Monthly price of one Extra Students line: $1 per extra place.
// Base price is $0 — the school's $5/month base is a separate line.
export function kidsExtraLinePrice(extraKids) {
  const n = Math.max(0, Number(extraKids) || 0)
  return n * KIDS_EXTRA_KID_PRICE
}

// Monthly price of one Kids line: base $5 + $1 per extra student
// beyond the first 3. Non-Kids plans never carry extras. (Only
// stored Extra Students lines still use this path for the base
// plans; the bundle has its own price fn below.)
export function kidsLinePrice(extraKids) {
  const n = Math.max(0, Number(extraKids) || 0)
  return KIDS_BASE_PRICE + n * KIDS_EXTRA_KID_PRICE
}

// Price of the Kids Bundle line: $5/month or $50/year for the first
// 3 students, +$1/month or +$10/year per extra student beyond them.
export function kidsBundleLinePrice(extraKids, term) {
  const n = Math.max(0, Number(extraKids) || 0)
  if (term === 'yearly') return KIDS_BUNDLE_YEARLY_PRICE + n * KIDS_BUNDLE_EXTRA_KID_YEARLY_PRICE
  return KIDS_BUNDLE_MONTHLY_PRICE + n * KIDS_EXTRA_KID_PRICE
}

// Single source of truth for the thirty-three plans, keyed by plan key
// (24 billable + 9 Extra Students).
export const BUSINESS_PLANS = {
  [RESTAURANT_PLAN_KEY]: { key: RESTAURANT_PLAN_KEY, name: RESTAURANT_PLAN_NAME, price: RESTAURANT_PLAN_PRICE },
  [POS_PLAN_KEY]: { key: POS_PLAN_KEY, name: POS_PLAN_NAME, price: POS_PLAN_PRICE },
  [BARBERSHOP_PLAN_KEY]: { key: BARBERSHOP_PLAN_KEY, name: BARBERSHOP_PLAN_NAME, price: BARBERSHOP_PLAN_PRICE },
  [DEALER_PLAN_KEY]: { key: DEALER_PLAN_KEY, name: DEALER_PLAN_NAME, price: DEALER_PLAN_PRICE },
  [EMPLOYEE_PLAN_KEY]: { key: EMPLOYEE_PLAN_KEY, name: EMPLOYEE_PLAN_NAME, price: EMPLOYEE_PLAN_PRICE },
  [BODYSHOP_PLAN_KEY]: { key: BODYSHOP_PLAN_KEY, name: BODYSHOP_PLAN_NAME, price: BODYSHOP_PLAN_PRICE },
  [HOUSES_PLAN_KEY]: { key: HOUSES_PLAN_KEY, name: HOUSES_PLAN_NAME, price: HOUSES_PLAN_PRICE },
  [DOCTOR_PLAN_KEY]: { key: DOCTOR_PLAN_KEY, name: DOCTOR_PLAN_NAME, price: DOCTOR_PLAN_PRICE },
  [HOLIDAY_PLAN_KEY]: { key: HOLIDAY_PLAN_KEY, name: HOLIDAY_PLAN_NAME, price: HOLIDAY_PLAN_PRICE },
  [RENTALS_PLAN_KEY]: { key: RENTALS_PLAN_KEY, name: RENTALS_PLAN_NAME, price: RENTALS_PLAN_PRICE },
  [LAUNDRY_PLAN_KEY]: { key: LAUNDRY_PLAN_KEY, name: LAUNDRY_PLAN_NAME, price: LAUNDRY_PLAN_PRICE },
  [GYM_PLAN_KEY]: { key: GYM_PLAN_KEY, name: GYM_PLAN_NAME, price: GYM_PLAN_PRICE },
  [SAMPLE_PLAN_KEY]: { key: SAMPLE_PLAN_KEY, name: SAMPLE_PLAN_NAME, price: SAMPLE_PLAN_PRICE },
  [TV_PLAN_KEY]: { key: TV_PLAN_KEY, name: TV_PLAN_NAME, price: TV_PLAN_PRICE },
  [CHAT_PLAN_KEY]: { key: CHAT_PLAN_KEY, name: CHAT_PLAN_NAME, price: CHAT_PLAN_PRICE },
  [CLEAN_PLAN_KEY]: { key: CLEAN_PLAN_KEY, name: CLEAN_PLAN_NAME, price: CLEAN_PLAN_PRICE },
  [CLEAN_GOLDEN_PLAN_KEY]: { key: CLEAN_GOLDEN_PLAN_KEY, name: CLEAN_GOLDEN_PLAN_NAME, price: CLEAN_GOLDEN_PLAN_PRICE },
  [CLEAN_DOMAIN_PLAN_KEY]: { key: CLEAN_DOMAIN_PLAN_KEY, name: CLEAN_DOMAIN_PLAN_NAME, price: CLEAN_DOMAIN_PLAN_PRICE },
  [DIRECT_PLAN_KEY]: { key: DIRECT_PLAN_KEY, name: DIRECT_PLAN_NAME, price: DIRECT_PLAN_PRICE },
  [REPORTS_PLAN_KEY]: { key: REPORTS_PLAN_KEY, name: REPORTS_PLAN_NAME, price: REPORTS_PLAN_PRICE },
  [BRANDING_PLAN_KEY]: { key: BRANDING_PLAN_KEY, name: BRANDING_PLAN_NAME, price: BRANDING_PLAN_PRICE },
  [CAR_ONETIME_PLAN_KEY]: { key: CAR_ONETIME_PLAN_KEY, name: CAR_ONETIME_PLAN_NAME, price: CAR_ONETIME_PLAN_PRICE },
  [CAR_MONTHLY_PLAN_KEY]: { key: CAR_MONTHLY_PLAN_KEY, name: CAR_MONTHLY_PLAN_NAME, price: CAR_MONTHLY_PLAN_PRICE },
  // The 9 per-subject Kids plans left sale with the bundle — their
  // keys are deliberately NOT here (see the retired comment above
  // KIDS_PLAN_KEYS). The 9 Extra Students keys below stay until
  // Phase 8 retires /extra-students: that page and the Setup deep
  // links still add them.
  [KIDS_BUNDLE_PLAN_KEY]: { key: KIDS_BUNDLE_PLAN_KEY, name: KIDS_BUNDLE_PLAN_NAME, price: KIDS_BUNDLE_MONTHLY_PRICE },
  [KIDS_EXTRA_MATH_PLAN_KEY]: { key: KIDS_EXTRA_MATH_PLAN_KEY, name: KIDS_EXTRA_MATH_PLAN_NAME, price: KIDS_EXTRA_MATH_PLAN_PRICE },
  [KIDS_EXTRA_ENGLISH_PLAN_KEY]: { key: KIDS_EXTRA_ENGLISH_PLAN_KEY, name: KIDS_EXTRA_ENGLISH_PLAN_NAME, price: KIDS_EXTRA_ENGLISH_PLAN_PRICE },
  [KIDS_EXTRA_ARABIC_PLAN_KEY]: { key: KIDS_EXTRA_ARABIC_PLAN_KEY, name: KIDS_EXTRA_ARABIC_PLAN_NAME, price: KIDS_EXTRA_ARABIC_PLAN_PRICE },
  [KIDS_EXTRA_FRENCH_PLAN_KEY]: { key: KIDS_EXTRA_FRENCH_PLAN_KEY, name: KIDS_EXTRA_FRENCH_PLAN_NAME, price: KIDS_EXTRA_FRENCH_PLAN_PRICE },
  [KIDS_EXTRA_SPANISH_PLAN_KEY]: { key: KIDS_EXTRA_SPANISH_PLAN_KEY, name: KIDS_EXTRA_SPANISH_PLAN_NAME, price: KIDS_EXTRA_SPANISH_PLAN_PRICE },
  [KIDS_EXTRA_SCIENCE_PLAN_KEY]: { key: KIDS_EXTRA_SCIENCE_PLAN_KEY, name: KIDS_EXTRA_SCIENCE_PLAN_NAME, price: KIDS_EXTRA_SCIENCE_PLAN_PRICE },
  [KIDS_EXTRA_GEOGRAPHY_PLAN_KEY]: { key: KIDS_EXTRA_GEOGRAPHY_PLAN_KEY, name: KIDS_EXTRA_GEOGRAPHY_PLAN_NAME, price: KIDS_EXTRA_GEOGRAPHY_PLAN_PRICE },
  [KIDS_EXTRA_CODING_PLAN_KEY]: { key: KIDS_EXTRA_CODING_PLAN_KEY, name: KIDS_EXTRA_CODING_PLAN_NAME, price: KIDS_EXTRA_CODING_PLAN_PRICE },
  [KIDS_EXTRA_READING_PLAN_KEY]: { key: KIDS_EXTRA_READING_PLAN_KEY, name: KIDS_EXTRA_READING_PLAN_NAME, price: KIDS_EXTRA_READING_PLAN_PRICE },
}

// Bundle discount — pure math, no new state. The twenty-four
// billable plans count: 2 plans in the cart = 10% off the
// total, 3 plans = 15%, 4 or more = 20%. Extra Students lines do
// NOT count toward the tiers and are NOT discounted — they only add
// places to a school that already pays its Kids Bundle price, so
// discounting them would discount the same school twice. Clean Link, Direct
// Upload, Reports, TV Gallery, Live Chat and Remove Branding
// add-on lines (isAddon,
// from a shop's Setup page) behave
// the same way: they only add to a payment the customer already
// has (Clean Link $5/month, Golden Link $10/month, Your Own Domain
// $20/month, Direct Upload $5/month, Reports $5/month, TV Gallery
// $2/month, Live Chat $3/month, Remove Branding $5/month, first
// month free). Their amounts
// ARE still in the totals the customer sees: listTotal is the
// billable list plus the extra lines, savings is the discount on the
// billable list only, and total is billable-after-discount plus the
// extra lines in full. count is the number of billable (non-extra)
// lines. The discount is cart-level display only: each order row
// still keeps its plan's list price (see businessData.js), because
// no money is collected yet — carts record orders + email only
// until the bank is connected. Money is rounded to 2 decimals.
// The tier counts CART LINES (plans), not students: a Kids line
// with extra kids still counts as one plan, and its extras are
// already inside its line price, so they get the same tier rate.
export function bundleFor(cart) {
  const items = Array.isArray(cart) ? cart : []
  const billable = items.filter(i => !isKidsExtraPlanKey(i.key) && !i.isAddon)
  const extras = items.filter(i => isKidsExtraPlanKey(i.key) || i.isAddon)
  const count = billable.length
  const rate = count >= 4 ? 0.20 : count === 3 ? 0.15 : count === 2 ? 0.10 : 0
  const billableList = Math.round(billable.reduce((s, i) => s + (Number(i.price) || 0), 0) * 100) / 100
  const extraSum = Math.round(extras.reduce((s, i) => s + (Number(i.price) || 0), 0) * 100) / 100
  const listTotal = Math.round((billableList + extraSum) * 100) / 100
  const savings = Math.round(billableList * rate * 100) / 100
  const total = Math.round((billableList - savings + extraSum) * 100) / 100
  return { count, rate, listTotal, savings, total }
}

// Split a bundle's totals by billing period, for the cart page and
// the owner-email bundle note. A yearly Kids Bundle line is $/year,
// a one-time car line is one-time, everything else is $/month —
// mixing them into one "Total: $X/month" would be wrong. The same
// bundle rate applies to each part, and the monthly part is derived
// from the bundle total so rounding can never drift (the same trick
// the old one-time split used). Each part carries its own list,
// total and savings in its own period.
export function bundleTotalsByTerm(bundle, items) {
  const list = Array.isArray(items) ? items : []
  const rate = bundle && typeof bundle.rate === 'number' ? bundle.rate : 0
  const sum = (arr) => Math.round(arr.reduce((s, i) => s + (Number(i.price) || 0), 0) * 100) / 100
  const part = (arr) => {
    const l = sum(arr)
    return { list: l, total: Math.round(l * (1 - rate) * 100) / 100, savings: Math.round(l * rate * 100) / 100 }
  }
  const monthlyArr = list.filter(i => i.key !== CAR_ONETIME_PLAN_KEY && i.term !== 'yearly')
  const yearlyArr = list.filter(i => i.term === 'yearly')
  const oneTimeArr = list.filter(i => i.key === CAR_ONETIME_PLAN_KEY)
  const yearly = part(yearlyArr)
  const oneTime = part(oneTimeArr)
  const total = bundle && typeof bundle.total === 'number' ? bundle.total : 0
  const monthly = { ...part(monthlyArr), total: Math.round((total - yearly.total - oneTime.total) * 100) / 100 }
  return {
    rate,
    monthly, yearly, oneTime,
    hasMonthly: monthlyArr.length > 0,
    hasYearly: yearlyArr.length > 0,
    hasOneTime: oneTimeArr.length > 0,
  }
}

export function BusinessCartProvider({ children }) {
  // lastOrder survives the cart being cleared, so the order
  // confirmation stays on screen after checkout (same pattern as the
  // shopping cart's lastOrder).
  const [lastOrder, setLastOrder] = useState(null)
  const [cart, setCartState] = useState(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY))
      if (!Array.isArray(raw)) return []
      // Keep only known plans, one of each max; rebuild each line from
      // BUSINESS_PLANS so a stale stored name or price never survives.
      // A stored extraKids survives only on the Kids Bundle line and
      // Extra Students lines, and the line price is recomputed from it
      // (Bundle: $5/month or $50/year + $1/month or $10/year per extra
      // kid; Extra Students: $1 per place). A stored term survives
      // only on the Bundle line ('yearly' or 'monthly'). A stored
      // schoolSlug survives only on Extra Students lines. A stored
      // per-subject Kids line (kids-math, …) is dropped here — those
      // plans left sale with the bundle.
      // A stored Clean Link add-on (isAddon + cleanSystem +
      // cleanShopSlug + cleanSlug) survives only on a Clean Link,
      // Golden Link or Your Own Domain line whose system is in the
      // shared list. A stored Direct Upload add-on (isAddon +
      // directSystem + directShopSlug) survives the same way on a
      // Direct Upload line. A stored Reports add-on (isAddon +
      // reportsSystem + reportsShopSlug) survives the same way on
      // a Reports line — and only when the system is one of the 12
      // Business Systems (REPORTS_SYSTEMS): a stored line naming a
      // Kids school, Store or Cars loses its add-on fields here and
      // is refused again at checkout (see reportsData.js). A stored
      // TV Gallery add-on (isAddon + tvSystem + tvShopSlug)
      // survives the same way on a TV Gallery line — 12 Business
      // Systems only, like Reports. A stored Live Chat add-on
      // (isAddon + chatSystem + chatShopSlug) survives the same way
      // on a Live Chat line — any of the 23 add-on systems, like
      // Direct Upload. A stored Remove Branding add-on (isAddon +
      // brandingSystem + brandingShopSlug) survives the same way on
      // a Remove Branding line — any of the 21 folder-app systems,
      // like the banner itself. The line price is rebuilt from
      // BUSINESS_PLANS, so an old $2 Clean Link add-on line
      // reprices to $5 on the next load — that is the new price,
      // not a stored mistake.
      const seen = new Set()
      const items = []
      for (const i of raw) {
        if (!i || !BUSINESS_PLANS[i.key] || seen.has(i.key)) continue
        seen.add(i.key)
        const plan = BUSINESS_PLANS[i.key]
        const isExtra = isKidsExtraPlanKey(plan.key)
        const isBundle = isKidsBundlePlanKey(plan.key)
        const extraKids = (isBundle || isExtra) ? Math.max(0, Number(i.extraKids) || 0) : 0
        const term = isBundle ? normaliseBundleTerm(i.term) : undefined
        const isCleanAddon = CLEAN_PLAN_KEYS.has(plan.key) && i.isAddon === true && typeof i.cleanSystem === 'string' && ADDON_SYSTEMS.has(i.cleanSystem)
        const isDirectAddon = plan.key === DIRECT_PLAN_KEY && i.isAddon === true && typeof i.directSystem === 'string' && ADDON_SYSTEMS.has(i.directSystem)
        const isReportsAddon = plan.key === REPORTS_PLAN_KEY && i.isAddon === true && typeof i.reportsSystem === 'string' && REPORTS_SYSTEMS.has(i.reportsSystem)
        const isTvAddon = plan.key === TV_PLAN_KEY && i.isAddon === true && typeof i.tvSystem === 'string' && REPORTS_SYSTEMS.has(i.tvSystem)
        const isChatAddon = plan.key === CHAT_PLAN_KEY && i.isAddon === true && typeof i.chatSystem === 'string' && ADDON_SYSTEMS.has(i.chatSystem)
        const isBrandingAddon = plan.key === BRANDING_PLAN_KEY && i.isAddon === true && typeof i.brandingSystem === 'string' && BRANDING_SYSTEMS.has(i.brandingSystem)
        items.push({
          key: plan.key,
          name: plan.name,
          price: isExtra ? kidsExtraLinePrice(extraKids) : isBundle ? kidsBundleLinePrice(extraKids, term) : extraKids > 0 ? kidsLinePrice(extraKids) : plan.price,
          extraKids,
          ...(isBundle ? { term } : {}),
          ...(isExtra ? { schoolSlug: String(i.schoolSlug || '') } : {}),
          ...(isCleanAddon ? { isAddon: true, cleanSystem: i.cleanSystem, cleanShopSlug: String(i.cleanShopSlug || ''), cleanSlug: String(i.cleanSlug || i.cleanShopSlug || '') } : {}),
          ...(isDirectAddon ? { isAddon: true, directSystem: i.directSystem, directShopSlug: String(i.directShopSlug || '') } : {}),
          ...(isReportsAddon ? { isAddon: true, reportsSystem: i.reportsSystem, reportsShopSlug: String(i.reportsShopSlug || '') } : {}),
          ...(isTvAddon ? { isAddon: true, tvSystem: i.tvSystem, tvShopSlug: String(i.tvShopSlug || '') } : {}),
          ...(isChatAddon ? { isAddon: true, chatSystem: i.chatSystem, chatShopSlug: String(i.chatShopSlug || '') } : {}),
          ...(isBrandingAddon ? { isAddon: true, brandingSystem: i.brandingSystem, brandingShopSlug: String(i.brandingShopSlug || '') } : {}),
        })
      }
      return items
    } catch {
      return []
    }
  })

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cart)) } catch { /* ignore */ }
  }, [cart])

  const count = cart.length

  // Adding a plan already in the cart is a no-op — one of each max —
  // EXCEPT Extra Students lines (see below) and Clean Link /
  // Golden Link / Your Own Domain / Direct Upload / Reports / TV
  // Gallery / Live Chat / Remove Branding add-on lines (also
  // below). extraKids only applies
  // to the Kids Bundle line: the number of students beyond the first
  // 3, folded into the line price (+$1/month or +$10/year each).
  // opts.term only applies to the Bundle line: 'monthly' or 'yearly'
  // (default monthly). schoolSlug only applies to Extra
  // Students lines: the school the places are for. opts only applies
  // to add-on lines: { isAddon, cleanSystem, cleanShopSlug,
  // cleanSlug } for a Clean Link, Golden Link or Your Own Domain
  // line, { isAddon, directSystem, directShopSlug } for a Direct
  // Upload line, { isAddon, reportsSystem, reportsShopSlug } for a
  // Reports line, { isAddon, tvSystem, tvShopSlug } for a TV
  // Gallery line, { isAddon, chatSystem, chatShopSlug } for a Live
  // Chat line, { isAddon, brandingSystem, brandingShopSlug } for a
  // Remove Branding line — all from a shop's Setup page.
  const addPlan = (key, extraKids = 0, schoolSlug = '', opts = {}) => {
    const plan = BUSINESS_PLANS[key]
    if (!plan) return
    const slug = String(schoolSlug || '').trim()
    if (isKidsExtraPlanKey(key)) {
      // For an extra line the count IS the number of extra places.
      // A new line with no count given starts at 1 place (the deep
      // link from a school's Setup page and the /extra-students page
      // both start at 1); the cart stepper can take it down to 0
      // afterwards. A line already in the cart is NOT a no-op: the
      // deep link refreshes its school slug (when one was given) and
      // keeps the LARGER of the existing and new counts, so
      // re-tapping the Setup link never shrinks a count the customer
      // already picked.
      let n = Math.max(0, Number(extraKids) || 0)
      setLastOrder(null)
      setCartState(c => {
        const existing = c.find(i => i.key === key)
        if (!existing) {
          if (n === 0) n = 1
          return [...c, { key: plan.key, name: plan.name, price: kidsExtraLinePrice(n), extraKids: n, schoolSlug: slug }]
        }
        const merged = Math.max(Number(existing.extraKids) || 0, n)
        return c.map(i => (i.key === key ? { ...i, extraKids: merged, price: kidsExtraLinePrice(merged), schoolSlug: slug || i.schoolSlug || '' } : i))
      })
      return
    }
    if (CLEAN_PLAN_KEYS.has(key) && opts.isAddon === true && ADDON_SYSTEMS.has(opts.cleanSystem)) {
      // A Clean Link, Golden Link or Your Own Domain add-on from a
      // shop's Setup page: the line carries the system + slug so
      // checkout can write the order row (no localStorage
      // side-channel). A billable (ad-page) line of the same type
      // already in the cart is left alone — an add-on never
      // overwrites it — and an add-on line already in the cart just
      // refreshes its fields, so re-tapping the Setup link never
      // duplicates the line. The plan key itself says which type it
      // is, so the same branch serves all three.
      const cleanSlug = String(opts.cleanSlug || opts.cleanShopSlug || '').trim()
      const shopSlug = String(opts.cleanShopSlug || '').trim()
      if (!shopSlug || !cleanSlug) return
      setLastOrder(null)
      setCartState(c => {
        const existing = c.find(i => i.key === key)
        if (!existing) return [...c, { key: plan.key, name: plan.name, price: plan.price, extraKids: 0, isAddon: true, cleanSystem: opts.cleanSystem, cleanShopSlug: shopSlug, cleanSlug }]
        if (!existing.isAddon) return c
        return c.map(i => (i.key === key ? { ...i, isAddon: true, cleanSystem: opts.cleanSystem, cleanShopSlug: shopSlug, cleanSlug } : i))
      })
      return
    }
    if (key === DIRECT_PLAN_KEY && opts.isAddon === true && ADDON_SYSTEMS.has(opts.directSystem)) {
      // A Direct Upload add-on from a shop's Setup page: the line
      // carries the system + slug so checkout can write the order
      // row's note and email (direct_upload_order has no system /
      // shop_slug columns — see businessData.js). A billable
      // (ad-page) Direct Upload line already in the cart is left
      // alone — an add-on never overwrites it — and an add-on line
      // already in the cart just refreshes its fields, so re-tapping
      // the Setup link never duplicates the line.
      const shopSlug = String(opts.directShopSlug || '').trim()
      if (!shopSlug) return
      setLastOrder(null)
      setCartState(c => {
        const existing = c.find(i => i.key === key)
        if (!existing) return [...c, { key: plan.key, name: plan.name, price: plan.price, extraKids: 0, isAddon: true, directSystem: opts.directSystem, directShopSlug: shopSlug }]
        if (!existing.isAddon) return c
        return c.map(i => (i.key === key ? { ...i, isAddon: true, directSystem: opts.directSystem, directShopSlug: shopSlug } : i))
      })
      return
    }
    if (key === REPORTS_PLAN_KEY && opts.isAddon === true && REPORTS_SYSTEMS.has(opts.reportsSystem)) {
      // A Reports add-on from a shop's Setup page: the line carries
      // the system + slug so checkout can write the order row's
      // note and email (reports_order has no system / shop_slug
      // columns — see businessData.js). The system must be one of
      // the 12 Business Systems (REPORTS_SYSTEMS, not
      // ADDON_SYSTEMS): a Kids school, Store or Cars never reaches
      // this branch, so a hand-built Setup link for one falls
      // through to a plain line — and the checkout insert refuses
      // that line outright (see reportsData.js). A billable
      // (ad-page) Reports line already in the cart is left alone —
      // an add-on never overwrites it — and an add-on line already
      // in the cart just refreshes its fields, so re-tapping the
      // Setup link never duplicates the line.
      const shopSlug = String(opts.reportsShopSlug || '').trim()
      if (!shopSlug) return
      setLastOrder(null)
      setCartState(c => {
        const existing = c.find(i => i.key === key)
        if (!existing) return [...c, { key: plan.key, name: plan.name, price: plan.price, extraKids: 0, isAddon: true, reportsSystem: opts.reportsSystem, reportsShopSlug: shopSlug }]
        if (!existing.isAddon) return c
        return c.map(i => (i.key === key ? { ...i, isAddon: true, reportsSystem: opts.reportsSystem, reportsShopSlug: shopSlug } : i))
      })
      return
    }
    if (key === TV_PLAN_KEY && opts.isAddon === true && REPORTS_SYSTEMS.has(opts.tvSystem)) {
      // A TV Gallery add-on from a shop's Setup page: exactly like
      // Reports — the line carries the system + slug so checkout
      // can write the order row's note and email
      // (tv_gallery_order has no system / shop_slug columns — see
      // businessData.js). The system must be one of the 12
      // Business Systems (REPORTS_SYSTEMS, not ADDON_SYSTEMS): a
      // Kids school, Store or Cars never reaches this branch, so a
      // hand-built Setup link for one falls through to a plain line
      // — and the checkout insert refuses that line outright (see
      // tvGalleryData.js). A billable (ad-page) TV Gallery line
      // already in the cart is left alone — an add-on never
      // overwrites it — and an add-on line already in the cart just
      // refreshes its fields, so re-tapping the Setup link never
      // duplicates the line.
      const shopSlug = String(opts.tvShopSlug || '').trim()
      if (!shopSlug) return
      setLastOrder(null)
      setCartState(c => {
        const existing = c.find(i => i.key === key)
        if (!existing) return [...c, { key: plan.key, name: plan.name, price: plan.price, extraKids: 0, isAddon: true, tvSystem: opts.tvSystem, tvShopSlug: shopSlug }]
        if (!existing.isAddon) return c
        return c.map(i => (i.key === key ? { ...i, isAddon: true, tvSystem: opts.tvSystem, tvShopSlug: shopSlug } : i))
      })
      return
    }
    if (key === CHAT_PLAN_KEY && opts.isAddon === true && ADDON_SYSTEMS.has(opts.chatSystem)) {
      // A Live Chat add-on from a shop's Setup page: exactly like
      // Direct Upload — the line carries the system + slug so
      // checkout can write the order row's note and email
      // (live_chat_order has no system / shop_slug columns — see
      // businessData.js). A billable (ad-page) Live Chat line
      // already in the cart is left alone — an add-on never
      // overwrites it — and an add-on line already in the cart just
      // refreshes its fields, so re-tapping the Setup link never
      // duplicates the line.
      const shopSlug = String(opts.chatShopSlug || '').trim()
      if (!shopSlug) return
      setLastOrder(null)
      setCartState(c => {
        const existing = c.find(i => i.key === key)
        if (!existing) return [...c, { key: plan.key, name: plan.name, price: plan.price, extraKids: 0, isAddon: true, chatSystem: opts.chatSystem, chatShopSlug: shopSlug }]
        if (!existing.isAddon) return c
        return c.map(i => (i.key === key ? { ...i, isAddon: true, chatSystem: opts.chatSystem, chatShopSlug: shopSlug } : i))
      })
      return
    }
    if (key === BRANDING_PLAN_KEY && opts.isAddon === true && BRANDING_SYSTEMS.has(opts.brandingSystem)) {
      // A Remove Branding add-on from a shop's Setup page: exactly
      // like Reports — the line carries the system + slug so
      // checkout can write the order row's note and email
      // (branding_order has no system / shop_slug columns — see
      // businessData.js). The system must be one of the 21
      // folder-app systems (BRANDING_SYSTEMS, not ADDON_SYSTEMS):
      // Store or Cars never reaches this branch, so a hand-built
      // Setup link for one falls through to a plain line — and the
      // checkout insert refuses that line outright (see
      // brandingData.js). A billable (ad-page) Remove Branding line
      // already in the cart is left alone — an add-on never
      // overwrites it — and an add-on line already in the cart just
      // refreshes its fields, so re-tapping the Setup link never
      // duplicates the line.
      const shopSlug = String(opts.brandingShopSlug || '').trim()
      if (!shopSlug) return
      setLastOrder(null)
      setCartState(c => {
        const existing = c.find(i => i.key === key)
        if (!existing) return [...c, { key: plan.key, name: plan.name, price: plan.price, extraKids: 0, isAddon: true, brandingSystem: opts.brandingSystem, brandingShopSlug: shopSlug }]
        if (!existing.isAddon) return c
        return c.map(i => (i.key === key ? { ...i, isAddon: true, brandingSystem: opts.brandingSystem, brandingShopSlug: shopSlug } : i))
      })
      return
    }
    const isBundle = isKidsBundlePlanKey(key)
    const kids = (isKidsPlanKey(key) || isBundle) ? Math.max(0, Number(extraKids) || 0) : 0
    const term = isBundle ? normaliseBundleTerm(opts.term) : undefined
    setLastOrder(null)
    setCartState(c => (c.some(i => i.key === key) ? c : [...c, { key: plan.key, name: plan.name, price: isBundle ? kidsBundleLinePrice(kids, term) : kids > 0 ? kidsLinePrice(kids) : plan.price, extraKids: kids, ...(isBundle ? { term } : {}) }]))
  }

  // Change the extra-student count on the Kids Bundle line already
  // in the cart (from the ad-page stepper or the cart line itself),
  // or the number of places on an Extra Students line (from the cart
  // line itself). The line price is recomputed — for the Bundle line
  // with the line's own term, so a yearly line stays yearly; the
  // plan still counts once for the bundle tiers — and an Extra
  // Students line never counts toward them at all. A Clean Link,
  // Golden Link, Your Own Domain, Direct Upload, Reports, TV
  // Gallery, Live Chat or Remove Branding add-on
  // line (isAddon, from a shop's
  // Setup page) behaves the same way: it never counts toward the
  // tiers and is never discounted — it only adds to a payment the
  // customer already has. An Extra Students count may go down
  // to 0 (a 0-place line is skipped at checkout, see
  // businessData.js). A no-op for other plans and unknown keys.
  const updateExtraKids = (key, extraKids) => {
    const plan = BUSINESS_PLANS[key]
    if (!plan || (!isKidsPlanKey(key) && !isKidsBundlePlanKey(key) && !isKidsExtraPlanKey(key))) return
    const n = Math.max(0, Number(extraKids) || 0)
    if (isKidsExtraPlanKey(key)) {
      setCartState(c => c.map(i => (i.key === key ? { ...i, extraKids: n, price: kidsExtraLinePrice(n) } : i)))
      return
    }
    if (isKidsBundlePlanKey(key)) {
      setCartState(c => c.map(i => (i.key === key ? { ...i, extraKids: n, price: kidsBundleLinePrice(n, normaliseBundleTerm(i.term)) } : i)))
      return
    }
    setCartState(c => c.map(i => (i.key === key ? { ...i, extraKids: n, price: kidsLinePrice(n) } : i)))
  }

  // Change the billing term on the Kids Bundle line already in the
  // cart (from the ad-page toggle or the cart line itself). The line
  // price is recomputed for the new term; the extra-kid count stays.
  // A no-op for other plans and unknown keys.
  const updateBundleTerm = (key, term) => {
    if (key !== KIDS_BUNDLE_PLAN_KEY) return
    const next = normaliseBundleTerm(term)
    setCartState(c => c.map(i => (i.key === key ? { ...i, term: next, price: kidsBundleLinePrice(Number(i.extraKids) || 0, next) } : i)))
  }

  const removePlan = (key) => setCartState(c => c.filter(i => i.key !== key))

  const hasPlan = (key) => cart.some(i => i.key === key)

  const clearCart = () => setCartState([])

  return (
    <BusinessCartCtx.Provider value={{ cart, count, addPlan, updateExtraKids, updateBundleTerm, removePlan, hasPlan, clearCart, lastOrder, setLastOrder }}>
      {children}
    </BusinessCartCtx.Provider>
  )
}

export function useBusinessCart() {
  const ctx = useContext(BusinessCartCtx)
  if (!ctx) throw new Error('useBusinessCart must be used inside BusinessCartProvider')
  return ctx
}
