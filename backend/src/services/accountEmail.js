/**
 * accountEmail.js
 *
 * Email thông báo tài khoản và mật khẩu tạm thời khi tài khoản được tạo:
 *  - Công dân: cán bộ công an đăng ký hộ (officer/citizensController.createCitizen).
 *  - Công an: quản trị viên tạo (adminController.createOfficer).
 * Gửi qua services/mailer (Gmail API khi deploy trên Render). Gửi không chặn phản hồi API:
 * lỗi gửi mail chỉ ghi log, tài khoản vẫn được tạo và mật khẩu tạm vẫn trả về cho người tạo.
 */

const { sendMail, isEmailConfigured } = require('./mailer');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function loginUrl() {
  return `${(process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '')}/login`;
}

/**
 * Dựng tiêu đề và nội dung email.
 *   role               'CITIZEN' | 'OFFICER'
 *   fullName, email, nationalId, phone
 *   badgeNumber        số hiệu công an (chỉ với OFFICER)
 *   temporaryPassword  mật khẩu tạm, bắt buộc đổi ở lần đăng nhập đầu
 */
function buildAccountEmail({ role, fullName, email, nationalId, phone, badgeNumber, temporaryPassword }) {
  const url = loginUrl();
  const name = escapeHtml(fullName);
  const isOfficer = role === 'OFFICER';

  const subject = isOfficer
    ? 'Thông báo cấp tài khoản cán bộ – Hệ thống quản lý vi phạm giao thông'
    : 'Thông báo cấp tài khoản Cổng dịch vụ công CSGT';

  const intro = isOfficer
    ? '<p>Quản trị viên đã cấp cho đồng chí tài khoản cán bộ trên Hệ thống quản lý vi phạm giao thông.</p>'
    : '<p>Tài khoản Cổng dịch vụ công của bạn đã được cơ quan Công an đăng ký thành công.</p>';

  const rows = [
    `<li>Tên đăng nhập (CCCD, số điện thoại hoặc email): <b>${escapeHtml(nationalId)}</b>, `
      + `<b>${escapeHtml(phone)}</b> hoặc <b>${escapeHtml(email)}</b></li>`,
  ];
  if (isOfficer && badgeNumber) rows.push(`<li>Số hiệu công an: <b>${escapeHtml(badgeNumber)}</b></li>`);
  rows.push(`<li>Mật khẩu tạm thời: <b>${escapeHtml(temporaryPassword)}</b></li>`);

  const html = `
    <h3>${isOfficer ? 'Kính gửi đồng chí' : 'Xin chào'} ${name},</h3>
    ${intro}
    <p><b>Thông tin đăng nhập:</b></p>
    <ul>${rows.join('')}</ul>
    <p>Vì lý do bảo mật, hệ thống sẽ yêu cầu ${isOfficer ? 'đồng chí' : 'bạn'} <b>đổi mật khẩu ngay ở lần đăng nhập đầu tiên</b>.
       Không chia sẻ mật khẩu cho bất kỳ ai.</p>
    <p>Đăng nhập tại: <a href="${escapeHtml(url)}" target="_blank">${escapeHtml(url)}</a></p>
    <p>Trân trọng,<br/>${isOfficer ? 'Quản trị viên hệ thống' : 'Lực lượng Cảnh sát Giao thông'}</p>
  `;
  return { subject, html };
}

/**
 * Gửi email cấp tài khoản (không chờ). Trả về true nếu đã đưa vào gửi, false nếu chưa cấu hình email
 * hoặc người dùng không có email.
 */
function sendAccountCreatedEmail(account) {
  if (!isEmailConfigured || !account?.email) return false;
  const { subject, html } = buildAccountEmail(account);
  sendMail({ to: account.email, subject, html })
    .then(() => console.log(`Đã gửi email cấp tài khoản (${account.role}) tới:`, account.email))
    .catch((error) => console.error(`Lỗi gửi email cấp tài khoản (${account.role}):`, error.message));
  return true;
}

/** Email chứa mã OTP đặt lại mật khẩu (chức năng quên mật khẩu). */
function buildPasswordResetOtpEmail({ fullName, otp, minutes }) {
  const subject = 'Mã OTP đặt lại mật khẩu – Cổng dịch vụ công CSGT';
  const html = `
    <h3>Xin chào ${escapeHtml(fullName)},</h3>
    <p>Hệ thống nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn.</p>
    <p>Mã OTP của bạn là:</p>
    <p style="font-size:28px;font-weight:bold;letter-spacing:6px;">${escapeHtml(otp)}</p>
    <p>Mã có hiệu lực trong <b>${escapeHtml(minutes)} phút</b> và chỉ dùng được một lần.
       Không chia sẻ mã này cho bất kỳ ai, kể cả người tự xưng là cán bộ.</p>
    <p>Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này; mật khẩu hiện tại vẫn giữ nguyên.</p>
    <p>Trân trọng,<br/>Lực lượng Cảnh sát Giao thông</p>
  `;
  return { subject, html };
}

module.exports = { buildAccountEmail, sendAccountCreatedEmail, buildPasswordResetOtpEmail };
