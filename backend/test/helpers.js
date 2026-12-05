/**
 * helpers.js
 *
 * Công cụ dùng chung cho các bài kiểm thử tích hợp:
 * - Tạo lại database kiểm thử riêng (mặc định DoAnTotNghiep_test) trên MySQL Docker cổng 3309,
 *   chạy toàn bộ migration và seed, không đụng tới database đang dùng để phát triển.
 * - Khởi chạy backend thật (src/server.js) ở một cổng trống, trỏ vào database kiểm thử.
 * - Gửi request HTTP bằng fetch có sẵn của Node.
 *
 * Email bị tắt hẳn trong tiến trình backend kiểm thử (không có EMAIL_*, BREVO_*, SMTP_*)
 * để không gửi thư thật tới địa chỉ trong dữ liệu mẫu.
 */

const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const BACKEND_DIR = path.join(__dirname, '..');

// Cấu hình database kiểm thử, đặt TRƯỚC khi nạp knexfile (dotenv không ghi đè biến đã có)
const TEST_DB = {
  DB_HOST: process.env.TEST_DB_HOST || '127.0.0.1',
  DB_PORT: process.env.TEST_DB_PORT || '3309',
  DB_USER: process.env.TEST_DB_USER || 'root',
  DB_PASSWORD: process.env.TEST_DB_PASSWORD || 'root',
  DB_NAME: process.env.TEST_DB_NAME || 'DoAnTotNghiep_test',
  DB_SSL: 'false',
};
Object.assign(process.env, TEST_DB, { NODE_ENV: 'development' });

const knex = require('knex');
const knexConfig = require('../knexfile').development;

const SEED_PASSWORD = '123456';
const TEST_VIETQR = { bin: '970436', accountNo: '0011000123456', accountName: 'KHO BAC NHA NUOC TEST' };
const TEST_SEPAY_KEY = 'test_sepay_webhook_key';
const ACCOUNTS = {
  admin: '001090000001',
  officer: '001090123456',
  citizen1: '040204001821', // user-citizen-001: chủ vehicle-001, vehicle-002
  citizen2: '001095777666', // user-citizen-002: chủ vehicle-003
  citizen3: '001095333222', // user-citizen-003: chủ vehicle-004
};

function testDbConfig(database = TEST_DB.DB_NAME) {
  return {
    ...knexConfig,
    connection: { ...knexConfig.connection, database },
    migrations: { directory: path.join(BACKEND_DIR, 'src/db/migrations') },
    seeds: { directory: path.join(BACKEND_DIR, 'src/db/seeds') },
    pool: { min: 0, max: 5 },
  };
}

/** Xoá và tạo lại database kiểm thử, chạy migration + seed. */
async function resetDatabase() {
  const admin = knex({ ...testDbConfig(), connection: { ...testDbConfig().connection, database: undefined } });
  try {
    await admin.raw(`DROP DATABASE IF EXISTS \`${TEST_DB.DB_NAME}\``);
    await admin.raw(`CREATE DATABASE \`${TEST_DB.DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } finally {
    await admin.destroy();
  }

  const db = knex(testDbConfig());
  const originalLog = console.log;
  console.log = () => {}; // seed in ra log, ẩn đi cho gọn kết quả kiểm thử
  try {
    await db.migrate.latest();
    await db.seed.run();
  } finally {
    console.log = originalLog;
    await db.destroy();
  }
}

/** Kết nối tới database kiểm thử để kiểm tra dữ liệu sau khi gọi API. */
function openDb() {
  return knex(testDbConfig());
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Chạy backend thật ở cổng trống; trả về { baseUrl, stop }. */
async function startServer() {
  const port = await getFreePort();
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: BACKEND_DIR,
    env: {
      ...process.env,
      ...TEST_DB,
      NODE_ENV: 'development',
      PORT: String(port),
      JWT_SECRET: 'test_jwt_secret',
      FRONTEND_URL: 'http://localhost:5173',
      AI_SERVICE_URL: 'http://127.0.0.1:9', // không có dịch vụ AI khi kiểm thử
      CLOUDINARY_CLOUD_NAME: 'test-cloud',
      CLOUDINARY_API_KEY: '',
      CLOUDINARY_API_SECRET: '',
      EMAIL_USER: '',
      EMAIL_PASS: '',
      EMAIL_FROM: '',
      BREVO_API_KEY: '',
      GMAIL_REFRESH_TOKEN: '',
      SMTP_HOST: '',
      // Tài khoản nhận tiền phạt giả cho mã VietQR (không phải tài khoản thật)
      VIETQR_BANK_BIN: TEST_VIETQR.bin,
      VIETQR_ACCOUNT_NO: TEST_VIETQR.accountNo,
      VIETQR_ACCOUNT_NAME: TEST_VIETQR.accountName,
      VIETQR_BANK_NAME: '',
      // Ảnh bill chuyển khoản không tải lên Cloudinary thật khi kiểm thử
      IMAGE_STORAGE_FAKE: 'true',
      // Webhook SePay giả: khoá dùng trong bài kiểm thử, tài khoản theo dõi = VIETQR_ACCOUNT_NO
      SEPAY_WEBHOOK_KEY: TEST_SEPAY_KEY,
      SEPAY_ACCOUNT_NO: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Backend dừng khi khởi động:\n${output}`);
    }
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) break;
    } catch {
      // server chưa mở cổng
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (Date.now() >= deadline) {
    child.kill();
    throw new Error(`Backend không khởi động kịp:\n${output}`);
  }

  return {
    baseUrl,
    logs: () => output,
    stop: () => new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', () => resolve());
      child.kill();
    }),
  };
}

/** Tạo hàm gọi API gắn với baseUrl: api('POST', '/api/auth/login', { body, token }) */
function createClient(baseUrl) {
  return async function api(method, urlPath, { body, token } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, body: data };
  };
}

/** Đăng nhập bằng tài khoản mẫu, trả về token. */
async function login(api, username, password = SEED_PASSWORD) {
  const res = await api('POST', '/api/auth/login', { body: { username, password } });
  if (res.status !== 200) {
    throw new Error(`Đăng nhập ${username} thất bại: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.token;
}

/** Chuẩn bị đầy đủ cho một tệp kiểm thử tích hợp: DB sạch + server + client. */
async function setupIntegration() {
  await resetDatabase();
  const server = await startServer();
  const api = createClient(server.baseUrl);
  const db = openDb();
  return {
    api,
    db,
    server,
    async teardown() {
      await server.stop();
      await db.destroy();
    },
  };
}

module.exports = {
  ACCOUNTS,
  SEED_PASSWORD,
  TEST_VIETQR,
  TEST_SEPAY_KEY,
  TEST_DB,
  resetDatabase,
  openDb,
  startServer,
  createClient,
  login,
  setupIntegration,
};
