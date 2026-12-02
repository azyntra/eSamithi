import { qrMatrix, qrSvg } from '@/lib/qr/qr'
import { esc } from '@/lib/print/receipt'

// The A4 poster for the meeting hall (docs/MEMBER-PWA-REQUIREMENTS.md
// WEB-INST-3). The QR opens the member website with the society code filled
// in. The code is also printed large: the Home Screen app keeps its own
// storage, so an iPhone member enters it once more there.

const TESTBED_HOST = 'console.esamithi.com'

export function memberSite(hostname: string): string {
  return hostname === TESTBED_HOST ? `https://${TESTBED_HOST}/iphone/` : 'https://m.esamithi.com/'
}

export function memberLink(code: string, hostname: string): string {
  return `${memberSite(hostname)}?code=${encodeURIComponent(code)}`
}

const STEPS: Array<{ si: string; en: string }> = [
  { si: 'iPhone කැමරාවෙන් මෙම QR කේතය ස්කෑන් කර Safari හි විවෘත කරන්න.', en: 'Scan this QR code with the iPhone camera and open it in Safari.' },
  { si: 'බෙදාගැනීමේ බොත්තම (Share) ඔබා “Add to Home Screen” තෝරා “Add” ඔබන්න.', en: 'Tap Share, choose “Add to Home Screen”, then tap “Add”.' },
  { si: 'මුල් තිරයේ ඇති eSamithi නිරූපකය විවෘත කර සමිති කේතය ඇතුළත් කරන්න.', en: 'Open the eSamithi icon on the Home Screen and enter the society code.' },
  { si: 'ඔබේ ජා.හැ. අංකය සහ උපන් දිනය ඇතුළත් කර PIN අංකයක් සාදන්න.', en: 'Enter your NIC and date of birth, and create a PIN.' }
]

export async function buildIphonePosterHtml(opts: { societyName: string; code: string; hostname: string }): Promise<string> {
  const svg = qrSvg(await qrMatrix(memberLink(opts.code, opts.hostname)), { sizeMm: 88 })
  const site = memberSite(opts.hostname).replace(/^https:\/\//, '').replace(/\/$/, '')
  const steps = STEPS.map(
    (s, i) => `<li style="display:flex;gap:5mm;align-items:flex-start;margin:0 0 4.5mm;">
      <span style="flex:none;width:11mm;height:11mm;border-radius:50%;background:#1E64D4;color:#fff;font-size:20px;font-weight:700;display:flex;align-items:center;justify-content:center;">${i + 1}</span>
      <span><span style="display:block;font-size:18px;font-weight:600;line-height:1.45;">${s.si}</span><span style="display:block;font-size:14px;color:#444;line-height:1.4;">${s.en}</span></span></li>`
  ).join('')
  return `<style>@page{size:A4;margin:12mm}</style>
  <div style="text-align:center;">
    <div style="font-size:24px;font-weight:700;line-height:1.4;">${esc(opts.societyName)}</div>
    <div style="margin-top:4mm;font-size:30px;font-weight:700;color:#1E64D4;line-height:1.35;">iPhone සඳහා eSamithi</div>
    <div style="font-size:18px;color:#444;">eSamithi for iPhone</div>
    <div style="margin:4mm auto 2mm;width:88mm;">${svg}</div>
    <div style="font-size:16px;color:#444;">${esc(site)}</div>
    <div style="margin:4mm auto 7mm;display:inline-block;padding:3mm 8mm;border:0.6mm solid #1E64D4;border-radius:4mm;">
      <span style="font-size:15px;">සමිති කේතය · Society code</span><br><span style="font-size:30px;font-weight:700;letter-spacing:1px;">${esc(opts.code)}</span>
    </div>
  </div>
  <ol style="list-style:none;margin:0 auto;padding:0;max-width:170mm;">${steps}</ol>`
}
