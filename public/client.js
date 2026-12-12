'use strict';

const el = id => document.getElementById(id);
const valueOf = id => el(id).value;
const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => htmlEntities[char]);
const dateInVietnam = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

function getRelativeDate(days) {
  const start = new Date(dateInVietnam.format(new Date()) + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() + days);
  return start.toISOString().slice(0, 10);
}

function defaultState() {
  return { user: null, drive: {}, activeView: 'projects', selectedProjectId: null,
    selectedChatChannel: 'general', taskViewMode: 'list', projects: [], phases: [], tasks: [] };
}

let state = defaultState();
let USERS = [];
let workspaceSignature = '';
let workspaceRequest = 0;
let mutationPending = false;

async function api(path, method = 'GET', data) {
  let response;
  try {
    response = await fetch(path, {
      method,
      ...(data instanceof FormData ? { body: data }
        : data !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
    });
  } catch {
    throw new Error('Không thể kết nối máy chủ. Vui lòng thử lại.');
  }
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || 'Có lỗi khi xử lý yêu cầu.');
    error.status = response.status;
    if (response.status === 401 && state.user) showLogin('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    throw error;
  }
  return result;
}

function saveState() {
  try {
    const { activeView, selectedProjectId, selectedChatChannel, taskViewMode } = state;
    sessionStorage.setItem('itflow:view:' + state.user.id,
      JSON.stringify({ activeView, selectedProjectId, selectedChatChannel, taskViewMode }));
  } catch {
    // Preferences are optional when browser storage is unavailable.
  }
}

function restorePreferences() {
  try {
    const prefs = JSON.parse(sessionStorage.getItem('itflow:view:' + state.user.id) || '{}');
    if (['projects', 'project_detail', 'mytasks', 'chat'].includes(prefs.activeView)) state.activeView = prefs.activeView;
    const validIds = state.projects.map(p => p.id);
    if (validIds.includes(prefs.selectedProjectId)) state.selectedProjectId = prefs.selectedProjectId;
    if (validIds.includes(prefs.selectedChatChannel)) state.selectedChatChannel = prefs.selectedChatChannel;
    if (prefs.taskViewMode === 'board') state.taskViewMode = 'board';
  } catch {
    // Start from the project list if preferences cannot be read.
  }
}

function assignWorkspace(data) {
  const { user, projects, phases, tasks, users, drive } = data;
  Object.assign(state, { user, projects, phases, tasks, drive });
  USERS = users;
  workspaceSignature = JSON.stringify(data);
}

function enterWorkspace(data) {
  if (state.user) showLogin();
  assignWorkspace(data);
  restorePreferences();
  el('loginForm').reset();
  el('loginScreen').hidden = true;
  el('workspace').hidden = false;
  updateUserUI();
  renderCurrentView();
  if (state.activeView === 'chat') void refreshChat();
  resumeDriveConnection();
}

function setLoginError(message = '') {
  el('loginError').textContent = message;
  el('loginError').hidden = !message;
}

function showLogin(message) {
  workspaceRequest++;
  state = defaultState();
  USERS = [];
  workspaceSignature = '';
  resetChatView();
  clearDriveSubmission();
  filterPhaseId = filterAssigneeId = filterStatus = 'all';
  toggleNotificationPopover(false);
  el('workspace').querySelectorAll('[role="dialog"]').forEach(modal => closeModal(modal.id));
  el('workspace').querySelectorAll('form').forEach(form => form.reset());
  for (const id of ['mainViewport', 'notifList', 'sidebarProjectList', 'taskDetailBody', 'memberModalList',
    'projMembersCheckboxes', 'newTaskPhase', 'newTaskAssignee', 'accountList', 'sidebarUserName',
    'sidebarUserRoleLabel', 'sidebarUserAvatar', 'tdCode', 'tdProjectBadge', 'tdPhaseBadge', 'tdTitle', 'headerBreadcrumb']) {
    el(id).replaceChildren();
  }
  el('toastContainer').replaceChildren();
  el('workspace').hidden = true;
  el('loginScreen').hidden = false;
  el('loginForm').reset();
  setLoginError(message);
  el('loginEmail').focus();
}

async function login(event) {
  event.preventDefault();
  const button = el('loginButton');
  if (button.disabled) return;
  button.disabled = true;
  setLoginError();
  try {
    enterWorkspace(await api('/api/login', 'POST', { email: valueOf('loginEmail'), password: valueOf('loginPassword') }));
  } catch (error) {
    setLoginError(error.message);
    el('loginPassword').focus();
  } finally {
    button.disabled = false;
  }
}

async function logout() {
  if (mutationPending) return;
  try {
    await api('/api/logout', 'POST', {});
    showLogin();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function reconnectWorkspace(render = true) {
  const requestId = ++workspaceRequest;
  const data = await api('/api/workspace');
  if (requestId !== workspaceRequest || !state.user) return;
  if (data.user.id !== state.user.id) {
    enterWorkspace(data);
    return;
  }
  if (JSON.stringify(data) === workspaceSignature) {
    if (render) updateNotificationsAndBadges();
    return;
  }
  const detailBody = el('taskDetailBody');
  const openedTaskId = render && el('taskDetailModal').classList.contains('flex') ? detailBody.dataset.taskId : null;
  const displayedTask = openedTaskId && state.tasks.find(task => task.id === openedTaskId);
  const displayedProject = displayedTask && state.projects.find(project => project.id === displayedTask.projectId);
  const driveWasConnected = state.drive.connected;
  const projectChanged = state.selectedProjectId && !data.projects.some(p => p.id === state.selectedProjectId);
  const channelChanged = state.selectedChatChannel !== 'general' && !data.projects.some(p => p.id === state.selectedChatChannel);
  assignWorkspace(data);
  if (projectChanged && state.activeView === 'project_detail') {
    state.activeView = 'projects';
    state.selectedProjectId = null;
  }
  if (channelChanged) {
    state.selectedChatChannel = 'general';
    resetChatView();
  }
  if (render) {
    updateUserUI();
    renderCurrentView(true);
    if (displayedTask) {
      const task = state.tasks.find(item => item.id === openedTaskId);
      const project = task && state.projects.find(item => item.id === task.projectId);
      if (!task) closeModal('taskDetailModal');
      else if (JSON.stringify(task) !== JSON.stringify(displayedTask)
        || project?.driveFolderUrl !== displayedProject?.driveFolderUrl || state.drive.connected !== driveWasConnected) {
        refreshOpenTaskDetail(openedTaskId);
      }
    }
  }
}

async function mutate(path, method, payload, onSuccess, trigger) {
  if (mutationPending) return false;
  mutationPending = true;
  workspaceRequest++;
  if (trigger) trigger.disabled = true;
  try {
    const result = await api(path, method, payload);
    if (state.user) {
      try {
        await reconnectWorkspace(false);
      } catch (error) {
        if (state.user) showToast('Đã lưu dữ liệu. Giao diện sẽ cập nhật khi kết nối lại.', 'info');
      }
    }
    if (state.user) {
      onSuccess?.(result);
      updateUserUI();
      renderCurrentView(true);
    }
    return true;
  } catch (error) {
    if (state.user) {
      if (error.status === 409) await reconnectWorkspace().catch(() => {});
      showToast(error.message, 'error');
    }
    return false;
  } finally {
    if (trigger) trigger.disabled = false;
    mutationPending = false;
  }
}

function openPasswordModal() {
  el('passwordModal').querySelector('form').reset();
  openModal('passwordModal');
}

function changePassword(event) {
  event.preventDefault();
  void mutate('/api/password', 'POST', { currentPassword: valueOf('currentPassword'), password: valueOf('newPassword') }, () => {
    el('passwordModal').querySelector('form').reset();
    closeModal('passwordModal');
    showToast('Đã đổi mật khẩu.', 'success');
  }, event.submitter);
}

function refreshAccountList() {
  el('accountList').innerHTML = USERS.map(u => `<li class="flex items-center justify-between gap-3 py-2 text-sm">
    <span class="min-w-0 break-words"><span class="block font-medium">${escapeHTML(u.name)}</span><span class="block text-xs text-slate-500">${escapeHTML(u.email)}</span></span>
    ${getRoleBadgeHTML(u.role)}
  </li>`).join('');
}

function openUserAdmin() {
  if (!isLeader()) return;
  el('userAdminModal').querySelector('form').reset();
  refreshAccountList();
  openModal('userAdminModal');
}

function createUser(event) {
  event.preventDefault();
  const form = event.currentTarget;
  void mutate('/api/users', 'POST', {
    name: valueOf('accountName'), email: valueOf('accountEmail'),
    password: valueOf('accountPassword'), role: valueOf('accountRole'),
  }, () => {
    form.reset();
    refreshAccountList();
    showToast('Đã tạo tài khoản.', 'success');
  }, event.submitter);
}

function saveProject(event) {
  event.preventDefault();
  const id = valueOf('projId');
  const payload = {
    name: valueOf('projName'), description: valueOf('projDesc'),
    driveFolderUrl: valueOf('projDriveFolder'),
    startDate: valueOf('projStart'), endDate: valueOf('projEnd'),
    memberIds: Array.from(document.querySelectorAll('input[name="projMember"]:checked'), input => input.value),
  };
  void mutate('/api/projects' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', payload, result => {
    closeModal('projectModal');
    if (!id) openProjectDetail(result.id);
    showToast(id ? 'Đã cập nhật dự án.' : 'Đã tạo dự án mới.', 'success');
  }, event.submitter);
}

function openProjectLinkModal(projectId, id = '') {
  if (!isLeader()) return;
  const project = state.projects.find(item => item.id === projectId);
  const link = id && project?.links.find(item => item.id === id);
  if (!project || (id && !link)) return;
  el('projectLinkModalTitle').textContent = id ? 'Chỉnh sửa liên kết chung' : 'Thêm liên kết chung';
  el('linkProjectId').value = projectId;
  el('projectLinkId').value = id;
  el('projectLinkTitle').value = link?.title ?? '';
  el('projectLinkUrl').value = link?.url ?? '';
  openModal('projectLinkModal');
}

function saveProjectLink(event) {
  event.preventDefault();
  const id = valueOf('projectLinkId');
  const path = '/api/projects/' + valueOf('linkProjectId') + '/links';
  const data = { title: valueOf('projectLinkTitle'), url: valueOf('projectLinkUrl') };
  void mutate(id ? path + '/' + id : path, id ? 'PATCH' : 'POST', data, () => {
    closeModal('projectLinkModal');
    showToast('Đã lưu liên kết chung.', 'success');
  }, event.submitter);
}

function toggleProjectMember(projectId, userId, included, trigger) {
  void mutate('/api/projects/' + projectId + '/members/' + userId, 'PUT', { included }, () => {
    openMemberModal(projectId);
    showToast(included ? 'Đã thêm thành viên.' : 'Đã gỡ thành viên.', 'success');
  }, trigger);
}

function openPhaseModal(projectId, phaseId = '') {
  if (!isLeader()) return;
  const project = state.projects.find(p => p.id === projectId);
  if (!project) return;
  const phase = state.phases.find(p => p.id === phaseId);
  el('phaseModalTitle').textContent = phase ? 'Chỉnh sửa giai đoạn' : 'Thêm giai đoạn thực hiện';
  el('phaseId').value = phaseId;
  el('phaseProjectId').value = projectId;
  el('phaseName').value = phase?.name ?? '';
  el('phaseDesc').value = phase?.description ?? '';
  el('phaseStart').value = phase?.startDate ?? getRelativeDate(0);
  el('phaseEnd').value = phase?.endDate ?? getRelativeDate(14);
  el('phaseStatus').value = phase?.status ?? 'in_progress';
  openModal('phaseModal');
}

function savePhase(event) {
  event.preventDefault();
  const projectId = valueOf('phaseProjectId');
  const id = valueOf('phaseId');
  const payload = {
    name: valueOf('phaseName'), description: valueOf('phaseDesc'),
    startDate: valueOf('phaseStart'), endDate: valueOf('phaseEnd'), status: valueOf('phaseStatus'),
  };
  void mutate('/api/projects/' + projectId + '/phases' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', payload, () => {
    closeModal('phaseModal');
    showToast(id ? 'Đã cập nhật giai đoạn.' : 'Đã thêm giai đoạn.', 'success');
  }, event.submitter);
}

async function updatePhaseStatus(id, select) {
  const status = select.value;
  const previous = state.phases.find(p => p.id === id)?.status;
  if (!await mutate('/api/phases/' + id + '/status', 'PATCH', { status }, () => {
    showToast('Đã cập nhật trạng thái giai đoạn.', 'success');
  }, select)) select.value = previous;
}

function openCreateTaskModal(projectId, taskId = '') {
  if (!isLeader()) return;
  const project = state.projects.find(p => p.id === projectId);
  if (!project) return;
  const phases = state.phases.filter(p => p.projectId === projectId);
  if (!phases.length || !project.memberIds.length) {
    showToast('Dự án cần có giai đoạn và thành viên trước khi giao nhiệm vụ.', 'error');
    return;
  }
  const task = state.tasks.find(t => t.id === taskId);
  el('taskFormTitle').textContent = task ? 'Chỉnh sửa nhiệm vụ' : 'Giao nhiệm vụ mới';
  el('newTaskId').value = taskId;
  el('newTaskProjectId').value = projectId;
  el('newTaskTitle').value = task?.title ?? '';
  el('newTaskDesc').value = task?.description ?? '';
  el('newTaskPriority').value = task?.priority ?? 'medium';
  el('newTaskDeadline').value = task?.deadline ?? getRelativeDate(5);
  el('newTaskPhase').replaceChildren(...phases.map(p => new Option(p.name, p.id)));
  el('newTaskAssignee').replaceChildren(...project.memberIds.map(id => {
    const user = getUserById(id);
    return new Option(user.name + ' (' + user.roleTitle + ')', id);
  }));
  if (task) {
    el('newTaskPhase').value = task.phaseId;
    el('newTaskAssignee').value = task.assigneeId;
  }
  openModal('createTaskModal');
}

function editTask(projectId, taskId) {
  closeModal('taskDetailModal');
  openCreateTaskModal(projectId, taskId);
}

function saveNewTask(event) {
  event.preventDefault();
  const projectId = valueOf('newTaskProjectId');
  const id = valueOf('newTaskId');
  const payload = {
    title: valueOf('newTaskTitle'), description: valueOf('newTaskDesc'),
    phaseId: valueOf('newTaskPhase'), assigneeId: valueOf('newTaskAssignee'),
    priority: valueOf('newTaskPriority'), deadline: valueOf('newTaskDeadline'),
  };
  void mutate('/api/projects/' + projectId + '/tasks' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', payload, result => {
    closeModal('createTaskModal');
    if (id) openTaskDetail(id);
    showToast(id ? 'Đã cập nhật nhiệm vụ.' : 'Đã giao nhiệm vụ ' + result.code + '.', 'success');
  }, event.submitter);
}

function submitDriveResult(event, id) {
  event.preventDefault();
  const payload = { fileName: valueOf('subFileName'), driveUrl: valueOf('subDriveUrl'), note: valueOf('subNote') };
  void mutate('/api/tasks/' + id + '/submissions', 'POST', payload, () => {
    openTaskDetail(id);
    showToast('Đã nộp kết quả và gửi duyệt.', 'success');
  }, event.submitter);
}

function changeTaskStatus(id, status, trigger) {
  void mutate('/api/tasks/' + id + '/status', 'PATCH', { status }, () => {
    openTaskDetail(id);
    showToast('Đã cập nhật trạng thái nhiệm vụ.', 'success');
  }, trigger);
}

async function reviewTask(id, submissionId, decision, trigger) {
  const note = valueOf('pmReviewNoteInput').trim();
  if (decision === 'changes_requested' && !note) {
    showToast('Vui lòng nhập lý do yêu cầu chỉnh sửa.', 'error');
    el('pmReviewNoteInput').focus();
    return;
  }
  const reviewed = await mutate('/api/tasks/' + id + '/review', 'POST', { decision, note, submissionId }, () => {
    openTaskDetail(id);
    showToast(decision === 'done' ? 'Đã duyệt hoàn thành nhiệm vụ.' : 'Đã gửi yêu cầu chỉnh sửa.', 'success');
  }, trigger);
  const task = state.tasks.find(t => t.id === id);
  if (!reviewed && task && (task.status !== 'in_review' || task.submissions.at(-1)?.id !== submissionId)) openTaskDetail(id);
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const data = await api('/api/workspace');
    enterWorkspace(data);
  } catch (error) {
    if (error.status !== 401) setLoginError(error.message);
  } finally {
    el('loginButton').disabled = false;
  }
});

setInterval(async () => {
  if (!state.user || mutationPending || document.hidden) return;
  try {
    await reconnectWorkspace();
    if (state.activeView === 'chat') await refreshChat();
  } catch {
    // Retry on the next poll after intermittent connection failures.
  }
}, 3500);
