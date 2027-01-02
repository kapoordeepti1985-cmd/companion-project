import Constants from 'expo-constants'
import { router } from 'expo-router'
import { phoneText } from '../../../../web/shared/format.js'
import { feature, payOnline, signOut, useAction, useLoad, useUser } from '../../lib/api.js'
import { C } from '../../lib/theme.js'
import { ask, Btn, Card, H1, Icon, LinkRow, Row, Screen, T } from '../../ui/index.jsx'
import LangPick from '../../ui/LangPick.jsx'

export default function Account() {
  const user = useUser()
  const me = useLoad('/helpers/me')
  const police = useLoad('/helpers/me/police').data   // only where the server asks for it
  const act = useAction()
  if (!user) return null
  const t = me.data?.trust
  return (
    <Screen top reload={me.reload}>
      <H1>Account</H1>
      <Card>
        <Row><Icon name="account-circle" size={54} color={C.brand} /><Row style={{ flex: 1, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
          {!!t?.name && <T raw bold style={{ fontSize: 18 }}>{t.name}</T>}<T raw small>{user.email}</T>{!!user.phone && <T raw small muted>{phoneText(user.phone)}</T>}</Row></Row>
        {!!t && <T small muted>{t.rating != null ? `★ ${t.rating} · ${t.tasks_done} tasks done` : 'No ratings yet'}</T>}
      </Card>
      <Card><T bold>Language</T><LangPick /></Card>
      <Card style={{ paddingVertical: 2 }}>
        <LinkRow icon="tag-outline" title="My services and prices" onPress={() => router.navigate('/services')} />
        <LinkRow icon="calendar-clock" title="My free times" onPress={() => router.push('/free-times')} last />
      </Card>
      <Card style={{ paddingVertical: 2 }}>
        <LinkRow icon="account-check-outline" title="My photo and checks" sub="Selfie check, address, password" onPress={() => router.push('/profile')} />
        {me.data?.profile && <LinkRow icon="card-account-details-outline" title={payOnline() ? 'ID, PAN and bank account' : 'ID and PAN'} onPress={() => router.push('/papers')} />}
        {me.data?.profile && police?.required && <LinkRow icon="shield-check-outline" title="Police check" onPress={() => router.push('/police')} />}
        {payOnline() && <LinkRow icon="wallet-outline" title="Wallet" onPress={() => router.push('/wallet')} />}
        <LinkRow icon="star-outline" title="Ratings" onPress={() => router.push('/ratings')} />
        {feature('visit_plans') && <LinkRow icon="calendar-sync-outline" title="Regular visits" onPress={() => router.push('/regular-visits')} />}
        <LinkRow icon="chat-outline" title="Chats" onPress={() => router.push('/chats')} last />
      </Card>
      <Card style={{ paddingVertical: 2 }}>
        <LinkRow icon="headset" title="Contact us" onPress={() => router.push('/contact')} />
        <LinkRow icon="shield-lock-outline" title="Privacy policy" onPress={() => router.push('/legal/privacy')} />
        <LinkRow icon="file-document-outline" title="Terms and community rules" onPress={() => router.push('/legal/terms')} last />
      </Card>
      <Btn kind="ghost" icon="logout" busy={act.busy} onPress={() => ask('Sign out?', 'Sign out', () => act.run(signOut))}>Sign out</Btn>
      <LinkRow icon="delete-outline" danger title="Delete my account" onPress={() => router.push('/delete-account')} last />
      <T small muted center raw>Saathi {Constants.expoConfig.version}</T>
    </Screen>
  )
}
