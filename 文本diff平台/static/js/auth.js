// auth.js - 简化登录逻辑（仅用户名）

async function doLogin() {
  const username = document.getElementById('login-username').value.trim();
  const errEl = document.getElementById('login-error');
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
    // 如果有保存的返回地址，跳回去；否则去首页
    const returnUrl = localStorage.getItem('returnUrl');
    localStorage.removeItem('returnUrl');
    location.href = returnUrl || '/';
  } catch (e) {
    errEl.textContent = '网络错误，请重试';
  }
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('username');
  location.href = '/login';
}

// 页面加载时设置导航栏用户名（如果有）
document.addEventListener('DOMContentLoaded', () => {
  const navUser = document.getElementById('nav-user');
  if (navUser) navUser.textContent = localStorage.getItem('username') || '';
});
