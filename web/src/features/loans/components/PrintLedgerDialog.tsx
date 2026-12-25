import { useState } from 'react'
import { Printer } from 'lucide-react'
import { toast } from 'sonner'
import { PrintPreview } from '@/components/PrintPreview'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { reportsApi } from '@/features/reports/api'
import { ledgerFull, ledgerSummary } from '@/features/reports/loanLedger'
import { buildReportHtml } from '@/features/reports/print'
import { useSettings } from '@/features/settings/queries'
import { errorMessage } from '@/lib/api/errors'
import { formatDate } from '@/lib/format/dates'
import { useT } from '@/lib/i18n'

const KINDS = ['summary', 'full'] as const

// Loans → Print ledger. Always read fresh: it is the record of a moment.
export function PrintLedgerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t, lang } = useT()
  const settings = useSettings()
  const [kind, setKind] = useState<(typeof KINDS)[number]>('summary')
  const [busy, setBusy] = useState(false)
  const [html, setHtml] = useState<string | null>(null)

  const preview = async () => {
    setBusy(true)
    try {
      const report = await reportsApi.loanLedger()
      setHtml(
        buildReportHtml({
          societyName: settings.data?.society_name || 'eSamithi',
          address: settings.data?.society_address,
          phone: settings.data?.society_phone,
          title: t('lled.title'),
          period: t('larr.asOfPrint', { date: formatDate(report.as_of, lang) }),
          landscape: true,
          sections: (kind === 'full' ? ledgerFull : ledgerSummary)(report, t, lang)
        })
      )
      onOpenChange(false)
    } catch (e) {
      toast.error(errorMessage(e, t('reports.loadFailed')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('lled.title')}</DialogTitle>
            <DialogDescription>{t('lled.hint')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2" role="radiogroup" aria-label={t('lled.title')}>
            {KINDS.map((k) => (
              <label key={k} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2.5 has-checked:border-primary has-checked:bg-accent">
                <input type="radio" name="ledger-kind" className="mt-1 accent-primary" checked={kind === k} onChange={() => setKind(k)} />
                <span>
                  <span className="block text-sm font-medium">{t(`lled.${k}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`lled.${k}Hint`)}</span>
                </span>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button onClick={() => void preview()} loading={busy}>
              <Printer /> {t('lled.preview')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PrintPreview wide="landscape" open={html !== null} onOpenChange={(o) => !o && setHtml(null)} title={t('lled.title')} html={html} />
    </>
  )
}
