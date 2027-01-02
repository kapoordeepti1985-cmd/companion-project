import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { payOnline, start, useUser } from '../lib/api.js'
import { useKeepBoard } from '../lib/board.js'
import { startLang, tr, useLang } from '../lib/i18n.js'
import { C } from '../lib/theme.js'
import RequestAlert from '../ui/RequestAlert.jsx'

SplashScreen.preventAutoHideAsync().catch(() => {})

export default function Root() {
  const user = useUser()
  const [ready, setReady] = useState(false)
  useLang()
  useKeepBoard()
  useEffect(() => { Promise.all([startLang(), start()]).catch(() => {}).finally(() => { setReady(true); SplashScreen.hideAsync().catch(() => {}) }) }, [])
  // At the start, and when they sign in or out, the router opens the first page that is allowed. The pages for everyone are
  // offered a moment later, so that it lands on the right one and not on Contact us.
  const kind = !user ? 'out' : user.role
  const [landed, setLanded] = useState(null)
  useEffect(() => { if (!ready) return undefined; const t = setTimeout(() => setLanded(kind), 300); return () => clearTimeout(t) }, [ready, kind])
  if (!ready || user === undefined) return null
  const helper = user?.role === 'companion'
  const canBook = user?.role === 'seeker' || landed === kind   // for a visitor a moment later too
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerTintColor: C.brand, headerTitleStyle: { color: C.navy, fontWeight: '800' }, headerShadowVisible: false, headerStyle: { backgroundColor: '#fff' }, headerBackButtonDisplayMode: 'minimal', contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Protected guard={!user}><Stack.Screen name="sign-in" options={{ headerShown: false }} /></Stack.Protected>
        <Stack.Protected guard={!!user && !helper}>
          <Stack.Screen name="home" options={{ headerShown: false, title: '' }} />
          <Stack.Screen name="booking/[id]" options={{ title: tr('My booking') }} />
          <Stack.Screen name="payments" options={{ title: tr('Payments') }} />
          <Stack.Screen name="my-ratings" options={{ title: tr('Ratings') }} />
          <Stack.Screen name="my-profile" options={{ title: tr('My profile') }} />
          <Stack.Screen name="family" options={{ title: tr('My family') }} />
          <Stack.Screen name="start-working" options={{ title: tr('Work with us') }} />
        </Stack.Protected>
        <Stack.Protected guard={helper}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: '' }} />
          <Stack.Screen name="job/[id]" options={{ title: tr('My job') }} />
          <Stack.Screen name="free-times" options={{ title: tr('My free times') }} />
          <Stack.Screen name="papers" options={{ title: tr(payOnline() ? 'ID, PAN and bank account' : 'ID and PAN') }} />
          <Stack.Screen name="police" options={{ title: tr('Police check') }} />
          <Stack.Screen name="selfie" options={{ title: tr('Selfie check') }} />
          <Stack.Screen name="profile" options={{ title: tr('My photo and checks') }} />
          <Stack.Screen name="ratings" options={{ title: tr('Ratings') }} />
          <Stack.Screen name="wallet" options={{ title: tr('Wallet') }} />
          <Stack.Screen name="thanks" options={{ headerShown: false, gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="chats" options={{ title: tr('Chats') }} />
          <Stack.Screen name="chat/[id]" options={{ title: '' }} />
          <Stack.Screen name="notices" options={{ title: tr('Notifications') }} />
          <Stack.Screen name="regular-visits" options={{ title: tr('Regular visits') }} />
          <Stack.Screen name="delete-account" options={{ title: tr('Delete my account') }} />
        </Stack.Protected>
        {/* a visitor can choose a service and fill in the booking; only confirming it asks who they are */}
        <Stack.Protected guard={!helper && canBook}>
          <Stack.Screen name="book/index" options={{ title: tr('Book a helper') }} />
          <Stack.Screen name="book/[slug]" options={{ title: '' }} />
          <Stack.Screen name="helpers" options={{ title: tr('Browse Helpers') }} />
        </Stack.Protected>
        <Stack.Protected guard={helper || landed === kind}>
          <Stack.Screen name="contact" options={{ title: tr('Contact us') }} />
          <Stack.Screen name="legal/[page]" options={{ title: '' }} />
        </Stack.Protected>
      </Stack>
      {helper && <RequestAlert />}
    </>
  )
}
