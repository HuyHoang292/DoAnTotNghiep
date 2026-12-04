/**
 * sepayWebhook.js
 *
 * Tự động đối soát tiền phạt chuyển khoản qua SePay (sepay.vn).
 *
 * SePay theo dõi biến động số dư của tài khoản nhận tiền phạt. Mỗi khi có giao dịch, SePay gọi
 * POST /api/webhooks/sepay với header "Authorization: Apikey <SEPAY_WEBHOOK_KEY>" và thân JSON:
 *   {
 *     id: 92704,                      // mã giao dịch phía SePay (duy nhất)
 *     gateway: "Vietcombank",
 *     transactionDate: "2026-12-04 14:02:37",
 *     accountNumber: "0011000123456",
 *     subAccount: null,               // tài khoản ảo (nếu dùng)
 *     code: null,                     // mã thanh toán SePay tự nhận diện (không dùng, ta tự đọc nội dung)
 *     content: "CSGT INV001 VUOT DEN DO NGUYEN VAN AN",
 *     transferType: "in",             // "in" tiền vào, "out" tiền ra
 *     transferAmount: 4000000,
 *     accumulated: 19077000,          // số dư sau giao dịch
 *     referenceCode: "FT26334000111", // mã tham chiếu trên sao kê
 *     description: "..."              // toàn bộ nội dung tin báo của ngân hàng
 *   }
 * SePay coi là gửi thành công khi nhận HTTP 200/201 kèm {"success": true}; nếu lỗi sẽ gửi lại,
 * nên việc xử lý phải chống trùng theo id.
 *
 * Quy tắc đối chiếu (chỉ tự duyệt khi chắc chắn):
 *  1. Lưu giao dịch gốc vào bank_transactions (UNIQUE theo id SePay → gửi lại thì bỏ qua).
 *  2. Tiền ra, hoặc không phải tài khoản nhận tiền phạt → IGNORED.
 *  3. Tìm mã biên lai sau chữ "CSGT" trong nội dung (nội dung do mã VietQR điền sẵn).
 *     Không thấy → UNMATCHED.
 *  4. Hóa đơn đã nộp / đã huỷ → INVOICE_NOT_PAYABLE (chuyển trùng, cần hoàn tiền).
 *  5. Số tiền khác số tiền phạt → AMOUNT_MISMATCH.
 *  6. Khớp cả mã và số tiền → hóa đơn PAID, thông báo công dân → MATCHED.
 * Các trường hợp 3–5 chờ cán bộ xử lý (gán tay hoặc đóng) ở /api/officer/bank-transactions.
 *
 * Biến môi trường:
 *   SEPAY_WEBHOOK_KEY   API key khai báo khi tạo webhook trên my.sepay.vn (để trống = tắt webhook)
 *   SEPAY_ACCOUNT_NO    (Không bắt buộc) Số tài khoản SePay theo dõi; mặc định dùng VIETQR_ACCOUNT_NO
 */

const crypto = require('crypto');
const db = require('../db/knex');
const vietqr = require('./vietqr');
const { sendInvoiceEmail } = require('./notifications');
const { PAYABLE, confirmInvoicePaymentInTrx } = require('./invoicePayment');

const PROVIDER = 'SEPAY';
const UNRESOLVED = ['UNMATCHED', 'AMOUNT_MISMATCH', 'INVOICE_NOT_PAYABLE'];

function webhookKey() {
  return String(process.env.SEPAY_WEBHOOK_KEY || '').trim();
}

function isConfigured() {
  return webhookKey().length > 0;
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest();
}

/** Kiểm tra header "Authorization: Apikey <key>" (so sánh hằng thời gian). */
function verifyAuthorization(header) {
  const key = webhookKey();
  if (!key) return false;
  const match = /^Apikey\s+(.+)$/i.exec(String(header || '').trim());
  if (!match) return false;
  return crypto.timingSafeEqual(sha256(match[1].trim()), sha256(key));
}

function expectedAccount() {
  return String(process.env.SEPAY_ACCOUNT_NO || process.env.VIETQR_ACCOUNT_NO || '').trim();
}

function str(value, max) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text ? text.slice(0, max) : null;
}

/** Kiểm tra và chuẩn hoá thân webhook; trả về { error } nếu không hợp lệ. */
function parsePayload(body) {
  if (!body || typeof body !== 'object') return { error: 'Thân yêu cầu không hợp lệ.' };
  const id = str(body.id, 50);
  if (!id) return { error: 'Thiếu id giao dịch.' };
  const transferType = String(body.transferType || '').toLowerCase();
  if (!['in', 'out'].includes(transferType)) return { error: 'transferType phải là in hoặc out.' };
  const amount = Number(body.transferAmount);
  if (!Number.isFinite(amount) || amount < 0) return { error: 'transferAmount không hợp lệ.' };

  const date = str(body.transactionDate, 30);
  return {
    providerTxnId: id,
    gateway: str(body.gateway, 50),
    accountNumber: str(body.accountNumber, 30),
    subAccount: str(body.subAccount, 30),
    transferType,
    amount,
    content: str(body.content, 500),
    description: str(body.description, 1000),
    referenceCode: str(body.referenceCode, 100),
    // SePay gửi giờ Việt Nam dạng "YYYY-MM-DD HH:mm:ss"; giữ nguyên chuỗi, định dạng khác thì bỏ
    transactionDate: date && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(date) ? date : null,
  };
}

/** Mã biên lai rút gọn đứng ngay sau "CSGT" khi nội dung còn giữ khoảng trắng, vd "CSGT INV001 ..." → "INV001". */
function extractCodeToken(content) {
  const text = vietqr.toBankText(content);
  const match = /(?:^| )CSGT ([A-Z0-9]{3,40})(?= |$)/.exec(text);
  return match ? match[1] : null;
}

const COMPACT_CODE_SQL = "REPLACE(REPLACE(UPPER(invoice_code), '-', ''), '_', '')";

/**
 * Tìm hóa đơn được nhắc tới trong nội dung chuyển khoản. Trả về id hóa đơn hoặc null.
 * - Cách 1: lấy đúng từ đứng sau "CSGT" rồi so với mã biên lai rút gọn.
 * - Cách 2 (ngân hàng xoá hết khoảng trắng, vd "CSGTINV001VUOTDENDO..."): tìm mã biên lai rút gọn
 *   đứng ngay sau "CSGT" trong chuỗi liền; nhiều mã cùng khớp thì lấy mã dài nhất (INV0010 thắng INV001).
 */
async function findInvoiceIdByContent(texts, trx = db) {
  for (const content of texts) {
    if (!content) continue;
    const token = extractCodeToken(content);
    if (token) {
      const row = await trx('invoices').whereRaw(`${COMPACT_CODE_SQL} = ?`, [token]).first('id');
      if (row) return row.id;
    }
  }
  for (const content of texts) {
    if (!content) continue;
    const compact = vietqr.toBankText(content).replace(/ /g, '');
    if (!compact.includes('CSGT')) continue;
    const row = await trx('invoices')
      .whereRaw(`? LIKE CONCAT('%CSGT', ${COMPACT_CODE_SQL}, '%')`, [compact])
      .orderByRaw('CHAR_LENGTH(invoice_code) DESC')
      .first('id');
    if (row) return row.id;
  }
  return null;
}

function formatVnd(value) {
  return `${Math.round(Number(value)).toLocaleString('vi-VN')} đ`;
}

/**
 * Đối chiếu một giao dịch vừa lưu (trong trx) và tự xác nhận hóa đơn nếu khớp.
 * Trả về { matchStatus, matchNote, invoiceId, notification }.
 */
async function reconcile(trx, txn, rowId) {
  if (txn.transferType !== 'in') {
    return { matchStatus: 'IGNORED', matchNote: 'Giao dịch tiền ra.' };
  }
  const account = expectedAccount();
  if (account && txn.accountNumber !== account && txn.subAccount !== account) {
    return { matchStatus: 'IGNORED', matchNote: 'Không phải tài khoản nhận tiền phạt.' };
  }

  const invoiceId = await findInvoiceIdByContent([txn.content, txn.description], trx);
  if (!invoiceId) {
    return { matchStatus: 'UNMATCHED', matchNote: 'Không tìm thấy mã biên lai trong nội dung chuyển khoản.' };
  }

  // Khoá hóa đơn: cán bộ xác nhận tay cùng lúc thì một trong hai bên phải chờ
  const invoice = await trx('invoices').where('id', invoiceId).forUpdate().first();
  if (!PAYABLE.includes(invoice.status)) {
    const why = invoice.status === 'PAID' ? 'đã được nộp trước đó' : 'đã bị huỷ';
    return {
      matchStatus: 'INVOICE_NOT_PAYABLE',
      matchNote: `Biên lai ${invoice.invoice_code} ${why}; cần kiểm tra để hoàn tiền.`,
      invoiceId,
    };
  }
  const required = Math.round(Number(invoice.amount));
  if (Math.round(txn.amount) !== required) {
    return {
      matchStatus: 'AMOUNT_MISMATCH',
      matchNote: `Chuyển ${formatVnd(txn.amount)}, số tiền phạt ${formatVnd(required)}.`,
      invoiceId,
    };
  }

  const result = await confirmInvoicePaymentInTrx(trx, {
    invoiceId,
    bankRef: txn.referenceCode || `SEPAY-${txn.providerTxnId}`,
    officer: null,
    source: PROVIDER,
    bankTransactionId: rowId,
  });
  if (!result.ok) {
    return { matchStatus: 'INVOICE_NOT_PAYABLE', matchNote: result.error, invoiceId };
  }
  return {
    matchStatus: 'MATCHED',
    matchNote: `Tự xác nhận biên lai ${invoice.invoice_code}.`,
    invoiceId,
    notification: result.notification,
  };
}

/**
 * Xử lý một lần SePay gọi webhook. Trả về:
 *   { error }                         thân không hợp lệ
 *   { duplicate: true, id }           giao dịch đã nhận trước đó
 *   { id, matchStatus, invoiceId }    đã lưu và đối chiếu
 */
async function handleSepayWebhook(body) {
  const txn = parsePayload(body);
  if (txn.error) return txn;

  let notification = null;
  let outcome;
  try {
    outcome = await db.transaction(async (trx) => {
      const now = new Date();
      const [rowId] = await trx('bank_transactions').insert({
        provider: PROVIDER,
        provider_txn_id: txn.providerTxnId,
        gateway: txn.gateway,
        account_number: txn.accountNumber,
        sub_account: txn.subAccount,
        transfer_type: txn.transferType,
        amount: txn.amount,
        content: txn.content,
        reference_code: txn.referenceCode,
        transaction_date: txn.transactionDate,
        match_status: 'UNMATCHED',
        raw: JSON.stringify(body),
        created_at: now,
        updated_at: now,
      });

      const result = await reconcile(trx, txn, rowId);
      notification = result.notification || null;
      await trx('bank_transactions').where('id', rowId).update({
        match_status: result.matchStatus,
        match_note: result.matchNote ? result.matchNote.slice(0, 255) : null,
        invoice_id: result.invoiceId || null,
        resolved_at: result.matchStatus === 'MATCHED' ? now : null,
        updated_at: now,
      });
      return { id: rowId, matchStatus: result.matchStatus, invoiceId: result.invoiceId || null };
    });
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') {
      const existing = await db('bank_transactions')
        .where({ provider: PROVIDER, provider_txn_id: txn.providerTxnId })
        .first('id', 'match_status');
      return { duplicate: true, id: existing?.id ?? null, matchStatus: existing?.match_status ?? null };
    }
    throw error;
  }

  if (notification) sendInvoiceEmail(notification);
  return outcome;
}

module.exports = {
  PROVIDER,
  UNRESOLVED,
  isConfigured,
  verifyAuthorization,
  parsePayload,
  extractCodeToken,
  findInvoiceIdByContent,
  handleSepayWebhook,
};
