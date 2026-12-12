'use strict';

const googleResumeKey = 'itflow:google-resume';
const driveLabels = { file: 'Tệp tải lên', folder: 'Thư mục tải lên', doc: 'Google Docs', sheet: 'Google Sheets', slides: 'Google Slides' };
let selectedDriveFolder = null;
const uploadRequestIds = { file: null, folder: null };
let draftRequestId = null;

function driveSourceLabel(source) {
  return driveLabels[source] ?? 'Google Drive';
}

function clearDriveSubmission() {
  selectedDriveFolder = null;
  uploadRequestIds.file = null;
  uploadRequestIds.folder = null;
  draftRequestId = null;
}

function renderLinkSubmission(taskId) {
  return `
    <form id="linkSubmissionForm" onsubmit="submitDriveResult(event, '${taskId}')" class="space-y-3 border-t border-emerald-200/70 pt-3">
      <h5 class="text-sm font-bold text-slate-900">Nộp bằng link</h5>
      <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label for="subFileName" class="mb-1 block text-xs font-semibold text-slate-700">Tên kết quả</label>
          <input type="text" id="subFileName" required maxlength="255" placeholder="Ví dụ Báo cáo kiểm thử" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
        </div>
        <div>
          <label for="subDriveUrl" class="mb-1 block text-xs font-semibold text-slate-700">Liên kết kết quả</label>
          <input type="url" id="subDriveUrl" required maxlength="2048" placeholder="https://…" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
        </div>
      </div>
      <p class="text-xs text-slate-600">Hãy dùng liên kết mà Trưởng nhóm có quyền xem.</p>
      <div>
        <label for="subNote" class="mb-1 block text-xs font-semibold text-slate-700">Ghi chú bàn giao</label>
        <input type="text" id="subNote" maxlength="2000" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
      </div>
      <div class="flex justify-end">
        <button type="submit" class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
          <i class="ph-bold ph-paper-plane-tilt" aria-hidden="true"></i> Gửi link để duyệt
        </button>
      </div>
    </form>`;
}

function renderDriveSubmission(task) {
  const disabled = !state.drive.enabled || !state.drive.connected;
  const connection = !state.drive.enabled
    ? '<p class="text-xs text-amber-800">ITFlow chưa được cấu hình tích hợp Google Drive. Liên hệ người quản trị hệ thống để bật tính năng này.</p>'
    : !state.drive.connected
      ? `<button type="button" onclick="connectDrive('${task.id}', this)" class="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700">Kết nối Google Drive</button>`
      : `<div class="flex flex-wrap items-center gap-2"><span class="text-xs font-semibold text-emerald-800">Đã kết nối Google Drive</span>
          <button type="button" onclick="connectDrive('${task.id}', this)" class="px-2 py-1 text-xs text-indigo-700 hover:underline">Đổi tài khoản Google</button>
          <button type="button" onclick="disconnectDrive('${task.id}', this)" class="px-2 py-1 text-xs text-slate-600 hover:underline">Ngắt kết nối</button></div>`;
  return `
    <section id="driveSubmission" data-task-id="${task.id}" class="space-y-3 border-t border-emerald-200/70 pt-3">
      <h5 class="text-sm font-bold text-slate-900">Nộp kết quả mới</h5>
      ${connection}
      ${disabled ? '' : `
        <div aria-label="Cách nộp kết quả" role="group" class="flex flex-wrap gap-2">
          <button type="button" aria-pressed="true" data-drive-mode="file" onclick="selectDriveMode('file')" class="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700 aria-pressed:border-indigo-300">Tải tệp</button>
          <button type="button" aria-pressed="false" data-drive-mode="folder" onclick="selectDriveMode('folder')" class="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700 aria-pressed:border-indigo-300">Tải thư mục</button>
          <button type="button" aria-pressed="false" data-drive-mode="native" onclick="selectDriveMode('native')" class="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700 aria-pressed:border-indigo-300">Tạo tài liệu Google</button>
        </div>
        <div>
          <label for="driveSubmissionNote" class="block text-xs font-semibold text-slate-700">Ghi chú bàn giao</label>
          <textarea id="driveSubmissionNote" rows="2" maxlength="2000" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"></textarea>
        </div>
        <form id="driveFileForm" onsubmit="sendDriveUpload(event, '${task.id}', 'file')" class="space-y-2">
          <div>
            <label for="driveFile" class="sr-only">Tệp trên máy</label>
            <input id="driveFile" type="file" required onchange="uploadRequestIds.file=null" class="w-full text-xs file:mr-2 file:rounded-lg file:bg-slate-100 file:px-2.5 file:py-1.5 file:font-semibold" />
          </div>
          <p class="text-xs text-slate-500">Tối đa ${state.drive.maxBytes / (1024 * 1024)} MiB mỗi lần nộp.</p>
          <button type="submit" class="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700">Tải tệp và gửi duyệt</button>
        </form>
        <form id="driveFolderForm" onsubmit="sendDriveUpload(event, '${task.id}', 'folder')" class="space-y-2" hidden>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="chooseDriveFolder()" class="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700">Chọn thư mục trên máy</button>
            <input type="file" id="driveFolder" webkitdirectory multiple hidden onchange="readDriveFolder(this)" />
            <span id="driveFolderSelection" class="text-xs text-slate-600" aria-live="polite">Chưa chọn thư mục</span>
          </div>
          <p class="text-xs text-slate-500">Tối đa ${state.drive.maxFiles} tệp, ${state.drive.maxFolders} thư mục con và ${state.drive.maxBytes / (1024 * 1024)} MiB.</p>
          <button type="submit" class="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700">Tải thư mục và gửi duyệt</button>
        </form>
        <form id="driveNativeForm" onsubmit="createDriveDraft(event, '${task.id}')" class="space-y-2" hidden>
          <div class="grid gap-2 sm:grid-cols-[1fr_auto]">
            <div><label for="driveDraftName" class="block text-xs font-semibold text-slate-700">Tên tài liệu</label>
              <input id="driveDraftName" required maxlength="255" onchange="draftRequestId=null" class="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs" /></div>
            <div><label for="driveDraftSource" class="block text-xs font-semibold text-slate-700">Loại tài liệu</label>
              <select id="driveDraftSource" onchange="draftRequestId=null" class="mt-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs">
                <option value="doc">Google Docs</option><option value="sheet">Google Sheets</option><option value="slides">Google Slides</option>
              </select></div>
          </div>
          <p class="text-xs text-slate-600">Sau khi tạo, mở bản nháp trong trình chỉnh sửa Google rồi quay lại để gửi duyệt.</p>
          <button type="submit" class="rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700">Tạo bản nháp</button>
        </form>
        <p id="driveSubmissionProgress" class="text-xs text-slate-600" role="status" hidden></p>
      `}
      <div id="driveDraftList"></div>
    </section>`;
}

function selectDriveMode(mode) {
  const section = el('driveSubmission');
  for (const button of section.querySelectorAll('[data-drive-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.driveMode === mode));
  }
  el('driveFileForm').hidden = mode !== 'file';
  el('driveFolderForm').hidden = mode !== 'folder';
  el('driveNativeForm').hidden = mode !== 'native';
}

async function connectDrive(taskId, button) {
  button.disabled = true;
  try {
    try { sessionStorage.setItem(googleResumeKey, JSON.stringify({ taskId, userId: state.user.id })); } catch {}
    const result = await api('/api/google/connect', 'POST', {});
    window.location.assign(result.redirect);
  } catch (error) {
    if (state.user) showToast(error.message, 'error');
    button.disabled = false;
  }
}

function resumeDriveConnection() {
  const url = new URL(window.location.href);
  const result = url.searchParams.get('google');
  if (!result) return;
  url.searchParams.delete('google');
  history.replaceState(null, '', url);
  try {
    const pending = JSON.parse(sessionStorage.getItem(googleResumeKey));
    sessionStorage.removeItem(googleResumeKey);
    if (pending?.userId === state.user.id) openTaskDetail(pending.taskId);
  } catch {}
  if (result === 'connected' && state.drive.connected) showToast('Đã kết nối Google Drive.', 'success');
  else if (result === 'denied') showToast('Bạn đã hủy cấp quyền Google Drive.', 'info');
  else showToast('Không kết nối được Google Drive. Hãy thử lại.', 'error');
}

function disconnectDrive(taskId, button) {
  void mutate('/api/google/disconnect', 'POST', {}, () => {
    openTaskDetail(taskId);
    showToast('Đã ngắt kết nối Google Drive.', 'info');
  }, button);
}

function folderSummary(folder) {
  selectedDriveFolder = folder;
  uploadRequestIds.folder = null;
  const label = el('driveFolderSelection');
  if (label) label.textContent = folder.name + ' · ' + folder.files.length + ' tệp';
}

function readDriveFolder(input) {
  const files = Array.from(input.files);
  if (!files.length) return;
  const [name] = files[0].webkitRelativePath.split('/');
  folderSummary({ name, directories: [], files: files.map(file => ({
    file, path: file.webkitRelativePath.split('/').slice(1),
  })) });
}

async function selectLocalDirectory(handle, files, directories, path = []) {
  if (path.length > 19) throw new Error('Thư mục vượt quá độ sâu hỗ trợ.');
  for await (const entry of handle.values()) {
    const nextPath = [...path, entry.name];
    if (entry.kind === 'directory') {
      if (directories.length >= state.drive.maxFolders) throw new Error('Thư mục vượt giới hạn số thư mục con.');
      directories.push(nextPath);
      await selectLocalDirectory(entry, files, directories, nextPath);
    } else {
      if (files.length >= state.drive.maxFiles) throw new Error('Thư mục vượt giới hạn số tệp.');
      files.push({ file: await entry.getFile(), path: nextPath });
    }
  }
}

async function chooseDriveFolder() {
  const input = el('driveFolder');
  if (!window.showDirectoryPicker) {
    input.click();
    return;
  }
  try {
    const handle = await window.showDirectoryPicker({ mode: 'read' });
    const files = [], directories = [];
    await selectLocalDirectory(handle, files, directories);
    if (input.isConnected) folderSummary({ name: handle.name, files, directories });
  } catch (error) {
    if (error.name === 'SecurityError' || error.name === 'NotAllowedError') input.click();
    else if (error.name !== 'AbortError') showToast(error.message, 'error');
  }
}

function showDriveProgress(message) {
  const progress = el('driveSubmissionProgress');
  if (!progress) return;
  progress.hidden = !message;
  progress.textContent = message;
}

async function sendDriveUpload(event, taskId, mode) {
  event.preventDefault();
  if (mutationPending) return;
  const file = el('driveFile')?.files[0];
  const selection = mode === 'folder' ? selectedDriveFolder
    : file && { name: file.name, files: [{ file, path: [file.name] }], directories: [] };
  if (!selection) {
    showToast('Hãy chọn tệp hoặc thư mục trên máy.', 'error');
    return;
  }
  if (selection.files.length > state.drive.maxFiles
      || selection.files.reduce((total, entry) => total + entry.file.size, 0) > state.drive.maxBytes) {
    showToast('Dữ liệu vượt giới hạn số tệp hoặc dung lượng cho mỗi lần nộp.', 'error');
    return;
  }
  const data = new FormData();
  data.append('metadata', JSON.stringify({ mode, note: valueOf('driveSubmissionNote'), name: selection.name,
    files: selection.files.map(entry => entry.path), directories: selection.directories }));
  selection.files.forEach((entry, i) => data.append('file-' + i, entry.file, 'upload'));
  const section = el('driveSubmission');
  uploadRequestIds[mode] ??= crypto.randomUUID();
  showDriveProgress('Đang tải lên Google Drive và lưu kết quả…');
  const uploaded = await mutate('/api/tasks/' + taskId + '/drive/uploads/' + uploadRequestIds[mode], 'POST', data, () => {
    if (section.isConnected && !el('taskDetailModal').classList.contains('hidden')) openTaskDetail(taskId);
    showToast('Đã tải lên thư mục dự án và gửi duyệt.', 'success');
  }, event.submitter);
  if (!uploaded && section.isConnected) {
    showDriveProgress('');
    await refreshDriveConnectionIfNeeded(section, taskId);
  }
}

async function refreshDriveConnectionIfNeeded(section, taskId) {
  if (!state.user || !section.isConnected) return;
  await reconnectWorkspace(false).catch(() => {});
  if (!section.isConnected || !state.user || el('taskDetailModal').classList.contains('hidden')) return;
  if (!state.drive.connected) openTaskDetail(taskId);
}

async function loadDriveDrafts(taskId) {
  const list = el('driveDraftList');
  if (!list) return;
  try {
    const data = await api('/api/tasks/' + taskId + '/drive/drafts');
    if (!list.isConnected) return;
    const folderId = data.folderUrl && new URL(data.folderUrl).pathname.split('/').at(-1);
    list.innerHTML = data.drafts.length ? `<h5 class="mb-2 text-xs font-bold text-slate-800">Bản nháp chưa gửi duyệt</h5>
      <ul class="space-y-2">${data.drafts.map(draft => {
        const canSend = state.drive.connected && folderId === draft.folderId && el('driveSubmissionNote');
        return `<li class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
          <a href="${escapeHTML(draft.driveUrl)}" target="_blank" rel="noopener noreferrer" class="min-w-0 wrap-anywhere text-xs font-semibold text-indigo-700 hover:underline">
            ${escapeHTML(draft.fileName)} ↗ <span class="block text-[10px] font-normal text-slate-500">${driveSourceLabel(draft.source)}${folderId !== draft.folderId ? ' · Thư mục cũ' : ''}</span></a>
          ${canSend ? `<button type="button" onclick="sendDriveDraft('${taskId}', '${draft.id}', this)" class="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Gửi duyệt</button>` : ''}
        </li>`;
      }).join('')}</ul>` : '';
  } catch (error) {
    if (list.isConnected) list.textContent = error.message;
  }
}

async function createDriveDraft(event, taskId) {
  event.preventDefault();
  if (mutationPending) return;
  const section = el('driveSubmission');
  const payload = { name: valueOf('driveDraftName'), source: valueOf('driveDraftSource') };
  draftRequestId ??= crypto.randomUUID();
  showDriveProgress('Đang tạo bản nháp trên Google Drive…');
  const created = await mutate('/api/tasks/' + taskId + '/drive/drafts/' + draftRequestId, 'POST', payload, () => {
    if (section.isConnected) {
      el('driveDraftName').value = '';
      draftRequestId = null;
      void loadDriveDrafts(taskId);
    }
    showToast('Đã tạo bản nháp. Mở tài liệu bên dưới để chỉnh sửa.', 'success');
  }, event.submitter);
  if (section.isConnected) showDriveProgress('');
  if (!created) await refreshDriveConnectionIfNeeded(section, taskId);
}

async function sendDriveDraft(taskId, draftId, button) {
  if (mutationPending) return;
  const section = el('driveSubmission');
  showDriveProgress('Đang kiểm tra bản nháp và gửi duyệt…');
  const sent = await mutate('/api/tasks/' + taskId + '/drive/drafts/' + draftId + '/submit', 'POST',
    { note: valueOf('driveSubmissionNote') }, () => {
      if (section.isConnected && !el('taskDetailModal').classList.contains('hidden')) openTaskDetail(taskId);
      showToast('Đã gửi tài liệu cho Trưởng nhóm duyệt.', 'success');
    }, button);
  if (!sent && section.isConnected) {
    showDriveProgress('');
    await refreshDriveConnectionIfNeeded(section, taskId);
  }
}
