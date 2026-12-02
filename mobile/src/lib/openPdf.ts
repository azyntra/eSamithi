import * as WebBrowser from 'expo-web-browser'

// Opens a signed PDF link that had to be fetched first
export async function openPdf(url: string, _ask: (open: () => void) => void): Promise<void> { // eslint-disable-line @typescript-eslint/no-unused-vars
  await WebBrowser.openBrowserAsync(url)
}
