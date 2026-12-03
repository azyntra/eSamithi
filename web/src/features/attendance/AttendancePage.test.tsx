import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { screen, waitFor } from '@testing-library/react'
import { renderWithApp } from '@/test/render'
import { api, http, HttpResponse, mockApi } from '@/test/msw'
import * as csv from '@/lib/format/csv'
import { AttendancePage } from './AttendancePage'
import type { AttendanceMode } from './types'

const EVENT = { id: 12, type: 'meeting', title: 'Monthly meeting', event_date: '2026-11-29', attendance_mode: 'present', attendee_count: 4 }
const row = (id: number, society_id: string, marked_at: string | null) => ({ member_id: id, society_id, full_name: `Member ${society_id}`, phone: null, marked_at, marked_by_name: marked_at ? 'Staff' : null, source: marked_at ? 'app' : null })

// As the server sends them: marks newest first, the rest in text order
const DETAIL = {
  event: EVENT,
  present: [row(1, '164', '2026-11-29T14:28:00Z'), row(2, '51', '2026-11-29T14:08:00Z'), row(3, '9', '2026-11-29T14:07:00Z'), row(4, '267', '2026-11-29T14:06:00Z')],
  absent: [row(5, '10', null), row(6, '100', null), row(7, '2', null)]
}

mockApi(
  http.get(api('/events'), () => HttpResponse.json([EVENT])),
  http.get(api('/events/12/attendance'), () => HttpResponse.json(DETAIL)),
  http.get(api('/members/app-staff'), () => HttpResponse.json([])),
  http.get(api('/members'), () => HttpResponse.json([]))
)

function renderPage(view: AttendanceMode, search = '') {
  renderWithApp(<AttendancePage eventId={12} view={view} search={search} onNavigate={() => {}} />)
}

const names = () => screen.getAllByText(/^Member \d+$/).map((el) => el.textContent?.replace('Member ', ''))
const exportedIds = (spy: { mock: { calls: unknown[][] } }) =>
  String(spy.mock.calls[0][1]).split('\r\n').slice(1).map((line) => line.split(',')[0])

describe('attendance register order', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('lists and exports those present by society ID, ascending', async () => {
    const download = vi.spyOn(csv, 'downloadCsv').mockImplementation(() => {})
    renderPage('present')
    await screen.findByText('Member 164')
    expect(names()).toEqual(['9', '51', '164', '267'])
    expect(screen.getByRole('columnheader', { name: /society id/i })).toHaveAttribute('aria-sort', 'ascending')

    await userEvent.click(screen.getByRole('button', { name: /export csv/i }))
    expect(exportedIds(download)).toEqual(['9', '51', '164', '267'])
  })

  it('lists and exports absentees by society ID, ascending', async () => {
    const download = vi.spyOn(csv, 'downloadCsv').mockImplementation(() => {})
    renderPage('absent')
    await screen.findByText('Member 100')
    expect(names()).toEqual(['2', '10', '100'])
    await userEvent.click(screen.getByRole('button', { name: /export csv/i }))
    expect(exportedIds(download)).toEqual(['2', '10', '100'])
  })

  it('the header reverses the screen while the export stays ascending', async () => {
    const download = vi.spyOn(csv, 'downloadCsv').mockImplementation(() => {})
    renderPage('present')
    await screen.findByText('Member 164')
    await userEvent.click(screen.getByRole('button', { name: /society id/i }))
    await waitFor(() => expect(names()).toEqual(['267', '164', '51', '9']))
    await userEvent.click(screen.getByRole('button', { name: /export csv/i }))
    expect(exportedIds(download)).toEqual(['9', '51', '164', '267'])
  })
})
