// Thống kê hệ thống cho quản trị viên (GET /api/admin/stats)
const db = require('../../db/knex');
const { DAY_MS, toIsoOrNull, isSessionActive, localDayKey, monthKey, resolveRange } = require('./helpers');

exports.getStats = async (req, res) => {
  try {
    const range = resolveRange(req.query);
    if (range.error) return res.status(400).json({ message: range.error });
    const { since, until, days } = range;
    const inRange = (value) => {
      const t = new Date(value).getTime();
      return t >= since.getTime() && t < until.getTime();
    };

    const users = await db('users').select('id', 'role', 'status', 'created_at', 'must_change_password');
    const loginRows = await db('login_history')
      .where('logged_in_at', '>=', since)
      .where('logged_in_at', '<', until)
      .select('user_id', 'status', 'failure_reason', 'logged_in_at');
    const latestSessions = await db('login_history as lh')
      .join(
        db('login_history').where('status', 'SUCCESS').groupBy('user_id')
          .select('user_id').max({ max_id: 'id' }).as('latest'),
        'latest.max_id',
        'lh.id'
      )
      .select('lh.user_id', 'lh.logged_in_at', 'lh.logged_out_at');

    // Số liệu nghiệp vụ (vi phạm, biên lai, tiền phạt) thuộc trang báo cáo của công an;
    // quản trị viên chỉ theo dõi tài khoản, đăng nhập, thao tác quản trị và năng suất cán bộ.
    const actionRows = await db('audit_logs')
      .where('target_table', 'users')
      .where('created_at', '>=', since)
      .where('created_at', '<', until)
      .groupBy('action')
      .select('action')
      .count({ total: 'id' });

    // Năng suất cán bộ: số hồ sơ vi phạm đã xác minh (kể cả bác bỏ) trong kỳ
    const officerWork = await db('violations as v')
      .join('users as u', 'u.id', 'v.verified_by')
      .whereNotNull('v.verified_by')
      .where('v.verified_at', '>=', since)
      .where('v.verified_at', '<', until)
      .groupBy('u.id', 'u.full_name', 'u.badge_number')
      .select('u.id', 'u.full_name', 'u.badge_number')
      .count({ total: 'v.id' })
      .select(db.raw("SUM(CASE WHEN v.status = 'REJECTED' THEN 1 ELSE 0 END) as rejected"))
      .orderBy('total', 'desc')
      .limit(10);

    const roleOf = new Map(users.map((u) => [u.id, u.role]));
    const byRole = {};
    for (const role of ['ADMIN', 'OFFICER', 'CITIZEN']) {
      const list = users.filter((u) => u.role === role);
      byRole[role] = {
        total: list.length,
        active: list.filter((u) => u.status === 'ACTIVE').length,
        locked: list.filter((u) => u.status !== 'ACTIVE').length,
        neverChangedPassword: list.filter((u) => u.must_change_password).length,
        newInRange: list.filter((u) => u.created_at && inRange(u.created_at)).length,
      };
    }

    const adminActions = { LOCK_USER: 0, UNLOCK_USER: 0, CREATE_OFFICER: 0 };
    for (const row of actionRows) adminActions[row.action] = Number(row.total);

    const online = { OFFICER: 0, CITIZEN: 0, ADMIN: 0 };
    for (const s of latestSessions) {
      const role = roleOf.get(s.user_id);
      if (role && isSessionActive(s)) online[role] += 1;
    }

    // Lượt đăng nhập theo ngày trong kỳ (đủ mọi ngày, kể cả ngày không có lượt nào)
    const loginsByDay = new Map();
    for (let i = 0; i < days; i += 1) {
      loginsByDay.set(localDayKey(since.getTime() + i * DAY_MS), { success: 0, failed: 0 });
    }
    const failureReasons = {};
    const activeUsers = new Set();
    for (const row of loginRows) {
      const bucket = loginsByDay.get(localDayKey(row.logged_in_at));
      if (row.status === 'SUCCESS') {
        activeUsers.add(row.user_id);
        if (bucket) bucket.success += 1;
      } else {
        if (bucket) bucket.failed += 1;
        const reason = row.failure_reason || 'OTHER';
        failureReasons[reason] = (failureReasons[reason] || 0) + 1;
      }
    }

    // Tài khoản mới theo tháng (12 tháng gần nhất)
    const registrations = [];
    const nowDate = new Date();
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(nowDate.getFullYear(), nowDate.getMonth() - i, 1);
      registrations.push({ month: monthKey(d), CITIZEN: 0, OFFICER: 0 });
    }
    const regIndex = new Map(registrations.map((r) => [r.month, r]));
    for (const u of users) {
      if (!u.created_at) continue;
      const bucket = regIndex.get(monthKey(u.created_at));
      if (bucket && (u.role === 'CITIZEN' || u.role === 'OFFICER')) bucket[u.role] += 1;
    }

    const recentActions = await db('audit_logs as a')
      .leftJoin('users as actor', 'actor.id', 'a.user_id')
      .leftJoin('users as target', 'target.id', 'a.target_id')
      .where('a.target_table', 'users')
      .where('a.created_at', '>=', since)
      .where('a.created_at', '<', until)
      .orderBy('a.created_at', 'desc')
      .limit(10)
      .select('a.id', 'a.action', 'a.created_at', 'a.new_data',
        'actor.full_name as actor_name', 'target.full_name as target_name', 'target.role as target_role');

    return res.json({
      rangeDays: days,
      rangeFrom: localDayKey(since),
      rangeTo: localDayKey(until.getTime() - 1),
      users: { byRole, online, activeInRange: activeUsers.size },
      adminActions,
      logins: {
        success: loginRows.filter((r) => r.status === 'SUCCESS').length,
        failed: loginRows.filter((r) => r.status === 'FAILED').length,
        failureReasons,
        byDay: [...loginsByDay.entries()].map(([date, v]) => ({ date, ...v })),
      },
      registrations,
      officerWork: officerWork.map((o) => ({
        id: o.id,
        fullName: o.full_name,
        badgeNumber: o.badge_number,
        total: Number(o.total),
        rejected: Number(o.rejected ?? 0),
      })),
      recentActions: recentActions.map((a) => {
        let detail = a.new_data;
        if (typeof detail === 'string') {
          try { detail = JSON.parse(detail); } catch { detail = null; }
        }
        return {
          id: a.id,
          action: a.action,
          createdAt: toIsoOrNull(a.created_at),
          actorName: a.actor_name ?? null,
          targetName: a.target_name ?? null,
          targetRole: a.target_role ?? null,
          reason: detail?.reason ?? null,
        };
      }),
    });
  } catch (error) {
    console.error('Admin stats error:', error);
    return res.status(500).json({ message: 'Không thể tải thống kê hệ thống.' });
  }
};

// ============ QUẢN LÝ NGƯỜI DÙNG ============
