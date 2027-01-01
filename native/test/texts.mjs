// Every text written in the app's screens, as it is given to the translator. Parts that change become 7.
import { parse } from '@babel/parser'
import { globSync, readFileSync } from 'node:fs'

const NOT_TEXT = new Set(['style', 'name', 'icon', 'kind', 'tone', 'color', 'href', 'testID', 'keyboardType', 'autoComplete', 'autoCapitalize', 'textContentType', 'animationType', 'behavior', 'accessibilityRole', 'keyboardShouldPersistTaps', 'size'])
const isText = (s) => /[A-Za-z]{2}/.test(s) && (/^[+A-Z"']/.test(s.trim()) || /\s/.test(s.trim())) && !/^[A-Z0-9_]+$/.test(s.trim())
export function texts(root) {
  const out = new Map()
  const note = (s, file) => { const t = s.replace(/\s*\n\s*/g, ' ').trim(); if (isText(t)) out.set(t, file) }
  for (const file of globSync('src/**/*.{jsx,js}', { cwd: root }).filter((f) => !/hi-native|theme\.js|translate|i18n|api\.js|fill\.js/.test(f))) {
    const walk = (n, parent) => {
      if (!n || typeof n !== 'object') return
      if (Array.isArray(n)) { n.forEach((x) => walk(x, parent)); return }
      if (n.type === 'ImportDeclaration' || n.type === 'BinaryExpression') return
      if (n.type === 'MemberExpression') { walk(n.object, n); return }
      if (n.type === 'JSXAttribute' && NOT_TEXT.has(n.name.name)) return
      if (n.type === 'CallExpression' && /^(useLoad|get|put|post|api|require|site|call|openURL|push|navigate|replace|getItem|setItem|removeItem|requireOptionalNativeModule|Error)$/.test(n.callee.name || n.callee.property?.name) && n.callee.name !== 'ask') { n.arguments.slice(1).forEach((x) => walk(x, n)); return }
      if (n.type === 'JSXElement' && n.openingElement.attributes.some((a) => a.name?.name === 'raw')) { n.openingElement.attributes.forEach((x) => walk(x, n)); return }
      if (n.type === 'JSXText') note(n.value, file)
      else if (n.type === 'StringLiteral') note(n.value, file)
      else if (n.type === 'TemplateLiteral') note(n.quasis.map((q) => q.value.cooked).join('7'), file)
      for (const k of Object.keys(n)) if (!['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments'].includes(k)) walk(n[k], n)
    }
    walk(parse(readFileSync(`${root}/${file}`, 'utf8'), { sourceType: 'module', plugins: ['jsx'] }).program)
  }
  return out
}
