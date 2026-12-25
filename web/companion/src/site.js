import { PHOTO as P } from '@shared/site/photos.js'
import { legalPages } from '@shared/legal.js'
import { home } from './home.js'
import { DEMO_PROFILES } from '@shared/site/demo-profiles.js'

// Everything on Saathi's public website. Change the words here.
// Cities match the starter list in services/profile_service/main.py.
// Platform fee in percent. Must equal COMMISSION_PERCENT on the server (services/tests/test_fee.py checks).
const PLATFORM_FEE_PCT = 10

const CITIES = ['Delhi', 'Noida', 'Gurugram', 'Ghaziabad', 'Mumbai', 'Pune', 'Bengaluru', 'Hyderabad',
  'Chennai', 'Kolkata', 'Ahmedabad', 'Jaipur', 'Lucknow', 'Chandigarh', 'Indore', 'Kochi']

export const site = {
  brand: 'Saathi',
  commissionPct: PLATFORM_FEE_PCT, // pricing page and earnings calculator
  membership: false, // pay-per-booking model (Membership nav removed)
  registerLabel: 'Find a companion',
  // Sample profiles for client demos. Remove this line before launch.
  demoProfiles: DEMO_PROFILES,
  ticker: ['🤝 Platonic company, always in public', '✅ Every companion approved by our team', '💳 Secure online checkout, clear prices up front', '🛟 Check-in and SOS on every booking', '💼 Earn as a companion: set your own rate'],
  home: {
    ...home,
    showCities: true,
    showBlog: true,
    ctas: [['/discover', 'Explore Companions'], ['/become-a-companion', 'Become a Companion']],
  },
  footerTagline: home.footerTagline,
  nav: [['/', 'Home'], ['/discover', 'Discover'], ['/pricing', 'Pricing'], ['/contact', 'Contact']],
  // All services, same names as services/services_catalogue.json: [name, group, photo, line]
  services: [
    ['Coffee and conversation', 'Everyday', P.cafeTable, 'An easy hour or two of good talk'],
    ['Movies', 'Everyday', P.movies, 'Never watch alone again'],
    ['Dinner and cafe outings', 'Everyday', P.dinner, 'Try that new place together'],
    ['Shopping buddy', 'Everyday', P.shopping, 'A second opinion that is honest'],
    ['City exploring and tours', 'Everyday', P.cityStreet, 'A local shows you around'],
    ['Walks', 'Everyday', P.friendsWalking, 'Parks, markets and long chats'],
    ['Hanging out and meeting to talk', 'Everyday', P.girlsGroup, 'Just good company'],
    ['Gym partner', 'Everyday', P.gym, 'Keep showing up'],
    ['Gaming', 'Everyday', P.arcade, 'Arcades, consoles and game cafes'],
    ['Temple visits', 'Everyday', P.temple, 'Company for a visit'],
    ['Study or work buddy', 'Everyday', P.study, 'Focus together'],
    ['Listening companion', 'Everyday', P.twoWomenLaughing, 'Someone who really listens'],
    ['Street food', 'Everyday', P.streetFood, 'Chaat, momos and more'],
    ['Events and wedding plus-one', 'Events', P.wedding, 'Weddings, parties and work events'],
    ['Concerts', 'Events', P.concert, 'Better with company'],
    ['Dancing', 'Events', P.dancing, 'Classes, socials and parties'],
    ['Garba and Dandiya nights', 'Events', P.garba, 'Navratri done right'],
    ['Bike rides and adventure', 'Events', P.bikeRoad, 'Rides, treks and day outs'],
    ['Professional networking', 'Events', P.networking, 'Meetups and conferences'],
    ['Reels and YouTube co-star', 'Events', P.reels, 'With written consent'],
    ['Clubbing and nightlife', 'Night and travel', P.nightlife, 'Licensed venues, ends by 11 pm'],
    ['Travel partner', 'Night and travel', P.roadTrip, 'Day trips, no overnight stays'],
    ['Elder care', 'Care', P.elderCare, 'Extra checks and approval'],
    ['Medical appointment support', 'Care', P.medical, 'Company, not medical help'],
    ['Domestic help and errands', 'Care', P.errands, 'Extra checks and approval'],
  ],
  helpline: [['112', 'Emergency', 'Police, fire, ambulance'], ['181', "Women's helpline", 'Free, all India'], ['1930', 'Cyber crime helpline', 'Online fraud and scams'], ['[support]', 'Saathi support', 'Report a booking or a person']],
  // Platform fee: must equal COMMISSION_PERCENT on the server (a test checks both say the same).
  pricing: (() => {
    const pct = PLATFORM_FEE_PCT
    return {
      title: 'Pay only for the time you book',
      lead: 'No subscriptions and no credit packs. Browse free, then pay the companion\'s hourly rate when a booking is confirmed.',
      photo: P.friendsCafe,
      plans: [
        { name: 'Explore', price: 'Free', text: 'For anyone curious.', items: ['Browse every companion', 'Filter by city, activity and price', 'See rates, ratings and reviews', 'Create an account in a minute'], cta: 'Start exploring', to: '/discover' },
        { name: 'Book a companion', price: '₹500+', per: '/ hour', hot: 'Most popular', text: 'Pay the rate shown on the profile. Nothing more.', items: ['Pay online or from your wallet', 'Chat to plan the details', 'Check-in, check-out and SOS', 'Full refund if you cancel 24 hours ahead'], cta: 'Find a companion', to: '/discover' },
        { name: 'Become a companion', price: 'Free', per: 'to join', text: `Set your rate. Keep ${100 - pct}% of every booking.`, items: ['Your own rate and free times', 'Payouts to your bank account', 'Verified badge after approval', 'Decline any request, no reason needed'], cta: 'Apply now', to: '/become-a-companion' },
      ],
      example: { title: 'A 2-hour coffee at ₹900 an hour', rows: [['Companion\'s rate × 2 hours', '₹1,800'], [`Saathi fee (${pct}%, paid from the companion's share)`, `₹${(1800 * pct / 100).toLocaleString('en-IN')}`], ['Companion receives', `₹${(1800 * (100 - pct) / 100).toLocaleString('en-IN')}`], ['You pay', '₹1,800']] },
      refunds: [['Cancel 24 hours or more before the start', '100%'], ['Cancel less than 24 hours before', '50%'], ['The companion cancels', '100%'], ['A problem is reported and upheld', 'Decided by our team']],
      faq: [['Are there any hidden fees?', 'No. You pay the hourly rate on the profile multiplied by the hours you book. Food, tickets and travel during the plan are paid separately, as you agree.'], ['How do I pay?', 'When the companion accepts, pay online securely through Razorpay, or from your Saathi wallet. Payment is held safely until the booking ends.'], ['When does the companion get paid?', 'After the booking ends and a short hold for problem reports, Razorpay sends their share to their bank account.'], ['Do companions pay to join?', `No. Joining is free. Saathi keeps ${pct}% of each completed booking.`]],
    }
  })(),
  footerColumns: [
    ['Saathi', [['/about', 'About us'], ['/blog', 'Blog'], ['/contact', 'Contact'], ['/signin', 'Sign in']]],
    ['Help', [['/become-a-companion', 'Become a companion'], ['/staying-safe', 'Staying safe'], ['/#faq', 'FAQ'], ['/legal/delete-account', 'Delete your account']]],
    ['Legal', [['/legal/privacy', 'Privacy policy'], ['/legal/terms', 'Terms and community rules'], ['/legal/grievance', 'Grievance officer']]],
  ],

  about: {
    title: 'Company for the plans people keep putting off.',
    photo: P.friendsLawn,
    lead: 'Saathi connects people with verified companions for everyday plans: a coffee, a city walk, a wedding, a gym session. Platonic, public and paid fairly.',
    story: [
      ['Why Saathi exists', ['Plenty of people skip things they would enjoy simply because they have no one to go with: a concert, a morning walk, exploring a new city, a family wedding. Others have free hours and would happily spend them as good company.',
        'Saathi brings the two together in a clear, safe way. Companions set their own rates and free times. People book a slot, pay online through our payment gateway, and meet in a public place.']],
      ['What Saathi is not', ['Saathi is not a dating app and not an escort service. Bookings are for platonic company in public places only. Anyone who asks for more is removed, and serious cases are reported to the police.']],
    ],
    values: [
      ['Platonic, always', 'Clear rules and quick bans keep Saathi about company, nothing else.'],
      ['Verified people', 'Every companion passes a selfie check and is approved by our team before being listed.'],
      ['Fair to companions', 'Companions set their own rate and keep their share of every booking.'],
      ['Clear money', 'Prices are shown up front, payments go through a secure payment gateway, and refund rules are written down.'],
    ],
    team: 'Saathi is built by [company name], a small team based in Noida, Uttar Pradesh.',
  },

  contact: {
    photo: P.cafeTable,
    lead: 'Questions about a booking, becoming a companion, payments or safety. A real person reads every message.',
    email: '[support email]',
    topics: [['general', 'General question'], ['account', 'My account'], ['payments', 'Payments or refunds'], ['companions', 'Becoming a companion'], ['safety', 'Safety concern'], ['press', 'Press or partnership']],
  },

  safetyPage: {
    title: 'Staying safe on Saathi',
    photo: P.friendsWalking,
    lead: 'Rules that protect both the person booking and the companion. Everyone agrees to them before every booking.',
    groups: [
      { title: 'For everyone', items: ['Meet only in the public place named in the booking.', 'No homes, hotel rooms or private vehicles.', 'Keep chats and payments inside Saathi.', 'Either person can end a booking at any time if they feel uncomfortable.'] },
      { title: 'During a booking', items: ['Check in when you meet and check out when you finish.', 'Share your booking details with a friend.', 'Use the SOS button if you feel unsafe. It shows 112 and 181 and alerts our team.', 'Alcohol and nightlife bookings must end by 11 pm.'] },
      { title: 'Never allowed', items: ['Any request for sexual services or romance.', 'Pressure to move somewhere private.', 'Asking for money or gifts outside the booking.', 'Filming someone without their written agreement.'] },
      { title: 'If something goes wrong', items: ['Leave, and call 112 if you are in danger.', 'Report a problem from the booking page. The payout is held until our team decides.', 'Block the person so they cannot contact you again.', 'Keep screenshots of messages if you plan to go to the police.'] },
    ],
  },

  blogTitle: 'Plans, company and good practice',
  blogPhoto: P.friendsCafe,
  blogLead: 'How Saathi works, ideas for bookings, and advice for companions.',
  blog: [
    {
      slug: 'what-a-companion-booking-is', tag: 'Getting started', readMins: 3, photo: P.friendsCafe,
      title: 'What a companion booking is (and what it is not)',
      summary: 'Saathi is for platonic company in public. Here is exactly what that means.',
      body: [
        [null, 'A Saathi booking is simple: you pay a verified companion for their time and company during an activity you both agreed on, in a public place.'],
        ['Good reasons to book', ['Someone new to a city who wants a local to show them around. A person who wants a gym partner to stay consistent. An older parent who would enjoy company on a temple visit. Someone who needs a plus-one for a work event or wedding. A student who studies better with a study buddy.']],
        ['What it is not', ['It is not dating, and it is not an escort service. No romance, no physical contact beyond a handshake, no private places. These rules protect both sides, and breaking them means a permanent ban.']],
        ['Why the rules help', ['Clear limits make it easy for good companions to say yes, and easy for everyone to spot when something is wrong.']],
      ],
    },
    {
      slug: 'plan-your-first-booking', tag: 'How to', readMins: 3, photo: P.cafeTable,
      title: 'How to plan your first booking',
      summary: 'Choosing a companion, picking a place and what to expect on the day.',
      body: [
        [null, 'Your first booking takes about five minutes to set up.'],
        ['Choose', ['Filter by city and activity. Read each companion’s bio, languages and reviews. Pick someone whose interests match the plan.']],
        ['Book', ['Choose a free slot and name a public place: a cafe, mall, park, venue or event. Add a short note about the plan. The companion accepts or declines; if they accept, pay online securely to confirm.']],
        ['On the day', ['Check in when you meet. Keep to the plan and the place. Check out when you finish, then leave an honest review. If anything goes wrong, use the SOS button or report a problem from the booking page.']],
      ],
    },
    {
      slug: 'earning-as-a-companion', tag: 'For companions', readMins: 4, photo: P.friendsTwoMen,
      title: 'Earning as a companion: what to know before you start',
      summary: 'Rates, availability, payouts and the habits of companions who get booked again.',
      body: [
        [null, 'Being a companion suits people who are friendly, reliable and good at making others feel comfortable. Here is how it works.'],
        ['Set your rate and times', ['You choose your hourly rate and the times you are free. Start with a fair rate; once you have good reviews, you can raise it.']],
        ['Getting paid', ['People pay Saathi online, through our payment gateway, when you accept. After the booking ends and a short hold for problem reports, Razorpay sends your share to your bank account.']],
        ['What gets you rebooked', ['Arriving on time, sticking to the plan, being a good listener, and replying to requests quickly. Reviews only come from completed bookings, so every booking counts.']],
        ['Stay safe', ['Only accept bookings in public places. Decline anything that feels off, and report it. You never have to explain why you decline.']],
      ],
    },
  ],

  places: {
    base: '/companions-in',
    photo: P.cityStreet,
    cities: CITIES,
    indexTitle: 'Find a companion in your city',
    indexLead: 'Saathi is starting with these cities. Pick yours to see what you can book.',
    cityLabel: (c) => `Companions in ${c}`,
    cityLead: (c) => `Book a verified companion in ${c} for coffee, a city walk, a gym session, an event and more. Platonic company, always in public.`,
    cityPick: (c) => `What you can book in ${c}`,
    cityCta: (c) => `Book a companion in ${c}`,
    activityLabel: (a, c) => `${a} companion in ${c}`,
    activityLead: (a, c) => `Book a verified companion in ${c} for ${a.toLowerCase()}. Pick a time, pay online, and meet in a public place.`,
    placeNote: 'Companions set their own rates and free times. Every booking must name a public place.',
    activities: [
      ['coffee-and-conversation', 'Coffee and conversation', 'Good conversation over a coffee, for an hour or two.', ['Pick a cafe you both can reach easily.', 'Mention topics you would enjoy in your booking note.', 'One to two hours is the usual length.'], P.cafeTable],
      ['city-tours', 'City tour', 'A local shows you around markets, monuments and food spots.', ['Share the places you most want to see.', 'Book a half-day slot for a proper tour.', 'Entry tickets and food are paid separately.'], P.cityStreet],
      ['gym-partner', 'Gym partner', 'Someone to train with, so you keep showing up.', ['Say which gym or park you use.', 'Regular weekly slots work best.', 'Your companion is a partner, not a certified trainer.'], P.gym],
      ['wedding-plus-one', 'Wedding and event plus-one', 'A friendly plus-one for weddings, parties and work events.', ['Share the dress code and timings early.', 'Book the whole event length plus travel time.', 'Events must be public or with many guests.'], P.wedding],
      ['shopping-buddy', 'Shopping buddy', 'A second opinion while you shop.', ['Pick a mall or market.', 'Share what you are shopping for.', 'Two hours is usually enough.'], P.shopping],
      ['temple-visits', 'Temple visit', 'Company for a visit to a temple or place of worship.', ['Check visiting hours and dress rules.', 'Popular with older people who want company.', 'Mention any language preference.'], P.temple],
      ['study-buddy', 'Study or work buddy', 'Someone to study or work alongside in a cafe or library.', ['Choose a quiet cafe or public library.', 'Say what you are working on.', 'Regular slots help build a habit.'], P.study],
      ['walks', 'Walk', 'A relaxed walk and a chat in a park.', ['Morning and evening slots are popular.', 'Choose a busy, well-lit park.', 'Wear comfortable shoes.'], P.friendsWalking],
    ],
  },

  join: {
    banner: { kicker: 'Free to join · Paid to your bank', title: 'Earn by being good company', text: `Set your own hourly rate and free times. Meet people for coffee, walks, events and more, always in public. Keep ${100 - PLATFORM_FEE_PCT}% of every booking.`, photo: P.monumentPair },
    title: 'Earn by being good company',
    photo: P.friendsLawn,
    lead: 'Set your own rate and hours. Meet people for coffee, walks, events and more, always in public, always platonic.',
    tiers: [
      { tag: 'Part-Time / Evenings', name: 'Cafe & Conversation', range: '₹1,200 – ₹2,600', unit: '/ day net', rate: 'Typical rate: ₹500 – ₹800/hr (3–4 hrs)', items: ['Casual coffee chats & cafe visits', 'Evening walks & city hangouts', 'Great for students & professionals'], cta: 'Start part-time', to: '/signin?role=companion' },
      { tag: 'Most Popular', name: 'Events & Outings', range: '₹2,600 – ₹4,500', unit: '/ day net', rate: 'Typical rate: ₹800 – ₹1,400/hr (4–5 hrs)', hot: 'Popular', items: ['Weddings & family functions', 'Concerts, movies & dining outings', 'Flexible weekend scheduling'], cta: 'Apply now', to: '/signin?role=companion' },
      { tag: 'Full Day', name: 'City Tours & Day Trips', range: '₹4,800 – ₹7,200+', unit: '/ day net', rate: 'Typical rate: ₹1,000 – ₹1,800/hr (6 hrs)', items: ['Local city tours & food trails', 'Shopping & networking events', 'Higher repeat bookings & tips'], cta: 'Apply now', to: '/signin?role=companion' },
    ],
    why: [
      ['Your rate, your hours', 'Choose your hourly rate and mark the times you are free. Accept only the bookings you want.'],
      ['Paid up front', 'People pay Saathi up front, online. Razorpay sends your share to your bank account after each booking.'],
      ['Protected', 'Public places only, check-ins, an SOS button and a team that acts on reports.'],
      ['Build a reputation', 'Reviews come only from completed bookings, so good companions stand out.'],
    ],
    steps: [
      ['Sign up as a companion', 'Add photos, a short bio, the languages you speak and the services you offer.'],
      ['Pass the checks', 'Take a selfie check. Our team reviews your profile and checks your ID by video call or in person.'],
      ['Set rate and times', 'Choose your hourly rate and mark your free slots. Once approved, you are listed and can take bookings.'],
    ],
    pay: [
      'The person booking pays Saathi online, through our payment gateway, after you accept. You never handle cash or chase payments.',
      'After the booking ends, your share is held for a short time in case of a problem report, then Razorpay sends it to your bank account.',
      `Saathi keeps ${PLATFORM_FEE_PCT}% of each completed booking. The other ${100 - PLATFORM_FEE_PCT}% is yours.`,
      'If someone cancels late, you still get part of the booking. If you cancel, the person gets a full refund.',
    ],
    rules: [
      'Platonic company only. No romance, no sexual services, no physical contact beyond a handshake.',
      'Public places only. Never a home, hotel room or private vehicle.',
      'Keep chats and payments on Saathi. Never ask for extra money or gifts.',
      'Arrive on time, check in and check out.',
      'Care services (elder care, medical appointment support, errands) need extra approval from our team.',
      'You must be 18 or older and show a valid government ID to our team.',
    ],
    faq: [
      ['How much can I earn?', 'It depends on your rate, your free hours and how many bookings you accept. You set the rate; Saathi keeps a commission and the rest is yours.'],
      ['Do I need experience?', 'No. You need to be reliable, friendly and respectful. Care services need relevant experience and extra approval.'],
      ['Can I decline a booking?', 'Yes, always, and you never need to give a reason.'],
      ['Is my phone number shared?', 'No. Chat happens inside Saathi. Contact details stay hidden unless both people choose to share.'],
      ['How long does approval take?', 'Our team reviews applications by hand. You get a notification when you are approved.'],
    ],
  },
}

site.legal = legalPages({
  brand: site.brand,
  what: 'your bookings, payments, check-ins and reviews',
  deleteSteps: 'Sign in, open Profile, and press "Delete my account" at the bottom. Open bookings must be finished or cancelled first, and any money left in your wallet refunded. Your account is deactivated straight away (you are signed out and your profile is hidden), and our team deletes your profile, photos and name, usually within 7 days. We email you when it is done.',
  extraTerms: [
    ['Platonic company only', 'Saathi is not a dating, escort or sexual service. Bookings are for company in public places only. Breaking this rule means a permanent ban and may be reported to the police.'],
    ['Bookings and payments', 'Payments are made to [company name] online through our payment gateway (Razorpay). Refunds follow the cancellation rules shown when you book. Companions are independent and set their own rates.'],
  ],
})
