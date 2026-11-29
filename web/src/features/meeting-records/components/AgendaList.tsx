import { CalendarClock, ClipboardCheck, Lock, MapPin, NotebookText } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { NativeSelect } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { errorMessage } from '@/lib/api/errors'
import { formatDate } from '@/lib/format/dates'
import { useT } from '@/lib/i18n'
import { useMeetingRecords, useNextMeeting } from '../queries'
import { formatMeetingTime, type RecordRow, type RecordStatus, type Timing, type When } from '../types'
import type { MeetingRecordsView } from '../MeetingRecordsPage'

const TIMING_VARIANT: Record<Timing, 'info' | 'brand' | 'neutral'> = { upcoming: 'info', today: 'brand', past: 'neutral' }

// Society → Meeting Records → Meeting Agendas (docs/MEETING-AGENDAS-REQUIREMENTS.md
// §8.3.1): the next meeting first, then every agenda with upcoming and past
// told apart, filtered by year, month and upcoming/past.
export function AgendaList({ view, onChange }: { view: MeetingRecordsView; onChange: (next: MeetingRecordsView, replace?: boolean) => void }) {
  const { t, lang, monthsLong } = useT()
  const status: RecordStatus = view.status ?? 'published'
  const list = useMeetingRecords({ category: 'agenda', when: status === 'published' ? view.when : undefined, year: view.year, month: view.month, status })
  const showHero = status === 'published' && !view.year && !view.month && view.when !== 'past'
  const next = useNextMeeting(showHero)
  const can = list.data?.can

  const thisYear = new Date().getFullYear()
  const yearOptions = Array.from(new Set([thisYear, thisYear + 1, ...(list.data?.years ?? []), ...(view.year ? [view.year] : [])])).sort((a, b) => b - a)
  const items = list.data?.items ?? []
  const set = (patch: Partial<MeetingRecordsView>) => onChange({ ...view, ...patch }, true)
  const open = (r: RecordRow) =>
    onChange(status === 'drafts' ? { category: 'agenda', edit: r.id } : { category: 'agenda', report: r.id, v: status === 'withdrawn' ? (r.version_no ?? undefined) : undefined })
  const when = (r: RecordRow) => [formatDate(r.meeting_date, lang), formatMeetingTime(r.meeting_time, lang)].filter(Boolean).join(' · ')

  return (
    <div className="grid gap-4">
      {showHero && next.data?.next && (
        <Card className="border-primary/40 py-0">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="flex items-center gap-4">
              <div className="grid size-16 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
                <CalendarClock className="size-7" aria-hidden="true" />
              </div>
              <div className="grid gap-0.5">
                <span className="text-xs font-semibold tracking-wide text-primary uppercase">
                  {t('ag.nextMeeting')} · {next.data.next.days_until === 0 ? t('ag.today') : next.data.next.days_until === 1 ? t('ag.tomorrow') : t('ag.inDays', { n: next.data.next.days_until })}
                </span>
                <span className="text-lg font-semibold">{next.data.next.title}</span>
                <span className="text-sm text-muted-foreground">
                  {[formatDate(next.data.next.meeting_date, lang), formatMeetingTime(next.data.next.meeting_time, lang), next.data.next.venue].filter(Boolean).join(' · ')}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-4 text-sm">
              <span>{t('ag.suggestionsN', { n: next.data.next.comment_count })}</span>
              <Button variant="secondary" onClick={() => onChange({ category: 'agenda', report: next.data?.next?.id })}>{t('ag.open')}</Button>
            </div>
          </CardContent>
        </Card>
      )}
      {showHero && next.isSuccess && !next.data.next && (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">{t('ag.noneUpcoming')}</p>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          {t('mm.year')}
          <NativeSelect value={view.year ?? ''} onChange={(e) => set({ year: e.target.value ? Number(e.target.value) : undefined })} className="w-32">
            <option value="">{t('mm.allYears')}</option>
            {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          {t('mm.month')}
          <NativeSelect value={view.month ?? ''} onChange={(e) => set({ month: e.target.value ? Number(e.target.value) : undefined })} className="w-40">
            <option value="">{t('mm.allMonths')}</option>
            {monthsLong.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </NativeSelect>
        </label>
        {status === 'published' && (
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
            {t('ag.show')}
            <NativeSelect value={view.when ?? ''} onChange={(e) => set({ when: (e.target.value || undefined) as When | undefined })} className="w-44">
              <option value="">{t('ag.showAll')}</option>
              <option value="upcoming">{t('ag.upcoming')}</option>
              <option value="past">{t('ag.past')}</option>
            </NativeSelect>
          </label>
        )}
        {(can?.publish || can?.withdraw) && (
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
            {t('mm.status')}
            <NativeSelect value={status} onChange={(e) => set({ status: e.target.value === 'published' ? undefined : (e.target.value as RecordStatus), when: undefined })} className="w-40">
              <option value="published">{t('mm.statusPublished')}</option>
              {can?.publish && <option value="drafts">{t('mm.statusDrafts')}</option>}
              {can?.withdraw && <option value="withdrawn">{t('mm.statusWithdrawn')}</option>}
            </NativeSelect>
          </label>
        )}
      </div>

      {list.isPending ? (
        <div className="grid gap-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : list.isError ? (
        <EmptyState title={t('mm.loadFailed')} description={errorMessage(list.error)} action={<Button variant="secondary" onClick={() => void list.refetch()}>{t('common.retry')}</Button>} />
      ) : items.length === 0 ? (
        <EmptyState icon={<NotebookText />} title={status === 'drafts' ? t('mm.noDrafts') : t('ag.empty')} description={status === 'published' ? t('ag.emptyBody') : undefined} />
      ) : (
        <Card className="overflow-hidden py-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('mm.meetingDate')}</TableHead>
                  <TableHead>{t('ag.agendaTitle')}</TableHead>
                  <TableHead>{t('ag.venue')}</TableHead>
                  <TableHead>{t('mm.status')}</TableHead>
                  <TableHead>{status === 'drafts' ? t('mm.lastSaved') : t('mm.version')}</TableHead>
                  <TableHead className="text-right">{t('ag.suggestions')}</TableHead>
                  <TableHead>{t('ag.linked')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((r) => (
                  <TableRow key={`${r.id}-${r.version_no ?? 'd'}`} className="cursor-pointer" onClick={() => open(r)}>
                    <TableCell className="tnum whitespace-nowrap">{when(r)}</TableCell>
                    <TableCell>
                      <button type="button" className="text-left font-medium text-primary hover:underline" onClick={(e) => { e.stopPropagation(); open(r) }}>
                        {r.title}
                      </button>
                    </TableCell>
                    <TableCell>{r.venue ? <span className="inline-flex items-center gap-1"><MapPin className="size-3.5 text-muted-foreground" aria-hidden="true" />{r.venue}</span> : '—'}</TableCell>
                    <TableCell>
                      <span className="flex flex-wrap items-center gap-1">
                        {status === 'drafts' ? (
                          <Badge variant="warning">{t('mm.draft')}</Badge>
                        ) : r.state === 'withdrawn' ? (
                          <Badge variant="danger">{t('mm.withdrawnBadge')}</Badge>
                        ) : (
                          r.timing && <Badge variant={TIMING_VARIANT[r.timing]}>{t(`ag.timing.${r.timing}`)}</Badge>
                        )}
                        {status === 'published' && r.discussion_open === false && (
                          <Badge variant="neutral" className="gap-1"><Lock aria-hidden="true" />{t('ag.closed')}</Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="tnum whitespace-nowrap">
                      {status === 'drafts' ? formatDate(r.updated_at, lang) : (
                        <>
                          {t('mm.versionN', { n: r.version_no ?? '—' })}
                          {r.updated && <span className="text-muted-foreground"> · {t('ag.updated')}</span>}
                        </>
                      )}
                    </TableCell>
                    <TableCell className="tnum text-right">
                      {r.open_comment_count > 0 ? <Badge variant="warning">{t('mm.openOfTotal', { open: r.open_comment_count, total: r.comment_count })}</Badge> : r.comment_count}
                    </TableCell>
                    <TableCell>
                      <span className="flex flex-wrap gap-1 text-xs text-muted-foreground">
                        {r.has_minutes && <span className="inline-flex items-center gap-1"><NotebookText className="size-3.5" aria-hidden="true" />{t('mm.categoryMinutes')}</span>}
                        {r.has_event && <span className="inline-flex items-center gap-1"><ClipboardCheck className="size-3.5" aria-hidden="true" />{t('ag.attendance')}</span>}
                        {!r.has_minutes && !r.has_event && '—'}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}
    </div>
  )
}
