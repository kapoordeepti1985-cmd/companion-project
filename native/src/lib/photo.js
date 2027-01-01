// Photos from the phone's own camera or gallery, made small enough to send.
import { File } from 'expo-file-system'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import * as Picker from 'expo-image-picker'
import { Platform } from 'react-native'

export async function takePhoto({ front = false } = {}) {
  const p = await Picker.requestCameraPermissionsAsync()
  if (!p.granted) throw new Error('The camera is not allowed. Allow it for Saathi in the phone\'s settings, then try again.')
  const r = await Picker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9, cameraType: front ? Picker.CameraType.front : Picker.CameraType.back })
  return r.canceled ? null : small(r.assets[0])
}
export async function choosePhotos(most = 1) {
  const r = await Picker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: most > 1, selectionLimit: most })
  return r.canceled ? [] : Promise.all(r.assets.slice(0, most).map(small))
}
async function small({ uri, width, height }) {
  try {
    const m = ImageManipulator.manipulate(uri)
    if (Math.max(width, height) > 1800) m.resize(width >= height ? { width: 1800 } : { height: 1800 })
    const img = await (await m.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.86 })
    return { uri: img.uri, width: img.width, height: img.height }
  } catch { throw new Error("This file can't be opened. Use a JPG or PNG photo, or a screenshot.") }
}
// What a form sends for a photo.
export async function asFile({ uri }) {
  if (Platform.OS === 'web') return new window.File([await (await fetch(uri)).blob()], 'photo.jpg', { type: 'image/jpeg' })
  return new File(uri)
}
