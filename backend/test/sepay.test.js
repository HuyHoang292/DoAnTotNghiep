/**
 * Kiểm thử tự động đối soát chuyển khoản qua webhook SePay:
 * - Đơn vị: xác thực API key, kiểm tra thân webhook, đọc mã biên lai trong nội dung chuyển khoản.
 * - Tích hợp: khớp mã + số tiền thì hóa đơn tự chuyển PAID; gửi lại / gửi đồng thời không xử lý trùng;
 *   sai số tiền, không có mã, hóa đơn đã nộp, tiền ra, sai tài khoản thì chờ cán bộ / bỏ qua;
 *   cán bộ gán tay hoặc đóng giao dịch chưa khớp; phân quyền.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setupIntegration, login, ACCOUNTS, TEST_VIETQR, TEST_SEPAY_KEY } = require('./helpers');
const vietqr = require('../src/services/vietqr');
const sepay = require('../src/services/sepayWebhook');

// ════════════════════════════════════════════════════════════════════════════
// KIỂM THỬ ĐƠN VỊ
// ════════════════════════════════════════════════════════════════════════════

describe('Service SePay (đơn vị)', () => {
  test('xác thực header "Apikey <key>", sai hoặc thiếu key thì từ chối', () => {
    const saved = process.env.SEPAY_WEBHOOK_KEY;
    process.env.SEPAY_WEBHOOK_KEY = 'abc123';
    try {
      assert.equal(sepay.verifyAuthorization('Apikey abc123'), true);
      assert.equal(sepay.verifyAuthorization('apikey   abc123 '), true);
      assert.equal(sepay.verifyAuthorization('Apikey abc1234'), false);
      assert.equal(sepay.verifyAuthorization('Bearer abc123'), false);
      assert.equal(sepay.verifyAuthorization(undefined), false);
      process.env.SEPAY_WEBHOOK_KEY = '';
      assert.equal(sepay.verifyAuthorization('Apikey '), false, 'chưa cấu hình key thì không nhận gì');
    } finally {
      if (saved === undefined) delete process.env.SEPAY_WEBHOOK_KEY; else process.env.SEPAY_WEBHOOK_KEY = saved;
    }
  });

  test('kiểm tra thân webhook: thiếu id, transferType hay số tiền sai → lỗi', () => {
    assert.ok(sepay.parsePayload(null).error);
    assert.ok(sepay.parsePayload({ transferType: 'in', transferAmount: 1 }).error);
    assert.ok(sepay.parsePayload({ id: 1, transferType: 'x', transferAmount: 1 }).error);
    assert.ok(sepay.parsePayload({ id: 1, transferType: 'in', transferAmount: 'abc' }).error);
    const ok = sepay.parsePayload({
      id: 92704, transferType: 'IN', transferAmount: '4000000', transactionDate: '2026-12-04 14:02:37', content: ' CSGT INV001 ',
    });
    assert.equal(ok.providerTxnId, '92704');
    assert.equal(ok.transferType, 'in');
    assert.equal(ok.amount, 4000000);
    assert.equal(ok.transactionDate, '2026-12-04 14:02:37');
    assert.equal(ok.content, 'CSGT INV001');
    assert.equal(sepay.parsePayload({ id: 1, transferType: 'in', transferAmount: 1, transactionDate: '04/12/2026' }).transactionDate, null);
  });

  test('đọc mã biên lai đứng sau CSGT, kể cả khi ngân hàng chèn tiền tố', () => {
    assert.equal(sepay.extractCodeToken('CSGT INV001 VUOT DEN DO NGUYEN VAN AN'), 'INV001');
    assert.equal(sepay.extractCodeToken('MBVCB.1234567.CSGT BL2611001 SAI LAN.CT tu 0123 toi 0456'), 'BL2611001');
    assert.equal(sepay.extractCodeToken('CHUYEN TIEN AN TRUA'), null);
    assert.equal(sepay.extractCodeToken('XCSGT INV001'), null, 'CSGT phải là một từ riêng');
  });
});

// ════════════════════════════════════════════════════════════════════════════
// KIỂM THỬ TÍCH HỢP
// ════════════════════════════════════════════════════════════════════════════

let ctx;
let officer;
let citizen;
let invoices; // các hóa đơn đã được đặt lại về UNPAID cho bài test (kèm loại vi phạm, chủ xe)
let nextId = 900000;

async function webhook(body, { key = TEST_SEPAY_KEY, auth } = {}) {
  const res = await fetch(`${ctx.server.baseUrl}/api/webhooks/sepay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: auth ?? `Apikey ${key}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

function txn(overrides = {}) {
  nextId += 1;
  return {
    id: nextId,
    gateway: 'Vietcombank',
    transactionDate: '2026-12-04 14:02:37',
    accountNumber: TEST_VIETQR.accountNo,
    subAccount: null,
    code: null,
    content: 'CHUYEN TIEN',
    transferType: 'in',
    transferAmount: 100000,
    accumulated: 50000000,
    referenceCode: `FT2633${nextId}`,
    description: '',
    ...overrides,
  };
}

/** Nội dung chuyển khoản như mã VietQR điền sẵn cho hóa đơn. */
function contentFor(inv) {
  return vietqr.transferContent({ invoiceCode: inv.invoice_code, violationType: inv.violation_type, payerName: inv.owner_name });
}

const bankRow = (id) => ctx.db('bank_transactions').where({ provider: 'SEPAY', provider_txn_id: String(id) }).first();

before(async () => {
  ctx = await setupIntegration();
  [officer, citizen] = await Promise.all([login(ctx.api, ACCOUNTS.officer), login(ctx.api, ACCOUNTS.citizen1)]);

  // Lấy 8 hóa đơn bất kỳ và đặt lại về chưa nộp, để bài test không phụ thuộc trạng thái trong dữ liệu mẫu
  const rows = await ctx.db('invoices as i')
    .join('violations as v', 'v.id', 'i.violation_id')
    .join('vehicles as veh', 'veh.id', 'v.vehicle_id')
    .join('users as u', 'u.id', 'veh.owner_id')
    .select('i.id', 'i.invoice_code', 'v.violation_type', 'veh.owner_id', 'u.full_name as owner_name')
    .orderBy('i.invoice_code')
    .limit(8);
  assert.equal(rows.length, 8, 'dữ liệu mẫu cần ít nhất 8 hóa đơn');
  await ctx.db('payment_reports').whereIn('invoice_id', rows.map((r) => r.id)).del();
  for (const [index, row] of rows.entries()) {
    await ctx.db('invoices').where('id', row.id).update({
      status: 'UNPAID', payment_method: null, transaction_id: null, paid_at: null, amount: 500000 + index * 10000,
    });
    row.amount = 500000 + index * 10000;
  }
  invoices = rows;
});
after(async () => { await ctx?.teardown(); });

describe('Webhook SePay: xác thực và dữ liệu vào', () => {
  test('thiếu hoặc sai API key → 401, không lưu gì', async () => {
    const body = txn();
    assert.equal((await webhook(body, { auth: '' })).status, 401);
    assert.equal((await webhook(body, { key: 'sai-key' })).status, 401);
    assert.equal(await bankRow(body.id), undefined);
  });

  test('thân không hợp lệ → 400', async () => {
    const res = await webhook({ id: 1, transferType: 'in' });
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
  });
});

describe('Webhook SePay: tự động xác nhận', () => {
  test('khớp mã biên lai và số tiền → hóa đơn PAID, ghi nhật ký hệ thống, báo công dân', async () => {
    const inv = invoices[0];
    const body = txn({
      content: `MBVCB.9876543.${contentFor(inv)}.CT tu 0123456789 toi ${TEST_VIETQR.accountNo}`,
      transferAmount: inv.amount,
    });
    const res = await webhook(body);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { success: true, matchStatus: 'MATCHED' });

    const invoice = await ctx.db('invoices').where('id', inv.id).first();
    assert.equal(invoice.status, 'PAID');
    assert.equal(invoice.payment_method, 'VIETQR');
    assert.equal(invoice.transaction_id, body.referenceCode);
    assert.ok(invoice.paid_at);

    const row = await bankRow(body.id);
    assert.equal(row.match_status, 'MATCHED');
    assert.equal(row.invoice_id, inv.id);
    assert.equal(Number(row.amount), inv.amount);

    const log = await ctx.db('audit_logs').where({ action: 'AUTO_CONFIRM_PAYMENT', target_id: inv.id }).first();
    assert.ok(log);
    assert.equal(log.user_id, null);

    const noti = await ctx.db('notifications').where({ user_id: inv.owner_id, invoice_id: inv.id }).orderBy('sent_at', 'desc').first();
    assert.match(noti.title, /Nộp phạt thành công/);
    assert.match(noti.message, /Hệ thống đã ghi nhận/);
    assert.ok(noti.message.includes(body.referenceCode));
  });

  test('SePay gửi lại cùng giao dịch → trả success, không xử lý lần hai', async () => {
    const first = await ctx.db('bank_transactions').where('match_status', 'MATCHED').first();
    const res = await webhook(txn({ id: Number(first.provider_txn_id) }));
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.duplicate, true);
    const [{ n }] = await ctx.db('bank_transactions').where('provider_txn_id', first.provider_txn_id).count({ n: '*' });
    assert.equal(Number(n), 1);
    const [{ logs }] = await ctx.db('audit_logs').where({ action: 'AUTO_CONFIRM_PAYMENT', target_id: first.invoice_id }).count({ logs: '*' });
    assert.equal(Number(logs), 1);
  });

  test('ngân hàng xoá hết khoảng trắng trong nội dung vẫn khớp được', async () => {
    const inv = invoices[1];
    const body = txn({ content: contentFor(inv).replace(/ /g, ''), transferAmount: inv.amount });
    const res = await webhook(body);
    assert.equal(res.body.matchStatus, 'MATCHED');
    assert.equal((await ctx.db('invoices').where('id', inv.id).first()).status, 'PAID');
  });

  test('mã biên lai nằm trong description (content trống) vẫn khớp được', async () => {
    const inv = invoices[2];
    const body = txn({ content: '', description: `BankAPINotify ${contentFor(inv)}`, transferAmount: inv.amount });
    const res = await webhook(body);
    assert.equal(res.body.matchStatus, 'MATCHED');
  });

  test('báo nộp đang chờ của hóa đơn được đóng khi hệ thống tự xác nhận', async () => {
    const inv = invoices[3];
    await ctx.db('payment_reports').insert({
      id: 'report-sepay-test', invoice_id: inv.id, user_id: inv.owner_id, method: 'VIETQR', amount: inv.amount,
      transfer_content: contentFor(inv), receipt_url: 'https://example.test/bill.png', status: 'PENDING',
    });
    const res = await webhook(txn({ content: contentFor(inv), transferAmount: inv.amount }));
    assert.equal(res.body.matchStatus, 'MATCHED');
    const report = await ctx.db('payment_reports').where('id', 'report-sepay-test').first();
    assert.equal(report.status, 'CONFIRMED');
    assert.equal(report.reviewed_by, null);
  });

  test('SePay gửi cùng một giao dịch 5 lần đồng thời → chỉ lưu và xác nhận một lần', async () => {
    const inv = invoices[4];
    const body = txn({ content: contentFor(inv), transferAmount: inv.amount });
    const results = await Promise.all(Array.from({ length: 5 }, () => webhook(body)));
    assert.ok(results.every((r) => r.status === 200 && r.body.success === true), JSON.stringify(results));
    assert.equal(results.filter((r) => r.body.matchStatus === 'MATCHED' && !r.body.duplicate).length, 1);
    const [{ n }] = await ctx.db('bank_transactions').where('provider_txn_id', String(body.id)).count({ n: '*' });
    assert.equal(Number(n), 1);
    const [{ logs }] = await ctx.db('audit_logs').where({ action: 'AUTO_CONFIRM_PAYMENT', target_id: inv.id }).count({ logs: '*' });
    assert.equal(Number(logs), 1);
  });
});

describe('Webhook SePay: không tự duyệt khi không chắc chắn', () => {
  test('sai số tiền → AMOUNT_MISMATCH, hóa đơn vẫn chưa nộp', async () => {
    const inv = invoices[5];
    const body = txn({ content: contentFor(inv), transferAmount: inv.amount - 1000 });
    const res = await webhook(body);
    assert.equal(res.body.matchStatus, 'AMOUNT_MISMATCH');
    assert.equal((await ctx.db('invoices').where('id', inv.id).first()).status, 'UNPAID');
    const row = await bankRow(body.id);
    assert.equal(row.invoice_id, inv.id);
    assert.match(row.match_note, /số tiền phạt/);
  });

  test('nội dung không có mã biên lai → UNMATCHED', async () => {
    const res = await webhook(txn({ content: 'NGUYEN VAN AN CHUYEN TIEN PHAT', transferAmount: invoices[6].amount }));
    assert.equal(res.body.matchStatus, 'UNMATCHED');
    assert.equal((await ctx.db('invoices').where('id', invoices[6].id).first()).status, 'UNPAID');
  });

  test('chuyển thêm lần nữa cho hóa đơn đã nộp → INVOICE_NOT_PAYABLE', async () => {
    const inv = invoices[0];
    const res = await webhook(txn({ content: contentFor(inv), transferAmount: inv.amount }));
    assert.equal(res.body.matchStatus, 'INVOICE_NOT_PAYABLE');
  });

  test('tiền ra hoặc tài khoản khác → IGNORED', async () => {
    const inv = invoices[6];
    const out = await webhook(txn({ content: contentFor(inv), transferAmount: inv.amount, transferType: 'out' }));
    assert.equal(out.body.matchStatus, 'IGNORED');
    const other = await webhook(txn({ content: contentFor(inv), transferAmount: inv.amount, accountNumber: '999999999' }));
    assert.equal(other.body.matchStatus, 'IGNORED');
    assert.equal((await ctx.db('invoices').where('id', inv.id).first()).status, 'UNPAID');
  });
});

describe('Cán bộ xử lý giao dịch chưa khớp', () => {
  test('công dân không xem được → 403; webhook không cần JWT nhưng API cán bộ thì cần → 401', async () => {
    assert.equal((await ctx.api('GET', '/api/officer/bank-transactions', { token: citizen })).status, 403);
    assert.equal((await ctx.api('GET', '/api/officer/bank-transactions')).status, 401);
  });

  test('danh sách mặc định chỉ gồm giao dịch chưa xử lý', async () => {
    const res = await ctx.api('GET', '/api/officer/bank-transactions', { token: officer });
    assert.equal(res.status, 200);
    const statuses = new Set(res.body.transactions.map((t) => t.matchStatus));
    assert.deepEqual([...statuses].sort(), ['AMOUNT_MISMATCH', 'INVOICE_NOT_PAYABLE', 'UNMATCHED']);
    const all = await ctx.api('GET', '/api/officer/bank-transactions?status=all', { token: officer });
    assert.ok(all.body.transactions.length > res.body.transactions.length);
    assert.equal((await ctx.api('GET', '/api/officer/bank-transactions?status=abc', { token: officer })).status, 400);
  });

  test('gán giao dịch số tiền nhỏ hơn tiền phạt → 400', async () => {
    const mismatch = await ctx.db('bank_transactions').where('match_status', 'AMOUNT_MISMATCH').first();
    const res = await ctx.api('POST', `/api/officer/bank-transactions/${mismatch.id}/assign`, {
      token: officer, body: { invoiceId: mismatch.invoice_id },
    });
    assert.equal(res.status, 400);
  });

  test('gán giao dịch UNMATCHED vào biên lai (nhập mã có dấu gạch) → hóa đơn PAID, ghi người xác nhận', async () => {
    const inv = invoices[6];
    const unmatched = await ctx.db('bank_transactions').where('match_status', 'UNMATCHED').first();
    const res = await ctx.api('POST', `/api/officer/bank-transactions/${unmatched.id}/assign`, {
      token: officer, body: { invoiceCode: inv.invoice_code.toLowerCase() },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.transaction.matchStatus, 'MANUAL_MATCHED');
    assert.equal(res.body.transaction.invoiceId, inv.id);
    assert.equal(res.body.invoice.status, 'PAID');
    assert.equal((await ctx.db('invoices').where('id', inv.id).first()).transaction_id, unmatched.reference_code);

    const log = await ctx.db('audit_logs').where({ action: 'CONFIRM_PAYMENT', target_id: inv.id }).first();
    assert.equal(log.user_id, 'user-officer-001');
    assert.equal(JSON.parse(typeof log.new_data === 'string' ? log.new_data : JSON.stringify(log.new_data)).source, 'SEPAY_MANUAL');

    const again = await ctx.api('POST', `/api/officer/bank-transactions/${unmatched.id}/assign`, {
      token: officer, body: { invoiceCode: invoices[7].invoice_code },
    });
    assert.equal(again.status, 409);
  });

  test('gán vào biên lai không tồn tại → 404; thiếu mã → 400', async () => {
    const pending = await ctx.db('bank_transactions').where('match_status', 'AMOUNT_MISMATCH').first();
    assert.equal((await ctx.api('POST', `/api/officer/bank-transactions/${pending.id}/assign`, {
      token: officer, body: { invoiceCode: 'KHONG-CO' },
    })).status, 404);
    assert.equal((await ctx.api('POST', `/api/officer/bank-transactions/${pending.id}/assign`, {
      token: officer, body: {},
    })).status, 400);
  });

  test('đóng giao dịch: ghi chú quá ngắn → 400; hợp lệ → DISMISSED; đóng lại → 409', async () => {
    const notPayable = await ctx.db('bank_transactions').where('match_status', 'INVOICE_NOT_PAYABLE').first();
    const url = `/api/officer/bank-transactions/${notPayable.id}/dismiss`;
    assert.equal((await ctx.api('POST', url, { token: officer, body: { note: 'ok' } })).status, 400);
    const res = await ctx.api('POST', url, { token: officer, body: { note: 'Đã hoàn tiền chuyển trùng cho công dân' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.transaction.matchStatus, 'DISMISSED');
    assert.equal(res.body.transaction.resolvedByName, 'Nguyễn Văn Cảnh Sát');
    assert.equal((await ctx.api('POST', url, { token: officer, body: { note: 'Đóng lần hai cho chắc' } })).status, 409);
  });
});
