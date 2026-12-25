// Words on the helper-marketplace website (Admin → Features → "New home page").
// Change the text here; prices come from Admin → Services & prices.
import { PHOTO as P } from '@shared/site/photos.js'

export const CATEGORY_ICONS = { home: '🛒', care: '🤝', pets: '🐾', events: '🎉', tech: '💻', business: '🏢' }
export const SERVICE_ICONS = {
  errands: '🛒', home_setup: '📦', gift_wrapping: '🎁', elder_company: '🧓', kids_activities: '🧸', dog_walk: '🐕',
  pet_sitting: '🐈', event_help: '🎉', event_photos: '📸', tech_setup: '📱', research_typing: '⌨️',
  shopping_helper: '🛍️', personal_shopper: '👗', wedding_shopping: '💍', biz_promoters: '📣',
  biz_event_staff: '🎪', biz_sales: '🛍️', biz_warehouse: '📦', biz_office: '📞',
}

export const helperHome = {
  titleTag: 'Verified local helpers for everyday tasks',
  eyebrow: 'Verified helpers near you',
  headline: ['Too much on your plate?', 'Get a verified helper.'],
  sub: 'Errands, company for your parents, pets, parties, tech setup and staff for your business. Book in a minute, pay through the app, and the money is released only after the job is done.',
  heroPhoto: P.errands,
  quick: ['errands', 'shopping_helper', 'elder_company', 'dog_walk', 'event_help', 'tech_setup'],
  stats: [['ID & selfie', 'checked for every helper'], ['Pay safely', 'money held until the job is done'], ['Start code', 'helper starts only with your code'], ['Help in Hindi & English', 'WhatsApp support']],
  problemTitle: 'You can do it all yourself. You just don\'t have to.',
  problem: [
    ['⏰', 'The to-do list never ends', 'Pharmacy, bank, repairs, returns, gifts. Small jobs eat the whole weekend.'],
    ['🏠', 'Family needs you, from far away', 'Parents alone at home, a dog that needs a walk, kids who need help with homework.'],
    ['📈', 'Your business needs hands, for a day', 'A stall, a launch, a festive rush or a stock count. Hiring for one day is hard.'],
  ],
  forTitle: 'Where do you want to start?',
  forCards: [
    ['🙋', 'For you and your family', 'Book a helper for errands, elders, kids, pets, events and tech.', '/our-services', 'See services'],
    ['🏢', 'For your business', 'Book several helpers for a shift: events, sales, packing, calling.', '/for-business', 'Book staff'],
    ['🎓', 'Become a helper', 'Students and locals: earn on your own time, near your home.', '/become-a-helper', 'Join as a helper'],
  ],
  trustTitle: 'Trust built in',
  trust: [
    ['🪪', 'Checked helpers', 'Selfie check, ID and college check, and a call with our team before anyone is approved.'],
    ['🔢', 'Start code', 'The helper starts only with the 4-digit code on your booking, so you know it\'s the right person.'],
    ['💰', 'Money held, not paid', 'Your payment is held in your wallet and goes to the helper only after you confirm the job.'],
    ['⭐', 'Ratings and trust score', 'Every helper shows tasks done, ratings and badges for care work.'],
    ['🧓', 'Extra checks for care', 'Elder, child and pet care only by helpers our team has cleared for it.'],
    ['🛟', 'Support that answers', 'Report a problem from the booking; we hold the payment while we sort it out.'],
  ],
  howTitle: 'Built so you get your time back',
  steps: [
    ['Pick a service and a helper', 'Choose what you need, compare helpers near you by rating and price, and pick one. Signing up is free.'],
    ['Pay into your wallet', 'You pay only when you book. The amount is held, not paid, until the job is done. If your helper can\'t do it, it all comes back.'],
    ['Share the start code', 'When the helper arrives, read out your 4-digit code. The job starts.'],
    ['Confirm and rate', 'The helper sends a short report. You confirm, and only then the helper is paid.'],
  ],
  usesTitle: 'What people book',
  uses: [
    ['Every Sunday for papa', 'Two hours of company: a walk in the park and the newspaper read out loud.'],
    ['Diwali, sorted', 'Gift wrapping for 30 boxes and rangoli at the door, done in an afternoon.'],
    ['Launch day staff', 'Four helpers for a store opening: welcome desk, samples and queue help.'],
  ],
  faq: [
    ['Who are the helpers?', 'College students and local people who passed our checks: a selfie check, ID and college details, and a call with our team. Care tasks (elders, children, pets) need an extra clearance.'],
    ['How do I pay?', 'Add money to your wallet by UPI, card or net banking through Razorpay. When you book, the price is held in the wallet. It goes to the helper only after the job is done and you confirm it (or 24 hours after the helper finishes, if you don\'t respond).'],
    ['Who sets the price?', 'Each helper sets their own charge, and you see it before you book. Once you\'ve booked, that price doesn\'t change.'],
    ['What if the helper can\'t do it?', 'They have 24 hours to accept, or until the start if that is sooner. If they decline, don\'t answer or can\'t come, the full amount comes back to your wallet and you can pick someone else.'],
    ['Can I cancel?', 'Yes. It\'s free until 24 hours before the start, or any time before the helper accepts. After that, half comes back to you and the helper gets a share for keeping the time free.'],
    ['Is my address safe?', 'Helpers see only your area until they accept. Phone numbers stay hidden in the chat until you both choose to share them.'],
    ['How do helpers get paid?', 'Their share (the price minus our platform fee) goes to their wallet when the job is confirmed. They withdraw it to their bank account whenever they like.'],
    ['Something went wrong. What now?', 'Use "Report a problem" on the booking. The payment stays on hold while our team looks into it and decides on a refund or the payout.'],
  ],
  finalTitle: 'Get your time back today',
  finalText: 'Book a verified helper in a minute. Pay only for a job done.',
}

export const business = {
  title: 'Staff for a day, a week or a festive rush',
  lead: 'Book verified helpers for events, sales, warehouses and office work. One booking, one invoice with your GSTIN, pay through the app.',
  points: [
    ['📋', 'Tell us the shift', 'How many people, which day, how many hours and where.'],
    ['✅', 'Verified helpers take it', 'Each place is filled by a checked helper near your location.'],
    ['🔢', 'Check-in with a code', 'Each helper starts with their own code from your booking.'],
    ['🧾', 'GST invoice', 'Your company name and GSTIN on the booking. Pay only for the places filled.'],
  ],
  quotePoints: ['A price per person per day, agreed before the work starts', 'Backup helpers if someone drops out', 'A supervisor on site for teams of 20 or more', 'One GST invoice for the whole job'],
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
  pay: 'Joining is free and there is no plan to buy. We take a small platform fee only when you complete a job. The rest goes to your wallet when the customer confirms, and you withdraw it to your bank account whenever you like.',
}

// ---------------- Design "care": care for parents (Admin → Websites → Design) ----------------
export const careHome = {
  titleTag: 'Care and company for your parents, wherever you live',
  eyebrow: 'For families who can\'t always be there',
  headline: ['Your parents, looked after.', 'Even from far away.'],
  sub: 'A care manager who knows your parents by name, verified companions for visits, hospital trips and errands, and one number to call when something goes wrong. Updates to you, wherever you live.',
  heroPhoto: P.elder,
  stats: [['One care manager', 'for each family'], ['Verified companions', 'ID and background checked'], ['Updates to you', 'after every visit'], ['Hindi & English', 'call or WhatsApp']],
  pillars: [
    ['🧑‍💼', 'A care manager for your family', 'One person who knows your parents, plans the visits, checks in by phone and keeps you updated.'],
    ['🤝', 'Company, not just care', 'Conversation, walks, a temple visit, birthdays. Companions who are patient and kind.'],
    ['🏥', 'Doctor and hospital visits', 'A companion goes along, handles the paperwork and the pharmacy, and sends you the doctor\'s notes.'],
    ['🛒', 'Errands and the daily small things', 'Medicines, groceries, bills, the bank, a new phone set up. Done, with photos and receipts.'],
    ['📞', 'One number when something goes wrong', 'We help call an ambulance, reach the hospital and inform the family. Not a medical service: in a medical emergency call 112 or 108 first.'],
    ['🧾', 'Reports you can read', 'After each visit a short report with photos: how they are, what was done, what is next.'],
  ],
  companionTitle: 'Loneliness is the hardest part',
  companionText: 'Many parents are healthy and independent, and still alone most of the day. A regular visit from the same friendly companion changes the week: someone to talk to, walk with, play cards with, or take to the market.',
  companionPoints: ['The same companion every time, where possible', 'Visits planned around their routine', 'Birthdays and festivals remembered'],
  abroadTitle: 'Living in another city or abroad?',
  abroadText: 'Most of our families live away from their parents. You choose the plan and approve the visits; we do the rest on the ground and update you on WhatsApp or email in your time zone.',
  employerTitle: 'For employers',
  employerText: 'Offer parent care as an employee benefit. Your team worries less about home and stays focused at work. We set up a plan for your company.',
  howTitle: 'How it starts',
  steps: [
    ['Request a call-back', 'Tell us where your parents live. A care manager calls you, usually within one working day.'],
    ['A first visit', 'The care manager meets your parents, understands their routine, health and wishes.'],
    ['Your care plan', 'You get a plan and a price for the visits and help they need. Nothing starts until you agree.'],
    ['Regular care and updates', 'Visits, calls and errands as planned, with a report to you after each one.'],
  ],
  examplesTitle: 'What families ask us for',
  examples: [
    ['Sunday with papa', 'A two-hour visit every Sunday: a walk in the park, the newspaper read out, tea together.'],
    ['After the surgery', 'Daily check-ins for three weeks, medicines picked up, and a companion for every doctor visit.'],
    ['Mummy alone in Lucknow', 'A weekly visit, monthly bank work, and a video call set up with the grandchildren.'],
  ],
  faq: [
    ['Who visits my parents?', 'Companions who passed our checks: ID and selfie check, a background check and an interview. Elder care is only done by companions our team has cleared for it.'],
    ['Do you give medical care?', 'No. We are companions and coordinators, not nurses or doctors. For nursing or physiotherapy we can help you find a licensed provider. In a medical emergency call 112 or 108 first.'],
    ['How much does it cost?', 'It depends on how often we visit and what help is needed. After the first call and visit you get a written plan with the price; nothing is charged before you agree.'],
    ['Can I change or stop the plan?', 'Yes. Tell your care manager. Visits already done are paid; future visits are cancelled.'],
    ['How will I know what happened?', 'After each visit you get a short report with photos. Your care manager calls you every month, or more often if you want.'],
    ['Which cities?', 'Tell us where your parents live in the call-back form and we\'ll confirm whether we cover the area.'],
  ],
  finalTitle: 'Talk to a care manager',
  finalText: 'A short call, no obligation. We\'ll tell you honestly what we can do for your parents.',
}

// Plans are shown without prices: the price comes in the written plan after the first call and visit.
export const carePlans = [
  { name: 'Companion visits', for: 'Parents who are independent but alone a lot', items: ['A visit every week (2 hours)', 'Walks, conversation, small errands', 'A short report after each visit', 'Monthly call with you'] },
  { name: 'Care manager plan', for: 'Parents who need regular help and someone in charge', best: true, items: ['Everything in Companion visits', 'A dedicated care manager', 'Doctor and hospital visits with a companion', 'Medicines, bills and bank work', 'Help in an emergency, family informed'] },
  { name: 'Close care', for: 'After an illness or surgery, or parents living alone', items: ['Everything in the Care manager plan', 'A check-in call every day', 'Visits up to 3 times a week', 'Video call with you set up when you want', 'Priority help in an emergency'] },
]
