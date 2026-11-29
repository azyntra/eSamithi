import { useState } from 'react'
import { ClipboardCheck, Link2, Lock, LockOpen, NotebookText } from 'lucide-react'
import { toast } from 'sonner'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { NativeSelect } from '@/components/ui/native-select'
import { errorMessage } from '@/lib/api/errors'
import { formatDate, formatDateTime } from '@/lib/format/dates'
import { useT } from '@/lib/i18n'
import { meetingRecordsApi } from '../api'
import { useInvalidateRecords, useLinkCandidates } from '../queries'
import type { AgendaInfo, Can, Category, MeetingLinks } from '../types'

// "This meeting" (docs/MEETING-AGENDAS-REQUIREMENTS.md §3.3, §8.3.2): on an
// agenda its minutes and attendance register, on minutes their agenda; links
// are suggested by date and never made silently. An agenda's suggestions
// period can be closed early or reopened here too (§7.5).
export function MeetingLinksCard({
  reportId,
  category,
  links,
  agenda,
  can,
  onOpenRecord
}: {
  reportId: number
  category: Category
  links: MeetingLinks | undefined
  agenda: AgendaInfo | undefined
  can: Can
  onOpenRecord: (id: number, category: Category) => void
}) {
  const { t, lang } = useT()
  const invalidate = useInvalidateRecords()
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const canLink = Boolean(can.link)
  const candidates = useLinkCandidates(choosing && canLink ? reportId : null)
  const isAgenda = category === 'agenda'

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(done)
      setChoosing(false)
      await invalidate()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const discussion = agenda?.discussion
  const linkedLabel = isAgenda ? t('ag.attendanceRegister') : t('ag.agendaOfMeeting')
  const current = isAgenda ? links?.event : links?.agenda

  return (
    <Card>
      <CardContent className="grid gap-3 text-sm">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Link2 className="size-4 text-primary" /> {t('ag.thisMeeting')}
        </h2>

        {isAgenda && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2"><NotebookText className="size-4 text-muted-foreground" aria-hidden="true" />{t('mm.categoryMinutes')}</span>
            {links?.minutes ? (
              <Button variant="link" className="h-auto p-0" onClick={() => links.minutes && onOpenRecord(links.minutes.id, 'minutes')}>
                {links.minutes.title ?? t('ag.open')}{!links.minutes.published && ` (${t('mm.draft')})`}
              </Button>
            ) : (
              <span className="text-muted-foreground">{t('ag.minutesLater')}</span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            {isAgenda ? <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden="true" /> : <NotebookText className="size-4 text-muted-foreground" aria-hidden="true" />}
            {linkedLabel}
          </span>
          {isAgenda && links?.event ? (
            <Link to="/attendance" search={{ event: links.event.id }} className="font-medium text-primary hover:underline">
              {t('ag.presentCount', { n: links.event.present })} · {formatDate(links.event.event_date, lang)}
            </Link>
          ) : !isAgenda && links?.agenda ? (
            <Button variant="link" className="h-auto p-0" onClick={() => links.agenda && onOpenRecord(links.agenda.id, 'agenda')}>
              {links.agenda.title ?? t('ag.open')}
            </Button>
          ) : (
            <span className="text-muted-foreground">{t('ag.notLinked')}</span>
          )}
        </div>

        {canLink && !choosing && (
          <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => setChoosing(true)}>
            {current ? t('ag.changeLink') : t('ag.linkNow')}
          </Button>
        )}
        {canLink && choosing && (
          <div className="grid gap-2">
            <NativeSelect
              aria-label={linkedLabel}
              defaultValue=""
              disabled={busy || candidates.isPending}
              onChange={(e) => {
                const v = e.target.value
                if (!v) return
                const target = v === 'none' ? null : Number(v)
                void run(() => meetingRecordsApi.setLinks(reportId, isAgenda ? { event_id: target } : { agenda_report_id: target }), target === null ? t('ag.unlinked') : t('ag.linked'))
              }}
            >
              <option value="">{candidates.isPending ? t('ag.loading') : t('ag.choose')}</option>
              {(candidates.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id} disabled={c.linked_to !== null}>
                  {c.title} · {formatDate(c.date, lang)}{c.same_date ? ` · ${t('ag.sameDate')}` : ''}{c.linked_to !== null ? ` · ${t('ag.alreadyLinked')}` : ''}
                </option>
              ))}
              {current && <option value="none">{t('ag.removeLink')}</option>}
            </NativeSelect>
            {candidates.isSuccess && candidates.data.items.length === 0 && <p className="text-xs text-muted-foreground">{t('ag.noCandidates')}</p>}
            <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setChoosing(false)}>{t('common.cancel')}</Button>
          </div>
        )}

        {isAgenda && discussion && (
          <div className="grid gap-2 border-t border-border pt-3">
            <span className="flex items-center gap-2 font-medium">
              {discussion.open ? <LockOpen className="size-4 text-success" aria-hidden="true" /> : <Lock className="size-4 text-muted-foreground" aria-hidden="true" />}
              {discussion.open ? t('ag.suggestionsOpen') : t('ag.suggestionsClosed')}
            </span>
            <span className="text-xs text-muted-foreground">
              {discussion.open
                ? discussion.closes_at ? t('ag.closesAt', { when: formatDateTime(discussion.closes_at, lang) }) : t('ag.reopenedNote')
                : discussion.closed_reason === 'closed' ? t('ag.closedByHand') : t('ag.closedAfterMeeting')}
            </span>
            {can.discussion && (
              <Button size="sm" variant="secondary" className="justify-self-start" loading={busy} onClick={() => void run(() => meetingRecordsApi.discussion(reportId, !discussion.open), discussion.open ? t('ag.closedToast') : t('ag.reopenedToast'))}>
                {discussion.open ? t('ag.closeNow') : t('ag.reopenSuggestions')}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
