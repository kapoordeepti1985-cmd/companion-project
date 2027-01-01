import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { start, useUser } from '../lib/api.js'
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
  if (!ready || user === undefined) return null
  const helper = user?.role === 'companion'
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerTintColor: C.brand, headerTitleStyle: { color: C.navy, fontWeight: '800' }, headerShadowVisible: false, headerStyle: { backgroundColor: '#fff' }, headerBackButtonDisplayMode: 'minimal', contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Protected guard={!user}><Stack.Screen name="sign-in" options={{ headerShown: false }} /></Stack.Protected>
        <Stack.Protected guard={!!user && !helper}><Stack.Screen name="start-working" options={{ title: tr('Work with us') }} /></Stack.Protected>
        <Stack.Protected guard={helper}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: '' }} />
          <Stack.Screen name="job/[id]" options={{ title: tr('My job') }} />
          <Stack.Screen name="free-times" options={{ title: tr('My free times') }} />
          <Stack.Screen name="thanks" options={{ headerShown: false, gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={!!user}><Stack.Screen name="delete-account" options={{ title: tr('Delete my account') }} /></Stack.Protected>
      </Stack>
      {helper && <RequestAlert />}
    </>
  )
}
