// One photo in a form, from the camera or the gallery. With `cover`, the helper first draws black boxes over what we may not
// keep (the first 8 digits of an Aadhaar number). The boxes become part of the picture here, on their own phone: what is
// sent is a new picture made of what the screen shows, and the one without boxes never leaves the phone.
import { StatusBar } from 'expo-status-bar'
import { useRef, useState } from 'react'
import { Image, Modal, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { captureRef } from 'react-native-view-shot'
import { useAction } from '../lib/api.js'
import { choosePhotos, takePhoto } from '../lib/photo.js'
import { C } from '../lib/theme.js'
import GuidedCamera from './GuidedCamera.jsx'
import { Btn, Err, H2, Row, T, Tick } from './index.jsx'

// shape: face, selfie, card or paper opens our own camera with an oval or a frame (GuidedCamera.jsx); without one (photos of a visit)
// it is the phone's camera app.
export function PhotoButtons({ onPhotos, shape, title, pose, most, again, disabled }) {
  const act = useAction()
  const [camera, setCamera] = useState(false)
  const live = shape === 'selfie'
  const go = (f) => () => act.run(async () => { const got = await f(); if (got.length) await onPhotos(got) })
  return (
    <>
      <Row>
        <Btn small kind="ghost" icon="camera-outline" style={{ flex: 1 }} disabled={disabled} busy={act.busy} onPress={shape ? () => { act.setError?.(null); setCamera(true) } : go(async () => [await takePhoto()].filter(Boolean))}>{again ? 'Take again' : 'Take a photo'}</Btn>
        {!live && <Btn small kind="ghost" icon="image-outline" style={{ flex: 1 }} disabled={disabled || act.busy} onPress={go(() => choosePhotos(most))}>{most > 1 ? 'Choose photos' : 'Choose a photo'}</Btn>}
      </Row>
      <Err>{act.error}</Err>
      {camera && <GuidedCamera shape={shape} title={title} pose={pose} onClose={() => setCamera(false)} onPhoto={(p) => { setCamera(false); go(async () => [p])() }} />}
    </>
  )
}

export function PhotoField({ label, value, onChange, cover, error, shape = 'card' }) {
  const [raw, setRaw] = useState(null)   // waits to be covered
  return (
    <View style={{ gap: 8 }}>
      <T bold small>{label}</T>
      {value && <Image source={{ uri: value.uri }} style={[s.photo, { aspectRatio: value.width / value.height }]} resizeMode="contain" accessibilityLabel={label} />}
      {value && cover && <T small bold color={C.ok}>✓ Covered</T>}
      <PhotoButtons shape={shape} title={label} again={!!value} onPhotos={([p]) => (cover ? setRaw(p) : onChange(p))} />
      {!!error && <T small color={C.bad}>{error}</T>}
      {raw && <Cover photo={raw} onClose={() => setRaw(null)} onDone={(p) => { setRaw(null); onChange(p) }} />}
    </View>
  )
}

const EDGE = 32   // a swipe that starts at the edge of the screen is the phone's "back"
function Cover({ photo, onClose, onDone }) {
  const edge = useSafeAreaInsets(), win = useWindowDimensions()
  const [room, setRoom] = useState(null)
  const [boxes, setBoxes] = useState([])
  const [now, setNow] = useState(null)
  const [masked, setMasked] = useState(false)
  const act = useAction()
  const pic = useRef(null), from = useRef(null)
  const k = room ? Math.min((win.width - 2 * EDGE) / photo.width, room / photo.height) : 0
  const w = Math.floor(photo.width * k), h = Math.floor(photo.height * k)
  // Dragging from corner to corner makes a box; a plain swipe along the number makes a band of a finger's height.
  const box = (g) => {
    const [x, y] = from.current, at = (v, most) => Math.min(Math.max(v, 0), most)
    const flat = Math.abs(g.dy) < 26 ? (26 - Math.abs(g.dy)) / 2 : 0
    const a = at(x, w), b = at(x + g.dx, w), c = at(Math.min(y, y + g.dy) - flat, h), d = at(Math.max(y, y + g.dy) + flat, h)
    return [Math.min(a, b) / w, c / h, Math.abs(a - b) / w, (d - c) / h]   // as parts of the picture, so that a box stays in place when the picture changes size
  }
  const draw = useRef(null)
  draw.current = { move: (g) => setNow(box(g)), end: (g) => { const b = box(g); setNow(null); if (b[2] * w > 12) setBoxes((x) => [...x, b]) }, stop: () => setNow(null) }   // a tap covers nothing
  const [pan] = useState(() => PanResponder.create({   // made once: a new one would forget where the finger started
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => { from.current = [e.nativeEvent.locationX, e.nativeEvent.locationY] },
    onPanResponderMove: (_, g) => draw.current.move(g), 
    // where the finger left: on a slow phone the last moves are missing, and the box would end short of it
    onPanResponderRelease: ({ nativeEvent: e }, g) => draw.current.end({ dx: e.pageX - g.x0, dy: e.pageY - g.y0 }), onPanResponderTerminate: () => draw.current.stop(),
  }))
  const back = () => (boxes.length ? setBoxes(boxes.slice(0, -1)) : onClose())
  const done = () => act.run(async () => {
    if (!boxes.length) { onDone({ ...photo, covered: true }); return }
    const uri = await captureRef(pic, { format: 'jpg', quality: 0.92, result: 'tmpfile' })
    onDone({ uri, width: w, height: h, covered: true })
  })
  return (
    <Modal visible animationType="slide" onRequestClose={back} statusBarTranslucent navigationBarTranslucent>
      <StatusBar style="light" />
      <View style={[s.page, { paddingTop: edge.top + 12, paddingBottom: edge.bottom + 14 }]}>
        <View style={s.words}><H2 style={{ color: '#fff' }}>Now cover the first 8 digits</H2>
          <T color="#fff">Drag your finger over them, and over the QR code too. Leave the last 4 digits and your name visible.</T></View>
        <View style={s.room} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
          {room > 0 && <View ref={pic} collapsable={false} style={{ width: w, height: h, backgroundColor: '#fff' }} {...pan.panHandlers} accessibilityLabel="Photo to cover">
            <Image source={{ uri: photo.uri }} style={{ width: w, height: h }} pointerEvents="none" fadeDuration={0} />
            {[...boxes, ...(now ? [now] : [])].map(([x, y, a, b], i) => <View key={i} pointerEvents="none" style={{ position: 'absolute', left: x * w, top: y * h, width: a * w, height: b * h, backgroundColor: '#000' }} />)}
          </View>}
        </View>
        <View style={s.words}>
          <View style={s.tick}><Tick on={masked} onPress={() => setMasked(!masked)}><T small>This is a masked Aadhaar: it already shows XXXX XXXX instead of the first 8 digits.</T></Tick></View>
          <Err>{act.error}</Err>
          <Row><Btn kind="ghost" small style={{ flex: 1 }} onPress={back}>{boxes.length ? 'Undo last box' : 'Back'}</Btn>
            <Btn small style={{ flex: 1 }} busy={act.busy} disabled={!boxes.length && !masked} onPress={done}>Use this photo</Btn></Row>
        </View>
      </View>
    </Modal>
  )
}
const s = StyleSheet.create({
  photo: { width: '100%', maxHeight: 260, borderRadius: 12, backgroundColor: '#eef2fa', alignSelf: 'center' },
  page: { flex: 1, backgroundColor: C.navy, gap: 12 }, words: { paddingHorizontal: 16, gap: 8 }, room: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tick: { backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 12 },
})
