import * as ImagePicker from 'expo-image-picker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'

// Photographing pages. Handwriting stays readable at 2000 px on the long side,
// JPEG 0.8 (MINUTES §6.3). The website has its own version (pagePhoto.web.ts).
async function preparePage(asset: { uri: string; width?: number; height?: number }): Promise<string> {
  const w = asset.width ?? 0
  const h = asset.height ?? 0
  let ctx = ImageManipulator.manipulate(asset.uri)
  if (Math.max(w, h) > 2000) ctx = w >= h ? ctx.resize({ width: 2000 }) : ctx.resize({ height: 2000 })
  const rendered = await ctx.renderAsync()
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 })
  return saved.uri
}

// One page from the camera; null when cancelled
export async function takePagePhoto(): Promise<string | 'denied' | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync()
  if (!perm.granted) return 'denied'
  const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
  if (shot.canceled || !shot.assets[0]) return null
  return preparePage(shot.assets[0])
}

export async function pickPagePhotos(limit: number): Promise<string[]> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    orderedSelection: true,
    quality: 1
  })
  if (res.canceled) return []
  const uris: string[] = []
  for (const a of res.assets) uris.push(await preparePage(a))
  return uris
}

// A photo made `width` wide (Puruka)
export async function shrinkPhoto(uri: string, width: number, quality: number): Promise<string> {
  const rendered = await ImageManipulator.manipulate(uri).resize({ width }).renderAsync()
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: quality })
  return saved.uri
}
