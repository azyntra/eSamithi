import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'

// Turn a report page into a PDF and hand it to the phone's share sheet
// (WhatsApp, email, Drive…). expo-print and expo-sharing have been in the app
// since 1.5, so this ships over the air. Resolves quietly when the sheet is
// dismissed; throws on a real failure.
export async function sharePdf(html: string, title: string): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html })
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing unavailable')
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title })
}
