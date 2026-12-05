/**
 * mailer.js
 *
 * Gửi email dùng chung cho cả hệ thống, tự chọn theo biến môi trường (ưu tiên từ trên xuống):
 * 1. Có GMAIL_CLIENT_ID + GMAIL_CLIENT_SECRET + GMAIL_REFRESH_TOKEN → gửi qua Gmail API (HTTPS cổng 443),
 *    người gửi là chính tài khoản Gmail đã cấp quyền (EMAIL_FROM hoặc EMAIL_USER).
 * 2. Có BREVO_API_KEY → gửi qua Brevo HTTP API (cổng 443).
 * 3. Có SMTP_HOST → gửi qua SMTP đó, vd Brevo: smtp-relay.brevo.com cổng 2525
 *    (SMTP_USER = SMTP login của Brevo, SMTP_PASS = SMTP key xsmtpsib-...).
 * 4. Không có các cách trên → gửi qua Gmail SMTP bằng EMAIL_USER + EMAIL_PASS (App Password), như khi chạy local.
 * Render free chặn các cổng SMTP 25/465/587, nên khi deploy dùng cách 1, 2 hoặc 3 với cổng 2525.
 */

const axios = require('axios');
const nodemailer = require('nodemailer');
const MailComposer = require('nodemailer/lib/mail-composer');

const SENDER_NAME = 'Cổng dịch vụ công CSGT';
// Gmail API chỉ gửi được bằng chính tài khoản đã cấp quyền; Brevo chỉ gửi được từ địa chỉ đã xác minh
const SENDER_EMAIL = process.env.EMAIL_FROM || process.env.EMAIL_USER;

const useGmailApi = Boolean(
  process.env.GMAIL_CLIENT_ID && process.env.GMAIL_CLIENT_SECRET && process.env.GMAIL_REFRESH_TOKEN,
);
const useBrevo = !useGmailApi && Boolean(process.env.BREVO_API_KEY);

function createSmtpTransporter() {
  if (useGmailApi || useBrevo) return null;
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

const isEmailConfigured = Boolean(SENDER_EMAIL && (useGmailApi || useBrevo || smtpTransporter));

/** Mô tả kênh gửi email đang dùng, để ghi log lúc khởi động (không in API key / mật khẩu). */
function describeMailMode() {
  if (!isEmailConfigured) {
    const missing = [];
    if (!SENDER_EMAIL) missing.push('EMAIL_FROM hoặc EMAIL_USER');
    if (!useGmailApi && !useBrevo && !smtpTransporter) {
      missing.push('GMAIL_CLIENT_ID + GMAIL_CLIENT_SECRET + GMAIL_REFRESH_TOKEN, BREVO_API_KEY, SMTP_HOST hoặc EMAIL_USER + EMAIL_PASS');
    }
    return `TẮT - chưa cấu hình, thiếu: ${missing.join('; ')}. Mọi email sẽ bị bỏ qua.`;
  }
  if (useGmailApi) return `Gmail API, người gửi: ${SENDER_EMAIL}`;
  if (useBrevo) return `Brevo HTTP API, người gửi: ${SENDER_EMAIL}`;
  if (process.env.SMTP_HOST) {
    const port = Number(process.env.SMTP_PORT) || 2525;
    return `SMTP ${process.env.SMTP_HOST}:${port}, người gửi: ${SENDER_EMAIL}`;
  }
  return `Gmail SMTP (${SENDER_EMAIL}) - lưu ý: Render free chặn cổng SMTP, nên dùng Gmail API khi deploy`;
}

// Access token của Gmail API sống khoảng 1 giờ; giữ lại để không xin token mới cho mỗi email
let gmailToken = { value: null, expiresAt: 0 };

async function getGmailAccessToken() {
  if (gmailToken.value && Date.now() < gmailToken.expiresAt) return gmailToken.value;
  const { data } = await axios.post('https://oauth2.googleapis.com/token', new URLSearchParams({
    client_id: process.env.GMAIL_CLIENT_ID,
    client_secret: process.env.GMAIL_CLIENT_SECRET,
    refresh_token: process.env.GMAIL_REFRESH_TOKEN,
    grant_type: 'refresh_token',
  }), { timeout: 15000 });
  gmailToken = {
    value: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) - 60) * 1000,
  };
  return gmailToken.value;
}

async function sendViaGmailApi({ to, subject, html }) {
  try {
    // Dựng thư MIME đầy đủ (tiêu đề tiếng Việt, HTML UTF-8) bằng bộ dựng của nodemailer
    const raw = await new MailComposer({
      from: { name: SENDER_NAME, address: SENDER_EMAIL },
      to,
      subject,
      html,
    }).compile().build();
    const accessToken = await getGmailAccessToken();
    await axios.post('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      raw: raw.toString('base64url'),
    }, {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 15000,
    });
  } catch (error) {
    // Lấy thông báo lỗi của Google (vd: invalid_grant khi refresh token hết hạn/bị thu hồi)
    const data = error.response?.data;
    const detail = data?.error?.message || data?.error_description || data?.error || error.message;
    if (error.response?.status === 401) gmailToken = { value: null, expiresAt: 0 };
    throw new Error(`Gmail API: ${detail}`);
  }
}

/** Trả về Promise; ném lỗi nếu gửi thất bại hoặc chưa cấu hình email. */
async function sendMail({ to, subject, html }) {
  if (!isEmailConfigured) throw new Error('Chưa cấu hình gửi email.');

  if (useGmailApi) {
    await sendViaGmailApi({ to, subject, html });
    return;
  }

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
