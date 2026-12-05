/**
 * paymentReportController.js
 *
 * Nộp phạt bằng chuyển khoản VietQR, đối soát tự động qua SePay.
 *
 * Luồng:
 *  1. Công dân mở biên lai → GET /api/citizen/invoices/:id/vietqr
 *     → nhận mã VietQR (số tài khoản, số tiền, nội dung chuẩn "CSGT <mã biên lai> <lỗi> <tên>").
 *  2. Công dân quét mã, chuyển khoản trên app ngân hàng.
 *  3. SePay gọi webhook POST /api/webhooks/sepay; giao dịch khớp mã biên lai và số tiền
 *     → hệ thống tự xác nhận, hóa đơn PAID (xem services/sepayWebhook.js). Không cần gửi bill, không cần cán bộ duyệt.
 *  4. Trang biên lai hỏi GET /api/citizen/invoices/:id/payment-status vài giây một lần để hiện kết quả ngay.
 *
 * Ngoại lệ (cán bộ xử lý):
 *  - Công dân nộp trực tiếp tại cơ quan: POST /api/officer/invoices/:id/confirm-payment.
 *  - Giao dịch sai số tiền / thiếu mã: /api/officer/bank-transactions (bankTransactionController).
 */

const db = require('../db/knex');
const vietqr = require('../services/vietqr');
const { mapInvoice } = require('../utils/mappers');
const { findInvoice, payableError, confirmInvoicePayment } = require('../services/invoicePayment');

function toIso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// ════════════════════════════════════════════════════════════════════════════
// CÔNG DÂN
// ════════════════════════════════════════════════════════════════════════════

// GET /api/citizen/invoices/:id/vietqr
exports.getInvoiceVietQr = async (req, res) => {
  try {
    const invoice = await findInvoice(req.params.id, { ownerId: req.user.id });
    if (!invoice) return res.status(404).json({ message: 'Không tìm thấy hóa đơn.' });
    const blocked = payableError(invoice);
    if (blocked) return res.status(400).json({ message: blocked });
    if (!vietqr.isConfigured()) {
      return res.status(503).json({ message: 'Hệ thống chưa cấu hình tài khoản nhận tiền phạt (VIETQR_* trong .env).' });
    }
    const qr = await vietqr.buildInvoiceQr(invoice);
    return res.json(qr);
  } catch (error) {
    console.error('Build VietQR error:', error);
    return res.status(500).json({ message: 'Không tạo được mã VietQR.' });
  }
};

// GET /api/citizen/invoices/:id/payment-status
// Trang biên lai gọi định kỳ sau khi hiện mã QR, để biết SePay đã báo tiền về và hóa đơn đã được tự xác nhận chưa.
exports.getInvoicePaymentStatus = async (req, res) => {
  try {
    const invoice = await findInvoice(req.params.id, { ownerId: req.user.id });
    if (!invoice) return res.status(404).json({ message: 'Không tìm thấy hóa đơn.' });
    return res.json({
      status: invoice.status,
      paid: invoice.status === 'PAID',
      paidAt: toIso(invoice.paid_at),
      paymentMethod: invoice.payment_method ?? null,
      transactionId: invoice.transaction_id ?? null,
    });
  } catch (error) {
    console.error('Invoice payment status error:', error);
    return res.status(500).json({ message: 'Không kiểm tra được trạng thái thanh toán.' });
  }
};

// ════════════════════════════════════════════════════════════════════════════
// CÁN BỘ
// ════════════════════════════════════════════════════════════════════════════

function readBankRef(body) {
  const bankRef = String(body?.bankRef || '').trim();
  if (bankRef.length < 4 || bankRef.length > 100) return null;
  return bankRef;
}

// POST /api/officer/invoices/:id/confirm-payment   body: { bankRef }
// Chỉ dùng cho ngoại lệ: công dân nộp trực tiếp tại cơ quan, hoặc tiền đã về nhưng hệ thống không tự khớp được.
exports.confirmInvoicePaymentDirect = async (req, res) => {
  try {
    const bankRef = readBankRef(req.body);
    if (!bankRef) {
      return res.status(400).json({ message: 'Nhập mã giao dịch trên sao kê ngân hàng (4–100 ký tự).' });
    }
    const result = await confirmInvoicePayment({
      invoiceId: req.params.id, bankRef, officer: req.user, source: 'OFFICER', ip: req.ip,
    });
    if (!result.ok) return res.status(result.status).json({ message: result.error });

    const invoice = await db('invoices').where('id', req.params.id).first();
    return res.json({ invoice: mapInvoice(invoice), message: `Đã xác nhận nộp phạt biên lai ${invoice.invoice_code}.` });
  } catch (error) {
    console.error('Confirm invoice payment error:', error);
    return res.status(500).json({ message: 'Không xác nhận được thanh toán.' });
  }
};
