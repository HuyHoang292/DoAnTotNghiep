/**
 * Kiểm thử nộp phạt bằng chuyển khoản VietQR (cán bộ xác nhận thủ công):
 * - Đơn vị: chuỗi EMVCo, CRC16, chuẩn hoá nội dung chuyển khoản.
 * - Tích hợp: công dân lấy mã QR, gửi báo nộp kèm ảnh bill; cán bộ xác nhận / từ chối;
 *   phân quyền, chống gửi trùng, chống xác nhận hai lần.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setupIntegration, login, ACCOUNTS, TEST_VIETQR } = require('./helpers');
const vietqr = require('../src/services/vietqr');

// Ảnh PNG 1x1 làm "bill chuyển khoản" trong bài test
const RECEIPT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// ════════════════════════════════════════════════════════════════════════════
// KIỂM THỬ ĐƠN VỊ
// ════════════════════════════════════════════════════════════════════════════

describe('Service VietQR (đơn vị)', () => {
  test('CRC16-CCITT đúng với giá trị kiểm tra chuẩn ("123456789" → 29B1)', () => {
    assert.equal(vietqr.crc16('123456789'), '29B1');
  });

  test('chuỗi VietQR đúng cấu trúc EMVCo / NAPAS', () => {
    const payload = vietqr.buildPayload({ bin: '970436', accountNo: '0011000123456', amount: 4000000, content: 'CSGT INV001' });
    const f = vietqr.parsePayload(payload);
    assert.equal(f['00'], '01');
    assert.equal(f['01'], '12', 'QR động có số tiền');
    assert.equal(f['53'], '704');
    assert.equal(f['54'], '4000000');
    assert.equal(f['58'], 'VN');

    const merchant = vietqr.parsePayload(f['38']);
    assert.equal(merchant['00'], 'A000000727');
    assert.equal(merchant['02'], 'QRIBFTTA');
    assert.deepEqual(vietqr.parsePayload(merchant['01']), { '00': '970436', '01': '0011000123456' });
    assert.deepEqual(vietqr.parsePayload(f['62']), { '08': 'CSGT INV001' });

    // CRC ở cuối khớp với phần còn lại của chuỗi
    assert.equal(payload.slice(-4), vietqr.crc16(payload.slice(0, -4)));
  });

  test('số tiền làm tròn về số nguyên VND', () => {
    const f = vietqr.parsePayload(vietqr.buildPayload({ bin: '970436', accountNo: '123456', amount: '750000.00' }));
    assert.equal(f['54'], '750000');
    assert.equal(f['62'], undefined, 'không có nội dung thì bỏ trường 62');
  });

  test('nội dung chuyển khoản chuẩn: CSGT <mã biên lai> <lỗi> <tên không dấu>', () => {
    assert.equal(
      vietqr.transferContent({ invoiceCode: 'INV-001', violationType: 'RED_LIGHT', payerName: 'Nguyễn Sỹ Huy Hoàng' }),
      'CSGT INV001 VUOT DEN DO NGUYEN SY HUY HOANG',
    );
    assert.equal(
      vietqr.transferContent({ invoiceCode: 'INV-002', violationType: 'HELMET_LESS', payerName: 'Đặng Thị Lý' }),
      'CSGT INV002 KHONG MU BH DANG THI LY',
    );
  });

  test('nội dung quá 50 ký tự thì bỏ bớt từ cuối, giữ nguyên mã biên lai', () => {
    const content = vietqr.transferContent({
      invoiceCode: 'INV-1730000000000-ABC123',
      violationType: 'ILLEGAL_PARKING',
      payerName: 'Tôn Nữ Thị Phương Thảo Nguyên',
    });
    assert.ok(content.length <= 50);
    assert.ok(content.startsWith('CSGT INV1730000000000ABC123 DO XE SAI'));
    assert.ok(!/\s$/.test(content));
    assert.match(content, /^[A-Z0-9 ]+$/);
  });

  test('toBankText bỏ dấu, ký tự đặc biệt', () => {
    assert.equal(vietqr.toBankText('Lê Đình Đức (anh trai)'), 'LE DINH DUC ANH TRAI');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// KIỂM THỬ TÍCH HỢP
// ════════════════════════════════════════════════════════════════════════════

let ctx;
let citizen1;
let citizen2;
let officer;

before(async () => {
  ctx = await setupIntegration();
  [citizen1, citizen2, officer] = await Promise.all([
    login(ctx.api, ACCOUNTS.citizen1),
    login(ctx.api, ACCOUNTS.citizen2),
    login(ctx.api, ACCOUNTS.officer),
  ]);
});
after(async () => { await ctx?.teardown(); });

// Dữ liệu mẫu: citizen1 có invoice-001 (OVERDUE), invoice-002 (UNPAID), invoice-003 (PAID);
// citizen2 có invoice-004 (OVERDUE); citizen3 có invoice-005 (UNPAID)
const report = (invoiceId, token, body = { receiptImage: RECEIPT }) =>
  ctx.api('POST', `/api/citizen/invoices/${invoiceId}/payment-reports`, { token, body });

describe('Công dân lấy mã VietQR', () => {
  test('mã QR chứa đúng tài khoản nhận, số tiền và nội dung chuẩn', async () => {
    const res = await ctx.api('GET', '/api/citizen/invoices/invoice-001/vietqr', { token: citizen1 });
    assert.equal(res.status, 200);
    const invoice = await ctx.db('invoices').where('id', 'invoice-001').first();

    assert.equal(res.body.amount, Math.round(Number(invoice.amount)));
    assert.equal(res.body.content, 'CSGT INV001 VUOT DEN DO NGUYEN SY HUY HOANG');
    assert.deepEqual(res.body.bank, {
      bin: TEST_VIETQR.bin, name: 'Vietcombank', accountNo: TEST_VIETQR.accountNo, accountName: TEST_VIETQR.accountName,
    });
    assert.match(res.body.qrDataUrl, /^data:image\/png;base64,/);

    const f = vietqr.parsePayload(res.body.payload);
    assert.equal(f['54'], String(res.body.amount));
    assert.equal(vietqr.parsePayload(f['62'])['08'], res.body.content);
  });

  test('biên lai đã nộp → 400', async () => {
    const res = await ctx.api('GET', '/api/citizen/invoices/invoice-003/vietqr', { token: citizen1 });
    assert.equal(res.status, 400);
  });

  test('biên lai của người khác → 404', async () => {
    const res = await ctx.api('GET', '/api/citizen/invoices/invoice-001/vietqr', { token: citizen2 });
    assert.equal(res.status, 404);
  });

  test('cán bộ không gọi được API của công dân → 403', async () => {
    const res = await ctx.api('GET', '/api/citizen/invoices/invoice-001/vietqr', { token: officer });
    assert.equal(res.status, 403);
  });
});

describe('Công dân gửi báo nộp kèm ảnh bill', () => {
  test('thiếu ảnh bill hoặc ảnh sai định dạng → 400', async () => {
    let res = await report('invoice-001', citizen1, {});
    assert.equal(res.status, 400);
    assert.match(res.body.message, /ảnh bill/);
    res = await report('invoice-001', citizen1, { receiptImage: 'data:application/pdf;base64,AAAA' });
    assert.equal(res.status, 400);
  });

  test('gửi hợp lệ → báo nộp PENDING, lưu URL ảnh và nội dung chuẩn', async () => {
    const res = await report('invoice-001', citizen1, { receiptImage: RECEIPT, note: 'Chuyển từ TK vợ' });
    assert.equal(res.status, 201);
    assert.equal(res.body.report.status, 'PENDING');
    assert.equal(res.body.report.transferContent, 'CSGT INV001 VUOT DEN DO NGUYEN SY HUY HOANG');
    assert.equal(res.body.report.citizenNote, 'Chuyển từ TK vợ');
    assert.match(res.body.report.receiptUrl, /^https:\/\/res\.cloudinary\.com\/test-cloud\/image\/upload\/.*payment-receipts/);

    const invoice = await ctx.db('invoices').where('id', 'invoice-001').first();
    assert.notEqual(invoice.status, 'PAID', 'chưa được cán bộ xác nhận thì hóa đơn chưa PAID');
  });

  test('đang có báo nộp chờ xác nhận thì không gửi thêm được → 409', async () => {
    const res = await report('invoice-001', citizen1);
    assert.equal(res.status, 409);
  });

  test('bấm gửi hai lần cùng lúc chỉ tạo một báo nộp', async () => {
    const results = await Promise.all([report('invoice-002', citizen1), report('invoice-002', citizen1)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const rows = await ctx.db('payment_reports').where({ invoice_id: 'invoice-002', status: 'PENDING' });
    assert.equal(rows.length, 1);
  });

  test('không gửi báo nộp cho biên lai đã nộp hoặc của người khác', async () => {
    assert.equal((await report('invoice-003', citizen1)).status, 400);
    assert.equal((await report('invoice-004', citizen1)).status, 404);
  });

  test('công dân xem lịch sử báo nộp của biên lai mình, người khác thì không', async () => {
    const mine = await ctx.api('GET', '/api/citizen/invoices/invoice-001/payment-reports', { token: citizen1 });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.reports.length, 1);
    const other = await ctx.api('GET', '/api/citizen/invoices/invoice-001/payment-reports', { token: citizen2 });
    assert.equal(other.status, 404);
  });
});

describe('Cán bộ đối chiếu và xác nhận', () => {
  test('công dân không xem được danh sách báo nộp của cán bộ → 403', async () => {
    const res = await ctx.api('GET', '/api/officer/payment-reports', { token: citizen1 });
    assert.equal(res.status, 403);
  });

  test('danh sách chờ có đủ thông tin để đối chiếu', async () => {
    const res = await ctx.api('GET', '/api/officer/payment-reports', { token: officer });
    assert.equal(res.status, 200);
    const r = res.body.reports.find((x) => x.invoiceId === 'invoice-001');
    assert.ok(r);
    assert.equal(r.invoiceCode, 'INV-001');
    assert.equal(r.ownerName, 'Nguyễn Sỹ Huy Hoàng');
    assert.equal(r.violationType, 'RED_LIGHT');
    assert.ok(r.licensePlate);
    assert.ok(r.receiptUrl);
    assert.ok(res.body.reports.every((x) => x.status === 'PENDING'));
  });

  test('trạng thái lọc không hợp lệ → 400', async () => {
    const res = await ctx.api('GET', '/api/officer/payment-reports?status=abc', { token: officer });
    assert.equal(res.status, 400);
  });

  test('xác nhận thiếu mã giao dịch sao kê → 400', async () => {
    const pending = await ctx.db('payment_reports').where({ invoice_id: 'invoice-001', status: 'PENDING' }).first();
    const res = await ctx.api('POST', `/api/officer/payment-reports/${pending.id}/confirm`, { token: officer, body: { bankRef: 'ab' } });
    assert.equal(res.status, 400);
  });

  test('xác nhận → hóa đơn PAID qua VIETQR, lưu mã sao kê, ghi nhật ký, báo công dân', async () => {
    const pending = await ctx.db('payment_reports').where({ invoice_id: 'invoice-001', status: 'PENDING' }).first();
    const res = await ctx.api('POST', `/api/officer/payment-reports/${pending.id}/confirm`, {
      token: officer, body: { bankRef: 'FT26334000111' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.invoice.status, 'PAID');
    assert.equal(res.body.invoice.paymentMethod, 'VIETQR');
    assert.equal(res.body.report.status, 'CONFIRMED');
    assert.equal(res.body.report.bankRef, 'FT26334000111');

    const invoice = await ctx.db('invoices').where('id', 'invoice-001').first();
    assert.equal(invoice.transaction_id, 'FT26334000111');
    assert.ok(invoice.paid_at);

    const log = await ctx.db('audit_logs').where({ action: 'CONFIRM_PAYMENT', target_id: 'invoice-001' }).first();
    assert.ok(log);
    assert.equal(log.user_id, 'user-officer-001');

    const noti = await ctx.api('GET', '/api/citizen/notifications', { token: citizen1 });
    const n = noti.body.notifications.find((x) => x.invoiceId === 'invoice-001');
    assert.match(n.title, /Nộp phạt thành công/);
    assert.match(n.message, /FT26334000111/);
  });

  test('xác nhận lại báo nộp đã xử lý → 409, không ghi trùng', async () => {
    const done = await ctx.db('payment_reports').where({ invoice_id: 'invoice-001', status: 'CONFIRMED' }).first();
    const res = await ctx.api('POST', `/api/officer/payment-reports/${done.id}/confirm`, {
      token: officer, body: { bankRef: 'FT26334000999' },
    });
    assert.equal(res.status, 409);
    const logs = await ctx.db('audit_logs').where({ action: 'CONFIRM_PAYMENT', target_id: 'invoice-001' });
    assert.equal(logs.length, 1);
    const invoice = await ctx.db('invoices').where('id', 'invoice-001').first();
    assert.equal(invoice.transaction_id, 'FT26334000111');
  });

  test('sau khi đã nộp, công dân không gửi báo nộp mới được', async () => {
    const res = await report('invoice-001', citizen1);
    assert.equal(res.status, 400);
  });
});

describe('Cán bộ từ chối báo nộp', () => {
  test('lý do quá ngắn → 400', async () => {
    const pending = await ctx.db('payment_reports').where({ invoice_id: 'invoice-002', status: 'PENDING' }).first();
    const res = await ctx.api('POST', `/api/officer/payment-reports/${pending.id}/reject`, { token: officer, body: { reason: 'sai' } });
    assert.equal(res.status, 400);
  });

  test('từ chối → REJECTED, hóa đơn vẫn chưa nộp, công dân nhận lý do', async () => {
    const pending = await ctx.db('payment_reports').where({ invoice_id: 'invoice-002', status: 'PENDING' }).first();
    const res = await ctx.api('POST', `/api/officer/payment-reports/${pending.id}/reject`, {
      token: officer, body: { reason: 'Chưa thấy khoản tiền trên sao kê' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.report.status, 'REJECTED');
    assert.equal(res.body.report.rejectReason, 'Chưa thấy khoản tiền trên sao kê');

    const invoice = await ctx.db('invoices').where('id', 'invoice-002').first();
    assert.equal(invoice.status, 'UNPAID');
    const log = await ctx.db('audit_logs').where({ action: 'REJECT_PAYMENT_REPORT', target_id: pending.id }).first();
    assert.ok(log);

    const noti = await ctx.api('GET', '/api/citizen/notifications', { token: citizen1 });
    const n = noti.body.notifications.find((x) => x.invoiceId === 'invoice-002');
    assert.match(n.message, /Chưa thấy khoản tiền trên sao kê/);
  });

  test('bị từ chối thì công dân gửi lại được', async () => {
    const res = await report('invoice-002', citizen1);
    assert.equal(res.status, 201);
  });

  test('không từ chối được báo nộp đã xử lý → 409', async () => {
    const rejected = await ctx.db('payment_reports').where({ invoice_id: 'invoice-002', status: 'REJECTED' }).first();
    const res = await ctx.api('POST', `/api/officer/payment-reports/${rejected.id}/reject`, {
      token: officer, body: { reason: 'Từ chối lần nữa' },
    });
    assert.equal(res.status, 409);
  });
});

describe('Cán bộ xác nhận thẳng trên hóa đơn (công dân không gửi báo nộp)', () => {
  test('xác nhận → PAID; báo nộp đang chờ của hóa đơn đó cũng được đóng', async () => {
    const res = await ctx.api('POST', '/api/officer/invoices/invoice-002/confirm-payment', {
      token: officer, body: { bankRef: 'FT26334000222' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.invoice.status, 'PAID');
    const stillPending = await ctx.db('payment_reports').where({ invoice_id: 'invoice-002', status: 'PENDING' });
    assert.equal(stillPending.length, 0);
  });

  test('hóa đơn đã nộp → 409', async () => {
    const res = await ctx.api('POST', '/api/officer/invoices/invoice-002/confirm-payment', {
      token: officer, body: { bankRef: 'FT26334000333' },
    });
    assert.equal(res.status, 409);
  });

  test('hóa đơn đã huỷ → 409, hóa đơn không tồn tại → 404', async () => {
    await ctx.api('POST', '/api/officer/invoices/invoice-005/cancel', { token: officer, body: { reason: 'Huỷ để kiểm thử' } });
    let res = await ctx.api('POST', '/api/officer/invoices/invoice-005/confirm-payment', {
      token: officer, body: { bankRef: 'FT26334000444' },
    });
    assert.equal(res.status, 409);
    res = await ctx.api('POST', '/api/officer/invoices/khong-ton-tai/confirm-payment', {
      token: officer, body: { bankRef: 'FT26334000444' },
    });
    assert.equal(res.status, 404);
  });

  test('hai cán bộ cùng xác nhận một hóa đơn chỉ một người thành công', async () => {
    const results = await Promise.all([
      ctx.api('POST', '/api/officer/invoices/invoice-004/confirm-payment', { token: officer, body: { bankRef: 'FT-A-0001' } }),
      ctx.api('POST', '/api/officer/invoices/invoice-004/confirm-payment', { token: officer, body: { bankRef: 'FT-B-0002' } }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const logs = await ctx.db('audit_logs').where({ action: 'CONFIRM_PAYMENT', target_id: 'invoice-004' });
    assert.equal(logs.length, 1);
  });
});
