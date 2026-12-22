import { supabase } from './supabaseClient'

// Yently Customer Agreement — one source of truth for the text, the
// version and the signature call. The full text lives here so the
// checkout box, the standalone /agreement page and the admin welcome
// email all show exactly the same agreement. Bump the version (and
// the date) whenever the text changes — old signatures stay on the
// version they signed.
export const AGREEMENT_VERSION = 'v4'
export const AGREEMENT_DATE = '2026-12-22'

export const AGREEMENT_SECTIONS = [
  {
    title: '1. What Yently provides',
    body: [
      'Yently builds, hosts and runs a web page (a "system") for your business — for example a restaurant ordering page, a point-of-sale page, a barbershop booking page, a dealer page, or a Yently Kids school page — plus any add-ons you order, such as a Clean Link, a Golden Link, Your Own Domain, Direct Upload, Live Chat or a TV Gallery.',
      'Your page is yours to use for your own business. Yently keeps it online, backs it up as part of running the service, and helps you set it up. What you put on the page — your menu, your prices, your photos, your staff, your students — is your content and your responsibility.',
    ],
  },
  {
    title: '2. Prices and payment',
    body: [
      'Prices are listed on yently.com and are in US dollars, per month or per year, per system or add-on. Our promise: we intend to never raise your price. We built Yently to be the system you can rely on, not one that raises prices on you — your price stays as agreed for the whole period you have paid for, and it never changes in the middle of a paid month or year. If extreme costs ever force a change, it will be reasonable, Yently will tell you at least 3 months before, and the new price will apply only from your next renewal. You can cancel free of charge any time before it takes effect.',
      'No payment is taken before Yently officially opens for payments. While Yently is not yet taking payments, your order is an expression of interest: Yently sets your page up, and payment starts when Yently begins collecting payments and tells you how to pay. If a payment method is ever needed, Yently will ask for it — Yently never takes money without telling you first.',
      'When payments have started, your amount is charged at the start of each month or year, for that month or year. Bundle discounts, free months and extra-student charges are as listed on the page where you ordered.',
      'Prices do not include tax. If tax applies to your Yently service where you are, it is added as the law requires. Taxes on what you sell to your own customers — for example sales tax — are yours to collect and pay, as they are for any business.',
    ],
  },
  {
    title: '3. Free first month',
    body: [
      'Where a system or add-on says "first month free", the first month costs nothing. The free month starts when your page is set up. The Yently Kids Bundle\'s first month is free too — the free month comes first, then your chosen monthly or yearly term starts.',
      'Add-ons bought later (for example a Clean Link added to a page you already have) are free for the rest of the current month and join your existing monthly amount from the next payment.',
    ],
  },
  {
    title: '4. Cancellation — free, any time',
    body: [
      'You can cancel any system or add-on at any time, free of charge — there is no cancellation fee and no minimum term. Tell Yently, or use the cancellation form on the order tracking page.',
      'When you cancel, your page stays live until the end of the period you have already paid for, and no further charges are made. The current month or year is not refunded unless Yently agrees otherwise. If you cancel during a free month, nothing is charged at all.',
      'After your page goes offline, your records — orders, bookings, customers and the rest of your business data — stay available to you on request for 90 days, so you can ask Yently for a copy. After those 90 days, Yently may delete them.',
    ],
  },
  {
    title: '5. If something goes wrong with use of a page',
    body: [
      'Yently wants your page running and earning for you, so if something looks wrong — for example suspicious activity, misuse, spam, impersonation, or a missed payment — Yently will contact you first where possible and give you a chance to put it right.',
      'Yently may suspend a page right away, without waiting, only where it reasonably believes there is illegal or harmful content, abuse that harms others, or a security risk to you, your customers or Yently. If a page is suspended, Yently will tell you why and what needs to happen for it to come back. If a service is ended because of misuse, the current month is not refunded.',
      'Yently may also end a service if the service itself is discontinued (see section 8). If Yently ends a service for a reason that is not your fault, Yently will tell you in advance where possible and will not charge you for any month after the service ends.',
    ],
  },
  {
    title: '6. Acceptable use',
    body: [
      'You agree to use your page only for lawful purposes. You must not put illegal, harmful, misleading, defamatory or hateful content on your page; send spam or unsolicited messages through it; impersonate any person or business; pretend to be Yently; resell, rent out or give away your Yently page or your access to it; or try to break, overload or misuse Yently\'s systems.',
      'You are responsible for everything that happens on your page under your logins — including what your staff, your team or anyone you share a password with does. Keep your passwords private and tell Yently at once if you think someone else has them.',
    ],
  },
  {
    title: '7. Your content and your responsibility',
    body: [
      'You own your content: your business name, menu, prices, photos, descriptions, staff lists and student lists. You are responsible for it being true, lawful and yours to use — including that you have the right to use every photo and every word you upload, that your prices and offers are correct, and that your business follows the laws where it operates (for example food, tax and consumer rules).',
      'Yently is not responsible for your content, your prices, your products, your bookings or your sales. If a customer of yours has a problem with what you sold or promised, that is between you and them.',
    ],
  },
  {
    title: '8. Changes to the service',
    body: [
      'Yently keeps improving your page — fixing problems, meeting legal requirements, and replacing old features with better ones. Small improvements can arrive at any time. For a bigger change that affects your page, Yently will tell you at least 30 days in advance where possible. If a feature you paid for is removed, Yently will offer a replacement or stop charging you for it.',
    ],
  },
  {
    title: '9. Keeping your page running',
    body: [
      'Yently works hard to keep your system running well, and if something breaks, Yently will fix it as quickly as it reasonably can. Like any online service, Yently cannot promise the page will never have a problem — no honest service can — but keeping your page up is the job, and it is treated that way.',
      'Your information is stored safely as part of running the service. You can view and print your records at any time from your page, and you can ask Yently for a copy of your data whenever you like. It is your business data, not Yently\'s.',
    ],
  },
  {
    title: '10. If something causes you a loss',
    body: [
      'If Yently makes a mistake, Yently will put it right where it can. Where money is owed, Yently\'s total responsibility to you for any claim about the service is limited to the amounts you actually paid to Yently in the 12 months before the claim. Yently is not responsible for lost profits, lost sales or other indirect losses — for example, a busy day that went badly because a page was down.',
      'Nothing in this agreement limits responsibility that cannot be limited by law.',
    ],
  },
  {
    title: '11. Data and privacy',
    body: [
      'Yently stores the information needed to run your page: your name, email, phone, your page\'s content, orders, bookings and messages. Yently uses it only to provide the service, to support you, and to contact you about your pages and payments. Yently does not sell your information.',
      'Yently\'s administrators can access your shop data when helping you — for example to fix a problem, approve a change, or help you recover access if you are locked out. So that help is always possible, your setup passwords are kept where Yently support can reach them. You can change your passwords yourself at any time, and you should whenever someone who had them no longer needs them.',
      'You are responsible for the personal information you collect from your own customers and students on your page, and for handling it lawfully.',
    ],
  },
  {
    title: '12. Help and support',
    body: [
      'Every system comes with a complete guide — documents and PDF guides you can keep, and videos that show each step. If you still need help, message Yently by email or WhatsApp and Yently will answer as quickly as it reasonably can during its working hours.',
      'Support is in writing and by guide and video, so you always have the answer saved where you can find it again. Live phone or video calls are not part of the service and are not promised.',
    ],
  },
  {
    title: '13. Card Payments',
    body: [
      'Card Payments lets you accept card payments from your customers, with or without a Yently system. There is no monthly fee for Card Payments. You pay one clear percentage per sale: 3.7% + 5¢ of each card sale, all-in — that is the whole charge for taking the card, with nothing added later.',
      'When your card sales in a month pass $20,000, your rate drops to 3.45% + 5¢ from the following month, and stays at the lower rate while your monthly card sales stay above $20,000. This happens automatically — no contract, no asking.',
      'Card readers are bought once, at the same price Yently pays: the mobile reader is $59, and the cellular-ready terminal is $299. If you want the terminal to work without WiFi — for example on a food truck — its built-in data is an optional $10 per month, only while you keep it on.',
      'Your card money is paid into your bank account. The first payout takes about one to two weeks to reach your bank; after that, payouts arrive in about two business days.',
      'Your bank details and ID are entered only with Stripe, the payment company that moves the money, on Stripe\'s secure pages. Yently never sees, asks for, or stores your bank account number or ID documents.',
    ],
  },
  {
    title: '14. Setup services',
    body: [
      'If you order done-for-you setup, Yently builds your page for you from the information you send through the setup form — your menu or price list, photos, hours and details. System setup is $149 one time ($249 for a large setup), Google presence setup is $199 one time, and both together are $299. The exact price is confirmed before you pay.',
      'One round of corrections is included, so you can check everything and ask for fixes. After handover, the complete guide and message support in section 12 are yours as with every system.',
    ],
  },
  {
    title: '15. Custom Coding',
    body: [
      'Custom systems and software are built to order, with projects starting from $5,000. Before any work starts, you receive a written proposal with a fixed price for the agreed work — you can walk away owing nothing if the proposal does not suit you.',
      'Payment is in stages as the work is built, and you approve each stage before the next one begins. What is built for you, what each stage includes, and the payment for each stage are set out in your proposal.',
    ],
  },
  {
    title: '16. Your Own Domain',
    body: [
      'With the Your Own Domain add-on, your page runs on a domain name chosen for your business. The domain is registered for your business and is yours: if you ever leave Yently, Yently will help transfer the domain to you or to your new provider, so your name and address on the internet stay with you.',
    ],
  },
  {
    title: '17. Governing law',
    body: [
      'This agreement is governed by the laws of the Commonwealth of Pennsylvania, United States of America. Any dispute about it will be handled in the courts of Pennsylvania.',
    ],
  },
  {
    title: '18. Changes to these terms',
    body: [
      'Yently may update these terms from time to time. The current version is always shown at yently.com/agreement, with its version and date, and Yently will tell you about an important change before it applies to you. If you keep using your page after a change takes effect, that means you accept the new terms. If you do not accept a change, you may cancel under section 4.',
    ],
  },
  {
    title: '19. Entire agreement',
    body: [
      'This agreement, together with the order you placed, is the whole agreement between you and Yently about your pages. It replaces any earlier promises or understandings about them. If any part of this agreement cannot be enforced, the rest of it still applies.',
    ],
  },
]

// Save a customer's signature. The checkbox (agreed) is enforced
// server-side by the RPC: agreed must be true, the email must look
// like an email, and the name and signature must not be empty.
// Returns { ok: true, id } on success, or { ok: false, error }.
export async function signCustomerAgreement({ email, customerName, signatureName, agreed, plan, orderCode, source }) {
  const { data, error } = await supabase.rpc('sign_customer_agreement', {
    p_email: (email || '').trim(),
    p_customer_name: (customerName || '').trim(),
    p_signature_name: (signatureName || '').trim(),
    p_agreed: agreed === true,
    p_plan: plan || null,
    p_order_code: orderCode || null,
    p_source: source || 'agreement-page',
  })
  if (error) throw error
  return data || { ok: false, error: 'Could not save the signature.' }
}
