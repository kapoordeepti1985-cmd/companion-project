// Words on the helper-marketplace website (Admin → Features → "New home page").
// Change the text here; prices come from Admin → Services & prices.
import { PHOTO as P } from '@shared/site/photos.js'

export const CATEGORY_ICONS = { home: '🛒', care: '🤝', pets: '🐾', events: '🎉', tech: '💻', business: '🏢' }
export const SERVICE_ICONS = {
  errands: '🛒', home_setup: '📦', gift_wrapping: '🎁', elder_company: '🧓', hospital_visit: '🏥', elder_outing: '🛕', pension_bank: '🏦', kids_activities: '🧸', dog_walk: '🐕',
  pet_sitting: '🐈', event_help: '🎉', event_photos: '📸', tech_setup: '📱', research_typing: '⌨️',
  shopping_helper: '🛍️', personal_shopper: '👗', wedding_shopping: '💍', biz_promoters: '📣',
  biz_event_staff: '🎪', biz_sales: '🛍️', biz_warehouse: '📦', biz_office: '📞',
}

// Each page's text can carry `direct`: the lines that replace it while online payment is off (the customer pays the
// helper after the job). Lists are changed item by item: { stats: { 1: [...] } } replaces the second one.
export function forPayMode(text, online) {
  if (online || !text.direct) return text
  const out = { ...text }
  for (const [k, v] of Object.entries(text.direct)) {
    out[k] = Array.isArray(text[k]) ? text[k].map((x, i) => v[i] || x) : v
  }
  return out
}

// The slider at the top of the homepage: one slide for each kind of service (key = category). The services and prices
// on a slide, and the order of the slides, come from Admin → Services & prices. tone: a dark colour, white text sits on it. focus: the part of the
// photo to keep in view. zoom: [across, down, how much], for a photo where the person is small.
// side: the photo stays beside the services, for a photo where everyone must be seen.
export const heroSlides = [
  { key: 'home', tab: 'Home and errands', title: 'Give someone else the to-do list', text: 'Groceries, queues, unpacking, wedding shopping. A verified helper does the running around.', photo: P.vegetables, focus: '50% 50%', tone: '#123b2c' },
  { key: 'care', tab: 'Care and company', title: 'Good company for your parents', text: 'Hospital visits, outings, pension work or just a chat, with helpers cleared for care work.', photo: P.elderCouple, side: true, zoom: [0.5, 0.42, 1], focus: '50% 25%', tone: '#4a1338' },
  { key: 'pets', tab: 'Pets', title: 'Your pet, looked after while you\'re out', text: 'A walk around the block, dinner on time and someone to play with.', photo: P.dogWalk, focus: '30% 40%', tone: '#4b2a10' },
  { key: 'events', tab: 'Events', title: 'Enjoy your own party', text: 'Helpers set up, welcome guests, serve, take the photos and clear up after.', photo: P.wedding, focus: '50% 25%', tone: '#4b1029' },
  { key: 'tech', tab: 'Tech and study', title: 'New phone? We\'ll set it up.', text: 'WhatsApp, smart TV, Wi-Fi, online forms and typing, explained patiently.', photo: P.phoneMan, zoom: [0.5, 0.85, 1.7], focus: '50% 60%', tone: '#14305a' },
  { key: 'business', tab: 'Hire staff', title: 'Staff for a day or a festive rush', text: 'Book one person or a whole team by the shift, for your shop, event, warehouse or office.', photo: P.workPair, focus: '50% 25%', tone: '#1f2544', cta: 'Hire staff', to: '/for-business' },
]

export const helperHome = {
  titleTag: 'Verified local helpers for everyday tasks',
  eyebrow: 'Verified helpers near you',
  headline: ['Too much on your plate?', 'Get a verified helper.'],
  sub: 'Errands, company for your parents, pets, parties, tech setup and staff for your business. Book and pay in a minute. Your helper gets the money only after the job is done.',
  stats: [['ID & selfie', 'checked for every helper'], ['Pay safely', 'money held until the job is done'], ['Start code', 'helper starts only with your code'], ['Help in Hindi & English', 'WhatsApp support']],
  problemTitle: 'You can do it all yourself. You just don\'t have to.',
  problem: [
    ['⏰', 'The to-do list never ends', 'Pharmacy, bank, repairs, returns, gifts. Small jobs eat the whole weekend.'],
    ['🏠', 'Family needs you, from far away', 'Parents alone at home, a dog that needs a walk, kids who need help with homework.'],
    ['📈', 'Your business needs hands, for a day', 'A stall, a launch, a festive rush or a stock count. Hiring for one day is hard.'],
  ],
  forTitle: 'Where do you want to start?',
  forCards: [
    [P.familyOutside, 'For you and your family', 'Book a helper for errands, elders, kids, pets, events and tech.', '/our-services', 'See services'],
    [P.workPair, 'For your business', 'Book several helpers for a shift: events, sales, packing, calling.', '/for-business', 'Hire staff'],
    [P.networking, 'Become a helper', 'Students and locals: earn on your own time, near your home.', '/become-a-helper', 'Join as a helper'],
  ],
  trustTitle: 'Trust built in',
  trust: [
    ['🪪', 'Checked helpers', 'Selfie check, ID and college check, and a call with our team before anyone is approved.'],
    ['🔢', 'Start code', 'The helper starts only with the 4-digit code on your booking, so you know it\'s the right person.'],
    ['💰', 'Money held, not paid', 'You pay online when you book and we hold the money. The helper gets it only when you give them your happy code.'],
    ['⭐', 'Ratings and trust score', 'Every helper shows tasks done, ratings and badges for care work.'],
    ['🧓', 'Extra checks for care', 'Elder, child and pet care only by helpers our team has cleared for it.'],
    ['🛟', 'Support that answers', 'Report a problem from the booking; we hold the payment while we sort it out.'],
  ],
  howTitle: 'Built so you get your time back',
  steps: [
    ['Pick a service and a helper', 'Choose what you need, compare helpers near you by rating and price, and pick one. Signing up is free.'],
    ['Pay online', 'You pay on the website when you book. We hold the money until the job is done. If your helper can\'t do it, it all comes back.'],
    ['Share the start code', 'When the helper arrives, read out your 4-digit code. The job starts.'],
    ['Give your happy code', 'When the helper finishes, we email you a happy code. Happy with the work? Give it to them, and only then are they paid.'],
  ],
  usesTitle: 'What people book',
  uses: [
    ['Every Sunday for papa', 'Two hours of company: a walk in the park and the newspaper read out loud.'],
    ['Diwali, sorted', 'Gift wrapping for 30 boxes and rangoli at the door, done in an afternoon.'],
    ['Launch day staff', 'Four helpers for a store opening: welcome desk, samples and queue help.'],
  ],
  faq: [
    ['Who are the helpers?', 'College students and local people who passed our checks: a selfie check, ID and college details, and a call with our team. Care tasks (elders, children, pets) need an extra clearance.'],
    ['How do I pay?', 'On the website when you book, by UPI, card or net banking through Razorpay. We hold the money. When the helper finishes, you get a happy code by email. They are paid only when you give them that code.'],
    ['Who sets the price?', 'Each helper sets their own charge, and you see it before you book. Once you\'ve booked, that price doesn\'t change.'],
    ['What if the helper can\'t do it?', 'They usually have 4 daytime hours to accept, or until the start if that is sooner. If they decline, don\'t answer or can\'t come, the full amount comes back to your wallet and you can pick someone else.'],
    ['Can I cancel?', 'Yes. It\'s free until 24 hours before the start, or any time before the helper accepts. After that, half comes back to you and the helper gets a share for keeping the time free.'],
    ['Is my address safe?', 'Helpers see only your area until they accept. After that they see your address and phone number, so they can find you and call on the day.'],
    ['How do helpers get paid?', 'Their share (the price minus our platform fee) shows in their wallet as soon as they accept, but locked. When the job is done and they enter the customer\'s happy code, it unlocks and they can withdraw it to their bank account.'],
    ['Something went wrong. What now?', 'Use "Report a problem" on the booking. The payment stays on hold while our team looks into it and decides on a refund or the payout.'],
  ],
  finalTitle: 'Get your time back today',
  finalText: 'Book a verified helper in a minute. Pay only for a job done.',
  direct: {
    sub: 'Errands, company for your parents, pets, parties, tech setup and staff for your business. Book in a minute and pay the helper after the job is done.',
    stats: { 1: ['Pay after the job', 'nothing to pay when you book'] },
    trust: {
      2: ['💰', 'Pay after the job', 'You see the price before you book and pay the helper directly once the job is done.'],
      5: ['🛟', 'Support that answers', 'Report a problem from the booking and our team calls you and the helper.'],
    },
    steps: {
      1: ['The helper accepts', 'You get a message as soon as they accept, with their phone number. If they can\'t do it, pick someone else.'],
      3: ['Pay, give your code and rate', 'The helper sends a short report. Pay them by UPI or cash, give them the happy code we email you, and rate them.'],
    },
    faq: {
      1: ['How do I pay?', 'You pay nothing when you book. After the job, pay the helper directly by UPI or cash: the amount shown on your booking, nothing more.'],
      3: ['What if the helper can\'t do it?', 'They usually have 4 daytime hours to accept, or until the start if that is sooner. If they decline, don\'t answer or can\'t come, you pay nothing and can pick someone else.'],
      4: ['Can I cancel?', 'Yes, free of charge, any time before the helper starts. Please cancel as early as you can so they can plan their day.'],
      6: ['How do helpers get paid?', 'The customer pays them directly after the job, by UPI or cash.'],
      7: ['Something went wrong. What now?', 'Use "Report a problem" on the booking. Our team calls you and the helper and sorts it out.'],
    },
  },
}

export const business = {
  title: 'Staff for a day, a week or a festive rush',
  lead: 'Book verified helpers for events, sales, warehouses and office work. One booking for the whole team, pay through the app.',
  points: [
    ['📋', 'Tell us the shift', 'How many people, which day, how many hours and where.'],
    ['✅', 'Verified helpers take it', 'Each place is filled by a checked helper near your location.'],
    ['🔢', 'Check-in with a code', 'Each helper starts with their own code from your booking.'],
    ['✅', 'Pay for who came', 'Pay only for the places filled. Unfilled places are refunded.'],
  ],
  direct: {
    lead: 'Book verified helpers for events, sales, warehouses and office work. One booking for the whole team, and you pay after the shift.',
    points: { 3: ['🧾', 'Pay after the shift', 'You pay each helper the amount on the booking, and only for the places filled.'] },
  },
  quotePoints: ['A price per person per day, agreed before the work starts', 'One person at our team to talk to', 'We tell you honestly if we can\'t fill every place'],
}

export const becomeHelper = {
  title: 'Earn on your own time, near your home',
  lead: 'Pick the work you\'re good at: errands, company for elders, pets, events, tech help or business shifts. Set your own charges and work when you\'re free. Joining is free.',
  steps: [
    ['Sign up as a helper', 'Use your email. It takes a minute.'],
    ['Take a selfie check and fill your helper profile', 'Your skills, what you charge for each, your pincode and your college (if you study). You can change your charges any time.'],
    ['A short call with our team', 'We check your ID and explain how tasks and safety work. Then you\'re approved.'],
    ['Accept requests near you', 'Customers pick you by your rating and price. Accept, start with the customer\'s code, finish with a short report.'],
  ],
  pay: 'Joining is free and there is no plan to buy. We take a small platform fee only when you complete a job. The customer pays when booking, and your share is locked in your wallet until you finish and enter their happy code. Then you withdraw it to your bank account whenever you like.',
  direct: { pay: 'Joining is free and there is no plan to buy. You set your own charge, and the customer pays you directly after the job, by UPI or cash. Right now we take no fee from it.' },
}

// Extra lines for the privacy policy and terms of the helper marketplace. Have a lawyer review them with the rest.
export function helperLegal(legal, online) {
  const add = (page, rows) => ({ ...page, body: [...page.body, ...rows] })
  return {
    ...legal,
    privacy: add({ ...legal.privacy, body: legal.privacy.body.map(([title, text]) => [title, title === 'Who sees it'
      ? 'People you book with see your profile, never your email. Your phone number and address are shared only for a booking, as described below. We do not sell your data.' : text]) }, [
      ['Bookings for someone else', 'When you book for a parent or another person, we store the details you give us about them: name, phone, address, language, emergency contact and anything you ask the helper to know. Tell them before you add their details. We store these encrypted and show them only to the helper who accepts the booking, until the job is over, and to our support team. You can change or remove a saved person any time from the booking form.'],
      ['Photos and notes from visits', 'If you ask for photos, the helper can send photos from the visit. After a care visit the helper can also note how the person was: mood, meal, medicines and anything you should know. Please ask the person you book for first. You, the family you share the visits with and our support team can see these; the helper can see the photos until the job is over. The notes are stored encrypted. You can delete a photo at any time, and all of them are erased when your account is deleted for good.'],
      ['Family sharing', 'When you invite a family member to follow a person\'s visits, they see the visits, the helper\'s name, phone and checks, the reports, notes and photos. They don\'t see prices, the address or your notes for the helper. You can stop sharing at any time.'],
      ['SOS', 'Pressing SOS sends an alert to the people on the visit, the family following it and our team, with your position if you allow it.'],
      ['Background checks on helpers', 'For helpers, we record which checks our team did, the result, the date and how long it counts. We don\'t store ID documents or numbers. Customers see the checks a helper passed.'],
      ['Phone numbers and addresses in bookings', 'Once a helper accepts your booking, they see your address and phone number and you see theirs, so you can reach each other. Before that, helpers see only your area.'],
    ]),
    terms: online ? {
      ...legal.terms,
      body: [...legal.terms.body.filter(([title]) => title !== 'Bookings and payments'),
        ['Bookings and payments', 'The price is shown before you book and you pay it online when you book. We hold it until the job is done. It is paid to the helper, less our platform fee, when they enter the happy code you give them, or when our team settles a problem you or the helper reported. If nobody takes the booking or the helper doesn\'t come, the full amount comes back to your wallet. If you cancel late, the part shown before you cancel comes back. Helpers are independent and set their own charges.']],
    } : {
      ...legal.terms,
      body: [...legal.terms.body.filter(([title]) => title !== 'Bookings and payments'),
        ['Bookings and payments', 'The price is shown before you book. You pay the helper directly after the job, and [company name] does not collect or hold this payment. Helpers are independent and set their own charges.']],
    },
  }
}

// ---------------- Design "care": care for parents (Admin → Websites → Design) ----------------
// Promise only what we do today. Not in place yet, so not promised here: a named care manager for each family, a
// monthly bill, a staffed emergency line, WhatsApp messages, daily calls. The police check is promised because Admin →
// Features → "Background checks for care work" lets nobody do care visits without one; if you switch that off (or the
// photos, family sharing or regular visits), change this text too.
export const careHome = {
  titleTag: 'Company and help for your parents, wherever you live',
  eyebrow: 'For families who can\'t always be there',
  headline: ['Your parents, looked after.', 'Even from far away.'],
  sub: 'Book a checked companion for a visit, a doctor\'s appointment or errands. You choose who goes, and you get a report after every visit, with photos if you want them.',
  heroPhoto: P.elderCouple,
  stats: [['Background checked', 'ID and police check'], ['You choose', 'by rating and price'], ['Report and photos', 'after every visit'], ['Start code', 'so you know who came']],
  pillars: [
    ['🤝', 'Company, not just help', 'Conversation, a walk, a temple visit, the newspaper read out. Companions who are patient and kind.'],
    ['🏥', 'Doctor and hospital visits', 'A companion goes along, helps with the queue and the pharmacy, and tells you how it went. No medical care.'],
    ['🛒', 'Errands and the daily small things', 'Medicines, groceries, bills, the bank, a new phone set up.'],
    ['🧾', 'A report after each visit', 'What they did, how your parent was, whether they ate and took their medicines, and photos if you ask for them.'],
    ['🔁', 'The same person every week', 'Pick the days and the time once. Pause, skip a visit or stop whenever you like.'],
    ['👨‍👩‍👧', 'The whole family in the loop', 'Invite your brother or sister to follow the visits and read the reports.'],
  ],
  companionTitle: 'Loneliness is the hardest part',
  companionText: 'Many parents are healthy and independent, and still alone most of the day. A visit from a friendly companion changes the week: someone to talk to, walk with, play cards with, or take to the market.',
  companionPoints: ['Pick the same companion again when your parents like them', 'Visits on the same days every week, at the time that suits their routine', 'Tell the companion what helps: language, hearing, a walking stick'],
  abroadTitle: 'Living in another city or abroad?',
  abroadText: 'Save your parents\' address and phone once, then book a visit from wherever you are. You see when the companion accepts, starts and finishes, and read their report. Share it all with family in other places.',
  employerTitle: 'For employers',
  employerText: 'Want to offer visits for your team\'s parents? Tell us what you have in mind and we\'ll talk it through.',
  howTitle: 'How it works',
  steps: [
    ['Tell us who the visit is for', 'Your parent\'s name, address, phone and anything the companion should know.'],
    ['Pick a companion', 'See companions near them, with ratings and prices. They usually have 4 daytime hours to accept.'],
    ['Share the start code', 'When the companion arrives, your parent or you give them the 4-digit code on the booking.'],
    ['Read the report', 'See how the visit went and how your parent was. Give the companion your happy code and rate them.'],
  ],
  callSteps: [
    ['Request a call-back', 'Tell us where your parents live and what would help.'],
    ['We call you', 'We ask about their routine and check whether we have companions nearby.'],
    ['You decide', 'You hear the price before anything is booked.'],
  ],
  examplesTitle: 'Ways to use it',
  examples: [
    ['Sunday with papa', 'A two-hour visit: a walk in the park, the newspaper read out, tea together.'],
    ['The doctor on Tuesday', 'Someone to go along, wait in the queue and pick up the medicines on the way back.'],
    ['Mummy\'s new phone', 'WhatsApp set up, photos moved over, and a first video call with the grandchildren.'],
  ],
  faq: [
    ['Who visits my parents?', 'Local people our team has checked. Visits to elders are done only by companions with an ID check and a police check that are in date, and who our team has cleared for this work. You see the checks on each companion before you book.'],
    ['Do you give medical care?', 'No. Companions are not nurses or doctors. In a medical emergency call 112 or 108.'],
    ['How much does it cost?', 'Each companion sets their own charge, and you see the full price before you book.'],
    ['How do I pay?', 'Online, when you book. We hold the money. When the visit is over you get a happy code by email, and the companion is paid only when you or your parent give them that code.'],
    ['Can I book for my parents from abroad?', 'Yes. Sign up with your own email and phone number, and choose "Someone else" when you book.'],
    ['Can the same companion come every week?', 'Yes. Choose "Every week" when you book, pick the days and the companion. Once they accept, the visits of the next two weeks are always in your bookings. You can skip one, pause or end at any time.'],
    ['Do I get photos?', 'If you ask for them when you book. Please check with your parent first. Only you, the family you share the visits with and our team can see them.'],
    ['What if something goes wrong during a visit?', 'In an emergency call 112 first, or 108 for an ambulance. The SOS button on the visit then alerts everyone on it and our team, in the app and by email. We can\'t send an ambulance ourselves.'],
    ['What is included in a hospital visit?', 'A companion goes with your parent from home, helps with the queue, papers and pharmacy, brings them back and writes you a short report, for up to 4 hours. Travel, medicines and hospital fees are extra. If it may take longer, book "Company for elders" by the hour instead.'],
    ['Which cities?', 'Enter your parents\' pincode when you book and you\'ll see who is nearby.'],
  ],
  finalTitle: 'Rather talk to someone first?',
  finalText: 'A short call, no obligation. We\'ll tell you honestly what we can do for your parents.',
  direct: {
    faq: { 3: ['How do I pay?', 'You pay nothing when you book. After the visit, you or your parents pay the companion directly by UPI or cash: the amount shown on the booking, nothing more.'] },
  },
}

// Families can set up regular visits themselves ("Every week" on the booking form, paid after each visit) or ask for a
// call-back. There is no monthly bill yet.
export const carePlans = [
  { name: 'Weekly company', for: 'Parents who are independent but alone a lot', items: ['A visit at a regular time each week', 'Walks, conversation, small errands', 'A report after each visit'] },
  { name: 'Company and errands', for: 'Parents who need a hand with things outside the house', items: ['Regular visits', 'Doctor and hospital visits with a companion', 'Medicines, bills and bank work'] },
  { name: 'After an illness', for: 'Parents recovering at home who want someone around more often', items: ['Several visits a week', 'Company for follow-up appointments', 'No nursing or medical care'] },
]
