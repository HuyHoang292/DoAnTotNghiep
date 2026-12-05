// Tạo tài khoản cán bộ công an, gửi email tài khoản và mật khẩu tạm thời
const bcrypt = require('bcryptjs');
const db = require('../../db/knex');
const { mapOwner } = require('../../utils/mappers');
const { sendAccountCreatedEmail } = require('../../services/accountEmail');
const { now, dupMessage, isDup, isDupPrimary } = require('../officer/helpers');
const { getClientIp } = require('./helpers');

const DEFAULT_OFFICER_PASSWORD = '123456';
const OFFICER_ID_PREFIX = 'user-officer-';

async function nextOfficerId(trx = db) {
  const row = await trx('users')
    .whereRaw('id REGEXP ?', [`^${OFFICER_ID_PREFIX}[0-9]+$`])
    .max({ last: trx.raw('CAST(SUBSTRING(id, ?) AS UNSIGNED)', [OFFICER_ID_PREFIX.length + 1]) })
    .first();
  const next = Number(row?.last || 0) + 1;
  return `${OFFICER_ID_PREFIX}${String(next).padStart(3, '0')}`;
}

exports.createOfficer = async (req, res) => {
  try {
    const fullName = String(req.body?.fullName || '').trim();
    const nationalId = String(req.body?.nationalId || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const badgeNumber = String(req.body?.badgeNumber || '').trim().toUpperCase();
    const gender = String(req.body?.gender || 'MALE').trim().toUpperCase();
    const dateOfBirth = String(req.body?.dateOfBirth || '').trim();
    const address = String(req.body?.address || '').trim();
    const ward = String(req.body?.ward || '').trim();
    const city = String(req.body?.city || '').trim();
    const province = String(req.body?.province || '').trim();

    if (!fullName || !nationalId || !phone || !email || !badgeNumber) {
      return res.status(400).json({ message: 'Vui lòng nhập họ tên, CCCD, email, số điện thoại và số hiệu công an.' });
    }
    if (!/^\d{12}$/.test(nationalId)) {
      return res.status(400).json({ message: 'Số CCCD phải gồm đúng 12 chữ số.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Email không hợp lệ.' });
    }
    if (!/^0\d{9}$/.test(phone)) {
      return res.status(400).json({ message: 'Số điện thoại phải gồm 10 chữ số và bắt đầu bằng 0.' });
    }

    const existingEmail = await db('users').where('email', email).first();
    if (existingEmail) {
      return res.status(409).json({ message: 'Email đã được sử dụng bởi tài khoản khác.' });
    }
    const existingBadge = await db('users').where('badge_number', badgeNumber).first();
    if (existingBadge) {
      return res.status(409).json({ message: 'Số hiệu công an đã tồn tại.' });
    }

    const passwordHash = await bcrypt.hash(DEFAULT_OFFICER_PASSWORD, 10);
    const officerRow = {
      full_name: fullName,
      national_id: nationalId,
      email,
      phone,
      date_of_birth: dateOfBirth || null,
      gender: gender || null,
      address: address || null,
      ward: ward || null,
      city: city || null,
      province: province || null,
      password_hash: passwordHash,
      role: 'OFFICER',
      status: 'ACTIVE',
      badge_number: badgeNumber,
      must_change_password: true,
      password_changed: false,
      created_by: req.user?.id || null,
      created_at: now(),
      updated_at: now(),
    };

    // Mã cán bộ dạng user-officer-???; tạo đồng thời có thể trùng mã thì lấy mã kế tiếp
    let id;
    for (let attempt = 0; ; attempt += 1) {
      id = await nextOfficerId();
      try {
        await db('users').insert({ id, ...officerRow });
        break;
      } catch (error) {
        if (!isDupPrimary(error) || attempt >= 4) throw error;
      }
    }

    await db('audit_logs').insert({
      user_id: req.user.id,
      action: 'CREATE_OFFICER',
      target_table: 'users',
      target_id: id,
      new_data: JSON.stringify({ badgeNumber, email }),
      ip_address: getClientIp(req),
    });

    // Gửi tài khoản và mật khẩu tạm thời tới email của cán bộ (không chờ, lỗi gửi chỉ ghi log)
    const emailSent = sendAccountCreatedEmail({
      role: 'OFFICER', fullName, email, nationalId, phone, badgeNumber, temporaryPassword: DEFAULT_OFFICER_PASSWORD,
    });

    const created = await db('users').where('id', id).first();
    return res.status(201).json({
      user: { ...mapOwner(created), badgeNumber: created.badge_number },
      temporaryPassword: DEFAULT_OFFICER_PASSWORD,
      emailSent,
      message: emailSent
        ? `Đã tạo tài khoản công an ${fullName} và gửi thông tin đăng nhập tới ${email}.`
        : `Đã tạo tài khoản công an ${fullName}. Chưa gửi được email, mật khẩu tạm thời: ${DEFAULT_OFFICER_PASSWORD}`,
    });
  } catch (error) {
    console.error('Admin create officer error:', error);
    if (isDup(error)) {
      return res.status(409).json({ message: dupMessage(error, 'Thông tin cán bộ bị trùng.') });
    }
    return res.status(500).json({ message: 'Không thể tạo tài khoản công an.' });
  }
};
