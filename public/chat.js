'use strict';

function emptyChat() {
  return { messages: [], onlineIds: [], more: false, busy: false, loaded: false };
}

let chat = emptyChat();
let pendingChatAttachment = null;

function resetChatView() {
  chat = emptyChat();
  pendingChatAttachment = null;
}

function openProjectChat(projectId) {
  selectChatChannel(projectId);
  switchMainView('chat');
}

function selectChatChannel(channel) {
  if (state.selectedChatChannel === channel) return;
  state.selectedChatChannel = channel;
  resetChatView();
  saveState();
  if (state.activeView === 'chat') {
    renderCurrentView();
    void refreshChat();
  }
}

function renderChatView() {
  const channels = [
    { id: 'general', name: 'Kênh chung toàn nhóm', desc: 'Trao đổi và chia sẻ tài liệu với cả nhóm' },
    ...state.projects.map(p => ({ id: p.id, name: p.code, desc: p.name })),
  ];
  const active = channels.find(ch => ch.id === state.selectedChatChannel) || channels[0];
  const tasks = active.id === 'general' ? state.tasks : state.tasks.filter(t => t.projectId === active.id);
  return `
    <section class="max-w-6xl mx-auto h-full min-h-80 bg-white rounded-2xl border border-slate-200 shadow-2xs flex overflow-hidden">
      <aside class="hidden sm:flex flex-col w-48 lg:w-64 border-r border-slate-100 bg-slate-50/60 shrink-0">
        <h2 class="p-4 border-b border-slate-100 text-sm font-bold text-slate-900">Kênh thảo luận</h2>
        <div class="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1">
          ${channels.map(ch => `
            <button onclick="selectChatChannel('${ch.id}')" class="w-full text-left p-2.5 rounded-xl transition ${ch.id === active.id ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-200/60'}">
              <span class="block text-xs font-bold truncate"><i class="ph-bold ph-hash" aria-hidden="true"></i> ${escapeHTML(ch.name)}</span>
              <span class="block text-[11px] truncate ${ch.id === active.id ? 'text-indigo-100' : 'text-slate-500'}">${escapeHTML(ch.desc)}</span>
            </button>
          `).join('')}
        </div>
        <div id="chatPresence" class="max-h-[45%] overflow-y-auto p-3 border-t border-slate-200 bg-white"></div>
      </aside>
      <div class="flex-1 flex flex-col min-w-0">
        <header class="px-4 py-3 border-b border-slate-100 shrink-0">
          <div class="hidden sm:block">
            <h3 class="text-sm font-bold text-slate-900"><i class="ph-bold ph-hash text-indigo-600" aria-hidden="true"></i> ${escapeHTML(active.name)}</h3>
            <p class="text-xs text-slate-500 truncate">${escapeHTML(active.desc)}</p>
          </div>
          <select aria-label="Kênh thảo luận" onchange="selectChatChannel(this.value)" class="sm:hidden w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
            ${channels.map(ch => `<option value="${ch.id}" ${ch.id === active.id ? 'selected' : ''}>${escapeHTML(ch.name)}</option>`).join('')}
          </select>
        </header>
        <div id="chatMessagesContainer" class="flex-1 overflow-y-auto px-3 py-4 sm:px-5 space-y-4 bg-slate-50/40"></div>
        <form onsubmit="sendChatMessage(event)" class="p-3 border-t border-slate-100 space-y-2">
          <div class="flex flex-wrap items-center gap-2 text-[11px]">
            <button type="button" onclick="quickAttachDriveToChat()" class="rounded-lg bg-emerald-50 px-2 py-1 font-semibold text-emerald-700 hover:bg-emerald-100">
              <i class="ph-fill ph-google-drive-logo" aria-hidden="true"></i> Link Google Drive
            </button>
            <select id="chatTaskTagSelect" aria-label="Đính kèm nhiệm vụ" onchange="quickAttachTaskToChat(this.value); this.value=''" class="max-w-full truncate rounded-lg bg-slate-100 px-2 py-1 font-medium text-slate-700">
              <option value="">+ Đính kèm nhiệm vụ</option>
              ${tasks.map(t => `<option value="${t.id}">${escapeHTML(t.code + ': ' + t.title)}</option>`).join('')}
            </select>
            <span id="pendingChatAttachmentBadge" hidden class="inline-flex max-w-full items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 font-semibold text-indigo-700"></span>
          </div>
          <div class="flex items-center gap-2">
            <input id="chatInput" aria-label="Tin nhắn" maxlength="3000" type="text" placeholder="Nhập tin nhắn…" class="min-w-0 flex-1 rounded-xl bg-slate-100 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            <button type="submit" class="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">
              Gửi <i class="ph-bold ph-paper-plane-right" aria-hidden="true"></i>
            </button>
          </div>
        </form>
      </div>
    </section>
  `;
}

function renderChatAttachment(att, isMe) {
  const style = isMe ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-800';
  if (att.type === 'drive') {
    return `<a href="${escapeHTML(att.url)}" target="_blank" rel="noopener noreferrer" class="mt-2 flex items-center gap-2 rounded-lg p-2 text-xs underline ${style}">
      <i class="ph-fill ph-google-drive-logo shrink-0" aria-hidden="true"></i><span class="truncate">${escapeHTML(att.name)}</span></a>`;
  }
  if (att.type === 'task' && state.tasks.some(t => t.id === att.taskId)) {
    return `<button type="button" onclick="openTaskDetail('${att.taskId}')" class="mt-2 flex w-full items-center gap-2 rounded-lg p-2 text-left text-xs ${style}">
      <i class="ph-bold ph-check-square-offset shrink-0" aria-hidden="true"></i><span class="truncate">${escapeHTML(att.code + ' · ' + att.title)}</span></button>`;
  }
  return '<p class="mt-1 text-xs italic">Nhiệm vụ chỉ hiển thị với thành viên dự án.</p>';
}

function paintChatFeed() {
  const feed = el('chatMessagesContainer');
  if (!feed) return;
  const presence = el('chatPresence');
  const channel = state.projects.find(p => p.id === state.selectedChatChannel);
  const members = channel ? USERS.filter(u => channel.memberIds.includes(u.id)) : USERS;
  const count = members.filter(u => chat.onlineIds.includes(u.id)).length;
  presence.innerHTML = `<h3 class="mb-2 text-[11px] font-semibold text-slate-500">Thành viên · ${count} trực tuyến</h3>
    ${members.map(u => `
      <div class="flex items-center gap-2 py-1 text-xs">
        <span class="h-2 w-2 rounded-full shrink-0 ${chat.onlineIds.includes(u.id) ? 'bg-emerald-500' : 'bg-slate-300'}" aria-hidden="true"></span>
        <span class="truncate">${escapeHTML(u.name)}</span>${getRoleBadgeHTML(u.role)}
      </div>`).join('')}`;
  if (!chat.messages.length) {
    feed.innerHTML = `<div class="h-full flex flex-col items-center justify-center gap-2 text-center text-slate-500">
      <i class="ph ph-chats text-3xl" aria-hidden="true"></i><p class="text-xs">${chat.loaded ? 'Chưa có tin nhắn trong kênh này.' : 'Đang tải tin nhắn…'}</p>
    </div>`;
    return;
  }
  feed.innerHTML = (chat.more ? `<button onclick="refreshChat(true)" class="block mx-auto rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50">Xem tin nhắn cũ hơn</button>` : '') +
    chat.messages.map(m => {
      const sender = getUserById(m.senderId);
      const mine = m.senderId === state.user.id;
      return `
        <div class="flex items-start gap-2 ${mine ? 'flex-row-reverse' : ''}">
          <span class="flex h-8 w-8 items-center justify-center rounded-full shrink-0 text-xs font-bold text-white ${sender.color}">${escapeHTML(sender.avatar)}</span>
          <div class="min-w-0 max-w-[82%] space-y-1 ${mine ? 'text-right' : ''}">
            <p class="text-[11px] font-semibold text-slate-800">${escapeHTML(sender.name)} <span class="ml-0.5 font-normal text-slate-500">${escapeHTML(m.time)}</span></p>
            <div class="rounded-2xl px-3 py-2 text-left text-sm shadow-2xs ${mine ? 'bg-indigo-600 text-white rounded-tr-none' : 'bg-white border border-slate-200 rounded-tl-none'}">
              ${m.text ? `<p class="whitespace-pre-wrap wrap-anywhere">${escapeHTML(m.text)}</p>` : ''}
              ${m.attachment ? renderChatAttachment(m.attachment, mine) : ''}
            </div>
          </div>
        </div>`;
    }).join('');
}

function scrollChatToBottom() {
  const feed = el('chatMessagesContainer');
  if (feed) feed.scrollTop = feed.scrollHeight;
}

async function refreshChat(older = false) {
  if (!state.user || state.activeView !== 'chat' || chat.busy) return;
  const instance = chat;
  instance.busy = true;
  const channel = state.selectedChatChannel;
  try {
    const first = instance.messages[0]?.seq;
    const last = instance.messages.at(-1)?.seq;
    const query = older && first ? '?before=' + first : last ? '?after=' + last : '';
    const data = await api('/api/chat/' + channel + query);
    if (chat !== instance || state.activeView !== 'chat') return;
    const feed = el('chatMessagesContainer');
    const height = feed.scrollHeight;
    const top = feed.scrollTop;
    const atBottom = height - top - feed.clientHeight < 75;
    const firstLoad = !instance.loaded;
    const changed = firstLoad || !query || data.messages.length || instance.onlineIds.join() !== data.onlineIds.join();
    instance.onlineIds = data.onlineIds;
    instance.loaded = true;
    if (!query) {
      instance.messages = data.messages;
      instance.more = data.more;
    } else if (older) {
      instance.messages.unshift(...data.messages);
      instance.more = data.more;
    } else {
      instance.messages.push(...data.messages);
    }
    if (!changed) return;
    paintChatFeed();
    if (older) feed.scrollTop = top + feed.scrollHeight - height;
    else if (firstLoad || atBottom) scrollChatToBottom();
    else feed.scrollTop = top;
  } catch (error) {
    if (state.user && chat === instance && state.activeView === 'chat' && !instance.loaded) {
      el('chatMessagesContainer').textContent = error.message;
    }
  } finally {
    instance.busy = false;
  }
}

function quickAttachDriveToChat() {
  el('chatDriveModal').querySelector('form').reset();
  openModal('chatDriveModal');
}

function attachDrive(event) {
  event.preventDefault();
  const url = new URL(valueOf('chatDriveUrl'));
  if (url.protocol !== 'https:' || !['drive.google.com', 'docs.google.com'].includes(url.hostname)
      || url.port || url.username || url.password || url.pathname.length <= 1) {
    showToast('Hãy nhập liên kết chia sẻ từ Google Drive hoặc Google Docs.', 'error');
    return;
  }
  pendingChatAttachment = { type: 'drive', name: valueOf('chatDriveName').trim(), url: url.href };
  closeModal('chatDriveModal');
  updatePendingChatBadge();
}

function quickAttachTaskToChat(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  pendingChatAttachment = { type: 'task', taskId, name: task.code };
  updatePendingChatBadge();
}

function clearChatAttachment() {
  pendingChatAttachment = null;
  updatePendingChatBadge();
}

function updatePendingChatBadge() {
  const badge = el('pendingChatAttachmentBadge');
  if (!badge) return;
  badge.hidden = !pendingChatAttachment;
  badge.innerHTML = pendingChatAttachment ? `<span class="truncate">${escapeHTML(pendingChatAttachment.name)}</span>
    <button type="button" onclick="clearChatAttachment()" aria-label="Bỏ đính kèm" class="px-1 font-bold text-rose-600">×</button>` : '';
}

async function sendChatMessage(event) {
  event.preventDefault();
  const channel = state.selectedChatChannel;
  const text = valueOf('chatInput').trim();
  if (!text && !pendingChatAttachment) return;
  const sent = await mutate('/api/chat/' + channel, 'POST', { text, attachment: pendingChatAttachment }, () => {
    const input = el('chatInput');
    if (state.selectedChatChannel === channel && input) {
      if (input.value.trim() === text) input.value = '';
      clearChatAttachment();
    }
  }, event.submitter);
  if (sent && state.activeView === 'chat' && state.selectedChatChannel === channel) {
    await refreshChat();
    scrollChatToBottom();
  }
}
