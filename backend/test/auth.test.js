/**
 * Kiểm thử tích hợp: đăng nhập, lịch sử đăng nhập, thông tin tài khoản,
 * đổi mật khẩu, đăng xuất và phân quyền theo vai trò.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setupIntegration, login, ACCOUNTS, SEED_PASSWORD } = require('./helpers');

let ctx;
before(async () => { ctx = await setupIntegration(); });
after(async () => { await ctx?.teardown(); });

describe('Hệ thống', () => {
  test('GET /health trả về trạng thái OK', async () => {
    const res = await ctx.api('GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'OK');
  });
  test('đường dẫn không tồn tại trả 404', async () => {
    const res = await ctx.api('GET', '/api/khong-ton-tai');
    assert.equal(res.status, 404);
    assert.equal(res.body.message, 'Route not found');
  });
});

describe('Đăng nhập', () => {
  test('thiếu tên đăng nhập hoặc mật khẩu trả 400', async () => {
    const res = await ctx.api('POST', '/api/auth/login', { body: { username: ACCOUNTS.citizen1 } });
    assert.equal(res.status, 400);
  });

  test('tài khoản không tồn tại trả 401', async () => {
    const res = await ctx.api('POST', '/api/auth/login', { body: { username: '999999999999', password: 'x' } });
    assert.equal(res.status, 401);
  });

  test('sai mật khẩu trả 401 và ghi lịch sử FAILED / WRONG_PASSWORD', async () => {
    const res = await ctx.api('POST', '/api/auth/login', { body: { username: ACCOUNTS.citizen3, password: 'sai-mat-khau' } });
    assert.equal(res.status, 401);
    const row = await ctx.db('login_history').where({ user_id: 'user-citizen-003' }).orderBy('id', 'desc').first();
    assert.equal(row.status, 'FAILED');
    assert.equal(row.failure_reason, 'WRONG_PASSWORD');
  });

  test('đăng nhập bằng CCCD thành công, trả token và không lộ mật khẩu băm', async () => {
    const res = await ctx.api('POST', '/api/auth/login', { body: { username: ACCOUNTS.citizen1, password: SEED_PASSWORD } });
    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.role, 'CITIZEN');
    assert.equal(Boolean(res.body.user.mustChangePassword), true); // MySQL trả cờ dạng 1/0
    assert.equal(res.body.user.password_hash, undefined);
    assert.equal(res.body.user.passwordHash, undefined);
  });

  test('đăng nhập bằng số điện thoại và email đều được chấp nhận', async () => {
    for (const username of ['0901111222', 'officer@traffic.gov.vn']) {
      const res = await ctx.api('POST', '/api/auth/login', { body: { username, password: SEED_PASSWORD } });
      assert.equal(res.status, 200, username);
      assert.equal(res.body.user.role, 'OFFICER');
      assert.equal(res.body.user.badgeNumber, 'CA-12345');
    }
  });
});

describe('Thông tin tài khoản và phân quyền', () => {
  test('GET /api/auth/me không có token trả 401', async () => {
    const res = await ctx.api('GET', '/api/auth/me');
    assert.equal(res.status, 401);
  });

  test('GET /api/auth/me với token hợp lệ trả đúng người dùng', async () => {
    const token = await login(ctx.api, ACCOUNTS.admin);
    const res = await ctx.api('GET', '/api/auth/me', { token });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.id, 'user-admin-001');
    assert.equal(res.body.user.role, 'ADMIN');
  });

  test('công dân gọi API của cán bộ và quản trị viên bị chặn 403', async () => {
    const token = await login(ctx.api, ACCOUNTS.citizen2);
    assert.equal((await ctx.api('GET', '/api/officer/dashboard', { token })).status, 403);
    assert.equal((await ctx.api('GET', '/api/admin/stats', { token })).status, 403);
  });

  test('cán bộ gọi API quản trị viên bị chặn 403, quản trị viên dùng được API cán bộ', async () => {
    const officer = await login(ctx.api, ACCOUNTS.officer);
    const admin = await login(ctx.api, ACCOUNTS.admin);
    assert.equal((await ctx.api('GET', '/api/admin/stats', { token: officer })).status, 403);
    assert.equal((await ctx.api('GET', '/api/officer/dashboard', { token: admin })).status, 200);
  });

  test('cán bộ gọi API công dân bị chặn 403', async () => {
    const token = await login(ctx.api, ACCOUNTS.officer);
    assert.equal((await ctx.api('GET', '/api/citizen/dashboard', { token })).status, 403);
  });
});

describe('Đổi mật khẩu và đăng xuất', () => {
  test('mật khẩu mới ngắn hơn 6 ký tự trả 400', async () => {
    const token = await login(ctx.api, ACCOUNTS.citizen3);
    const res = await ctx.api('PATCH', '/api/auth/change-password', { token, body: { oldPassword: SEED_PASSWORD, newPassword: '123' } });
    assert.equal(res.status, 400);
  });

  test('mật khẩu hiện tại sai trả 401', async () => {
    const token = await login(ctx.api, ACCOUNTS.citizen3);
    const res = await ctx.api('PATCH', '/api/auth/change-password', { token, body: { oldPassword: 'sai', newPassword: 'matkhaumoi' } });
    assert.equal(res.status, 401);
  });

  test('đổi mật khẩu thành công: mật khẩu cũ hết hiệu lực, bỏ cờ bắt buộc đổi mật khẩu', async () => {
    const token = await login(ctx.api, ACCOUNTS.citizen3);
    const res = await ctx.api('PATCH', '/api/auth/change-password', { token, body: { oldPassword: SEED_PASSWORD, newPassword: 'matkhaumoi' } });
    assert.equal(res.status, 200);

    const oldLogin = await ctx.api('POST', '/api/auth/login', { body: { username: ACCOUNTS.citizen3, password: SEED_PASSWORD } });
    assert.equal(oldLogin.status, 401);
    const newLogin = await ctx.api('POST', '/api/auth/login', { body: { username: ACCOUNTS.citizen3, password: 'matkhaumoi' } });
    assert.equal(newLogin.status, 200);
    assert.equal(Boolean(newLogin.body.user.mustChangePassword), false);
    assert.equal(Boolean(newLogin.body.user.passwordChanged), true);
  });

  test('đăng xuất ghi thời điểm logged_out_at cho phiên hiện tại', async () => {
    const token = await login(ctx.api, ACCOUNTS.citizen2);
    const res = await ctx.api('POST', '/api/auth/logout', { token });
    assert.equal(res.status, 200);
    const row = await ctx.db('login_history').where({ user_id: 'user-citizen-002', status: 'SUCCESS' }).orderBy('id', 'desc').first();
    assert.ok(row.logged_out_at);
  });
});
