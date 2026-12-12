const { createCipheriv, createDecipheriv, createHash, randomBytes } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { Readable } = require('node:stream');
const { AppError, ensure, driveLink } = require('./shared');

const driveScope = 'https://www.googleapis.com/auth/drive';
const oauthEndpoint = 'https://accounts.google.com/o/oauth2/v2/auth';
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const apiEndpoint = 'https://www.googleapis.com/drive/v3/files';
const uploadEndpoint = 'https://www.googleapis.com/upload/drive/v3/files';
const folderMime = 'application/vnd.google-apps.folder';
const mimeTypes = {
  doc: 'application/vnd.google-apps.document',
  sheet: 'application/vnd.google-apps.spreadsheet',
  slides: 'application/vnd.google-apps.presentation',
};
const editorPaths = { doc: 'document', sheet: 'spreadsheets', slides: 'presentation' };
const callbackPath = '/api/google/callback';
const fileIdPattern = /^[a-zA-Z0-9_-]{1,200}$/;

function apiUrl(endpoint, query) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({ supportsAllDrives: 'true', ...query });
  return url;
}

function fileLink(file, source) {
  ensure(typeof file.id === 'string' && fileIdPattern.test(file.id), 'Google Drive không trả về mã tệp hợp lệ.', 502);
  const fallback = source === 'folder' ? 'https://drive.google.com/drive/folders/' + file.id
    : editorPaths[source] ? 'https://docs.google.com/' + editorPaths[source] + '/d/' + file.id + '/edit'
      : 'https://drive.google.com/file/d/' + file.id + '/view';
  if (!file.webViewLink) return fallback;
  try {
    return driveLink(file.webViewLink);
  } catch {
    return fallback;
  }
}

class GoogleDrive {
  constructor({ googleClientId, googleClientSecret, googleFetch = fetch }, store) {
    if (Boolean(googleClientId) !== Boolean(googleClientSecret)) {
      throw new Error('Cần thiết lập cả ITFLOW_GOOGLE_CLIENT_ID và ITFLOW_GOOGLE_CLIENT_SECRET.');
    }
    this.clientId = googleClientId;
    this.clientSecret = googleClientSecret;
    this.enabled = Boolean(googleClientId);
    this.fetch = googleFetch;
    this.store = store;
    if (this.enabled) this.key = createHash('sha256').update('itflow/google-token/v1\0').update(googleClientSecret).digest();
  }

  encryptToken(token, sessionHash) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(sessionHash));
    const payload = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), payload]).toString('base64url');
  }

  async token(session) {
    if (!this.enabled) return null;
    const stored = await this.store.googleToken(session);
    if (!stored) return null;
    try {
      const data = Buffer.from(stored, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', this.key, data.subarray(0, 12));
      decipher.setAAD(Buffer.from(createHash('sha256').update(session).digest('hex')));
      decipher.setAuthTag(data.subarray(12, 28));
      const token = Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
      return { stored, token };
    } catch {
      return null;
    }
  }

  async start(session, origin) {
    ensure(this.enabled, 'Máy chủ ITFlow chưa được cấu hình Google Drive.', 503);
    const state = randomBytes(32).toString('hex');
    const verifier = randomBytes(32).toString('base64url');
    const redirectUri = origin + callbackPath;
    await this.store.startGoogleFlow(session, state, verifier, redirectUri);
    const url = new URL(oauthEndpoint);
    url.search = new URLSearchParams({
      client_id: this.clientId, redirect_uri: redirectUri, response_type: 'code', scope: driveScope,
      access_type: 'online', state, prompt: 'select_account',
      code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    return { state, url: url.href };
  }

  async finish(origin, query, cookie) {
    const state = query.get('state');
    if (!this.enabled || state !== cookie || !/^[a-f0-9]{64}$/.test(state ?? '')) return 'failed';
    const redirectUri = origin + callbackPath;
    const flow = await this.store.consumeGoogleFlow(state, redirectUri);
    if (!flow) return 'failed';
    if (query.has('error')) return 'denied';
    const code = query.get('code');
    if (!code || code.length > 2048) return 'failed';
    try {
      const response = await this.fetch(tokenEndpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
        body: new URLSearchParams({ code, client_id: this.clientId, client_secret: this.clientSecret,
          redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: flow.verifier }),
      });
      if (!response.ok) return 'failed';
      const data = await response.json();
      if (typeof data.access_token !== 'string' || !data.access_token || !Number.isFinite(data.expires_in)
        || data.expires_in <= 30 || !data.scope?.split(/\s+/).includes(driveScope)) return 'failed';
      const expires = Date.now() + Math.floor((data.expires_in - 30) * 1000);
      return await this.store.saveGoogleToken(state, this.encryptToken(data.access_token, flow.session_hash), expires)
        ? 'connected' : 'failed';
    } catch {
      return 'failed';
    }
  }

  async status(session) {
    return { enabled: this.enabled, connected: Boolean(await this.token(session)) };
  }

  disconnect(session) {
    return this.store.disconnectGoogle(session);
  }

  async request(session, url, init = {}, allowedStatuses = []) {
    ensure(this.enabled, 'Máy chủ ITFlow chưa được cấu hình Google Drive.', 503);
    const token = await this.token(session);
    ensure(token, 'Hãy kết nối Google Drive để tiếp tục.', 424);
    let response;
    try {
      response = await this.fetch(url, {
        ...init, redirect: 'error',
        headers: { ...init.headers, Authorization: 'Bearer ' + token.token },
        signal: AbortSignal.timeout(init.body && init.duplex ? 240_000 : 20_000),
      });
    } catch {
      throw new AppError(502, 'Không thể hoàn tất yêu cầu tới Google Drive. Hãy thử lại.');
    }
    if (response.ok || allowedStatuses.includes(response.status)) return response;
    if (response.status === 401) {
      await this.store.invalidateGoogleToken(session, token.stored);
      throw new AppError(424, 'Kết nối Google Drive đã hết hạn. Hãy kết nối lại.');
    }
    const details = await response.json().catch(() => ({}));
    const reason = details.error?.errors?.[0]?.reason;
    if (response.status === 429 || ['rateLimitExceeded', 'userRateLimitExceeded'].includes(reason)) {
      throw new AppError(503, 'Google Drive đang giới hạn số yêu cầu. Hãy thử lại sau.');
    }
    if (reason === 'storageQuotaExceeded') throw new AppError(409, 'Tài khoản Google Drive đã hết dung lượng.');
    if (response.status === 403 || response.status === 404) {
      throw new AppError(424, 'Google Drive không tìm thấy mục hoặc tài khoản Google chưa được cấp quyền phù hợp.');
    }
    throw new AppError(502, 'Google Drive chưa hoàn tất thao tác. Hãy thử lại.');
  }

  resourceHeaders(folder) {
    return folder.resourceKey ? { 'X-Goog-Drive-Resource-Keys': folder.id + '/' + folder.resourceKey } : {};
  }

  async checkFolder(session, folder) {
    const response = await this.request(session, apiUrl(apiEndpoint + '/' + folder.id, {
      fields: 'id,mimeType,trashed,capabilities(canAddChildren)',
    }), { headers: this.resourceHeaders(folder) });
    const file = await response.json();
    ensure(file.mimeType === folderMime && !file.trashed, 'Liên kết không trỏ tới một thư mục Google Drive đang hoạt động.', 422);
    ensure(file.capabilities?.canAddChildren, 'Tài khoản Google cần được cấp quyền thêm tệp vào thư mục dự án.', 424);
  }

  async checkDraft(session, folder, draft) {
    const response = await this.request(session, apiUrl(apiEndpoint + '/' + draft.driveFileId, {
      fields: 'id,name,webViewLink,parents,trashed,mimeType',
    }), { headers: this.resourceHeaders(folder) });
    const file = await response.json();
    ensure(file.id === draft.driveFileId && !file.trashed && file.mimeType === mimeTypes[draft.source]
      && file.parents?.includes(folder.id), 'Bản nháp phải nằm trong thư mục Drive hiện tại của dự án.', 409);
    return { fileName: file.name ?? draft.fileName, driveUrl: fileLink(file, draft.source) };
  }

  async createItem(session, parentId, folder, name, source) {
    const response = await this.request(session, apiUrl(apiEndpoint, { fields: 'id,name,webViewLink' }), {
      method: 'POST', headers: { ...this.resourceHeaders(folder), 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: source === 'folder' ? folderMime : mimeTypes[source], parents: [parentId] }),
    });
    const file = await response.json();
    return { driveFileId: file.id, driveUrl: fileLink(file, source), fileName: file.name ?? name, source };
  }

  async uploadFile(session, parentId, folder, file) {
    const metadata = { name: file.name, parents: [parentId] };
    const query = { fields: 'id,name,webViewLink' };
    let response;
    if (file.size <= 5 * 1024 * 1024) {
      const boundary = 'itflow-' + randomBytes(16).toString('hex');
      const prefix = Buffer.from('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'
        + JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: ' + file.mimeType + '\r\n\r\n');
      const suffix = Buffer.from('\r\n--' + boundary + '--\r\n');
      const content = async function* () {
        yield prefix;
        yield* createReadStream(file.path);
        yield suffix;
      };
      response = await this.request(session, apiUrl(uploadEndpoint, { ...query, uploadType: 'multipart' }), {
        method: 'POST', duplex: 'half', body: Readable.from(content()),
        headers: { ...this.resourceHeaders(folder), 'Content-Type': 'multipart/related; boundary=' + boundary,
          'Content-Length': String(prefix.length + file.size + suffix.length) },
      });
    } else {
      const start = await this.request(session, apiUrl(uploadEndpoint, { ...query, uploadType: 'resumable' }), {
        method: 'POST', body: JSON.stringify(metadata),
        headers: { ...this.resourceHeaders(folder), 'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': file.mimeType, 'X-Upload-Content-Length': String(file.size) },
      });
      const location = start.headers.get('location');
      ensure(location, 'Google Drive không trả về địa chỉ tải tệp.', 502);
      const upload = URL.parse(location);
      const target = new URL(uploadEndpoint);
      ensure(upload?.origin === target.origin && upload.pathname === target.pathname,
        'Google Drive trả về địa chỉ tải tệp không hợp lệ.', 502);
      const send = (offset) => this.request(session, upload, {
        method: 'PUT', duplex: 'half', body: createReadStream(file.path, { start: offset }),
        headers: { 'Content-Type': file.mimeType, 'Content-Length': String(file.size - offset),
          ...(offset ? { 'Content-Range': 'bytes ' + offset + '-' + (file.size - 1) + '/' + file.size } : {}) },
      }, [308]);
      try {
        response = await send(0);
      } catch (error) {
        if (error.status !== 502 && error.status !== 503) throw error;
        response = null;
      }
      if (!response || response.status === 308) {
        const status = await this.request(session, upload, { method: 'PUT',
          headers: { 'Content-Length': '0', 'Content-Range': 'bytes */' + file.size } }, [308]);
        if (status.status === 308) {
          const last = status.headers.get('range')?.match(/^bytes=0-(\d+)$/);
          const offset = last ? Number(last[1]) + 1 : 0;
          ensure(Number.isSafeInteger(offset) && offset < file.size, 'Không xác nhận được vị trí tải lên Google Drive.', 502);
          response = await send(offset);
        } else {
          response = status;
        }
      }
      ensure(response.ok, 'Tệp chưa được tải đầy đủ lên Google Drive.', 502);
    }
    const uploaded = await response.json();
    return { driveFileId: uploaded.id, driveUrl: fileLink(uploaded, 'file'), fileName: uploaded.name ?? file.name, source: 'file' };
  }

  async rollback(session, ids) {
    let cleaned = true;
    for (const id of ids.toReversed()) {
      try {
        await this.request(session, apiUrl(apiEndpoint + '/' + id, { fields: 'id' }), {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}',
        }, [404]);
      } catch {
        cleaned = false;
      }
    }
    return cleaned;
  }
}

module.exports = { GoogleDrive, callbackPath, mimeTypes };
