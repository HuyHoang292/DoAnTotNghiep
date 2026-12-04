/**
 * mailer.js
 *
 * Gửi email dùng chung cho cả hệ thống, tự chọn theo biến môi trường (ưu tiên từ trên xuống):
 * 1. Có BREVO_API_KEY → gửi qua Brevo HTTP API (cổng 443).
 * 2. Có SMTP_HOST → gửi qua SMTP đó, vd Brevo: smtp-relay.brevo.com cổng 2525
 *    (SMTP_USER = SMTP login của Brevo, SMTP_PASS = SMTP key xsmtpsib-...).
 * 3. Không có cả hai → gửi qua Gmail SMTP bằng EMAIL_USER + EMAIL_PASS (App Password), như khi chạy local.
 * Render free chặn các cổng SMTP 25/465/587, nên khi deploy dùng cách 1 hoặc cách 2 với cổng 2525.
 */

const axios = require('axios');
const nodemailer = require('nodemailer');

const SENDER_NAME = 'Cổng dịch vụ công CSGT';
// Brevo chỉ gửi được từ địa chỉ đã xác minh trong tài khoản Brevo
const SENDER_EMAIL = process.env.EMAIL_FROM || process.env.EMAIL_USER;

const useBrevo = Boolean(process.env.BREVO_API_KEY);

function createSmtpTransporter() {
  if (useBrevo) return null;
  if (process.env.SMTP_HOST) {
    const port = Number(process.env.SMTP_PORT) || 2525;
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
    return nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    });
  }
  return null;
}

const smtpTransporter = createSmtpTransporter();

const isEmailConfigured = Boolean(SENDER_EMAIL && (useBrevo || smtpTransporter));

/** Mô tả kênh gửi email đang dùng, để ghi log lúc khởi động (không in API key / mật khẩu). */
function describeMailMode() {
  if (!isEmailConfigured) {
    const missing = [];
    if (!SENDER_EMAIL) missing.push('EMAIL_FROM hoặc EMAIL_USER');
    if (!useBrevo && !smtpTransporter) missing.push('BREVO_API_KEY, SMTP_HOST hoặc EMAIL_USER + EMAIL_PASS');
    return `TẮT - chưa cấu hình, thiếu: ${missing.join('; ')}. Mọi email sẽ bị bỏ qua.`;
  }
  if (useBrevo) return `Brevo HTTP API, người gửi: ${SENDER_EMAIL}`;
  if (process.env.SMTP_HOST) {
    const port = Number(process.env.SMTP_PORT) || 2525;
    return `SMTP ${process.env.SMTP_HOST}:${port}, người gửi: ${SENDER_EMAIL}`;
  }
  return `Gmail SMTP (${SENDER_EMAIL}) - lưu ý: Render free chặn cổng SMTP, nên dùng BREVO_API_KEY khi deploy`;
}

/** Trả về Promise; ném lỗi nếu gửi thất bại hoặc chưa cấu hình email. */
async function sendMail({ to, subject, html }) {
  if (!isEmailConfigured) throw new Error('Chưa cấu hình gửi email.');

  if (useBrevo) {
    try {
      await axios.post('https://api.brevo.com/v3/smtp/email', {
        sender: { name: SENDER_NAME, email: SENDER_EMAIL },
        to: [{ email: to }],
        subject,
        htmlContent: html,
      }, {
        headers: { 'api-key': process.env.BREVO_API_KEY },
        timeout: 15000,
      });
    } catch (error) {
      // Lấy thông báo lỗi của Brevo (vd: sender chưa xác minh, sai API key) cho dễ tra trong log
      const detail = error.response?.data?.message || error.message;
      throw new Error(`Brevo: ${detail}`);
    }
    return;
  }

  await smtpTransporter.sendMail({
    from: `"${SENDER_NAME}" <${SENDER_EMAIL}>`,
    to,
    subject,
    html,
  });
}

module.exports = { sendMail, isEmailConfigured, describeMailMode };
