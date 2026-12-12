const Busboy = require('busboy');
const { createWriteStream } = require('node:fs');
const { mkdtemp, rm, rmdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { AppError, ensure, field } = require('./shared');

const maxBytes = 100 * 1024 * 1024;
const maxFiles = 100;
const maxFolders = 100;
const maxDepth = 20;

function pathSegment(name) {
  ensure(typeof name === 'string' && name.length <= 255 && name.trim()
    && name !== '.' && name !== '..' && !/[\/\\\x00-\x1f\x7f]/.test(name), 'Tên tệp hoặc thư mục không hợp lệ.');
  return name;
}

function pathSegments(value, minLength) {
  ensure(Array.isArray(value) && value.length >= minLength && value.length <= maxDepth, 'Độ sâu của thư mục không hợp lệ.');
  return value.map(pathSegment);
}

function unpack(metadata, parts) {
  ensure(metadata && ['file', 'folder'].includes(metadata.mode) && Array.isArray(metadata.files)
    && metadata.files.length === parts.size, 'Danh sách tệp tải lên không hợp lệ.');
  const note = field(metadata.note ?? '', 'Ghi chú', 2000, false);
  const root = pathSegment(metadata.name);
  const directories = new Map();
  const names = new Set();
  const addDirectory = path => {
    for (let i = 1; i <= path.length; i++) {
      const partial = path.slice(0, i);
      const key = partial.join('/');
      ensure(!names.has(key), 'Tệp và thư mục bị trùng đường dẫn.');
      directories.set(key, partial);
      ensure(directories.size <= maxFolders, 'Mỗi lần nộp hỗ trợ tối đa 100 thư mục con.', 413);
    }
  };
  const extraDirs = metadata.directories ?? [];
  ensure(Array.isArray(extraDirs) && extraDirs.length <= maxFolders, 'Danh sách thư mục không hợp lệ.');
  if (metadata.mode === 'file') {
    ensure(parts.size === 1 && extraDirs.length === 0 && metadata.files[0]?.length === 1
      && metadata.files[0][0] === root, 'Mỗi lần nộp tệp cần đúng một tệp.');
  }
  for (const directory of extraDirs) addDirectory(pathSegments(directory, 1));
  const files = metadata.files.map((item, index) => {
    const segments = pathSegments(item, 1);
    const parent = segments.slice(0, -1);
    const name = segments.at(-1);
    const key = segments.join('/');
    ensure(!names.has(key) && !directories.has(key), 'Các mục có đường dẫn bị trùng nhau.');
    names.add(key);
    addDirectory(parent);
    const part = parts.get(index);
    ensure(part, 'Thiếu nội dung tệp đã chọn.');
    return { ...part, parent, name };
  });
  return { mode: metadata.mode, root, note, files, directories: Array.from(directories.values()) };
}

async function receiveUpload(req, maxBytes, work) {
  const sizeError = `Mỗi lần nộp tối đa ${maxBytes / (1024 * 1024)} MiB.`;
  ensure(req.headers['content-type']?.startsWith('multipart/form-data;'), 'Yêu cầu phải chứa dữ liệu tải tệp.', 415);
  ensure(Number(req.headers['content-length'] || 0) <= maxBytes + 128 * 1024, sizeError, 413);
  let parser;
  try {
    parser = Busboy({ headers: req.headers, limits: { files: maxFiles, fileSize: maxBytes + 1,
      fields: 1, fieldSize: 64 * 1024, parts: maxFiles + 2 } });
  } catch {
    throw new AppError(400, 'Dữ liệu tải tệp không hợp lệ.');
  }
  const directory = await mkdtemp(join(tmpdir(), 'itflow-upload-'));
  const paths = [];
  const writes = [];
  const parts = new Map();
  let metadata;
  let total = 0;
  let issue;
  const flag = (message, status = 400) => { issue ??= new AppError(status, message); };
  try {
    parser.on('filesLimit', () => flag('Mỗi lần nộp hỗ trợ tối đa 100 tệp.', 413));
    parser.on('fieldsLimit', () => flag('Dữ liệu tải tệp không hợp lệ.'));
    parser.on('partsLimit', () => flag('Mỗi lần nộp hỗ trợ tối đa 100 tệp.', 413));
    parser.on('field', (key, value, info) => {
      if (key !== 'metadata' || info.valueTruncated) return flag('Thông tin tệp vượt giới hạn hoặc không hợp lệ.');
      try {
        metadata = JSON.parse(value);
      } catch {
        flag('Thông tin tải tệp không hợp lệ.');
      }
    });
    parser.on('file', (key, stream, info) => {
      const match = key.match(/^file-(\d{1,3})$/);
      const index = match ? Number(match[1]) : -1;
      if (index < 0 || index >= maxFiles || parts.has(index)) {
        flag('Dữ liệu tệp bị trùng hoặc không hợp lệ.');
        stream.resume();
        return;
      }
      const path = join(directory, String(index));
      paths.push(path);
      const mimeType = /^[\w.+-]+\/[\w.+-]+$/.test(info.mimeType) ? info.mimeType : 'application/octet-stream';
      const part = { path, mimeType, size: 0 };
      parts.set(index, part);
      stream.on('limit', () => flag(sizeError, 413));
      const limit = new Transform({
        transform(chunk, _, next) {
          part.size += chunk.length;
          total += chunk.length;
          if (total > maxBytes) flag(sizeError, 413);
          next(null, issue ? undefined : chunk);
        },
      });
      writes.push(pipeline(stream, limit, createWriteStream(path, { flags: 'wx', mode: 0o600 })).catch(() => {
        flag('Không thể đọc hoặc chuẩn bị tệp tải lên.', 400);
      }));
    });
    try {
      await pipeline(req, parser, { end: true });
    } catch (error) {
      if (req.aborted) throw new AppError(400, 'Tải tệp đã bị ngắt.');
      if (error instanceof AppError) throw error;
      throw new AppError(400, 'Không thể đọc dữ liệu tải tệp.');
    }
    await Promise.all(writes);
    if (issue) throw issue;
    return await work(unpack(metadata, parts));
  } finally {
    await Promise.all(writes);
    try {
      await Promise.all(paths.map(path => rm(path, { force: true })));
      await rmdir(directory);
    } catch (error) {
      console.error('Không thể dọn thư mục tạm ITFlow:', error.message);
    }
  }
}

async function uploadToFolder(google, session, folder, input, created) {
  if (input.mode === 'file') {
    const file = await google.uploadFile(session, folder.id, folder, input.files[0]);
    created.push(file.driveFileId);
    return file;
  }
  const root = await google.createItem(session, folder.id, folder, input.root, 'folder');
  created.push(root.driveFileId);
  const parents = new Map([['', root.driveFileId]]);
  for (const directory of input.directories) {
    const parent = parents.get(directory.slice(0, -1).join('/'));
    const child = await google.createItem(session, parent, folder, directory.at(-1), 'folder');
    created.push(child.driveFileId);
    parents.set(directory.join('/'), child.driveFileId);
  }
  for (const file of input.files) {
    const child = await google.uploadFile(session, parents.get(file.parent.join('/')), folder, file);
    created.push(child.driveFileId);
  }
  return root;
}

module.exports = { receiveUpload, uploadToFolder, maxBytes, maxFiles, maxFolders };
