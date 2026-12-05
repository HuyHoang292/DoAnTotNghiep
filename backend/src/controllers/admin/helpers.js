// Hàm dùng chung cho các controller của quản trị viên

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

module.exports = {
  SESSION_TTL_MS,
  DAY_MS,
  toIsoOrNull,
  isSessionActive,
  getClientIp,
  mapLoginHistory,
  localDayKey,
  monthKey,
  parseLocalDate,
  MAX_RANGE_DAYS,
  resolveRange,
};
