// Safari only opens a new tab straight from a tap, and the PDF link arrives
// after the server has built the file. When the browser refuses, `ask` shows
// an Open button, whose tap is allowed (WEB-SEC-2).
export async function openPdf(url: string, ask: (open: () => void) => void): Promise<void> {
  const win = window.open(url, '_blank')
  if (!win) ask(() => { window.open(url, '_blank') })
}
