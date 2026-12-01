import * as Sharing from 'expo-sharing'

// Hand a captured PNG to the phone's share sheet (WhatsApp, SMS, …).
// Resolves quietly when the member dismisses the sheet; throws on a real failure.
export async function shareImage(uri: string, title: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing unavailable')
  await Sharing.shareAsync(uri.startsWith('file://') ? uri : `file://${uri}`, {
    mimeType: 'image/png', // Android share intent
    UTI: 'public.png', // iOS counterpart
    dialogTitle: title
  })
}

// Options for react-native-view-shot's captureRef on this platform
export const CAPTURE_RESULT = 'tmpfile' as const
