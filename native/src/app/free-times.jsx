import { useState } from 'react'
import { put, useAction, useLoad } from '../lib/api.js'
import { loadBoard } from '../lib/board.js'
import { C } from '../lib/theme.js'
import { timesWrong, toForm, toServer } from '../lib/times.js'
import { when } from '../lib/words.js'
import { Btn, Card, Err, Loading, Row, Icon, Screen, T } from '../ui/index.jsx'
import { Times } from '../ui/Times.jsx'

export default function FreeTimes() {
  const { data, error, offline, reload, put: keep } = useLoad('/helpers/me/availability')
  const [f, setF] = useState(null)
  const [tried, setTried] = useState(false)
  const [saved, setSaved] = useState(false)
  const act = useAction()
  if (!data) return <Loading error={error} retry={reload} />
  const v = f || toForm(data), wrong = timesWrong(v)
  const save = () => { setTried(true); if (!wrong) act.run(async () => { keep(await put('/helpers/me/availability', toServer(v))); setF(null); setSaved(true); loadBoard() }) }
  return (
    <Screen offline={offline} footer={(f || act.error || saved) && <><Err>{act.error}</Err>
      {saved && !f ? <Row style={{ justifyContent: 'center', minHeight: 52 }}><Icon name="check-circle" color={C.ok} /><T bold color={C.ok}>Saved</T></Row> : <Btn busy={act.busy} onPress={save}>Save</Btn>}</>}>
      {data.jobs_outside.length > 0 && <Card tone="sun">
        <T bold>You have jobs outside these times:</T>
        {data.jobs_outside.map((j) => <T key={j.task_id}>{j.service_name} · {when(j.starts_at)}</T>)}
        <T small>{'They stay yours. If you can\'t go, open the job and press "I can\'t make it".'}</T>
      </Card>}
      <Times value={v} onChange={(x) => { setSaved(false); setF(x) }} error={tried && wrong} />
    </Screen>
  )
}
