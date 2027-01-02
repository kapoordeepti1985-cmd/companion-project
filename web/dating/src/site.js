import { PHOTO as P } from '@shared/site/photos.js'
import { legalPages } from '@shared/legal.js'
import { home } from './home.js'

// Everything on Desire Dooze's public website. Change the words here.
// Cities match the starter list in services/profile_service/main.py.
const CITIES = ['Delhi', 'Noida', 'Gurugram', 'Ghaziabad', 'Mumbai', 'Pune', 'Bengaluru', 'Hyderabad',
  'Chennai', 'Kolkata', 'Ahmedabad', 'Jaipur', 'Lucknow', 'Chandigarh', 'Indore', 'Kochi']

export const site = {
  brand: 'Desire Dooze',
  home,
  registerLabel: 'Join free',
  profileMode: 'dating',
  ticker: ['💘 Match on plans, not just photos', '✅ Selfie-verified profiles', '🔒 Your phone number stays private', '☕ Coffee, walks, gigs and street food dates', '💸 Free to join, swipe and chat'],
  footerTagline: home.footerTagline,
  nav: [['/#how', 'How it works'], ['/dates', 'Cities'], ['/staying-safe', 'Safety'], ['/blog', 'Blog'], ['/about', 'About'], ['/contact', 'Contact']],
  footerColumns: [
    ['Desire Dooze', [['/about', 'About us'], ['/blog', 'Blog'], ['/contact', 'Contact'], ['/signin', 'Sign in']]],
    ['Help', [['/staying-safe', 'Staying safe'], ['/#faq', 'FAQ'], ['/legal/delete-account', 'Delete your account'], ['/legal/grievance', 'Grievance officer']]],
    ['Legal', [['/legal/privacy', 'Privacy policy'], ['/legal/terms', 'Terms and community rules']]],
  ],

  about: {
    title: 'We built Desire Dooze for people who would rather meet than keep swiping.',
    photo: P.coupleBeach,
    lead: 'Most dating apps reward endless scrolling. Desire Dooze starts from the other end: what would you actually like to do together?',
    story: [
      ['Why Desire Dooze exists', ['Ask anyone in a big Indian city about dating apps and you hear the same story: hundreds of matches, a few dull chats, almost no real dates. Photos tell you what someone looks like, not whether you would enjoy an evening with them.',
        'So every Desire Dooze profile starts with a plan. Pick up to three things you would like to do on a first date, like coffee, a walk, a gig or street food, and Desire Dooze shows you people near you who picked the same. The first message writes itself.']],
      ['Built for India', ['Desire Dooze is launching city by city. It is designed around how people here actually date: safety first, privacy by default, and no pressure to share your number until you are ready.']],
    ],
    values: [
      ['Plans over profiles', 'A shared plan is a better start than a clever opening line.'],
      ['Safety is not a feature', 'Verification, hidden contacts and fast action on reports are built in from day one, not sold as extras.'],
      ['Privacy by default', 'Your exact location, email and phone number are never shown to other members.'],
      ['Honest about what we are', 'We are a small team building something new. When we get it wrong, tell us and we will fix it.'],
    ],
    team: 'Desire Dooze is built by [company name], a small team based in Noida, Uttar Pradesh.',
  },

  contact: {
    photo: P.coffeeCups,
    lead: 'Questions about your account, a safety concern, an idea or a press request. A real person reads every message.',
    email: '[support email]',
    topics: [['general', 'General question'], ['account', 'My account'], ['safety', 'Safety concern'], ['press', 'Press or partnership']],
  },

  safetyPage: {
    title: 'Staying safe on Desire Dooze',
    photo: P.coupleWindow,
    lead: 'Meeting someone new should feel exciting, not risky. These habits help, and our tools back you up.',
    groups: [
      { title: 'Before you meet', items: ['Chat on Desire Dooze for a while first. Keep your number private until you trust them.', 'Do a video call. Desire Dooze lets you call once you both turn it on.', 'Everyone you see here has passed a selfie check, but still be careful with profiles that have one photo or no bio.', 'Never send money, gift cards or OTPs to someone you met online, whatever the story.'] },
      { title: 'On the date', items: ['Meet in a busy public place, like a cafe, mall or popular market.', 'Tell a friend where you are going and who with, and check in with them.', 'Get there and back on your own. Do not accept a ride home on a first date.', 'Keep an eye on your drink and stay in control of how much you have.'] },
      { title: 'If something feels wrong', items: ['You can leave at any time. You do not owe anyone an explanation.', 'Block and report them on Desire Dooze: the button is on every profile and chat.', 'If you feel in danger, call 112. Women can also call 181.', 'Keep screenshots of messages if you plan to go to the police.'] },
      { title: 'Watch out for scams', items: ['Someone who quickly moves the chat to WhatsApp or Telegram.', 'Talk of investments, crypto, trading apps or "guaranteed returns".', 'Sudden emergencies that need money: hospital bills, customs fees, a stuck parcel.', 'Refusing every video call or always having a broken camera.'] },
    ],
  },

  blogTitle: 'Dating, plans and staying safe',
  blogPhoto: P.coupleSunsetWalk,
  blogLead: 'Practical ideas for better first dates and safer meetings.',
  blog: [
    {
      slug: 'first-date-ideas', tag: 'Date ideas', readMins: 4, photo: P.friendsFood,
      title: '12 first date ideas that are not awkward',
      summary: 'Skip the stiff dinner. These first dates give you something to do, so the conversation looks after itself.',
      body: [
        [null, 'The hardest part of a first date is the silence. Sitting across a table from a stranger turns every pause into pressure. The fix is simple: do something together. When your hands and eyes are busy, talking gets easier.'],
        ['Low-key and easy', ['Coffee at a busy cafe is the classic for a reason: it is short, cheap and easy to leave. A walk through a park or an old market works just as well and gives you things to point at and talk about.', 'Street food crawls are great in any Indian city. Split three or four small plates between you and you have a built-in conversation about what to try next.']],
        ['A bit more fun', ['A bookshop browse, a board game cafe, a gaming arcade or a short art exhibition all give you something to react to together. Bowling and mini golf add a little friendly competition.', 'Live music or a comedy open mic works best as a second date, when you already know you get along, because you cannot talk much during the show.']],
        ['What to avoid', ['Long movies on a first date mean two hours of silence. Late-night plans, house parties and anywhere far from public transport take away your easy exit. Keep the first date short, public and easy to leave. If it goes well, you can always plan a second.']],
        ['Use your Desire Dooze activities', ['Your profile already lists up to three things you would like to do. When you match with someone who picked the same thing, suggest it in your first message with a day and place. A specific plan gets a much quicker yes than "we should hang out sometime".']],
      ],
    },
    {
      slug: 'meeting-a-match-safely', tag: 'Safety', readMins: 3, photo: P.coupleCafe,
      title: 'Meeting a match for the first time: a safety checklist',
      summary: 'A short list to run through before, during and after your first meeting.',
      body: [
        [null, 'Most first dates are completely fine. A few simple habits make sure yours stays that way, and none of them take more than a minute.'],
        ['Before', ['Video call first. Five minutes on camera tells you more than a week of texting, and it confirms they are the person in the photos. On Desire Dooze, calls unlock once you both turn them on for that match.', 'Keep your number private until you trust them. Desire Dooze hides phone numbers in chats until both people choose to share.']],
        ['During', ['Pick a busy public place you know. Tell a friend where you will be and when you expect to leave. Travel there and back by yourself, keep your phone charged and stay in control of your drinks.']],
        ['After', ['If anything felt off, trust that feeling. Block and report them. Our team reviews every report. If you were threatened or hurt, call 112 and keep screenshots of your chats.']],
      ],
    },
    {
      slug: 'profile-that-gets-replies', tag: 'Profile tips', readMins: 3, photo: P.womanOutdoors,
      title: 'How to write a profile that gets replies',
      summary: 'Good photos, a specific bio and the right activities. What actually makes people message you.',
      body: [
        [null, 'A profile has one job: to give the right person an easy reason to say hello. Most profiles fail because they are vague.'],
        ['Photos', ['Lead with a clear, smiling photo of just you, face visible, no sunglasses. Add one full-length photo and one doing something you enjoy. Skip group shots where people have to guess which one is you.']],
        ['Bio', ['Specific beats clever. "Looking for someone to try every momo stall in Lajpat Nagar with" is easier to reply to than "love to laugh". Two or three short lines are enough.']],
        ['Activities', ['Choose activities you would genuinely enjoy on a first date. They show on your card and help Desire Dooze match you with people who want the same plan.']],
        ['Get verified', ['Take the selfie check. A verified badge tells people you are real, and some people only like verified profiles.']],
      ],
    },
  ],

  places: {
    base: '/dates',
    photo: P.cityStreet,
    cities: CITIES,
    indexTitle: 'Dating in your city',
    indexLead: 'Desire Dooze is starting with these cities. Pick yours to see date ideas and how it works near you.',
    cityLabel: (c) => `Dating in ${c}`,
    cityLead: (c) => `Meet single people in ${c} who want to do the same things you do. Match on a plan, chat, and meet somewhere public.`,
    cityPick: (c) => `First date ideas in ${c}`,
    cityCta: (c) => `Meet people in ${c}`,
    activityLabel: (a, c) => `${a} dates in ${c}`,
    activityLead: (a, c) => `Find people in ${c} who would also like a ${a.toLowerCase()} date. Match, chat, and plan it together.`,
    placeNote: 'Desire Dooze does not recommend specific venues. Choose a busy public place you both know, and always follow our safety guide.',
    activities: [
      ['coffee', 'Coffee', 'Short, easy and easy to leave. The classic first date.', ['Pick a busy cafe close to a metro station.', 'Keep it to an hour; plan a second date if it goes well.', 'Daytime coffee feels relaxed for both people.'], P.coupleCafe],
      ['walks', 'Walk', 'A walk through a park or market gives you plenty to talk about.', ['Choose a well-lit, busy route.', 'Weekend mornings and early evenings are best.', 'End near a cafe in case you want to keep talking.'], P.coupleSunsetWalk],
      ['street-food', 'Street food', 'Share a few small plates and turn the menu into the conversation.', ['Pick a busy market with plenty of stalls.', 'Ask about food preferences first, including vegetarian or Jain.', 'Split the bill or take turns paying.'], P.friendsFood],
      ['movies', 'Movie', 'Better as a second date: you get a shared story but little time to talk.', ['Grab a coffee before the show to chat.', 'Choose an early show so you get home easily.', 'Book seats in a busy multiplex.'], P.coffeeCups],
      ['concerts', 'Concert', 'Live music is a great second date once you know you get along.', ['Check the venue and how you will get home.', 'Meet before the show, not at the gate.', 'Stay together in the crowd and keep your phone charged.'], P.concert],
      ['gym', 'Workout', 'For people who would rather sweat than sip coffee.', ['Try a public park run or a drop-in class.', 'Keep it light; it is a date, not a competition.', 'Follow it with a juice or coffee.'], P.gym],
      ['bike-rides', 'Bike ride', 'A morning ride for people who like the outdoors.', ['Stick to known, busy routes for a first meeting.', 'Each person rides their own bike.', 'Share your route with a friend.'], P.bikeRoad],
      ['gaming', 'Gaming', 'An arcade or board game cafe gives you something fun to do together.', ['Pick a gaming cafe or arcade in a mall.', 'Choose games you can play while talking.', 'A little friendly competition helps.'], P.arcade],
    ],
  },
}

site.legal = legalPages({
  brand: site.brand,
  what: 'your likes, passes and matches',
  keep: 'We keep your data while your account is open. When we delete your account, your profile, photos, likes, matches and chats are removed. The email, date of birth and gender you registered with are locked away for 180 days, as the Information Technology Rules, 2021 require, and then deleted. Reports about safety are kept without your name.',
  urgent: 'Photos or videos that show a person naked, in a sexual act or impersonated (also edited or AI-made ones), shared without consent, are removed within 2 hours of a complaint. Content that a court or the government orders us to remove is taken down within 3 hours. Other content that breaks the law or our rules is acted on within 36 hours.',
  deleted: 'Your profile, photos, likes, matches and chats are removed for both people. The email, date of birth and gender you registered with are locked away for 180 days, as the law requires, and then deleted.',
  deleteSteps: 'Sign in, open Settings and press Delete my account. Your account is deactivated straight away and our team deletes it, usually within 7 days. We email you when it is done.',
})
