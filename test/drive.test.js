const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { readFile } = require('node:fs/promises');
const { request: httpRequest } = require('node:http');
const { join } = require('node:path');
const { test } = require('node:test');
const { createApp } = require('../server');
const { testPool } = require('./postgres');

const folderMime = 'application/vnd.google-apps.folder';
const rootFolder = 'ProjectDriveFolder';
const folderUrl = 'https://drive.google.com/drive/folders/' + rootFolder + '?resourcekey=0-key';
const adminEmail = 'drive-pm@example.test';
const password = 'Drive test password 2026';

function simulateGoogle() {
  const records = new Map([[rootFolder, { id: rootFolder, mimeType: folderMime, capabilities: { canAddChildren: true } }]]);
  let sequence = 0;
  let failUpload = false;
  let incompleteUpload;
  function create(body, bytes) {
    const id = 'test-file-' + ++sequence;
    const file = { ...body, id, bytes };
    records.set(id, file);
    return Response.json(file);
  }
  return {
    records,
    failNextUpload() { failUpload = true; },
    async fetch(url, init) {
      url = new URL(url);
      if (url.hostname === 'oauth2.googleapis.com') {
        assert.equal(init.body.get('code'), 'test-code');
        assert.ok(init.body.get('code_verifier'));
        return Response.json({ access_token: 'google-test-access', expires_in: 3600, scope: 'https://www.googleapis.com/auth/drive' });
      }
      assert.equal(init.headers.Authorization, 'Bearer google-test-access');
      const id = url.pathname.split('/').at(-1);
      if (init.method === 'GET' || !init.method) {
        if (id === rootFolder) assert.equal(init.headers['X-Goog-Drive-Resource-Keys'], rootFolder + '/0-key');
        return records.has(id) ? Response.json(records.get(id)) : new Response(null, { status: 404 });
      }
      if (init.method === 'PATCH') {
        records.get(id).trashed = JSON.parse(init.body).trashed;
        return Response.json({ id });
      }
      if (url.searchParams.get('uploadType') === 'multipart') {
        const chunks = [];
        for await (const chunk of init.body) chunks.push(chunk);
        if (failUpload) {
          failUpload = false;
          return new Response(null, { status: 500 });
        }
        const data = Buffer.concat(chunks);
        assert.equal(String(data.length), init.headers['Content-Length']);
        const [, json, part] = data.toString('utf8').split('\r\n\r\n');
        const content = part.split('\r\n--itflow-')[0];
        return create(JSON.parse(json.split('\r\n--itflow-')[0]), content);
      }
      if (init.method === 'POST' && url.searchParams.get('uploadType') === 'resumable') {
        incompleteUpload = JSON.parse(init.body);
        return new Response(null, { headers: { location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=resume' } });
      }
      if (init.method === 'PUT') {
        if (init.headers['Content-Range']?.startsWith('bytes */')) {
          return new Response(null, { status: 308, headers: { range: 'bytes=0-262143' } });
        }
        const chunks = [];
        for await (const chunk of init.body) chunks.push(chunk);
        if (!init.headers['Content-Range']) return new Response(null, { status: 308 });
        assert.match(init.headers['Content-Range'], /^bytes 262144-/);
        assert.equal(String(Buffer.concat(chunks).length), init.headers['Content-Length']);
        return create(incompleteUpload);
      }
      assert.equal(url.searchParams.get('supportsAllDrives'), 'true');
      return create(JSON.parse(init.body));
    },
  };
}

async function start(google, pool, options = {}) {
  const server = await createApp({ pool, adminEmail, adminPassword: password,
    googleClientId: 'test-client', googleClientSecret: 'test-secret', googleFetch: google.fetch,
    ...options,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    origin,
    async request(path, { cookie, method = 'GET', data, allowOrigin = true, expected = 200 } = {}) {
      const clientRequest = new Request(origin + path, { method,
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...(allowOrigin ? { Origin: options.origin || origin } : {}),
          ...(data && !(data instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
        body: data instanceof FormData ? data : data && JSON.stringify(data),
      });
      const payload = clientRequest.body && Buffer.from(await clientRequest.arrayBuffer());
      const res = await new Promise((resolve, reject) => {
        const headers = Object.fromEntries(clientRequest.headers);
        if (options.origin) headers.host = new URL(options.origin).host;
        if (payload) headers['content-length'] = payload.length;
        const req = httpRequest(clientRequest.url, { method, headers }, response => {
          const chunks = [];
          response.on('data', chunk => chunks.push(chunk));
          response.on('error', reject);
          response.on('end', () => resolve(new Response(Buffer.concat(chunks), {
            status: response.statusCode, headers: response.headers,
          })));
        });
        req.on('error', reject);
        req.end(payload || undefined);
      });
      const result = res.status === 303 ? null : await res.json();
      assert.equal(res.status, expected, path + ' ' + result?.error);
      return { res, result };
    },
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

function form(mode, name, files, directories = []) {
  const data = new FormData();
  data.append('metadata', JSON.stringify({ mode, name, files: files.map(([path]) => path), directories, note: 'Bàn giao' }));
  files.forEach(([, bytes], i) => data.append('file-' + i, new Blob([bytes]), 'upload'));
  return data;
}

test('Drive OAuth, uploads and drafts preserve the project folder and submitter', async () => {
  const google = simulateGoogle();
  const pool = testPool();
  const app = await start(google, pool);
  let otherInstance;
  try {
    async function login(email) {
      const { res } = await app.request('/api/login', { method: 'POST', data: { email, password } });
      return res.headers.get('set-cookie').split(';')[0];
    }
    const pm = await login(adminEmail);
    async function member(name, role) {
      const email = role.toLowerCase() + '@example.test';
      const { result: user } = await app.request('/api/users', { method: 'POST', cookie: pm,
        data: { email, name, role, password }, expected: 201 });
      return { ...user, cookie: await login(email) };
    }
    const developerAccount = await member('Developer', 'DEV');
    const dev = developerAccount.cookie;
    const testerAccount = await member('Tester', 'TESTER');
    const tester = testerAccount.cookie;
    const projectData = { name: 'Drive project', startDate: '2026-12-01', endDate: '2026-12-31',
      memberIds: [developerAccount.id, testerAccount.id], driveFolderUrl: folderUrl };
    await app.request('/api/projects', { method: 'POST', cookie: pm, data: { ...projectData,
      driveFolderUrl: 'https://drive.google.com/file/d/invalid/view' }, expected: 400 });
    const { result: project } = await app.request('/api/projects', { method: 'POST', cookie: pm, data: projectData, expected: 201 });
    const { result: workspace } = await app.request('/api/workspace', { cookie: pm });
    const phase = workspace.phases.find(item => item.projectId === project.id);
    const { result: task } = await app.request('/api/projects/' + project.id + '/tasks', { method: 'POST', cookie: pm,
      data: { title: 'Drive task', phaseId: phase.id, assigneeId: developerAccount.id,
        priority: 'medium', deadline: '2026-12-20' }, expected: 201 });
    const path = '/api/tasks/' + task.id;
    const { result: auth, res: authRes } = await app.request('/api/google/connect', { method: 'POST', cookie: dev, data: {} });
    const redirect = new URL(auth.redirect);
    assert.equal(redirect.searchParams.get('redirect_uri'), app.origin + '/api/google/callback');
    assert.match(authRes.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
    const oauthCookie = authRes.headers.get('set-cookie').split(';')[0];
    const callback = '/api/google/callback?code=test-code&state=' + redirect.searchParams.get('state');
    const { res: denied } = await app.request(callback, { expected: 303 });
    assert.equal(denied.headers.get('location'), '/?google=failed');
    otherInstance = await start(google, pool, { origin: app.origin, vercel: true });
    const { res: connected } = await otherInstance.request(callback, { cookie: oauthCookie, expected: 303 });
    assert.equal(connected.headers.get('location'), '/?google=connected');
    const { res: replayed } = await app.request(callback, { cookie: oauthCookie, expected: 303 });
    assert.equal(replayed.headers.get('location'), '/?google=failed');
    const { result: unauthorizedPm } = await app.request('/api/workspace', { cookie: pm });
    assert.equal(unauthorizedPm.drive.connected, false);
    const { result: developer } = await app.request('/api/workspace', { cookie: dev });
    assert.equal(developer.drive.connected, true);
    assert.equal(developer.projects.find(p => p.id === project.id).driveFolderUrl, folderUrl);
    await app.request(path + '/submissions', { method: 'POST', cookie: dev,
      data: { fileName: 'Khảo sát', driveUrl: 'https://drive.google.com/file/d/Survey/view' } });
    const upload = path + '/drive/uploads/' + randomUUID();
    const data = form('folder', 'Deliverables', [[['design', 'notes.txt'], 'expected file content']], [['empty']]);
    await app.request(upload, { method: 'POST', cookie: tester, data, expected: 403 });
    await app.request(upload, { method: 'POST', cookie: dev, data, allowOrigin: false, expected: 403 });
    const { result: submission } = await otherInstance.request(upload, { method: 'POST', cookie: dev, data, expected: 201 });
    await app.request(upload, { method: 'POST', cookie: dev, data, expected: 201 });
    const allRecords = () => [...google.records.values()];
    const recordsNamed = name => allRecords().filter(file => file.name === name);
    const [uploadedFolder] = recordsNamed('Deliverables');
    const [nested] = recordsNamed('design');
    assert.deepEqual(uploadedFolder.parents, [rootFolder]);
    assert.deepEqual(recordsNamed('empty')[0].parents, [uploadedFolder.id]);
    assert.deepEqual(recordsNamed('notes.txt')[0].parents, [nested.id]);
    assert.equal(recordsNamed('notes.txt')[0].bytes, 'expected file content');
    assert.equal(recordsNamed('Deliverables').length, 1);
    assert.equal(submission.driveUrl, 'https://drive.google.com/drive/folders/' + uploadedFolder.id);

    google.failNextUpload();
    await app.request(path + '/drive/uploads/' + randomUUID(), { method: 'POST', cookie: dev,
      data: form('folder', 'Incomplete', [[['file.txt'], 'abc']]), expected: 502 });
    assert.equal(recordsNamed('Incomplete')[0].trashed, true);

    const large = new Uint8Array(6 * 1024 * 1024);
    const largeUpload = path + '/drive/uploads/' + randomUUID();
    assert.equal((await otherInstance.request('/api/workspace', { cookie: dev })).result.drive.maxBytes, 4 * 1024 * 1024);
    await otherInstance.request(largeUpload, { method: 'POST', cookie: dev,
      data: form('file', 'large.bin', [[['large.bin'], large]]), expected: 413 });
    await app.request(largeUpload, { method: 'POST', cookie: dev,
      data: form('file', 'large.bin', [[['large.bin'], large]]), expected: 201 });
    assert.deepEqual(recordsNamed('large.bin')[0].parents, [rootFolder]);

    const draft = path + '/drive/drafts/' + randomUUID();
    const { result: created } = await app.request(draft, { method: 'POST', cookie: dev,
      data: { name: 'Sprint Plan', source: 'sheet' }, expected: 201 });
    assert.equal(created.source, 'sheet');
    assert.match(created.driveUrl, /^https:\/\/docs\.google\.com\/spreadsheets\//);
    const native = google.records.get(created.driveFileId);
    assert.deepEqual(native.parents, [rootFolder]);
    const { result: drafts } = await app.request(path + '/drive/drafts', { cookie: dev });
    assert.equal(drafts.drafts.length, 1);
    assert.equal((await app.request(path + '/drive/drafts', { cookie: pm })).result.drafts.length, 0);
    native.parents = ['OtherFolder'];
    await app.request(draft + '/submit', { method: 'POST', cookie: dev, data: {}, expected: 409 });
    native.parents = [rootFolder];
    await app.request(draft + '/submit', { method: 'POST', cookie: dev, data: { note: 'Bản Sheet' }, expected: 201 });
    await app.request(draft + '/submit', { method: 'POST', cookie: dev, data: {}, expected: 201 });
    const { result: final } = await app.request('/api/workspace', { cookie: pm });
    const finalTask = final.tasks.find(t => t.id === task.id);
    assert.equal(finalTask.status, 'in_review');
    assert.deepEqual(finalTask.submissions.slice(-3).map(s => s.source), ['folder', 'file', 'sheet']);
    assert.equal(finalTask.submissions.at(-1).submittedBy, developerAccount.id);
    assert.equal((await app.request(path + '/drive/drafts', { cookie: dev })).result.drafts.length, 0);
    for (const [source, mime] of [['doc', 'document'], ['slides', 'presentation']]) {
      const { result: draft } = await app.request(path + '/drive/drafts/' + randomUUID(),
        { method: 'POST', cookie: dev, data: { name: source + ' draft', source }, expected: 201 });
      assert.equal(google.records.get(draft.driveFileId).mimeType, 'application/vnd.google-apps.' + mime);
      assert.match(draft.driveUrl, /^https:\/\/docs\.google\.com\//);
    }
    await otherInstance.request('/api/google/disconnect', { method: 'POST', cookie: dev, data: {} });
    assert.equal((await app.request('/api/workspace', { cookie: dev })).result.drive.connected, false);
  } finally {
    await otherInstance?.close();
    await app.close();
    await pool.end();
  }
});

test('standalone Neon SQL is repeatable and leaves tables empty', async () => {
  const pool = testPool();
  try {
    const schema = await readFile(join(__dirname, '..', 'schema.sql'), 'utf8');
    await pool.query(schema);
    await pool.query(schema);
    for (const table of ['users', 'projects', 'project_links', 'tasks', 'submissions', 'messages']) {
      assert.deepEqual((await pool.query('SELECT * FROM ' + table)).rows, []);
    }
  } finally {
    await pool.end();
  }
});
