// ==UserScript==
// @name         ChatGPT Markdown Exporter
// @namespace    https://github.com/spiridiant/chatgpt-md-exporter
// @version      1.1.0
// @description  One-click export of any ChatGPT conversation (/c/...) or share link (/share/...) to Markdown using ChatGPT's backend JSON.
// @author       Eli Gu
// @license      MIT
// @homepageURL  https://github.com/spiridiant/chatgpt-md-exporter
// @supportURL   https://github.com/spiridiant/chatgpt-md-exporter/issues
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @icon         data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="%230d9488"/><path d="M32 16v22m0 0l-9-9m9 9l9-9M18 46h28" fill="none" stroke="%23ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>
// @grant        GM_download
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  const BUTTON_ID = '__chatgpt_md_exporter_btn__';
  const TOAST_ID = '__chatgpt_md_exporter_toast__';
  const SETTING_FLOATING_BUTTON = 'showFloatingButton';
  const SETTING_INCLUDE_COMMENTARY = 'includeCommentary';
  const SETTING_INCLUDE_TIMESTAMPS = 'includeTimestamps';

  let isExporting = false;
  let lastCheckedPath = '';
  let menuCommandIds = [];

  function getSetting(key, defaultValue) {
    try {
      if (typeof GM_getValue === 'function') {
        return GM_getValue(key, defaultValue);
      }
    } catch {
      // Fallback to default if storage API is unavailable.
    }
    return defaultValue;
  }

  function setSetting(key, value) {
    try {
      if (typeof GM_setValue === 'function') {
        GM_setValue(key, value);
      }
    } catch {
      // Ignore storage errors.
    }
  }

  function getConversationTarget(pathname) {
    const shareMatch = pathname.match(/\/share\/(?:e\/)?([a-f0-9-]+)/i);
    if (shareMatch) {
      return {
        type: 'share',
        id: shareMatch[1],
        endpoint: `/backend-api/share/${shareMatch[1]}`,
      };
    }

    const convMatch = pathname.match(/\/c\/([a-f0-9-]+)/i);
    if (convMatch) {
      return {
        type: 'conversation',
        id: convMatch[1],
        endpoint: `/backend-api/conversation/${convMatch[1]}`,
      };
    }

    return null;
  }

  function showToast(message, isError = false) {
    if (!document.body) return;

    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      Object.assign(el.style, {
        position: 'fixed',
        right: '18px',
        zIndex: '2147483647',
        padding: '10px 14px',
        borderRadius: '8px',
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        fontSize: '13px',
        fontWeight: '500',
        color: '#ffffff',
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)',
        maxWidth: '380px',
        lineHeight: '1.35',
        transition: 'opacity 0.25s ease',
        pointerEvents: 'none',
      });
      document.body.appendChild(el);
    }

    const hasFloatingBtn = Boolean(document.getElementById(BUTTON_ID));
    el.style.bottom = hasFloatingBtn ? '62px' : '18px';
    el.style.background = isError ? '#b91c1c' : '#111827';
    el.style.border = isError ? '1px solid #ef4444' : '1px solid #374151';
    el.style.opacity = '1';
    el.textContent = message;

    clearTimeout(el.__hideTimer);
    el.__hideTimer = setTimeout(() => {
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 300);
    }, isError ? 5000 : 3500);
  }

  function extractNodes(data) {
    if (Array.isArray(data.linear_conversation)) {
      return data.linear_conversation;
    }

    const nodes = [];
    if (data.mapping && typeof data.mapping === 'object') {
      let cur = data.current_node;
      if (!cur || !data.mapping[cur]) {
        const entries = Object.values(data.mapping);
        const leaves = entries.filter((n) => !n.children || n.children.length === 0);
        leaves.sort(
          (a, b) => (b.message?.create_time || 0) - (a.message?.create_time || 0)
        );
        cur = leaves[0]?.id;
      }

      const seen = new Set();
      while (cur && data.mapping[cur] && !seen.has(cur)) {
        seen.add(cur);
        nodes.push(data.mapping[cur]);
        cur = data.mapping[cur].parent;
      }
      nodes.reverse();
    }
    return nodes;
  }

  function formatLocalTimestamp(epochSeconds) {
    if (
      typeof epochSeconds !== 'number' ||
      !Number.isFinite(epochSeconds) ||
      epochSeconds <= 0
    ) {
      return null;
    }
    const d = new Date(epochSeconds * 1000);
    if (Number.isNaN(d.getTime())) return null;
    const pad = (n) => String(n).padStart(2, '0');
    return (
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
      `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    );
  }

  function buildMarkdown(data, { includeCommentary, includeTimestamps }) {
    const nodes = extractNodes(data);
    const title = (data.title || 'ChatGPT Conversation').trim();
    const md = [`# ${title}`, '', `- **URL:** ${location.href}`];

    if (includeTimestamps) {
      const created = formatLocalTimestamp(data.create_time);
      const updated = formatLocalTimestamp(data.update_time);
      if (created) md.push(`- **Created:** ${created}`);
      if (updated) md.push(`- **Updated:** ${updated}`);
    }

    md.push(`- **Exported:** ${formatLocalTimestamp(Date.now() / 1000)}`, '');

    let count = 0;
    for (const node of nodes) {
      const msg = node?.message;
      if (!msg) continue;

      const role = msg.author?.role;
      const meta = msg.metadata || {};
      if (meta.is_visually_hidden_from_conversation) continue;

      const allowedChannel =
        !msg.channel ||
        msg.channel === 'final' ||
        (includeCommentary && msg.channel === 'commentary');

      const isVisible =
        role === 'user' ||
        (role === 'assistant' &&
          allowedChannel &&
          (!msg.recipient || msg.recipient === 'all'));
      if (!isVisible) continue;

      const content = msg.content || {};
      let rawText = '';
      if (Array.isArray(content.parts)) {
        rawText = content.parts
          .map((part) => {
            if (typeof part === 'string') return part;
            if (part && typeof part.text === 'string') return part.text;
            if (part && part.content_type) return `[${part.content_type}]`;
            return '';
          })
          .join('\n');
      } else if (typeof content.text === 'string') {
        rawText = content.text;
      }

      // Strip ChatGPT private-use citation sentinel characters.
      const text = rawText.replace(/[\uE200-\uE2FF]+/g, '').trim();
      const attachments = Array.isArray(meta.attachments) ? meta.attachments : [];
      if (!text && !attachments.length) continue;

      count++;
      const label = role === 'user' ? 'User' : 'Assistant';
      md.push('---', '', `## ${String(count).padStart(3, '0')} — ${label}`);
      const msgTime = includeTimestamps
        ? formatLocalTimestamp(msg.create_time)
        : null;
      if (msgTime) {
        md.push(`*${msgTime}*`);
      }
      md.push('');
      if (text) md.push(text, '');
      for (const att of attachments) {
        md.push(
          `> Attachment: ${att.name || 'unnamed'} (${att.mime_type || 'unknown'})`,
          ''
        );
      }
    }

    const safeName =
      title
        .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '')
        .replace(/\s+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 80) || 'chatgpt_export';

    return {
      count,
      filename: `${safeName}.md`,
      content: md.join('\n'),
    };
  }

  function downloadViaAnchor(blobUrl, filename) {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function downloadMarkdown(filename, content) {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const scheduleRevoke = (delayMs = 30000) => {
      setTimeout(() => URL.revokeObjectURL(blobUrl), delayMs);
    };

    if (typeof GM_download !== 'function') {
      downloadViaAnchor(blobUrl, filename);
      scheduleRevoke();
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (useFallback, reason) => {
        if (settled) return;
        settled = true;
        if (useFallback) {
          console.warn(
            '[ChatGPT MD Exporter] GM_download fallback triggered:',
            reason
          );
          downloadViaAnchor(blobUrl, filename);
        }
        scheduleRevoke();
        resolve();
      };

      try {
        GM_download({
          url: blobUrl,
          name: filename,
          saveAs: false,
          onload: () => finish(false),
          onerror: (err) => finish(true, err?.error || err),
          ontimeout: () => finish(true, 'timeout'),
        });
      } catch (err) {
        finish(true, err);
      }
    });
  }

  function setButtonState(state) {
    const btn = document.getElementById(BUTTON_ID);
    if (!btn) return;

    const labelEl = btn.querySelector('[data-role="label"]');
    if (state === 'loading') {
      btn.disabled = true;
      btn.style.opacity = '0.8';
      btn.style.background = '#1e3a8a';
      btn.style.borderColor = '#3b82f6';
      if (labelEl) labelEl.textContent = 'Exporting...';
    } else if (state === 'success') {
      btn.disabled = false;
      btn.style.opacity = '1';
      btn.style.background = '#14532d';
      btn.style.borderColor = '#22c55e';
      if (labelEl) labelEl.textContent = 'Exported!';
      setTimeout(() => setButtonState('idle'), 2200);
    } else if (state === 'error') {
      btn.disabled = false;
      btn.style.opacity = '1';
      btn.style.background = '#7f1d1d';
      btn.style.borderColor = '#ef4444';
      if (labelEl) labelEl.textContent = 'Failed';
      setTimeout(() => setButtonState('idle'), 2600);
    } else {
      btn.disabled = false;
      btn.style.opacity = '0.92';
      btn.style.background = '#111827';
      btn.style.borderColor = '#374151';
      if (labelEl) labelEl.textContent = 'Export MD';
    }
  }

  async function exportCurrentConversation() {
    if (isExporting) return;

    const target = getConversationTarget(location.pathname);
    if (!target) {
      showToast(
        'Open a ChatGPT chat (/c/...) or share link (/share/...) first.',
        true
      );
      return;
    }

    isExporting = true;
    setButtonState('loading');
    showToast('Fetching conversation from ChatGPT...');

    try {
      const headers = { 'Content-Type': 'application/json' };
      try {
        const sessRes = await fetch('/api/auth/session', {
          credentials: 'include',
        });
        if (sessRes.ok) {
          const sess = await sessRes.json();
          if (sess?.accessToken) {
            headers.Authorization = `Bearer ${sess.accessToken}`;
          }
        }
      } catch {
        // Public /share/ links can be fetched without a logged-in session token.
      }

      const res = await fetch(target.endpoint, {
        headers,
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error(`Backend fetch failed: HTTP ${res.status} ${res.statusText}`);
      }

      const data = await res.json();
      const includeCommentary = Boolean(
        getSetting(SETTING_INCLUDE_COMMENTARY, false)
      );
      const includeTimestamps = Boolean(
        getSetting(SETTING_INCLUDE_TIMESTAMPS, true)
      );
      const { count, filename, content } = buildMarkdown(data, {
        includeCommentary,
        includeTimestamps,
      });

      if (count === 0) {
        throw new Error('No visible messages found in backend response.');
      }

      await downloadMarkdown(filename, content);
      console.log(
        `[ChatGPT MD Exporter] Exported ${count} turns (${content.length} chars) -> ${filename}`
      );
      showToast(`Downloaded ${count} turns -> ${filename}`);
      setButtonState('success');
    } catch (err) {
      const msg = err?.message || String(err);
      console.error('[ChatGPT MD Exporter]', err);
      showToast(`Export failed: ${msg}`, true);
      setButtonState('error');
    } finally {
      isExporting = false;
    }
  }

  function createFloatingButton() {
    const btn = document.createElement('button');
    btn.id = BUTTON_ID;
    btn.type = 'button';
    btn.title = 'Export this ChatGPT conversation to Markdown';

    Object.assign(btn.style, {
      position: 'fixed',
      bottom: '18px',
      right: '18px',
      zIndex: '2147483646',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      padding: '7px 12px',
      borderRadius: '9999px',
      border: '1px solid #374151',
      background: '#111827',
      color: '#f9fafb',
      fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
      fontSize: '12px',
      fontWeight: '600',
      lineHeight: '1',
      cursor: 'pointer',
      boxShadow: '0 4px 14px rgba(0, 0, 0, 0.28)',
      opacity: '0.92',
      transition: 'opacity 0.15s ease, transform 0.15s ease, background 0.15s ease',
    });

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');

    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M12 4v11m0 0l-4-4m4 4l4-4M5 19h14');
    svg.appendChild(path);

    const label = document.createElement('span');
    label.dataset.role = 'label';
    label.textContent = 'Export MD';

    btn.appendChild(svg);
    btn.appendChild(label);

    btn.addEventListener('mouseenter', () => {
      if (!btn.disabled) {
        btn.style.opacity = '1';
        btn.style.transform = 'translateY(-1px)';
      }
    });
    btn.addEventListener('mouseleave', () => {
      if (!btn.disabled) {
        btn.style.opacity = '0.92';
        btn.style.transform = 'translateY(0)';
      }
    });
    btn.addEventListener('click', exportCurrentConversation);

    return btn;
  }

  function syncFloatingButton() {
    if (!document.body) return;

    const shouldShow =
      Boolean(getSetting(SETTING_FLOATING_BUTTON, true)) &&
      Boolean(getConversationTarget(location.pathname));

    const existing = document.getElementById(BUTTON_ID);
    if (shouldShow && !existing) {
      document.body.appendChild(createFloatingButton());
    } else if (!shouldShow && existing) {
      existing.remove();
    }
  }

  function registerMenuCommands() {
    if (typeof GM_registerMenuCommand !== 'function') return;

    if (typeof GM_unregisterMenuCommand === 'function') {
      for (const id of menuCommandIds) {
        try {
          GM_unregisterMenuCommand(id);
        } catch {
          // Ignore if manager does not support unregistering this id.
        }
      }
      menuCommandIds = [];
    }

    const showBtn = Boolean(getSetting(SETTING_FLOATING_BUTTON, true));
    const includeTimestamps = Boolean(
      getSetting(SETTING_INCLUDE_TIMESTAMPS, true)
    );
    const includeCommentary = Boolean(
      getSetting(SETTING_INCLUDE_COMMENTARY, false)
    );

    menuCommandIds.push(
      GM_registerMenuCommand('Export Conversation to Markdown', () => {
        exportCurrentConversation();
      })
    );

    menuCommandIds.push(
      GM_registerMenuCommand(
        `Floating Export Button: ${showBtn ? 'ON' : 'OFF'}`,
        () => {
          const next = !Boolean(getSetting(SETTING_FLOATING_BUTTON, true));
          setSetting(SETTING_FLOATING_BUTTON, next);
          syncFloatingButton();
          registerMenuCommands();
          showToast(`Floating export button ${next ? 'enabled' : 'hidden'}.`);
        }
      )
    );

    menuCommandIds.push(
      GM_registerMenuCommand(
        `Include Timestamps: ${includeTimestamps ? 'ON' : 'OFF'}`,
        () => {
          const next = !Boolean(getSetting(SETTING_INCLUDE_TIMESTAMPS, true));
          setSetting(SETTING_INCLUDE_TIMESTAMPS, next);
          registerMenuCommands();
          showToast(
            `Timestamps will be ${next ? 'included' : 'excluded'} in exports.`
          );
        }
      )
    );

    menuCommandIds.push(
      GM_registerMenuCommand(
        `Include Commentary Messages: ${includeCommentary ? 'ON' : 'OFF'}`,
        () => {
          const next = !Boolean(getSetting(SETTING_INCLUDE_COMMENTARY, false));
          setSetting(SETTING_INCLUDE_COMMENTARY, next);
          registerMenuCommands();
          showToast(
            `Commentary messages will be ${next ? 'included' : 'excluded'} in exports.`
          );
        }
      )
    );
  }

  function checkRoute() {
    const currentPath = location.pathname;
    if (currentPath !== lastCheckedPath) {
      lastCheckedPath = currentPath;
      syncFloatingButton();
    } else if (
      getSetting(SETTING_FLOATING_BUTTON, true) &&
      getConversationTarget(currentPath) &&
      !document.getElementById(BUTTON_ID)
    ) {
      // Re-attach if React hydration replaced body children.
      syncFloatingButton();
    }
  }

  registerMenuCommands();
  checkRoute();

  window.addEventListener('popstate', () => setTimeout(checkRoute, 100));
  window.addEventListener('hashchange', () => setTimeout(checkRoute, 100));
  if (window.navigation && typeof window.navigation.addEventListener === 'function') {
    window.navigation.addEventListener('navigate', () => setTimeout(checkRoute, 150));
  }
  setInterval(checkRoute, 1000);
})();
