/**
 * Quên mật khẩu bằng mã OTP gửi qua email:
 *   POST /api/auth/forgot-password   { email }                     → gửi mã OTP 6 chữ số
 *   POST /api/auth/verify-otp        { email, otp }                → đúng mã thì trả resetToken
 *   POST /api/auth/reset-password    { resetToken, newPassword }   → đặt mật khẩu mới
 *
 * Không tiết lộ email có thuộc tài khoản nào hay không: bước gửi mã luôn trả cùng một thông báo,
 * bước xác thực trả cùng một lỗi cho email lạ và mã sai.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db/knex');
const { sendMail, isEmailConfigured } = require('../services/mailer');
const { buildPasswordResetOtpEmail } = require('../services/accountEmail');

const OTP_TTL_MINUTES = 10;
const RESET_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_AFTER_SECONDS = 60;
const MIN_PASSWORD_LENGTH = 6;

const SENT_MESSAGE = 'Nếu email thuộc một tài khoản đang hoạt động, mã OTP đã được gửi tới email đó.';
const INVALID_OTP_MESSAGE = 'Mã OTP không đúng hoặc đã hết hạn.';

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const minutesFromNow = (minutes) => new Date(Date.now() + minutes * 60 * 1000);

/** Yêu cầu mới nhất còn dùng được (chưa đặt mật khẩu, chưa hết hạn) của một tài khoản. */
function latestOpenRequest(userId) {
  return db('password_resets')
    .where({ user_id: userId })
    .whereNull('used_at')
    .where('expires_at', '>', new Date())
    .orderBy('id', 'desc')
    .first();
}

exports.forgotPassword = async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Vui lòng nhập email hợp lệ.' });
    }
    if (!isEmailConfigured) {
      return res.status(503).json({ message: 'Hệ thống chưa cấu hình gửi email, chưa thể đặt lại mật khẩu.' });
    }

    const user = await db('users').where('email', email).first();
    if (!user || user.status !== 'ACTIVE') {
      return res.json({ message: SENT_MESSAGE, expiresInMinutes: OTP_TTL_MINUTES });
    }

    const previous = await latestOpenRequest(user.id);
    if (previous) {
      const waited = (Date.now() - new Date(previous.created_at).getTime()) / 1000;
      if (waited < RESEND_AFTER_SECONDS) {
        const wait = Math.ceil(RESEND_AFTER_SECONDS - waited);
        return res.status(429).json({ message: `Vui lòng chờ ${wait} giây trước khi yêu cầu mã mới.` });
      }
    }

    const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    // Mã mới thay thế mọi mã cũ chưa dùng
    await db('password_resets').where({ user_id: user.id }).whereNull('used_at').update({ used_at: new Date() });
    const [id] = await db('password_resets').insert({
      user_id: user.id,
      otp_hash: await bcrypt.hash(otp, 10),
      expires_at: minutesFromNow(OTP_TTL_MINUTES),
      created_at: new Date(),
    });

    try {
      const { subject, html } = buildPasswordResetOtpEmail({ fullName: user.full_name, otp, minutes: OTP_TTL_MINUTES });
      await sendMail({ to: user.email, subject, html });
    } catch (error) {
      console.error('Lỗi gửi email OTP quên mật khẩu:', error.message);
      await db('password_resets').where({ id }).del();
      return res.status(502).json({ message: 'Không gửi được email chứa mã OTP. Vui lòng thử lại sau.' });
    }

    return res.json({ message: SENT_MESSAGE, expiresInMinutes: OTP_TTL_MINUTES });
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ nội bộ.' });
  }
};

exports.verifyOtp = async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const otp = String(req.body?.otp || '').trim();
    if (!email || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ message: 'Mã OTP gồm đúng 6 chữ số.' });
    }

    const user = await db('users').where('email', email).first();
    const request = user && user.status === 'ACTIVE' ? await latestOpenRequest(user.id) : null;
    if (!request || request.verified_at) {
      return res.status(400).json({ message: INVALID_OTP_MESSAGE });
    }

    if (!(await bcrypt.compare(otp, request.otp_hash))) {
      const attempts = request.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) {
        await db('password_resets').where({ id: request.id }).update({ attempts, used_at: new Date() });
        return res.status(400).json({ message: 'Nhập sai mã OTP quá 5 lần. Vui lòng yêu cầu mã mới.' });
      }
      await db('password_resets').where({ id: request.id }).update({ attempts });
      return res.status(400).json({ message: `Mã OTP không đúng. Còn ${MAX_ATTEMPTS - attempts} lần thử.` });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    await db('password_resets').where({ id: request.id }).update({
      verified_at: new Date(),
      reset_token_hash: sha256(resetToken),
      expires_at: minutesFromNow(RESET_TTL_MINUTES),
    });
    return res.json({ message: 'Xác thực mã OTP thành công.', resetToken });
  } catch (error) {
    console.error('Verify OTP error:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ nội bộ.' });
  }
};

exports.resetPassword = async (req, res) => {
  try {
    const resetToken = String(req.body?.resetToken || '');
    const newPassword = String(req.body?.newPassword || '');
    if (!resetToken) {
      return res.status(400).json({ message: 'Thiếu mã xác thực đặt lại mật khẩu.' });
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ message: `Mật khẩu mới tối thiểu ${MIN_PASSWORD_LENGTH} ký tự.` });
    }

    const request = await db('password_resets')
      .where({ reset_token_hash: sha256(resetToken) })
      .whereNotNull('verified_at')
      .whereNull('used_at')
      .where('expires_at', '>', new Date())
      .first();
    if (!request) {
      return res.status(400).json({ message: 'Phiên đặt lại mật khẩu đã hết hạn. Vui lòng yêu cầu mã OTP mới.' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await db.transaction(async (trx) => {
      await trx('users').where({ id: request.user_id }).update({
        password_hash: passwordHash,
        password_changed: true,
        must_change_password: false,
      });
      await trx('password_resets').where({ user_id: request.user_id }).whereNull('used_at').update({ used_at: new Date() });
    });

    return res.json({ message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.' });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ nội bộ.' });
  }
};
