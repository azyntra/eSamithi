// The iPhone website: open the report in a new tab and bring up the browser's
// print sheet, where "Save to Files" or "Share" makes the PDF. Safari only
// opens a tab straight from a tap, which this always is.
export async function sharePdf(html: string, _title: string): Promise<void> { // eslint-disable-line @typescript-eslint/no-unused-vars
  const win = window.open('', '_blank')
  if (!win) throw new Error('popup blocked')
  win.document.open()
  win.document.write(html)
  win.document.close()
  win.focus()
  setTimeout(() => win.print(), 300)
}
