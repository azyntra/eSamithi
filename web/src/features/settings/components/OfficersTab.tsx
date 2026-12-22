import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { History, RotateCcw, Save, ShieldAlert, UserPlus, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Field } from '@/components/form/Field'
import { MemberPicker } from '@/components/MemberPicker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorMessage, isApiError } from '@/lib/api/errors'
import { formatDate, todayIso } from '@/lib/format/dates'
import { useT, type TranslationKey } from '@/lib/i18n'
import { roleName, useAssignRole, useEndRole, useOfficers, useResetRole, useRoles, useSetOfficerTools, useSetRolePermissions, type OfficerTerm, type RoleHolder, type RoleInfo } from '../officers'

// Settings → Officers (docs/OFFICER-ROLES-REQUIREMENTS.md §5.1–§5.4)

// Permission groups, in the order of the catalogue (§4.1)
const GROUPS: { title: TranslationKey; keys: string[] }[] = [
  { title: 'officers.groupMembers', keys: ['members.view', 'members.contact', 'members.money', 'members.propose'] },
  { title: 'officers.groupMoney', keys: ['money.collect', 'loans.repay', 'expenses.record', 'expenses.approve', 'money.view', 'cash.receive'] },
  { title: 'officers.groupLoans', keys: ['loans.view', 'loans.decide'] },
  { title: 'officers.groupNotices', keys: ['requests.handle', 'notices.publish', 'deaths.report', 'deaths.approve'] },
  { title: 'officers.groupMeetings', keys: ['attendance.mark', 'attendance.view', 'minutes.manage', 'reports.view', 'puruka.moderate'] }
]
const permLabel = (key: string) => `perm.${key}` as TranslationKey
const permHint = (key: string) => `perm.${key}.hint` as TranslationKey
// Permissions the member app already has screens for (release O2). The rest are
// saved now and take effect as their phone screens ship, so say so on the grid.
const ON_PHONE = new Set(['members.view', 'members.contact', 'members.money', 'loans.view', 'money.view', 'reports.view', 'attendance.mark', 'minutes.manage', 'puruka.moderate'])

function AppUse({ term }: { term: OfficerTerm }) {
  const { t, lang } = useT()
  if (!term.app_enabled) return <Badge variant="danger">{t('officers.appDisabled')}</Badge>
  if (!term.enrolled) return <Badge variant="warning">{t('officers.neverSignedIn')}</Badge>
  if (!term.last_seen_at) return <span className="text-muted-foreground">—</span>
  return <span>{formatDate(term.last_seen_at, lang)}</span>
}

export function OfficersTab({ isAdmin }: { isAdmin: boolean }) {
  const { t, lang } = useT()
  const [showEnded, setShowEnded] = useState(false)
  const officers = useOfficers(showEnded)
  const setTools = useSetOfficerTools()
  const [assignOpen, setAssignOpen] = useState(false)
  const [ending, setEnding] = useState<OfficerTerm | null>(null)

  const terms = officers.data?.terms ?? []
  const current = terms.filter((x) => x.active)
  const ended = terms.filter((x) => !x.active)

  const toggleTools = async (on: boolean) => {
    try {
      await setTools.mutateAsync(on)
      toast.success(on ? t('officers.toolsOnToast') : t('officers.toolsOffToast'))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  return (
    <div className="grid gap-4">
      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="max-w-2xl">
            <div className="text-sm font-semibold">{t('officers.title')}</div>
            <div className="text-xs text-muted-foreground">{t('officers.desc')}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm font-medium">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={officers.data?.enabled ?? false}
                disabled={!isAdmin || setTools.isPending || !officers.data}
                onChange={(e) => void toggleTools(e.target.checked)}
              />
              {t('officers.toolsSwitch')}
            </label>
            {isAdmin && (
              <Button size="sm" onClick={() => setAssignOpen(true)}>
                <UserPlus /> {t('officers.assign')}
              </Button>
            )}
          </div>
        </div>
        {officers.data && !officers.data.enabled && (
          <p className="border-b border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">{t('officers.toolsOffNote')}</p>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('officers.member')}</TableHead>
              <TableHead>{t('officers.role')}</TableHead>
              <TableHead>{t('officers.since')}</TableHead>
              <TableHead>{t('officers.lastUsedApp')}</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">{t('common.actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {officers.isPending ? (
              <TableRow>
                <TableCell colSpan={5}>
                  <Skeleton className="h-5 w-full" />
                </TableCell>
              </TableRow>
            ) : current.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                  {t('officers.none')}
                </TableCell>
              </TableRow>
            ) : (
              current.map((term) => (
                <TableRow key={term.id} data-term={term.id}>
                  <TableCell>
                    <span className="font-medium">{term.full_name}</span> <span className="text-muted-foreground">· {term.society_id}</span>
                    {term.linked_username && <div className="text-xs text-muted-foreground">{t('officers.officeLogin', { username: term.linked_username })}</div>}
                  </TableCell>
                  <TableCell>
                    <Badge variant="info">{roleName(term.role, lang)}</Badge>
                    {term.area && <span className="ml-2 text-xs text-muted-foreground">{t('officers.areaShort', { area: term.area })}</span>}
                  </TableCell>
                  <TableCell>{formatDate(term.starts_on, lang)}</TableCell>
                  <TableCell>
                    <AppUse term={term} />
                  </TableCell>
                  <TableCell className="text-right">
                    {isAdmin && (
                      <Button size="sm" variant="outline" aria-label={`${t('officers.end')}: ${term.full_name}, ${roleName(term.role, lang)}`} onClick={() => setEnding(term)}>
                        <UserX /> {t('officers.end')}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <div className="border-t border-border px-4 py-2">
          <Button size="sm" variant="ghost" onClick={() => setShowEnded((v) => !v)} aria-expanded={showEnded}>
            <History /> {showEnded ? t('officers.hideEnded') : t('officers.showEnded')}
          </Button>
        </div>
        {showEnded && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('officers.member')}</TableHead>
                <TableHead>{t('officers.role')}</TableHead>
                <TableHead>{t('officers.since')}</TableHead>
                <TableHead>{t('officers.until')}</TableHead>
                <TableHead>{t('officers.endReason')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ended.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-4 text-center text-muted-foreground">
                    {t('officers.noEnded')}
                  </TableCell>
                </TableRow>
              ) : (
                ended.map((term) => (
                  <TableRow key={term.id} className="text-muted-foreground">
                    <TableCell>
                      {term.full_name} · {term.society_id}
                    </TableCell>
                    <TableCell>{roleName(term.role, lang)}</TableCell>
                    <TableCell>{formatDate(term.starts_on, lang)}</TableCell>
                    <TableCell>{formatDate(term.ends_on, lang)}</TableCell>
                    <TableCell>
                      {term.end_reason ?? '—'}
                      {term.ended_by_name && <span className="text-xs"> · {term.ended_by_name}</span>}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </Card>

      <RolePermissions isAdmin={isAdmin} />

      <AssignRoleDialog open={assignOpen} onOpenChange={setAssignOpen} />
      <EndRoleDialog term={ending} onOpenChange={(o) => !o && setEnding(null)} />
    </div>
  )
}

// §5.3 — which permissions each role has
function RolePermissions({ isAdmin }: { isAdmin: boolean }) {
  const { t, lang } = useT()
  const roles = useRoles()
  const save = useSetRolePermissions()
  const reset = useResetRole()
  const [draft, setDraft] = useState<Record<string, string[]>>({})
  const [confirmReset, setConfirmReset] = useState(false)

  const list = roles.data?.roles ?? []
  useEffect(() => {
    if (roles.data) setDraft(Object.fromEntries(roles.data.roles.map((r) => [r.code, r.permissions])))
  }, [roles.data])
  const risk = useMemo(() => new Map((roles.data?.permissions ?? []).map((p) => [p.key, p.risk])), [roles.data])
  const changed = list.filter((r) => {
    const d = draft[r.code]
    return d && (d.length !== r.permissions.length || d.some((p) => !r.permissions.includes(p)))
  })

  const toggle = (role: RoleInfo, key: string, on: boolean) =>
    setDraft((d) => ({ ...d, [role.code]: on ? [...(d[role.code] ?? []), key] : (d[role.code] ?? []).filter((p) => p !== key) }))

  const saveAll = async () => {
    try {
      for (const r of changed) await save.mutateAsync({ code: r.code, permissions: draft[r.code] })
      toast.success(t('officers.permsSaved'))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }
  const resetAll = async () => {
    try {
      for (const r of list.filter((x) => x.builtin)) await reset.mutateAsync(r.code)
      toast.success(t('officers.permsReset'))
      setConfirmReset(false)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="max-w-2xl">
          <div className="text-sm font-semibold">{t('officers.permsTitle')}</div>
          <div className="text-xs text-muted-foreground">{t('officers.permsDesc')}</div>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setConfirmReset(true)}>
              <RotateCcw /> {t('officers.resetDefaults')}
            </Button>
            <Button size="sm" disabled={changed.length === 0} loading={save.isPending} onClick={() => void saveAll()}>
              <Save /> {t('officers.savePerms')}
            </Button>
          </div>
        )}
      </div>
      {roles.isPending ? (
        <div className="p-4">
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="px-4 py-2 text-left font-medium text-muted-foreground">
                  {t('officers.permission')}
                </th>
                {list.map((r) => (
                  <th key={r.code} scope="col" className="px-2 py-2 text-center text-xs font-semibold">
                    {roleName(r, lang)}
                  </th>
                ))}
              </tr>
            </thead>
            {GROUPS.map((g) => (
              <tbody key={g.title}>
                <tr className="bg-muted/40">
                  <th scope="colgroup" colSpan={list.length + 1} className="px-4 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t(g.title)}
                  </th>
                </tr>
                {g.keys.map((key) => (
                  <tr key={key} className="border-b border-border">
                    <th scope="row" className="px-4 py-2 text-left font-normal">
                      <span className="font-medium">{t(permLabel(key))}</span>
                      {risk.get(key) === 'high' && <ShieldAlert className="ml-1.5 inline size-4 text-warning" aria-label={t('officers.needsConfirm')} />}
                      {!ON_PHONE.has(key) && (
                        <Badge variant="outline" className="ml-1.5 align-middle text-[10px] font-normal text-muted-foreground">
                          {t('officers.notInAppYet')}
                        </Badge>
                      )}
                      <div className="text-xs text-muted-foreground">{t(permHint(key))}</div>
                    </th>
                    {list.map((r) => (
                      <td key={r.code} className="px-2 py-2 text-center">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          aria-label={`${t(permLabel(key))}: ${roleName(r, lang)}`}
                          checked={(draft[r.code] ?? []).includes(key)}
                          disabled={!isAdmin}
                          onChange={(e) => toggle(r, key, e.target.checked)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">{t('officers.fixedRules')}</p>
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title={t('officers.resetTitle')}
        description={t('officers.resetBody')}
        confirmLabel={t('officers.resetDefaults')}
        busy={reset.isPending}
        onConfirm={resetAll}
      />
    </Card>
  )
}

export function AssignRoleDialog({ open, onOpenChange, memberId = null }: { open: boolean; onOpenChange: (o: boolean) => void; memberId?: number | null }) {
  const { t, lang } = useT()
  const roles = useRoles(open)
  const assign = useAssignRole()
  const [form, setForm] = useState({ memberId: memberId as number | null, role: '', startsOn: todayIso(), area: '', note: '' })
  const [error, setError] = useState<string | null>(null)
  const [holders, setHolders] = useState<RoleHolder[] | null>(null)

  useEffect(() => {
    if (open) {
      setForm({ memberId, role: '', startsOn: todayIso(), area: '', note: '' })
      setError(null)
      setHolders(null)
    }
  }, [open, memberId])

  const role = (roles.data?.roles ?? []).find((r) => r.code === form.role)

  const send = async (replace: boolean) => {
    if (form.memberId === null || !form.role) return setError(t('officers.pickBoth'))
    try {
      const out = await assign.mutateAsync({
        member_id: form.memberId,
        role: form.role,
        starts_on: form.startsOn,
        area: form.role === 'collector' ? form.area || undefined : undefined,
        note: form.note || undefined,
        replace: replace || undefined
      })
      toast.success(t('officers.assigned', { role: role ? roleName(role, lang) : form.role }))
      if (out.never_signed_in) toast.warning(t('officers.neverSignedInToast'))
      setHolders(null)
      onOpenChange(false)
    } catch (err) {
      if (isApiError(err) && err.code === 'ROLE_FULL') {
        const body = err.body as { current?: RoleHolder[] } | null
        setHolders(body?.current ?? [])
        return
      }
      setError(errorMessage(err))
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void send(false)
  }

  return (
    <>
      <Dialog open={open && holders === null} onOpenChange={(o) => !assign.isPending && onOpenChange(o)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={submit} className="contents" noValidate>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UserPlus className="size-5 text-primary" /> {t('officers.assignTitle')}
              </DialogTitle>
              <DialogDescription>{t('officers.assignDesc')}</DialogDescription>
            </DialogHeader>
            <Field label={t('officers.member')} required>
              {({ id, invalid }) => <MemberPicker id={id} value={form.memberId} invalid={invalid} disabled={memberId !== null} onChange={(v) => { setForm({ ...form, memberId: v }); setError(null) }} placeholder={t('officers.pickMember')} />}
            </Field>
            <Field label={t('officers.role')} required description={role && role.max_holders !== null ? t('officers.maxHolders', { n: role.max_holders, held: role.holders }) : undefined}>
              {({ id, describedBy }) => (
                <NativeSelect id={id} aria-describedby={describedBy} value={form.role} onChange={(e) => { setForm({ ...form, role: e.target.value }); setError(null) }}>
                  <option value="">{t('officers.pickRole')}</option>
                  {(roles.data?.roles ?? []).map((r) => (
                    <option key={r.code} value={r.code}>
                      {roleName(r, lang)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={t('officers.startsOn')} required>
              {({ id }) => <Input id={id} type="date" max={todayIso()} value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} />}
            </Field>
            {form.role === 'collector' && (
              <Field label={t('officers.area')} description={t('officers.areaHint')}>
                {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} maxLength={80} value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} />}
              </Field>
            )}
            <Field label={`${t('officers.note')} (${t('common.optional')})`}>
              {({ id }) => <Input id={id} maxLength={255} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={t('officers.notePlaceholder')} />}
            </Field>
            {error && (
              <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={assign.isPending}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" loading={assign.isPending}>
                {t('officers.assign')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={open && holders !== null}
        onOpenChange={(o) => {
          if (!o) {
            setHolders(null)
            onOpenChange(false)
          }
        }}
        title={t('officers.handoverTitle', { role: role ? roleName(role, lang) : '' })}
        description={t('officers.handoverBody', { role: role ? roleName(role, lang) : '', current: (holders ?? []).map((h) => h.full_name).join(', ') })}
        confirmLabel={t('officers.handoverConfirm')}
        busy={assign.isPending}
        onConfirm={() => send(true)}
      />
    </>
  )
}

export function EndRoleDialog({ term, onOpenChange }: { term: OfficerTerm | null; onOpenChange: (o: boolean) => void }) {
  const { t, lang } = useT()
  const end = useEndRole()
  const [endsOn, setEndsOn] = useState(todayIso())
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (term) {
      setEndsOn(todayIso())
      setReason('')
      setError(null)
    }
  }, [term])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!term) return
    try {
      await end.mutateAsync({ id: term.id, ends_on: endsOn, reason: reason || undefined })
      toast.success(t('officers.endedToast', { name: term.full_name, role: roleName(term.role, lang) }))
      onOpenChange(false)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <Dialog open={Boolean(term)} onOpenChange={(o) => !end.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserX className="size-5 text-danger" /> {t('officers.endTitle', { name: term?.full_name ?? '', role: term ? roleName(term.role, lang) : '' })}
            </DialogTitle>
            <DialogDescription>{t('officers.endDesc')}</DialogDescription>
          </DialogHeader>
          <Field label={t('officers.endsOn')} required>
            {({ id }) => <Input id={id} type="date" max={todayIso()} min={term?.starts_on} value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />}
          </Field>
          <Field label={`${t('officers.endReason')} (${t('common.optional')})`}>
            {({ id }) => <Input id={id} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('officers.endReasonPlaceholder')} />}
          </Field>
          {error && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={end.isPending}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="destructive" loading={end.isPending}>
              {t('officers.end')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
