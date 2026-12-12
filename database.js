const { Pool } = require('pg');
const { ensure } = require('./shared');

function databasePool(connectionString, production) {
  const url = typeof connectionString === 'string' ? URL.parse(connectionString) : null;
  ensure(url && ['postgresql:', 'postgres:'].includes(url.protocol) && url.hostname,
    'Hãy cấu hình DATABASE_URL bằng chuỗi kết nối PostgreSQL lấy từ Neon.');
  if (production || /\.neon\.tech$/i.test(url.hostname)) {
    url.searchParams.delete('ssl');
    url.searchParams.set('sslmode', 'verify-full');
  }
  const pool = new Pool({
    connectionString: url.href,
    enableChannelBinding: true,
    max: 8,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 30_000,
    query_timeout: 15_000,
  });
  pool.on('error', error => console.error('Mất kết nối PostgreSQL đang nghỉ.', error.code || error.name));
  return pool;
}

module.exports = { databasePool };
