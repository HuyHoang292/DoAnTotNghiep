/**
 * Kiểm thử tích hợp nghiệp vụ xử lý vi phạm của cán bộ:
 * danh sách + phân trang, hàng đợi AI, xác minh / từ chối, sửa biển số,
 * ghi nhận vi phạm thủ công, phát hành và huỷ biên lai.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setupIntegration, login, ACCOUNTS } = require('./helpers');

let ctx;
let officer;
const EVIDENCE_URL = 'https://res.cloudinary.com/test-cloud/image/upload/violations/evidence.jpg';

before(async () => {
  ctx = await setupIntegration();
  officer = await login(ctx.api, ACCOUNTS.officer);
});
after(async () => { await ctx?.teardown(); });

describe('Danh sách và hàng đợi vi phạm', () => {
  test('phân trang danh sách vi phạm (13 bản ghi mẫu, 5 bản ghi/trang)', async () => {
    const res = await ctx.api('GET', '/api/officer/violations?page=2&limit=5', { token: officer });
    assert.equal(res.status, 200);
    assert.equal(res.body.violations.length, 5);
    assert.deepEqual(res.body.pagination, { page: 2, limit: 5, total: 13, totalPages: 3 });
  });

  test('lọc theo trạng thái và theo một phần biển số', async () => {
    const byStatus = await ctx.api('GET', '/api/officer/violations?status=AI_PENDING', { token: officer });
    assert.equal(byStatus.body.pagination.total, 4);
    assert.ok(byStatus.body.violations.every((v) => v.status === 'AI_PENDING'));

    const byPlate = await ctx.api('GET', '/api/officer/violations?plate=51A-602', { token: officer });
    assert.ok(byPlate.body.violations.length > 0);
    assert.ok(byPlate.body.violations.every((v) => v.licensePlate === '51A-602.16'));
  });

  test('limit vượt quá 100 bị giới hạn về 100', async () => {
    const res = await ctx.api('GET', '/api/officer/violations?limit=1000', { token: officer });
    assert.equal(res.body.pagination.limit, 100);
  });

  test('hàng đợi AI chỉ gồm vi phạm AI_PENDING do AI phát hiện', async () => {
    const res = await ctx.api('GET', '/api/officer/violations/queue', { token: officer });
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 4);
    assert.ok(res.body.violations.every((v) => v.status === 'AI_PENDING' && v.source === 'AI'));
  });

  test('chi tiết vi phạm kèm mức phạt, chủ xe và lịch sử xử lý; mã không tồn tại trả 404', async () => {
    const res = await ctx.api('GET', '/api/officer/violations/violation-009', { token: officer });
    assert.equal(res.status, 200);
    assert.equal(res.body.violation.ownerName, 'Nguyễn Sỹ Huy Hoàng');
    assert.equal(res.body.violation.fineDefaultAmount, 5000000);
    assert.ok(res.body.invoice);
    assert.ok(res.body.history.some((h) => h.action === 'Phát hành biên lai'));

    const missing = await ctx.api('GET', '/api/officer/violations/khong-ton-tai', { token: officer });
    assert.equal(missing.status, 404);
  });
});

describe('Xác minh và từ chối vi phạm', () => {
  test('xác minh vi phạm AI_PENDING: chuyển OFFICER_VERIFIED và tạo thông báo cho chủ xe', async () => {
    const res = await ctx.api('POST', '/api/officer/violations/violation-001/verify', { token: officer, body: {} });
    assert.equal(res.status, 200);
    assert.equal(res.body.violation.status, 'OFFICER_VERIFIED');
    assert.equal(res.body.violation.verified_by, 'user-officer-001');

    const notification = await ctx.db('notifications').where({ violation_id: 'violation-001' }).first();
    assert.ok(notification, 'phải có thông báo trong ứng dụng');
    assert.equal(notification.user_id, 'user-citizen-001');
    assert.equal(notification.channel, 'APP_PUSH');
    assert.match(notification.title, /Thông báo vi phạm/);
  });

  test('xác minh lại vi phạm đã xử lý trả 400, không tạo thông báo trùng', async () => {
    const res = await ctx.api('POST', '/api/officer/violations/violation-001/verify', { token: officer, body: {} });
    assert.equal(res.status, 400);
    const rows = await ctx.db('notifications').where({ violation_id: 'violation-001' });
    assert.equal(rows.length, 1);
  });

  test('xác minh kèm biển số sửa lại: tự khớp phương tiện theo biển đã chuẩn hoá', async () => {
    const res = await ctx.api('POST', '/api/officer/violations/violation-003/verify', {
      token: officer,
      body: { correctedPlate: '51a 720 78' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.violation.vehicle_id, 'vehicle-004');
    assert.equal(res.body.violation.corrected_plate_text, '51a 720 78');
  });

  test('từ chối không có lý do trả 400', async () => {
    const res = await ctx.api('POST', '/api/officer/violations/violation-002/reject', { token: officer, body: { reason: '   ' } });
    assert.equal(res.status, 400);
  });

  test('từ chối vi phạm có lý do: chuyển REJECTED và lưu lý do', async () => {
    const res = await ctx.api('POST', '/api/officer/violations/violation-002/reject', {
      token: officer,
      body: { reason: 'Ảnh mờ, không xác định được phương tiện' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.violation.status, 'REJECTED');
    assert.equal(res.body.violation.rejection_reason, 'Ảnh mờ, không xác định được phương tiện');
  });

  test('không thể từ chối vi phạm đã phát hành biên lai', async () => {
    const res = await ctx.api('POST', '/api/officer/violations/violation-009/reject', { token: officer, body: { reason: 'Thử từ chối' } });
    assert.equal(res.status, 400);
  });

  test('sửa biển số: bắt buộc nhập, biển mới được khớp với phương tiện đã đăng ký', async () => {
    const empty = await ctx.api('PATCH', '/api/officer/violations/violation-004/plate', { token: officer, body: { correctedPlateText: '' } });
    assert.equal(empty.status, 400);

    const res = await ctx.api('PATCH', '/api/officer/violations/violation-004/plate', { token: officer, body: { correctedPlateText: '75G1-472.47' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.vehicle.id, 'vehicle-002');
    assert.equal(res.body.violation.corrected_plate_text, '75G1-472.47');
  });
});

describe('Ghi nhận vi phạm thủ công', () => {
  test('thiếu biển số, sai loại lỗi hoặc thiếu ảnh bằng chứng đều trả 400', async () => {
    const cases = [
      { violationType: 'SPEEDING', evidenceImageUrl: EVIDENCE_URL },
      { plate: '51A-602.16', violationType: 'BAY_KHONG_PHEP', evidenceImageUrl: EVIDENCE_URL },
      { plate: '51A-602.16', violationType: 'SPEEDING', evidenceImageUrl: 'https://example.com/anh.jpg' },
    ];
    for (const body of cases) {
      const res = await ctx.api('POST', '/api/officer/violations', { token: officer, body });
      assert.equal(res.status, 400, JSON.stringify(body));
    }
  });

  test('ghi nhận hợp lệ: vi phạm OFFICER_VERIFIED nguồn OFFICER, khớp xe và báo cho chủ xe', async () => {
    const res = await ctx.api('POST', '/api/officer/violations', {
      token: officer,
      body: { plate: '51a-602.16', violationType: 'SPEEDING', evidenceImageUrl: EVIDENCE_URL },
    });
    assert.equal(res.status, 201);
    const v = res.body.violation;
    assert.equal(v.status, 'OFFICER_VERIFIED');
    assert.equal(v.source, 'OFFICER');
    assert.equal(v.vehicleId, 'vehicle-003');
    assert.equal(v.ownerName, 'Huy Hoàng');

    const notification = await ctx.db('notifications').where({ violation_id: v.id }).first();
    assert.equal(notification.user_id, 'user-citizen-002');
  });
});

describe('Biên lai nộp phạt', () => {
  test('không phát hành biên lai cho vi phạm chưa xác minh hoặc đã bị từ chối', async () => {
    for (const id of ['violation-004', 'violation-002']) { // AI_PENDING, REJECTED
      const res = await ctx.api('POST', `/api/officer/violations/${id}/invoice`, { token: officer, body: {} });
      assert.equal(res.status, 400, id);
      assert.match(res.body.message, /xác minh trước/);
    }
  });

  test('số tiền ngoài khung phạt của loại lỗi trả 400', async () => {
    const res = await ctx.api('POST', '/api/officer/violations/violation-006/invoice', { token: officer, body: { amount: 100 } });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /Số tiền phải trong khoảng/);
  });

  test('phát hành biên lai hợp lệ: vi phạm chuyển INVOICED, biên lai UNPAID hạn 15 ngày', async () => {
    const res = await ctx.api('POST', '/api/officer/violations/violation-006/invoice', { token: officer, body: {} });
    assert.equal(res.status, 201);
    assert.equal(res.body.violation.status, 'INVOICED');
    assert.equal(res.body.invoice.status, 'UNPAID');
    assert.equal(Number(res.body.invoice.amount), 5000000);
    assert.match(res.body.invoice.invoice_code, /^INV-/);

    const days = (new Date(res.body.invoice.due_date) - new Date(res.body.invoice.issue_date)) / 86400000;
    assert.ok(Math.abs(days - 15) <= 1, `hạn nộp ${days} ngày`);
  });

  test('không phát hành biên lai lần hai cho cùng vi phạm', async () => {
    const res = await ctx.api('POST', '/api/officer/violations/violation-006/invoice', { token: officer, body: {} });
    assert.equal(res.status, 400);
    const rows = await ctx.db('invoices').where('violation_id', 'violation-006');
    assert.equal(rows.length, 1);
  });

  test('huỷ biên lai: lý do dưới 5 ký tự trả 400', async () => {
    const invoice = await ctx.db('invoices').where('violation_id', 'violation-006').first();
    const res = await ctx.api('POST', `/api/officer/invoices/${invoice.id}/cancel`, { token: officer, body: { reason: 'sai' } });
    assert.equal(res.status, 400);
  });

  test('huỷ biên lai hợp lệ: chuyển CANCELLED và ghi nhật ký kiểm toán', async () => {
    const invoice = await ctx.db('invoices').where('violation_id', 'violation-006').first();
    const res = await ctx.api('POST', `/api/officer/invoices/${invoice.id}/cancel`, { token: officer, body: { reason: 'Nhập sai số tiền phạt' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.invoice.status, 'CANCELLED');

    const log = await ctx.db('audit_logs').where({ action: 'CANCEL_INVOICE', target_id: invoice.id }).first();
    assert.ok(log);
    assert.equal(log.user_id, 'user-officer-001');
  });

  test('không huỷ được biên lai đã thanh toán', async () => {
    const paid = await ctx.db('invoices').where('status', 'PAID').first();
    const res = await ctx.api('POST', `/api/officer/invoices/${paid.id}/cancel`, { token: officer, body: { reason: 'Thử huỷ biên lai đã nộp' } });
    assert.equal(res.status, 400);
  });
});
