import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Building2, MessageCircle, Phone } from 'lucide-react'
import { api, timeAgo } from '../api'
import { useAuth } from '../auth'
import { Button, Skeleton, EmptyState, Tabs, Modal, useToast } from '../components/ui'

// Demo requests from the esamithi.com form (website spec §5.8, §10.3).
// Statuses move New → Contacted → Demo booked → Society created (or Not now).

type Status = 'new' | 'contacted' | 'demo_booked' | 'society_created' | 'not_now'
interface Enquiry {
  id: number; name: string; role: string; society: string; district: string | null; members_band: string | null
  phone: string; whatsapp: number; email: string | null; lang: string; call_lang: string | null; message: string | null
  source_page: string | null; status: Status; notes: string | null; samithi_slug: string | null; created_at: string
}
type Filter = Status | 'all'

const LABEL: Record<Status, string> = {
  new: 'New', contacted: 'Contacted', demo_booked: 'Demo booked', society_created: 'Society created', not_now: 'Not now'
}
const ROLE: Record<string, string> = {
  secretary: 'Secretary', treasurer: 'Treasurer', president: 'President', committee: 'Committee member', adviser: 'Adviser', other: 'Other'
}
const BAND: Record<string, string> = { lt100: 'Under 100', '100-300': '100–300', '300-1000': '300–1,000', gt1000: 'Over 1,000' }
const LANG: Record<string, string> = { si: 'Sinhala', en: 'English', ta: 'Tamil' }
const TONE: Record<Status, string> = {
  new: 'var(--primary)', contacted: '#B45309', demo_booked: '#7C3AED', society_created: '#15803D', not_now: 'var(--text-muted, #64748B)'
}

export default function Enquiries(): React.ReactElement {
  const { admin } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const canWrite = admin?.role === 'superadmin'
  const [filter, setFilter] = useState<Filter>('new')
  const [data, setData] = useState<{ items: Enquiry[]; counts: Record<Status, number> } | null>(null)
  const [open, setOpen] = useState<Enquiry | null>(null)

  const load = useCallback(async () => {
    setData(await api(`/enquiries${filter === 'all' ? '' : `?status=${filter}`}`))
  }, [filter])
  useEffect(() => { setData(null); load().catch((e) => toast('error', (e as Error).message)) }, [load, toast])

  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0
  const tabs: { value: Filter; label: string }[] = [
    ...(Object.keys(LABEL) as Status[]).map((s) => ({ value: s, label: `${LABEL[s]}${data ? ` (${data.counts[s] ?? 0})` : ''}` })),
    { value: 'all', label: `All${data ? ` (${total})` : ''}` }
  ]

  return (
    <>
      <Tabs value={filter} options={tabs} onChange={setFilter} />
      <div className="card" style={{ marginTop: 12 }}>
        {!data ? (
          <div className="card-pad"><Skeleton h={22} /></div>
        ) : data.items.length === 0 ? (
          <EmptyState title={filter === 'new' ? 'No new enquiries' : 'Nothing here'} hint="Requests from the Book a demo form on esamithi.com appear here." />
        ) : (
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>Received</th><th>Society</th><th>Contact</th><th>Members</th><th>Call in</th><th>Status</th><th style={{ textAlign: 'right' }}></th></tr></thead>
            <tbody>{data.items.map((e) => (
              <tr key={e.id}>
                <td className="t-mut">{timeAgo(e.created_at)}</td>
                <td><div className="t-strong">{e.society}</div><div className="t-mut">{e.district || '—'}</div></td>
                <td><div>{e.name}</div><div className="t-mut">{ROLE[e.role] || e.role} · {e.phone}</div></td>
                <td className="t-mut">{e.members_band ? BAND[e.members_band] : '—'}</td>
                <td className="t-mut">{LANG[e.call_lang || e.lang] || '—'}</td>
                <td><span style={{ color: TONE[e.status], fontWeight: 600 }}>{LABEL[e.status]}</span>{e.samithi_slug && <div className="t-mut">{e.samithi_slug}</div>}</td>
                <td style={{ textAlign: 'right' }}><Button size="sm" variant="ghost" onClick={() => setOpen(e)}>Open</Button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>

      {open && (
        <EnquiryModal
          enquiry={open}
          canWrite={canWrite}
          onClose={() => setOpen(null)}
          onSaved={async (msg) => { setOpen(null); await load(); toast('success', msg) }}
          onError={(m) => toast('error', m)}
          onCreateSociety={(e) => nav(`/samithis?onboard=1&enquiry=${e.id}&name=${encodeURIComponent(e.society)}`)}
        />
      )}
    </>
  )
}

function EnquiryModal({ enquiry: e, canWrite, onClose, onSaved, onError, onCreateSociety }: {
  enquiry: Enquiry; canWrite: boolean; onClose: () => void; onSaved: (msg: string) => void
  onError: (m: string) => void; onCreateSociety: (e: Enquiry) => void
}): React.ReactElement {
  const [status, setStatus] = useState<Status>(e.status)
  const [notes, setNotes] = useState(e.notes || '')
  const [saving, setSaving] = useState(false)
  const digits = e.phone.replace(/^\+/, '')
  const dirty = status !== e.status || notes !== (e.notes || '')

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      await api(`/enquiries/${e.id}`, { method: 'PATCH', body: JSON.stringify({ status, notes }) })
      onSaved(`${e.society}: saved`)
    } catch (err) { onError((err as Error).message); setSaving(false) }
  }

  const row = (k: string, v: React.ReactNode): React.ReactElement => (
    <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: 10, padding: '6px 0' }}>
      <span className="t-mut">{k}</span><span>{v}</span>
    </div>
  )

  return (
    <Modal title={e.society} icon={<Building2 size={18} />} onClose={saving ? () => {} : onClose} wide
      footer={<>
        {canWrite && e.status !== 'society_created' && (
          <Button variant="ghost" onClick={() => onCreateSociety(e)}><Building2 size={14} /> Create society from this enquiry</Button>
        )}
        <span style={{ flex: 1 }} />
        <Button variant="ghost" disabled={saving} onClick={onClose}>Close</Button>
        {canWrite && <Button loading={saving} disabled={!dirty} onClick={save}>Save</Button>}
      </>}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <a className="btn btn-ghost btn-sm" href={`tel:${e.phone}`}><Phone size={13} /> Call {e.phone}</a>
        {e.whatsapp ? <a className="btn btn-ghost btn-sm" href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer"><MessageCircle size={13} /> WhatsApp</a> : null}
      </div>
      {row('Name', `${e.name} (${ROLE[e.role] || e.role})`)}
      {row('District', e.district || '—')}
      {row('Members', e.members_band ? BAND[e.members_band] : '—')}
      {row('Call in', LANG[e.call_lang || e.lang] || '—')}
      {row('Email', e.email || '—')}
      {row('Message', e.message ? <span style={{ whiteSpace: 'pre-wrap' }}>{e.message}</span> : '—')}
      {row('From page', e.source_page || '—')}
      {row('Received', new Date(e.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' }))}
      <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
        <div className="field"><label htmlFor="enq-status">Status</label>
          <select id="enq-status" className="input" value={status} disabled={!canWrite} onChange={(ev) => setStatus(ev.target.value as Status)}>
            {(Object.keys(LABEL) as Status[]).map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}
          </select></div>
        <div className="field"><label htmlFor="enq-notes">Notes</label>
          <textarea id="enq-notes" className="input" style={{ minHeight: 80, resize: 'vertical' }} value={notes} disabled={!canWrite} maxLength={4000}
            onChange={(ev) => setNotes(ev.target.value)} placeholder="Called on…, demo booked for…" /></div>
      </div>
    </Modal>
  )
}
