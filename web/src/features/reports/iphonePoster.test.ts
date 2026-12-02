import { describe, expect, it } from 'vitest'
import { buildIphonePosterHtml, memberLink, memberSite } from './iphonePoster'

describe('iPhone poster', () => {
  it('links to the member site of the same server, with the society code filled in', () => {
    expect(memberLink('SAM-4217', 'app.esamithi.com')).toBe('https://m.esamithi.com/?code=SAM-4217')
    expect(memberLink('DEM-9361', 'console.esamithi.com')).toBe('https://console.esamithi.com/iphone/?code=DEM-9361')
    expect(memberSite('localhost')).toBe('https://m.esamithi.com/')
  })
  it('prints the QR, the code and the society name, escaped', async () => {
    const html = await buildIphonePosterHtml({ societyName: 'A & B <x>', code: 'PRO-2547', hostname: 'app.esamithi.com' })
    expect(html).toContain('<svg')
    expect(html).toContain('PRO-2547')
    expect(html).toContain('A &amp; B &lt;x&gt;')
    expect(html).not.toContain('<x>')
  })
})
