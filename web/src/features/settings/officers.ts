import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api/client'
import type { Lang } from '@/lib/i18n'

// Officer roles (docs/OFFICER-ROLES-REQUIREMENTS.md §5): who holds which role,
// what each role may do in the member app, and the society's switch.

export interface RoleRef {
  code: string
  name_en: string
  name_si: string
}

export interface OfficerTerm {
  id: number
  member_id: number
  full_name: string
  society_id: string
  role: RoleRef
  starts_on: string
  ends_on: string | null
  area: string | null
  note: string | null
  assigned_by_name: string | null
  ended_at: string | null
  ended_by_name: string | null
  end_reason: string | null
  active: boolean
  member_active: boolean
  app_enabled: boolean
  enrolled: boolean
  last_seen_at: string | null
  linked_username: string | null
}

export interface RoleInfo extends RoleRef {
  id: number
  builtin: boolean
  max_holders: number | null
  holders: number
  permissions: string[]
}

export interface PermissionInfo {
  key: string
  risk: 'low' | 'medium' | 'high'
}

// One member who holds a full role (409 ROLE_FULL)
export interface RoleHolder {
  term_id: number
  member_id: number
  full_name: string
  society_id: string
  starts_on: string
}

export interface AssignPayload {
  member_id: number
  role: string
  starts_on?: string
  area?: string
  note?: string
  replace?: boolean
}

export const roleName = (r: RoleRef, lang: Lang): string => (lang === 'si' ? r.name_si : r.name_en)

const officersApi = {
  list: (ended: boolean) => api.get<{ enabled: boolean; terms: OfficerTerm[] }>('/officers', { ended: ended ? 1 : undefined }),
  forMember: (memberId: number) => api.get<OfficerTerm[]>(`/officers/member/${memberId}`),
  roles: () => api.get<{ permissions: PermissionInfo[]; roles: RoleInfo[] }>('/officers/roles'),
  assign: (p: AssignPayload) => api.post<{ success: boolean; id: number; replaced: number[]; never_signed_in: boolean }>('/officers', p),
  end: (id: number, body: { ends_on?: string; reason?: string }) => api.patch<{ success: boolean }>(`/officers/${id}/end`, body),
  setPermissions: (code: string, permissions: string[]) => api.put<{ success: boolean }>(`/officers/roles/${code}/permissions`, { permissions }),
  reset: (code: string) => api.post<{ success: boolean }>(`/officers/roles/${code}/reset`),
  setEnabled: (enabled: boolean) => api.put<{ success: boolean; enabled: boolean }>('/officers/settings', { enabled })
}

const KEY = ['officers'] as const

export function useOfficers(ended: boolean, enabled = true) {
  return useQuery({ queryKey: [...KEY, 'list', ended], queryFn: () => officersApi.list(ended), enabled })
}
export function useMemberRoles(memberId: number | null) {
  return useQuery({ queryKey: [...KEY, 'member', memberId], queryFn: () => officersApi.forMember(memberId as number), enabled: memberId !== null })
}
export function useRoles(enabled = true) {
  return useQuery({ queryKey: [...KEY, 'roles'], queryFn: officersApi.roles, staleTime: 60_000, enabled })
}

function useInvalidate() {
  const qc = useQueryClient()
  // Roles also change the Users list (Society Position) and attendance staff
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: KEY }),
    qc.invalidateQueries({ queryKey: ['users'] }),
    qc.invalidateQueries({ queryKey: ['members'] }),
    qc.invalidateQueries({ queryKey: ['member'] }),
    qc.invalidateQueries({ queryKey: ['app-staff'] })
  ])
}

export function useAssignRole() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: officersApi.assign, onSuccess: invalidate })
}
export function useEndRole() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: ({ id, ...body }: { id: number; ends_on?: string; reason?: string }) => officersApi.end(id, body), onSuccess: invalidate })
}
export function useSetRolePermissions() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: ({ code, permissions }: { code: string; permissions: string[] }) => officersApi.setPermissions(code, permissions), onSuccess: invalidate })
}
export function useResetRole() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (code: string) => officersApi.reset(code), onSuccess: invalidate })
}
export function useSetOfficerTools() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (enabled: boolean) => officersApi.setEnabled(enabled), onSuccess: invalidate })
}
