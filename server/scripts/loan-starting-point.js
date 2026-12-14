// Move open loans' starting figures back to a date when they were still right,
// so paper bills from after that date can be entered with their real dates
// (lib/loanAccrual.js). Written for SAM-4217, where no payment was entered
// after 29 Sep 2026 and every month since fined interest that members had
// in fact paid on paper.
//
// For each open loan it undoes the monthly charges dated after the cutoff
// (the principal cannot have moved: no payment is dated after the cutoff),
// stores the result as the loan's starting figures, then works the loan out
// again and checks the figures come back exactly as they were. Nothing about
// a loan's balance changes until bills are entered.
//
// A loan is left alone, and listed, when: a payment is dated after the cutoff,
// payments were already entered on the new basis, it was entered into the
// system after the cutoff, or its figures don't unwind cleanly.
//
//   node scripts/loan-starting-point.js <tenant> <cutoff YYYY-MM-DD> [--apply] [--check <backup-loans.json>]
//
// Without --apply everything runs inside a transaction that is rolled back.
// --check takes { "<loan id>": { principal_owed, interest_owed, fines_owed,
// last_accrual_date } } from an older backup, and confirms that working
// forward from the new starting figures gives that backup's figures.
const fs = require('fs');
const { getPool } = require('../db');
const { getRates, syncLoan, loadLoan, unwindCharges, computeLoan, openingOf } = require('../lib/loanAccrual');

async function main() {
  const [tenant, cutoff, ...rest] = process.argv.slice(2);
  if (!tenant || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff || '')) {
    console.error('usage: node scripts/loan-starting-point.js <tenant> <cutoff YYYY-MM-DD> [--apply] [--check file.json]');
    process.exit(2);
  }
  const apply = rest.includes('--apply');
  const checkAt = rest.indexOf('--check');
  const backup = checkAt >= 0 ? JSON.parse(fs.readFileSync(rest[checkAt + 1], 'utf8')) : null;

  const pool = getPool(tenant);
  const conn = await pool.getConnection();
  const report = { moved: [], skipped: [], checked: 0, checkFailed: [] };
  try {
    await conn.beginTransaction();
    const rates = await getRates(conn);
    console.log(`tenant ${tenant}, cutoff ${cutoff}, rates ${JSON.stringify(rates)}, ${apply ? 'APPLY' : 'dry run'}`);

    const [loans] = await conn.query(
      `SELECT l.id, m.society_id, DATE_FORMAT(l.created_at, '%Y-%m-%d') AS created,
              (SELECT DATE_FORMAT(MAX(date), '%Y-%m-%d') FROM loan_payments WHERE loan_id = l.id) AS last_payment,
              (SELECT COUNT(*) FROM loan_payments WHERE loan_id = l.id AND in_opening = 0)
              + (SELECT COUNT(*) FROM loan_adjustments WHERE loan_id = l.id)
              + (SELECT COUNT(*) FROM loan_topups WHERE loan_id = l.id) AS replayed
       FROM loans l JOIN members m ON m.id = l.member_id
       WHERE l.status IN ('Active', 'Overdue') ORDER BY l.id`
    );

    for (const row of loans) {
      const skip = (reason) => report.skipped.push({ id: row.id, society_id: row.society_id, reason });
      if (Number(row.replayed) > 0) { skip('payments or corrections already entered on the new basis'); continue; }
      if (row.last_payment && row.last_payment > cutoff) { skip(`a payment is dated ${row.last_payment}`); continue; }
      if (row.created > cutoff) { skip(`entered into the system on ${row.created}`); continue; }

      const now = await syncLoan(conn, row.id, rates);
      const loan = await loadLoan(conn, row.id);
      const { anchorDay } = openingOf(loan);
      const start = unwindCharges({
        principal: Number(now.principal_owed), interest: Number(now.interest_owed), fines: Number(now.fines_owed),
        chargeDate: loan.last_accrual_date, anchorDay, cutoff, ...rates
      });
      if (!start) { skip('figures do not unwind cleanly'); continue; }
      if (start.undone === 0) { skip('no charge after the cutoff'); continue; }

      await conn.query(
        'UPDATE loans SET opening_principal = ?, opening_interest = ?, opening_fines = ?, opening_charge_date = ? WHERE id = ?',
        [start.principal, start.interest, start.fines, start.chargeDate, row.id]
      );
      const again = await syncLoan(conn, row.id, rates);
      const same = ['principal_owed', 'interest_owed', 'fines_owed', 'status'].every((k) => String(again[k]) === String(now[k]));
      if (!same) {
        throw new Error(`loan ${row.id}: figures changed after moving the starting point (${JSON.stringify(now)} → ${JSON.stringify(again)})`);
      }

      if (backup && backup[row.id]) {
        const b = backup[row.id];
        const then = computeLoan({ opening: { ...start, anchorDay }, until: b.last_accrual_date, ...rates });
        report.checked++;
        const got = [then.principal, then.interest, then.fines, then.lastCharge];
        const want = [Number(b.principal_owed), Number(b.interest_owed), Number(b.fines_owed), b.last_accrual_date];
        if (got.join() !== want.join()) report.checkFailed.push({ id: row.id, society_id: row.society_id, got, want });
      }

      report.moved.push({
        id: row.id, society_id: row.society_id, starting_date: start.chargeDate, charges_after: start.undone,
        principal: start.principal, interest: start.interest, fines: start.fines,
        now_interest: Number(now.interest_owed), now_fines: Number(now.fines_owed)
      });
    }

    if (report.checkFailed.length > 0) throw new Error(`backup check failed for ${report.checkFailed.length} loans: ${JSON.stringify(report.checkFailed.slice(0, 5))}`);
    if (apply) await conn.commit(); else await conn.rollback();
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error('ROLLED BACK:', err.message);
    process.exitCode = 1;
  } finally {
    conn.release();
  }

  const sum = (k) => report.moved.reduce((s, r) => s + r[k], 0) / 100;
  console.log(JSON.stringify({
    moved: report.moved.length,
    skipped: report.skipped,
    backup_checked: report.checked,
    starting_interest: sum('interest'), starting_fines: sum('fines'),
    now_interest: sum('now_interest'), now_fines: sum('now_fines'),
    by_starting_date: report.moved.reduce((m, r) => ({ ...m, [r.starting_date]: (m[r.starting_date] || 0) + 1 }), {})
  }, null, 2));
  if (process.env.LOANS_CSV) {
    const lines = ['loan_id,society_id,starting_date,principal,interest,fines,interest_now,fines_now'];
    for (const r of report.moved) lines.push([r.id, r.society_id, r.starting_date, r.principal / 100, r.interest / 100, r.fines / 100, r.now_interest / 100, r.now_fines / 100].join(','));
    fs.writeFileSync(process.env.LOANS_CSV, lines.join('\n') + '\n');
  }
  await pool.end();
}

main();
