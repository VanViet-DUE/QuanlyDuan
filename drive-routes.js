const { mimeTypes } = require('./drive');
const { receiveUpload, uploadToFolder, maxBytes, maxFiles, maxFolders } = require('./drive-upload');
const { AppError, ensure, field, own } = require('./shared');

const taskDrivePath = /^\/api\/tasks\/([a-zA-Z0-9-]{1,64})\/drive\/(drafts|uploads)(?:\/([a-f0-9-]{36}))?(\/submit)?$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function driveRoutes(store, google, { vercel }) {
  const active = new Set();
  // Leave space for the multipart envelope within Vercel's request limit.
  const uploadLimit = vercel ? 4 * 1024 * 1024 : maxBytes;
  let concurrentUploads = 0;

  async function createOnDrive(session, id, taskId, operation) {
    const key = taskId + ':' + id;
    ensure(!active.has(key), 'Thao tác này đang được xử lý. Hãy thử lại sau.', 409);
    active.add(key);
    const created = [];
    let lease;
    try {
      if (vercel) {
        lease = await store.claimDriveOperation(key);
        ensure(lease, 'Thao tác này đang được xử lý. Hãy thử lại sau.', 409);
      }
      return await operation(created);
    } catch (error) {
      if (created.length && !await google.rollback(session, created)) {
        throw new AppError(502, 'Chưa lưu được kết quả vào ITFlow. Một số mục có thể còn trong thư mục Drive của dự án.');
      }
      throw error;
    } finally {
      active.delete(key);
      if (lease) await store.releaseDriveOperation(key, lease).catch(error => {
        console.error('Không thể giải phóng thao tác Drive.', error.code || error.name);
      });
    }
  }

  return {
    async workspace(user, session) {
      return { ...await store.workspace(user), drive: { ...await google.status(session), maxBytes: uploadLimit, maxFiles, maxFolders } };
    },

    match(path) {
      return path.match(taskDrivePath);
    },

    async task(req, origin, user, session, match, readJson) {
      const [, taskId, resource, id, submit] = match;
      const { method } = req;
      const task = await store.requireSubmitter(user, taskId);
      if (resource === 'drafts' && method === 'GET' && !id) {
        return { drafts: await store.driveDrafts(user, taskId), folderUrl: task.driveFolderUrl };
      }
      ensure(method === 'POST' && id && uuidPattern.test(id), 'Không tìm thấy thao tác Google Drive.', 404);
      if (resource === 'uploads' && !submit) {
        ensure(req.headers.origin === origin, 'Yêu cầu tải tệp phải đến từ trang ITFlow hiện tại.', 403);
        const existing = await store.uploadedSubmission(user, taskId, id);
        if (existing) {
          req.resume();
          return existing;
        }
        const target = await store.driveTarget(user, taskId);
        ensure(google.enabled, 'Máy chủ ITFlow chưa được cấu hình Google Drive.', 503);
        ensure((await google.status(session)).connected, 'Hãy kết nối Google Drive để tiếp tục.', 424);
        ensure(concurrentUploads < 4, 'Máy chủ đang xử lý nhiều lượt tải tệp. Hãy thử lại sau.', 503);
        concurrentUploads++;
        try {
          return await createOnDrive(session, id, taskId, async created => {
            const finished = await store.uploadedSubmission(user, taskId, id);
            if (finished) {
              req.resume();
              return finished;
            }
            return receiveUpload(req, uploadLimit, async input => {
              const currentUser = await store.sessionUser(session);
              ensure(currentUser, 'Vui lòng đăng nhập để tiếp tục.', 401);
              const folder = await store.driveTarget(currentUser, taskId, target.id);
              await google.checkFolder(session, folder);
              const artifact = await uploadToFolder(google, session, folder, input, created);
              const submitter = await store.sessionUser(session);
              ensure(submitter, 'Vui lòng đăng nhập để tiếp tục.', 401);
              return store.saveDriveUpload(submitter, taskId, folder.id, { id, ...artifact }, input.note);
            });
          });
        } finally {
          concurrentUploads--;
        }
      }
      ensure(resource === 'drafts', 'Không tìm thấy thao tác Google Drive.', 404);
      const input = await readJson(req);
      user = await store.sessionUser(session);
      ensure(user, 'Vui lòng đăng nhập để tiếp tục.', 401);
      await store.requireSubmitter(user, taskId);
      const existing = await store.driveDraft(user, taskId, id);
      if (submit) {
        ensure(existing, 'Không tìm thấy bản nháp.', 404);
        if (existing.submissionId) return { id: existing.submissionId, driveUrl: existing.driveUrl };
        const folder = await store.driveTarget(user, taskId, existing.folderId);
        const note = field(input.note ?? '', 'Ghi chú', 2000, false);
        const file = await google.checkDraft(session, folder, existing);
        const submitter = await store.sessionUser(session);
        ensure(submitter, 'Vui lòng đăng nhập để tiếp tục.', 401);
        return store.submitDriveDraft(submitter, taskId, id, file, note);
      }
      if (existing) return existing;
      const name = field(input.name, 'Tên tài liệu', 255);
      ensure(typeof input.source === 'string' && own(mimeTypes, input.source), 'Loại tài liệu Google không hợp lệ.');
      const folder = await store.driveTarget(user, taskId);
      return createOnDrive(session, id, taskId, async created => {
        const finished = await store.driveDraft(user, taskId, id);
        if (finished) return finished;
        await google.checkFolder(session, folder);
        const artifact = await google.createItem(session, folder.id, folder, name, input.source);
        created.push(artifact.driveFileId);
        const submitter = await store.sessionUser(session);
        ensure(submitter, 'Vui lòng đăng nhập để tiếp tục.', 401);
        return store.saveDriveDraft(submitter, taskId, folder.id, { id, ...artifact });
      });
    },
  };
}

module.exports = { driveRoutes };
