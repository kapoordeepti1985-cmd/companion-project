import { router } from 'expo-router'
import { View } from 'react-native'
import { useLoad, useUser } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { Btn, Card, H1, Icon, Loading, Screen, T } from '../ui/index.jsx'

export default function Thanks() {
  const user = useUser()
  const { data, error, reload } = useLoad('/helpers/me')
  if (!data) return <Loading error={error} retry={reload} />
  const waiting = data.profile?.status === 'pending'
  return (
    <Screen top footer={<Btn onPress={() => router.replace('/')}>OK</Btn>}>
      <View style={{ alignItems: 'center', gap: 12, paddingTop: 60 }}>
        <Icon name="check-circle" size={92} color={C.ok} />
        <H1>Thank you!</H1>
        <T center>{waiting ? 'Your details are saved and sent to our team.' : 'Your changes are saved.'}</T>
      </View>
      {waiting && <Card tone="sun"><T bold center style={{ fontSize: 18 }}>Approval pending</T><T center>{`Once you are approved, we will tell you by email at ${user?.email}.`}</T></Card>}
    </Screen>
  )
}
