(async () => {
  const TOAST_ID = '__chatgpt_md_exporter_toast__';

  function showToast(message, isError = false) {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      Object.assign(el.style, {
        position: 'fixed',
        bottom: '20px',
        right: '20px',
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

  window.__chatgptMdShowToast = showToast;

  try {
    const shareMatch = location.pathname.match(/\/share\/(?:e\/)?([a-f0-9-]+)/i);
    const convMatch = location.pathname.match(/\/c\/([a-f0-9-]+)/i);

    if (!shareMatch && !convMatch) {
      const error = 'Open a ChatGPT chat (/c/...) or share link (/share/...) first.';
      showToast(error, true);
      return { ok: false, error };
    }

    showToast('Fetching conversation from ChatGPT...');

    const headers = { 'Content-Type': 'application/json' };
    try {
      const sessRes = await fetch('/api/auth/session', { credentials: 'include' });
      if (sessRes.ok) {
        const sess = await sessRes.json();
        if (sess?.accessToken) {
          headers.Authorization = `Bearer ${sess.accessToken}`;
        }
      }
    } catch {
      // Unauthenticated public share pages may not have a session token.
    }

    const endpoint = shareMatch
      ? `/backend-api/share/${shareMatch[1]}`
      : `/backend-api/conversation/${convMatch[1]}`;

    const res = await fetch(endpoint, { headers, credentials: 'include' });
    if (!res.ok) {
      const error = `Backend fetch failed: HTTP ${res.status} ${res.statusText}`;
      console.error('[ChatGPT MD Exporter]', error);
      showToast(error, true);
      return { ok: false, error };
    }

    const data = await res.json();

    // Extract active branch in chronological order
    let nodes = [];
    if (Array.isArray(data.linear_conversation)) {
      nodes = data.linear_conversation;
    } else if (data.mapping && typeof data.mapping === 'object') {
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

    const title = (data.title || 'ChatGPT Conversation').trim();
    const md = [`# ${title}`, '', `- **URL:** ${location.href}`];
    const created = formatLocalTimestamp(data.create_time);
    const updated = formatLocalTimestamp(data.update_time);
    if (created) md.push(`- **Created:** ${created}`);
    if (updated) md.push(`- **Updated:** ${updated}`);
    md.push(`- **Exported:** ${formatLocalTimestamp(Date.now() / 1000)}`, '');

    let count = 0;
    for (const node of nodes) {
      const msg = node?.message;
      if (!msg) continue;

      const role = msg.author?.role;
      const meta = msg.metadata || {};
      if (meta.is_visually_hidden_from_conversation) continue;

      const isVisible =
        role === 'user' ||
        (role === 'assistant' &&
          (!msg.channel || msg.channel === 'final') &&
          (!msg.recipient || msg.recipient === 'all'));
      if (!isVisible) continue;

      const content = msg.content || {};
      let rawText = '';
      if (Array.isArray(content.parts)) {
        rawText = content.parts
          .map((p) => {
            if (typeof p === 'string') return p;
            if (p && typeof p.text === 'string') return p.text;
            if (p && p.content_type) return `[${p.content_type}]`;
            return '';
          })
          .join('\n');
      } else if (typeof content.text === 'string') {
        rawText = content.text;
      }

      const text = rawText.replace(/[\uE200-\uE2FF]+/g, '').trim();
      const atts = Array.isArray(meta.attachments) ? meta.attachments : [];
      if (!text && !atts.length) continue;

      count++;
      const label = role === 'user' ? 'User' : 'Assistant';
      md.push('---', '', `## ${String(count).padStart(3, '0')} — ${label}`);
      const msgTime = formatLocalTimestamp(msg.create_time);
      if (msgTime) md.push(`*${msgTime}*`);
      md.push('');
      if (text) md.push(text, '');
      for (const a of atts) {
        md.push(`> Attachment: ${a.name || 'unnamed'} (${a.mime_type || 'unknown'})`, '');
      }
    }

    if (count === 0) {
      const error = 'No visible messages found in backend response.';
      showToast(error, true);
      return { ok: false, error };
    }

    const output = md.join('\n');
    const safeName =
      title
        .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '')
        .replace(/\s+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 80) || 'chatgpt_export';
    const filename = `${safeName}.md`;

    console.log(`[ChatGPT MD Exporter] Prepared ${count} turns (${output.length} chars) -> ${filename}`);
    return { ok: true, count, chars: output.length, filename, content: output };
  } catch (err) {
    const error = `Export failed: ${err?.message || err}`;
    console.error('[ChatGPT MD Exporter]', err);
    showToast(error, true);
    return { ok: false, error };
  }
})();
