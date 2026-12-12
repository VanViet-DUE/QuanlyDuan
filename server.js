const { createServer } = require('node:http');
const { createReadStream } = require('node:fs');
const { stat } = require('node:fs/promises');
const { randomBytes } = require('node:crypto');
const { isIP } = require('node:net');
const { join } = require('node:path');
const { databasePool } = require('./database');
const { Store, sessionAge } = require('./store');
const { AppError, ensure, hashPassword, verifyPassword, validatePassword } = require('./shared');
const { GoogleDrive, callbackPath } = require('./drive');
const { driveRoutes } = require('./drive-routes');

const cookieName = 'itflow_session';
const googleCookieName = 'itflow_google_state';
const appFile = 'itflow_h_th_ng_qu_n_l_d_n_cntt.html';
const rootFiles = new Map([
  ['/', appFile],
  ['/' + appFile, appFile],
  ['/app.css', 'public/app.css'],
  ['/app.js', 'public/app.js'],
  ['/client.js', 'public/client.js'],
  ['/chat.js', 'public/chat.js'],
  ['/submission.js', 'public/submission.js'],
  ['/favicon.png', 'public/favicon.png'],
]);
const types = {
  html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', woff2: 'font/woff2', png: 'image/png',
};
const ignoredPassword = 'dummy-salt:' + '0'.repeat(128);
const idPattern = '[a-zA-Z0-9-]{1,64}';

function staticFile(path) {
  if (rootFiles.has(path)) return rootFiles.get(path);
  if (/^\/fonts\/inter-(latin|vietnamese)-(400|500|600|700)-normal\.woff2$/.test(path)) {
    return 'node_modules/@fontsource/inter/files/' + path.split('/').at(-1);
  }
  if (/^\/icons\/(regular|bold|fill)\/(style\.css|Phosphor(-Bold|-Fill)?\.woff2)$/.test(path)) {
    return 'node_modules/@phosphor-icons/web/src/' + path.slice('/icons/'.length);
  }
}

function json(res, result, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(result));
}

async function body(req) {
  const maxBytes = 24 * 1024;
  ensure(req.headers['content-type']?.split(';')[0].trim() === 'application/json', 'Cần gửi dữ liệu JSON.', 415);
  ensure(Number(req.headers['content-length'] || 0) <= maxBytes, 'Dữ liệu gửi vượt giới hạn.', 413);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    ensure(bytes <= maxBytes, 'Dữ liệu gửi vượt giới hạn.', 413);
    chunks.push(chunk);
  }
  let result;
  try {
    result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AppError(400, 'Dữ liệu JSON không hợp lệ.');
  }
  ensure(result && typeof result === 'object' && !Array.isArray(result), 'Dữ liệu gửi không hợp lệ.');
  return result;
}

function sessionCookie(token, config) {
  return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? sessionAge / 1000 : 0}${config.origin?.protocol === 'https:' ? '; Secure' : ''}`;
}

function cookieValue(headers, name) {
  return headers.cookie?.split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))?.slice(name.length + 1);
}

function googleCookie(state, origin) {
  return `${googleCookieName}=${state}; Path=${callbackPath}; HttpOnly; SameSite=Lax; Max-Age=${state ? 600 : 0}${origin.startsWith('https:') ? '; Secure' : ''}`;
}

function allowHost(host, server, config) {
  if (config.origin) return host === config.origin.host;
  const port = server.address().port;
  return [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`].includes(host);
}

function configureOrigin(origin) {
  if (!origin) return undefined;
  const url = new URL(origin);
  ensure(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
    && url.pathname === '/' && !url.search && !url.hash, 'ITFLOW_ORIGIN phải là địa chỉ gốc của website.');
  return url;
}

function clientAddress(req, hops) {
  if (hops && typeof req.headers['x-forwarded-for'] === 'string') {
    const forwarded = req.headers['x-forwarded-for'].split(',').at(-hops)?.trim();
    if (forwarded && isIP(forwarded)) return forwarded;
  }
  return req.socket.remoteAddress || 'unknown';
}

function cursor(value) {
  if (value === null) return undefined;
  const parsed = Number(value);
  ensure(Number.isSafeInteger(parsed) && parsed > 0, 'Vị trí tin nhắn không hợp lệ.');
  return parsed;
}

async function createApp(options = {}) {
  const config = { ...options, origin: configureOrigin(options.origin) };
  ensure(!config.production || config.origin?.protocol === 'https:',
    'Khi chạy online, ITFLOW_ORIGIN phải là địa chỉ HTTPS của ứng dụng.');
  ensure(Number.isInteger(config.proxyHops ?? 0) && (config.proxyHops ?? 0) >= 0 && (config.proxyHops ?? 0) <= 5,
    'ITFLOW_PROXY_HOPS phải là số nguyên từ 0 đến 5.');
  const google = new GoogleDrive(config);
  const pool = config.pool || databasePool(config.databaseUrl, config.production);
  const closeDatabase = () => config.pool ? Promise.resolve() : pool.end();
  const store = new Store(pool);
  try {
    await store.initialize(config);
  } catch (error) {
    await closeDatabase();
    throw error;
  }
  const drive = driveRoutes(store, google);

  const routes = [
    ['POST', '/api/projects', (u, _, data) => store.saveProject(u, null, data)],
    ['PATCH', `/api/projects/(${idPattern})`, (u, [p], data) => store.saveProject(u, p, data)],
    ['POST', `/api/projects/(${idPattern})/links`, (u, [p], data) => store.saveProjectLink(u, p, null, data)],
    ['PATCH', `/api/projects/(${idPattern})/links/(${idPattern})`, (u, [p, id], data) => store.saveProjectLink(u, p, id, data)],
    ['PUT', `/api/projects/(${idPattern})/members/(${idPattern})`, (u, [p, m], data) => store.setMember(u, p, m, data.included)],
    ['POST', `/api/projects/(${idPattern})/phases`, (u, [p], data) => store.savePhase(u, p, null, data)],
    ['PATCH', `/api/projects/(${idPattern})/phases/(${idPattern})`, (u, [p, ph], data) => store.savePhase(u, p, ph, data)],
    ['PATCH', `/api/phases/(${idPattern})/status`, (u, [ph], data) => store.phaseStatus(u, ph, data.status)],
    ['POST', `/api/projects/(${idPattern})/tasks`, (u, [p], data) => store.saveTask(u, p, null, data)],
    ['PATCH', `/api/projects/(${idPattern})/tasks/(${idPattern})`, (u, [p, t], data) => store.saveTask(u, p, t, data)],
    ['PATCH', `/api/tasks/(${idPattern})/status`, (u, [t], data) => store.taskStatus(u, t, data.status)],
    ['POST', `/api/tasks/(${idPattern})/submissions`, (u, [t], data) => store.submit(u, t, data)],
    ['POST', `/api/tasks/(${idPattern})/review`, (u, [t], data) => store.review(u, t, data)],
    ['POST', `/api/chat/(${idPattern})`, (u, [channel], data) => store.postChat(u, channel, data)],
    ['POST', '/api/users', (u, _, data) => store.createUser(u, data)],
  ].map(([method, path, handler]) => [method, new RegExp('^' + path + '$'), handler]);

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    if (config.production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'", "script-src 'self'", "script-src-attr 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
    ].join('; '));
    try {
      const { method, headers } = req;
      if (req.url === '/healthz' && method === 'GET') {
        return json(res, { ok: true });
      }
      ensure(allowHost(headers.host, server, config), 'Địa chỉ máy chủ không hợp lệ.', 400);
      const origin = config.origin?.origin ?? 'http://' + headers.host;
      const url = new URL(req.url, origin);
      ensure(url.origin === origin, 'Địa chỉ không hợp lệ.');
      const path = url.pathname;
      if (!['GET', 'HEAD'].includes(method)) {
        ensure(!headers.origin || headers.origin === origin, 'Yêu cầu từ địa chỉ khác bị từ chối.', 403);
      }

      const token = cookieValue(headers, cookieName);
      if (path === callbackPath && method === 'GET') {
        const result = await google.finish(origin, url.searchParams, cookieValue(headers, googleCookieName), session => store.sessionUser(session));
        res.writeHead(303, { Location: '/?google=' + result, 'Set-Cookie': googleCookie('', origin), 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (path === '/api/login' && method === 'POST') {
        const data = await body(req);
        const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
        const password = typeof data.password === 'string' ? data.password : '';
        ensure(email.length <= 254 && password.length <= 128, 'Email hoặc mật khẩu không đúng.', 401);
        const loginKey = await store.recordLogin(email, clientAddress(req, config.proxyHops));
        const user = await store.userByEmail(email);
        const valid = await verifyPassword(password, user?.password_hash || ignoredPassword);
        ensure(valid && user, 'Email hoặc mật khẩu không đúng.', 401);
        const newToken = randomBytes(32).toString('hex');
        await store.createSession(user, newToken, token, loginKey);
        google.disconnect(token);
        res.setHeader('Set-Cookie', sessionCookie(newToken, config));
        return json(res, await drive.workspace(user, newToken));
      }
      if (path.startsWith('/api/')) {
        if (path === '/api/logout' && method === 'POST') {
          await body(req);
          google.disconnect(token);
          await store.deleteSession(token);
          res.setHeader('Set-Cookie', sessionCookie('', config));
          return json(res, { ok: true });
        }
        let user = await store.sessionUser(token);
        ensure(user, 'Vui lòng đăng nhập để tiếp tục.', 401);
        if (path === '/api/workspace' && method === 'GET') return json(res, await drive.workspace(user, token));
        if (path === '/api/google/connect' && method === 'POST') {
          await body(req);
          ensure(await store.sessionUser(token), 'Vui lòng đăng nhập để tiếp tục.', 401);
          const flow = google.start(token, origin);
          res.setHeader('Set-Cookie', googleCookie(flow.state, origin));
          return json(res, { redirect: flow.url });
        }
        if (path === '/api/google/disconnect' && method === 'POST') {
          await body(req);
          google.disconnect(token);
          return json(res, { ok: true });
        }
        const driveMatch = drive.match(path);
        if (driveMatch) {
          const result = await drive.task(req, origin, user, token, driveMatch, body);
          return json(res, result, method === 'POST' ? 201 : 200);
        }
        const chat = path.match(new RegExp('^/api/chat/(' + idPattern + ')$'));
        if (chat && method === 'GET') {
          const after = cursor(url.searchParams.get('after'));
          const before = cursor(url.searchParams.get('before'));
          ensure(!after || !before, 'Chỉ chọn một vị trí tin nhắn.');
          return json(res, await store.chat(user, chat[1], { after, before }));
        }
        if (path === '/api/password' && method === 'POST') {
          const data = await body(req);
          user = await store.sessionUser(token);
          ensure(user, 'Vui lòng đăng nhập để tiếp tục.', 401);
          validatePassword(data.password);
          ensure(typeof data.currentPassword === 'string' && data.currentPassword.length <= 128
            && await verifyPassword(data.currentPassword, user.password_hash), 'Mật khẩu hiện tại không đúng.', 400);
          await store.updatePassword(user, token, await hashPassword(data.password));
          return json(res, { ok: true });
        }
        for (const [verb, pattern, handler] of routes) {
          const match = path.match(pattern);
          if (!match || method !== verb) continue;
          const data = await body(req);
          user = await store.sessionUser(token);
          ensure(user, 'Vui lòng đăng nhập để tiếp tục.', 401);
          const result = await handler(user, match.slice(1), data);
          return json(res, result ?? { ok: true }, method === 'POST' && result?.id ? 201 : 200);
        }
        throw new AppError(404, 'Không tìm thấy chức năng này.');
      }
      const file = staticFile(path);
      ensure(file && ['GET', 'HEAD'].includes(method), 'Không tìm thấy trang.', 404);
      const localPath = join(__dirname, file);
      const info = await stat(localPath);
      const type = file.split('.').at(-1);
      res.writeHead(200, {
        'Content-Type': types[type], 'Content-Length': info.size,
        'Cache-Control': type === 'woff2' ? 'public, max-age=604800' : 'no-cache',
      });
      if (method === 'HEAD') res.end();
      else createReadStream(localPath).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (!(error instanceof AppError) && error.code !== 'ENOENT') {
        console.error('Yêu cầu ITFlow thất bại.', req.method, error.code || error.name);
      }
      json(res, { error: error instanceof AppError ? error.message : 'Có lỗi khi xử lý yêu cầu.' }, error.status ?? 500);
    }
  });
  server.on('close', () => {
    void closeDatabase().catch(error => console.error('Không thể đóng pool PostgreSQL.', error.code || error.name));
  });
  return server;
}

async function startServer() {
  const production = process.env.NODE_ENV === 'production';
  const host = process.env.ITFLOW_HOST || (production ? '0.0.0.0' : '127.0.0.1');
  const port = Number(process.env.PORT || process.env.ITFLOW_PORT || 3000);
  const origin = process.env.ITFLOW_ORIGIN || process.env.RENDER_EXTERNAL_URL;
  ensure(Number.isInteger(port) && port > 0 && port <= 65535, 'Cổng máy chủ phải là số nguyên từ 1 đến 65535.');
  const styles = await stat(join(__dirname, 'public/app.css')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  ensure(styles?.size, 'Thiếu public/app.css. Chạy npm run build trước khi khởi động.');
  const server = await createApp({ databaseUrl: process.env.DATABASE_URL, origin, production,
    proxyHops: Number(process.env.ITFLOW_PROXY_HOPS ?? (process.env.RENDER ? 1 : 0)), adminEmail: process.env.ITFLOW_ADMIN_EMAIL,
    adminPassword: process.env.ITFLOW_ADMIN_PASSWORD,
    googleClientId: process.env.ITFLOW_GOOGLE_CLIENT_ID, googleClientSecret: process.env.ITFLOW_GOOGLE_CLIENT_SECRET,
  });
  server.on('error', error => {
    console.error(error.message);
    process.exitCode = 1;
    server.close();
  });
  process.once('SIGTERM', () => server.close());
  process.once('SIGINT', () => server.close());
  server.listen(port, host, () => console.log(`ITFlow đang chạy tại ${origin || 'http://' + host + ':' + port}`));
}

if (require.main === module) {
  startServer().catch(error => {
    console.error(error instanceof AppError ? error.message : 'Không thể khởi động ITFlow. Kiểm tra cấu hình máy chủ và PostgreSQL.', error.code || '');
    process.exitCode = 1;
  });
}

module.exports = { createApp };
