/**
 * Kiểm thử tích hợp chức năng quản trị viên:
 * thống kê hệ thống, danh sách tài khoản, khoá / mở khoá tài khoản, thêm cán bộ.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setupIntegration, login, ACCOUNTS, SEED_PASSWORD } = require('./helpers');

let ctx;
let admin;

before(async () => {
  ctx = await setupIntegration();
  admin = await login(ctx.api, ACCOUNTS.admin);
});
after(async () => { await ctx?.teardown(); });

describe('Thống kê và danh sách tài khoản', () => {
  test('thống kê hệ thống đếm đúng tài khoản theo vai trò và dữ liệu nghiệp vụ', async () => {
    const res = await ctx.api('GET', '/api/admin/stats?days=7', { token: admin });
    assert.equal(res.status, 200);
    assert.equal(res.body.rangeDays, 7);
    assert.equal(res.body.users.byRole.ADMIN.total, 1);
    assert.equal(res.body.users.byRole.OFFICER.total, 1);
    assert.equal(res.body.users.byRole.CITIZEN.total, 3);
    assert.equal(res.body.users.byRole.CITIZEN.neverChangedPassword, 3);
    // Số liệu nghiệp vụ thuộc trang báo cáo của công an, không lặp lại ở trang quản trị
    assert.equal(res.body.system, undefined);
    assert.deepEqual(Object.keys(res.body.adminActions).sort(), ['CREATE_OFFICER', 'LOCK_USER', 'UNLOCK_USER']);
    assert.equal(res.body.logins.byDay.length, 7);
    assert.ok(res.body.logins.success >= 1);
  });

  test('thống kê theo khoảng ngày tùy chọn từ ngày – đến ngày', async () => {
    const res = await ctx.api('GET', '/api/admin/stats?from=2026-01-01&to=2026-01-10', { token: admin });
    assert.equal(res.status, 200);
    assert.equal(res.body.rangeDays, 10);
    assert.equal(res.body.rangeFrom, '2026-01-01');
    assert.equal(res.body.rangeTo, '2026-01-10');
    assert.equal(res.body.logins.byDay.length, 10);
    assert.equal(res.body.logins.byDay[0].date, '2026-01-01');
  });

  test('khoảng ngày không hợp lệ bị từ chối', async () => {
    const reversed = await ctx.api('GET', '/api/admin/stats?from=2026-02-10&to=2026-02-01', { token: admin });
    const missing = await ctx.api('GET', '/api/admin/stats?from=2026-02-10', { token: admin });
    const tooLong = await ctx.api('GET', '/api/admin/stats?from=2024-01-01&to=2026-01-01', { token: admin });
    assert.equal(reversed.status, 400);
    assert.equal(missing.status, 400);
    assert.equal(tooLong.status, 400);
  });

  test('tham số days ngoài khoảng 7–365 bị giới hạn', async () => {
    const small = await ctx.api('GET', '/api/admin/stats?days=1', { token: admin });
    const large = await ctx.api('GET', '/api/admin/stats?days=9999', { token: admin });
    assert.equal(small.body.rangeDays, 7);
    assert.equal(large.body.rangeDays, 365);
  });

  test('danh sách tài khoản gồm đủ 5 tài khoản mẫu', async () => {
    const res = await ctx.api('GET', '/api/admin/users', { token: admin });
    assert.equal(res.status, 200);
    assert.equal(res.body.users.length, 5);
  });
});

describe('Khoá và mở khoá tài khoản', () => {
  test('trạng thái không hợp lệ trả 400', async () => {
    const res = await ctx.api('PATCH', '/api/admin/users/user-citizen-002/status', { token: admin, body: { status: 'XOA' } });
    assert.equal(res.status, 400);
  });

  test('quản trị viên không thể tự khoá chính mình', async () => {
    const res = await ctx.api('PATCH', '/api/admin/users/user-admin-001/status', { token: admin, body: { status: 'SUSPENDED', reason: 'thử' } });
    assert.equal(res.status, 400);
  });

  test('khoá tài khoản bắt buộc có lý do', async () => {
    const res = await ctx.api('PATCH', '/api/admin/users/user-citizen-002/status', { token: admin, body: { status: 'SUSPENDED' } });
    assert.equal(res.status, 400);
  });

  test('khoá tài khoản: token đang dùng mất hiệu lực, không đăng nhập lại được, có nhật ký', async () => {
    const citizenToken = await login(ctx.api, ACCOUNTS.citizen2);
    assert.equal((await ctx.api('GET', '/api/citizen/dashboard', { token: citizenToken })).status, 200);

    const res = await ctx.api('PATCH', '/api/admin/users/user-citizen-002/status', {
      token: admin,
      body: { status: 'SUSPENDED', reason: 'Nghi ngờ bị chiếm tài khoản' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.status, 'SUSPENDED');

    const blocked = await ctx.api('GET', '/api/citizen/dashboard', { token: citizenToken });
    assert.equal(blocked.status, 401);
    assert.match(blocked.body.message, /bị khóa/);

    const relogin = await ctx.api('POST', '/api/auth/login', { body: { username: ACCOUNTS.citizen2, password: SEED_PASSWORD } });
    assert.equal(relogin.status, 403);

    const open = await ctx.db('login_history').where({ user_id: 'user-citizen-002', status: 'SUCCESS' }).whereNull('logged_out_at');
    assert.equal(open.length, 0, 'mọi phiên đang mở phải bị đóng');
    const log = await ctx.db('audit_logs').where({ action: 'LOCK_USER', target_id: 'user-citizen-002' }).first();
    assert.ok(log);
  });

  test('khoá lại tài khoản đã khoá trả 400', async () => {
    const res = await ctx.api('PATCH', '/api/admin/users/user-citizen-002/status', { token: admin, body: { status: 'SUSPENDED', reason: 'lần hai' } });
    assert.equal(res.status, 400);
  });

  test('mở khoá: công dân đăng nhập lại được', async () => {
    const res = await ctx.api('PATCH', '/api/admin/users/user-citizen-002/status', { token: admin, body: { status: 'ACTIVE' } });
    assert.equal(res.status, 200);
    const relogin = await ctx.api('POST', '/api/auth/login', { body: { username: ACCOUNTS.citizen2, password: SEED_PASSWORD } });
    assert.equal(relogin.status, 200);
  });
});

describe('Thêm cán bộ', () => {
  const OFFICER = {
    fullName: 'Lê Văn Kiểm Thử',
    nationalId: '048090000777',
    phone: '0905123123',
    email: 'canbo.kiemthu@example.com',
    badgeNumber: 'ca-77777',
  };

  test('kiểm tra định dạng CCCD, email và số điện thoại', async () => {
    const cases = [
      { ...OFFICER, nationalId: '12345' },
      { ...OFFICER, email: 'khong-phai-email' },
      { ...OFFICER, phone: '12345' },
      { ...OFFICER, badgeNumber: '' },
    ];
    for (const body of cases) {
      const res = await ctx.api('POST', '/api/admin/officers', { token: admin, body });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
  });

  test('số hiệu công an đã tồn tại trả 409', async () => {
    const res = await ctx.api('POST', '/api/admin/officers', { token: admin, body: { ...OFFICER, badgeNumber: 'CA-12345' } });
    assert.equal(res.status, 409);
  });

  test('thêm cán bộ hợp lệ: vai trò OFFICER, số hiệu viết hoa, đăng nhập được', async () => {
    const res = await ctx.api('POST', '/api/admin/officers', { token: admin, body: OFFICER });
    assert.equal(res.status, 201);
    const row = await ctx.db('users').where('national_id', OFFICER.nationalId).first();
    assert.equal(row.role, 'OFFICER');
    assert.equal(row.badge_number, 'CA-77777');

    const loginRes = await ctx.api('POST', '/api/auth/login', { body: { username: OFFICER.nationalId, password: SEED_PASSWORD } });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.user.role, 'OFFICER');
  });
});
