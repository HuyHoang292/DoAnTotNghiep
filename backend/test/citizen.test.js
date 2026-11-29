/**
 * Kiểm thử tích hợp cổng công dân: tra cứu vi phạm / biên lai của chính mình,
 * thông báo vi phạm, giấy phép lái xe và xác nhận thông tin phương tiện.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setupIntegration, login, ACCOUNTS } = require('./helpers');

let ctx;
let citizen1;
let citizen2;
let citizen3;
let officer;

before(async () => {
  ctx = await setupIntegration();
  [citizen1, citizen2, citizen3, officer] = await Promise.all([
    login(ctx.api, ACCOUNTS.citizen1),
    login(ctx.api, ACCOUNTS.citizen2),
    login(ctx.api, ACCOUNTS.citizen3),
    login(ctx.api, ACCOUNTS.officer),
  ]);
});
after(async () => { await ctx?.teardown(); });

describe('Trang chủ công dân', () => {
  test('chỉ thấy phương tiện, vi phạm và biên lai của chính mình', async () => {
    const res = await ctx.api('GET', '/api/citizen/dashboard', { token: citizen1 });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.vehicles.map((v) => v.id).sort(), ['vehicle-001', 'vehicle-002']);
    assert.ok(res.body.violations.every((v) => ['vehicle-001', 'vehicle-002'].includes(v.vehicleId)));
    assert.ok(res.body.invoices.length > 0);
  });

  test('vi phạm AI chưa được cán bộ duyệt và vi phạm bị từ chối không hiển thị', async () => {
    const res = await ctx.api('GET', '/api/citizen/dashboard', { token: citizen1 });
    const ids = res.body.violations.map((v) => v.id);
    assert.ok(!ids.includes('violation-001'), 'violation-001 đang AI_PENDING');
    assert.ok(!ids.includes('violation-004'), 'violation-004 đang AI_PENDING');
    assert.ok(res.body.violations.every((v) => !['AI_PENDING', 'REJECTED'].includes(v.status)));
  });

  test('biên lai quá hạn nộp được trả về trạng thái OVERDUE', async () => {
    const res = await ctx.api('GET', '/api/citizen/dashboard', { token: citizen1 });
    const overdue = res.body.invoices.find((i) => i.violationId === 'violation-008');
    assert.equal(overdue.status, 'OVERDUE');
  });
});

describe('Thông báo vi phạm', () => {
  test('ban đầu chưa có thông báo', async () => {
    const res = await ctx.api('GET', '/api/citizen/notifications', { token: citizen1 });
    assert.equal(res.status, 200);
    assert.equal(res.body.unreadCount, 0);
  });

  test('sau khi cán bộ duyệt vi phạm, công dân thấy vi phạm và nhận thông báo chưa đọc', async () => {
    const verify = await ctx.api('POST', '/api/officer/violations/violation-001/verify', { token: officer, body: {} });
    assert.equal(verify.status, 200);
    await ctx.api('POST', '/api/officer/violations/violation-004/verify', { token: officer, body: {} });

    const res = await ctx.api('GET', '/api/citizen/notifications', { token: citizen1 });
    assert.equal(res.body.unreadCount, 2);
    const n = res.body.notifications.find((x) => x.violationId === 'violation-001');
    assert.match(n.message, /75G1-076\.82/);
    assert.equal(n.isRead, false);

    const dashboard = await ctx.api('GET', '/api/citizen/dashboard', { token: citizen1 });
    assert.ok(dashboard.body.violations.some((v) => v.id === 'violation-001'));
  });

  test('công dân khác không nhận thông báo của người khác', async () => {
    const res = await ctx.api('GET', '/api/citizen/notifications', { token: citizen2 });
    assert.equal(res.body.notifications.length, 0);
  });

  test('đánh dấu đã đọc một thông báo, rồi đánh dấu tất cả', async () => {
    const list = await ctx.api('GET', '/api/citizen/notifications', { token: citizen1 });
    const first = list.body.notifications[0];

    const other = await ctx.api('POST', `/api/citizen/notifications/${first.id}/read`, { token: citizen2 });
    assert.equal(other.body.updated, 0, 'không được đánh dấu thông báo của người khác');

    const one = await ctx.api('POST', `/api/citizen/notifications/${first.id}/read`, { token: citizen1 });
    assert.equal(one.body.updated, 1);
    const all = await ctx.api('POST', '/api/citizen/notifications/read-all', { token: citizen1 });
    assert.equal(all.body.updated, 1);

    const after = await ctx.api('GET', '/api/citizen/notifications', { token: citizen1 });
    assert.equal(after.body.unreadCount, 0);
  });
});

describe('Giấy phép lái xe', () => {
  test('GPLX hết hạn trả EXPIRED, GPLX bị tước giữ SUSPENDED', async () => {
    const res = await ctx.api('GET', '/api/citizen/driver-licenses', { token: citizen3 });
    assert.equal(res.status, 200);
    const byClass = Object.fromEntries(res.body.licenses.map((l) => [l.licenseClass, l.status]));
    assert.deepEqual(byClass, { B2: 'EXPIRED', A1: 'SUSPENDED' });
  });
});

describe('Xác nhận thông tin phương tiện', () => {
  test('không thao tác được trên phương tiện của người khác (404)', async () => {
    const res = await ctx.api('POST', '/api/citizen/vehicles/vehicle-001/approve', { token: citizen2 });
    assert.equal(res.status, 404);
  });

  test('yêu cầu chỉnh sửa và từ chối bắt buộc nhập nội dung', async () => {
    const revision = await ctx.api('POST', '/api/citizen/vehicles/vehicle-003/request-revision', { token: citizen2, body: { feedback: '' } });
    assert.equal(revision.status, 400);
    const reject = await ctx.api('POST', '/api/citizen/vehicles/vehicle-003/reject', { token: citizen2, body: {} });
    assert.equal(reject.status, 400);
  });

  test('yêu cầu chỉnh sửa lưu nội dung phản hồi', async () => {
    const res = await ctx.api('POST', '/api/citizen/vehicles/vehicle-003/request-revision', {
      token: citizen2, body: { feedback: 'Sai màu xe, xe màu đỏ' },
    });
    assert.equal(res.status, 200);
    const row = await ctx.db('vehicles').where('id', 'vehicle-003').first();
    assert.equal(row.verification_status, 'REVISION_REQUESTED');
    assert.equal(row.citizen_feedback, 'Sai màu xe, xe màu đỏ');
  });

  test('xác nhận phương tiện: chuyển APPROVED, có lịch sử, không xác nhận lại được', async () => {
    const res = await ctx.api('POST', '/api/citizen/vehicles/vehicle-001/approve', { token: citizen1 });
    assert.equal(res.status, 200);
    const row = await ctx.db('vehicles').where('id', 'vehicle-001').first();
    assert.equal(row.verification_status, 'APPROVED');
    const history = await ctx.db('vehicle_verification_history').where('vehicle_id', 'vehicle-001');
    assert.ok(history.length >= 1);

    const again = await ctx.api('POST', '/api/citizen/vehicles/vehicle-001/approve', { token: citizen1 });
    assert.equal(again.status, 400);
    const reject = await ctx.api('POST', '/api/citizen/vehicles/vehicle-001/reject', { token: citizen1, body: { feedback: 'thử' } });
    assert.equal(reject.status, 400);
  });
});
