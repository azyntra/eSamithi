import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { screen, waitFor, within } from '@testing-library/react'
import { renderWithApp } from '@/test/render'
import { api, http, HttpResponse, mockApi } from '@/test/msw'
import { AssignRoleDialog, OfficersTab } from './OfficersTab'

// Officer roles (docs/OFFICER-ROLES-REQUIREMENTS.md §5): the office sees who
// holds which role and what each role may do; a full role is handed over by
// name, never silently.

const MEMBERS = [
  { id: 11, society_id: 'M-0123', full_name: 'Kamal Perera', nic: '701234567V' },
  { id: 12, society_id: 'M-0241', full_name: 'Sunil Silva', nic: '751234567V' }
]

const ROLES = {
  permissions: [{ key: 'members.view', risk: 'low' }, { key: 'money.collect', risk: 'high' }],
  roles: [
    { id: 1, code: 'president', name_en: 'President', name_si: 'සභාපති', builtin: true, max_holders: 1, holders: 1, permissions: ['members.view'] },
    { id: 5, code: 'treasurer', name_en: 'Treasurer', name_si: 'භාණ්ඩාගාරික', builtin: true, max_holders: 1, holders: 1, permissions: ['members.view', 'money.collect'] }
  ]
}

const TERM = {
  id: 40, member_id: 11, full_name: 'Kamal Perera', society_id: 'M-0123',
  role: { code: 'treasurer', name_en: 'Treasurer', name_si: 'භාණ්ඩාගාරික' },
  starts_on: '2026-01-01', ends_on: null, area: null, note: null, assigned_by_name: 'Admin',
  ended_at: null, ended_by_name: null, end_reason: null, active: true,
  member_active: true, app_enabled: true, enrolled: false, last_seen_at: null, linked_username: null
}

const posts: Array<Record<string, unknown>> = []
const puts: Array<Record<string, unknown>> = []

mockApi(
  http.post(api('/auth/refresh'), () => HttpResponse.json({ error: 'No session' }, { status: 401 })),
  http.get(api('/members/slim'), () => HttpResponse.json(MEMBERS)),
  http.get(api('/officers'), () => HttpResponse.json({ enabled: false, terms: [TERM] })),
  http.get(api('/officers/roles'), () => HttpResponse.json(ROLES)),
  http.put(api('/officers/roles/:code/permissions'), async ({ request, params }) => {
    puts.push({ code: params.code, ...((await request.json()) as Record<string, unknown>) })
    return HttpResponse.json({ success: true })
  }),
  http.post(api('/officers'), async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>
    posts.push(body)
    if (!body.replace) {
      return HttpResponse.json(
        { error: 'Treasurer is held by Kamal Perera', code: 'ROLE_FULL', current: [{ term_id: 40, member_id: 11, full_name: 'Kamal Perera', society_id: 'M-0123', starts_on: '2026-01-01' }] },
        { status: 409 }
      )
    }
    return HttpResponse.json({ success: true, id: 41, replaced: [11], never_signed_in: false })
  })
)

describe('Settings → Officers', () => {
  it('lists officers, says when tools are off, and saves a changed permission', async () => {
    puts.length = 0
    const user = userEvent.setup()
    renderWithApp(<OfficersTab isAdmin />)

    const row = (await screen.findByText('Kamal Perera')).closest('tr') as HTMLElement
    expect(within(row).getByText('Treasurer')).toBeInTheDocument()
    expect(within(row).getByText('Never signed in')).toBeInTheDocument()
    expect(screen.getByText(/Officer tools are off/)).toBeInTheDocument()

    const save = screen.getByRole('button', { name: /Save changes/ })
    expect(save).toBeDisabled()
    await user.click(await screen.findByRole('checkbox', { name: 'Collect payments: President' }))
    expect(save).toBeEnabled()
    await user.click(save)
    await waitFor(() => expect(puts).toEqual([{ code: 'president', permissions: ['members.view', 'money.collect'] }]))
  })

  it('view-only and staff users see the grid but cannot change it', async () => {
    renderWithApp(<OfficersTab isAdmin={false} />)
    expect(await screen.findByRole('checkbox', { name: 'See members: Treasurer' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Assign a role/ })).not.toBeInTheDocument()
  })

  it('hands a full role over only after naming the current holder', async () => {
    posts.length = 0
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    renderWithApp(<AssignRoleDialog open onOpenChange={onOpenChange} memberId={12} />)

    await screen.findByRole('option', { name: 'Treasurer' })
    await user.selectOptions(screen.getByLabelText(/^Role/), 'treasurer')
    expect(screen.getByText('At most 1 at a time · held by 1 now')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Assign a role' }))

    expect(await screen.findByText('Hand over the role of Treasurer?')).toBeInTheDocument()
    expect(screen.getByText(/Kamal Perera holds this role now/)).toBeInTheDocument()
    expect(posts[0]).toMatchObject({ member_id: 12, role: 'treasurer' })
    expect(posts[0].replace).toBeUndefined()

    await user.click(screen.getByRole('button', { name: 'Hand it over' }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(posts[1]).toMatchObject({ member_id: 12, role: 'treasurer', replace: true })
  })
})
