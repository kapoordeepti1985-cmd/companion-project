// Words on the helper-marketplace website (Admin → Features → "New home page").
// Change the text here; prices come from Admin → Services & prices.
import { PHOTO as P } from '@shared/site/photos.js'
import { brandSettings } from '@shared/brand.js'

// shown in the footer and on the Contact page until another one is saved in Admin → Website settings
export const contactEmail = () => brandSettings().support_email || 'info@mera-saathi.com'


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

// ---------------- Photos ----------------
// Every service has its own photo; a service added in Admin without one here shows its category's photo.
export const servicePhotos = {
  errands: P.vegetables, home_setup: P.movingBoxes, gift_wrapping: P.rangoli, shopping_helper: P.shoppingBags, personal_shopper: P.clothesRail, wedding_shopping: P.bangles,
  elder_company: '/hero-care.webp', hospital_visit: P.doctorVisit, elder_outing: P.elderOutdoors, pension_bank: P.elderWriting, kids_activities: P.kidsLearning,
  dog_walk: P.dogWalk, pet_sitting: P.catCuddle, event_help: P.birthday, event_photos: P.phoneFilming, tech_setup: P.phoneMan, research_typing: P.spreadsheet,
  biz_promoters: P.eventHost, biz_event_staff: P.tableSetting, biz_sales: P.marketShop, biz_warehouse: P.warehouse, biz_office: P.callCentre,
}
const categoryPhotos = { home: P.vegetables, care: '/hero-care.webp', pets: P.dogWalk, events: P.birthday, tech: P.phoneMan, business: P.workPair }
export const servicesPhoto = P.womanOutdoors   // the banner of the services page
// An address for a photo: an Unsplash id (web/shared/site/photos.js) or a file of ours in web/companion/public.
export const photoUrl = (id, w, h) => (id.startsWith('/') ? id : `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}${h ? `&h=${h}` : ''}&q=70`)
export const servicePhoto = (s, w, h) => photoUrl(servicePhotos[s.slug] || categoryPhotos[s.category] || P.vegetables, w, h)
export const categoryPhoto = (key, w, h) => photoUrl(categoryPhotos[key] || P.vegetables, w, h)

// ---------------- The slider at the top of the homepage ----------------
// The words on the left change with the photo on the right. The first slide is about Saathi; then one for each kind of
// service (key = category) in the order of Admin → Services & prices, with up to four of its services.
// title: [before, the blue words, after]. focus: the part of the photo to keep in view. zoom: [across, down, how much].
export const heroSlides = [
  { key: 'saathi', pill: 'Trusted • Safe • Reliable', title: ['Find Your', 'Perfect', 'Helper'], text: 'Book a helper for daily tasks, company for your parents, and everything that makes life easier.', cta: 'Book a helper', photo: '/hero-care.webp', focus: '50% 20%' },
  { key: 'home', pill: 'Home and errands', title: ['Hand Over Your', 'To-Do List', ''], text: 'Groceries, queues, unpacking and shopping. A verified helper does the running around.', cta: 'Get help at home', photo: P.vegetables, focus: '50% 50%' },
  { key: 'care', pill: 'Care and company', title: ['Good Company for', 'Your Parents', ''], text: 'Hospital visits, outings, pension work or just a chat, with helpers cleared for care work.', cta: 'Book care and company', photo: P.elderCouple, focus: '50% 4%' },
  { key: 'pets', pill: 'Pets', title: ['Your Pet,', 'Well Looked After', ''], text: 'A walk around the block, dinner on time and someone to play with while you\'re out.', cta: 'Book pet care', photo: P.dogWalk, focus: '30% 40%' },
  { key: 'events', pill: 'Events', title: ['Enjoy Your', 'Own', 'Party'], text: 'Helpers set up, welcome guests, serve, take the photos and clear up after.', cta: 'Book event help', photo: P.wedding, focus: '50% 0%' },
  { key: 'tech', pill: 'Tech and study', title: ['New Phone?', 'We Set It Up', ''], text: 'WhatsApp, smart TV, Wi-Fi, online forms and typing, explained patiently.', cta: 'Book tech help', photo: P.phoneMan, zoom: [0.5, 0.85, 1.7], focus: '50% 60%' },
  { key: 'business', pill: 'Hire staff', title: ['Staff for a', 'Festive Rush', ''], text: 'Book one person or a whole team by the shift, for your shop, event, warehouse or office.', cta: 'Hire staff', photo: P.workPair, focus: '50% 6%' },
]

export const helperHome = {
  titleTag: 'Verified local helpers for everyday tasks',
  sub: 'Errands, company for your parents, pets, parties, tech setup and staff for your business. Book and pay in a minute. Your helper gets the money only after the job is done.',
  steps: [
    ['Choose the service', 'Tap what you need. You see the price before you book.'],
    ['Confirm and pay', 'Give the time and address. We ask all suitable helpers near you, and hold your money until the job is done.'],
    ['Your helper comes', 'Read out your start code when they arrive. When you are happy, give them your happy code.'],
  ],
  // Only what is true today. Not here, though they were in the picture this page follows: 24/7 support, 100% verified, highly rated helpers.
  points: [['shield-check', 'Verified helpers'], ['zap', 'Quick booking'], ['tag', 'Price before you book'], ['wallet', 'Money held till it\'s done']],
  cards: { home: 'Chores, errands and shopping', care: 'Support for your loved ones', pets: 'Walks, food and play', events: 'Hands for your party', tech: 'Phones, laptops and typing', business: 'Workers by the shift' },
  band: [['shield-check', 'Every helper checked'], ['wallet', 'Pay safely online'], ['lock', 'Your address stays private'], ['heart', 'Your happiness, our priority']],
  motto: 'Life is better with Saathi',
  faq: [
    ['Who are the helpers?', 'College students and local people who passed our checks: a selfie check, ID and college details, and a call with our team. Care tasks (elders, children, pets) need an extra clearance.'],
    ['How do I pay?', 'On the website when you book, by UPI, card or net banking through Razorpay. We hold the money. When the helper finishes, you get a happy code by email. They are paid only when you give them that code.'],
    ['Who sets the price?', 'Every service has a standard price. If you pick a certain helper in Browse Helpers, you pay that helper\'s own price, within limits set by Saathi. You always see the price before you confirm. Once you\'ve booked, it doesn\'t change.'],
    ['What if the helper can\'t do it?', 'If a helper who accepted can\'t come, we ask the others near you again. If nobody accepts in time, we tell you and the full amount comes back to your wallet. How long we look depends on the start: 30 minutes for today, 2 hours for tomorrow, up to 24 hours for later.'],
    ['Can I cancel?', 'Yes. It\'s free until 24 hours before the start, or any time before the helper accepts. After that, half comes back to you and the helper gets a share for keeping the time free.'],
    ['Is my address safe?', 'Helpers see only your area until they accept. After that they see your address and phone number, so they can find you and call on the day.'],
    ['How do helpers get paid?', 'Their share (the price minus our platform fee) shows in their wallet as soon as they accept, but locked. When the job is done and they enter the customer\'s happy code, it unlocks and they can withdraw it to their bank account.'],
    ['Something went wrong. What now?', 'Use "Report a problem" on the booking. The payment stays on hold while our team looks into it and decides on a refund or the payout.'],
  ],
  direct: {
    sub: 'Errands, company for your parents, pets, parties, tech setup and staff for your business. Book in a minute and pay when the service is complete.',
    steps: {
      1: ['Confirm your booking', 'Give the time and address. We ask all suitable helpers near you; the first to accept comes. Nothing to pay now.'],
      2: ['Your helper comes', 'Read out your start code when they arrive. When the service is complete, pay by UPI or cash and give them your happy code.'],
    },
    points: { 3: ['wallet', 'Pay after the job'] },
    band: { 1: ['wallet', 'Pay only after the job'] },
    faq: {
      1: ['How do I pay?', 'You pay nothing when you book. When the service is complete, pay the helper directly by UPI or cash: the amount shown on your booking, nothing more. Then give them your 4-digit happy code, which marks the job complete.'],
      3: ['What if the helper can\'t do it?', 'If a helper who accepted can\'t come, we ask the others near you again. If nobody accepts in time, we tell you and you pay nothing. How long we look depends on the start: 30 minutes for today, 2 hours for tomorrow, up to 24 hours for later.'],
      4: ['Can I cancel?', 'Yes, free of charge, any time before the helper starts. Please cancel as early as you can so they can plan their day.'],
      6: ['How do helpers get paid?', 'The customer pays them directly when the service is complete, by UPI or cash. The helper then enters the customer\'s happy code to complete the job.'],
      7: ['Something went wrong. What now?', 'Use "Report a problem" on the booking. Our team calls you and the helper and sorts it out.'],
    },
  },
}

// The About, Contact and Staying safe pages of the helper marketplace (laid over the old companion site's in App.jsx).
export const helperPages = {
  about: {
    title: 'A helping hand, near your home.',
    photo: P.vegetables,
    // One picture of all 22 services, with their names in it: make it again when services are added or renamed.
    picture: { wide: '/all-services.webp', phone: '/all-services-phone.webp', alt: 'Everything Saathi can help with: errands, home setup, gift wrapping and shopping; company for elders, hospital visits, outings, bank and pension work, and kids; dog walking and pet sitting; party help and event photos; phones, laptops, TVs, research and typing; and staff for events, shops, warehouses and offices.' },
    lead: 'Saathi finds you a checked local helper for the things you don\'t have the time, the hands or the company for.',
    story: [
      ['Why Saathi exists', ['Some days need one more person: someone to stand in the queue, go along to the doctor with your mother, walk the dog, or welcome guests at a party. And many students and local people have a few free hours and want to earn.',
        'Saathi brings the two together. You choose the service, the day and the time, and see the price before you book. A helper near you comes and does it.']],
      ['What we don\'t do', ['Our helpers are not nurses or doctors, and Saathi is not a dating or escort service. Anyone who misuses it is removed.']],
    ],
    values: [
      ['Checked people', 'Every helper passes a selfie check, an ID check and a call with our team. Care work needs an extra clearance.'],
      ['Clear prices', 'You see the price before you book, and it doesn\'t change after.'],
      ['Fair to helpers', 'Helpers set their own prices within our limits, see our fee and what they earn, and choose the jobs they take.'],
      ['Your privacy', 'A helper sees your address and phone number only after accepting your booking.'],
    ],
  },
  contact: { photo: null, lead: 'Questions about a booking, becoming a helper, payments or safety. A real person reads every message.',
    topics: [['general', 'General question'], ['account', 'My account'], ['payments', 'Payments or refunds'], ['companions', 'Becoming a helper'], ['safety', 'Safety concern'], ['press', 'Press or partnership']] },
  safetyPage: {
    title: 'Staying safe on Saathi',
    photo: null,
    lead: 'Simple rules that protect both you and the helper.',
    groups: [
      { title: 'When your helper arrives', items: ['Check the name on your booking.', 'Read out your start code only when they are at your door.', 'For a parent, call them once after the helper arrives.'] },
      { title: 'During the job', items: ['Never share a PIN, password or bank OTP with anyone, helpers included.', 'Keep cash, jewellery and papers put away.', 'Keep the work and the payment to what is on the booking.', 'Either person can stop at any time if they feel uncomfortable.'] },
      { title: 'Never allowed', items: ['Any request for sexual services or romance.', 'Asking for money or gifts beyond the booking.', 'Photos or videos of someone without their permission.', 'Medical treatment or nursing by a helper.'] },
      { title: 'If something goes wrong', items: ['Call 112 if anyone is in danger, or 108 for an ambulance.', 'Use "Report a problem" on the booking. Our team looks into it.', 'Block the person so they cannot contact you again.'] },
    ],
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
  lead: 'Pick the work you\'re good at: errands, company for elders, pets, events, tech help or business shifts. Set your own prices, and work when you\'re free. Joining is free.',
  steps: [
    ['Sign up as a helper', 'Use your email. It takes a minute.'],
    ['Choose your services', 'Tick the work you want to do. Set your price for each service and see our fee and what you earn. You can change your prices any time. Then add your pincode.'],
    ['Add your ID, PAN, bank account, address and selfie', 'Your Aadhaar (first 8 digits covered), PAN card and a bank account, all in the same name, your address for the police check, and a selfie. All are required, so that we can check who you are and pay you.'],
    ['A short call with our team', 'We check your details and explain how tasks and safety work. Then you\'re approved.'],
    ['Accept requests near you', 'You get requests from customers near you, and the first helper to accept gets the job. Customers can also pick you in Browse Helpers. Accept, start with the customer\'s code, finish with a short report.'],
  ],
  pay: 'Joining is free and there is no plan to buy. We take a small platform fee only when you complete a job. The customer pays when booking, and your share is locked in your wallet until you finish and enter their happy code. Then you withdraw it to your bank account whenever you like.',
  direct: { pay: 'Joining is free and there is no plan to buy. You set your own price for each service within our limits, and the customer pays you directly when the service is complete, by UPI or cash. It is free for now: you keep the full amount. A fee may come later, and we will tell you before it starts.',
    steps: { 1: ['Choose your services', 'Tick the work you want to do and set your price for each service. It is free for now, so you keep the full amount. You can change your prices any time. Then add your pincode.'],
      2: ['Add your ID, PAN, address and selfie', 'Your Aadhaar (first 8 digits covered) and PAN card in the same name, your address for the police check, and a selfie. All are required, so that we can check who you are. You don\'t need to add bank details.'] } },
}

// What erase_account (auth service) and the two erase calls behind it do. Change both together.
const DELETED = 'Your name, photos, selfie, phone number, the address in your profile, what you wrote about yourself, saved people, notes and photos from visits. For helpers also the photos of the ID, PAN card and address proof, the photo and the father\'s or husband\'s name and both addresses given for the police check, the PAN and bank account number, the home pincode, the work areas and the times they can work. We keep the record of past jobs (with the place) and payments, messages, reports and the email of the closed account, without your name or profile, to settle disputes and because the law asks for some of it.'
const HELPER_PRIVACY = {
  'What we collect': 'Your email, first name, date of birth, gender, mobile number, pincode and address, photos and what you write about yourself, your messages, bookings, payments, ratings, reports you make or receive, and your location when you choose to share it.',
  'Why we use it': 'To create your account, bring customers and helpers together, run chat and safety features, check that you are 18 or older, stop fake accounts and abuse, and meet legal duties.',
  'Who sees it': 'People you book with see your profile, never your email. Your phone number and address are shared only for a booking, as described below. We do not sell your data.',
  'How long we keep it': `We keep your data while your account is open. When you ask us to delete it, your profile is hidden straight away and our team deletes your data, usually within 7 days. Deleted: ${DELETED[0].toLowerCase()}${DELETED.slice(1)}`,
}

// Extra lines for the privacy policy and terms of the helper marketplace. Have a lawyer review them with the rest.
export function helperLegal(legal, online) {
  // while online payment is off nobody is asked for a bank account; some helpers gave one before
  const bank = (on, off) => (online ? on : off)
  const add = (page, rows) => ({ ...page, body: [...page.body, ...rows] })
  return {
    ...legal,
    privacy: add({ ...legal.privacy, body: legal.privacy.body.map(([title, text]) => [title, HELPER_PRIVACY[title] || text]) }, [
      ['What we collect from helpers', 'Your name, email, mobile number, date of birth and gender; your home pincode and the other areas where you can work; the services you offer, your prices, the days and times you can work and what you write about yourself; a selfie taken for the check; your ' + bank('ID, PAN and bank account', 'ID and PAN') + ' (see below); the jobs you do, with their photos and notes; if you turn on job alerts, the address for them that the browser or app on your phone gives us; and ratings.'],
      ['Why we collect it from helpers', 'The mobile number, so our team and the customers whose job you take can call you. The pincode, areas and free times, to send you work nearby when you can do it. The selfie, ID and PAN, to check that you are who you say you are. ' + bank('The bank account, to pay you. ', '') + 'Work photos, to show the customer how the job went.'],
      ['Who sees a helper\'s details', 'Customers see your first name, photo, city, rating, services, prices and the checks you passed. A customer sees your phone number only after you take their job. Your ID, PAN, bank account, selfie, home pincode and email are seen only by our team, never by customers.'],
      ['Selfie check', 'Our team compares the selfie with your photos and, for helpers, with the ID. The selfie is deleted once they have decided.'],
      ['Bookings for someone else', 'When you book for a parent or another person, we store the details you give us about them: name, phone, address, language, emergency contact and anything you ask the helper to know. Tell them before you add their details. We store these encrypted and show them only to the helper who accepts the booking, until the job is over, and to our support team. You can change or remove a saved person any time from the booking form.'],
      ['Photos and notes from visits', 'If you ask for photos, the helper can send photos from the visit. After a care visit the helper can also note how the person was: mood, meal, medicines and anything you should know. Please ask the person you book for first. You, the family you share the visits with and our support team can see these; the helper can see the photos until the job is over. The notes are stored encrypted. You can delete a photo at any time, and all of them are erased when your account is deleted for good.'],
      ['Family sharing', 'When you invite a family member to follow a person\'s visits, they see the visits, the helper\'s name, phone and checks, the reports, notes and photos. They don\'t see prices, the address or your notes for the helper. You can stop sharing at any time.'],
      ['Visits to the website and app', 'When you open the website or app, we count the visit: the time, the page and whether it was a phone or a computer. To count each visitor once a day we keep a code made from your IP address and browser; it changes every day and doesn\'t show who you are. Only if you accept in the cookie notice, we also record your IP address, browser, language, time zone, screen size, the site you came from, your approximate area and, if you are signed in, your name, and the same name when you open a helper\'s profile. We use this to count visitors and improve the site, not for advertising. Only our team sees it. We delete these records after 13 months. When your account is deleted, we remove your name, IP address and area from them. You can change your choice at any time with "Cookie choice" at the bottom of the page.'],
      ['SOS', 'Pressing SOS sends an alert to the people on the visit, the family following it and our team, with your position if your phone allows it. We ask for the position only at that moment; we do not follow you in the background.'],
      ['Police check of helpers', 'Our team applies for the police check. For this we ask helpers who agree for their father\'s or husband\'s name, their current and permanent address, a photo of a proof of address and a photo of their face. We give these, with the name, date of birth, mobile number, ID and photo of the helper, to the police and to nobody else. We store them encrypted, only our team can open them, and each look is recorded. They are deleted when the account is deleted for good.'],
      ['Background checks on helpers', 'For helpers, we record which checks our team did, the result, the date and how long it counts. Customers see the checks a helper passed.'],
      [bank('ID, PAN and bank details of helpers', 'ID and PAN of helpers'), 'To check who a helper is' + bank(' and to pay them', '') + ', we ask helpers who agree for the last 4 digits and a photo of their Aadhaar with the first 8 digits covered (or another government ID)' + bank(', their', ' and their') + ' PAN with a photo' + bank(', and a bank account in the same name', '. We don\'t ask for a bank account now, because customers pay helpers directly; if a helper gave us one earlier, we keep it in the same way') + '. We never ask for or keep the full Aadhaar number. The photos, PAN and account number are stored encrypted. Only our team can open them, and each look is recorded. ' + bank('Bank details go to our payment partner to send the money. ', '') + 'Photos we refuse are deleted at once, and everything is deleted when the account is deleted for good.'],
      ['The Browse helpers page', 'Helpers we approved are listed on a public page that anyone can open: first name, city, rating, jobs done, the checks they passed, their services and what they wrote about themselves. A helper\'s photo is on it only if they agree, and they can take it off at any time. We never show a surname, phone number or address there.'],
      ['Ratings', 'After a job, the customer can rate the helper, and other customers see that rating. The helper can rate the customer too: helpers see only the average, before they accept a job, and our team sees each rating with its note. These are deleted when the customer\'s account is deleted for good.'],
      ['Phone numbers and addresses in bookings', 'Once a helper accepts your booking, they see your address and phone number and you see theirs, so you can reach each other. Before that, helpers see only your area.'],
    ]),
    'delete-account': { ...legal['delete-account'], body: legal['delete-account'].body.map(([title, text]) => [title, title === 'What is deleted' ? DELETED : text]) },
    terms: online ? {
      ...legal.terms,
      body: [...legal.terms.body.filter(([title]) => title !== 'Bookings and payments'),
        ['Bookings and payments', 'The price is shown before you book and you pay it online when you book. We hold it until the job is done. It is paid to the helper, less our platform fee, when they enter the happy code you give them, or when our team settles a problem you or the helper reported. If nobody takes the booking or the helper doesn\'t come, the full amount comes back to your wallet. If you cancel late, the part shown before you cancel comes back. Helpers are independent: they set their own prices, within limits set by us, and choose the jobs they take.']],
    } : {
      ...legal.terms,
      body: [...legal.terms.body.filter(([title]) => title !== 'Bookings and payments'),
        ['Bookings and payments', 'The price is shown before you book. You pay the helper directly when the service is complete, and then give them the happy code that completes the job. ' + (brandSettings().company_name || 'Our company') + ' does not collect or hold this payment. Helpers are independent: they set their own prices, within limits set by us, and choose the jobs they take.']],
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
  stats: [['Background checked', 'ID and police check'], ['You choose', 'by rating and checks'], ['Report and photos', 'after every visit'], ['Start code', 'so you know who came']],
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
    ['Pick a companion', 'See companions near them, with their ratings and checks. They have 24 hours to accept, or less if the visit is sooner.'],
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
    ['How much does it cost?', 'Each companion sets their own price, within limits set by us. You see the full price when you have chosen the service and the companion, before you confirm.'],
    ['How do I pay?', 'Online, when you book. We hold the money. When the visit is over you get a happy code by email, and the companion is paid only when you or your parent give them that code.'],
    ['Can I book for my parents from abroad?', 'Yes. Sign up with your own email and phone number, and choose "Someone else" under "More options" when you book.'],
    ['Can the same companion come every week?', 'Yes. Choose "Every week" under "More options" when you book, pick the days and the companion. Once they accept, the visits of the next two weeks are always in your bookings. You can skip one, pause or end at any time.'],
    ['Do I get photos?', 'If you ask for them when you book, under "More options". Please check with your parent first. Only you, the family you share the visits with and our team can see them.'],
    ['What if something goes wrong during a visit?', 'In an emergency call 112 first, or 108 for an ambulance. The SOS button on the visit then alerts everyone on it and our team, in the app and by email. We can\'t send an ambulance ourselves.'],
    ['What is included in a hospital visit?', 'A companion goes with your parent from home, helps with the queue, papers and pharmacy, brings them back and writes you a short report, for up to 4 hours. Travel, medicines and hospital fees are extra. If it may take longer, book "Company for elders" by the hour instead.'],
    ['Which cities?', 'Enter your parents\' pincode when you book and you\'ll see who is nearby.'],
  ],
  finalTitle: 'Rather talk to someone first?',
  finalText: 'A short call, no obligation. We\'ll tell you honestly what we can do for your parents.',
  direct: {
    faq: { 3: ['How do I pay?', 'You pay nothing when you book. After the visit, you or your parents pay the companion directly by UPI or cash: the amount shown on the booking, nothing more. Then give them your happy code, which marks the visit complete.'] },
  },
}

// Families can set up regular visits themselves ("Every week" on the booking form, paid after each visit) or ask for a
// call-back. There is no monthly bill yet.
export const carePlans = [
  { name: 'Weekly company', for: 'Parents who are independent but alone a lot', items: ['A visit at a regular time each week', 'Walks, conversation, small errands', 'A report after each visit'] },
  { name: 'Company and errands', for: 'Parents who need a hand with things outside the house', items: ['Regular visits', 'Doctor and hospital visits with a companion', 'Medicines, bills and bank work'] },
  { name: 'After an illness', for: 'Parents recovering at home who want someone around more often', items: ['Several visits a week', 'Company for follow-up appointments', 'No nursing or medical care'] },
]
