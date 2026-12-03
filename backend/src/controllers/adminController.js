const bcrypt = require('bcryptjs');
const db = require('../db/knex');
const { mapOwner } = require('../utils/mappers');
const { now, dupMessage, isDup, isDupPrimary } = require('./officer/helpers');

const DEFAULT_OFFICER_PASSWORD = '123456';
const OFFICER_ID_PREFIX = 'user-officer-';
// Token JWT hết hạn sau 1 ngày → phiên chưa đăng xuất và còn trong 24h coi là đang đăng nhập
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function toIsoOrNull(value) {
  return value ? new Date(value).toISOString() : null;
}

function isSessionActive(row) {
  return Boolean(
    row?.logged_in_at &&
    !row.logged_out_at &&
    Date.now() - new Date(row.logged_in_at).getTime() < SESSION_TTL_MS
  );
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) || req.ip || '';
  return ip.replace(/^::ffff:/, '').slice(0, 45) || null;
}

function mapLoginHistory(row) {
  return {
    id: row.id,
    status: row.status,
    failureReason: row.failure_reason ?? null,
    ipAddress: row.ip_address ?? null,
    userAgent: row.user_agent ?? null,
    loggedInAt: toIsoOrNull(row.logged_in_at),
    loggedOutAt: toIsoOrNull(row.logged_out_at),
    isActive: row.status === 'SUCCESS' && isSessionActive(row),
  };
}

function localDayKey(value) {
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function monthKey(value) {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function nextOfficerId(trx = db) {
  const row = await trx('users')
    .whereRaw('id REGEXP ?', [`^${OFFICER_ID_PREFIX}[0-9]+$`])
    .max({ last: trx.raw('CAST(SUBSTRING(id, ?) AS UNSIGNED)', [OFFICER_ID_PREFIX.length + 1]) })
    .first();
  const next = Number(row?.last || 0) + 1;
  return `${OFFICER_ID_PREFIX}${String(next).padStart(3, '0')}`;
}

// ============ THỐNG KÊ HỆ THỐNG ============

// "YYYY-MM-DD" → Date 00:00 giờ địa phương, sai định dạng → null
function parseLocalDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

const MAX_RANGE_DAYS = 366;

/**
 * Kỳ thống kê: ưu tiên khoảng tùy chọn ?from=YYYY-MM-DD&to=YYYY-MM-DD,
 * nếu không có thì dùng ?days=N (7–365) tính đến hôm nay.
 */
function resolveRange(query) {
  const from = parseLocalDate(query.from);
  const to = parseLocalDate(query.to);
  if (from || to) {
    if (!from || !to) return { error: 'Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc.' };
    if (from > to) return { error: 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.' };
    const days = Math.round((to - from) / DAY_MS) + 1;
    if (days > MAX_RANGE_DAYS) return { error: `Khoảng thống kê tối đa ${MAX_RANGE_DAYS} ngày.` };
    const until = new Date(to);
    until.setDate(until.getDate() + 1);
    return { since: from, until, days };
  }
  const days = Math.min(Math.max(Number(query.days) || 30, 7), 365);
  const since = new Date(Date.now() - (days - 1) * DAY_MS);
  since.setHours(0, 0, 0, 0);
  const until = new Date(since);
  until.setDate(until.getDate() + days);
  return { since, until, days };
}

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

exports.listUsers = async (req, res) => {
  try {
    const role = String(req.query.role || '').toUpperCase();
    const query = db('users').orderBy('created_at', 'desc');
    if (['ADMIN', 'OFFICER', 'CITIZEN'].includes(role)) query.where('role', role);
    const users = await query;

    const stats = await db('login_history')
      .where('status', 'SUCCESS')
      .groupBy('user_id')
      .select('user_id')
      .max({ last_login_at: 'logged_in_at' })
      .count({ login_count: 'id' });
    const latestSessions = await db('login_history as lh')
      .join(
        db('login_history').where('status', 'SUCCESS').groupBy('user_id')
          .select('user_id').max({ max_id: 'id' }).as('latest'),
        'latest.max_id',
        'lh.id'
      )
      .select('lh.user_id', 'lh.logged_in_at', 'lh.logged_out_at');
    const failed = await db('login_history')
      .where('status', 'FAILED')
      .where('logged_in_at', '>=', new Date(Date.now() - 7 * DAY_MS))
      .groupBy('user_id')
      .select('user_id')
      .count({ total: 'id' });
    // Lần khóa gần nhất (lý do) của từng tài khoản
    const lockLogs = await db('audit_logs')
      .where({ target_table: 'users', action: 'LOCK_USER' })
      .orderBy('created_at', 'desc')
      .select('target_id', 'new_data', 'created_at');

    const statsByUser = new Map(stats.map((row) => [row.user_id, row]));
    const sessionByUser = new Map(latestSessions.map((row) => [row.user_id, row]));
    const failedByUser = new Map(failed.map((row) => [row.user_id, Number(row.total)]));
    const lockByUser = new Map();
    for (const log of lockLogs) {
      if (lockByUser.has(log.target_id)) continue;
      let data = log.new_data;
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch { data = null; }
      }
      lockByUser.set(log.target_id, { reason: data?.reason ?? null, at: toIsoOrNull(log.created_at) });
    }

    return res.json({
      users: users.map((user) => {
        const stat = statsByUser.get(user.id);
        const lock = user.status !== 'ACTIVE' ? lockByUser.get(user.id) : null;
        return {
          ...mapOwner(user),
          badgeNumber: user.badge_number ?? null,
          mustChangePassword: Boolean(user.must_change_password),
          lastLoginAt: toIsoOrNull(stat?.last_login_at),
          loginCount: Number(stat?.login_count ?? 0),
          failedLogins7d: failedByUser.get(user.id) ?? 0,
          isOnline: isSessionActive(sessionByUser.get(user.id)),
          lockReason: lock?.reason ?? null,
          lockedAt: lock?.at ?? null,
        };
      }),
    });
  } catch (error) {
    console.error('Admin list users error:', error);
    return res.status(500).json({ message: 'Không thể tải danh sách người dùng.' });
  }
};

exports.getUserLoginHistory = async (req, res) => {
  try {
    const user = await db('users').where('id', req.params.id).first();
    if (!user) return res.status(404).json({ message: 'Không tìm thấy người dùng.' });

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const rows = await db('login_history')
      .where('user_id', user.id)
      .orderBy('logged_in_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit);
    return res.json({ history: rows.map(mapLoginHistory) });
  } catch (error) {
    console.error('Admin login history error:', error);
    return res.status(500).json({ message: 'Không thể tải lịch sử đăng nhập.' });
  }
};

exports.createOfficer = async (req, res) => {
  try {
    const fullName = String(req.body?.fullName || '').trim();
    const nationalId = String(req.body?.nationalId || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const badgeNumber = String(req.body?.badgeNumber || '').trim().toUpperCase();
    const gender = String(req.body?.gender || 'MALE').trim().toUpperCase();
    const dateOfBirth = String(req.body?.dateOfBirth || '').trim();
    const address = String(req.body?.address || '').trim();
    const ward = String(req.body?.ward || '').trim();
    const city = String(req.body?.city || '').trim();
    const province = String(req.body?.province || '').trim();

    if (!fullName || !nationalId || !phone || !email || !badgeNumber) {
      return res.status(400).json({ message: 'Vui lòng nhập họ tên, CCCD, email, số điện thoại và số hiệu công an.' });
    }
    if (!/^\d{12}$/.test(nationalId)) {
      return res.status(400).json({ message: 'Số CCCD phải gồm đúng 12 chữ số.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Email không hợp lệ.' });
    }
    if (!/^0\d{9}$/.test(phone)) {
      return res.status(400).json({ message: 'Số điện thoại phải gồm 10 chữ số và bắt đầu bằng 0.' });
    }

    const existingEmail = await db('users').where('email', email).first();
    if (existingEmail) {
      return res.status(409).json({ message: 'Email đã được sử dụng bởi tài khoản khác.' });
    }
    const existingBadge = await db('users').where('badge_number', badgeNumber).first();
    if (existingBadge) {
      return res.status(409).json({ message: 'Số hiệu công an đã tồn tại.' });
    }

    const passwordHash = await bcrypt.hash(DEFAULT_OFFICER_PASSWORD, 10);
    const officerRow = {
      full_name: fullName,
      national_id: nationalId,
      email,
      phone,
      date_of_birth: dateOfBirth || null,
      gender: gender || null,
      address: address || null,
      ward: ward || null,
      city: city || null,
      province: province || null,
      password_hash: passwordHash,
      role: 'OFFICER',
      status: 'ACTIVE',
      badge_number: badgeNumber,
      must_change_password: true,
      password_changed: false,
      created_by: req.user?.id || null,
      created_at: now(),
      updated_at: now(),
    };

    // Mã cán bộ dạng user-officer-???; tạo đồng thời có thể trùng mã thì lấy mã kế tiếp
    let id;
    for (let attempt = 0; ; attempt += 1) {
      id = await nextOfficerId();
      try {
        await db('users').insert({ id, ...officerRow });
        break;
      } catch (error) {
        if (!isDupPrimary(error) || attempt >= 4) throw error;
      }
    }

    await db('audit_logs').insert({
      user_id: req.user.id,
      action: 'CREATE_OFFICER',
      target_table: 'users',
      target_id: id,
      new_data: JSON.stringify({ badgeNumber, email }),
      ip_address: getClientIp(req),
    });

    const created = await db('users').where('id', id).first();
    return res.status(201).json({
      user: { ...mapOwner(created), badgeNumber: created.badge_number },
      temporaryPassword: DEFAULT_OFFICER_PASSWORD,
      message: `Đã tạo tài khoản công an ${fullName}. Mật khẩu tạm thời: ${DEFAULT_OFFICER_PASSWORD}`,
    });
  } catch (error) {
    console.error('Admin create officer error:', error);
    if (isDup(error)) {
      return res.status(409).json({ message: dupMessage(error, 'Thông tin cán bộ bị trùng.') });
    }
    return res.status(500).json({ message: 'Không thể tạo tài khoản công an.' });
  }
};

exports.updateUserStatus = async (req, res) => {
  try {
    const status = String(req.body?.status || '').toUpperCase();
    const reason = String(req.body?.reason || '').trim().slice(0, 255);
    if (!['ACTIVE', 'SUSPENDED'].includes(status)) {
      return res.status(400).json({ message: 'Trạng thái không hợp lệ.' });
    }

    const user = await db('users').where('id', req.params.id).first();
    if (!user) return res.status(404).json({ message: 'Không tìm thấy người dùng.' });
    if (user.id === req.user.id) {
      return res.status(400).json({ message: 'Không thể tự khóa tài khoản của chính mình.' });
    }
    if (user.role === 'ADMIN') {
      return res.status(403).json({ message: 'Không thể thay đổi trạng thái tài khoản quản trị viên.' });
    }
    if (status === 'SUSPENDED' && !reason) {
      return res.status(400).json({ message: 'Vui lòng nhập lý do khóa tài khoản.' });
    }
    if (user.status === status) {
      return res.status(400).json({
        message: status === 'ACTIVE' ? 'Tài khoản đang hoạt động.' : 'Tài khoản đã bị khóa trước đó.',
      });
    }

    await db.transaction(async (trx) => {
      await trx('users').where('id', user.id).update({ status, updated_at: now() });
      if (status === 'SUSPENDED') {
        // Đóng mọi phiên đang mở để người dùng bị đăng xuất ngay
        await trx('login_history')
          .where({ user_id: user.id, status: 'SUCCESS' })
          .whereNull('logged_out_at')
          .update({ logged_out_at: new Date() });
      }
      await trx('audit_logs').insert({
        user_id: req.user.id,
        action: status === 'SUSPENDED' ? 'LOCK_USER' : 'UNLOCK_USER',
        target_table: 'users',
        target_id: user.id,
        old_data: JSON.stringify({ status: user.status }),
        new_data: JSON.stringify({ status, reason: reason || null }),
        ip_address: getClientIp(req),
      });
    });

    const updated = await db('users').where('id', user.id).first();
    return res.json({
      user: { ...mapOwner(updated), badgeNumber: updated.badge_number },
      message: status === 'SUSPENDED'
        ? `Đã khóa tài khoản ${updated.full_name}.`
        : `Đã mở khóa tài khoản ${updated.full_name}.`,
    });
  } catch (error) {
    console.error('Admin update status error:', error);
    return res.status(500).json({ message: 'Không thể cập nhật trạng thái tài khoản.' });
  }
};
