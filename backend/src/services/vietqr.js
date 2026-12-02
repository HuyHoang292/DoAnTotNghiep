/**
 * vietqr.js
 *
 * Tạo mã VietQR để công dân chuyển khoản nộp phạt bằng app ngân hàng.
 *
 * VietQR là chuẩn QR thanh toán liên ngân hàng của NAPAS, dựa trên EMVCo Merchant-Presented QR.
 * Chuỗi dữ liệu gồm các trường dạng ID(2 số) + độ dài(2 số) + giá trị:
 *   00 Phiên bản dữ liệu            "01"
 *   01 Phương thức khởi tạo        "12" = QR động (có số tiền, dùng một lần)
 *   38 Thông tin người nhận (NAPAS)
 *        00 GUID                    "A000000727"
 *        01 Tổ chức thụ hưởng:  00 = mã BIN ngân hàng, 01 = số tài khoản
 *        02 Mã dịch vụ              "QRIBFTTA" = chuyển nhanh tới tài khoản
 *   53 Mã tiền tệ                  "704" (VND)
 *   54 Số tiền
 *   58 Mã quốc gia                 "VN"
 *   62 Thông tin bổ sung: 08 = nội dung chuyển khoản
 *   63 CRC16-CCITT (poly 0x1021, khởi tạo 0xFFFF) tính trên toàn chuỗi kể cả "6304"
 *
 * Mã QR được tạo hoàn toàn trên server (không gọi dịch vụ bên ngoài), nên chạy được cả khi không có mạng.
 *
 * Biến môi trường:
 *   VIETQR_BANK_BIN       Mã BIN 6 số của ngân hàng nhận (vd 970436 = Vietcombank)
 *   VIETQR_ACCOUNT_NO     Số tài khoản nhận tiền phạt
 *   VIETQR_ACCOUNT_NAME   Tên chủ tài khoản (in hoa, không dấu)
 *   VIETQR_BANK_NAME      (Không bắt buộc) Tên ngân hàng hiển thị; để trống thì tra theo BIN
 */

const QRCode = require('qrcode');

// Một số ngân hàng phổ biến (mã BIN theo danh sách NAPAS) để hiển thị tên
const BANK_NAMES = {
  970436: 'Vietcombank',
  970415: 'VietinBank',
  970418: 'BIDV',
  970405: 'Agribank',
  970422: 'MB Bank',
  970407: 'Techcombank',
  970416: 'ACB',
  970432: 'VPBank',
  970423: 'TPBank',
  970403: 'Sacombank',
  970441: 'VIB',
  970443: 'SHB',
  970448: 'OCB',
  970431: 'Eximbank',
  970437: 'HDBank',
};

function getConfig() {
  const bin = String(process.env.VIETQR_BANK_BIN || '').trim();
  return {
    bin,
    accountNo: String(process.env.VIETQR_ACCOUNT_NO || '').trim(),
    accountName: String(process.env.VIETQR_ACCOUNT_NAME || '').trim().toUpperCase(),
    bankName: String(process.env.VIETQR_BANK_NAME || '').trim() || BANK_NAMES[bin] || `Ngân hàng ${bin}`,
  };
}

function isConfigured() {
  const { bin, accountNo } = getConfig();
  return /^\d{6}$/.test(bin) && /^[0-9A-Za-z]{4,19}$/.test(accountNo);
}

/** Một trường EMVCo: ID + độ dài 2 chữ số + giá trị. */
function field(id, value) {
  const v = String(value);
  if (v.length > 99) throw new Error(`Trường ${id} quá dài`);
  return `${id}${String(v.length).padStart(2, '0')}${v}`;
}

/** CRC16-CCITT (False): poly 0x1021, init 0xFFFF, không đảo bit; trả về 4 ký tự hex in hoa. */
function crc16(text) {
  let crc = 0xffff;
  for (const byte of Buffer.from(text, 'utf-8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

// Tên lỗi viết tắt, không dấu, dùng trong nội dung chuyển khoản
const VIOLATION_SHORT = {
  RED_LIGHT: 'VUOT DEN DO',
  WRONG_LANE: 'SAI LAN',
  SPEEDING: 'QUA TOC DO',
  ILLEGAL_PARKING: 'DO XE SAI',
  HELMET_LESS: 'KHONG MU BH',
  WRONG_WAY: 'NGUOC CHIEU',
};

const CONTENT_MAX = 50;

/** Bỏ dấu tiếng Việt, chỉ giữ chữ in hoa, số và khoảng trắng (ngân hàng thường lọc ký tự đặc biệt). */
function toBankText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Mã biên lai rút gọn: INV-001 → INV001. */
function compactInvoiceCode(invoiceCode) {
  return String(invoiceCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Nội dung chuyển khoản chuẩn hoá: "CSGT <mã biên lai> <lỗi vi phạm> <tên người nộp>", tối đa 50 ký tự.
 * Vd: "CSGT INV001 VUOT DEN DO NGUYEN VAN AN".
 * Mã biên lai đứng đầu để dù app ngân hàng cắt bớt phần cuối, cán bộ vẫn đối chiếu được trên sao kê.
 */
function transferContent({ invoiceCode, violationType, payerName } = {}) {
  const parts = ['CSGT', compactInvoiceCode(invoiceCode)];
  const violation = VIOLATION_SHORT[violationType] || toBankText(violationType).replace(/_/g, ' ');
  if (violation) parts.push(violation);
  const name = toBankText(payerName);
  if (name) parts.push(name);
  // Quá dài thì bỏ bớt từ ở cuối (thường là tên đệm), không cắt giữa chừng một từ
  const words = parts.filter(Boolean).join(' ').split(' ');
  let content = '';
  for (const word of words) {
    const next = content ? `${content} ${word}` : word;
    if (next.length > CONTENT_MAX) break;
    content = next;
  }
  return content || words.join(' ').slice(0, CONTENT_MAX);
}

/** Dựng chuỗi dữ liệu VietQR. */
function buildPayload({ bin, accountNo, amount, content }) {
  const beneficiary = field('00', bin) + field('01', accountNo);
  const merchantInfo = field('00', 'A000000727') + field('01', beneficiary) + field('02', 'QRIBFTTA');
  const amountText = String(Math.round(Number(amount)));

  let payload = field('00', '01')
    + field('01', '12')
    + field('38', merchantInfo)
    + field('53', '704')
    + field('54', amountText)
    + field('58', 'VN');
  if (content) payload += field('62', field('08', content));
  payload += '6304';
  return payload + crc16(payload);
}

/** Đọc lại chuỗi EMVCo thành { id: value } (dùng cho kiểm thử và gỡ lỗi). */
function parsePayload(payload) {
  const out = {};
  let i = 0;
  while (i < payload.length) {
    const id = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    out[id] = payload.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

/**
 * Tạo thông tin QR đầy đủ cho một hóa đơn: chuỗi dữ liệu, ảnh PNG (data URL) và thông tin hiển thị.
 * invoice cần các cột invoice_code, amount, violation_type, owner_name.
 */
async function buildInvoiceQr(invoice) {
  const config = getConfig();
  const content = transferContent({
    invoiceCode: invoice.invoice_code,
    violationType: invoice.violation_type,
    payerName: invoice.owner_name,
  });
  const amount = Math.round(Number(invoice.amount));
  const payload = buildPayload({ bin: config.bin, accountNo: config.accountNo, amount, content });
  const qrDataUrl = await QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, width: 320 });
  return {
    payload,
    qrDataUrl,
    amount,
    content,
    bank: {
      bin: config.bin,
      name: config.bankName,
      accountNo: config.accountNo,
      accountName: config.accountName,
    },
  };
}

module.exports = {
  BANK_NAMES,
  getConfig,
  isConfigured,
  crc16,
  toBankText,
  compactInvoiceCode,
  transferContent,
  buildPayload,
  parsePayload,
  buildInvoiceQr,
};
