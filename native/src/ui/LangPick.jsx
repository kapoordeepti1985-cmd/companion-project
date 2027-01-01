import { LANGS, setLang, useLang } from '../lib/i18n.js'
import { Chip, Row } from './index.jsx'
export default function LangPick() {
  const lang = useLang()
  return <Row style={{ gap: 8 }}>{LANGS.map(([k, name]) => <Chip key={k} on={k === lang} onPress={() => setLang(k)}>{name}</Chip>)}</Row>
}
