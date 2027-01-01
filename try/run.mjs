const gate = async (m) => {
  for (let i = 0; ; i++) try { return await (await fetch(`http://localhost:8090/__gate${m ? `?do=${m}` : ''}`, { headers: { connection: 'close' } })).json() } catch (e) { if (i > 5) throw e; await sleep(50) }
}
const kill = () => adb('shell', 'am', 'force-stop', APP)
const expire = () => sleep(66000)   // ACCESS_TOKEN_MINUTES=1
async function state() {   // which page the app settles on
  for (let i = 0; i < 40; i++) {
    const all = screen()
    if (all.some(has('Email me a code'))) return 'SIGNED OUT'
    if (all.some(has(/^My bookings/))) return 'signed in'
    await sleep(700)
  }
  return `unclear: ${screen().map((e) => e.text || e.desc).filter(Boolean).join(' | ').slice(0, 300)}`
}
const mail = `asha${Date.now()}@example.com`
const results = []
const note = async (what) => { const s = await state(); results.push(`${s.padEnd(11)} ${what}`); console.log(results.at(-1), JSON.stringify((await gate()).log)); shot(what.replace(/\W+/g, '-').slice(0, 50)) }
async function signIn() {
  if (await state() === 'signed in') return
  await type('Email', mail); await hideKeys(); await tap('Email me a code')
  const code = (await see(/Your code is \d{6}/)).text.match(/\d{6}/)[0]
  await tap('Code'); adb('shell', 'input', 'text', code)
  for (let i = 0; i < 30 && !screen().some(has(/^My bookings/)); i++) await sleep(1000)
  if (await state() !== 'signed in') throw new Error('could not sign in')
}
const answered = async () => { for (let i = 0; i < 900; i++) { if ((await gate()).asked) return; await sleep(20) } throw new Error('the app never renewed') }

await people.signIn(mail, { role: 'seeker', adult: true, display_name: 'Asha', phone: people.phone() })
adb('reverse', 'tcp:8090', 'tcp:8090')
open(); await see('Email me a code', { ms: 90000 })
await signIn(); await gate('ok'); kill(); await expire()
open(); await note('1 closed right after signing in, opened after the short access ran out')
await signIn(); kill(); await expire()
await gate('ok'); open(); await answered(); kill(); await sleep(1000)
open(); await note('2 closed the moment the renewal was answered, opened again')
await signIn(); kill(); await expire()
await gate('lose'); open(); await answered(); kill(); await gate('ok')
open(); await note('3 the answer to the renewal got lost, opened again')
await signIn(); kill(); await expire()
await gate('busy'); open(); await answered(); await sleep(2500); await note('4 the server was busy at the renewal')
await gate('ok'); kill(); open(); await note('5 opened again after the busy moment')
console.log('\nRESULT\n' + results.join('\n'))
