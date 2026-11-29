import { describe, expect, it, vi } from 'vitest'
import type * as Router from '@tanstack/react-router'
import userEvent from '@testing-library/user-event'
import { screen, waitFor, within } from '@testing-library/react'
import { renderWithApp } from '@/test/render'
import { api, http, HttpResponse, mockApi } from '@/test/msw'
import { MeetingRecordsPage } from './MeetingRecordsPage'
import { ReportDetail } from './components/ReportDetail'
import { formatDuration, threads, type MinutesComment } from './types'

// Meeting Records in the office web (docs/MEETING-MINUTES-REQUIREMENTS.md §8.3)

// The links card points at the attendance register; no router in these tests
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof Router>()),
  Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => <a href={to} className={className}>{children}</a>
}))

const CAN_ALL = { publish: true, moderate: true, withdraw: true }

const LIST = {
  years: [2026],
  has_more: false,
  can: CAN_ALL,
  items: [
    { id: 5, title: 'Monthly general meeting', meeting_date: '2026-11-16', version_no: 2, state: 'published', published_at: '2026-11-18T14:12:00Z', updated_at: '2026-11-18T14:12:00Z', page_count: 12, audio_ms: 1900000, has_audio: true, author_name: 'Kamal Perera', withdrawn_at: null, comment_count: 5, open_comment_count: 2 },
    { id: 6, title: 'Special meeting: funeral fund', meeting_date: '2026-11-03', version_no: 1, state: 'published', published_at: '2026-11-05T09:00:00Z', updated_at: '2026-11-05T09:00:00Z', page_count: 4, audio_ms: null, has_audio: false, author_name: 'Office Admin', withdrawn_at: null, comment_count: 0, open_comment_count: 0 }
  ]
}

const page = (n: number) => ({ id: n, n, url: `/api/v1/files/p${n}.x`, thumb_url: `/api/v1/files/t${n}.x`, width: 1500, height: 2000 })

const REPORT = {
  report: { id: 5, category: 'minutes', latest_version_no: 2, has_draft: false },
  version: {
    version_no: 2, state: 'published', published_at: '2026-11-18T14:12:00Z', author_name: 'Kamal Perera', author_position: 'secretary',
    change_summary: 'Corrected the figure on page 3', withdrawn_at: null, withdrawn_reason: null,
    title: 'Monthly general meeting', meeting_date: '2026-11-16', page_count: 3, pages: [page(1), page(2), page(3)],
    pdf_url: '/api/v1/files/pdf.x', pdf_bytes: 6_000_000, audio_url: '/api/v1/files/a.x', audio_ms: 1900000, audio_bytes: 15_000_000, audio_mime: 'audio/mp4'
  },
  versions: [
    { version_no: 2, state: 'published', published_at: '2026-11-18T14:12:00Z', author_name: 'Kamal Perera', author_position: 'secretary', change_summary: 'Corrected the figure on page 3', withdrawn_at: null, withdrawn_reason: null },
    { version_no: 1, state: 'published', published_at: '2026-11-17T15:40:00Z', author_name: 'Kamal Perera', author_position: 'secretary', change_summary: null, withdrawn_at: null, withdrawn_reason: null }
  ],
  can: CAN_ALL
}

const COMMENTS = {
  items: [
    { id: 31, parent_id: null, author_name: 'Nimali Fernando', is_secretary: false, is_office: false, is_mine: false, body: 'At 12:34 the next meeting date is wrong.', version_no: 2, status: 'open', addressed_in_version_no: null, addressed_by_name: null, created_at: '2026-11-20T08:00:00Z', hidden: false, hidden_reason: null, hidden_by_name: null, deleted: false },
    { id: 30, parent_id: null, author_name: 'Sunil Silva', is_secretary: false, is_office: false, is_mine: false, body: 'On page 3 the figure should be 12,500.', version_no: 1, status: 'addressed', addressed_in_version_no: 2, addressed_by_name: 'Kamal Perera', created_at: '2026-11-19T08:00:00Z', hidden: false, hidden_reason: null, hidden_by_name: null, deleted: false },
    { id: 32, parent_id: 30, author_name: 'Kamal Perera', is_secretary: true, is_office: false, is_mine: false, body: 'Thank you, corrected.', version_no: 2, status: 'open', addressed_in_version_no: null, addressed_by_name: null, created_at: '2026-11-19T09:00:00Z', hidden: false, hidden_reason: null, hidden_by_name: null, deleted: false }
  ]
}

// Meeting Agendas (docs/MEETING-AGENDAS-REQUIREMENTS.md §8.3)
const AGENDA_LIST = {
  category: 'agenda',
  today: '2026-11-29',
  years: [2026],
  has_more: false,
  can: { ...CAN_ALL, discussion: true, link: true },
  items: [
    { id: 9, title: 'Monthly general meeting', meeting_date: '2026-12-07', meeting_time: '09:30', venue: 'Society hall', version_no: 2, state: 'published', published_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-01T09:00:00Z', page_count: 4, audio_ms: null, has_audio: false, author_name: 'Kamal Perera', withdrawn_at: null, comment_count: 12, open_comment_count: 3, timing: 'upcoming', updated: true, discussion_open: true, has_minutes: false, has_event: true },
    { id: 8, title: 'Funeral fund special meeting', meeting_date: '2026-11-02', meeting_time: null, venue: null, version_no: 1, state: 'published', published_at: '2026-10-25T09:00:00Z', updated_at: '2026-10-25T09:00:00Z', page_count: 2, audio_ms: null, has_audio: false, author_name: 'Kamal Perera', withdrawn_at: null, comment_count: 6, open_comment_count: 0, timing: 'past', updated: false, discussion_open: false, has_minutes: true, has_event: false }
  ]
}

const NEXT = { next: { id: 9, title: 'Monthly general meeting', meeting_date: '2026-12-07', meeting_time: '09:30', venue: 'Society hall', version_no: 2, updated: true, comment_count: 12, timing: 'upcoming', days_until: 8 } }

const AGENDA = {
  report: { id: 9, category: 'agenda', latest_version_no: 2, has_draft: false },
  version: { ...REPORT.version, title: 'Monthly general meeting', meeting_date: '2026-12-07', meeting_time: '09:30', venue: 'Society hall', audio_url: null, audio_ms: null, audio_bytes: null, audio_mime: null, change_summary: 'Added item 6' },
  versions: REPORT.versions,
  links: { minutes: null, event: { id: 12, title: 'Monthly meeting', event_date: '2026-12-07', present: 0 } },
  agenda: { meeting_time: '09:30', venue: 'Society hall', first_published_at: '2026-11-28T09:00:00Z', last_updated_at: '2026-12-01T09:00:00Z', change_note: 'Added item 6', timing: 'upcoming', discussion: { open: true, closes_at: '2026-12-07T18:30:00.000Z', closed_reason: null, reopened: false } },
  can: { ...CAN_ALL, discussion: true, link: true }
}

const SUGGESTIONS = {
  category: 'agenda',
  discussion: AGENDA.agenda.discussion,
  items: [
    { id: 41, parent_id: null, author_name: 'Sunil Silva', is_secretary: false, is_office: false, is_mine: false, body: 'Please discuss the road near the temple.', version_no: 1, status: 'open', addressed_in_version_no: null, addressed_by_name: null, created_at: '2026-11-29T13:44:00Z', hidden: false, hidden_reason: null, hidden_by_name: null, deleted: false },
    { id: 42, parent_id: null, author_name: 'Nimali Fernando', is_secretary: false, is_office: false, is_mine: false, body: 'Raise the funeral grant.', version_no: 1, status: 'noted', addressed_in_version_no: null, addressed_by_name: 'Kamal Perera', created_at: '2026-11-29T10:00:00Z', hidden: false, hidden_reason: null, hidden_by_name: null, deleted: false }
  ]
}

const addressed: Array<{ id: string; body: unknown }> = []
const noted: string[] = []

mockApi(
  http.post(api('/auth/refresh'), () => HttpResponse.json({ error: 'No session' }, { status: 401 })),
  http.get(api('/meeting-records'), ({ request }) => HttpResponse.json(new URL(request.url).searchParams.get('category') === 'agenda' ? AGENDA_LIST : LIST)),
  http.get(api('/meeting-records/next'), () => HttpResponse.json(NEXT)),
  http.get(api('/meeting-records/9'), () => HttpResponse.json(AGENDA)),
  http.get(api('/meeting-records/9/comments'), () => HttpResponse.json(SUGGESTIONS)),
  http.post(api('/meeting-records/comments/:cid/noted'), ({ params }) => {
    noted.push(String(params.cid))
    return HttpResponse.json({ success: true })
  }),
  http.get(api('/meeting-records/5'), () => HttpResponse.json(REPORT)),
  http.get(api('/meeting-records/5/comments'), () => HttpResponse.json(COMMENTS)),
  http.post(api('/meeting-records/comments/:cid/addressed'), async ({ params, request }) => {
    addressed.push({ id: String(params.cid), body: await request.json() })
    return HttpResponse.json({ success: true })
  })
)

describe('helpers', () => {
  it('formats recording lengths and groups replies under their comment', () => {
    expect(formatDuration(1900000)).toBe('31:40')
    expect(formatDuration(3_725_000)).toBe('1:02:05')
    expect(formatDuration(null)).toBe('—')
    const grouped = threads(COMMENTS.items as MinutesComment[])
    expect(grouped.map((c) => c.id)).toEqual([31, 30])
    expect(grouped[1].replies.map((r) => r.id)).toEqual([32])
  })
})

describe('the Meeting Minutes list', () => {
  it('lists reports by meeting date with version, recording and open corrections', async () => {
    const onChange = vi.fn()
    renderWithApp(<MeetingRecordsPage view={{}} onChange={onChange} />)
    const row = (await screen.findByText('Monthly general meeting')).closest('tr') as HTMLElement
    expect(within(row).getByText('v2')).toBeInTheDocument()
    expect(within(row).getByText('31:40')).toBeInTheDocument()
    expect(within(row).getByText('2 open of 5')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /New meeting minutes/ })).toBeInTheDocument()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Monthly general meeting' }))
    expect(onChange).toHaveBeenCalledWith({ report: 5, v: undefined })
  })
})

describe('a report', () => {
  it('shows pages, recording, versions and the comment thread, and marks a correction fixed', async () => {
    addressed.length = 0
    const user = userEvent.setup()
    renderWithApp(<ReportDetail id={5} onBack={() => {}} onVersion={() => {}} onEditDraft={() => {}} onOpenRecord={() => {}} />)

    expect(await screen.findByRole('heading', { name: 'Monthly general meeting' })).toBeInTheDocument()
    expect(screen.getAllByText('Page 1 of 3').length).toBeGreaterThan(0)
    expect(screen.getByLabelText('Recording')).toHaveAttribute('src', '/api/v1/files/a.x')
    expect(screen.getByRole('link', { name: /Download PDF/ })).toHaveAttribute('href', '/api/v1/files/pdf.x')
    expect(screen.getByText(/Corrected the figure on page 3/, { selector: 'p' })).toBeInTheDocument()

    expect(await screen.findByText('On page 3 the figure should be 12,500.')).toBeInTheDocument()
    expect(screen.getByText('Fixed in v2')).toBeInTheDocument()
    expect(screen.getByText('Thank you, corrected.')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Mark addressed in…' }), '2')
    await waitFor(() => expect(addressed).toEqual([{ id: '31', body: { version_no: 2 } }]))
  })
})

describe('Meeting Agendas', () => {
  it('shows the next meeting, upcoming and past apart, and opens an agenda in its tab', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    renderWithApp(<MeetingRecordsPage view={{ category: 'agenda' }} onChange={onChange} />)
    expect(await screen.findByText('Next meeting · in 8 days')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /New agenda/ })).toBeInTheDocument()
    const row = (await screen.findByRole('button', { name: 'Monthly general meeting' })).closest('tr') as HTMLElement
    expect(within(row).getByText('Upcoming')).toBeInTheDocument()
    expect(within(row).getByText('Society hall')).toBeInTheDocument()
    expect(within(row).getByText('3 open of 12')).toBeInTheDocument()
    const past = screen.getByRole('button', { name: 'Funeral fund special meeting' }).closest('tr') as HTMLElement
    expect(within(past).getByText('Past')).toBeInTheDocument()
    expect(within(past).getByText('Closed')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Monthly general meeting' }))
    expect(onChange).toHaveBeenCalledWith({ category: 'agenda', report: 9, v: undefined })
  })

  it('an agenda shows time, venue, its meeting links and suggestions marked Added or Noted', async () => {
    noted.length = 0
    const user = userEvent.setup()
    renderWithApp(<ReportDetail id={9} onBack={() => {}} onVersion={() => {}} onEditDraft={() => {}} onOpenRecord={() => {}} />)
    expect(await screen.findByRole('heading', { name: 'Monthly general meeting' })).toBeInTheDocument()
    expect(screen.getByText(/Society hall/, { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Recording')).not.toBeInTheDocument()
    expect(screen.getByText('This meeting')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /0 present/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close suggestions now' })).toBeInTheDocument()

    expect(await screen.findByText('Please discuss the road near the temple.')).toBeInTheDocument()
    expect(screen.getAllByText('Noted').length).toBeGreaterThan(0)
    const card = screen.getByText('Please discuss the road near the temple.').closest('li') as HTMLElement
    await user.click(within(card).getByRole('button', { name: 'Noted' }))
    await waitFor(() => expect(noted).toEqual(['41']))
  })
})
