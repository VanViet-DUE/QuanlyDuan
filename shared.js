const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveKey = promisify(scrypt);
const roles = {
  PM: { roleTitle: 'Trưởng nhóm (PM/Lead)', color: 'bg-indigo-600' },
  BA: { roleTitle: 'Business Analyst (BA)', color: 'bg-emerald-600' },
  DEV: { roleTitle: 'Fullstack Developer', color: 'bg-sky-600' },
  TESTER: { roleTitle: 'QA / Tester', color: 'bg-amber-600' },
};
const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const own = (obj, key) => Object.hasOwn(obj, key);

function relativeDate(days) {
  const today = new Date(localDate.format(new Date()) + 'T00:00:00Z');
  today.setUTCDate(today.getUTCDate() + days);
  return today.toISOString().slice(0, 10);
}

class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function ensure(condition, message, status = 400) {
  if (!condition) throw new AppError(status, message);
}

function field(value, label, max, required = true) {
  ensure(typeof value === 'string', `Dữ liệu không hợp lệ: ${label}.`);
  const result = value.trim();
  ensure(result.length <= max, `${label} tối đa ${max} ký tự.`);
  ensure(!required || result, `Vui lòng nhập ${label.toLowerCase()}.`);
  return result;
}

function date(value, label) {
  const result = field(value, label, 10);
  const parsed = new Date(result + 'T00:00:00Z');
  ensure(/^\d{4}-\d{2}-\d{2}$/.test(result) && !Number.isNaN(+parsed)
    && parsed.toISOString().slice(0, 10) === result, `${label} không hợp lệ.`);
  return result;
}

function webLink(value, label = 'Liên kết') {
  const input = field(value, label, 2048);
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new AppError(400, label + ' không hợp lệ.');
  }
  ensure(/^https?:\/\//i.test(input) && ['http:', 'https:'].includes(url.protocol) && url.hostname
    && !url.username && !url.password && url.href.length <= 2048, 'Hãy nhập liên kết HTTP hoặc HTTPS hợp lệ.');
  return url.href;
}

function driveLink(value) {
  const url = new URL(webLink(value, 'Liên kết Google Drive'));
  ensure(url.protocol === 'https:' && ['drive.google.com', 'docs.google.com'].includes(url.hostname)
    && !url.port && url.pathname.length > 1,
  'Hãy nhập liên kết chia sẻ từ Google Drive hoặc Google Docs.');
  return url.href;
}

function driveFolder(value) {
  const link = new URL(driveLink(value));
  const match = link.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]{1,200})\/?$/);
  const resourceKey = link.searchParams.get('resourcekey');
  ensure(link.hostname === 'drive.google.com' && match
    && (resourceKey === null || /^[a-zA-Z0-9_-]{1,200}$/.test(resourceKey)),
    'Hãy nhập liên kết của thư mục Google Drive, ví dụ https://drive.google.com/drive/folders/...');
  const [, id] = match;
  const canonical = 'https://drive.google.com/drive/folders/' + id;
  return { id, resourceKey, url: resourceKey ? canonical + '?resourcekey=' + resourceKey : canonical };
}

function credentials(email, password) {
  email = field(email, 'Email', 254).toLowerCase();
  ensure(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Email không hợp lệ.');
  validatePassword(password);
  return { email, password };
}

function validatePassword(password) {
  ensure(typeof password === 'string' && password.length >= 10 && password.length <= 128
    && password.trim(), 'Mật khẩu phải có từ 10 đến 128 ký tự.');
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64);
  return salt + ':' + key.toString('hex');
}

async function verifyPassword(password, passwordHash) {
  const [salt, key] = passwordHash.split(':');
  const candidate = await deriveKey(password, salt, 64);
  return timingSafeEqual(Buffer.from(key, 'hex'), candidate);
}

module.exports = { roles, own, relativeDate, AppError, ensure, field, date, webLink, driveLink, driveFolder,
  credentials, validatePassword, hashPassword, verifyPassword };
