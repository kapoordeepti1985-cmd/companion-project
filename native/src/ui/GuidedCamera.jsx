// The camera for a photo of a face or a card, like the website's (web/companion/src/camera): an oval or a frame to fill, and after the
// photo a look at it, with "Try again" when it is dark, blurred, shiny or the face is missing. It only advises: the photo can be used anyway.
// shape: face, selfie (with `pose`), card or paper.
import { CameraView } from 'expo-camera'
import { File } from 'expo-file-system'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import * as Picker from 'expo-image-picker'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useRef, useState } from 'react'
import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { HINTS, hole, isFace, PROBLEMS, SHAPES } from '../../../web/companion/src/camera/shapes.js'
import { useAction } from '../lib/api.js'
import { tr } from '../lib/i18n.js'
import { judgeJpeg, LARGE } from '../lib/judge.js'
import { takePhoto } from '../lib/photo.js'
import { C } from '../lib/theme.js'
import { Btn, Err, H2, Row, T } from './index.jsx'

const jpg = async (m, more) => (await m.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.9, ...more })
const forget = (uri) => { try { if (Platform.OS !== 'web') new File(uri).delete() } catch { /* the phone clears its cache itself */ } }

// What was seen on the screen, at most 1800 wide; of a card only the card with a little around it.
async function keep(photo, shape) {
  const { view } = SHAPES[shape], w = Math.min(photo.width, photo.height * view), h = w / view
  const m = ImageManipulator.manipulate(photo.uri)
  m.crop({ originX: Math.floor((photo.width - w) / 2), originY: Math.floor((photo.height - h) / 2), width: Math.floor(w), height: Math.floor(h) })
  if (w > 1800) m.resize({ width: 1800 })
  const seen = await jpg(m)
  if (isFace(shape)) return { seen, photo: seen }
  const b = hole(shape), x = Math.floor(Math.max(0, b.x - 0.04) * seen.width), y = Math.floor(Math.max(0, b.y - 0.04) * seen.height)
  const c = ImageManipulator.manipulate(seen.uri)
  c.crop({ originX: x, originY: y, width: seen.width - 2 * x, height: seen.height - 2 * y })
  return { seen, photo: await jpg(c) }
}
async function check(seen, shape) {
  const m = ImageManipulator.manipulate(seen.uri)
  m.resize({ width: LARGE(shape) })
  const { base64, uri } = await jpg(m, { base64: true })
  forget(uri)
  return judgeJpeg(Uint8Array.from(atob(base64.replace(/^data:[^,]*,/, '')), (c) => c.charCodeAt(0)), shape)
}

export default function GuidedCamera({ shape, title, pose, onPhoto, onClose }) {
  const edge = useSafeAreaInsets(), win = useWindowDimensions()
  const face = isFace(shape), { view } = SHAPES[shape], frame = hole(shape)
  const cam = useRef(null), alive = useRef(true), turn = useRef(0)
  const [allowed, setAllowed] = useState(null)
  const [front, setFront] = useState(face)
  const [ready, setReady] = useState(false)
  const [broken, setBroken] = useState(false)
  const [shot, setShot] = useState(null)   // {uri, width, height}
  const [found, setFound] = useState()     // undefined: still looking; null: fine
  const act = useAction()
  const w = Math.min(win.width - 32, (win.height - edge.top - edge.bottom - 300) * view), h = w / view
  const a = frame.w * w, b = frame.h * h
  // the hole with `more` around it; an oval is a circle that is pulled long
  const around = (more) => (face ? { left: (w - a) / 2 - more, top: (h - a) / 2 - more, width: a + 2 * more, height: a + 2 * more, borderRadius: a / 2 + more, transform: [{ scaleY: b / a }] }
    : { left: (w - a) / 2 - more, top: (h - b) / 2 - more, width: a + 2 * more, height: b + 2 * more, borderRadius: 14 + more })
  useEffect(() => {
    alive.current = true
    Picker.requestCameraPermissionsAsync().then((p) => alive.current && setAllowed(p.granted), () => alive.current && setBroken(true))
    return () => { alive.current = false }
  }, [])

  const take = () => act.run(async () => {
    const raw = await cam.current.takePictureAsync({ quality: 0.95, shutterSound: false })
    const { seen, photo } = await keep(raw, shape)
    forget(raw.uri)
    if (!alive.current) return
    const mine = ++turn.current
    setFound(undefined); setShot(photo)
    setTimeout(async () => {   // the photo is on the screen first
      let out = null
      try { out = await check(seen, shape) } catch { /* only advice */ }
      if (seen !== photo) forget(seen.uri)
      if (alive.current && turn.current === mine) setFound(out)
    }, 60)
  })
  const again = () => { turn.current++; forget(shot.uri); setShot(null); setReady(false) }
  const other = () => act.run(async () => { const p = await takePhoto({ front: face }); if (p) onPhoto(p) })
  const bad = found && PROBLEMS[found]
  return (
    <Modal visible animationType="slide" onRequestClose={shot ? again : onClose} statusBarTranslucent navigationBarTranslucent>
      <StatusBar style="light" />
      <ScrollView style={{ backgroundColor: C.navy }} contentContainerStyle={[s.page, { paddingTop: edge.top + 12, paddingBottom: edge.bottom + 14 }]}>
        <H2 style={s.light}>{title}</H2>
        {!!pose && <View style={s.pose}><T small bold>Your pose:</T><T bold center>{pose}</T></View>}
        {allowed === false || broken ? (
          <View style={s.none}>
            <T color="#fff" center>{broken ? 'This camera did not start. Use the camera app of your phone.' : "The camera is not allowed. Allow it for Saathi in the phone's settings, then try again."}</T>
            <Err>{act.error}</Err>
            {broken && <Btn busy={act.busy} onPress={other}>Open the camera app</Btn>}
            <Btn kind="ghost" onPress={onClose}>Back</Btn>
          </View>
        ) : shot ? (
          <>
            <Image source={{ uri: shot.uri }} style={[{ width: w, aspectRatio: shot.width / shot.height, borderRadius: 18 }, face && front && { transform: [{ scaleX: -1 }] }]} accessibilityLabel="Your photo" />
            {found === undefined ? <T color="#fff" center>Checking the photo…</T>
              : bad ? <View style={s.bad} accessibilityLiveRegion="polite"><T bold center>{bad}</T></View>
                : <T bold center color="#7ff0ab">{face ? '✓ Good photo' : '✓ Can you read everything? Then use this photo.'}</T>}
            <Row style={{ alignSelf: 'stretch' }}>
              <Btn small kind={bad ? 'main' : 'ghost'} style={{ flex: 1 }} onPress={again}>Try again</Btn>
              <Btn small kind={bad ? 'ghost' : 'main'} style={{ flex: 1 }} disabled={found === undefined} onPress={() => onPhoto(shot)}>{bad ? 'Use it anyway' : 'Use this photo'}</Btn>
            </Row>
          </>
        ) : (
          <>
            <View style={[s.view, { width: w, height: h }]}>
              {allowed && <CameraView ref={cam} style={StyleSheet.absoluteFill} facing={front ? 'front' : 'back'} mode="picture" mute animateShutter={false} autofocus="off"
                onCameraReady={() => setReady(true)} onMountError={() => setBroken(true)} />}
              <View pointerEvents="none" style={[s.hole, around(BIG)]} />
              <View pointerEvents="none" style={[s.line, around(0)]} />
              <View pointerEvents="none" style={s.hint}><T small bold center>{HINTS[face ? 'find' : shape]}</T></View>
            </View>
            <T color="#fff" center>{pose ? 'Face in the oval, no sunglasses. Do the pose, then take the photo.' : face ? 'Good light, no glare. Take off sunglasses and a cap.' : 'Good light, no glare. Hold still.'}</T>
            <Err>{act.error}</Err>
            <View style={s.bar}>
              <View style={s.side}><Btn small kind="ghost" disabled={act.busy} onPress={onClose}>Back</Btn></View>
              <Pressable accessibilityRole="button" accessibilityLabel={tr('Take the photo')} disabled={!ready || act.busy} onPress={take} style={({ pressed }) => [s.take, (pressed || act.busy || !ready) && { opacity: 0.5 }]} />
              <View style={s.side}><Btn small kind="ghost" icon="camera-flip-outline" disabled={act.busy} onPress={() => { setReady(false); setFront(!front) }}>Switch</Btn></View>
            </View>
          </>
        )}
      </ScrollView>
    </Modal>
  )
}

const BIG = 900   // the shade around the hole is a very thick border
const s = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 16 },
  light: { color: '#fff', alignSelf: 'stretch' },
  pose: { backgroundColor: '#ffd166', borderRadius: 12, paddingVertical: 8, paddingHorizontal: 16, alignItems: 'center' },
  view: { borderRadius: 18, overflow: 'hidden', backgroundColor: '#000' },
  hole: { position: 'absolute', borderWidth: BIG, borderColor: 'rgba(5,9,30,0.5)' },
  line: { position: 'absolute', borderWidth: 4, borderColor: '#fff' },
  hint: { position: 'absolute', bottom: 9, alignSelf: 'center', maxWidth: '94%', backgroundColor: '#fff', borderRadius: 99, paddingVertical: 6, paddingHorizontal: 16 },
  bad: { backgroundColor: '#ffd166', borderRadius: 12, padding: 12, alignSelf: 'stretch' },
  none: { gap: 16, paddingVertical: 50, alignSelf: 'stretch' },
  bar: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' }, side: { flex: 1, alignItems: 'center' },
  take: { width: 74, height: 74, borderRadius: 37, backgroundColor: '#fff', borderWidth: 6, borderColor: '#8fa0d8' },
})
