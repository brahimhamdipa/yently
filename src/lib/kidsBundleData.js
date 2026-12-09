import { submitAndNotify } from './notify'

// Data layer for Yently Kids Bundle orders. Mirrors
// insertKidsMathOrder: the order row is insert-only for visitors
// (customer PII), and placing it emails the owner, who then creates
// the family's bundle account (one login for all 9 subjects) by hand.
// No payment is taken here. The row lands in kids_bundle_order with
// term ('monthly'/'yearly') and extra_kids (see businessData.js).
export async function insertKidsBundleOrder(data, emailExtras) {
  return submitAndNotify({
    table: 'kids_bundle_order',
    data,
    subject: `New Yently Kids Bundle order — ${data.customer_name}`,
    emailExtras,
  })
}
