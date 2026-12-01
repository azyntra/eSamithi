import { Platform } from 'react-native'

// One photo part for a multipart upload. React Native's FormData takes a file
// reference { uri, name, type }; a browser (the iPhone website) needs the
// bytes, so the picked/resized image's blob: or data: URI is read into a Blob
// first (docs/MEMBER-PWA-REQUIREMENTS.md §2.3).
export async function appendPhoto(form: FormData, field: string, uri: string, name: string): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob()
    form.append(field, blob, name)
    return
  }
  form.append(field, { uri, name, type: 'image/jpeg' } as unknown as Blob)
}
