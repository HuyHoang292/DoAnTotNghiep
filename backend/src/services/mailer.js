/**
 * mailer.js
 *
 * Gửi email dùng chung cho cả hệ thống, tự chọn 1 trong 2 cách:
 * - Có BREVO_API_KEY → gửi qua Brevo HTTP API (cổng 443). Dùng khi deploy lên Render free,
 *   vì Render free chặn các cổng SMTP 25/465/587.
 * - Không có → gửi qua Gmail SMTP bằng EMAIL_USER + EMAIL_PASS (App Password), như khi chạy local.
 */

const axios = require('axios');
const nodemailer = require('nodemailer');

const SENDER_NAME = 'Cổng dịch vụ công CSGT';
// Brevo chỉ gửi được từ địa chỉ đã xác minh trong tài khoản Brevo
const SENDER_EMAIL = process.env.EMAIL_FROM || process.env.EMAIL_USER;

const useBrevo = Boolean(process.env.BREVO_API_KEY);
const gmailTransporter = !useBrevo && process.env.EMAIL_USER && process.env.EMAIL_PASS
  ? nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  })
  : null;

const isEmailConfigured = Boolean(SENDER_EMAIL && (useBrevo || gmailTransporter));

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

  await gmailTransporter.sendMail({
    from: `"${SENDER_NAME}" <${SENDER_EMAIL}>`,
    to,
    subject,
    html,
  });
}

module.exports = { sendMail, isEmailConfigured };
