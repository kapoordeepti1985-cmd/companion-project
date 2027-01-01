import Constants from 'expo-constants'
import { router } from 'expo-router'
import { Linking } from 'react-native'
import { phoneText } from '../../../../web/shared/format.js'
import { SITE, signOut, useAction, useLoad, useUser } from '../../lib/api.js'
import { C } from '../../lib/theme.js'
import { ask, Btn, Card, H1, H2, Icon, LinkRow, Row, Screen, T } from '../../ui/index.jsx'
import LangPick from '../../ui/LangPick.jsx'

export default function Account() {
  const user = useUser()
  const me = useLoad('/helpers/me')
  const act = useAction()
  const site = (path) => () => Linking.openURL(SITE + path)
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
      <H2>On our website</H2>
      <Card style={{ paddingVertical: 2 }}>
        <LinkRow icon="card-account-details-outline" title="ID and PAN" onPress={site('/helper-profile#papers')} />
        <LinkRow icon="face-recognition" title="Photo and selfie check" onPress={site('/profile')} />
        <LinkRow icon="chat-outline" title="Chats" onPress={site('/chats')} />
        <LinkRow icon="headset" title="Contact us" onPress={site('/contact')} />
        <LinkRow icon="shield-lock-outline" title="Privacy policy" onPress={site('/legal/privacy')} last />
      </Card>
      <Btn kind="ghost" icon="logout" busy={act.busy} onPress={() => ask('Sign out?', 'Sign out', () => act.run(signOut))}>Sign out</Btn>
      <LinkRow icon="delete-outline" danger title="Delete my account" onPress={() => router.push('/delete-account')} last />
      <T small muted center raw>Saathi {Constants.expoConfig.version}</T>
    </Screen>
  )
}
