const { createHash, randomUUID } = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { roles, own, ensure, field, date, webLink, driveLink, driveFolder, credentials, hashPassword } = require('./shared');

const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
const phaseStates = ['not_started', 'in_progress', 'completed'];
const reviewable = ['todo', 'in_progress', 'changes_requested', 'in_review'];
const sessionAge = 7 * 24 * 60 * 60 * 1000;
const submittedDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23',
});
const chatTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', timeStyle: 'short' });
const membership = (parameter = 1) => `($${parameter}::boolean OR EXISTS (
  SELECT 1 FROM project_members pm WHERE pm."projectId" = p.id AND pm."userId" = $${parameter + 1}
))`;

function publicUser(user, includeEmail = true) {
  return {
    id: user.id, name: user.name, role: user.role, ...roles[user.role],
    avatar: user.name.split(/\s+/).slice(-2).map(part => Array.from(part)[0]).join('').toUpperCase(),
    ...(includeEmail ? { email: user.email } : {}),
  };
}

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function scheduledFields(input) {
  const name = field(input.name, 'Tên', 160);
  const description = field(input.description ?? '', 'Mô tả', 5000, false);
  const startDate = date(input.startDate, 'Ngày bắt đầu');
  const endDate = date(input.endDate, 'Ngày kết thúc');
  ensure(startDate <= endDate, 'Ngày kết thúc phải từ ngày bắt đầu trở đi.');
  return [name, description, startDate, endDate];
}

class Store {
  constructor(pool) {
    this.pool = pool;
    this.session = new AsyncLocalStorage();
    this.rateLimitCleanup = 0;
  }

  async get(sql, ...params) { return (await this.all(sql, ...params))[0]; }

  async all(sql, ...params) {
    const { rows } = await this.run(sql, ...params);
    return rows.map(({ sort_id, ...row }) => row);
  }

  run(sql, ...params) {
    return (this.session.getStore() ?? this.pool).query(sql, params);
  }

  async transaction(fn, { readOnly = false } = {}) {
    const client = await this.pool.connect();
    let releaseError;
    try {
      await client.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
      // Serialize workspace mutations, including code allocation and review against the latest submission.
      if (!readOnly) await client.query('SELECT pg_advisory_xact_lock(97103421)');
      const result = await this.session.run(client, fn);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        releaseError = rollbackError;
      }
      throw error;
    } finally {
      client.release(releaseError);
    }
  }

  async initialize(options) {
    await this.transaction(async () => {
      await this.run(schema);
      if (await this.get("SELECT id FROM users WHERE role = 'PM' LIMIT 1")) return;
      ensure(options.adminEmail && options.adminPassword,
        'Cơ sở dữ liệu chưa có PM. Hãy thiết lập ITFLOW_ADMIN_EMAIL và ITFLOW_ADMIN_PASSWORD.');
      const { email, password } = credentials(options.adminEmail, options.adminPassword);
      await this.addUser({ id: randomUUID(), email, name: 'Quản trị ITFlow', role: 'PM' }, await hashPassword(password));
    });
  }

  addUser(user, hash) {
    return this.run('INSERT INTO users(id, email, name, role, password_hash) VALUES ($1, $2, $3, $4, $5)',
      user.id, user.email, user.name, user.role, hash);
  }

  userByEmail(email) {
    return this.get('SELECT * FROM users WHERE email = $1', email);
  }

  async recordLogin(email, address) {
    const now = Date.now();
    if (now >= this.rateLimitCleanup) {
      this.rateLimitCleanup = now + 60_000;
      await this.run('DELETE FROM sign_in_attempts WHERE expires_at <= $1', now);
    }
    const increment = key => this.get(`INSERT INTO sign_in_attempts(attempt_key, attempts, expires_at)
      VALUES ($1, 1, $3)
      ON CONFLICT (attempt_key) DO UPDATE SET
        attempts = CASE WHEN sign_in_attempts.expires_at <= $2 THEN 1 ELSE sign_in_attempts.attempts + 1 END,
        expires_at = CASE WHEN sign_in_attempts.expires_at <= $2 THEN EXCLUDED.expires_at ELSE sign_in_attempts.expires_at END
      RETURNING attempts`, key, now, now + 600_000);
    const message = 'Bạn đã thử đăng nhập quá nhiều lần. Hãy thử lại sau vài phút.';
    const ip = await increment(tokenHash('ip:' + address));
    ensure(ip.attempts <= 120, message, 429);
    const key = tokenHash('login:' + address + '|' + email);
    const account = await increment(key);
    ensure(account.attempts <= 12, message, 429);
    return key;
  }

  async createSession(user, token, previous, loginKey) {
    await this.transaction(async () => {
      const current = await this.userByEmail(user.email);
      ensure(current?.password_hash === user.password_hash, 'Email hoặc mật khẩu không đúng.', 401);
      const now = Date.now();
      await this.deleteSession(previous);
      await this.run('DELETE FROM sessions WHERE expires_at <= $1', now);
      await this.run('INSERT INTO sessions(token_hash, user_id, expires_at, seen_at) VALUES ($1, $2, $3, $4)',
        tokenHash(token), user.id, now + sessionAge, now);
      await this.run('DELETE FROM sign_in_attempts WHERE attempt_key = $1', loginKey);
    });
  }

  async sessionUser(token) {
    if (!/^[a-f0-9]{64}$/.test(token ?? '')) return null;
    const now = Date.now();
    const key = tokenHash(token);
    const user = await this.get(
      'SELECT u.*, s.seen_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > $2', key, now);
    if (user && user.seen_at < now - 20_000) await this.run('UPDATE sessions SET seen_at = $1 WHERE token_hash = $2', now, key);
    return user;
  }

  async deleteSession(token) {
    if (token) await this.run('DELETE FROM sessions WHERE token_hash = $1', tokenHash(token));
  }

  async startGoogleFlow(session, state, verifier, redirectUri) {
    const now = Date.now();
    const result = await this.run(`INSERT INTO google_drive_sessions(session_hash, state_hash, verifier, redirect_uri, flow_expires_at)
      SELECT token_hash, $2, $3, $4, $5 FROM sessions WHERE token_hash = $1 AND expires_at > $6
      ON CONFLICT (session_hash) DO UPDATE SET state_hash = excluded.state_hash, verifier = excluded.verifier,
        redirect_uri = excluded.redirect_uri, flow_expires_at = excluded.flow_expires_at`,
      tokenHash(session), tokenHash(state), verifier, redirectUri, now + 600_000, now);
    ensure(result.rowCount, 'Vui lòng đăng nhập để tiếp tục.', 401);
  }

  async consumeGoogleFlow(state, redirectUri) {
    // Lock and read the verifier before clearing it, so only one callback can exchange the code.
    return this.get(`WITH flow AS (
      SELECT g.session_hash, g.verifier FROM google_drive_sessions g JOIN sessions s ON s.token_hash = g.session_hash
      WHERE g.state_hash = $1 AND g.redirect_uri = $2 AND g.flow_expires_at > $3
        AND g.verifier IS NOT NULL AND s.expires_at > $3 FOR UPDATE OF g
    ) UPDATE google_drive_sessions g SET verifier = NULL FROM flow
      WHERE g.session_hash = flow.session_hash RETURNING g.session_hash, flow.verifier`, tokenHash(state), redirectUri, Date.now());
  }

  async saveGoogleToken(state, accessToken, expires) {
    const result = await this.run(`UPDATE google_drive_sessions g SET access_token = $2, token_expires_at = $3
      FROM sessions s WHERE g.state_hash = $1 AND g.session_hash = s.token_hash AND s.expires_at > $4`,
      tokenHash(state), accessToken, expires, Date.now());
    return Boolean(result.rowCount);
  }

  async googleToken(session) {
    if (!session) return null;
    const token = await this.get(`SELECT access_token FROM google_drive_sessions
      WHERE session_hash = $1 AND token_expires_at > $2`, tokenHash(session), Date.now());
    return token?.access_token;
  }

  async disconnectGoogle(session) {
    await this.run('DELETE FROM google_drive_sessions WHERE session_hash = $1', tokenHash(session));
  }

  async invalidateGoogleToken(session, token) {
    await this.run(`UPDATE google_drive_sessions SET access_token = NULL, token_expires_at = NULL
      WHERE session_hash = $1 AND access_token = $2`, tokenHash(session), token);
  }

  async claimDriveOperation(key) {
    const now = Date.now();
    const expires = now + 180_000;
    const result = await this.run(`WITH expired AS (DELETE FROM drive_operations WHERE expires_at <= $2 AND operation_key <> $1)
      INSERT INTO drive_operations(operation_key, expires_at) VALUES ($1, $3)
      ON CONFLICT (operation_key) DO UPDATE SET expires_at = excluded.expires_at WHERE drive_operations.expires_at <= $2`,
      key, now, expires);
    return result.rowCount ? expires : null;
  }

  async releaseDriveOperation(key, expires) {
    await this.run('DELETE FROM drive_operations WHERE operation_key = $1 AND expires_at = $2', key, expires);
  }

  async updatePassword(user, token, hash) {
    await this.transaction(async () => {
      const result = await this.run('UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = $3', hash, user.id, user.password_hash);
      ensure(result.rowCount, 'Mật khẩu vừa thay đổi. Vui lòng đăng nhập lại.', 409);
      await this.run('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', user.id, tokenHash(token));
    });
  }

  requirePM(user) {
    ensure(user.role === 'PM', 'Chức năng này chỉ dành cho Trưởng nhóm.', 403);
  }

  async requireProject(user, id) {
    ensure(await this.get(`SELECT p.id FROM projects p WHERE p.id = $1 AND ${membership(2)}`, id, user.role === 'PM', user.id),
      'Không tìm thấy dự án trong phạm vi của bạn.', 404);
  }

  async requireTask(user, id) {
    const task = await this.get(`SELECT t.* FROM tasks t JOIN projects p ON p.id = t."projectId" WHERE t.id = $1 AND ${membership(2)}`,
      id, user.role === 'PM', user.id);
    ensure(task, 'Không tìm thấy nhiệm vụ trong phạm vi của bạn.', 404);
    return task;
  }

  workspace(user) {
    return this.transaction(() => this.readWorkspace(user, [user.role === 'PM', user.id]), { readOnly: true });
  }

  async readWorkspace(user, params) {
    const projects = await this.all(`SELECT p.* FROM projects p WHERE ${membership(1)} ORDER BY p.sort_id`, ...params);
    const projectById = new Map(projects.map(p => [p.id, Object.assign(p, { memberIds: [], links: [] })]));
    const members = await this.all(`SELECT m.* FROM project_members m JOIN projects p ON p.id = m."projectId" WHERE ${membership(1)} ORDER BY m.sort_id`, ...params);
    for (const m of members) projectById.get(m.projectId).memberIds.push(m.userId);
    const links = await this.all(`SELECT l.* FROM project_links l JOIN projects p ON p.id = l."projectId" WHERE ${membership(1)} ORDER BY l.sort_id`, ...params);
    for (const { projectId, ...link } of links) projectById.get(projectId).links.push(link);
    const phases = await this.all(`SELECT ph.* FROM phases ph JOIN projects p ON p.id = ph."projectId" WHERE ${membership(1)} ORDER BY ph.sort_id`, ...params);
    const tasks = await this.all(`SELECT t.* FROM tasks t JOIN projects p ON p.id = t."projectId" WHERE ${membership(1)} ORDER BY t.sort_id`, ...params);
    const taskById = new Map(tasks.map(t => [t.id, Object.assign(t, { submissions: [] })]));
    const submissions = await this.all(`SELECT s.* FROM submissions s JOIN tasks t ON t.id = s."taskId" JOIN projects p ON p.id = t."projectId"
      WHERE ${membership(1)} ORDER BY s.sort_id`, ...params);
    for (const s of submissions) taskById.get(s.taskId).submissions.push(s);
    const users = (await this.all('SELECT id, name, email, role FROM users ORDER BY sort_id')).map(u => publicUser(u, user.role === 'PM' || u.id === user.id));
    return { user: publicUser(user), projects, phases, tasks, users };
  }

  async saveProject(user, id, input) {
    this.requirePM(user);
    const fields = scheduledFields(input);
    ensure(Array.isArray(input.memberIds) && input.memberIds.length <= 1000, 'Danh sách thành viên không hợp lệ.');
    const memberIds = new Set([user.id, ...input.memberIds]);
    const folder = input.driveFolderUrl === undefined ? undefined
      : field(input.driveFolderUrl, 'Liên kết thư mục Google Drive', 2048, false);
    const folderUrl = folder ? driveFolder(folder).url : null;
    return this.transaction(async () => {
      for (const memberId of memberIds) await this.requireUserId(memberId);
      if (id) {
        await this.requireProject(user, id);
        await this.run('UPDATE projects SET name = $1, description = $2, "startDate" = $3, "endDate" = $4 WHERE id = $5', ...fields, id);
        if (folder !== undefined) await this.run('UPDATE projects SET "driveFolderUrl" = $1 WHERE id = $2', folderUrl, id);
        for (const member of await this.all('SELECT "userId" FROM project_members WHERE "projectId" = $1', id)) {
          if (!memberIds.has(member.userId)) await this.removeMember(id, member.userId);
        }
      } else {
        id = randomUUID();
        const count = (await this.get('SELECT count(*)::integer AS total FROM projects')).total;
        const code = 'PRJ-' + String(count + 1).padStart(2, '0');
        await this.run('INSERT INTO projects(id, code, name, description, "startDate", "endDate", "driveFolderUrl") VALUES ($1, $2, $3, $4, $5, $6, $7)',
          id, code, ...fields, folderUrl);
        await this.run('INSERT INTO phases(id, "projectId", name, description, "startDate", "endDate", status) VALUES ($1, $2, $3, $4, $5, $6, $7)', randomUUID(), id,
          'Giai đoạn 1: Phân tích nghiệp vụ & Thiết kế (BA)',
          'Khảo sát yêu cầu, chốt phạm vi dự án và tài liệu đặc tả.', fields[2], fields[3], 'in_progress');
      }
      for (const memberId of memberIds) await this.run('INSERT INTO project_members("projectId", "userId") VALUES ($1, $2) ON CONFLICT DO NOTHING', id, memberId);
      return { id };
    });
  }

  async saveProjectLink(user, projectId, id, input) {
    this.requirePM(user);
    const title = field(input.title, 'Tên liên kết', 120);
    const url = webLink(input.url);
    return this.transaction(async () => {
      await this.requireProject(user, projectId);
      if (id) {
        const result = await this.run('UPDATE project_links SET title = $1, url = $2 WHERE "projectId" = $3 AND id = $4',
          title, url, projectId, id);
        ensure(result.rowCount, 'Không tìm thấy liên kết của dự án.', 404);
      } else {
        id = randomUUID();
        await this.run('INSERT INTO project_links(id, "projectId", title, url) VALUES ($1, $2, $3, $4)', id, projectId, title, url);
      }
      return { id, title, url };
    });
  }

  async requireUserId(userId) {
    ensure(typeof userId === 'string' && await this.get('SELECT id FROM users WHERE id = $1', userId), 'Thành viên không tồn tại.');
  }

  async removeMember(projectId, userId) {
    ensure(!await this.get('SELECT 1 FROM tasks WHERE "projectId" = $1 AND "assigneeId" = $2 LIMIT 1', projectId, userId),
      'Hãy đổi người phụ trách các nhiệm vụ của thành viên này trước khi gỡ khỏi dự án.', 409);
    await this.run('DELETE FROM project_members WHERE "projectId" = $1 AND "userId" = $2', projectId, userId);
  }

  async setMember(user, projectId, userId, included) {
    this.requirePM(user);
    ensure(typeof included === 'boolean', 'Thao tác thành viên không hợp lệ.');
    await this.requireUserId(userId);
    ensure(userId !== user.id || included, 'Trưởng nhóm đang quản lý dự án phải là thành viên.');
    await this.transaction(async () => {
      await this.requireProject(user, projectId);
      if (included) await this.run('INSERT INTO project_members("projectId", "userId") VALUES ($1, $2) ON CONFLICT DO NOTHING', projectId, userId);
      else await this.removeMember(projectId, userId);
    });
  }

  async savePhase(user, projectId, id, input) {
    this.requirePM(user);
    ensure(phaseStates.includes(input.status), 'Trạng thái giai đoạn không hợp lệ.');
    const fields = scheduledFields(input);
    await this.requireProject(user, projectId);
    if (id) {
      const result = await this.run('UPDATE phases SET name = $1, description = $2, "startDate" = $3, "endDate" = $4, status = $5 WHERE id = $6 AND "projectId" = $7',
        ...fields, input.status, id, projectId);
      ensure(result.rowCount, 'Không tìm thấy giai đoạn.', 404);
    } else {
      id = randomUUID();
      await this.run('INSERT INTO phases(id, "projectId", name, description, "startDate", "endDate", status) VALUES ($1, $2, $3, $4, $5, $6, $7)', id, projectId, ...fields, input.status);
    }
    return { id };
  }

  async phaseStatus(user, id, status) {
    this.requirePM(user);
    ensure(phaseStates.includes(status), 'Trạng thái giai đoạn không hợp lệ.');
    ensure((await this.run('UPDATE phases SET status = $1 WHERE id = $2', status, id)).rowCount, 'Không tìm thấy giai đoạn.', 404);
  }

  async saveTask(user, projectId, id, input) {
    this.requirePM(user);
    const title = field(input.title, 'Tên nhiệm vụ', 200);
    const description = field(input.description ?? '', 'Mô tả', 5000, false);
    const assignee = field(input.assigneeId, 'Người thực hiện', 64);
    const phase = field(input.phaseId, 'Giai đoạn', 64);
    const deadline = date(input.deadline, 'Hạn hoàn thành');
    const { priority } = input;
    ensure(['high', 'medium', 'low'].includes(priority), 'Độ ưu tiên không hợp lệ.');
    return this.transaction(async () => {
      await this.requireProject(user, projectId);
      ensure(await this.get('SELECT 1 FROM phases WHERE "projectId" = $1 AND id = $2', projectId, phase), 'Giai đoạn không thuộc dự án.');
      ensure(await this.get('SELECT 1 FROM project_members WHERE "projectId" = $1 AND "userId" = $2', projectId, assignee), 'Người thực hiện phải là thành viên dự án.');
      if (id) {
        const result = await this.run('UPDATE tasks SET title = $1, description = $2, "assigneeId" = $3, "phaseId" = $4, deadline = $5, priority = $6 WHERE id = $7 AND "projectId" = $8',
          title, description, assignee, phase, deadline, priority, id, projectId);
        ensure(result.rowCount, 'Không tìm thấy nhiệm vụ.', 404);
        return await this.get('SELECT id, code FROM tasks WHERE id = $1', id);
      }
      id = randomUUID();
      const count = (await this.get('SELECT count(*)::integer AS total FROM tasks WHERE "projectId" = $1', projectId)).total;
      const project = await this.get('SELECT code FROM projects WHERE id = $1', projectId);
      const code = project.code + '-' + String(count + 1).padStart(2, '0');
      await this.run('INSERT INTO tasks(id, code, "projectId", "phaseId", title, description, "assigneeId", priority, deadline, status, "reviewNote") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)',
        id, code, projectId, phase, title, description, assignee, priority, deadline, 'todo', '');
      return { id, code };
    });
  }

  async taskStatus(user, id, status) {
    ensure(['todo', 'in_progress'].includes(status), 'Hãy nộp kết quả để chuyển sang Chờ duyệt.');
    await this.transaction(async () => {
      const task = await this.requireTask(user, id);
      ensure(user.role === 'PM' || task.assigneeId === user.id, 'Chỉ người được giao nhiệm vụ hoặc Trưởng nhóm được cập nhật.', 403);
      ensure(['todo', 'in_progress', 'changes_requested'].includes(task.status), 'Nhiệm vụ đang chờ duyệt hoặc đã hoàn thành.', 409);
      await this.run('UPDATE tasks SET status = $1 WHERE id = $2', status, id);
    });
  }

  async submit(user, id, input) {
    const fileName = field(input.fileName, 'Tên tài liệu', 255);
    const link = webLink(input.driveUrl, 'Liên kết kết quả');
    const note = field(input.note ?? '', 'Ghi chú', 2000, false);
    await this.transaction(async () => {
      this.requireOpenSubmission(await this.requireSubmitter(user, id));
      await this.insertSubmission(user.id, id, { id: randomUUID(), driveUrl: link, fileName, source: 'link' }, note);
    });
  }

  async requireSubmitter(user, taskId) {
    const task = await this.requireTask(user, taskId);
    ensure(user.role === 'PM' || task.assigneeId === user.id, 'Chỉ người được giao nhiệm vụ hoặc Trưởng nhóm được nộp kết quả.', 403);
    const project = await this.get('SELECT "driveFolderUrl" FROM projects WHERE id = $1', task.projectId);
    return { ...task, driveFolderUrl: project.driveFolderUrl };
  }

  requireOpenSubmission(task) {
    ensure(reviewable.includes(task.status), 'Nhiệm vụ đã hoàn thành.', 409);
  }

  async driveTarget(user, taskId, expectedId) {
    const task = await this.requireSubmitter(user, taskId);
    this.requireOpenSubmission(task);
    ensure(task.driveFolderUrl, 'Trưởng nhóm cần gắn thư mục Google Drive cho dự án.', 409);
    const folder = driveFolder(task.driveFolderUrl);
    ensure(!expectedId || folder.id === expectedId, 'Thư mục Drive của dự án đã thay đổi. Hãy mở lại nhiệm vụ.', 409);
    return folder;
  }

  async insertSubmission(userId, taskId, artifact, note) {
    const timestamp = submittedDate.format(new Date()).replace(',', '');
    await this.run(`INSERT INTO submissions(id, "taskId", "submittedBy", "submittedAt", "driveUrl", "fileName", note, source, "driveFileId")
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, artifact.id, taskId, userId, timestamp, artifact.driveUrl, artifact.fileName,
    note, artifact.source, artifact.driveFileId ?? null);
    await this.run("UPDATE tasks SET status = 'in_review' WHERE id = $1", taskId);
    return { id: artifact.id, driveUrl: artifact.driveUrl };
  }

  async uploadedSubmission(user, taskId, id) {
    return await this.get(`SELECT id, "driveUrl" FROM submissions WHERE id = $1 AND "taskId" = $2 AND "submittedBy" = $3 AND source IN ('file', 'folder')`,
      id, taskId, user.id);
  }

  async saveDriveUpload(user, taskId, folderId, artifact, note) {
    return this.transaction(async () => {
      await this.driveTarget(user, taskId, folderId);
      return await this.insertSubmission(user.id, taskId, artifact, note);
    });
  }

  async driveDrafts(user, taskId) {
    await this.requireSubmitter(user, taskId);
    return await this.all('SELECT * FROM drive_drafts WHERE "taskId" = $1 AND "userId" = $2 AND "submissionId" IS NULL ORDER BY sort_id DESC', taskId, user.id);
  }

  async driveDraft(user, taskId, id) {
    return await this.get('SELECT * FROM drive_drafts WHERE id = $1 AND "taskId" = $2 AND "userId" = $3', id, taskId, user.id);
  }

  async saveDriveDraft(user, taskId, folderId, artifact) {
    return this.transaction(async () => {
      await this.driveTarget(user, taskId, folderId);
      await this.run(`INSERT INTO drive_drafts(id, "taskId", "userId", "folderId", "driveFileId", "driveUrl", "fileName", source)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, artifact.id, taskId, user.id, folderId, artifact.driveFileId,
      artifact.driveUrl, artifact.fileName, artifact.source);
      return await this.driveDraft(user, taskId, artifact.id);
    });
  }

  async submitDriveDraft(user, taskId, draftId, driveFile, note) {
    return this.transaction(async () => {
      const draft = await this.driveDraft(user, taskId, draftId);
      ensure(draft, 'Không tìm thấy bản nháp.', 404);
      if (draft.submissionId) return { id: draft.submissionId, driveUrl: draft.driveUrl };
      await this.driveTarget(user, taskId, draft.folderId);
      const result = await this.insertSubmission(user.id, taskId, { ...draft, ...driveFile, id: randomUUID() }, note);
      await this.run('UPDATE drive_drafts SET "submissionId" = $1, "fileName" = $2, "driveUrl" = $3 WHERE id = $4',
        result.id, driveFile.fileName, driveFile.driveUrl, draftId);
      return result;
    });
  }

  async review(user, id, input) {
    this.requirePM(user);
    const { decision } = input;
    ensure(['done', 'changes_requested'].includes(decision), 'Kết quả duyệt không hợp lệ.');
    const note = field(input.note ?? '', 'Nhận xét', 2000, decision === 'changes_requested');
    const submissionId = field(input.submissionId, 'Bản nộp', 64);
    await this.transaction(async () => {
      const task = await this.requireTask(user, id);
      const latestSubmission = await this.get('SELECT id FROM submissions WHERE "taskId" = $1 ORDER BY sort_id DESC LIMIT 1', id);
      ensure(task.status === 'in_review' && latestSubmission?.id === submissionId,
        'Bản nộp đã thay đổi hoặc đã được duyệt. Hãy mở lại nhiệm vụ để xem bản mới nhất.', 409);
      await this.run('UPDATE tasks SET status = $1, "reviewNote" = $2 WHERE id = $3', decision, note, id);
    });
  }

  chat(user, channel, { after = 0, before } = {}) {
    const projectId = channel === 'general' ? null : channel;
    return this.transaction(async () => {
      if (projectId) await this.requireProject(user, projectId);
      const params = [user.role === 'PM', user.id, projectId];
      let predicate = '';
      let order = 'DESC';
      if (after) {
        predicate = 'AND m.seq > $4';
        params.push(after);
        order = 'ASC';
      } else if (before) {
        predicate = 'AND m.seq < $4';
        params.push(before);
      }
      const rows = await this.all(`SELECT m.*, CASE WHEN ${membership(1)} THEN t.code END AS "taskCode", t.title AS "taskTitle"
        FROM messages m LEFT JOIN tasks t ON t.id = m."taskId" LEFT JOIN projects p ON p.id = t."projectId"
        WHERE m."projectId" IS NOT DISTINCT FROM $3 ${predicate} ORDER BY m.seq ${order} LIMIT 61`, ...params);
      const more = rows.length > 60;
      const entries = rows.slice(0, 60);
      if (order === 'DESC') entries.reverse();
      const now = Date.now();
      const onlineIds = (await this.all('SELECT DISTINCT user_id AS id FROM sessions WHERE expires_at > $1 AND seen_at >= $2 ORDER BY id',
        now, now - 65_000)).map(row => row.id);
      return { messages: entries.map(m => ({
        seq: m.seq, id: m.id, senderId: m.senderId, time: m.sentAt, text: m.text,
        attachment: m.taskCode ? { type: 'task', taskId: m.taskId, code: m.taskCode, title: m.taskTitle }
          : m.driveUrl ? { type: 'drive', url: m.driveUrl, name: m.fileName }
            : m.taskId ? { type: 'unavailable' } : null,
      })), more, onlineIds };
    }, { readOnly: true });
  }

  async insertMessage({ id, projectId, senderId, sentAt, text, taskId, link, fileName }) {
    await this.run('INSERT INTO messages(id, "projectId", "senderId", "sentAt", text, "taskId", "driveUrl", "fileName") VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      id, projectId, senderId, sentAt, text, taskId ?? null, link ?? null, fileName ?? null);
  }

  async postChat(user, channel, input) {
    const projectId = channel === 'general' ? null : channel;
    const text = field(input.text ?? '', 'Tin nhắn', 3000, false);
    const attachment = input.attachment;
    ensure(text || attachment, 'Vui lòng nhập tin nhắn hoặc đính kèm tài liệu.');
    await this.transaction(async () => {
      if (projectId) await this.requireProject(user, projectId);
      let taskId, link, fileName;
      if (attachment) {
        ensure(['task', 'drive'].includes(attachment.type), 'Tệp đính kèm không hợp lệ.');
        if (attachment.type === 'task') {
          const task = await this.requireTask(user, field(attachment.taskId, 'Nhiệm vụ', 64));
          ensure(!projectId || task.projectId === projectId, 'Nhiệm vụ phải thuộc kênh dự án hiện tại.');
          taskId = task.id;
        } else {
          link = driveLink(attachment.url);
          fileName = field(attachment.name, 'Tên tài liệu', 255);
        }
      }
      await this.insertMessage({ id: randomUUID(), projectId, senderId: user.id,
        sentAt: chatTime.format(new Date()), text, taskId, link, fileName });
    });
  }

  async createUser(user, input) {
    this.requirePM(user);
    const { email, password } = credentials(input.email, input.password);
    const name = field(input.name, 'Họ và tên', 100);
    ensure(own(roles, input.role), 'Vai trò không hợp lệ.');
    const hash = await hashPassword(password);
    const account = { id: randomUUID(), email, name, role: input.role };
    await this.transaction(async () => {
      ensure(!await this.userByEmail(email), 'Email đã được sử dụng.', 409);
      await this.addUser(account, hash);
    });
    return publicUser(account);
  }

}

module.exports = { Store, sessionAge };
