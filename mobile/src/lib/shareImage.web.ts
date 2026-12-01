// The iPhone website (docs/MEMBER-PWA-REQUIREMENTS.md §2.3): the iOS share
// sheet through navigator.share({ files }) (iOS 15+). Safari allows it only
// shortly after a tap, and drawing the card takes a moment, so when it refuses
// (or there is no share sheet) the PNG is saved instead.
export async function shareImage(dataUri: string, title: string): Promise<void> {
  const blob = await (await fetch(dataUri)).blob()
  const file = new File([blob], 'esamithi-card.png', { type: 'image/png' })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title })
      return
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') return // dismissed
      // NotAllowedError (too long after the tap): fall through and save it
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export const CAPTURE_RESULT = 'data-uri' as const
