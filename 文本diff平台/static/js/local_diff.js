// local_diff.js - 本地文件diff前端逻辑

// 动态获取token
function getToken() { return localStorage.getItem('token'); }
function getUsername() { return localStorage.getItem('username'); }

// 更新导航栏登录状态
function updateNav() {
  const t = getToken(), u = getUsername();
  if (t && u) {
    document.getElementById('nav-user').textContent = u;
    const logoutEl = document.getElementById('nav-logout');
    if (logoutEl) logoutEl.style.display = '';
    const loginEl = document.getElementById('nav-login');
    if (loginEl) loginEl.style.display = 'none';
  } else {
    document.getElementById('nav-user').textContent = '游客';
    const loginEl = document.getElementById('nav-login');
    if (loginEl) loginEl.style.display = '';
    const logoutEl = document.getElementById('nav-logout');
    if (logoutEl) logoutEl.style.display = 'none';
  }
}
updateNav();

// 全局变量
let fileA = null;
let fileB = null;
let currentSession = null;
let diffLines = [];
let diffLinesCache = {}; // 缓存不同模式的diff结果 {full: [], normal: []}
let contentA = '';
let contentB = '';
let selection = null;
let currentFilter = 'all'; // 'all', 'add', 'del'
let isFullContext = false; // 是否显示全文
let isTogglingContext = false; // 防止重复点击

// ===== 文件上传 =====

window.addEventListener('DOMContentLoaded', () => {
  // 检查是否通过 URL 参数加入会话
  const urlParams = new URLSearchParams(window.location.search);
  const sessionId = urlParams.get('session');

  if (sessionId) {
    // 加入已有会话
    joinExistingSession(parseInt(sessionId));
  } else {
    // 正常上传模式
    loadSessionList();
    setupDragDrop();
  }
});

async function joinExistingSession(sessionId) {
  showLoading('正在加载会话...');
  try {
    const res = await fetch(`/local-diff/sessions/${sessionId}?full_context=true`); // 默认展开全文
    if (!res.ok) {
      hideLoading();
      alert('加载会话失败');
      return;
    }

    updateLoadingText('正在计算差异...');
    const data = await res.json();
    currentSession = data.session;
    diffLines = data.lines;
    contentA = data.content_a;
    contentB = data.content_b;

    // 缓存初始diff结果（全文模式）
    diffLinesCache = { full: diffLines };
    isFullContext = true; // 默认是全文模式

    // 隐藏上传区，显示diff视图
    document.getElementById('upload-section').style.display = 'none';
    document.getElementById('diff-section').style.display = '';

    updateLoadingText('正在渲染界面...');
    renderDiff();
    await loadComments();
    initLocalWebSocket(currentSession.id);
    hideLoading();
  } catch (e) {
    hideLoading();
    alert('加载会话失败：' + e.message);
  }
}

function setupDragDrop() {
  const dropA = document.getElementById('drop-a');
  const dropB = document.getElementById('drop-b');

  [dropA, dropB].forEach(el => {
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.style.borderColor = 'var(--color-accent-violet)';
    });
    el.addEventListener('dragleave', () => {
      el.style.borderColor = '';
    });
  });

  dropA.addEventListener('drop', (e) => {
    e.preventDefault();
    dropA.style.borderColor = '';
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      fileA = files[0];
      document.getElementById('file-a-name').textContent = fileA.name;
      checkFilesReady();
    }
  });

  dropB.addEventListener('drop', (e) => {
    e.preventDefault();
    dropB.style.borderColor = '';
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      fileB = files[0];
      document.getElementById('file-b-name').textContent = fileB.name;
      checkFilesReady();
    }
  });
}

function onFileSelect(side, input) {
  const file = input.files[0];
  if (!file) return;
  if (side === 'a') {
    fileA = file;
    document.getElementById('file-a-name').textContent = file.name;
  } else {
    fileB = file;
    document.getElementById('file-b-name').textContent = file.name;
  }
  checkFilesReady();
}

function checkFilesReady() {
  const btn = document.getElementById('compare-btn');
  const errEl = document.getElementById('upload-error');
  errEl.textContent = '';

  if (fileA && fileB) {
    if (fileA.name === fileB.name) {
      errEl.textContent = '不支持上传同名文件';
      btn.disabled = true;
    } else {
      btn.disabled = false;
    }
  } else {
    btn.disabled = true;
  }
}

async function doCompare() {
  if (!fileA || !fileB) return;

  showLoading('正在上传文件...');

  const formData = new FormData();
  formData.append('file_a', fileA);
  formData.append('file_b', fileB);
  const sessionName = document.getElementById('session-name').value.trim();
  if (sessionName) {
    formData.append('session_name', sessionName);
  }
  formData.append('full_context', 'true'); // 默认展开全文

  try {
    const headers = {};
    const token = getToken();
    if (token) {
      headers['Authorization'] = 'Bearer ' + token;
    }

    const res = await fetch('/local-diff/upload', {
      method: 'POST',
      headers: headers,
      body: formData
    });
    if (!res.ok) {
      hideLoading();
      const data = await res.json();
      alert(data.detail || '上传失败');
      return;
    }

    updateLoadingText('正在计算差异...');
    const data = await res.json();
    currentSession = data.session;
    diffLines = data.lines;
    contentA = data.content_a;
    contentB = data.content_b;

    // 缓存初始diff结果（全文模式）
    diffLinesCache = { full: diffLines };
    isFullContext = true; // 默认是全文模式

    // 切换到diff视图
    document.getElementById('upload-section').style.display = 'none';
    document.getElementById('diff-section').style.display = '';

    updateLoadingText('正在渲染界面...');
    renderDiff();
    await loadComments();
    initLocalWebSocket(currentSession.id);
    hideLoading();
  } catch (e) {
    hideLoading();
    alert('上传失败：' + e.message);
  }
}

// ===== 历史会话 =====

async function loadSessionList() {
  try {
    const res = await fetch('/local-diff/sessions');
    if (!res.ok) return;
    const sessions = await res.json();
    const listEl = document.getElementById('session-list');
    if (!sessions.length) {
      listEl.innerHTML = '<div class="empty-state">暂无历史记录</div>';
      return;
    }
    listEl.innerHTML = sessions.map(s => `
      <div class="session-card">
        <div class="session-header">
          <span class="session-name">${escHtml(s.name)}</span>
          <span class="session-date">${formatSessionDate(s.created_at)}</span>
        </div>
        <div class="session-files">
          <span class="file-tag file-new">${escHtml(s.file_a_name)}</span>
          <span style="color:var(--color-text-muted)">vs</span>
          <span class="file-tag file-old">${escHtml(s.file_b_name)}</span>
        </div>
        <div style="margin-top:6px;font-size:11px;color:var(--color-text-muted)">
          创建者: ${s.creator ? escHtml(s.creator.username) : '匿名'}
        </div>
        <div class="session-actions">
          <button class="btn btn-primary btn-sm" onclick="joinSession(${s.id})">加入协作</button>
          <button class="btn btn-secondary btn-sm" onclick="renameSession(${s.id}, '${escAttr(s.name)}')">重命名</button>
          <button class="btn btn-danger btn-sm" onclick="deleteSession(${s.id})">删除</button>
        </div>
      </div>
    `).join('');
  } catch (e) {
    console.error('加载会话列表失败', e);
  }
}

function joinSession(sessionId) {
  location.href = `/?session=${sessionId}`;
}

let renameSessionId = null;

function renameSession(sessionId, currentName) {
  renameSessionId = sessionId;
  document.getElementById('rename-input').value = currentName;
  document.getElementById('rename-modal').classList.add('open');
}

function closeRenameModal() {
  document.getElementById('rename-modal').classList.remove('open');
  renameSessionId = null;
}

async function submitRename() {
  const newName = document.getElementById('rename-input').value.trim();
  if (!newName) {
    alert('请输入新名称');
    return;
  }

  const formData = new FormData();
  formData.append('name', newName);

  try {
    const res = await fetch(`/local-diff/sessions/${renameSessionId}/name`, {
      method: 'PATCH',
      body: formData
    });
    if (!res.ok) {
      alert('重命名失败');
      return;
    }
    closeRenameModal();
    loadSessionList();
  } catch (e) {
    alert('重命名失败：' + e.message);
  }
}

async function deleteSession(sessionId) {
  if (!confirm('确认删除此会话及其所有评论？')) return;

  try {
    const res = await fetch(`/local-diff/sessions/${sessionId}`, {
      method: 'DELETE'
    });
    if (!res.ok) {
      alert('删除失败');
      return;
    }
    loadSessionList();
  } catch (e) {
    alert('删除失败：' + e.message);
  }
}

// ===== Diff 渲染 =====

function renderDiff() {
  if (!currentSession || !diffLines) return;

  document.getElementById('toolbar-session-name').textContent = currentSession.name;
  document.getElementById('pane-a-name').textContent = currentSession.file_a_name;
  document.getElementById('pane-b-name').textContent = currentSession.file_b_name;

  // 渲染统计信息
  const stats = computeStats(diffLines);
  const statsBar = document.getElementById('stats-bar');
  statsBar.innerHTML = `
    <span class="stat-item stat-same">相同: ${stats.same}</span>
    <span class="stat-item stat-add">新增: ${stats.added}</span>
    <span class="stat-item stat-del">删除: ${stats.deleted}</span>
    <span class="stat-item stat-mod">修改: ${stats.modified}</span>
  `;

  // 更新按钮文本
  const toggleBtn = document.getElementById('btn-toggle-full');
  if (toggleBtn) {
    toggleBtn.textContent = isFullContext ? '仅看变更' : '展开全文';
  }

  // 显示模式提示
  if (isFullContext) {
    document.getElementById('diff-status').textContent = '（全文模式）';
    document.getElementById('diff-status').style.color = 'var(--color-accent-violet)';
  } else {
    document.getElementById('diff-status').textContent = '';
  }

  renderSplitView();
}

function computeStats(lines) {
  const stats = { same: 0, added: 0, deleted: 0, modified: 0 };
  lines.forEach(l => {
    if (l.type === 'ctx') stats.same++;
    else if (l.type === 'add') stats.added++;
    else if (l.type === 'del') stats.deleted++;
  });
  stats.modified = Math.min(stats.deleted, stats.added);
  return stats;
}

function renderSplitView() {
  const paneA = document.getElementById('pane-a-body');
  const paneB = document.getElementById('pane-b-body');

  const filteredLines = filterLinesByType(diffLines, currentFilter);

  if (!filteredLines.length) {
    paneA.innerHTML = '<div class="empty-state">无内容</div>';
    paneB.innerHTML = '<div class="empty-state">无内容</div>';
    return;
  }

  // 性能优化：限制渲染行数
  const maxRenderLines = 10000;
  if (filteredLines.length > maxRenderLines) {
    paneA.innerHTML = `<div class="empty-state" style="color:var(--color-danger)">差异行数过多（${filteredLines.length} 行），超过渲染限制 ${maxRenderLines} 行<br>请使用筛选功能或对比较小的文件</div>`;
    paneB.innerHTML = paneA.innerHTML;
    return;
  }

  // 使用数组拼接代替字符串拼接，性能更好
  const rowsA = [];
  const rowsB = [];

  filteredLines.forEach(l => {
    const cls = l.type;
    const content = formatStrikethrough(escHtml(l.content || ''));

    if (l.type === 'hunk') {
      rowsA.push(`<tr class="hunk" data-idx="${l.index}"><td colspan="2">${content}</td></tr>`);
      rowsB.push(`<tr class="hunk" data-idx="${l.index}"><td colspan="2">${content}</td></tr>`);
    } else if (l.type === 'add') {
      rowsA.push(`<tr class="${cls}" data-idx="${l.index}" data-line-start="${l.index}" data-line-end="${l.index}">
        <td class="ln">${l.new_no || ''}</td>
        <td class="code">${content}</td>
      </tr>`);
      rowsB.push(`<tr class="empty-row"><td class="ln"></td><td class="code"></td></tr>`);
    } else if (l.type === 'del') {
      rowsA.push(`<tr class="empty-row"><td class="ln"></td><td class="code"></td></tr>`);
      rowsB.push(`<tr class="${cls}" data-idx="${l.index}" data-line-start="${l.index}" data-line-end="${l.index}">
        <td class="ln">${l.old_no || ''}</td>
        <td class="code">${content}</td>
      </tr>`);
    } else {
      rowsA.push(`<tr class="${cls}" data-idx="${l.index}">
        <td class="ln">${l.new_no || ''}</td>
        <td class="code">${content}</td>
      </tr>`);
      rowsB.push(`<tr class="${cls}" data-idx="${l.index}">
        <td class="ln">${l.old_no || ''}</td>
        <td class="code">${content}</td>
      </tr>`);
    }
  });

  paneA.innerHTML = `<table class="split-table"><tbody>${rowsA.join('')}</tbody></table>`;
  paneB.innerHTML = `<table class="split-table"><tbody>${rowsB.join('')}</tbody></table>`;

  bindSelectionEvents();
}

function formatStrikethrough(text) {
  // 将 [删除线:xxx] 标记转换为带样式的 HTML
  return text.replace(/\[删除线:(.*?)\]/g, '<span class="docx-strikethrough">$1</span>');
}

function filterLinesByType(lines, filter) {
  if (filter === 'all') return lines;
  if (filter === 'add') return lines.filter(l => l.type === 'add' || l.type === 'hunk');
  if (filter === 'del') return lines.filter(l => l.type === 'del' || l.type === 'hunk');
  return lines;
}

function filterLines(type) {
  currentFilter = type;
  document.getElementById('btn-only-del').style.display = type === 'del' ? 'none' : '';
  document.getElementById('btn-only-add').style.display = type === 'add' ? 'none' : '';
  document.getElementById('btn-all').style.display = type === 'all' ? 'none' : '';
  renderSplitView();
}

async function toggleFullContext() {
  if (!contentA || !contentB) return;
  if (isTogglingContext) return; // 防止重复点击

  isTogglingContext = true;
  isFullContext = !isFullContext;
  const btn = document.getElementById('btn-toggle-full');
  btn.textContent = isFullContext ? '仅看变更' : '展开全文';
  btn.disabled = true;

  try {
    const cacheKey = isFullContext ? 'full' : 'normal';

    // 检查缓存
    if (diffLinesCache[cacheKey]) {
      showLoading('正在切换视图...');
      diffLines = diffLinesCache[cacheKey];
      renderDiff();
      await loadComments();
      hideLoading();
      btn.disabled = false;
      isTogglingContext = false;
      return;
    }

    // 缓存未命中，重新计算
    showLoading('正在重新计算差异...');
    const formData = new FormData();
    formData.append('content_a', contentA);
    formData.append('content_b', contentB);
    formData.append('full_context', isFullContext.toString());

    const res = await fetch('/local-diff/recompute', {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      hideLoading();
      const data = await res.json();
      alert(data.detail || '重新计算失败');
      isFullContext = !isFullContext;
      btn.textContent = isFullContext ? '仅看变更' : '展开全文';
      return;
    }

    const data = await res.json();
    diffLines = data.lines;
    diffLinesCache[cacheKey] = diffLines; // 缓存结果

    updateLoadingText('正在渲染界面...');
    renderDiff();
    await loadComments();
    hideLoading();
  } catch (e) {
    hideLoading();
    alert('重新计算失败：' + e.message);
    isFullContext = !isFullContext;
    btn.textContent = isFullContext ? '仅看变更' : '展开全文';
  } finally {
    btn.disabled = false;
    isTogglingContext = false;
  }
}

function backToUpload() {
  // 清除URL参数
  window.history.replaceState({}, '', '/');

  document.getElementById('diff-section').style.display = 'none';
  document.getElementById('upload-section').style.display = '';

  // 清除所有状态和缓存
  fileA = null;
  fileB = null;
  currentSession = null;
  diffLines = [];
  diffLinesCache = {}; // 清除缓存
  contentA = '';
  contentB = '';
  isFullContext = false;
  isTogglingContext = false;

  document.getElementById('file-a-name').textContent = '点击或拖拽选择文件';
  document.getElementById('file-b-name').textContent = '点击或拖拽选择文件';
  document.getElementById('session-name').value = '';
  document.getElementById('file-a').value = '';
  document.getElementById('file-b').value = '';
  checkFilesReady();
  loadSessionList();
}

// ===== 文本选中 → 评论 =====

let _selectionBound = false;

function bindSelectionEvents() {
  if (_selectionBound) return;
  _selectionBound = true;
  const container = document.getElementById('split-diff-container');
  container.addEventListener('mouseup', onMouseUp);
}

function onMouseUp(e) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) {
    hideTooltip();
    return;
  }
  const selectedText = sel.toString().trim();
  if (!selectedText) { hideTooltip(); return; }

  const range = sel.getRangeAt(0);
  const startRow = range.startContainer.closest && range.startContainer.closest('tr[data-idx]')
    || range.startContainer.parentElement && range.startContainer.parentElement.closest('tr[data-idx]');
  const endRow = range.endContainer.closest && range.endContainer.closest('tr[data-idx]')
    || range.endContainer.parentElement && range.endContainer.parentElement.closest('tr[data-idx]');

  if (!startRow || !endRow) { hideTooltip(); return; }

  selection = {
    lineStart: parseInt(startRow.dataset.idx),
    lineEnd: parseInt(endRow.dataset.idx),
    selectedText
  };

  const tooltip = document.getElementById('comment-tooltip');
  tooltip.style.display = 'block';
  tooltip.style.left = (e.clientX - 40) + 'px';
  tooltip.style.top = (e.clientY - 36) + 'px';
}

function hideTooltip() {
  document.getElementById('comment-tooltip').style.display = 'none';
}

function openCommentModal() {
  hideTooltip();
  if (!selection) return;
  if (!getToken()) {
    showLoginModal(() => openCommentModal());
    return;
  }
  document.getElementById('modal-preview').textContent = selection.selectedText.slice(0, 200);
  document.getElementById('comment-input').value = '';
  document.getElementById('comment-modal').classList.add('open');
}

function closeCommentModal() {
  document.getElementById('comment-modal').classList.remove('open');
  selection = null;
}

async function submitComment() {
  const content = document.getElementById('comment-input').value.trim();
  if (!content) { alert('请输入评论内容'); return; }
  if (!selection || !currentSession) return;

  const res = await apiFetch('/local-diff/comments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      session_id: currentSession.id,
      line_start: selection.lineStart,
      line_end: selection.lineEnd,
      selected_text: selection.selectedText,
      content
    })
  });
  if (!res || !res.ok) { alert('提交失败'); return; }
  const comment = await res.json();
  closeCommentModal();
  addCommentToPanel(comment);
  markCommentedLines(comment);
}

// ===== 评论加载与渲染 =====

async function loadComments() {
  if (!currentSession) return;
  const res = await apiFetch(`/local-diff/comments?session_id=${currentSession.id}`);
  if (!res) return;
  const comments = await res.json();
  const list = document.getElementById('comment-list');
  list.innerHTML = '';
  if (!comments.length) {
    list.innerHTML = '<div class="empty-state">暂无评论</div>';
    document.getElementById('comment-count').textContent = '0';
    return;
  }
  comments.forEach(c => addCommentToPanel(c));
  comments.forEach(c => markCommentedLines(c));
}

function addCommentToPanel(comment) {
  const emptyEl = document.querySelector('#comment-list .empty-state');
  if (emptyEl) emptyEl.remove();

  const existing = document.getElementById(`comment-${comment.id}`);
  if (existing) return;

  const currentUser = getUsername();
  const isAuthor = currentUser && comment.author.username === currentUser;

  const div = document.createElement('div');
  div.className = 'comment-card' + (comment.is_resolved ? ' resolved' : '');
  div.id = `comment-${comment.id}`;
  div.dataset.lineStart = comment.line_start;
  div.dataset.lineEnd = comment.line_end;
  div.innerHTML = `
    <div class="comment-meta">
      <span class="author">${escHtml(comment.author.username)}</span>
      <span>${formatDate(comment.created_at)}</span>
      ${comment.is_resolved ? '<span class="resolve-badge" style="color:#16a34a">✓ 已解决</span>' : ''}
    </div>
    <div class="comment-quote">${escHtml(comment.selected_text.slice(0, 80))}</div>
    <div class="comment-content">${escHtml(comment.content)}</div>
    <div class="replies" id="replies-${comment.id}">
      ${(comment.replies || []).map(r => renderReply(r)).join('')}
    </div>
    <div class="reply-form">
      <input type="text" placeholder="回复..." id="reply-input-${comment.id}" onkeydown="if(event.key==='Enter')submitReply(${comment.id})">
      <button class="btn btn-secondary btn-sm" onclick="submitReply(${comment.id})">回复</button>
    </div>
    <div class="comment-actions">
      <button class="btn btn-secondary btn-sm" onclick="toggleResolve(${comment.id})">
        ${comment.is_resolved ? '重新打开' : '标记解决'}
      </button>
      ${isAuthor ? `<button class="btn btn-danger btn-sm" onclick="deleteComment(${comment.id})">删除</button>` : ''}
    </div>
  `;
  div.addEventListener('click', () => highlightLines(comment.line_start, comment.line_end, div));
  document.getElementById('comment-list').appendChild(div);

  const count = document.querySelectorAll('.comment-card').length;
  document.getElementById('comment-count').textContent = count;
}

function renderReply(r) {
  return `<div class="reply-item" data-reply-id="${r.id}"><span class="reply-author">${escHtml(r.author.username)}:</span>${escHtml(r.content)}</div>`;
}

async function submitReply(commentId) {
  if (!getToken()) {
    showLoginModal();
    return;
  }
  const input = document.getElementById(`reply-input-${commentId}`);
  const content = input.value.trim();
  if (!content) return;
  const res = await apiFetch(`/local-diff/comments/${commentId}/replies`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content })
  });
  if (!res || !res.ok) { alert('回复失败'); return; }
  const reply = await res.json();
  input.value = '';
  const repliesEl = document.getElementById(`replies-${commentId}`);
  if (repliesEl && !repliesEl.querySelector(`[data-reply-id="${reply.id}"]`)) {
    repliesEl.insertAdjacentHTML('beforeend', renderReply(reply));
  }
}

async function toggleResolve(commentId) {
  if (!getToken()) {
    showLoginModal();
    return;
  }
  const res = await apiFetch(`/local-diff/comments/${commentId}/resolve`, { method: 'PATCH' });
  if (!res || !res.ok) return;
  const data = await res.json();
  const card = document.getElementById(`comment-${commentId}`);
  if (!card) return;
  const resolved = data.is_resolved;
  card.classList.toggle('resolved', resolved);
  const meta = card.querySelector('.comment-meta');
  const existingBadge = meta.querySelector('.resolve-badge');
  if (resolved) {
    if (!existingBadge) {
      meta.insertAdjacentHTML('beforeend', '<span class="resolve-badge" style="color:#16a34a">✓ 已解决</span>');
    }
  } else {
    if (existingBadge) existingBadge.remove();
  }
  const btn = card.querySelector('.comment-actions button');
  if (btn) btn.textContent = resolved ? '重新打开' : '标记解决';
}

async function deleteComment(commentId) {
  if (!confirm('确认删除此评论？')) return;

  const res = await apiFetch(`/local-diff/comments/${commentId}`, { method: 'DELETE' });
  if (!res || !res.ok) {
    const data = await res.json();
    alert(data.detail || '删除失败');
    return;
  }

  // 移除评论卡片
  const card = document.getElementById(`comment-${commentId}`);
  if (card) {
    const lineStart = parseInt(card.dataset.lineStart);
    const lineEnd = parseInt(card.dataset.lineEnd);

    // 移除行标记
    for (let i = lineStart; i <= lineEnd; i++) {
      const rows = document.querySelectorAll(`tr[data-idx="${i}"]`);
      rows.forEach(row => {
        if (row.dataset.commentId == commentId) {
          row.classList.remove('commented');
          delete row.dataset.commentId;
        }
      });
    }

    card.remove();
  }

  // 更新计数
  const count = document.querySelectorAll('.comment-card').length;
  document.getElementById('comment-count').textContent = count;
  if (count === 0) {
    document.getElementById('comment-list').innerHTML = '<div class="empty-state">暂无评论</div>';
  }
}

// ===== 行高亮联动 =====

function markCommentedLines(comment) {
  for (let i = comment.line_start; i <= comment.line_end; i++) {
    const rows = document.querySelectorAll(`tr[data-idx="${i}"]`);
    rows.forEach(row => {
      row.classList.add('commented');
      if (!row.dataset.commentId) {
        row.dataset.commentId = comment.id;
        row.addEventListener('click', onCommentedLineClick);
      }
    });
  }
}

function onCommentedLineClick(e) {
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed) return;
  const row = e.currentTarget;
  const commentId = row.dataset.commentId;
  if (!commentId) return;
  const card = document.getElementById(`comment-${commentId}`);
  if (!card) return;
  document.querySelectorAll('.comment-card.active').forEach(c => c.classList.remove('active'));
  card.classList.add('active');
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const lineStart = parseInt(card.dataset.lineStart);
  const lineEnd = parseInt(card.dataset.lineEnd);
  document.querySelectorAll('tr.highlighted').forEach(r => r.classList.remove('highlighted'));
  for (let i = lineStart; i <= lineEnd; i++) {
    const rows = document.querySelectorAll(`tr[data-idx="${i}"]`);
    rows.forEach(r => r.classList.add('highlighted'));
  }
}

function highlightLines(lineStart, lineEnd, activeCard) {
  document.querySelectorAll('tr.highlighted').forEach(r => r.classList.remove('highlighted'));
  document.querySelectorAll('.comment-card.active').forEach(c => c.classList.remove('active'));

  for (let i = lineStart; i <= lineEnd; i++) {
    const rows = document.querySelectorAll(`tr[data-idx="${i}"]`);
    rows.forEach(row => {
      row.classList.add('highlighted');
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
  if (activeCard) activeCard.classList.add('active');
}

// ===== 工具函数 =====

async function apiFetch(url, options = {}) {
  options.headers = options.headers || {};
  const t = getToken();
  if (t) {
    options.headers['Authorization'] = 'Bearer ' + t;
  }
  const res = await fetch(url, options);
  if (res.status === 401) {
    showLoginModal();
    return null;
  }
  return res;
}

// ===== 内嵌登录弹窗 =====

let _loginCallback = null;

function showLoginModal(callback) {
  _loginCallback = callback || null;
  document.getElementById('login-modal').classList.add('open');
  document.getElementById('inline-login-username').value = '';
  document.getElementById('inline-login-error').textContent = '';
}

function closeLoginModal() {
  document.getElementById('login-modal').classList.remove('open');
  _loginCallback = null;
}

async function inlineDoLogin() {
  const username = document.getElementById('inline-login-username').value.trim();
  const errEl = document.getElementById('inline-login-error');
  errEl.textContent = '';
  errEl.style.color = '#ef4444';
  if (!username) { errEl.textContent = '请输入用户名'; return; }
  try {
    const res = await fetch('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username })
    });
    const data = await res.json();
    if (!res.ok) { errEl.textContent = data.detail || '登录失败'; return; }
    localStorage.setItem('token', data.access_token);
    localStorage.setItem('username', username);
    closeLoginModal();
    updateNav();
    if (_loginCallback) _loginCallback();
  } catch (e) {
    errEl.textContent = '网络错误，请重试';
  }
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('username');
  location.href = '/login';
}

function escHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escAttr(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('#comment-tooltip') && !e.target.closest('#split-diff-container')) {
    hideTooltip();
  }
});

// ===== WebSocket 支持 =====

let localWs = null;
let localWsIntentionalClose = false;

function initLocalWebSocket(sessionId) {
  if (!getToken()) return;

  localWsIntentionalClose = true;
  if (localWs) localWs.close();
  localWsIntentionalClose = false;

  // 生成 room_id，与后端 _room_id() 保持一致
  const raw = `local|${sessionId}`;
  const roomId = btoa(raw).replace(/[+/=]/g, '');
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${location.host}/ws/${roomId}?token=${getToken()}`;

  localWs = new WebSocket(wsUrl);

  localWs.onopen = () => {
    console.log('[WS] 已连接 room:', roomId);
    startLocalPing();
  };

  localWs.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    handleLocalWsEvent(msg);
  };

  localWs.onclose = () => {
    stopLocalPing();
    if (!localWsIntentionalClose) {
      console.log('[WS] 连接断开，5秒后重连...');
      setTimeout(() => initLocalWebSocket(sessionId), 5000);
    }
  };

  localWs.onerror = (err) => {
    console.error('[WS] 错误', err);
  };
}

function handleLocalWsEvent(msg) {
  switch (msg.event) {
    case 'online_users':
      updateLocalOnlineUsers(msg.data);
      break;
    case 'user_joined':
      addLocalOnlineUser(msg.data);
      break;
    case 'user_left':
      removeLocalOnlineUser(msg.data);
      break;
    case 'new_comment':
      if (!document.getElementById(`comment-${msg.data.id}`)) {
        addCommentToPanel(msg.data);
        markCommentedLines(msg.data);
      }
      break;
    case 'new_reply':
      const repliesEl = document.getElementById(`replies-${msg.data.comment_id}`);
      if (repliesEl && !repliesEl.querySelector(`[data-reply-id="${msg.data.reply.id}"]`)) {
        repliesEl.insertAdjacentHTML('beforeend', renderReply(msg.data.reply));
      }
      break;
    case 'comment_deleted':
      // 其他用户删除评论时，本地也移除
      const commentId = msg.data.comment_id;
      const card = document.getElementById(`comment-${commentId}`);
      if (card) {
        const lineStart = parseInt(card.dataset.lineStart);
        const lineEnd = parseInt(card.dataset.lineEnd);
        for (let i = lineStart; i <= lineEnd; i++) {
          const rows = document.querySelectorAll(`tr[data-idx="${i}"]`);
          rows.forEach(row => {
            if (row.dataset.commentId == commentId) {
              row.classList.remove('commented');
              delete row.dataset.commentId;
            }
          });
        }
        card.remove();
        const count = document.querySelectorAll('.comment-card').length;
        document.getElementById('comment-count').textContent = count;
        if (count === 0) {
          document.getElementById('comment-list').innerHTML = '<div class="empty-state">暂无评论</div>';
        }
      }
      break;
    case 'pong':
      break;
  }
}

let localOnlineUsers = [];

function updateLocalOnlineUsers(users) {
  localOnlineUsers = users;
  renderLocalOnlineUsers();
}

function addLocalOnlineUser(user) {
  if (!localOnlineUsers.find(u => u.user_id === user.user_id)) {
    localOnlineUsers.push(user);
    renderLocalOnlineUsers();
  }
}

function removeLocalOnlineUser(user) {
  localOnlineUsers = localOnlineUsers.filter(u => u.user_id !== user.user_id);
  renderLocalOnlineUsers();
}

function renderLocalOnlineUsers() {
  const el = document.getElementById('online-list');
  if (!el) return;
  el.textContent = localOnlineUsers.map(u => u.username).join('、') || '-';
}

let localPingTimer = null;

function startLocalPing() {
  localPingTimer = setInterval(() => {
    if (localWs && localWs.readyState === WebSocket.OPEN) {
      localWs.send(JSON.stringify({ event: 'ping' }));
    }
  }, 30000);
}

function stopLocalPing() {
  if (localPingTimer) { clearInterval(localPingTimer); localPingTimer = null; }
}

function formatSessionDate(iso) {
  if (!iso) return '';
  // 数据库存储的是 UTC 时间，JavaScript Date 会自动转换为本地时间
  const date = new Date(iso + 'Z'); // 添加 'Z' 确保被识别为 UTC
  const now = new Date();
  const diff = now - date;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  if (hours < 24) return `${hours}小时前`;
  if (days < 7) return `${days}天前`;
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

