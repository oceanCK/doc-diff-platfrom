// 加载进度条工具函数

function showLoading(message = '加载中...') {
  // 移除已存在的加载层
  hideLoading();

  const overlay = document.createElement('div');
  overlay.id = 'loading-overlay';
  overlay.className = 'loading-overlay';
  overlay.innerHTML = `
    <div class="loading-box">
      <div class="loading-spinner"></div>
      <div class="loading-text">${message}</div>
    </div>
  `;
  document.body.appendChild(overlay);
}

function hideLoading() {
  const overlay = document.getElementById('loading-overlay');
  if (overlay) {
    overlay.remove();
  }
}

function updateLoadingText(message) {
  const textEl = document.querySelector('.loading-text');
  if (textEl) {
    textEl.textContent = message;
  }
}
