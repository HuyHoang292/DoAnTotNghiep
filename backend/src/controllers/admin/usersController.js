// Danh sách tài khoản, lịch sử đăng nhập, khoá / mở khoá tài khoản
const db = require('../../db/knex');
const { mapOwner } = require('../../utils/mappers');
const { now } = require('../officer/helpers');
const { DAY_MS, toIsoOrNull, isSessionActive, getClientIp, mapLoginHistory } = require('./helpers');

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
