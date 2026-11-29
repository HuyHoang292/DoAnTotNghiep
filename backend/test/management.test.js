/**
 * Kiểm thử tích hợp chức năng quản lý của cán bộ:
 * cấp tài khoản công dân, đăng ký phương tiện, sang tên và quản lý giấy phép lái xe.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setupIntegration, login, ACCOUNTS } = require('./helpers');

let ctx;
let officer;

const NEW_CITIZEN = {
  fullName: 'Trần Thị Kiểm Thử',
  nationalId: '048300000123',
  phone: '0912345678',
  email: 'kiemthu.congdan@example.com',
  gender: 'FEMALE',
  dateOfBirth: '2000-06-15',
  address: '12 Nguyễn Văn Linh',
  ward: 'Nam Dương',
  city: 'Quận Hải Châu',
  province: 'Đà Nẵng',
};

before(async () => {
  ctx = await setupIntegration();
  officer = await login(ctx.api, ACCOUNTS.officer);
});
after(async () => { await ctx?.teardown(); });

describe('Cấp tài khoản công dân', () => {
  test('thiếu họ tên, CCCD, email hoặc số điện thoại trả 400', async () => {
    const res = await ctx.api('POST', '/api/officer/citizens', { token: officer, body: { fullName: 'A' } });
    assert.equal(res.status, 400);
  });

  test('email đã được dùng trả 409', async () => {
    const res = await ctx.api('POST', '/api/officer/citizens', {
      token: officer,
      body: { ...NEW_CITIZEN, email: 'officer@traffic.gov.vn' },
    });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /Email đã được sử dụng/);
  });

  test('CCCD đã tồn tại trả 409 với thông báo rõ ràng', async () => {
    const res = await ctx.api('POST', '/api/officer/citizens', {
      token: officer,
      body: { ...NEW_CITIZEN, nationalId: ACCOUNTS.citizen1 },
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.message, 'Số CCCD đã tồn tại trong hệ thống.');
  });

  test('tạo công dân hợp lệ: mã tăng dần, mật khẩu tạm 123456, bắt buộc đổi mật khẩu', async () => {
    const res = await ctx.api('POST', '/api/officer/citizens', { token: officer, body: NEW_CITIZEN });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.id, 'user-citizen-004');
    assert.equal(res.body.user.role, 'CITIZEN');
    assert.equal(res.body.user.province, 'Đà Nẵng');
    assert.equal(res.body.temporaryPassword, '123456');

    const loginRes = await ctx.api('POST', '/api/auth/login', { body: { username: NEW_CITIZEN.phone, password: '123456' } });
    assert.equal(loginRes.status, 200);
    assert.equal(Boolean(loginRes.body.user.mustChangePassword), true);
  });

  test('danh sách công dân có số lần đăng nhập và GPLX của từng người', async () => {
    const res = await ctx.api('GET', '/api/officer/citizens', { token: officer });
    assert.equal(res.status, 200);
    assert.equal(res.body.users.length, 4);
    const created = res.body.users.find((u) => u.id === 'user-citizen-004');
    assert.equal(created.loginCount, 1);
    const citizen1 = res.body.users.find((u) => u.id === 'user-citizen-001');
    assert.deepEqual(citizen1.driverLicenses.map((l) => l.licenseClass).sort(), ['A1', 'B2']);
  });

  test('cập nhật công dân: rỗng trả 400, đổi số điện thoại thành công', async () => {
    const empty = await ctx.api('PATCH', '/api/officer/citizens/user-citizen-004', { token: officer, body: {} });
    assert.equal(empty.status, 400);
    const res = await ctx.api('PATCH', '/api/officer/citizens/user-citizen-004', { token: officer, body: { phone: '0912000999' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.phone, '0912000999');
  });
});

describe('Đăng ký và sang tên phương tiện', () => {
  let vehicleId;

  test('thiếu thông tin bắt buộc hoặc loại xe không hợp lệ trả 400', async () => {
    const missing = await ctx.api('POST', '/api/officer/vehicles', { token: officer, body: { licensePlate: '43A-123.45' } });
    assert.equal(missing.status, 400);
    const badType = await ctx.api('POST', '/api/officer/vehicles', {
      token: officer,
      body: { licensePlate: '43A-123.45', ownerId: 'user-citizen-004', vehicleType: 'TAU_BAY', registeredAt: '2026-01-01' },
    });
    assert.equal(badType.status, 400);
  });

  test('chủ sở hữu không phải công dân trả 400', async () => {
    const res = await ctx.api('POST', '/api/officer/vehicles', {
      token: officer,
      body: { licensePlate: '43A-123.45', ownerId: 'user-officer-001', vehicleType: 'CAR', registeredAt: '2026-01-01' },
    });
    assert.equal(res.status, 400);
  });

  test('đăng ký phương tiện hợp lệ, trạng thái chờ công dân xác nhận', async () => {
    const res = await ctx.api('POST', '/api/officer/vehicles', {
      token: officer,
      body: {
        licensePlate: '43a-123.45', ownerId: 'user-citizen-004', vehicleType: 'CAR',
        brand: 'VinFast', model: 'VF 8', color: 'Xanh', registeredAt: '2026-01-01',
      },
    });
    assert.equal(res.status, 201);
    vehicleId = res.body.vehicle.id;
    assert.equal(res.body.vehicle.licensePlate, '43A-123.45');
    assert.equal(res.body.vehicle.verificationStatus, 'PENDING');
  });

  test('biển số đã đăng ký trả 409', async () => {
    const res = await ctx.api('POST', '/api/officer/vehicles', {
      token: officer,
      body: { licensePlate: '51A-602.16', ownerId: 'user-citizen-004', vehicleType: 'CAR', registeredAt: '2026-01-01' },
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.message, 'Biển số xe đã được đăng ký.');
  });

  test('sang tên: chủ mới trùng chủ cũ trả 400, chủ mới hợp lệ thành công', async () => {
    const same = await ctx.api('POST', `/api/officer/vehicles/${vehicleId}/transfer`, { token: officer, body: { ownerId: 'user-citizen-004' } });
    assert.equal(same.status, 400);
    const res = await ctx.api('POST', `/api/officer/vehicles/${vehicleId}/transfer`, { token: officer, body: { ownerId: 'user-citizen-002' } });
    assert.equal(res.status, 200);
    const row = await ctx.db('vehicles').where('id', vehicleId).first();
    assert.equal(row.owner_id, 'user-citizen-002');
  });
});

describe('Giấy phép lái xe', () => {
  let licenseId;

  test('số GPLX không đủ 12 chữ số hoặc hạng không hợp lệ trả 400', async () => {
    const badNumber = await ctx.api('POST', '/api/officer/citizens/user-citizen-004/driver-licenses', {
      token: officer, body: { licenseNumber: '123', licenseClass: 'B', issueDate: '2025-01-01' },
    });
    assert.equal(badNumber.status, 400);
    const badClass = await ctx.api('POST', '/api/officer/citizens/user-citizen-004/driver-licenses', {
      token: officer, body: { licenseNumber: '790999000111', licenseClass: 'Z9', issueDate: '2025-01-01' },
    });
    assert.equal(badClass.status, 400);
  });

  test('ngày hết hạn trước ngày cấp trả 400', async () => {
    const res = await ctx.api('POST', '/api/officer/citizens/user-citizen-004/driver-licenses', {
      token: officer, body: { licenseNumber: '790999000111', licenseClass: 'B', issueDate: '2025-01-01', expiryDate: '2024-01-01' },
    });
    assert.equal(res.status, 400);
  });

  test('cấp GPLX hợp lệ cho công dân', async () => {
    const res = await ctx.api('POST', '/api/officer/citizens/user-citizen-004/driver-licenses', {
      token: officer, body: { licenseNumber: '790999000111', licenseClass: 'B', issueDate: '2025-01-01', expiryDate: '2035-01-01', issuedBy: 'Sở GTVT Đà Nẵng' },
    });
    assert.equal(res.status, 201);
    licenseId = res.body.license.id;
    assert.equal(res.body.license.status, 'ACTIVE');
  });

  test('cấp trùng hạng bằng cho cùng công dân trả 409', async () => {
    const res = await ctx.api('POST', '/api/officer/citizens/user-citizen-004/driver-licenses', {
      token: officer, body: { licenseNumber: '790999000222', licenseClass: 'B', issueDate: '2025-02-01' },
    });
    assert.equal(res.status, 409);
  });

  test('tước GPLX (SUSPENDED) rồi xoá GPLX', async () => {
    const suspend = await ctx.api('PATCH', `/api/officer/driver-licenses/${licenseId}`, { token: officer, body: { status: 'SUSPENDED' } });
    assert.equal(suspend.status, 200);
    assert.equal(suspend.body.license.status, 'SUSPENDED');

    const del = await ctx.api('DELETE', `/api/officer/driver-licenses/${licenseId}`, { token: officer });
    assert.equal(del.status, 200);
    const again = await ctx.api('DELETE', `/api/officer/driver-licenses/${licenseId}`, { token: officer });
    assert.equal(again.status, 404);
  });
});
