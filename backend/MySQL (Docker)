require('dotenv').config();

const shared = {
  client: 'mysql2',
  connection: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3309,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'root',
    database: process.env.DB_NAME || 'DoAnTotNghiep',
    // DB trên cloud (Aiven, TiDB...) bắt buộc SSL: đặt DB_SSL=true.
    // Có DB_SSL_CA (nội dung file ca.pem) thì kiểm tra chứng chỉ, không có thì bỏ qua kiểm tra.
    ssl: process.env.DB_SSL === 'true'
      ? (process.env.DB_SSL_CA
        ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') }
        : { rejectUnauthorized: false })
      : undefined
  },
  migrations: {
    directory: './src/db/migrations'
  },
  seeds: {
    directory: './src/db/seeds'
  }
};

module.exports = {
  development: shared,
  production: shared,
};
