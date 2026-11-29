// Meeting Records (docs/MEETING-MINUTES-REQUIREMENTS.md §7). File URLs are
// signed, same-origin paths (/api/v1/files/…) valid for 30 minutes.

export interface Can {
  publish: boolean
  moderate: boolean
  withdraw: boolean
  /** Close / reopen an agenda's suggestions (Secretary, administrators) */
  discussion?: boolean
  /** Link an agenda, its minutes and its attendance register */
  link?: boolean
}

export type RecordStatus = 'published' | 'drafts' | 'withdrawn'
/** Meeting Minutes, or Meeting Agendas (docs/MEETING-AGENDAS-REQUIREMENTS.md) */
export type Category = 'minutes' | 'agenda'
export type When = 'upcoming' | 'past'
export type Timing = 'upcoming' | 'today' | 'past'

export interface RecordRow {
  id: number
  title: string
  meeting_date: string
  version_no: number | null
  state: 'draft' | 'published' | 'withdrawn'
  published_at: string | null
  updated_at: string
  page_count: number
  audio_ms: number | null
  has_audio: boolean
  author_name: string | null
  withdrawn_at: string | null
  comment_count: number
  open_comment_count: number
  // Agendas only
  meeting_time?: string | null
  venue?: string | null
  timing?: Timing
  updated?: boolean
  discussion_open?: boolean
  has_minutes?: boolean
  has_event?: boolean
}

export interface BrowseResult {
  category?: Category
  today?: string
  years: number[]
  items: RecordRow[]
  has_more: boolean
  can: Can
}

export interface PageImage {
  id: number
  n: number
  url: string
  thumb_url: string
  width: number
  height: number
}

export interface VersionSummary {
  version_no: number | null
  state: 'draft' | 'published' | 'withdrawn'
  published_at: string | null
  author_name: string | null
  author_position: 'secretary' | 'office' | null
  change_summary: string | null
  withdrawn_at: string | null
  withdrawn_reason: string | null
}

export interface VersionView extends VersionSummary {
  title: string
  meeting_date: string
  meeting_time?: string | null
  venue?: string | null
  page_count: number
  pages: PageImage[]
  pdf_url: string | null
  pdf_bytes: number | null
  audio_url: string | null
  audio_ms: number | null
  audio_bytes: number | null
  audio_mime: string | null
}

export interface Discussion {
  open: boolean
  closes_at: string | null
  closed_reason: 'closed' | 'meeting_passed' | null
  reopened: boolean
}

export interface LinkedRecord {
  id: number
  title: string | null
  published: boolean
}

export interface MeetingLinks {
  /** On an agenda: its minutes (null when none) and attendance event */
  minutes?: LinkedRecord | null
  event?: { id: number; title: string; event_date: string; present: number } | null
  /** On minutes: the agenda of the meeting */
  agenda?: LinkedRecord | null
}

export interface AgendaInfo {
  meeting_time: string | null
  venue: string | null
  first_published_at: string | null
  last_updated_at: string | null
  change_note: string | null
  timing: Timing
  discussion: Discussion
}

export interface ReportResult {
  report: { id: number; category: Category; latest_version_no: number | null; has_draft: boolean }
  version: VersionView
  versions: VersionSummary[]
  links?: MeetingLinks
  agenda?: AgendaInfo
  can: Can
}

export interface LinkCandidate {
  id: number
  title: string
  type?: string
  date: string
  same_date: boolean
  linked_to: number | null
}

export interface NextMeeting {
  id: number
  title: string
  meeting_date: string
  meeting_time: string | null
  venue: string | null
  version_no: number
  updated: boolean
  comment_count: number
  timing: Timing
  days_until: number
}

export interface DraftPage extends PageImage {
  rotation: number
  client_ref: string
}

export interface DraftView extends Omit<VersionView, 'pages'> {
  report_id: number
  category?: Category
  warnings?: string[]
  links?: MeetingLinks
  is_revision: boolean
  next_version_no: number
  updated_at: string
  pages: DraftPage[]
  pdf_stale: boolean
  audio_uploads: Array<{ id: string; total_bytes: number; received_bytes: number }>
  max_pages: number
}

export interface MinutesComment {
  id: number
  parent_id: number | null
  author_name: string | null
  is_secretary: boolean
  is_office: boolean
  is_mine: boolean
  body: string | null
  version_no: number
  status: 'open' | 'addressed' | 'noted'
  addressed_in_version_no: number | null
  addressed_by_name: string | null
  created_at: string
  hidden: boolean
  hidden_reason: string | null
  hidden_by_name: string | null
  deleted: boolean
}

export interface PublishResult {
  already: boolean
  report_id: number
  version_no: number
  published_at: string
  notified: boolean
}

// mm:ss or h:mm:ss for a recording length
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—'
  const total = Math.round(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return '—'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// Top-level comments with their replies, oldest first
export function threads(items: MinutesComment[]): Array<MinutesComment & { replies: MinutesComment[] }> {
  const tops = items.filter((c) => c.parent_id === null)
  return tops.map((c) => ({ ...c, replies: items.filter((r) => r.parent_id === c.id) }))
}

// "09:30" → "9:30 AM" (English) / Sinhala clock words, for an agenda's time
export function formatMeetingTime(hhmm: string | null | undefined, lang: string): string {
  if (!hhmm || !/^\d{2}:\d{2}/.test(hhmm)) return ''
  const [h, m] = hhmm.split(':').map(Number)
  try {
    return new Intl.DateTimeFormat(lang === 'si' ? 'si-LK' : 'en-LK', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, 0, 1, h, m)))
  } catch {
    return hhmm.slice(0, 5)
  }
}
