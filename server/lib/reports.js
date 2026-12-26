// Society reports: one set of queries for the office (routes/reports.routes.js,
// routes/dashboard.routes.js) and the officers' phones (routes/meOfficer.routes.js),
// so the two can never show different numbers (OFFICER-ROLES §6.7, §6.11).
const { isMigrationMode } = require('./settings');

// Category breakdown of the active ledger rows between two dates (inclusive)
async function categoryTotals(pool, table, typeTable, typeFk, from, to) {
  const [rows] = await pool.query(
    `SELECT t.name, t.code, COUNT(l.id) as entry_count, IFNULL(SUM(l.amount), 0) as total
     FROM ${table} l
     JOIN ${typeTable} t ON t.id = l.${typeFk}
     WHERE l.status = 'Active' AND l.date >= ? AND l.date <= ?
     GROUP BY t.id, t.name, t.code
     ORDER BY total DESC`,
    [from, to]
  );
  return rows.map(r => ({
    name: r.name,
    code: r.code,
    entry_count: Number(r.entry_count),
    total: Number(r.total)
  }));
}

async function summarize(pool, from, to) {
  const income = await categoryTotals(pool, 'income_ledger', 'income_types', 'income_type_id', from, to);
  const expenses = await categoryTotals(pool, 'expense_ledger', 'expense_types', 'expense_type_id', from, to);
  const incomeTotal = income.reduce((s, r) => s + r.total, 0);
  const expenseTotal = expenses.reduce((s, r) => s + r.total, 0);
  return { income, expenses, totals: { income: incomeTotal, expenses: expenseTotal, net: incomeTotal - expenseTotal } };
}

// The month's income and expenses by type. q = { year?, month? }
async function monthlyReport(pool, q = {}) {
  const year = parseInt(q.year) || new Date().getFullYear();
  const month = Math.min(Math.max(parseInt(q.month) || new Date().getMonth() + 1, 1), 12);
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { year, month, from, to, ...(await summarize(pool, from, to)) };
}

// AGM statement: year's ledger plus the society's position (cash, FDs, loans,
// members) as of now. q = { year? }
async function annualReport(pool, q = {}) {
  const year = parseInt(q.year) || new Date().getFullYear();
  const summary = await summarize(pool, `${year}-01-01`, `${year}-12-31`);

  const [members] = await pool.query('SELECT COUNT(*) as count FROM members WHERE is_active = 1 OR is_active IS NULL');
  const [wallets] = await pool.query('SELECT IFNULL(SUM(balance), 0) as total FROM wallets WHERE is_active = 1');
  const [fds] = await pool.query("SELECT IFNULL(SUM(principal), 0) as total, COUNT(*) as count FROM fixed_deposits WHERE status = 'Active'");
  const [loans] = await pool.query(
    `SELECT IFNULL(SUM(principal_owed + interest_owed + fines_owed), 0) as total, COUNT(*) as count
       FROM loans WHERE status IN ('Active', 'Overdue')`
  );

  return {
    year,
    ...summary,
    position: {
      members: Number(members[0].count),
      walletBalance: Number(wallets[0].total),
      fdPrincipal: Number(fds[0].total),
      fdCount: Number(fds[0].count),
      loansOutstanding: Number(loans[0].total),
      activeLoans: Number(loans[0].count)
    }
  };
}

// Who/what needs chasing: overdue loans, deposits maturing within 30 days, and
// (once live) members with no membership fee recorded
async function arrearsReport(pool) {
  const [overdueLoans] = await pool.query(
    `SELECT l.id, l.principal_owed, l.interest_owed, l.fines_owed, l.date_issued, l.ledger_page,
              m.full_name as member_name, m.society_id, m.phone
       FROM loans l JOIN members m ON m.id = l.member_id
       WHERE l.status = 'Overdue'
       ORDER BY (l.interest_owed + l.fines_owed) DESC`
  );

  const [fdsMaturing] = await pool.query(
    `SELECT id, fd_number, bank_name, principal, maturity_date
       FROM fixed_deposits
       WHERE status = 'Active' AND maturity_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)
       ORDER BY maturity_date ASC`
  );

  // Membership-fee arrears only make sense once live — during migration the
  // historical fee payments were never entered
  let membersWithoutFee = null;
  if (!(await isMigrationMode(pool))) {
    const [rows] = await pool.query(
      `SELECT m.id, m.society_id, m.full_name, m.phone
         FROM members m
         WHERE (m.is_active = 1 OR m.is_active IS NULL)
           AND NOT EXISTS (
             SELECT 1 FROM income_ledger il
             JOIN income_types it ON it.id = il.income_type_id
             WHERE il.member_id = m.id AND il.status = 'Active' AND it.code = 'membership_fee'
           )
         ORDER BY m.society_id ASC`
    );
    membersWithoutFee = rows;
  }

  return {
    overdueLoans: overdueLoans.map(l => ({
      ...l,
      principal_owed: Number(l.principal_owed),
      interest_owed: Number(l.interest_owed),
      fines_owed: Number(l.fines_owed)
    })),
    fdsMaturing: fdsMaturing.map(f => ({ ...f, principal: Number(f.principal) })),
    membersWithoutFee
  };
}

// The office dashboard's headline figures
async function dashboardStats(pool) {
  const [membersCount] = await pool.query("SELECT COUNT(*) as count FROM members WHERE is_active = 1 OR is_active IS NULL");
  const [walletsBal] = await pool.query("SELECT IFNULL(SUM(balance), 0) as total FROM wallets WHERE is_active = 1");
  const [fdBal] = await pool.query("SELECT IFNULL(SUM(principal), 0) as total FROM fixed_deposits WHERE status = 'Active'");
  const [loansBal] = await pool.query("SELECT IFNULL(SUM(principal_owed + interest_owed + fines_owed), 0) as total, COUNT(*) as count FROM loans WHERE status IN ('Active', 'Overdue')");

  const currentYear = new Date().getFullYear().toString();

  const [monthlyIncome] = await pool.query(
    `SELECT LPAD(MONTH(date), 2, '0') as month, SUM(amount) as total
       FROM income_ledger WHERE status = 'Active' AND YEAR(date) = ?
       GROUP BY month ORDER BY month`, [currentYear]
  );

  const [monthlyExpenses] = await pool.query(
    `SELECT LPAD(MONTH(date), 2, '0') as month, SUM(amount) as total
       FROM expense_ledger WHERE status = 'Active' AND YEAR(date) = ?
       GROUP BY month ORDER BY month`, [currentYear]
  );

  const [recentIncome] = await pool.query(
    `SELECT 'Income' as type, amount, date,
       (CASE WHEN payer_type = 'Member' THEN (SELECT full_name FROM members WHERE id = member_id) ELSE guest_name END) as name
       FROM income_ledger WHERE status = 'Active' ORDER BY date DESC, id DESC LIMIT 5`
  );

  const [recentExpenses] = await pool.query(
    `SELECT 'Expense' as type, amount, date,
       (CASE WHEN recipient_type = 'Member' THEN (SELECT full_name FROM members WHERE id = member_id) ELSE vendor_name END) as name
       FROM expense_ledger WHERE status = 'Active' ORDER BY date DESC, id DESC LIMIT 5`
  );

  // "Attention needed" card: what the treasurer should chase this week
  const [overdue] = await pool.query("SELECT COUNT(*) as count FROM loans WHERE status = 'Overdue'");
  const [fdSoon] = await pool.query(
    "SELECT COUNT(*) as count FROM fixed_deposits WHERE status = 'Active' AND maturity_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)"
  );
  let membersWithoutFee = null;
  if (!(await isMigrationMode(pool))) {
    const [rows] = await pool.query(
      `SELECT COUNT(*) as count FROM members m
         WHERE (m.is_active = 1 OR m.is_active IS NULL)
           AND NOT EXISTS (
             SELECT 1 FROM income_ledger il
             JOIN income_types it ON it.id = il.income_type_id
             WHERE il.member_id = m.id AND il.status = 'Active' AND it.code = 'membership_fee'
           )`
    );
    membersWithoutFee = Number(rows[0].count);
  }

  const recentActivity = [...recentIncome, ...recentExpenses]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 5);

  return {
    totalMembers: Number(membersCount[0].count) || 0,
    totalLiquid: Number(walletsBal[0].total) || 0,
    totalFDs: Number(fdBal[0].total) || 0,
    totalLoansOwed: Number(loansBal[0].total) || 0,
    activeLoansCount: Number(loansBal[0].count) || 0,
    attention: {
      overdueLoans: Number(overdue[0].count) || 0,
      fdsMaturingSoon: Number(fdSoon[0].count) || 0,
      membersWithoutFee
    },
    chartData: {
      income: monthlyIncome.map(r => ({ month: r.month, total: Number(r.total) })),
      expenses: monthlyExpenses.map(r => ({ month: r.month, total: Number(r.total) }))
    },
    recentActivity: recentActivity.map(r => ({ ...r, amount: Number(r.amount) }))
  };
}

module.exports = { summarize, monthlyReport, annualReport, arrearsReport, dashboardStats };
