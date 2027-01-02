// Draft text for the footer pages. Bracketed parts are yours to fill in.
// Have a lawyer review all of it before launch.
export function legalPages({ brand, what, deleteSteps, extraTerms = [], keep, urgent, deleted }) {
  return {
    privacy: {
      title: 'Privacy policy',
      body: [
        ['Who we are', `${brand} is run by [company name], [registered address], India. We are the Data Fiduciary for your personal data under the Digital Personal Data Protection Act, 2023.`],
        ['What we collect', `Your email, first name, date of birth, gender, photos, bio, city and approximate location, the activities you pick, your messages, ${what}, reports you make or receive, and the verification selfie you take.`],
        ['Why we use it', 'To create your account, show your profile to other members, run chat and safety features, check that you are 18 or older, stop fake accounts and abuse, and meet legal duties.'],
        ['Your consent', 'We ask for your consent when you sign up and before we use your location or camera. You can withdraw consent at any time by deleting your account.'],
        ['Who sees it', 'Other members see your profile, never your email or exact location. Your phone number and other contact details are shared only when you choose to share them. We do not sell your data.'],
        ['How long we keep it', keep || 'We keep your data while your account is open. When you delete your account we delete your profile and photos, and keep only what the law requires, such as payment records, for the period the law sets.'],
        ['Your rights', 'You can see, correct or delete your data, and complain to our Grievance Officer or to the Data Protection Board of India.'],
        ['Contact', 'Email [privacy email] or write to the Grievance Officer listed on the Grievance officer page.'],
      ],
    },
    terms: {
      title: 'Terms and community rules',
      body: [
        ['Who can join', `You must be 18 or older and legally able to agree to these terms. One account per person.`],
        ['Be real', 'Use your own name, photos and true age. Fake profiles, impersonation and catfishing lead to a ban.'],
        ['Be respectful', 'No harassment, threats, hate, nudity or sexual messages without consent. No asking anyone for money or offering money for sex.'],
        ...extraTerms,
        ['Meeting in person', 'Meet in public places, tell a friend where you are going, and leave if you feel unsafe. We cannot check everyone and you meet other members at your own risk.'],
        ['Our rights', 'We may remove content, suspend or ban accounts that break these rules, and report illegal activity to the police.'],
        ['Changes', 'We will tell you before these terms change in a way that matters.'],
        ['Law', 'These terms are governed by the laws of India. Courts in [city] have jurisdiction.'],
      ],
    },
    grievance: {
      title: 'Grievance officer',
      body: [
        ['Grievance Officer', '[Full name], [designation], [company name].'],
        ['How to reach them', 'Email: [grievance email]. Address: [postal address]. Phone: [optional phone number].'],
        ['What to include', 'Your account email, what happened, and links or screenshots if you have them.'],
        ['When we respond', 'We acknowledge every complaint within 24 hours and resolve it within 15 days of receiving it. Complaints about payments, bookings or refunds are also resolved within one month at the latest, as the Consumer Protection (E-Commerce) Rules, 2020 require.'],
        ['Urgent removals', urgent || 'Photos or videos that show a person naked, in a sexual act or impersonated, shared without consent, are removed within 24 hours of a complaint. Other content that breaks the law or our rules is acted on within 72 hours.'],
        ['If you are not satisfied', 'You can appeal our decision to the Government of India\'s Grievance Appellate Committee at gac.gov.in within 30 days of our reply (or if we do not reply in time). Consumer complaints can also go to the National Consumer Helpline (1915 or consumerhelpline.gov.in).'],
        ['Urgent danger', "If anyone is in danger, call 112 first. For women's safety, call 181."],
      ],
    },
    'delete-account': {
      title: 'Delete your account',
      body: [
        ['In the app', deleteSteps],
        ['By email', 'If you cannot sign in, email [support email] from the address you signed up with and ask us to delete your account.'],
        ['What is deleted', deleted || 'Your profile, photos, matches and chats are removed. We keep only records the law requires, such as payment records, for the period the law sets.'],
      ],
    },
  }
}
