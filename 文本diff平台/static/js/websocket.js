// websocket.js - WebSocket 客户端，实时事件处理

let ws = null;
let wsIntentionalClose = false;

function initWebSocket(filePath, r1, r2) {
  // 未登录则不连接 WebSocket
  if (!localStorage.getItem('token')) return;

  wsIntentionalClose = true;
  if (ws) ws.close();
  wsIntentionalClose = false;

  // room_id 与后端 _room_id() 保持一致：base64(filePath|r1|r2) 去掉 +/=
  const raw = filePath + '|' + r1 + '|' + r2;
  const roomId = btoa(unescape(encodeURIComponent(raw))).replace(/[+/=]/g, '');
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${location.host}/ws/${roomId}?token=${localStorage.getItem('token')}`;

  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    console.log('[WS] 已连接 room:', roomId);
    startPing();
  };

  ws.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    handleWsEvent(msg);
  };

  ws.onclose = () => {
    stopPing();
    if (!wsIntentionalClose) {
      console.log('[WS] 连接断开，5秒后重连...');
      setTimeout(() => initWebSocket(filePath, r1, r2), 5000);
    }
  };

  ws.onerror = (err) => {
    console.error('[WS] 错误', err);
  };
}

function handleWsEvent(msg) {
  switch (msg.event) {
    case 'online_users':
      updateOnlineUsers(msg.data);
      break;
    case 'user_joined':
      addOnlineUser(msg.data);
      break;
    case 'user_left':
      removeOnlineUser(msg.data);
      break;
    case 'new_comment':
      // 其他用户新增的评论实时推送
      if (!document.getElementById(`comment-${msg.data.id}`)) {
        addCommentToPanel(msg.data);
        markCommentedLines(msg.data);
      }
      break;
    case 'new_reply':
      // 其他用户的回复实时推送（去重）
      const repliesEl = document.getElementById(`replies-${msg.data.comment_id}`);
      if (repliesEl && !repliesEl.querySelector(`[data-reply-id="${msg.data.reply.id}"]`)) {
        repliesEl.insertAdjacentHTML('beforeend', renderReply(msg.data.reply));
      }
      break;
    case 'pong':
      break;
  }
}

// ── 在线用户 ──────────────────────────────────────────────
let onlineUsers = [];

function updateOnlineUsers(users) {
  onlineUsers = users;
  renderOnlineUsers();
}

function addOnlineUser(user) {
  if (!onlineUsers.find(u => u.user_id === user.user_id)) {
    onlineUsers.push(user);
    renderOnlineUsers();
  }
}

function removeOnlineUser(user) {
  onlineUsers = onlineUsers.filter(u => u.user_id !== user.user_id);
  renderOnlineUsers();
}

function renderOnlineUsers() {
  const el = document.getElementById('online-list');
  if (!el) return;
  el.textContent = onlineUsers.map(u => u.username).join('、') || '-';
}

// ── 心跳 ─────────────────────────────────────────────────
let pingTimer = null;

function startPing() {
  pingTimer = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ event: 'ping' }));
    }
  }, 30000);
}

function stopPing() {
  if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
}
