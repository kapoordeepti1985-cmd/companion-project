// Hindi, with the website's own dictionary (web/shared/i18n) and a few texts that only the app has (hi-native.js).
// How a text is written there: see web/shared/i18n/index.js.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useSyncExternalStore } from 'react'
import website from '../../../web/shared/i18n/hi.js'
import { translator } from './translate.js'
import here from './hi-native.js'

const KEY = 'lang'
const find = translator({ ...website, ...here })
let lang = 'en'
const listeners = new Set()

export const LANGS = [['en', 'English'], ['hi', 'हिन्दी']]
export const getLang = () => lang
export const useLang = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, getLang, getLang)
export function setLang(to) {
  lang = to === 'hi' ? 'hi' : 'en'
  AsyncStorage.setItem(KEY, lang).catch(() => {})
  listeners.forEach((f) => f())
}
export async function startLang() { if (await AsyncStorage.getItem(KEY).catch(() => null) === 'hi') setLang('hi') }
export const tr = (text) => (lang === 'hi' ? find(text) : text)
export const addNames = find.addNames
