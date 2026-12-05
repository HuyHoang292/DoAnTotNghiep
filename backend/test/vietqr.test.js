/**
 * Kiểm thử nộp phạt bằng chuyển khoản VietQR (SePay tự xác nhận, xem sepay.test.js):
 * - Đơn vị: chuỗi EMVCo, CRC16, chuẩn hoá nội dung chuyển khoản.
 * - Tích hợp: công dân lấy mã QR và theo dõi trạng thái thanh toán; luồng báo nộp kèm bill đã bỏ;
 *   cán bộ chỉ xác nhận tay cho ngoại lệ (nộp tại cơ quan), chống xác nhận hai lần.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setupIntegration, login, ACCOUNTS, TEST_VIETQR } = require('./helpers');
const vietqr = require('../src/services/vietqr');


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
const paymentStatus = (invoiceId, token) =>
  ctx.api('GET', `/api/citizen/invoices/${invoiceId}/payment-status`, { token });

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

describe('Công dân theo dõi trạng thái thanh toán', () => {
  test('biên lai chưa nộp → paid=false', async () => {
    const res = await paymentStatus('invoice-002', citizen1);
    assert.equal(res.status, 200);
    assert.equal(res.body.paid, false);
    assert.equal(res.body.status, 'UNPAID');
    assert.equal(res.body.paidAt, null);
  });

  test('biên lai đã nộp → paid=true kèm thời điểm và mã giao dịch', async () => {
    const res = await paymentStatus('invoice-003', citizen1);
    assert.equal(res.status, 200);
    assert.equal(res.body.paid, true);
    assert.ok(res.body.paidAt);
    assert.ok(res.body.transactionId);
  });

  test('biên lai của người khác → 404, cán bộ gọi → 403', async () => {
    assert.equal((await paymentStatus('invoice-001', citizen2)).status, 404);
    assert.equal((await paymentStatus('invoice-001', officer)).status, 403);
  });

  test('luồng gửi bill / cán bộ duyệt báo nộp đã bỏ → 404', async () => {
    const body = { receiptImage: 'data:image/png;base64,AAAA' };
    assert.equal((await ctx.api('POST', '/api/citizen/invoices/invoice-001/payment-reports', { token: citizen1, body })).status, 404);
    assert.equal((await ctx.api('GET', '/api/officer/payment-reports', { token: officer })).status, 404);
  });
});

describe('Cán bộ xác nhận tay (ngoại lệ: nộp trực tiếp tại cơ quan)', () => {
  test('thiếu mã giao dịch / biên lai → 400', async () => {
    const res = await ctx.api('POST', '/api/officer/invoices/invoice-002/confirm-payment', { token: officer, body: { bankRef: 'ab' } });
    assert.equal(res.status, 400);
  });

  test('xác nhận → PAID, lưu mã, ghi nhật ký, báo công dân; trang biên lai thấy paid=true', async () => {
    const res = await ctx.api('POST', '/api/officer/invoices/invoice-002/confirm-payment', {
      token: officer, body: { bankRef: 'FT26334000222' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.invoice.status, 'PAID');

    const invoice = await ctx.db('invoices').where('id', 'invoice-002').first();
    assert.equal(invoice.transaction_id, 'FT26334000222');
    const log = await ctx.db('audit_logs').where({ action: 'CONFIRM_PAYMENT', target_id: 'invoice-002' }).first();
    assert.equal(log.user_id, 'user-officer-001');

    const noti = await ctx.api('GET', '/api/citizen/notifications', { token: citizen1 });
    const n = noti.body.notifications.find((x) => x.invoiceId === 'invoice-002');
    assert.match(n.title, /Nộp phạt thành công/);

    const status = await paymentStatus('invoice-002', citizen1);
    assert.equal(status.body.paid, true);
    assert.equal(status.body.transactionId, 'FT26334000222');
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
