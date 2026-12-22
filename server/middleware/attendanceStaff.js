const { getPool } = require('../db');
const { isAppAttendanceEnabled } = require('../lib/attendance');
const { officerContext } = require('../lib/permissions');

// Gate for the member app's attendance-staff routes. Runs after
// memberAuthMiddleware. The permission is read from the database on every
// call and deliberately never put in the member's token: when the office
// removes it, the very next request is refused instead of waiting for a
// 15-minute token to lapse (requirements D2).
async function attendancePermission(memberId) {
  const pool = getPool();
  // Attendance staff (members.app_staff_attendance), or a role with the
  // attendance.mark permission while the society's Officer tools are on
  // (docs/OFFICER-ROLES-REQUIREMENTS.md §8.3). officerContext also insists
  // on an active member with app access.
  const ctx = await officerContext(memberId, pool);
  if (!ctx.permissions.has('attendance.mark')) return { allowed: false, code: 'NOT_STAFF' };
  if (!(await isAppAttendanceEnabled(pool))) return { allowed: false, code: 'FEATURE_OFF' };
  return { allowed: true };
}

async function requireAttendanceStaff(req, res, next) {
  try {
    const verdict = await attendancePermission(req.member.id);
    if (verdict.allowed) return next();
    return res.status(403).json({
      error: verdict.code === 'FEATURE_OFF'
        ? 'Attendance marking from the mobile app is switched off for this society'
        : 'You do not have permission to mark attendance',
      code: verdict.code
    });
  } catch (err) { next(err); }
}

module.exports = { requireAttendanceStaff, attendancePermission };
