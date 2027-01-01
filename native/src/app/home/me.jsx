import Constants from 'expo-constants'
import { router } from 'expo-router'
import { phoneText } from '../../../../web/shared/format.js'
import { feature, signOut, useAction, useLoad, useUser } from '../../lib/api.js'
import { ask, Btn, Card, H1, Icon, LinkRow, Row, Screen, T } from '../../ui/index.jsx'
import LangPick from '../../ui/LangPick.jsx'

export default function Me() {
  const user = useUser(), me = useLoad('/profiles/me')
  const act = useAction()
  if (!user) return null
  return (
    <Screen top reload={me.reload}>
      <H1>Account</H1>
      <Card><Row><Icon name="account-circle" size={54} /><Row style={{ flex: 1, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
        {!!me.data?.display_name && <T raw bold style={{ fontSize: 18 }}>{me.data.display_name}</T>}<T raw small>{user.email}</T>{!!user.phone && <T raw small muted>{phoneText(user.phone)}</T>}</Row></Row></Card>
      <Card><T bold>Language</T><LangPick /></Card>
      <Card style={{ paddingVertical: 2 }}>
        <LinkRow icon="account-edit-outline" title="My profile" sub="Name, mobile number, address, password" onPress={() => router.push('/my-profile')} />
        <LinkRow icon="cash-multiple" title="Payments" onPress={() => router.push('/payments')} />
        <LinkRow icon="star-outline" title="Ratings" onPress={() => router.push('/my-ratings')} />
        {feature('visit_plans') && <LinkRow icon="calendar-sync-outline" title="Regular visits" onPress={() => router.push('/regular-visits')} />}
        {feature('family_sharing') && <LinkRow icon="account-group-outline" title="My family" onPress={() => router.push('/family')} />}
        <LinkRow icon="chat-outline" title="Chats" onPress={() => router.push('/chats')} last />
      </Card>
      <Card style={{ paddingVertical: 2 }}>
        <LinkRow icon="briefcase-outline" title="Work as a helper" onPress={() => router.push('/start-working')} />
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
