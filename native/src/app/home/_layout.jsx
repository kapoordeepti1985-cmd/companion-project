// The customer's three pages at the bottom.
import { Tabs } from 'expo-router'
import { tr, useLang } from '../../lib/i18n.js'
import { C } from '../../lib/theme.js'
import { Icon } from '../../ui/index.jsx'

const icon = (name) => ({ color }) => <Icon name={name} color={color} size={26} />
export default function CustomerTabs() {
  useLang()
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: C.brand, tabBarInactiveTintColor: C.muted, tabBarLabelStyle: { fontSize: 12, fontWeight: '700' }, tabBarStyle: { backgroundColor: '#fff', borderTopColor: C.line }, tabBarHideOnKeyboard: true }}>
      <Tabs.Screen name="index" options={{ title: tr('Home'), tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="bookings" options={{ title: tr('My bookings'), tabBarIcon: icon('calendar-check-outline') }} />
      <Tabs.Screen name="me" options={{ title: tr('Account'), tabBarIcon: icon('account-outline') }} />
    </Tabs>
  )
}
