/**
 * notifications.js
 *
 * Gửi thông báo vi phạm cho chủ phương tiện sau khi cán bộ xác minh:
 * luôn lưu thông báo trong ứng dụng (APP_PUSH), gửi thêm email nếu công dân có email và hệ thống đã cấu hình.
 */

const crypto = require('crypto');
const db = require('../db/knex');
const { sendMail, isEmailConfigured } = require('./mailer');

const VIOLATION_LABELS = {
  RED_LIGHT: 'Vượt đèn đỏ',
  WRONG_LANE: 'Đi sai làn đường',
  SPEEDING: 'Chạy quá tốc độ',
  ILLEGAL_PARKING: 'Đỗ xe sai quy định',
  HELMET_LESS: 'Không đội mũ bảo hiểm',
  WRONG_WAY: 'Đi ngược chiều',
};

function formatDateTime(value) {
  return new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function mapNotification(row) {
  return {
    id: row.id,
    violationId: row.violation_id ?? null,
    invoiceId: row.invoice_id ?? null,
    title: row.title,
    message: row.message,
    isRead: Boolean(row.is_read),
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
  };
}

/**
 * Ghi thông báo "vi phạm đã được xác minh" cho chủ phương tiện vào bảng notifications.
 *
 * Truyền trx để chạy chung giao dịch với lệnh cập nhật vi phạm: nếu ghi thông báo lỗi
 * thì cả thao tác duyệt bị rollback, không còn trường hợp vi phạm đã duyệt mà công dân không được báo.
 * Hàm ném lỗi khi ghi DB thất bại (để giao dịch rollback).
 *
 * Trả về dữ liệu để gửi email (gọi sendViolationEmail SAU khi giao dịch commit),
 * hoặc null nếu chưa xác định được chủ xe / đã thông báo trước đó.
 */
async function createViolationNotification(violationId, trx = db) {
  const row = await trx('violations as v')
    .join('vehicles as veh', 'veh.id', 'v.vehicle_id')
    .join('users as u', 'u.id', 'veh.owner_id')
    .leftJoin('cameras as c', 'c.id', 'v.camera_id')
    .leftJoin('fines as f', 'f.violation_type', 'v.violation_type')
    .where('v.id', violationId)
    .select(
      'v.id',
      'v.violation_type',
      'v.detected_at',
      'v.corrected_plate_text',
      'v.detected_plate_text',
      'v.source',
      'v.verified_by',
      'veh.license_plate',
      'u.id as user_id',
      'u.full_name',
      'u.email',
      'c.location_name',
      'f.title as fine_title',
    )
    .first();
  // Chưa xác định được chủ phương tiện thì chưa có ai để thông báo
  if (!row) return null;

  const already = await trx('notifications').where({ user_id: row.user_id, violation_id: row.id }).first();
  if (already) return null;

  const plate = row.license_plate || row.corrected_plate_text || row.detected_plate_text;
  const typeLabel = row.fine_title || VIOLATION_LABELS[row.violation_type] || row.violation_type;
  const place = row.location_name ? ` tại ${row.location_name}` : '';
  const title = `Thông báo vi phạm: ${typeLabel}`;
  const message = `Phương tiện biển số ${plate} vi phạm lỗi "${typeLabel}" lúc ${formatDateTime(row.detected_at)}${place}. `
    + (row.source === 'AI' && !row.verified_by
      ? 'Vi phạm đã được hệ thống tự động xác minh (nhận dạng biển số với độ tin cậy cao). '
      : 'Vi phạm đã được cán bộ CSGT xác minh. ')
    + 'Vui lòng xem chi tiết và hình ảnh bằng chứng trên Cổng dịch vụ công.';

  await trx('notifications').insert({
    id: crypto.randomUUID(),
    user_id: row.user_id,
    violation_id: row.id,
    channel: 'APP_PUSH',
    title,
    message,
    status: 'SENT',
    sent_at: new Date(),
    is_read: false,
    created_at: new Date(),
  });

  return {
    userId: row.user_id,
    violationId: row.id,
    email: row.email,
    fullName: row.full_name,
    title,
    message,
  };
}

/**
 * Gửi email thông báo vi phạm. Chỉ gọi sau khi giao dịch đã commit:
 * email đã gửi đi thì không thu hồi được, nên không được nằm trong giao dịch có thể rollback.
 * Không ném lỗi; gửi thất bại thì ghi một bản ghi EMAIL/FAILED để tra cứu.
 */
function sendViolationEmail(payload) {
  if (!isEmailConfigured || !payload?.email) return;
  const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
  const link = `${baseUrl}/citizen/violations/${payload.violationId}`;
  sendMail({
    to: payload.email,
    subject: payload.title,
    html: `
      <h3>Xin chào ${escapeHtml(payload.fullName)},</h3>
      <p>${escapeHtml(payload.message)}</p>
      <p><a href="${link}" target="_blank">Xem chi tiết vi phạm</a></p>
      <p>Trân trọng,<br/>Lực lượng Cảnh sát Giao thông</p>
    `,
  }).catch((error) => {
    console.error('Send violation email error:', error.message);
    db('notifications').insert({
      id: crypto.randomUUID(),
      user_id: payload.userId,
      violation_id: payload.violationId,
      channel: 'EMAIL',
      title: payload.title,
      message: payload.message,
      status: 'FAILED',
      error_log: error.message,
      is_read: true,
      created_at: new Date(),
    }).catch(() => {});
  });
}

/**
 * Ghi thông báo liên quan tới một hóa đơn (xác nhận / từ chối báo nộp phạt) cho công dân.
 * Truyền trx để chạy chung giao dịch với lệnh cập nhật; trả dữ liệu để gửi email sau khi commit.
 */
async function createInvoiceNotification({ userId, invoiceId, title, message }, trx = db) {
  const user = await trx('users').where('id', userId).select('id', 'full_name', 'email').first();
  if (!user) return null;
  await trx('notifications').insert({
    id: crypto.randomUUID(),
    user_id: user.id,
    invoice_id: invoiceId,
    channel: 'APP_PUSH',
    title,
    message,
    status: 'SENT',
    sent_at: new Date(),
    is_read: false,
    created_at: new Date(),
  });
  return { userId: user.id, invoiceId, email: user.email, fullName: user.full_name, title, message };
}

/** Gửi email về hóa đơn, chỉ gọi sau khi commit, không ném lỗi. */
function sendInvoiceEmail(payload) {
  if (!isEmailConfigured || !payload?.email) return;
  const baseUrl = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
  const link = `${baseUrl}/citizen/invoices/${payload.invoiceId}`;
  sendMail({
    to: payload.email,
    subject: payload.title,
    html: `
      <h3>Xin chào ${escapeHtml(payload.fullName)},</h3>
      <p>${escapeHtml(payload.message)}</p>
      <p><a href="${link}" target="_blank">Xem biên lai</a></p>
      <p>Trân trọng,<br/>Lực lượng Cảnh sát Giao thông</p>
    `,
  }).catch((error) => {
    console.error('Send invoice email error:', error.message);
  });
}

module.exports = {
  createViolationNotification,
  sendViolationEmail,
  createInvoiceNotification,
  sendInvoiceEmail,
  mapNotification,
};
