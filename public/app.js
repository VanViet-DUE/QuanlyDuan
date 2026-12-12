function getCurrentUser() {
  return state.user;
}

function isLeader() {
  return getCurrentUser()?.role === 'PM';
}

function getUserById(id) {
  return USERS.find(u => u.id === id) || { name: 'Chưa gán', role: 'N/A', avatar: '?', color: 'bg-slate-400' };
}

function getRoleBadgeHTML(role) {
  const map = {
    PM: 'bg-indigo-100 text-indigo-700 border-indigo-200',
    BA: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    DEV: 'bg-sky-100 text-sky-700 border-sky-200',
    TESTER: 'bg-amber-100 text-amber-700 border-amber-200'
  };
  const cls = map[role] || 'bg-slate-100 text-slate-700';
  return `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${cls}">${role}</span>`;
}

function getTaskStatusBadge(status) {
  const map = {
    todo: { label: 'Cần làm', cls: 'bg-slate-100 text-slate-700 border-slate-200', dot: 'bg-slate-400' },
    in_progress: { label: 'Đang thực hiện', cls: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500' },
    in_review: { label: 'Chờ duyệt', cls: 'bg-purple-50 text-purple-700 border-purple-200', dot: 'bg-purple-500' },
    changes_requested: { label: 'Yêu cầu chỉnh sửa', cls: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' },
    done: { label: 'Hoàn thành', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' }
  };
  const item = map[status] || map.todo;
  return `
    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${item.cls}">
      <span class="w-1.5 h-1.5 rounded-full ${item.dot}"></span>
      ${item.label}
    </span>
  `;
}

function getPhaseStatusBadge(status) {
  const map = {
    not_started: { label: 'Chưa bắt đầu', cls: 'bg-slate-100 text-slate-600' },
    in_progress: { label: 'Đang thực hiện', cls: 'bg-indigo-100 text-indigo-700' },
    completed: { label: 'Hoàn thành', cls: 'bg-emerald-100 text-emerald-700' }
  };
  const item = map[status] || map.not_started;
  return `<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold ${item.cls}">${item.label}</span>`;
}

function getPriorityBadge(priority) {
  const map = {
    high: { label: 'Cao', cls: 'text-rose-600 bg-rose-50 border-rose-200', icon: 'ph-arrow-up' },
    medium: { label: 'Trung bình', cls: 'text-amber-600 bg-amber-50 border-amber-200', icon: 'ph-minus' },
    low: { label: 'Thấp', cls: 'text-emerald-600 bg-emerald-50 border-emerald-200', icon: 'ph-arrow-down' }
  };
  const p = map[priority] || map.medium;
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${p.cls}"><i class="ph-bold ${p.icon}"></i>${p.label}</span>`;
}

function getDeadlineInfo(deadlineStr, status) {
  if (status === 'done') {
    return { text: formatDateVN(deadlineStr), badge: '', isUrgent: false, isOverdue: false };
  }
  const today = new Date(getRelativeDate(0) + 'T00:00:00Z');
  const due = new Date(deadlineStr + 'T00:00:00Z');
  const diffDays = Math.round((due - today) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      text: formatDateVN(deadlineStr),
      badge: `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">Quá hạn ${Math.abs(diffDays)} ngày</span>`,
      isUrgent: true,
      isOverdue: true
    };
  } else if (diffDays <= 2) {
    return {
      text: formatDateVN(deadlineStr),
      badge: `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">${diffDays === 0 ? 'Hạn hôm nay' : `Còn ${diffDays} ngày`}</span>`,
      isUrgent: true,
      isOverdue: false
    };
  }
  return { text: formatDateVN(deadlineStr), badge: '', isUrgent: false, isOverdue: false };
}

function formatDateVN(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getProjectProgress(projectId) {
  const pTasks = state.tasks.filter(t => t.projectId === projectId);
  if (pTasks.length === 0) return 0;
  const doneCount = pTasks.filter(t => t.status === 'done').length;
  return Math.round((doneCount / pTasks.length) * 100);
}

// =========================================================================
// 3. UI SHELL UPDATES
// =========================================================================
function updateUserUI() {
  const user = getCurrentUser();
  el('btnUserAdmin').hidden = !isLeader();

  // Sidebar user info
  const avatarEl = document.getElementById('sidebarUserAvatar');
  avatarEl.textContent = user.avatar;
  avatarEl.className = `w-9 h-9 rounded-full ${user.color} text-white font-semibold text-xs flex items-center justify-center shrink-0`;
  document.getElementById('sidebarUserName').textContent = user.name;
  document.getElementById('sidebarUserRoleLabel').textContent = user.roleTitle;

  // Role Permission Banner
  const badge = document.getElementById('rolePermissionBadge');
  const desc = document.getElementById('rolePermissionDesc');
  const banner = document.getElementById('roleBanner');
  const sidebarNewProjBtn = document.getElementById('btnSidebarNewProject');

  if (isLeader()) {
    banner.className = 'px-4 lg:px-6 py-2 bg-indigo-50/90 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2 text-xs';
    badge.className = 'shrink-0 px-2 py-0.5 rounded-md bg-indigo-600 text-white font-semibold text-[11px]';
    badge.textContent = 'QUYỀN TRƯỞNG NHÓM (PM)';
    desc.className = 'text-indigo-950 font-medium';
    desc.textContent = 'Toàn quyền: Tạo/Sửa dự án, thêm thành viên, tạo giai đoạn, giao task & duyệt/yêu cầu chỉnh sửa kết quả nộp.';
    if (sidebarNewProjBtn) sidebarNewProjBtn.classList.remove('hidden');
  } else {
    banner.className = 'px-4 lg:px-6 py-2 bg-emerald-50/90 border-b border-emerald-100 flex flex-wrap items-center justify-between gap-2 text-xs';
    badge.className = 'shrink-0 px-2 py-0.5 rounded-md bg-emerald-600 text-white font-semibold text-[11px]';
    badge.textContent = `THÀNH VIÊN (${user.role})`;
    desc.className = 'text-emerald-950 font-medium';
    desc.textContent = 'Quyền thành viên: Xem dự án tham gia, cập nhật tiến độ và nộp kết quả cho nhiệm vụ được giao.';
    if (sidebarNewProjBtn) sidebarNewProjBtn.classList.add('hidden');
  }

  // Sidebar project quick links
  const visibleProjects = state.projects.filter(p => isLeader() || p.memberIds.includes(user.id));
  document.getElementById('badge-project-count').textContent = visibleProjects.length;

  const quickList = document.getElementById('sidebarProjectList');
  quickList.innerHTML = visibleProjects.map(p => {
    const active = state.activeView === 'project_detail' && state.selectedProjectId === p.id;
    return `
      <button onclick="openProjectDetail('${p.id}')" class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${active ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-600 hover:bg-slate-100'}">
        <span class="w-2 h-2 rounded-full ${active ? 'bg-indigo-600' : 'bg-slate-300'} shrink-0"></span>
        <span class="truncate">${escapeHTML(p.name)}</span>
      </button>
    `;
  }).join('');

  // Active nav highlighting
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.remove('bg-indigo-50', 'text-indigo-700', 'font-semibold');
  });
  const activeNavId = state.activeView === 'project_detail' ? 'nav-projects' : `nav-${state.activeView}`;
  const activeNavEl = document.getElementById(activeNavId);
  if (activeNavEl) {
    activeNavEl.classList.add('bg-indigo-50', 'text-indigo-700', 'font-semibold');
  }

  // Update Alerts & Notifications
  updateNotificationsAndBadges();
}

function updateNotificationsAndBadges() {
  const user = getCurrentUser();
  const myTasks = state.tasks.filter(t => t.assigneeId === user.id && t.status !== 'done');
  
  // Tasks needing attention: changes_requested OR urgent deadline
  const alerts = [];
  
  myTasks.forEach(t => {
    if (t.status === 'changes_requested') {
      alerts.push({
        taskId: t.id,
        type: 'revision',
        title: `[Yêu cầu chỉnh sửa] ${t.code}: ${t.title}`,
        desc: t.reviewNote || 'Trưởng nhóm yêu cầu chỉnh sửa lại kết quả nộp.',
        color: 'text-rose-600 bg-rose-50'
      });
    }
    const dl = getDeadlineInfo(t.deadline, t.status);
    if (dl.isUrgent) {
      alerts.push({
        taskId: t.id,
        type: 'deadline',
        title: `[Nhắc hạn] ${t.code}: ${t.title}`,
        desc: `Hạn chót: ${dl.text} — Vui lòng hoàn thành và nộp kết quả.`,
        color: 'text-amber-600 bg-amber-50'
      });
    }
  });

  // If PM, also notify about tasks waiting for review
  if (isLeader()) {
    const reviewTasks = state.tasks.filter(t => t.status === 'in_review');
    reviewTasks.forEach(t => {
      const submitter = getUserById(t.submissions.at(-1)?.submittedBy);
      alerts.push({
        taskId: t.id,
        type: 'review',
        title: `[Chờ duyệt] ${t.code}: ${t.title}`,
        desc: `${submitter.name} đã nộp kết quả.`,
        color: 'text-purple-600 bg-purple-50'
      });
    });
  }

  const myAlertCount = myTasks.filter(t => t.status === 'changes_requested' || getDeadlineInfo(t.deadline, t.status).isUrgent).length;
  const badgeEl = document.getElementById('badge-mytask-alert');
  badgeEl.textContent = myAlertCount;
  badgeEl.className = myAlertCount > 0
    ? 'text-xs font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700'
    : 'text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500';

  const notifDot = document.getElementById('notifDot');
  const notifCountBadge = document.getElementById('notifCountBadge');
  const notifList = document.getElementById('notifList');

  notifCountBadge.textContent = alerts.length;
  if (alerts.length > 0) {
    notifDot.classList.remove('hidden');
    notifList.innerHTML = alerts.map(a => `
      <div onclick="openTaskDetail('${a.taskId}'); toggleNotificationPopover(false)" class="p-3.5 hover:bg-slate-50 cursor-pointer transition">
        <div class="flex items-start gap-2.5">
          <span class="p-1.5 rounded-lg ${a.color} shrink-0 mt-0.5">
            <i class="ph-bold ${a.type === 'revision' ? 'ph-warning-circle' : a.type === 'review' ? 'ph-file-check' : 'ph-clock-countdown'}"></i>
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-xs font-semibold text-slate-900 leading-snug">${escapeHTML(a.title)}</p>
            <p class="text-[11px] text-slate-500 mt-0.5 line-clamp-2">${escapeHTML(a.desc)}</p>
          </div>
        </div>
      </div>
    `).join('');
  } else {
    notifDot.classList.add('hidden');
    notifList.innerHTML = `
      <div class="p-6 text-center text-xs text-slate-400">
        <i class="ph ph-check-circle text-2xl text-emerald-500 mb-1 block"></i>
        Không có cảnh báo deadline hay yêu cầu chỉnh sửa mới.
      </div>
    `;
  }
}

function toggleNotificationPopover(forceState) {
  const pop = document.getElementById('notifPopover');
  if (typeof forceState === 'boolean') {
    pop.classList.toggle('hidden', !forceState);
  } else {
    pop.classList.toggle('hidden');
  }
}

function toggleMobileSidebar() {
  const sb = document.getElementById('sidebar');
  const bd = document.getElementById('mobileBackdrop');
  const isClosed = sb.classList.contains('-translate-x-full');
  if (isClosed) {
    sb.classList.remove('-translate-x-full');
    bd.classList.remove('hidden');
  } else {
    sb.classList.add('-translate-x-full');
    bd.classList.add('hidden');
  }
}

// =========================================================================
// 4. VIEW NAVIGATION & RENDERING
// =========================================================================
function switchMainView(viewName) {
  state.activeView = viewName;
  saveState();
  updateUserUI();
  renderCurrentView();
  if (viewName === 'chat') void refreshChat();
  // Close mobile sidebar if open
  document.getElementById('sidebar').classList.add('-translate-x-full');
  document.getElementById('mobileBackdrop').classList.add('hidden');
}

function openProjectDetail(projectId) {
  if (!state.projects.some(p => p.id === projectId)) return;
  if (state.selectedProjectId !== projectId) {
    filterPhaseId = filterAssigneeId = filterStatus = 'all';
  }
  state.selectedProjectId = projectId;
  state.activeView = 'project_detail';
  saveState();
  updateUserUI();
  renderCurrentView();
  document.getElementById('sidebar').classList.add('-translate-x-full');
  document.getElementById('mobileBackdrop').classList.add('hidden');
}

function renderCurrentView(preserveScroll = false) {
  const viewport = document.getElementById('mainViewport');
  const breadcrumb = document.getElementById('headerBreadcrumb');
  const viewportScroll = preserveScroll ? viewport.scrollTop : 0;

  if (state.activeView === 'projects') {
    breadcrumb.innerHTML = `<span class="font-semibold text-slate-900">Danh sách Dự án CNTT</span>`;
    viewport.innerHTML = renderProjectsListView();
  } else if (state.activeView === 'project_detail') {
    const proj = state.projects.find(p => p.id === state.selectedProjectId);
    if (!proj) {
      switchMainView('projects');
      return;
    }
    breadcrumb.innerHTML = `
      <button onclick="switchMainView('projects')" class="text-slate-500 hover:text-indigo-600 transition">Dự án</button>
      <i class="ph ph-caret-right text-xs text-slate-400"></i>
      <span class="font-semibold text-slate-900 truncate">${escapeHTML(proj.name)}</span>
    `;
    viewport.innerHTML = renderProjectDetailView(proj);
  } else if (state.activeView === 'mytasks') {
    breadcrumb.innerHTML = `<span class="font-semibold text-slate-900">Không gian Nhiệm vụ Cá nhân</span>`;
    viewport.innerHTML = renderMyTasksView();
  } else if (state.activeView === 'chat') {
    breadcrumb.innerHTML = `<span class="font-semibold text-slate-900">Kênh Chat Nội bộ Nhóm</span>`;
    const input = el('chatInput');
    const focus = document.activeElement === input;
    const draft = input?.value || '';
    const feed = el('chatMessagesContainer');
    const previousScroll = feed?.scrollTop;
    viewport.innerHTML = renderChatView();
    el('chatInput').value = preserveScroll ? draft : '';
    if (focus && preserveScroll) el('chatInput').focus();
    paintChatFeed();
    if (preserveScroll && previousScroll !== undefined) el('chatMessagesContainer').scrollTop = previousScroll;
    else scrollChatToBottom();
    updatePendingChatBadge();
  }
  viewport.scrollTop = viewportScroll;
}

// =========================================================================
// VIEW A: DANH SÁCH DỰ ÁN (PROJECTS LIST)
// =========================================================================
function renderProjectsListView() {
  const user = getCurrentUser();
  const visibleProjects = state.projects.filter(p => isLeader() || p.memberIds.includes(user.id));

  const totalTasks = state.tasks.length;
  const inReviewCount = state.tasks.filter(t => t.status === 'in_review').length;
  const revisionCount = state.tasks.filter(t => t.status === 'changes_requested').length;

  return `
    <div class="max-w-7xl mx-auto space-y-6">
      <!-- Top Summary & Action Header -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 class="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Quản lý Dự án CNTT</h1>
          <p class="text-sm text-slate-500 mt-0.5">Theo dõi tiến độ các giai đoạn phát triển phần mềm, phân công nhân sự và nghiệm thu tài liệu.</p>
        </div>
        ${isLeader() ? `
          <button onclick="openProjectModal()" class="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 shadow-sm transition shrink-0">
            <i class="ph-bold ph-plus"></i>
            <span>Tạo Dự án mới</span>
          </button>
        ` : `
          <div class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-medium">
            <i class="ph ph-lock-key"></i> Chỉ Trưởng nhóm mới có quyền tạo dự án mới
          </div>
        `}
      </div>

      <!-- KPI Quick Cards -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500">Dự án tham gia</span>
            <span class="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center"><i class="ph-bold ph-folders"></i></span>
          </div>
          <p class="text-2xl font-bold text-slate-900 mt-2">${visibleProjects.length}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">Đang hoạt động</p>
        </div>
        <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500">Tổng nhiệm vụ</span>
            <span class="w-8 h-8 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center"><i class="ph-bold ph-list-checks"></i></span>
          </div>
          <p class="text-2xl font-bold text-slate-900 mt-2">${totalTasks}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">Trên toàn bộ giai đoạn</p>
        </div>
        <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500">Chờ duyệt Drive</span>
            <span class="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center"><i class="ph-bold ph-google-drive-logo"></i></span>
          </div>
          <p class="text-2xl font-bold text-purple-700 mt-2">${inReviewCount}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">Đã nộp kết quả</p>
        </div>
        <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500">Yêu cầu chỉnh sửa</span>
            <span class="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center"><i class="ph-bold ph-warning-circle"></i></span>
          </div>
          <p class="text-2xl font-bold text-rose-600 mt-2">${revisionCount}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">Cần cập nhật lại</p>
        </div>
      </div>

      <!-- Projects Grid -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        ${visibleProjects.map(proj => {
          const progress = getProjectProgress(proj.id);
          const projPhases = state.phases.filter(ph => ph.projectId === proj.id);
          const projTasks = state.tasks.filter(t => t.projectId === proj.id);
          const activePhase = projPhases.find(ph => ph.status === 'in_progress') || projPhases[0];

          return `
            <div class="bg-white rounded-2xl border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-indigo-200 transition-all flex flex-col justify-between overflow-hidden">
              <div class="p-5 sm:p-6">
                <div class="flex items-start justify-between gap-3">
                  <div>
                    <div class="flex items-center gap-2 mb-1.5">
                      <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-xs font-bold">${proj.code}</span>
                      <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700">
                        <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Đang triển khai
                      </span>
                    </div>
                    <h2 onclick="openProjectDetail('${proj.id}')" class="text-lg font-bold text-slate-900 hover:text-indigo-600 cursor-pointer transition leading-snug">
                      ${escapeHTML(proj.name)}
                    </h2>
                  </div>
                  ${isLeader() ? `
                    <button onclick="openProjectModal('${proj.id}')" title="Chỉnh sửa dự án" class="p-2 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-50">
                      <i class="ph ph-pencil-simple text-lg"></i>
                    </button>
                  ` : ''}
                </div>

                <p class="text-xs sm:text-sm text-slate-500 mt-2 line-clamp-2 leading-relaxed">${escapeHTML(proj.description)}</p>

                <!-- Current Phase Highlight -->
                <div class="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Giai đoạn hiện tại</span>
                    <span class="text-xs font-semibold text-slate-800 truncate block mt-0.5">${escapeHTML(activePhase?.name ?? 'Chưa thiết lập giai đoạn')}</span>
                  </div>
                  <span class="text-xs font-medium text-slate-500 shrink-0">${projPhases.length} giai đoạn</span>
                </div>

                <!-- Progress Bar -->
                <div class="mt-4">
                  <div class="flex items-center justify-between text-xs mb-1.5">
                    <span class="font-medium text-slate-600">Tiến độ hoàn thành (${projTasks.filter(t => t.status === 'done').length}/${projTasks.length} tasks)</span>
                    <span class="font-bold text-indigo-600">${progress}%</span>
                  </div>
                  <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div class="h-full bg-indigo-600 rounded-full transition-all duration-500" style="width: ${progress}%"></div>
                  </div>
                </div>
              </div>

              <!-- Card Footer -->
              <div class="px-5 sm:px-6 py-3.5 bg-slate-50/70 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <!-- Team Avatars -->
                <div class="flex items-center gap-2">
                  <div class="flex -space-x-2">
                    ${proj.memberIds.map(mid => {
                      const m = getUserById(mid);
                      return `<div title="${escapeHTML(m.name)} (${m.roleTitle})" class="w-7 h-7 rounded-full ${m.color} text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">${escapeHTML(m.avatar)}</div>`;
                    }).join('')}
                  </div>
                  <span class="text-xs text-slate-500 font-medium">${proj.memberIds.length} thành viên</span>
                </div>

                <div class="flex items-center gap-2">
                  <span class="text-[11px] text-slate-400 hidden sm:inline">
                    <i class="ph ph-calendar-blank"></i> ${formatDateVN(proj.startDate)} - ${formatDateVN(proj.endDate)}
                  </span>
                  <button onclick="openProjectDetail('${proj.id}')" class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-indigo-600 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 transition shadow-2xs">
                    <span>Xem chi tiết</span>
                    <i class="ph-bold ph-arrow-right"></i>
                  </button>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

// =========================================================================
// VIEW B: CHI TIẾT DỰ ÁN, GIAI ĐOẠN & NHIỆM VỤ (PROJECT DETAIL)
// =========================================================================
let filterPhaseId = 'all';
let filterAssigneeId = 'all';
let filterStatus = 'all';

function renderProjectDetailView(proj) {
  const progress = getProjectProgress(proj.id);
  const phases = state.phases.filter(ph => ph.projectId === proj.id);
  let tasks = state.tasks.filter(t => t.projectId === proj.id);

  // Apply filters
  if (filterPhaseId !== 'all') tasks = tasks.filter(t => t.phaseId === filterPhaseId);
  if (filterAssigneeId !== 'all') tasks = tasks.filter(t => t.assigneeId === filterAssigneeId);
  if (filterStatus !== 'all') tasks = tasks.filter(t => t.status === filterStatus);

  return `
    <div class="max-w-7xl mx-auto space-y-6">
      <!-- Project Header Card -->
      <div class="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs">
        <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div class="space-y-2 max-w-3xl">
            <div class="flex flex-wrap items-center gap-2">
              <button onclick="switchMainView('projects')" class="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-indigo-600 bg-slate-100 px-2.5 py-1 rounded-lg transition">
                <i class="ph-bold ph-arrow-left"></i> Quay lại
              </button>
              <span class="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-mono text-xs font-bold">${proj.code}</span>
              <span class="text-xs text-slate-500 flex items-center gap-1">
                <i class="ph ph-calendar"></i> ${formatDateVN(proj.startDate)} → ${formatDateVN(proj.endDate)}
              </span>
            </div>
            <h1 class="text-xl sm:text-2xl font-bold text-slate-900">${escapeHTML(proj.name)}</h1>
            <p class="text-xs sm:text-sm text-slate-600 leading-relaxed">${escapeHTML(proj.description)}</p>
            ${proj.driveFolderUrl ? `<a href="${escapeHTML(proj.driveFolderUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline">
              <i class="ph-fill ph-google-drive-logo" aria-hidden="true"></i> Thư mục Drive dự án ↗
            </a>` : ''}
          </div>

          <!-- Action Buttons (Role-based) -->
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            ${isLeader() ? `
              <button type="button" onclick="openProjectModal('${proj.id}')" aria-label="Chỉnh sửa dự án" title="Chỉnh sửa dự án" class="p-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <i class="ph-bold ph-pencil" aria-hidden="true"></i>
              </button>
              <button onclick="openMemberModal('${proj.id}')" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition">
                <i class="ph-bold ph-user-plus text-indigo-600"></i>
                <span>Thành viên (${proj.memberIds.length})</span>
              </button>
              <button onclick="openPhaseModal('${proj.id}')" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition">
                <i class="ph-bold ph-git-commit text-emerald-600"></i>
                <span>+ Giai đoạn</span>
              </button>
              <button onclick="openCreateTaskModal('${proj.id}')" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 shadow-xs transition">
                <i class="ph-bold ph-plus"></i>
                <span>Giao Nhiệm vụ</span>
              </button>
            ` : ''}
              <button onclick="openProjectChat('${proj.id}')" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100 transition">
                <i class="ph-bold ph-chats-circle"></i>
                <span>Thảo luận nhóm dự án</span>
              </button>
          </div>
        </div>

        <!-- Team Members Strip & Overall Progress -->
        <div class="mt-5 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-semibold text-slate-500 mr-1">Đội ngũ dự án:</span>
            ${proj.memberIds.map(mid => {
              const m = getUserById(mid);
              return `
                <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200/80 text-xs">
                  <span class="w-5 h-5 rounded-full ${m.color} text-white text-[9px] font-bold flex items-center justify-center">${escapeHTML(m.avatar)}</span>
                  <span class="font-medium text-slate-800">${escapeHTML(m.name)}</span>
                  ${getRoleBadgeHTML(m.role)}
                </div>
              `;
            }).join('')}
          </div>

          <div class="flex items-center gap-3 min-w-[200px]">
            <div class="flex-1">
              <div class="flex justify-between text-xs mb-1">
                <span class="text-slate-500 font-medium">Tiến độ tổng thể</span>
                <span class="font-bold text-indigo-600">${progress}%</span>
              </div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div class="h-full bg-indigo-600 rounded-full" style="width: ${progress}%"></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      ${renderProjectLinks(proj)}

      <!-- SECTION 1: CÁC GIAI ĐOẠN THỰC HIỆN (PHASES / SPRINTS) -->
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-bold text-slate-900 flex items-center gap-2">
            <i class="ph-bold ph-steps text-indigo-600"></i>
            <span>Giai đoạn thực hiện (Phases / Sprints)</span>
            <span class="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-700">${phases.length}</span>
          </h2>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          ${phases.map(ph => {
            const phTasks = state.tasks.filter(t => t.phaseId === ph.id);
            const phDone = phTasks.filter(t => t.status === 'done').length;
            const phPct = phTasks.length ? Math.round((phDone / phTasks.length) * 100) : 0;
            const isSelected = filterPhaseId === ph.id;

            return `
              <div onclick="togglePhaseFilter('${ph.id}')" class="cursor-pointer bg-white rounded-2xl p-4 border transition-all ${isSelected ? 'border-indigo-500 ring-2 ring-indigo-500/20 shadow-sm' : 'border-slate-200/90 hover:border-indigo-300'}">
                <div class="flex items-start justify-between gap-2">
                  ${getPhaseStatusBadge(ph.status)}
                  <div class="flex items-center gap-1" onclick="event.stopPropagation()">
                    ${isLeader() ? `
                      <button type="button" onclick="openPhaseModal('${proj.id}', '${ph.id}')" aria-label="Chỉnh sửa giai đoạn" title="Chỉnh sửa giai đoạn" class="p-1 text-indigo-600 hover:bg-indigo-50 rounded"><i class="ph ph-pencil"></i></button>
                      <select onchange="updatePhaseStatus('${ph.id}', this)" title="Đổi trạng thái giai đoạn" class="text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-0.5 text-slate-600 focus:outline-none">
                        <option value="not_started" ${ph.status === 'not_started' ? 'selected' : ''}>Chưa bắt đầu</option>
                        <option value="in_progress" ${ph.status === 'in_progress' ? 'selected' : ''}>Đang chạy</option>
                        <option value="completed" ${ph.status === 'completed' ? 'selected' : ''}>Hoàn thành</option>
                      </select>
                    ` : ''}
                  </div>
                </div>

                <h3 class="text-sm font-bold text-slate-900 mt-2.5 leading-snug">${escapeHTML(ph.name)}</h3>
                <p class="text-xs text-slate-500 mt-1 line-clamp-2">${escapeHTML(ph.description || 'Không có mô tả chi tiết')}</p>

                <div class="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span><i class="ph ph-calendar-blank"></i> ${formatDateVN(ph.startDate)} - ${formatDateVN(ph.endDate)}</span>
                  <span class="font-semibold text-slate-700">${phDone}/${phTasks.length} tasks (${phPct}%)</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- SECTION 2: DANH SÁCH NHIỆM VỤ & BỘ LỌC -->
      <div class="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <!-- Filter & View Switch Toolbar -->
        <div class="p-4 sm:px-6 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/50">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-base font-bold text-slate-900 mr-2 flex items-center gap-1.5">
              <i class="ph-bold ph-list-checks text-indigo-600"></i>
              <span>Nhiệm vụ dự án</span>
            </h2>

            <!-- Phase Filter -->
            <select onchange="filterPhaseId = this.value; renderCurrentView()" class="text-xs font-medium bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500">
              <option value="all" ${filterPhaseId === 'all' ? 'selected' : ''}>Tất cả giai đoạn</option>
              ${phases.map(ph => `<option value="${ph.id}" ${filterPhaseId === ph.id ? 'selected' : ''}>${escapeHTML(ph.name)}</option>`).join('')}
            </select>

            <!-- Assignee Filter -->
            <select onchange="filterAssigneeId = this.value; renderCurrentView()" class="text-xs font-medium bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500">
              <option value="all" ${filterAssigneeId === 'all' ? 'selected' : ''}>Tất cả thành viên</option>
              ${proj.memberIds.map(mid => {
                const m = getUserById(mid);
                return `<option value="${m.id}" ${filterAssigneeId === m.id ? 'selected' : ''}>${escapeHTML(m.name)} (${m.role})</option>`;
              }).join('')}
            </select>

            <!-- Status Filter -->
            <select onchange="filterStatus = this.value; renderCurrentView()" class="text-xs font-medium bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500">
              <option value="all" ${filterStatus === 'all' ? 'selected' : ''}>Tất cả trạng thái</option>
              <option value="todo" ${filterStatus === 'todo' ? 'selected' : ''}>Cần làm</option>
              <option value="in_progress" ${filterStatus === 'in_progress' ? 'selected' : ''}>Đang thực hiện</option>
              <option value="in_review" ${filterStatus === 'in_review' ? 'selected' : ''}>Chờ duyệt</option>
              <option value="changes_requested" ${filterStatus === 'changes_requested' ? 'selected' : ''}>Yêu cầu chỉnh sửa</option>
              <option value="done" ${filterStatus === 'done' ? 'selected' : ''}>Hoàn thành</option>
            </select>

            ${(filterPhaseId !== 'all' || filterAssigneeId !== 'all' || filterStatus !== 'all') ? `
              <button onclick="filterPhaseId='all'; filterAssigneeId='all'; filterStatus='all'; renderCurrentView()" class="text-xs font-semibold text-rose-600 hover:underline px-2">
                Xóa lọc
              </button>
            ` : ''}
          </div>

          <!-- View Toggle: List vs Kanban -->
          <div class="flex items-center gap-1 bg-slate-200/70 p-1 rounded-xl self-start lg:self-auto">
            <button onclick="state.taskViewMode='list'; saveState(); renderCurrentView()" class="px-3 py-1 rounded-lg text-xs font-semibold transition ${state.taskViewMode === 'list' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}">
              <i class="ph-bold ph-list-dashes"></i> Danh sách
            </button>
            <button onclick="state.taskViewMode='board'; saveState(); renderCurrentView()" class="px-3 py-1 rounded-lg text-xs font-semibold transition ${state.taskViewMode === 'board' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}">
              <i class="ph-bold ph-kanban"></i> Bảng Kanban
            </button>
          </div>
        </div>

        <!-- Tasks Content -->
        ${state.taskViewMode === 'list' ? renderTasksTable(tasks, phases) : renderTasksKanban(tasks)}
      </div>
    </div>
  `;
}

function renderProjectLinks(project) {
  return `
    <section aria-labelledby="projectLinksHeading" class="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="projectLinksHeading" class="flex items-center gap-2 text-base font-bold text-slate-900">
          <i class="ph-bold ph-link text-indigo-600" aria-hidden="true"></i> Liên kết chung
        </h2>
        ${isLeader() ? `<button type="button" onclick="openProjectLinkModal('${project.id}')" class="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
          <i class="ph-bold ph-plus" aria-hidden="true"></i> Thêm liên kết
        </button>` : ''}
      </div>
      ${project.links.length ? `<ul class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        ${project.links.map(link => `
          <li class="flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
            <a href="${escapeHTML(link.url)}" target="_blank" rel="noopener noreferrer" class="min-w-0 flex-1 rounded-lg px-1 py-0.5 hover:text-indigo-700">
              <span class="block wrap-anywhere text-sm font-semibold">${escapeHTML(link.title)} <span aria-hidden="true">↗</span></span>
              <span class="block truncate text-xs text-slate-600">${escapeHTML(new URL(link.url).hostname)}</span>
            </a>
            ${isLeader() ? `<button type="button" onclick="openProjectLinkModal('${project.id}', '${link.id}')" aria-label="Chỉnh sửa liên kết ${escapeHTML(link.title)}" class="rounded-lg p-2 text-indigo-700 hover:bg-indigo-100">
              <i class="ph-bold ph-pencil-simple" aria-hidden="true"></i>
            </button>` : ''}
          </li>
        `).join('')}
      </ul>` : '<p class="text-sm text-slate-500">Dự án chưa có liên kết chung.</p>'}
    </section>`;
}

function togglePhaseFilter(phaseId) {
  filterPhaseId = (filterPhaseId === phaseId) ? 'all' : phaseId;
  renderCurrentView();
}

function renderTasksTable(tasks, phases) {
  if (tasks.length === 0) {
    return `
      <div class="p-12 text-center">
        <div class="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
          <i class="ph ph-clipboard-text text-2xl"></i>
        </div>
        <p class="text-sm font-semibold text-slate-700">Không tìm thấy nhiệm vụ nào phù hợp</p>
        <p class="text-xs text-slate-400 mt-1">Thử thay đổi bộ lọc hoặc tạo nhiệm vụ mới cho giai đoạn này.</p>
      </div>
    `;
  }

  return `
    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="border-b border-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/40">
            <th class="py-3 px-4 sm:px-6">Nhiệm vụ</th>
            <th class="py-3 px-4">Người thực hiện</th>
            <th class="py-3 px-4">Ưu tiên</th>
            <th class="py-3 px-4">Deadline</th>
            <th class="py-3 px-4">Trạng thái</th>
            <th class="py-3 px-4">Kết quả</th>
            <th class="py-3 px-4 text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 text-sm">
          ${tasks.map(t => {
            const assignee = getUserById(t.assigneeId);
            const phase = phases.find(p => p.id === t.phaseId);
            const dl = getDeadlineInfo(t.deadline, t.status);
            const latestSub = t.submissions && t.submissions.length > 0 ? t.submissions[t.submissions.length - 1] : null;

            return `
              <tr onclick="openTaskDetail('${t.id}')" class="hover:bg-slate-50/90 cursor-pointer transition group">
                <td class="py-3.5 px-4 sm:px-6 max-w-md">
                  <div class="flex items-center gap-2 mb-0.5">
                    <span class="text-[11px] font-mono font-bold text-slate-500">${t.code}</span>
                    <span class="text-[11px] text-slate-400 truncate">• ${escapeHTML(phase ? phase.name : '')}</span>
                  </div>
                  <p class="font-semibold text-slate-900 group-hover:text-indigo-600 transition leading-snug">${escapeHTML(t.title)}</p>
                  ${t.status === 'changes_requested' && t.reviewNote ? `
                    <p class="text-[11px] text-rose-600 mt-1 flex items-center gap-1 font-medium">
                      <i class="ph-fill ph-warning-circle shrink-0"></i>
                      <span class="truncate">Yêu cầu sửa: ${escapeHTML(t.reviewNote)}</span>
                    </p>
                  ` : ''}
                </td>
                <td class="py-3.5 px-4 whitespace-nowrap">
                  <div class="flex items-center gap-2">
                    <span class="w-7 h-7 rounded-full ${assignee.color} text-white text-[10px] font-bold flex items-center justify-center shrink-0">${escapeHTML(assignee.avatar)}</span>
                    <div>
                      <p class="text-xs font-semibold text-slate-800">${escapeHTML(assignee.name)}</p>
                      <span class="text-[10px] font-medium text-slate-400">${assignee.role}</span>
                    </div>
                  </div>
                </td>
                <td class="py-3.5 px-4 whitespace-nowrap">
                  ${getPriorityBadge(t.priority)}
                </td>
                <td class="py-3.5 px-4 whitespace-nowrap text-xs font-medium text-slate-600">
                  ${dl.text}${dl.badge}
                </td>
                <td class="py-3.5 px-4 whitespace-nowrap">
                  ${getTaskStatusBadge(t.status)}
                </td>
                <td class="py-3.5 px-4 whitespace-nowrap">
                  ${latestSub ? `
                    <span class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-medium border border-emerald-200/70">
                      <i class="ph-bold ph-link" aria-hidden="true"></i>
                      <span class="max-w-[120px] truncate">${escapeHTML(latestSub.fileName)}</span>
                    </span>
                  ` : `
                    <span class="text-xs text-slate-400 italic">Chưa nộp</span>
                  `}
                </td>
                <td class="py-3.5 px-4 text-right whitespace-nowrap">
                  <button class="px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-600 bg-indigo-50/70 group-hover:bg-indigo-600 group-hover:text-white transition">
                    Chi tiết / Nộp bài
                  </button>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderTasksKanban(tasks) {
  const columns = [
    { key: 'todo', title: 'Cần làm', color: 'border-slate-300' },
    { key: 'in_progress', title: 'Đang thực hiện', color: 'border-sky-400' },
    { key: 'changes_requested', title: 'Yêu cầu chỉnh sửa', color: 'border-rose-400' },
    { key: 'in_review', title: 'Chờ duyệt', color: 'border-purple-400' },
    { key: 'done', title: 'Hoàn thành', color: 'border-emerald-400' }
  ];

  return `
    <div class="p-4 overflow-x-auto">
      <div class="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4 min-w-[900px] xl:min-w-0">
        ${columns.map(col => {
          const colTasks = tasks.filter(t => t.status === col.key);
          return `
            <div class="bg-slate-50/90 rounded-xl p-3 border border-slate-200/70 flex flex-col gap-2.5">
              <div class="flex items-center justify-between pb-2 border-b-2 ${col.color}">
                <span class="text-xs font-bold text-slate-800">${col.title}</span>
                <span class="text-xs font-bold px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-200">${colTasks.length}</span>
              </div>
              <div class="space-y-2.5 min-h-[200px]">
                ${colTasks.map(t => {
                  const assignee = getUserById(t.assigneeId);
                  const dl = getDeadlineInfo(t.deadline, t.status);
                  const hasSubmission = t.submissions.length > 0;
                  return `
                    <div onclick="openTaskDetail('${t.id}')" class="bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-indigo-300 cursor-pointer transition space-y-2">
                      <div class="flex items-center justify-between gap-1">
                        <span class="text-[10px] font-mono font-bold text-slate-400">${t.code}</span>
                        ${getPriorityBadge(t.priority)}
                      </div>
                      <p class="text-xs font-bold text-slate-900 leading-snug">${escapeHTML(t.title)}</p>
                      ${t.status === 'changes_requested' && t.reviewNote ? `
                        <p class="text-[10px] text-rose-600 bg-rose-50 p-1.5 rounded-lg line-clamp-2">${escapeHTML(t.reviewNote)}</p>
                      ` : ''}
                      <div class="pt-2 border-t border-slate-100 flex items-center justify-between">
                        <div class="flex items-center gap-1.5">
                          <span class="w-5 h-5 rounded-full ${assignee.color} text-white text-[9px] font-bold flex items-center justify-center">${escapeHTML(assignee.avatar)}</span>
                          <span class="text-[11px] font-medium text-slate-600">${escapeHTML(assignee.name.split(' ').pop())}</span>
                        </div>
                        <div class="flex items-center gap-1.5">
                          ${hasSubmission ? `<i class="ph-bold ph-link text-emerald-600 text-sm" title="Đã nộp kết quả"></i>` : ''}
                          <span class="text-[10px] font-medium ${dl.isOverdue ? 'text-rose-600 font-bold' : 'text-slate-400'}">${dl.text.slice(0,5)}</span>
                        </div>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

// =========================================================================
// VIEW C: QUẢN LÝ NHIỆM VỤ CÁ NHÂN (MY TASKS DASHBOARD)
// =========================================================================
function renderMyTasksView() {
  const user = getCurrentUser();
  const myTasks = state.tasks.filter(t => t.assigneeId === user.id);

  const revisionTasks = myTasks.filter(t => t.status === 'changes_requested');
  const urgentTasks = myTasks.filter(t => t.status !== 'done' && t.status !== 'changes_requested' && getDeadlineInfo(t.deadline, t.status).isUrgent);
  const activeTasks = myTasks.filter(t => t.status !== 'done');
  const doneTasks = myTasks.filter(t => t.status === 'done');

  // If PM, also show tasks waiting for PM approval
  const pendingApprovals = isLeader() ? state.tasks.filter(t => t.status === 'in_review') : [];

  return `
    <div class="max-w-6xl mx-auto space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 class="text-xl sm:text-2xl font-bold text-slate-900">Nhiệm vụ của tôi — ${escapeHTML(user.name)}</h1>
          <p class="text-sm text-slate-500 mt-0.5">Theo dõi hạn, xử lý yêu cầu chỉnh sửa và nộp kết quả.</p>
        </div>
        <div class="flex items-center gap-2">
          <span class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700">
            Đang mở: <strong class="text-indigo-600">${activeTasks.length}</strong> • Hoàn thành: <strong class="text-emerald-600">${doneTasks.length}</strong>
          </span>
        </div>
      </div>

      <!-- PM APPROVAL QUEUE (Only shown when logged in as PM) -->
      ${isLeader() && pendingApprovals.length > 0 ? `
        <div class="bg-purple-50/70 border border-purple-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-bold text-purple-900 flex items-center gap-2">
              <i class="ph-bold ph-seal-check text-lg text-purple-600"></i>
              <span>Hàng đợi Duyệt kết quả từ thành viên (${pendingApprovals.length})</span>
            </h2>
            <span class="text-xs font-medium text-purple-700">Quyền Trưởng nhóm</span>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            ${pendingApprovals.map(t => {
              const latestFile = t.submissions.at(-1);
              const sub = getUserById(latestFile?.submittedBy);
              return `
                <div onclick="openTaskDetail('${t.id}')" class="bg-white p-4 rounded-xl border border-purple-200/80 hover:shadow-md cursor-pointer transition flex flex-col justify-between gap-3">
                  <div>
                    <div class="flex items-center justify-between text-xs mb-1">
                      <span class="font-mono font-bold text-purple-700">${t.code}</span>
                      <span class="text-slate-500">Nộp bởi: <strong>${escapeHTML(sub.name)}</strong></span>
                    </div>
                    <p class="text-sm font-bold text-slate-900">${escapeHTML(t.title)}</p>
                    ${latestFile ? `
                      <div class="mt-2 inline-flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">
                        <i class="ph-bold ph-link" aria-hidden="true"></i>
                        <span class="truncate max-w-[220px]">${escapeHTML(latestFile.fileName)}</span>
                      </div>
                    ` : ''}
                  </div>
                  <div class="flex justify-end">
                    <span class="text-xs font-semibold text-purple-700 hover:underline">Xem file & Duyệt ngay →</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <!-- ALERT SECTION 1: YÊU CẦU CHỈNH SỬA (CHANGES REQUESTED) -->
      ${revisionTasks.length > 0 ? `
        <div class="bg-rose-50/80 border border-rose-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div class="flex items-center gap-2 text-rose-800">
            <i class="ph-fill ph-warning-circle text-xl text-rose-600"></i>
            <h2 class="text-sm sm:text-base font-bold">Nhiệm vụ Yêu cầu chỉnh sửa (${revisionTasks.length}) — Cần nộp lại kết quả</h2>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            ${revisionTasks.map(t => {
              const proj = state.projects.find(p => p.id === t.projectId);
              return `
                <div class="bg-white rounded-xl p-4 border border-rose-200 shadow-2xs flex flex-col justify-between gap-3">
                  <div>
                    <div class="flex items-center justify-between gap-2 mb-1">
                      <span class="text-xs font-mono font-bold text-rose-600">${t.code} • ${proj ? proj.code : ''}</span>
                      <span class="text-xs text-slate-500">Hạn: ${formatDateVN(t.deadline)}</span>
                    </div>
                    <h3 class="text-sm font-bold text-slate-900">${escapeHTML(t.title)}</h3>
                    <div class="mt-2.5 p-2.5 rounded-lg bg-rose-50/80 border border-rose-100 text-xs text-rose-900">
                      <span class="font-bold block mb-0.5">Nhận xét từ Trưởng nhóm:</span>
                      "${escapeHTML(t.reviewNote || 'Vui lòng kiểm tra và cập nhật lại nội dung.')}"
                    </div>
                  </div>
                  <div class="flex items-center justify-end">
                    <button onclick="openTaskDetail('${t.id}')" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition">
                      <i class="ph-bold ph-upload-simple"></i>
                      <span>Chỉnh sửa & Nộp lại</span>
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <!-- ALERT SECTION 2: CẢNH BÁO DEADLINE (SẮP ĐẾN HẠN / QUÁ HẠN) -->
      ${urgentTasks.length > 0 ? `
        <div class="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div class="flex items-center gap-2 text-amber-900">
            <i class="ph-fill ph-clock-countdown text-xl text-amber-600"></i>
            <h2 class="text-sm sm:text-base font-bold">Cảnh báo Sắp đến hạn / Quá hạn (${urgentTasks.length})</h2>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            ${urgentTasks.map(t => {
              const dl = getDeadlineInfo(t.deadline, t.status);
              return `
                <div class="bg-white rounded-xl p-4 border border-amber-200 flex items-center justify-between gap-3">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2 mb-1">
                      <span class="text-xs font-mono font-bold text-slate-500">${t.code}</span>
                      ${dl.badge}
                    </div>
                    <p class="text-sm font-bold text-slate-900 truncate">${escapeHTML(t.title)}</p>
                    <p class="text-xs text-slate-500 mt-0.5">Hạn chót: ${dl.text}</p>
                  </div>
                  <button onclick="openTaskDetail('${t.id}')" class="px-3 py-2 rounded-xl bg-amber-500 text-white text-xs font-semibold hover:bg-amber-600 shrink-0 transition">
                    Nộp bài
                  </button>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <!-- ALL MY TASKS TABLE -->
      <div class="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div class="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 class="text-base font-bold text-slate-900">Tất cả nhiệm vụ được giao cho bạn (${myTasks.length})</h2>
        </div>
        ${myTasks.length === 0 ? `
          <div class="p-10 text-center text-sm text-slate-500">
            Bạn chưa được giao nhiệm vụ nào.
          </div>
        ` : `
          <div class="divide-y divide-slate-100">
            ${myTasks.map(t => {
              const proj = state.projects.find(p => p.id === t.projectId);
              const dl = getDeadlineInfo(t.deadline, t.status);
              return `
                <div onclick="openTaskDetail('${t.id}')" class="p-4 sm:px-6 hover:bg-slate-50 cursor-pointer transition flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div class="space-y-1 min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-xs font-mono font-bold text-indigo-600">${t.code}</span>
                      <span class="text-xs font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded">${escapeHTML(proj?.name)}</span>
                      ${getPriorityBadge(t.priority)}
                    </div>
                    <p class="text-sm font-bold text-slate-900">${escapeHTML(t.title)}</p>
                    <p class="text-xs text-slate-500">Deadline: ${dl.text} ${dl.badge}</p>
                  </div>
                  <div onclick="event.stopPropagation()" class="flex flex-wrap items-center gap-2">
                    ${getTaskStatusBadge(t.status)}
                    ${proj?.driveFolderUrl ? `<a href="${escapeHTML(proj.driveFolderUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">
                      <i class="ph-bold ph-folder-notch-open" aria-hidden="true"></i> Mở thư mục Drive ↗
                    </a>` : ''}
                    ${t.status !== 'done' ? `<button type="button" onclick="openTaskDetail('${t.id}', true)" class="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700">Nộp bằng link</button>` : ''}
                    <button type="button" onclick="openTaskDetail('${t.id}')" class="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 transition">
                      Mở chi tiết
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    </div>
  `;
}

// =========================================================================
// Task detail and review
function refreshOpenTaskDetail(taskId) {
  const body = el('taskDetailBody');
  const hasEdits = selectedDriveFolder || Array.from(body.querySelectorAll('textarea, input:not([type="hidden"])'))
    .some(input => input.value.trim());
  if (hasEdits) {
    const alert = el('taskDetailUpdate');
    alert.hidden = false;
    return;
  }
  const top = body.scrollTop;
  openTaskDetail(taskId);
  body.scrollTop = top;
}

function openTaskDetail(taskId, focusSubmission = false) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;

  const proj = state.projects.find(p => p.id === task.projectId);
  const phase = state.phases.find(ph => ph.id === task.phaseId);
  const assignee = getUserById(task.assigneeId);
  const dl = getDeadlineInfo(task.deadline, task.status);
  const user = getCurrentUser();
  const canSeeDrafts = isLeader() || task.assigneeId === user.id;
  const canSubmit = canSeeDrafts && task.status !== 'done';
  const latestSubmission = task.submissions.at(-1);

  document.getElementById('tdCode').textContent = task.code;
  document.getElementById('tdProjectBadge').textContent = proj ? proj.name : 'Dự án';
  document.getElementById('tdPhaseBadge').textContent = phase ? phase.name : 'Giai đoạn';
  document.getElementById('tdTitle').textContent = task.title;

  const body = document.getElementById('taskDetailBody');
  body.dataset.taskId = taskId;
  clearDriveSubmission();
  body.innerHTML = `
    <p id="taskDetailUpdate" hidden role="status" class="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
      Nhiệm vụ có cập nhật mới. Hoàn tất phần đang nhập hoặc mở lại chi tiết để xem bản mới nhất.
    </p>
    <!-- Metadata Bar -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
      <div>
        <span class="text-slate-400 block mb-1">Người thực hiện</span>
        <div class="flex items-center gap-1.5 font-semibold text-slate-800">
          <span class="w-5 h-5 rounded-full ${assignee.color} text-white text-[9px] flex items-center justify-center">${escapeHTML(assignee.avatar)}</span>
          <span>${escapeHTML(assignee.name)}</span>
        </div>
      </div>
      <div>
        <span class="text-slate-400 block mb-1">Trạng thái hiện tại</span>
        ${getTaskStatusBadge(task.status)}
      </div>
      <div>
        <span class="text-slate-400 block mb-1">Độ ưu tiên</span>
        ${getPriorityBadge(task.priority)}
      </div>
      <div>
        <span class="text-slate-400 block mb-1">Hạn hoàn thành</span>
        <span class="font-semibold text-slate-800">${dl.text}</span>
        <div class="mt-0.5">${dl.badge}</div>
      </div>
    </div>

    <!-- PM Revision Feedback Alert (If status is changes_requested) -->
    ${task.status === 'changes_requested' && task.reviewNote ? `
      <div class="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-3">
        <i class="ph-fill ph-warning-circle text-xl text-rose-600 shrink-0 mt-0.5"></i>
        <div class="text-xs text-rose-900">
          <p class="font-bold text-sm text-rose-800">Trưởng nhóm yêu cầu chỉnh sửa lại kết quả:</p>
          <p class="mt-1 leading-relaxed">${escapeHTML(task.reviewNote)}</p>
        </div>
      </div>
    ` : ''}

    <!-- Description -->
    <div>
      <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Mô tả nhiệm vụ & Yêu cầu đầu ra</h4>
      <p class="text-sm text-slate-700 leading-relaxed bg-white p-3.5 rounded-xl border border-slate-200/80">
        ${escapeHTML(task.description || 'Không có mô tả chi tiết.')}
      </p>
    </div>

    ${isLeader() ? `<div class="flex justify-end">
      <button type="button" onclick="editTask('${task.projectId}', '${task.id}')" class="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">
        <i class="ph ph-pencil" aria-hidden="true"></i> Chỉnh sửa nhiệm vụ
      </button></div>` : ''}

    <!-- Quick Status Update for Assignee -->
    ${canSubmit && task.status !== 'in_review' ? `
      <div class="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-100">
        <span class="text-xs font-semibold text-indigo-950">Cập nhật nhanh trạng thái thực hiện:</span>
        <div class="flex flex-wrap items-center gap-1.5">
          <button onclick="changeTaskStatus('${task.id}', 'todo', this)" class="px-2.5 py-1 rounded-lg text-xs font-semibold border ${task.status === 'todo' ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}">Cần làm</button>
          <button onclick="changeTaskStatus('${task.id}', 'in_progress', this)" class="px-2.5 py-1 rounded-lg text-xs font-semibold border ${task.status === 'in_progress' ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-sky-700 border-slate-200 hover:bg-sky-50'}">Đang làm</button>
        </div>
      </div>
    ` : ''}

    <!-- GOOGLE DRIVE SUBMISSION SECTION -->
    <div class="border border-emerald-200/90 rounded-2xl overflow-hidden bg-emerald-50/30">
      <div class="px-4 py-3 bg-emerald-50/90 border-b border-emerald-200/80 flex items-center justify-between">
        <div class="flex items-center gap-2">
          <i class="ph-fill ph-google-drive-logo text-lg text-emerald-600"></i>
          <h4 class="text-xs sm:text-sm font-bold text-emerald-950">Nộp kết quả</h4>
        </div>
        ${proj?.driveFolderUrl ? `<a href="${escapeHTML(proj.driveFolderUrl)}" target="_blank" rel="noopener noreferrer" class="text-right text-xs font-semibold text-emerald-700 hover:underline">Mở thư mục Drive ↗</a>` : ''}
      </div>

      <div class="p-4 space-y-4">
        <!-- Submission History -->
        ${task.submissions && task.submissions.length > 0 ? `
          <div id="taskSubmissionHistory" class="space-y-2">
            <span class="text-[11px] font-bold uppercase tracking-wider text-slate-500">Lịch sử nộp kết quả (${task.submissions.length})</span>
            ${task.submissions.map((sub, i) => {
              const submitter = getUserById(sub.submittedBy);
              return `
                <div class="p-3 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">Lần ${i + 1}</span>
                      <a href="${escapeHTML(sub.driveUrl)}" target="_blank" rel="noopener noreferrer" class="text-xs font-bold text-indigo-600 hover:underline truncate flex items-center gap-1">
                        <i class="ph-bold ph-link"></i> ${escapeHTML(sub.fileName)}
                      </a>
                    </div>
                    <p class="text-xs text-slate-600 mt-1">${escapeHTML(sub.note)}</p>
                    ${sub.source && sub.source !== 'link' ? `<p class="text-[10px] font-semibold text-emerald-700">${driveSourceLabel(sub.source)}</p>` : ''}
                    <p class="text-[10px] text-slate-400 mt-0.5">Nộp bởi ${escapeHTML(submitter.name)} lúc ${escapeHTML(sub.submittedAt)}</p>
                  </div>
                  <a href="${escapeHTML(sub.driveUrl)}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-emerald-600 hover:text-white text-slate-700 text-xs font-semibold transition shrink-0 text-center">
                    Mở kết quả ↗
                  </a>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <p class="text-xs text-slate-500 italic">Chưa có kết quả nào được nộp cho nhiệm vụ này.</p>
        `}

        ${canSubmit ? renderLinkSubmission(task.id) : ''}
        ${canSubmit && proj?.driveFolderUrl && state.drive.enabled ? renderDriveSubmission(task)
          : canSeeDrafts ? '<div id="driveDraftList"></div>' : ''}
      </div>
    </div>

    <!-- PM REVIEW & APPROVAL PANEL (ONLY FOR PM ROLE) -->
    ${isLeader() && task.status === 'in_review' && latestSubmission ? `
      <div class="border border-indigo-200 rounded-2xl p-4 bg-indigo-50/50 space-y-3">
        <div class="flex items-center justify-between">
          <h4 class="text-xs sm:text-sm font-bold text-indigo-950 flex items-center gap-1.5">
            <i class="ph-bold ph-crown text-indigo-600"></i>
            <span>Phê duyệt của Trưởng nhóm (PM Review)</span>
          </h4>
          <span class="text-[11px] font-semibold text-indigo-600">Quyền quản trị</span>
        </div>
        <div>
          <label for="pmReviewNoteInput" class="block text-[11px] font-semibold text-slate-700 mb-1">Nhận xét hoặc lý do yêu cầu chỉnh sửa</label>
          <textarea id="pmReviewNoteInput" rows="2" maxlength="2000" placeholder="Nhập nhận xét cho bản nộp mới nhất" class="w-full px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"></textarea>
        </div>
        <div class="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onclick="reviewTask('${task.id}', '${latestSubmission.id}', 'changes_requested', this)" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition">
            <i class="ph-bold ph-arrow-u-up-left"></i>
            <span>Yêu cầu chỉnh sửa</span>
          </button>
          <button type="button" onclick="reviewTask('${task.id}', '${latestSubmission.id}', 'done', this)" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 shadow-xs transition">
            <i class="ph-bold ph-check-circle"></i>
            <span>Duyệt hoàn thành</span>
          </button>
        </div>
      </div>
    ` : task.status === 'done' && task.reviewNote ? `<p class="rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900"><strong>Nhận xét của Trưởng nhóm</strong> · ${escapeHTML(task.reviewNote)}</p>` : ''}
  `;

  openModal('taskDetailModal');
  if (focusSubmission && canSubmit) {
    el('linkSubmissionForm').scrollIntoView({ block: 'start' });
    el('subFileName').focus({ preventScroll: true });
  }
  if (canSeeDrafts) void loadDriveDrafts(task.id);
}

let modalOpener = null;

function openModal(id) {
  const dialog = el(id);
  if (dialog.classList.contains('hidden')) modalOpener = document.activeElement;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const heading = dialog.querySelector('h2, h3');
  dialog.setAttribute('aria-label', heading.textContent);
  dialog.classList.remove('hidden');
  dialog.classList.add('flex');
  const first = dialog.querySelector('input:not([type="hidden"]), textarea, select') || dialog.querySelector('button');
  first?.focus({ preventScroll: true });
}

function closeModal(id) {
  const dialog = el(id);
  if (dialog.classList.contains('hidden')) return;
  dialog.classList.add('hidden');
  dialog.classList.remove('flex');
  if (id === 'taskDetailModal') {
    clearDriveSubmission();
    el('taskDetailBody').querySelectorAll('input[type="file"]').forEach(input => { input.value = ''; });
  }
  modalOpener?.focus({ preventScroll: true });
  modalOpener = null;
}

document.addEventListener('keydown', event => {
  const dialog = document.querySelector('[role="dialog"].flex');
  if (!dialog) return;
  if (event.key === 'Escape') {
    closeModal(dialog.id);
  } else if (event.key === 'Tab') {
    const elements = Array.from(dialog.querySelectorAll('button, input:not([type="hidden"]), textarea, select, a[href]'))
      .filter(item => !item.disabled && item.getClientRects().length);
    const first = elements[0];
    const last = elements.at(-1);
    if (event.shiftKey && document.activeElement === first || !event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }
});

// --- PROJECT MODAL ---
function openProjectModal(projectId = null) {
  if (!isLeader()) {
    showToast('Chỉ Trưởng nhóm mới có quyền thao tác dự án.', 'error');
    return;
  }
  const proj = projectId ? state.projects.find(p => p.id === projectId) : null;
  document.getElementById('projectModalTitle').textContent = proj ? 'Chỉnh sửa thông tin Dự án' : 'Tạo Dự án CNTT mới';
  document.getElementById('projId').value = proj ? proj.id : '';
  document.getElementById('projName').value = proj ? proj.name : '';
  document.getElementById('projDesc').value = proj ? proj.description : '';
  el('projDriveFolder').value = proj?.driveFolderUrl ?? '';
  document.getElementById('projStart').value = proj ? proj.startDate : getRelativeDate(0);
  document.getElementById('projEnd').value = proj ? proj.endDate : getRelativeDate(30);

  const selectedMembers = proj ? proj.memberIds : [state.user.id];
  document.getElementById('projMembersCheckboxes').innerHTML = USERS.map(u => `
    <label class="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer p-1.5 rounded-lg hover:bg-white">
      <input type="checkbox" name="projMember" value="${u.id}" ${u.id === state.user.id ? 'checked disabled' : selectedMembers.includes(u.id) ? 'checked' : ''} class="rounded text-indigo-600 focus:ring-indigo-500" />
      <span>${escapeHTML(u.name)}</span>
      ${getRoleBadgeHTML(u.role)}
    </label>
  `).join('');

  openModal('projectModal');
}

function openMemberModal(projectId) {
  if (!isLeader()) return;
  const proj = state.projects.find(p => p.id === projectId);
  if (!proj) return;

  document.getElementById('memberModalList').innerHTML = USERS.map(u => {
    const isMember = proj.memberIds.includes(u.id);
    return `
      <div class="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50/50">
        <div class="flex items-center gap-2.5">
          <span class="w-8 h-8 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center">${escapeHTML(u.avatar)}</span>
          <div>
            <p class="text-xs font-bold text-slate-900">${escapeHTML(u.name)}</p>
            <p class="text-[11px] text-slate-500">${u.roleTitle}</p>
          </div>
        </div>
        ${u.id === state.user.id ? `
          <span class="text-[11px] font-semibold text-indigo-600 px-2.5 py-1 bg-indigo-50 rounded-lg">Quản trị dự án</span>
        ` : `
          <button onclick="toggleProjectMember('${proj.id}', '${u.id}', ${!isMember}, this)" class="px-3 py-1.5 rounded-lg text-xs font-semibold transition ${isMember ? 'bg-rose-50 text-rose-600 hover:bg-rose-100' : 'bg-indigo-600 text-white hover:bg-indigo-700'}">
            ${isMember ? 'Gỡ khỏi dự án' : '+ Thêm vào dự án'}
          </button>
        `}
      </div>
    `;
  }).join('');

  openModal('memberModal');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const colors = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    info: 'bg-slate-900 text-white'
  };
  const icons = {
    success: 'ph-check-circle',
    error: 'ph-warning-circle',
    info: 'ph-info'
  };

  const toast = document.createElement('div');
  toast.className = `pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg text-xs font-semibold ${colors[type] || colors.info} transition-all duration-300 transform translate-y-2 opacity-0`;
  toast.innerHTML = `<i class="ph-bold ${icons[type]} text-base"></i><span>${escapeHTML(message)}</span>`;

  container.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.remove('translate-y-2', 'opacity-0');
  });

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }, 3200);
}
