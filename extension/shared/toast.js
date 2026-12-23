(function (root) {
  'use strict';

  const GDM = (root.GDM = root.GDM || {});

  const HOST_ID = 'gdm-toast-host';
  let hideTimer = null;

  function ensureToastContainer() {
    if (typeof document === 'undefined' || !document.documentElement) return null;

    let host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.style.position = 'fixed';
      host.style.top = '50%';
      host.style.left = '50%';
      host.style.transform = 'translate(-50%, -50%)';
      host.style.zIndex = '2147483647';
      host.style.pointerEvents = 'none';
      document.documentElement.appendChild(host);
    }

    let shadow = host.shadowRoot;
    if (!shadow && typeof host.attachShadow === 'function') {
      shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `
        .gdm-toast {
          pointer-events: auto;
          display: flex;
          align-items: flex-start;
          gap: 12px;
          min-width: 280px;
          max-width: 420px;
          padding: 14px 18px;
          border-radius: 14px;
          background: rgba(24, 26, 32, 0.96);
          color: #f3f4f6;
          border: 1px solid rgba(255, 255, 255, 0.16);
          box-shadow: 0 18px 44px rgba(0, 0, 0, 0.42);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
          font-size: 14px;
          line-height: 1.5;
          backdrop-filter: blur(10px);
          opacity: 0;
          transform: scale(0.96);
          transition: opacity 160ms ease, transform 160ms ease;
        }
        .gdm-toast.visible {
          opacity: 1;
          transform: scale(1);
        }
        .gdm-dot {
          flex: 0 0 auto;
          width: 8px;
          height: 8px;
          margin-top: 5px;
          border-radius: 999px;
          background: #f59e0b;
        }
        .gdm-toast[data-type="error"] .gdm-dot {
          background: #ef4444;
        }
        .gdm-toast[data-type="info"] .gdm-dot {
          background: #3b82f6;
        }
        .gdm-body {
          flex: 1 1 auto;
          word-break: break-word;
        }
        .gdm-title {
          font-weight: 600;
          font-size: 12px;
          color: #9ca3af;
          margin-bottom: 2px;
        }
        .gdm-msg {
          color: #f9fafb;
        }
        .gdm-close {
          flex: 0 0 auto;
          border: none;
          background: transparent;
          color: #9ca3af;
          cursor: pointer;
          font-size: 16px;
          line-height: 1;
          padding: 0 2px;
        }
        .gdm-close:hover {
          color: #ffffff;
        }
      `;
      shadow.appendChild(style);
    }

    return shadow || host;
  }

  function dismissToast() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    if (typeof document === 'undefined') return;
    const host = document.getElementById(HOST_ID);
    if (!host) return;
    const container = host.shadowRoot || host;
    const existing = container.querySelector('.gdm-toast');
    if (existing) existing.remove();
  }

  function showToast(message, options) {
    const opts = options || {};
    const type = opts.type || 'warning';
    const lang = opts.language || 'auto';
    const i18n = GDM.i18n;
    const title = opts.title || (i18n ? i18n.t('toastTitle', null, lang) : 'Default Model Switcher');
    const closeLabel = i18n ? i18n.t('toastCloseAria', null, lang) : 'Close';
    const durationMs = typeof opts.durationMs === 'number' ? opts.durationMs : 7500;

    const container = ensureToastContainer();
    if (!container) return;

    dismissToast();

    const toastEl = document.createElement('div');
    toastEl.className = 'gdm-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    toastEl.setAttribute('data-type', type);

    const dotEl = document.createElement('span');
    dotEl.className = 'gdm-dot';

    const bodyEl = document.createElement('div');
    bodyEl.className = 'gdm-body';

    const titleEl = document.createElement('div');
    titleEl.className = 'gdm-title';
    titleEl.textContent = title;

    const msgEl = document.createElement('div');
    msgEl.className = 'gdm-msg';
    msgEl.textContent = String(message || '');

    bodyEl.appendChild(titleEl);
    bodyEl.appendChild(msgEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gdm-close';
    closeBtn.setAttribute('aria-label', closeLabel);
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', dismissToast);

    toastEl.appendChild(dotEl);
    toastEl.appendChild(bodyEl);
    toastEl.appendChild(closeBtn);
    container.appendChild(toastEl);

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => toastEl.classList.add('visible'));
    } else {
      toastEl.classList.add('visible');
    }

    // 鼠标悬停时暂停自动消失，避免提示一闪而过来不及阅读
    const startHideTimer = (delay) => {
      if (hideTimer) clearTimeout(hideTimer);
      if (delay <= 0) return;
      hideTimer = setTimeout(() => {
        toastEl.classList.remove('visible');
        setTimeout(() => {
          if (toastEl.parentNode) toastEl.remove();
        }, 180);
      }, delay);
    };

    if (durationMs > 0) {
      startHideTimer(durationMs);
      toastEl.addEventListener('mouseenter', () => {
        if (hideTimer) {
          clearTimeout(hideTimer);
          hideTimer = null;
        }
      });
      toastEl.addEventListener('mouseleave', () => {
        startHideTimer(2500);
      });
    }
  }

  const api = {
    showToast,
    dismissToast,
  };

  GDM.toast = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
