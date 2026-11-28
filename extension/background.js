const CHATGPT_HOSTS = new Set(['chatgpt.com', 'chat.openai.com']);

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  const chunks = [];
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  }
  return btoa(chunks.join(''));
}

async function setBadge(tabId, text, color, title) {
  try {
    await chrome.action.setBadgeText({ tabId, text });
    if (color) await chrome.action.setBadgeBackgroundColor({ tabId, color });
    if (title) await chrome.action.setTitle({ tabId, title });
  } catch {
    // Tab may have closed before badge update completed.
  }
}

function clearBadgeLater(tabId, delayMs = 3500) {
  setTimeout(() => {
    setBadge(tabId, '', null, 'Export ChatGPT conversation to Markdown');
  }, delayMs);
}

async function notifyTab(tabId, message, isError = false) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      args: [message, isError],
      func: (msg, err) => {
        if (typeof window.__chatgptMdShowToast === 'function') {
          window.__chatgptMdShowToast(msg, err);
        }
      },
    });
  } catch {
    // Ignore if tab navigated away or closed.
  }
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id || !tab.url) return;

  let parsed;
  try {
    parsed = new URL(tab.url);
  } catch {
    return;
  }

  if (!CHATGPT_HOSTS.has(parsed.hostname)) {
    await setBadge(tab.id, 'N/A', '#6b7280', 'Open a chatgpt.com conversation or share link first');
    clearBadgeLater(tab.id, 2500);
    return;
  }

  await setBadge(tab.id, '...', '#2563eb', 'Exporting conversation...');

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['exporter.js'],
      world: 'MAIN',
    });

    const outcome = results?.[0]?.result;
    if (!outcome?.ok) {
      await setBadge(
        tab.id,
        'ERR',
        '#dc2626',
        outcome?.error || 'Export failed (check DevTools Console)'
      );
      clearBadgeLater(tab.id, 5000);
      return;
    }

    const dataUrl = `data:text/markdown;charset=utf-8;base64,${utf8ToBase64(outcome.content)}`;
    await chrome.downloads.download({
      url: dataUrl,
      filename: outcome.filename,
      conflictAction: 'uniquify',
    });

    await notifyTab(tab.id, `Downloaded ${outcome.count} turns -> ${outcome.filename}`);
    await setBadge(
      tab.id,
      'OK',
      '#16a34a',
      `Downloaded ${outcome.count} turns -> ${outcome.filename}`
    );
    clearBadgeLater(tab.id, 4000);
  } catch (err) {
    const msg = `Export error: ${err?.message || err}`;
    await notifyTab(tab.id, msg, true);
    await setBadge(tab.id, 'ERR', '#dc2626', msg);
    clearBadgeLater(tab.id, 5000);
  }
});
