// The drop-down "English / हिन्दी" in the header. The choice is remembered on this device (index.js).
import { LANGS, offered, setLang, useLang } from './index.js'

export default function LangPicker() {
  const lang = useLang()
  if (!offered()) return null
  return (
    <select className="lang-pick" translate="no" aria-label="Language / भाषा" value={lang} onChange={(e) => setLang(e.target.value).catch(() => {})}>
      {LANGS.map(([key, name]) => <option key={key} value={key} lang={key}>{name}</option>)}
    </select>
  )
}
