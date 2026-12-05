/**
 * Kiểm thử đơn vị (không cần database): hàm chuyển đổi dữ liệu, xử lý lỗi trùng,
 * chuẩn hoá biển số và hai middleware xác thực / phân quyền.
 */
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const {
  toDateOnly, mapInvoice, mapDriverLicense, mapViolation, mapCamera,
} = require('../src/utils/mappers');
const { dupMessage, isDup, isDupPrimary } = require('../src/controllers/officer/helpers');
const { normalizePlate } = require('../src/controllers/violation/helpers');
const requireRoles = require('../src/middlewares/roleMiddleware');
const authMiddleware = require('../src/middlewares/authMiddleware');
const db = require('../src/db/knex');

after(() => db.destroy());

function mockRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
  };
}

const DAY = 24 * 60 * 60 * 1000;
const isoDay = (offsetDays) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

describe('mappers.toDateOnly', () => {
  test('giữ nguyên phần ngày của chuỗi YYYY-MM-DD', () => {
    assert.equal(toDateOnly('2026-11-30T23:59:00Z'), '2026-11-30');
  });
  test('đổi Date theo giờ địa phương, không lùi một ngày', () => {
    assert.equal(toDateOnly(new Date(2026, 0, 5)), '2026-01-05');
  });
  test('trả về null với giá trị rỗng hoặc không hợp lệ', () => {
    assert.equal(toDateOnly(null), null);
    assert.equal(toDateOnly('not-a-date'), null);
  });
});

describe('mappers.mapInvoice', () => {
  test('hóa đơn UNPAID quá hạn được trả về OVERDUE', () => {
    const invoice = mapInvoice({ id: 'i1', amount: '500000.00', status: 'UNPAID', due_date: isoDay(-1) });
    assert.equal(invoice.status, 'OVERDUE');
    assert.equal(invoice.amount, 500000);
  });
  test('hóa đơn UNPAID còn hạn giữ nguyên trạng thái', () => {
    assert.equal(mapInvoice({ status: 'UNPAID', due_date: isoDay(5), amount: 1 }).status, 'UNPAID');
  });
  test('hóa đơn đã thanh toán không bị đổi thành quá hạn', () => {
    assert.equal(mapInvoice({ status: 'PAID', due_date: isoDay(-30), amount: 1 }).status, 'PAID');
  });
});

describe('mappers.mapDriverLicense', () => {
  test('GPLX ACTIVE đã quá ngày hết hạn được trả về EXPIRED', () => {
    assert.equal(mapDriverLicense({ status: 'ACTIVE', expiry_date: '2022-09-20' }).status, 'EXPIRED');
  });
  test('GPLX không thời hạn (A1) vẫn ACTIVE', () => {
    assert.equal(mapDriverLicense({ status: 'ACTIVE', expiry_date: null }).status, 'ACTIVE');
  });
  test('GPLX bị tước (SUSPENDED) giữ nguyên trạng thái', () => {
    assert.equal(mapDriverLicense({ status: 'SUSPENDED', expiry_date: '2020-01-01' }).status, 'SUSPENDED');
  });
});

describe('mappers.mapViolation / mapCamera', () => {
  test('biển số ưu tiên: biển đăng ký > biển đã sửa > biển AI đọc', () => {
    assert.equal(mapViolation({ license_plate: '51A-602.16', corrected_plate_text: 'X', detected_plate_text: 'Y' }).licensePlate, '51A-602.16');
    assert.equal(mapViolation({ corrected_plate_text: 'X', detected_plate_text: 'Y' }).licensePlate, 'X');
    assert.equal(mapViolation({ detected_plate_text: 'Y' }).licensePlate, 'Y');
  });
  test('giá trị mặc định: nguồn AI, độ tin cậy 0; plate_box JSON được parse', () => {
    const v = mapViolation({ detected_plate_text: 'Y', plate_box: '{"x1":1,"y1":2,"x2":3,"y2":4}' });
    assert.equal(v.source, 'AI');
    assert.equal(v.ocrConfidence, 0);
    assert.deepEqual(v.plateBox, { x1: 1, y1: 2, x2: 3, y2: 4 });
  });
  test('mapCamera đổi toạ độ chuỗi sang số và cờ monitoring sang boolean', () => {
    const cam = mapCamera({ id: 'cam-001', latitude: '16.0544', longitude: '', monitoring: 1, stop_line: null });
    assert.equal(cam.latitude, 16.0544);
    assert.equal(cam.longitude, null);
    assert.equal(cam.monitoring, true);
    assert.equal(cam.stopLine, null);
  });
});

describe('Xử lý lỗi trùng dữ liệu MySQL', () => {
  test('dupMessage trả thông báo tiếng Việt theo cột bị trùng', () => {
    assert.equal(dupMessage({ sqlMessage: "Duplicate entry 'x' for key 'users.users_national_id_unique'" }), 'Số CCCD đã tồn tại trong hệ thống.');
    assert.equal(dupMessage({ sqlMessage: "for key 'users_phone_unique'" }), 'Số điện thoại đã được sử dụng.');
    assert.equal(dupMessage({ sqlMessage: "for key 'vehicles_license_plate_unique'" }), 'Biển số xe đã được đăng ký.');
    assert.equal(dupMessage({ sqlMessage: 'khác' }, 'Mặc định'), 'Mặc định');
  });
  test('isDup / isDupPrimary nhận diện đúng lỗi ER_DUP_ENTRY', () => {
    assert.equal(isDup({ code: 'ER_DUP_ENTRY' }), true);
    assert.equal(isDup({ errno: 1062 }), true);
    assert.equal(isDup({ code: 'ER_PARSE_ERROR' }), false);
    assert.equal(isDupPrimary({ code: 'ER_DUP_ENTRY', sqlMessage: "for key 'users.PRIMARY'" }), true);
    assert.equal(isDupPrimary({ code: 'ER_DUP_ENTRY', sqlMessage: "for key 'users_email_unique'" }), false);
  });
});

describe('normalizePlate', () => {
  test('bỏ khoảng trắng, dấu chấm, gạch ngang và viết hoa', () => {
    assert.equal(normalizePlate(' 51a-602.16 '), '51A60216');
    assert.equal(normalizePlate('75G1 - 076.82'), '75G107682');
    assert.equal(normalizePlate(null), '');
  });
});

describe('roleMiddleware', () => {
  test('vai trò hợp lệ được đi tiếp', () => {
    let called = false;
    const res = mockRes();
    requireRoles('OFFICER', 'ADMIN')({ user: { role: 'ADMIN' } }, res, () => { called = true; });
    assert.equal(called, true);
  });
  test('sai vai trò hoặc chưa đăng nhập bị chặn với mã 403', () => {
    for (const req of [{ user: { role: 'CITIZEN' } }, {}]) {
      const res = mockRes();
      let called = false;
      requireRoles('OFFICER')(req, res, () => { called = true; });
      assert.equal(called, false);
      assert.equal(res.statusCode, 403);
    }
  });
});

describe('authMiddleware', () => {
  test('thiếu header Authorization trả 401', async () => {
    const res = mockRes();
    await authMiddleware({ headers: {} }, res, () => assert.fail('không được gọi next'));
    assert.equal(res.statusCode, 401);
    assert.match(res.body.message, /Thiếu Token/);
  });
  test('token sai chữ ký hoặc hết hạn trả 401', async () => {
    const forged = jwt.sign({ id: 'user-admin-001', role: 'ADMIN' }, 'sai_khoa_bi_mat');
    const expired = jwt.sign({ id: 'x', role: 'ADMIN', exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET || 'super_secret_key_traffic_app');
    for (const token of [forged, expired, 'khong-phai-jwt']) {
      const res = mockRes();
      await authMiddleware({ headers: { authorization: `Bearer ${token}` } }, res, () => assert.fail('không được gọi next'));
      assert.equal(res.statusCode, 401);
      assert.match(res.body.message, /không hợp lệ hoặc đã hết hạn/);
    }
  });
});

describe('Email cấp tài khoản (accountEmail)', () => {
  const { buildAccountEmail } = require('../src/services/accountEmail');
  const base = {
    fullName: 'Trần <Văn> B', email: 'b@example.test', nationalId: '001090999888', phone: '0901234567', temporaryPassword: '123456',
  };

  test('email cho công an có số hiệu, mật khẩu tạm, yêu cầu đổi mật khẩu và đường dẫn đăng nhập', () => {
    const { subject, html } = buildAccountEmail({ ...base, role: 'OFFICER', badgeNumber: 'CA-77777' });
    assert.match(subject, /tài khoản cán bộ/);
    assert.match(html, /Kính gửi đồng chí/);
    assert.match(html, /CA-77777/);
    assert.match(html, /<b>123456<\/b>/);
    assert.match(html, /001090999888/);
    assert.match(html, /đổi mật khẩu ngay ở lần đăng nhập đầu tiên/);
    assert.match(html, /\/login/);
  });

  test('email cho công dân không có số hiệu công an', () => {
    const { subject, html } = buildAccountEmail({ ...base, role: 'CITIZEN', badgeNumber: 'CA-1' });
    assert.match(subject, /Cổng dịch vụ công/);
    assert.doesNotMatch(html, /Số hiệu công an/);
  });

  test('họ tên được escape HTML', () => {
    const { html } = buildAccountEmail({ ...base, role: 'OFFICER' });
    assert.ok(!html.includes('<Văn>'));
    assert.match(html, /&#60;Văn&#62;/);
  });
});
