import { useState } from 'react'
import { ShieldCheck, UserPlus, UserX } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useSession } from '@/lib/api/session'
import { formatDate } from '@/lib/format/dates'
import { useT } from '@/lib/i18n'
import { AssignRoleDialog, EndRoleDialog } from '@/features/settings/components/OfficersTab'
import { roleName, useMemberRoles, type OfficerTerm } from '@/features/settings/officers'

// This member's officer roles, current and past
// (docs/OFFICER-ROLES-REQUIREMENTS.md §5.2). Administrators assign and end
// roles here as well as in Settings → Officers; everyone else sees them.
export function RolesCard({ memberId }: { memberId: number }) {
  const { t, lang } = useT()
  const { user } = useSession()
  const isAdmin = user?.role === 'admin'
  const terms = useMemberRoles(memberId)
  const [assignOpen, setAssignOpen] = useState(false)
  const [ending, setEnding] = useState<OfficerTerm | null>(null)
  const [showPast, setShowPast] = useState(false)

  const list = terms.data ?? []
  const current = list.filter((x) => x.active)
  const past = list.filter((x) => !x.active)

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="size-4 text-primary" /> {t('officers.memberCardTitle')}
        </CardTitle>
        {isAdmin && (
          <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}>
            <UserPlus /> {t('officers.assign')}
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {terms.isPending ? (
          <Skeleton className="h-6 w-full" />
        ) : current.length === 0 ? (
          <p className="text-muted-foreground">{t('officers.memberNoRole')}</p>
        ) : (
          current.map((term) => (
            <div key={term.id} className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <Badge variant="info">{roleName(term.role, lang)}</Badge>
                <span className="ml-2 text-muted-foreground">{t('officers.sinceDate', { date: formatDate(term.starts_on, lang) })}</span>
              </div>
              {isAdmin && (
                <Button size="sm" variant="ghost" aria-label={`${t('officers.end')}: ${roleName(term.role, lang)}`} onClick={() => setEnding(term)}>
                  <UserX /> {t('officers.end')}
                </Button>
              )}
            </div>
          ))
        )}
        {past.length > 0 && (
          <>
            <Button size="sm" variant="ghost" className="justify-self-start px-0" aria-expanded={showPast} onClick={() => setShowPast((v) => !v)}>
              {showPast ? t('officers.hidePast') : t('officers.showPast', { n: past.length })}
            </Button>
            {showPast &&
              past.map((term) => (
                <div key={term.id} className="text-muted-foreground">
                  {roleName(term.role, lang)} · {formatDate(term.starts_on, lang)} – {formatDate(term.ends_on, lang)}
                  {term.end_reason && ` · ${term.end_reason}`}
                </div>
              ))}
          </>
        )}
      </CardContent>
      <AssignRoleDialog open={assignOpen} onOpenChange={setAssignOpen} memberId={memberId} />
      <EndRoleDialog term={ending} onOpenChange={(o) => !o && setEnding(null)} />
    </Card>
  )
}
