// The on-screen keyboard on the iPhone website (WEB-UI, §4). Safari slides the
// keyboard over the page without making the page shorter, so it could cover
// the box being typed in. While it is open the app is given the height that is
// really visible; bars at the bottom then sit on top of the keyboard.
const KEYBOARD_MIN = 120

function editable(el: Element | null): el is HTMLElement {
  return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
}

function install(): void {
  const vv = window.visualViewport
  if (!vv) return
  let open = false
  const apply = (): void => {
    const root = document.getElementById('root')
    if (!root) return
    const now = editable(document.activeElement) && vv.scale < 1.05 && window.innerHeight - vv.height > KEYBOARD_MIN
    if (now) {
      root.style.height = `${Math.round(vv.height)}px`
      root.style.minHeight = '0'
      root.style.flex = 'none'
      window.scrollTo(0, 0)
      if (!open) document.activeElement?.scrollIntoView({ block: 'center' })
    } else if (open) {
      root.style.height = ''
      root.style.minHeight = ''
      root.style.flex = ''
    }
    open = now
  }
  vv.addEventListener('resize', apply)
  document.addEventListener('focusin', () => setTimeout(apply, 50))
  document.addEventListener('focusout', () => setTimeout(apply, 50))
}

if (typeof window !== 'undefined') install()
