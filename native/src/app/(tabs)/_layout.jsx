import { Tabs } from 'expo-router'
import { useBoard, waitingIn } from '../../lib/board.js'
import { tr, useLang } from '../../lib/i18n.js'
import { C } from '../../lib/theme.js'
import { Icon } from '../../ui/index.jsx'

const icon = (name) => ({ color }) => <Icon name={name} color={color} size={26} />
export default function TabLayout() {
  useLang()
  const n = waitingIn(useBoard()).length
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: C.brand, tabBarInactiveTintColor: C.muted, tabBarLabelStyle: { fontSize: 12, fontWeight: '700' }, tabBarStyle: { backgroundColor: '#fff', borderTopColor: C.line }, tabBarHideOnKeyboard: true }}>
      <Tabs.Screen name="index" options={{ title: tr('Home'), tabBarIcon: icon('home-outline'), tabBarBadge: n || undefined, tabBarBadgeStyle: { backgroundColor: C.go, color: '#fff' } }} />
      <Tabs.Screen name="jobs" options={{ title: tr('My jobs'), tabBarIcon: icon('calendar-check-outline') }} />
      <Tabs.Screen name="services" options={{ title: tr('My services'), tabBarIcon: icon('tag-outline') }} />
      <Tabs.Screen name="account" options={{ title: tr('Account'), tabBarIcon: icon('account-outline') }} />
    </Tabs>
  )
}
