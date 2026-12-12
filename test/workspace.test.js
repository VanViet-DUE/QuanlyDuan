const assert = require('node:assert/strict');
const { once } = require('node:events');
const { request: httpRequest } = require('node:http');
const { test } = require('node:test');
const { createApp } = require('../server');
const { testPool } = require('./postgres');

async function start(options) {
  const server = await createApp(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    send(path, { method = 'GET', cookie, body, originOverride, hostOverride } = {}) {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const request = httpRequest(origin + path, {
          method,
          headers: {
            ...(cookie ? { Cookie: cookie } : {}),
            ...(originOverride ? { Origin: originOverride } : {}),
            ...(hostOverride ? { Host: hostOverride } : {}),
            ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          },
        }, response => {
          let output = '';
          response.setEncoding('utf8');
          response.on('data', chunk => { output += chunk; });
          response.on('error', reject);
          response.on('end', () => {
            try {
              resolve({ status: response.statusCode, data: JSON.parse(output), cookie: response.headers['set-cookie']?.[0],
                strictTransport: response.headers['strict-transport-security'] });
            } catch (error) {
              reject(error);
            }
          });
        });
        request.on('error', reject);
        request.end(payload);
      });
    },
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

async function login(app, email, password) {
  const result = await app.send('/api/login', { method: 'POST', body: { email, password } });
  assert.equal(result.status, 200, result.data.error);
  assert.match(result.cookie, /HttpOnly; SameSite=Strict/);
  return { user: result.data.user, cookie: result.cookie.split(';')[0] };
}

async function request(app, session, path, method, body, status = 200) {
  const result = await app.send(path, { method, cookie: session.cookie, body });
  assert.equal(result.status, status, result.data.error);
  return result.data;
}

test('workspace enforces assignment and membership and preserves data across restart', async () => {
  const pool = testPool();
  const options = { pool, adminEmail: 'pm@example.test', adminPassword: 'Admin password 2026' };
  let app = await start(options);
  try {
    assert.equal((await app.send('/api/workspace')).status, 401);
    assert.deepEqual((await app.send('/healthz')).data, { ok: true });
    const pm = await login(app, options.adminEmail, options.adminPassword);
    const password = 'Initial member password';
    const devUser = await request(app, pm, '/api/users', 'POST',
      { email: 'dev@example.test', name: 'Nguyễn Văn An', role: 'DEV', password }, 201);
    const qaUser = await request(app, pm, '/api/users', 'POST',
      { email: 'qa@example.test', name: 'Ngô Thu Hà', role: 'TESTER', password }, 201);
    const dev = await login(app, devUser.email, password);
    const qa = await login(app, qaUser.email, password);
    const projectInput = { name: 'Dự án nội bộ', description: '', startDate: '2026-12-01', endDate: '2026-12-31',
      memberIds: [dev.user.id], driveFolderUrl: 'https://drive.google.com/drive/folders/TeamProject' };
    await request(app, dev, '/api/projects', 'POST', projectInput, 403);
    const project = await request(app, pm, '/api/projects', 'POST', projectInput, 201);
    const projectPath = '/api/projects/' + project.id;
    const linksPath = projectPath + '/links';
    const diagram = { title: 'Sơ đồ kiến trúc', url: 'https://example.test/diagram' };
    await request(app, dev, linksPath, 'POST', diagram, 403);
    await request(app, pm, linksPath, 'POST', { ...diagram, url: 'mailto:team@example.test' }, 400);
    const link = await request(app, pm, linksPath, 'POST', diagram, 201);
    const modifiedDiagram = { ...diagram, title: 'Sơ đồ hệ thống' };
    await request(app, dev, linksPath + '/' + link.id, 'PATCH', modifiedDiagram, 403);
    await request(app, pm, linksPath + '/' + link.id, 'PATCH', modifiedDiagram);
    const findProject = async session => (await request(app, session, '/api/workspace')).projects.find(p => p.id === project.id);
    assert.deepEqual((await findProject(dev)).links, [{ id: link.id, ...modifiedDiagram }]);
    assert.equal(await findProject(qa), undefined);
    const phase = await request(app, pm, projectPath + '/phases', 'POST',
      { ...projectInput, name: 'Thử nghiệm', status: 'not_started' }, 201);
    await request(app, pm, '/api/phases/' + phase.id + '/status', 'PATCH', { status: 'in_progress' });
    const taskPath = projectPath + '/tasks';
    const taskInput = { title: 'Kiểm tra hệ thống', assigneeId: dev.user.id, phaseId: phase.id, deadline: '2026-12-22', priority: 'medium' };
    await request(app, pm, taskPath, 'POST', { ...taskInput, assigneeId: qa.user.id }, 400);
    const task = await request(app, pm, taskPath, 'POST', taskInput, 201);
    const taskApi = '/api/tasks/' + task.id;
    await request(app, qa, taskApi + '/status', 'PATCH', { status: 'in_progress' }, 404);
    await request(app, qa, '/api/chat/' + project.id, 'GET', undefined, 404);
    await request(app, dev, taskApi + '/status', 'PATCH', { status: 'in_progress' });
    await request(app, dev, taskApi + '/review', 'POST', { decision: 'done' }, 403);
    await request(app, dev, taskApi + '/submissions', 'POST', { fileName: 'Bản nộp', driveUrl: 'mailto:team@example.test' }, 400);
    const submission = { fileName: 'Bản nộp', driveUrl: 'https://example.test/file' };
    await request(app, dev, taskApi + '/submissions', 'POST', submission);
    const findTask = async session => (await request(app, session, '/api/workspace')).tasks.find(t => t.id === task.id);
    const first = (await findTask(pm)).submissions.at(-1);
    assert.equal(first.driveUrl, submission.driveUrl);
    await request(app, pm, taskApi + '/review', 'POST', { decision: 'changes_requested', submissionId: first.id, note: 'Bổ sung kết quả.' });
    assert.equal((await findTask(dev)).status, 'changes_requested');
    await request(app, dev, taskApi + '/submissions', 'POST', { ...submission, fileName: 'Bản nộp thứ hai' });
    const latest = (await findTask(pm)).submissions.at(-1);
    await request(app, pm, taskApi + '/review', 'POST', { decision: 'done', submissionId: first.id }, 409);
    await request(app, pm, taskApi + '/review', 'POST', { decision: 'done', submissionId: latest.id });
    assert.equal((await findTask(dev)).status, 'done');
    await request(app, pm, projectPath + '/members/' + dev.user.id, 'PUT', { included: false }, 409);
    await request(app, dev, '/api/chat/general', 'POST', { text: 'Tài liệu đã duyệt', attachment: { type: 'task', taskId: task.id } });
    assert.equal((await request(app, pm, '/api/chat/general')).messages.at(-1).attachment.taskId, task.id);
    assert.deepEqual((await request(app, qa, '/api/chat/general')).messages.at(-1).attachment, { type: 'unavailable' });
    assert.equal((await app.send('/api/projects', { method: 'POST', cookie: pm.cookie, body: projectInput,
      originOverride: 'https://other.example.test' })).status, 403);
    const secondSession = await login(app, devUser.email, password);
    await request(app, dev, '/api/password', 'POST', { currentPassword: password, password: 'Updated member password' });
    await request(app, secondSession, '/api/workspace', 'GET', undefined, 401);
    await app.close();
    app = await start(options);
    assert.equal((await findTask(dev)).submissions.length, 2);
    assert.deepEqual((await findProject(dev)).links, [{ id: link.id, ...modifiedDiagram }]);
    assert.equal((await request(app, pm, '/api/chat/general')).messages.at(-1).senderId, dev.user.id);
    await request(app, pm, '/api/logout', 'POST', {});
    await request(app, pm, '/api/workspace', 'GET', undefined, 401);
  } finally {
    await app.close();
    await pool.end();
  }
});

test('startup creates only the configured PM and repeated startup preserves the workspace', async () => {
  const pool = testPool();
  const email = 'bootstrap@example.test';
  const password = 'Bootstrap password 2026';
  let app;
  try {
    await assert.rejects(createApp({ pool }), /ITFLOW_ADMIN_EMAIL/);
    app = await start({ pool, adminEmail: email, adminPassword: password });
    const pm = await login(app, email, password);
    const initial = await request(app, pm, '/api/workspace');
    assert.deepEqual(initial.users.map(user => [user.email, user.role]), [[email, 'PM']]);
    assert.deepEqual(initial.projects, []);
    assert.deepEqual((await request(app, pm, '/api/chat/general')).messages, []);
    await request(app, pm, '/api/demo/reset', 'POST', {}, 404);
    await request(app, pm, '/api/chat/general', 'POST', { text: 'Persistent message' });
    await app.close();
    app = await start({ pool });
    assert.equal((await request(app, pm, '/api/chat/general')).messages[0].text, 'Persistent message');
  } finally {
    await app?.close();
    await pool.end();
  }
});

test('online configuration accepts the HTTPS host and sets a secure session cookie', async () => {
  const pool = testPool();
  const host = 'itflow.example.test';
  const origin = 'https://' + host;
  const body = { email: 'online-pm@example.test', password: 'Online password 2026' };
  let app;
  try {
    await assert.rejects(createApp({ pool, production: true }), /HTTPS/);
    app = await start({ pool, production: true, origin, adminEmail: body.email, adminPassword: body.password });
    assert.equal((await app.send('/healthz')).status, 200);
    assert.deepEqual((await app.send('/healthz?itflowPath=healthz')).data, { ok: true });
    assert.equal((await app.send('/api/workspace')).status, 400);
    assert.equal((await app.send('/api/login', { method: 'POST', body, hostOverride: host,
      originOverride: 'https://other.example.test' })).status, 403);
    const login = await app.send('/api/login', { method: 'POST', body, hostOverride: host, originOverride: origin });
    assert.equal(login.status, 200, login.data.error);
    assert.match(login.cookie, /HttpOnly; SameSite=Strict; Max-Age=\d+; Secure/);
    assert.equal(login.strictTransport, 'max-age=31536000');
    const secrets = await app.send('/.env', { hostOverride: host });
    assert.equal(secrets.status, 404);
  } finally {
    await app?.close();
    await pool.end();
  }
});
