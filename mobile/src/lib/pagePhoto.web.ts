// Photographing pages on the iPhone website (WEB-SEC-1): a file input that
// opens the camera, or the photo library. The browser asks for the camera
// itself, so there is no permission to check here.
const MAX_SIDE = 2000

function choose(camera: boolean, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.multiple = multiple
    if (camera) input.setAttribute('capture', 'environment')
    input.style.display = 'none'
    input.setAttribute('data-testid', 'page-photo')
    const done = (): void => {
      resolve(Array.from(input.files ?? []))
      input.remove()
    }
    input.addEventListener('change', done)
    input.addEventListener('cancel', done)
    document.body.appendChild(input)
    input.click()
  })
}

// Drawn straight into the small canvas: Safari gives a blank picture when a
// 48-megapixel photo is first drawn at full size. Rotation in the photo is
// applied by the browser.
async function draw(uri: string, scaleFor: (w: number, h: number) => number, quality: number): Promise<string> {
  const img = new Image()
  img.src = uri
  await img.decode()
  const scale = Math.min(1, scaleFor(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  canvas.width = 0 // give Safari its memory back
  if (!blob) throw new Error('no picture')
  return URL.createObjectURL(blob)
}

async function preparePage(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    return await draw(url, (w, h) => MAX_SIDE / Math.max(w, h), 0.8)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function shrinkPhoto(uri: string, width: number, quality: number): Promise<string> {
  return draw(uri, (w) => width / w, quality)
}

export async function takePagePhoto(): Promise<string | 'denied' | null> {
  const [file] = await choose(true, false)
  return file ? preparePage(file) : null
}

export async function pickPagePhotos(limit: number): Promise<string[]> {
  const files = await choose(false, limit > 1)
  const uris: string[] = []
  for (const f of files.slice(0, limit)) uris.push(await preparePage(f))
  return uris
}
