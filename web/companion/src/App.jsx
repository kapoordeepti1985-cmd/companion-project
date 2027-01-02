import Saved from './Saved.jsx'
import { brandSettings, hiring, payOnline, testSite } from '@shared/brand.js'
import { useEffect } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AfterSignIn, AuthProvider, SignIn, useAuth } from '@shared/auth.jsx'
import Chats from '@shared/Chat.jsx'
import ProfileEditor from '@shared/Profile.jsx'
import GuidedCamera from './camera/GuidedCamera.jsx'
import AdminPage from '@shared/Admin.jsx'
import Shell from '@shared/Shell.jsx'
import { HomePage, siteRoutes } from '@shared/site/pages.jsx'
import { site } from './site.js'
import { detailsAllowed } from '@shared/consent.js'
import Footer from './helpers/Footer.jsx'
import { contactEmail, helperLegal, helperPages } from './helpers/content.js'
import Explore from './Explore.jsx'
import CompanionDetail from './CompanionDetail.jsx'
import Bookings, { BookingDetail } from './Bookings.jsx'
import Dashboard from './Dashboard.jsx'
import Membership from './Membership.jsx'
import Transactions from './Transactions.jsx'
import Wallet from './Wallet.jsx'
import PaidChatBar from './PaidChat.jsx'
import { ChatRequests, OnlineSwitch } from './Online.jsx'
import { adminGroups, UserActivity } from './AdminTabs.jsx'
import { AiChat, AiHome, AiList } from './AiSaathi.jsx'
import SiteLayout from '@shared/site/Layout.jsx'
import { get, post } from '@shared/api.js'
import { Err, useAction, useLoad } from '@shared/ui.jsx'
import { BecomeHelper, ForBusiness, HelperHome, OurServices } from './helpers/HelperSite.jsx'
import { HiringHome, HiringServices } from './helpers/Hiring.jsx'
import { hiringPages, JOIN } from './helpers/hiring.js'
import { AreasTab } from './helpers/AdminAreas.jsx'
import BrowseHelpers from './helpers/Browse.jsx'
import { BookPopupProvider, OpenBooking } from './helpers/BookPopup.jsx'
import { BookingThanks, TaskDetail } from './helpers/Customer.jsx'
import { CustomerHome, CustomerProfile, CustomerRatings, MyTasks, Payments } from './helpers/Account.jsx'
import { FamilyPage, JoinFamily, RegularVisits } from './helpers/Care.jsx'
import { FREE_TIMES, FreeTimesPage } from './helpers/FreeTimes.jsx'
import { HelperProfile, HelperRatings, JobDetail, Jobs, MyJobs, StartWorking, useWaiting } from './helpers/Helper.jsx'
import { HelperThanks, THANKS } from './helpers/Thanks.jsx'
import { FeaturesTab, HelpersTab, ServicesTab, TasksTab } from './helpers/AdminHelpers.jsx'
import { SitesTab, SiteSwitcher } from './helpers/AdminSites.jsx'
import { TestSiteBar } from './helpers/TestSiteBar.jsx'
import { Icon } from './helpers/icons.jsx'
import AppTabs from './helpers/AppTabs.jsx'
import RequestAlert from './helpers/RequestAlert.jsx'
import HomeScreenHint from './helpers/HomeScreenHint.jsx'
import { InstallButton } from './helpers/install.jsx'
import ServicesMenu from './helpers/ServicesMenu.jsx'
import { CareHome, CarePlansPage } from './helpers/CareSite.jsx'

// Admin → Features decides which parts of the website show (nothing is deleted when a part is off)
const feature = (key) => (brandSettings().features || {})[key] !== false
const isOn = (key) => (brandSettings().features || {})[key] === true

// "Hire staff" hidden in Admin → Services & prices: no links to its page
const hireStaff = () => brandSettings().hire_staff !== false

// the header and footer of the helper-marketplace website
const helperSite = () => ({
  ...site,
  about: { ...helperPages.about, team: site.about.team },
  contact: { ...site.contact, ...helperPages.contact, email: contactEmail() },
  safetyPage: helperPages.safetyPage,
  navMenus: feature('service_catalogue') ? { '/our-services': ServicesMenu } : null,   // the drop-down under "Services"
  registerLabel: 'Book now',
  workLink: ['/become-a-helper', 'Work with us', 'Want to earn?'],   // always in view at the top, also on a phone
  registerIcon: <Icon name="calendar-days" size={18} />,
  tagline: 'Your Trusted Helper',
  InstallButton,   // "Install app", at the top right
  quietHeader: true,   // the text size button is in the footer
  ticker: null,
  home: { ...site.home, safety: helperPages.about.values, finalTitle: 'What do you need help with?', ctas: [['/book', 'Book a helper'], ['/become-a-helper', 'Work with us']] },
  nav: [['/', 'Home'], ['/about', 'About'], ['/our-services', 'Services'], ...(feature('helper_browse') ? [['/browse-helpers', 'Helpers']] : []), ['/#how', 'How it works'], ['/become-a-helper', 'Work with us'], ['/contact', 'Contact']],
  footerTagline: `Verified local helpers for everyday tasks${hireStaff() ? ', and staff for your business' : ''}.`,
  Footer,
  footerCompany: [['/about', 'About us'], ['/#how', 'How it works'], ...(feature('helper_browse') ? [['/browse-helpers', 'Browse helpers']] : []), ['/staying-safe', 'Staying safe'], ['/#faq', 'Questions']],
  footerWork: [['/become-a-helper', 'Become a helper'], ['/signin?role=companion', 'Helper sign-in'], ...(hireStaff() ? [['/for-business', 'Hire staff'], ['/for-business#quote', 'Get a quote for a team']] : [])],
  legal: helperLegal(site.legal, payOnline()),
  demoProfiles: isOn('companion_pages') ? site.demoProfiles : null,
  join: isOn('companion_pages') ? site.join : null,
  pricing: isOn('companion_pages') ? site.pricing : null,
  places: isOn('companion_pages') ? site.places : null,
})
// ...while we are only hiring helpers (Admin → Helpers by area): every page speaks to helpers, and nothing can be booked
const hiringSite = () => ({
  ...helperSite(),
  about: { ...hiringPages.about, picture: helperPages.about.picture, team: site.about.team },
  contact: { ...site.contact, ...hiringPages.contact, email: contactEmail() },
  safetyPage: hiringPages.safetyPage,
  navMenus: null,
  registerLabel: 'Join as a helper',
  registerIcon: null,
  workLink: null,
  tagline: 'Work near your home',
  home: { ...site.home, safety: hiringPages.about.values, finalTitle: 'Choose your own work', ctas: [[JOIN, 'Join as a helper']] },
  nav: [['/', 'Home'], ['/our-services', 'Work and prices'], ['/#how', 'How to join'], ['/#faq', 'Questions'], ['/about', 'About'], ['/contact', 'Contact us']],
  footerTagline: 'Work near your home. Choose your own services, prices and regions.',
  footerBand: ['Become a helper', 'Choose your own work. Joining is free.', JOIN, 'Join as a helper'],
  footerServices: 'Work you can do',
  footerCompany: [['/about', 'About us'], ['/staying-safe', 'Staying safe'], ['/#faq', 'Questions']],
  footerWork: [['/become-a-helper', 'Become a helper'], ['/#how', 'How to join'], ['/#needs', 'What you need'], ['/signin?role=companion', 'Helper sign-in']],
})
// the header and footer of the parent-care website (Design "care")
const careSite = () => ({
  ...helperSite(),
  Footer: null,   // its own columns below
  registerLabel: 'Book a visit',
  ticker: ['🤝 Every companion checked by our team', '🏥 Company for doctor and hospital visits', '🧾 A short report after every visit', payOnline() ? '💰 Money held until the visit is done' : '💰 Pay after the visit', '✈️ Book for your parents from anywhere'],
  home: { ...helperSite().home, ctas: [['/book/elder_company', 'Book a visit'], ['/#callback', 'Request a call-back']] },
  nav: [['/', 'Home'], ['/our-services', 'Visits'], ['/care-plans', 'Regular visits'], ['/become-a-helper', 'Work with us'], ['/contact', 'Contact']],
  footerTagline: 'Care and company for your parents, wherever you live.',
  footerColumns: [
    ['For families', [['/our-services', 'Visits'], ['/care-plans', 'Regular visits'], ['/#how', 'How it works'], ['/#faq', 'Questions']]],
    ['For companions', [['/become-a-helper', 'Work with us'], ['/signin?role=companion', 'Companion sign-in']]],
    ['Company', [['/about', 'About'], ['/contact', 'Contact'], ['/staying-safe', 'Staying safe'], ['/legal/terms', 'Terms'], ['/legal/privacy', 'Privacy'], ['/legal/grievance', 'Grievance']]],
  ],
})
// Admin → Websites → Design: 'helpers' (TimBuckDo-style), 'care' (parent care) or 'companion' (the old companion
// site). A website without a design follows Admin → Features → "New home page". When the settings can't be loaded it
// is the helpers design, never the old companion site (a legal risk).
export const layout = () => brandSettings().layout || (feature('helper_home') ? 'helpers' : 'companion')
export const marketplace = () => layout() !== 'companion'
// Design "companion": the old companion website. Its companion profiles, sign-up, prices and city pages stay
// hidden while Admin → Features → "Companion pages" (a legal risk) is off.
const companionSite = () => ({
  ...site,
  demoProfiles: isOn('companion_pages') ? site.demoProfiles : null,
  join: isOn('companion_pages') ? site.join : null,
  pricing: isOn('companion_pages') ? site.pricing : null,
  places: isOn('companion_pages') ? site.places : null,
})
const isHiring = () => hiring() && marketplace()
const webSite = () => (isHiring() ? hiringSite() : layout() === 'care' ? careSite() : marketplace() ? helperSite() : companionSite())

export default function App() {
  return <AuthProvider><BrowserRouter>{testSite() && <TestSiteBar />}<Site /></BrowserRouter></AuthProvider>
}

// Public website pages work signed in or out; everything else is the app.
function Site() {
  const { pathname } = useLocation()
  useEffect(() => {
    try {
      if (sessionStorage.getItem('saathi.visited')) return
      sessionStorage.setItem('saathi.visited', '1')
    } catch { /* ignore */ }
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { return '' } })()
    const scr = typeof window !== 'undefined' && window.screen ? `${window.screen.width}x${window.screen.height}` : ''
    const vp = typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : ''
    post('/site/visit', {
      app: 'companion',
      path: window.location.pathname,
      ...(detailsAllowed() && { details: true, referrer: document.referrer || '', timezone: tz, language: navigator.language || '', screen: scr, viewport: vp }),
    }).catch(() => {})
  }, [])
  const w = webSite()
  const page = (El) => <SiteLayout site={w}><El site={w} /></SiteLayout>
  return (
    <BookPopupProvider on={marketplace()} title={layout() === 'care' ? w.registerLabel : 'Book a helper'}>
    {marketplace() && ['/', '/become-a-helper'].includes(pathname) && <HomeScreenHint brand={w.brand} />}
    <Routes>
      {siteRoutes(w)}
      {marketplace() && [
        <Route key="svc" path="/our-services" element={page(isHiring() ? HiringServices : OurServices)} />,
        ...(feature('helper_browse') && !isHiring() ? [<Route key="browse" path="/browse-helpers" element={page(BrowseHelpers)} />] : []),
        ...(isHiring() ? [] : [<Route key="biz" path="/for-business" element={page(ForBusiness)} />]),
        <Route key="join" path="/become-a-helper" element={page(BecomeHelper)} />,
      ]}
      {layout() === 'care' && !isHiring() && <Route path="/care-plans" element={page(CarePlansPage)} />}
      {feature('ai_saathi') && <Route path="/saathi-chat" element={<SiteLayout site={w}><AiList site={w} /></SiteLayout>} />}
      <Route path="*" element={<Gate />} />
    </Routes>
    {marketplace() && <AppTabs />}
    </BookPopupProvider>
  )
}

function Gate() {
  const { user } = useAuth()
  if (!user) {
    return (
      <Routes>
        <Route path="/" element={isHiring() ? <HiringHome site={hiringSite()} /> : layout() === 'care' ? <CareHome site={careSite()} /> : marketplace() ? <HelperHome site={helperSite()} /> : <HomePage site={companionSite()} />} />
        {marketplace() && ['/book', '/book/:slug'].map((p) => <Route key={p} path={p} element={<OpenPopup />} />)}
        {marketplace() && ['/family/join/:code', '/family', '/regular-visits'].map((p) => <Route key={p} path={p} element={<InviteSignIn />} />)}
        {feature('ai_saathi') && <Route path="/saathi-chat/:id" element={<AiSignIn />} />}
        <Route path="/signin" element={marketplace()
          ? isHiring() ? <SignIn title={site.brand} tagline="Join as a helper, or sign in. Use your email: we send you a code." roles={[['companion', 'Work as a helper']]} />
          : <SignIn title={site.brand} tagline="Verified local helpers for errands, elders, pets, events, tech, and staff for your business."
            roles={[['seeker', 'Book a helper'], ['companion', 'Work as a helper']]} />
          : <SignIn title={site.brand} tagline="Book a verified companion for coffee, a walk, an event or a city tour. Platonic company only, always in public."
            roles={[['seeker', 'Book companions'], ['companion', 'Earn as a companion']]} />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    )
  }
  const isCompanion = user.role === 'companion'
  if (marketplace()) return <MarketplaceApp user={user} isHelper={isCompanion} />
  const links = isCompanion
    ? [['/', 'Dashboard'], ['/my-bookings', 'Bookings'], ['/chats', 'Chats'], ['/wallet', 'Earnings'], ['/profile', 'Profile']]
    : [['/', 'Explore'], ['/saved', 'Saved'], ['/my-bookings', 'My bookings'], ['/chats', 'Chats'], ['/wallet', 'Wallet'], ['/profile', 'Profile']]
  return (
    <Shell title={site.brand} links={links} extra={<>{feature('live_chat_requests') && <OnlineSwitch />}{isCompanion && feature('live_chat_requests') && <ChatRequests />}</>}>
      <Routes>
        <Route path="/" element={isCompanion ? <Dashboard /> : <Explore />} />
        <Route path="/c/:id" element={<CompanionDetail />} />
        <Route path="/my-bookings" element={<Bookings />} />
        <Route path="/my-bookings/:id" element={<BookingDetail />} />
        <Route path="/chats" element={<BookingChats />} />
        <Route path="/chats/:id" element={<BookingChats />} />
        <Route path="/profile" element={<ProfileEditor Camera={GuidedCamera} />} />
        <Route path="/ai-chats" element={<AiHome />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/wallet" element={<Wallet bankAt="/" />} />
        {!isCompanion && <Route path="/saved" element={<Saved />} />}
        <Route path="/saathi-chat/:id" element={<AiChat />} />
        <Route path="/signin" element={<AfterSignIn />} />
        {!isCompanion && site.membership && <Route path="/membership" element={<Membership />} />}
        {user.admin && <Route path="/admin" element={<AdminPage groups={withHelperAdmin(adminGroups)} UserExtra={UserActivity} top={<SiteSwitcher />} />} />}
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Shell>
  )
}

// A signed-in customer's menu. On a phone the first five are the bar at the bottom; the dashboard links to the rest.
const customerLinks = (user) => (isHiring() ? [
  ['/', 'Dashboard', 'house'], ...(feature('helper_signup') ? [['/helper-profile', 'Work with us', 'briefcase']] : []), ['/my-tasks', 'My bookings', 'calendar-days'],
  ['/payments', 'Payments', 'receipt-indian-rupee'], ['/profile', 'My profile', 'user'], ['/ratings', 'Ratings', 'star'], ['/chats', 'Chats', 'message-circle'],
  ['/contact', 'Support', 'headset'], ...(user.admin ? [['/admin', 'Admin', 'shield-check']] : []),
] : [
  ['/', 'Dashboard', 'house'], ['/my-tasks', 'My bookings', 'calendar-days'], ['/payments', 'Payments', 'receipt-indian-rupee'],
  ['/ratings', 'Ratings', 'star'], ['/profile', 'My profile', 'user'], ['/chats', 'Chats', 'message-circle'],
  ...(feature('helper_browse') ? [['/browse-helpers', 'Browse helpers', 'users']] : []),
  ...(payOnline() ? [['/wallet', 'Wallet', 'wallet']] : []),
  ...(feature('helper_signup') ? [['/helper-profile', 'Work with us', 'briefcase']] : []),
  ['/contact', 'Support', 'headset'],
  ...(user.admin ? [['/admin', 'Admin', 'shield-check']] : []),
])

// The signed-in app when the helper marketplace is on. The old companion pages stay in the code and come back
// when their switches are on in Admin → Features.
function MarketplaceApp({ user, isHelper }) {
  const { pathname } = useLocation()
  const waiting = useWaiting(isHelper)
  const links = [['/', 'Tasks near me'], ['/my-jobs', 'My jobs'], [FREE_TIMES, 'My free times'], ['/ratings', 'Ratings'], ...(isOn('visit_plans') ? [['/regular-visits', 'Regular visits']] : []), ['/chats', 'Chats'], ...(payOnline() ? [['/wallet', 'Earnings']] : []), ['/helper-profile', 'Helper profile'], ['/profile', 'Profile']]
  const side = !isHelper && !pathname.startsWith('/admin') && customerLinks(user).map(([to, label, icon]) => [to, label, <Icon key={to} name={icon} />])
  const old = (key, el) => (isOn(key) ? el : <Navigate to="/" replace />)
  return (
    <Shell title={site.brand} links={isHelper ? links : customerLinks({}).filter(([to]) => to !== '/contact')} side={side} counts={waiting} sideOut={<Icon name="log-out" />}>
      {isHelper && isOn('helper_jobs') && <RequestAlert />}
      <Routes>
        <Route path="/" element={isHelper ? <Jobs /> : <CustomerHome more={customerLinks(user).slice(5)} />} />
        {!isHelper && ['/book', '/book/:slug'].map((p) => <Route key={p} path={p} element={<OpenPopup />} />)}
        {!isHelper && <Route path="/my-tasks" element={<MyTasks />} />}
        {!isHelper && <Route path="/my-tasks/:id" element={<TaskDetail />} />}
        {!isHelper && <Route path="/my-tasks/:id/thank-you" element={<BookingThanks />} />}
        {isOn('visit_plans') && <Route path="/regular-visits" element={<RegularVisits />} />}
        {!isHelper && isOn('family_sharing') && <Route path="/family" element={<FamilyPage />} />}
        {!isHelper && isOn('family_sharing') && <Route path="/family/join/:code" element={<JoinFamily />} />}
        {isHelper && <Route path="/my-jobs" element={<MyJobs />} />}
        {isHelper && <Route path="/my-jobs/:id" element={<JobDetail />} />}
        {isHelper && <Route path="/helper-profile" element={<HelperProfile />} />}
        {isHelper && <Route path={FREE_TIMES} element={<FreeTimesPage />} />}
        {isHelper && <Route path={THANKS} element={<HelperThanks />} />}
        {!isHelper && <Route path="/helper-profile" element={<StartWorking />} />}
        <Route path="/chats" element={<BookingChats />} />
        <Route path="/chats/:id" element={<BookingChats />} />
        <Route path="/profile" element={isHelper || isOn('companion_listing') ? <ProfileEditor Camera={GuidedCamera} /> : <CustomerProfile />} />
        <Route path="/ratings" element={isHelper ? <HelperRatings /> : <CustomerRatings />} />
        <Route path="/wallet" element={<Wallet />} />
        {!isHelper && <Route path="/payments" element={<Payments />} />}
        <Route path="/transactions" element={isHelper ? <Transactions /> : <Payments />} />
        <Route path="/signin" element={<AfterSignIn />} />
        <Route path="/explore" element={old('companion_listing', <Explore />)} />
        <Route path="/c/:id" element={old('companion_listing', <CompanionDetail />)} />
        <Route path="/my-bookings" element={old('companion_booking', <Bookings />)} />
        <Route path="/my-bookings/:id" element={old('companion_booking', <BookingDetail />)} />
        <Route path="/dashboard" element={old('companion_dashboard', <Dashboard />)} />
        <Route path="/saved" element={old('saved_companions', <Saved />)} />
        <Route path="/ai-chats" element={old('ai_saathi', <AiHome />)} />
        <Route path="/saathi-chat/:id" element={old('ai_saathi', <AiChat />)} />
        {user.admin && <Route path="/admin" element={<AdminPage groups={withHelperAdmin(adminGroups)} UserExtra={UserActivity} top={<SiteSwitcher />} />} />}
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Shell>
  )
}

function withHelperAdmin(g) {
  return {
    ...g,
    people: [['helpers', 'Helper approvals', HelpersTab, '/admin/helpers?status=pending'], ['areas', 'Helpers by area', AreasTab], ...(g.people || [])],
    money: [['tasks', 'Helper tasks', TasksTab, '/admin/tasks?status=attention'], ...(g.money || [])],
    settings: [['sites', 'Websites', SitesTab], ['features', 'Features', FeaturesTab], ['services', 'Services & prices', ServicesTab], ...(g.settings || [])],
  }
}

// a booking address opened directly (a shared link, a bookmark): the "Book a helper" popup over the homepage
function OpenPopup() {
  const { slug } = useParams()
  const [params] = useSearchParams()
  return <OpenBooking slug={slug} helper={params.get('helper')} kind={params.get('kind')} />
}

// opening a family invite while signed out: sign in (or up), then come back to it
function InviteSignIn() {
  const { pathname, search } = useLocation()
  return <Navigate to={`/signin?role=seeker&next=${encodeURIComponent(pathname + search)}`} replace />
}

// opening an AI chat while signed out: sign in, then come back to it
function AiSignIn() {
  const { pathname } = useLocation()
  return <Navigate to={`/signin?role=seeker&next=${encodeURIComponent(pathname)}`} replace />
}

function BookingChats() {
  return (
    <Chats Paywall={feature('paid_chat') ? PaidChatBar : undefined} emptyText="Message a companion or send a booking request to start a chat."
      headerExtra={(conv) => <>
        {conv.booking_id && <BookingLink id={conv.booking_id} />}
        {conv.other_user_id && feature('ai_saathi') && <ProfileAiButton userId={conv.other_user_id} name={conv.other_name} />}
      </>} />
  )
}

function BookingLink({ id }) {
  const { user } = useAuth()
  const to = marketplace() ? (user?.role === 'companion' ? `/my-jobs/${id}` : `/my-tasks/${id}`) : `/my-bookings/${id}`
  return <Link to={to}><button className="ghost small">{marketplace() ? 'Task' : 'Booking'}</button></Link>
}

function ProfileAiButton({ userId, name }) {
  const nav = useNavigate()
  const [profile] = useLoad(() => get(`/profiles/${userId}`), [userId])
  const act = useAction()
  if (!profile || brandSettings().hide_ai_chat) return null   // Admin → AI: "Hide AI chat"
  const enabled = !!profile.ai_simulation_enabled
  return <>
    <button className="ghost small" disabled={!enabled || act.busy} title={enabled ? '' : 'The profile owner has not enabled an AI simulation'} onClick={() => act.run(async () => {
      await post(`/ai/profile-simulations/${userId}`)
      nav(`/saathi-chat/${userId}`)
    })}>{act.busy ? 'Opening AI…' : enabled ? `AI simulation of ${name}` : 'AI simulation unavailable'}</button>
    <Err>{act.error}</Err>
  </>
}
