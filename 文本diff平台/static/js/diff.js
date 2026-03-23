// diff.js - diff渲染、文本选中、评论锚定

// 动态获取token（不缓存为const，确保登录后能拿到最新值）
function getToken() { return localStorage.getItem('token'); }
function getUsername() { return localStorage.getItem('username'); }
// 不强制跳转登录，允许匿名浏览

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

const filePath = decodeURIComponent(window.INIT_PATH);
let currentR1 = window.INIT_R1;
let currentR2 = window.INIT_R2;
let diffLines = [];
let selection = null; // {lineStart, lineEnd, selectedText}
let isFullContext = false;

document.getElementById('file-label').textContent = filePath || '未选择文件';
document.getElementById('r1-input').value = currentR1;
document.getElementById('r2-input').value = currentR2;

// 初始化
window.addEventListener('DOMContentLoaded', async () => {
  if (filePath) {
    await loadLog();
    if (currentR1 && currentR2) await loadDiff();
  }
});

// ── SVN Log ──────────────────────────────────────────────
async function loadLog() {
  const res = await apiFetch(`/files/log?path=${encodeURIComponent(filePath)}`);
  if (!res) return;
  const logs = await res.json();
  const el = document.getElementById('log-list');
  if (!logs.length) { el.innerHTML = '<div class="empty-state">无提交记录</div>'; return; }
  el.innerHTML = logs.map(l => `
    <div class="log-item" onclick="selectRevision('${l.revision}')" data-rev="${l.revision}">
      <div><span class="rev">r${l.revision}</span> <span class="author">${l.author}</span></div>
      <div class="date">${l.date.split('(')[0].trim()}</div>
      <div class="msg" title="${escHtml(l.message)}">${escHtml(l.message) || '(无提交信息)'}</div>
    </div>
  `).join('');
}

let logSelectCount = 0;
let _selectedR1Rev = null;
let _selectedR2Rev = null;

function selectRevision(rev) {
  logSelectCount++;
  if (logSelectCount % 2 === 1) {
    _selectedR1Rev = rev;
    document.getElementById('r1-input').value = rev;
  } else {
    _selectedR2Rev = rev;
    document.getElementById('r2-input').value = rev;
  }
  document.querySelectorAll('.log-item').forEach(el => {
    const r = el.dataset.rev;
    el.classList.toggle('selected', r === _selectedR1Rev || r === _selectedR2Rev);
  });
}

// ── Diff 加载 ─────────────────────────────────────────────
async function loadDiff() {
  currentR1 = document.getElementById('r1-input').value.trim();
  currentR2 = document.getElementById('r2-input').value.trim();
  if (!currentR1 || !currentR2) { alert('请输入两个版本号'); return; }

  document.getElementById('diff-status').textContent = '加载中...';
  const fullParam = isFullContext ? '&full=true' : '';
  const res = await apiFetch(`/files/diff?path=${encodeURIComponent(filePath)}&r1=${currentR1}&r2=${currentR2}${fullParam}`);
  if (!res) return;
  const data = await res.json();
  diffLines = data.lines || [];
  const isXlsx = data.file_type === 'xlsx';
  renderDiff(diffLines, isXlsx);
  const typeLabel = isXlsx ? '（Excel）' : '';
  document.getElementById('diff-status').textContent = `r${currentR1} → r${currentR2}，共 ${diffLines.length} 行 ${typeLabel}`;
  // 显示展开/收起按钮（xlsx 不需要）
  const toggleBtn = document.getElementById('toggle-full-btn');
  if (isXlsx) {
    toggleBtn.style.display = 'none';
  } else {
    toggleBtn.style.display = '';
    toggleBtn.textContent = isFullContext ? '仅看变更' : '展开全文';
  }

  // 加载评论
  await loadComments();
  // 初始化 WebSocket
  initWebSocket(filePath, currentR1, currentR2);
}

function toggleFullContext() {
  isFullContext = !isFullContext;
  loadDiff();
}

function renderDiff(lines, isXlsx) {
  if (!lines.length) {
    document.getElementById('diff-panel').innerHTML = '<div class="empty-state">两个版本内容相同，无差异</div>';
    return;
  }
  let rows;
  if (isXlsx) {
    rows = lines.map(l => {
      const cls = l.type;
      const sign = l.type === 'add' ? '+' : l.type === 'del' ? '-' : l.type === 'hunk' ? '' : ' ';
      const oldLn = l.old_no != null ? l.old_no : '';
      const newLn = l.new_no != null ? l.new_no : '';
      if (l.type === 'sheet_header') {
        const statusMap = { modified: '已修改', added: '新增', removed: '已删除', unchanged: '无变更' };
        const statusCls = l.sheet_status || 'unchanged';
        const statusLabel = statusMap[statusCls] || '';
        return `<tr class="sheet-header sheet-${statusCls}" data-idx="${l.index}">
          <td colspan="4"><strong>📄 ${escHtml(l.content)}</strong> <span class="sheet-status-badge">${statusLabel}</span></td>
        </tr>`;
      }
      if (l.type === 'hunk') {
        return `<tr class="hunk" data-idx="${l.index}"><td colspan="4">${escHtml(l.content)}</td></tr>`;
      }
      // xlsx 内容以 tab 分隔，渲染成表格风格
      const content = l.content || '';
      const cells = content.split('\t');
      const displayContent = cells.map(c => `<span class="xlsx-cell">${escHtml(c)}</span>`).join('');
      return `<tr class="${cls}" data-idx="${l.index}" data-line-start="${l.index}" data-line-end="${l.index}">
        <td class="ln">${oldLn}</td>
        <td class="ln">${newLn}</td>
        <td class="sign">${sign}</td>
        <td class="code xlsx-row">${displayContent}</td>
      </tr>`;
    }).join('');
  } else {
    rows = lines.map(l => {
      const cls = l.type;
      const sign = l.type === 'add' ? '+' : l.type === 'del' ? '-' : l.type === 'hunk' ? '' : ' ';
      const oldLn = l.old_no != null ? l.old_no : '';
      const newLn = l.new_no != null ? l.new_no : '';
      if (l.type === 'hunk') {
        return `<tr class="hunk" data-idx="${l.index}"><td colspan="4">${escHtml(l.content)}</td></tr>`;
      }
      return `<tr class="${cls}" data-idx="${l.index}" data-line-start="${l.index}" data-line-end="${l.index}">
        <td class="ln">${oldLn}</td>
        <td class="ln">${newLn}</td>
        <td class="sign">${sign}</td>
        <td class="code">${escHtml(l.content)}</td>
      </tr>`;
    }).join('');
  }
  document.getElementById('diff-panel').innerHTML = `<table class="diff-table"><tbody>${rows}</tbody></table>`;
  bindSelectionEvents();
}

// ── 文本选中 → 评论 ───────────────────────────────────────
let _selectionBound = false;
function bindSelectionEvents() {
  if (_selectionBound) return;
  _selectionBound = true;
  const panel = document.getElementById('diff-panel');
  panel.addEventListener('mouseup', onMouseUp);
}

function onMouseUp(e) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) {
    hideTooltip();
    return;
  }
  const selectedText = sel.toString().trim();
  if (!selectedText) { hideTooltip(); return; }

  // 找到选中范围覆盖的行
  const range = sel.getRangeAt(0);
  const startRow = range.startContainer.closest && range.startContainer.closest('tr[data-idx]')
    || range.startContainer.parentElement && range.startContainer.parentElement.closest('tr[data-idx]');
  const endRow = range.endContainer.closest && range.endContainer.closest('tr[data-idx]')
    || range.endContainer.parentElement && range.endContainer.parentElement.closest('tr[data-idx]');

  if (!startRow || !endRow) { hideTooltip(); return; }

  selection = {
    lineStart: parseInt(startRow.dataset.idx),
    lineEnd: parseInt(endRow.dataset.idx),
    selectedText,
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
  // 检查登录状态，未登录则弹出登录框，登录成功后自动打开评论框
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
  if (!selection) return;

  const res = await apiFetch('/comments/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      file_path: filePath,
      r1: currentR1,
      r2: currentR2,
      line_start: selection.lineStart,
      line_end: selection.lineEnd,
      selected_text: selection.selectedText,
      content,
    })
  });
  if (!res || !res.ok) { alert('提交失败'); return; }
  const comment = await res.json();
  closeCommentModal();
  addCommentToPanel(comment);
  markCommentedLines(comment);
  // WS 广播由服务端在 REST 响应后触发（此处由 websocket.js 接收广播）
}

// ── 评论加载与渲染 ────────────────────────────────────────
async function loadComments() {
  const res = await apiFetch(`/comments/?file_path=${encodeURIComponent(filePath)}&r1=${currentR1}&r2=${currentR2}`);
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
  // 移除空状态
  const emptyEl = document.querySelector('#comment-list .empty-state');
  if (emptyEl) emptyEl.remove();

  const existing = document.getElementById(`comment-${comment.id}`);
  if (existing) return; // 已存在则跳过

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
    </div>
  `;
  div.addEventListener('click', () => highlightLines(comment.line_start, comment.line_end, div));
  document.getElementById('comment-list').appendChild(div);

  // 更新计数
  const count = document.querySelectorAll('.comment-card').length;
  document.getElementById('comment-count').textContent = count;
}

function renderReply(r) {
  return `<div class="reply-item" data-reply-id="${r.id}"><span class="reply-author">${escHtml(r.author.username)}:</span>${escHtml(r.content)}</div>`;
}

async function submitReply(commentId) {
  // 检查登录状态，未登录则弹出登录框
  if (!getToken()) {
    showLoginModal();
    return;
  }
  const input = document.getElementById(`reply-input-${commentId}`);
  const content = input.value.trim();
  if (!content) return;
  const res = await apiFetch(`/comments/${commentId}/replies`, {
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
  // 检查登录状态
  if (!getToken()) {
    showLoginModal();
    return;
  }
  const res = await apiFetch(`/comments/${commentId}/resolve`, { method: 'PATCH' });
  if (!res || !res.ok) return;
  const data = await res.json();
  const card = document.getElementById(`comment-${commentId}`);
  if (!card) return;
  const resolved = data.is_resolved;
  // 更新卡片 class
  card.classList.toggle('resolved', resolved);
  // 更新 meta 区域的 ✓ 已解决 标签
  const meta = card.querySelector('.comment-meta');
  const existingBadge = meta.querySelector('.resolve-badge');
  if (resolved) {
    if (!existingBadge) {
      meta.insertAdjacentHTML('beforeend', '<span class="resolve-badge" style="color:#16a34a">✓ 已解决</span>');
    }
  } else {
    if (existingBadge) existingBadge.remove();
  }
  // 更新按钮文字
  const btn = card.querySelector('.comment-actions button');
  if (btn) btn.textContent = resolved ? '重新打开' : '标记解决';
}

// ── 行高亮联动 ────────────────────────────────────────────
function markCommentedLines(comment) {
  for (let i = comment.line_start; i <= comment.line_end; i++) {
    const row = document.querySelector(`tr[data-idx="${i}"]`);
    if (!row) continue;
    row.classList.add('commented');
    // 记录关联的评论ID（一行可能关联多条评论，存第一条用于点击定位）
    if (!row.dataset.commentId) {
      row.dataset.commentId = comment.id;
      row.addEventListener('click', onCommentedLineClick);
    }
  }
}

function onCommentedLineClick(e) {
  // 如果正在拖选文本则不触发
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed) return;
  const row = e.currentTarget;
  const commentId = row.dataset.commentId;
  if (!commentId) return;
  const card = document.getElementById(`comment-${commentId}`);
  if (!card) return;
  // 高亮评论卡片并滚动到评论
  document.querySelectorAll('.comment-card.active').forEach(c => c.classList.remove('active'));
  card.classList.add('active');
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  // 同时高亮该评论关联的所有行
  const lineStart = parseInt(card.dataset.lineStart);
  const lineEnd = parseInt(card.dataset.lineEnd);
  document.querySelectorAll('tr.highlighted').forEach(r => r.classList.remove('highlighted'));
  for (let i = lineStart; i <= lineEnd; i++) {
    const r = document.querySelector(`tr[data-idx="${i}"]`);
    if (r) r.classList.add('highlighted');
  }
}

function highlightLines(lineStart, lineEnd, activeCard) {
  // 清除之前高亮
  document.querySelectorAll('tr.highlighted').forEach(r => r.classList.remove('highlighted'));
  document.querySelectorAll('.comment-card.active').forEach(c => c.classList.remove('active'));

  for (let i = lineStart; i <= lineEnd; i++) {
    const row = document.querySelector(`tr[data-idx="${i}"]`);
    if (row) {
      row.classList.add('highlighted');
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  if (activeCard) activeCard.classList.add('active');
}

// ── 工具函数 ──────────────────────────────────────────────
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

// 检查是否已登录，未登录则弹出内嵌登录框
function requireLogin() {
  if (!getToken()) {
    showLoginModal();
    return false;
  }
  return true;
}

// ── 内嵌登录弹窗 ──────────────────────────────────────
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

// 退出登录
function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('username');
  location.href = '/login';
}

function escHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// 点击空白处隐藏 tooltip
document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('#comment-tooltip') && !e.target.closest('#diff-panel')) {
    hideTooltip();
  }
});
