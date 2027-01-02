// Words on the website while we are only hiring helpers (Admin → Helpers by area). Nobody can book yet, so everything here
// speaks to helpers. Write only what is true today: joining is free, no job or income is promised, booking opens area by
// area. `direct` replaces a line while online payment is off (forPayMode in content.js).
import { PHOTO as P } from '@shared/site/photos.js'

export const JOIN = '/signin?role=companion&next=/helper-profile'
// straight to the registration with this service ticked ("other": the box for a service that isn't in our list)
export const joinFor = (slug) => `/signin?role=companion&next=${encodeURIComponent(`/helper-profile?service=${slug}`)}`

export const hiringSlides = [
  { key: 'saathi', pill: 'We are hiring helpers', title: ['Become a', 'Helper', 'Near Your Home'], text: 'Choose your own work, your own price and the areas you want to work in. Joining is free.', cta: 'Join as a helper', photo: '/hero-care.webp', focus: '50% 20%' },
  { key: 'home', pill: 'Home and errands', title: ['Earn with', 'Everyday Jobs', ''], text: 'Shopping, queues, unpacking and carrying bags for people near you.', cta: 'See this work', photo: P.vegetables, focus: '50% 50%' },
  { key: 'care', pill: 'Care and company', title: ['Be Good Company for', 'Elders', ''], text: 'Go along to the doctor or the bank, take a walk, or just talk. We do an ID check and a police check with you first.', cta: 'See this work', photo: P.elderCouple, focus: '50% 4%' },
  { key: 'pets', pill: 'Pets', title: ['Love Animals?', 'Earn with Pets', ''], text: 'Walk dogs, feed cats and keep pets company while their people are out.', cta: 'See this work', photo: P.dogWalk, focus: '30% 40%' },
  { key: 'events', pill: 'Events', title: ['Work at', 'Parties and Events', ''], text: 'Set up, welcome guests, serve, take photos and clear up after.', cta: 'See this work', photo: P.wedding, focus: '50% 0%' },
  { key: 'tech', pill: 'Tech and study', title: ['Good with', 'Phones and Laptops?', ''], text: 'Set up phones, TVs and Wi-Fi, fill in online forms, or do typing work.', cta: 'See this work', photo: P.phoneMan, zoom: [0.5, 0.85, 1.7], focus: '50% 60%' },
  { key: 'business', pill: 'Shifts for businesses', title: ['Work by the', 'Shift', ''], text: 'Shops, events, warehouses and offices need people for a day or a festive rush.', cta: 'See this work', photo: P.workPair, focus: '50% 6%' },
]

export const hiringHome = {
  titleTag: 'Become a helper near your home',
  sub: 'Choose your services, your price and the areas you want to work in. Joining is free.',
  points: [['hand-coins', 'Free to join'], ['tag', 'You set your price'], ['blocks', 'You choose the work'], ['landmark', 'You choose the areas']],
  band: [['hand-coins', 'Joining is free'], ['tag', 'See the price before you accept'], ['calendar-days', 'Work when you are free'], ['lock', 'Your documents stay private']],
  motto: 'Choose your own work',
  steps: [
    ['Register with your email', 'We send you a code. There is no password to remember.'],
    ['Choose services, prices and regions', 'Tick the work you can do and set your price for each. Not in the list? Pick "Other" and type it. Then add the regions you can work in.'],
    ['Add your ID, PAN, bank account, address and selfie', 'All of them are required to register. Our team checks them, may call you, and then approves you.'],
  ],
  needs: [
    ['You are 18 or older', 'Everyone who joins must be an adult.'],
    ['A mobile number and an email', 'Customers call you on your mobile. Sign-in codes and requests come by email.'],
    ['Aadhaar or another government ID, and PAN', 'We ask for a photo of your Aadhaar with the first 8 digits covered.'],
    ['A proof of your address', 'For the police check, which our team does for you. The back of your Aadhaar is enough.'],
    ['A bank account in your own name', 'With the IFSC code, so that you can be paid.'],
  ],
  faq: [
    ['Who can join?', 'Anyone aged 18 or over with a government ID, a PAN card and a bank account in the same name. Students, homemakers, retired people and full-time workers are all welcome.'],
    ['Does it cost anything to join?', 'No. Joining is free and there is no plan to buy. We take a platform fee only when you complete a job, and you see it before you set your price. Never pay anyone who says they can get you in.'],
    ['Which services can I provide?', 'As many as you like from our list: home and errands, care and company, pets, events, tech, and shifts for businesses. If your work isn\'t in the list, choose "Other" and type it. We send it to our team, and if we add it you can set your price.'],
    ['Who sets the price?', 'Each service has a standard price. You can set your own price within the limits shown. Customers who choose you in Browse Helpers pay your price. When a request goes to all helpers nearby, the standard price counts. You always see the price before you accept.'],
    ['In which regions can I work?', 'Around your home pincode, and in up to 10 more areas that you add. You can change them any time in your helper profile.'],
    ['Can I choose when I work?', 'Yes. Choose your days and hours when you join, and mark the dates when you are not free. You can change them any day under "My free times".'],
    ['When do I get my first job?', 'We are adding helpers first. Then we open booking for customers area by area, starting where enough helpers have joined. We tell you by email when it opens in your area. We can\'t promise a number of jobs.'],
    ['How do I get paid?', 'The customer pays online when booking. Your share is locked in your wallet until you finish the job and enter their happy code. Then you can withdraw it to your bank account.'],
    ['Is this a job with a salary?', 'No. You work for yourself. You choose the services, the price, the regions and which requests you accept.'],
    ['Do I need experience?', 'Not for most services. For work with elders, children and pets, our team also does an ID check and a police check with you, and clears you for this work.'],
    ['Are my Aadhaar and PAN safe?', 'We never ask for your full Aadhaar number: cover the first 8 digits in the photo. Your documents are stored encrypted, only our team can open them, and each look is recorded. Customers never see them.'],
    ['What if I feel unsafe at a job?', 'Stop and leave. In danger call 112 first. The SOS button on the job then alerts our team. You can report or block any customer.'],
    ['I want to book a helper. Can I?', 'Not yet. Booking opens area by area once enough helpers have joined. Send us a message with your pincode through the Contact page.'],
  ],
  direct: {
    steps: { 2: ['Add your ID, PAN, address and selfie', 'All of them are required to register. Our team checks them, may call you, and then approves you.'] },
    needs: { 4: ['A way to take UPI payments', 'The customer pays you directly after the job. You don\'t need to give us bank details.'] },
    faq: {
      1: ['Does it cost anything to join?', 'No. Joining is free and there is no plan to buy. For now you also keep the full amount the customer pays. A fee may come later, and we will tell you before it starts. Never pay anyone who says they can get you in.'],
      0: ['Who can join?', 'Anyone aged 18 or over with a government ID and a PAN card in the same name. Students, homemakers, retired people and full-time workers are all welcome.'],
      7: ['How do I get paid?', 'The customer pays you directly when the service is complete, by UPI or cash. You don\'t need to give us bank details. Then you enter the customer\'s happy code to complete the job.'],
    },
  },
}

export const hiringPages = {
  about: {
    title: 'Work near your home, on your own terms.',
    photo: P.vegetables,
    lead: 'Saathi brings together people who need a hand and local helpers who want to earn.',
    story: [
      ['Why Saathi exists', ['Many people have time and skills, but no easy way to find work close to home. And many families need one more person: someone to go along to the doctor, walk the dog or help at a party.',
        'Saathi brings the two together. You choose the services, the price and the regions. When a customer near you needs help, you see the job and the price and decide if you take it.']],
      ['Helpers first', ['We are adding helpers first. When an area has enough of them, we open booking for customers there. That way you get requests, and customers find someone who can come.']],
      ['What we don\'t do', ['Saathi is not a dating or escort service, and our helpers are not nurses or doctors. Anyone who misuses it is removed.']],
    ],
    values: [
      ['Your choice', 'You choose the services, the regions and the jobs you take. You can say no to any request.'],
      ['Clear prices', 'You see the price before you accept, and it doesn\'t change after.'],
      ['Checked people', 'We ask every helper for a selfie, an ID and a PAN card. Care work needs an ID check, a police check and an extra clearance.'],
      ['Your privacy', 'A customer sees your phone number only after you accept their job. They never see your documents.'],
    ],
  },
  contact: { photo: null, lead: 'Questions about joining, your documents, prices or regions? A real person reads every message.',
    topics: [['companions', 'Becoming a helper'], ['account', 'My account or documents'], ['payments', 'Prices and getting paid'], ['safety', 'Safety concern'], ['booking', 'I want to book a helper'], ['general', 'Something else'], ['press', 'Press or partnership']] },
  safetyPage: {
    title: 'Staying safe as a helper',
    photo: null,
    lead: 'Simple rules that protect both you and the customer.',
    groups: [
      { title: 'Before you join', items: ['Joining is free. Never pay anyone to become a helper.', 'Send your documents only in your helper profile, never in a chat or on WhatsApp.', 'Cover the first 8 digits of your Aadhaar in the photo.'] },
      { title: 'At the job', items: ['Read the job and the area before you accept.', 'Tell a family member where you are going.', 'Ask for the start code when you arrive.', 'Stop and leave if you feel uncomfortable.'] },
      { title: 'Never allowed', items: ['Any request for sexual services or romance.', 'Asking a customer for a PIN, password or bank OTP.', 'Photos or videos of someone without their permission.', 'Medical treatment or nursing.'] },
      { title: 'If something goes wrong', items: ['Call 112 if anyone is in danger, or 108 for an ambulance.', 'Press SOS on the job. It alerts our team.', 'Block or report the person so they cannot contact you again.'] },
    ],
  },
}
