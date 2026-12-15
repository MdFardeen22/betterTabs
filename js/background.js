// BetterTab's background service worker.
//
// Gmail accounts (js/google-widget.js) asks Gmail's inbox feed which email is signed in at
// /u/0, /u/1, … until a number isn't signed in. For that last number Gmail answers with an
// old-style "sign in required" (HTTP Basic auth), and when a page makes the request the browser
// pops up a Username / Password box over the new tab. Requests made here, in the background,
// never show that box: the answer just comes back as "not signed in".

// Second safeguard: take the "sign in required" header off Gmail's feed replies to these requests,
// so there's nothing a browser could show a sign-in box for. Re-added each time this worker starts
// (session rules last until the browser closes). If a browser refuses it, nothing else changes.
const NO_SIGNIN_BOX = {
  id: 1,
  priority: 1,
  action: { type: 'modifyHeaders', responseHeaders: [{ header: 'www-authenticate', operation: 'remove' }] },
  condition: { urlFilter: '|https://mail.google.com/mail/u/*/feed/atom', resourceTypes: ['xmlhttprequest', 'other'] },
};
// Allow dock shortcuts to open inside BetterTab's in-page popup iframe (scoped strictly to
// subframes initiated by this extension, never affecting normal browser tabs).
const ALLOW_POPUP_FRAMES = {
  id: 2,
  priority: 1,
  action: {
    type: 'modifyHeaders',
    responseHeaders: [
      { header: 'x-frame-options', operation: 'remove' },
      { header: 'frame-options', operation: 'remove' },
      { header: 'content-security-policy', operation: 'remove' },
      { header: 'content-security-policy-report-only', operation: 'remove' },
    ],
  },
  condition: {
    initiatorDomains: [chrome.runtime.id],
    resourceTypes: ['sub_frame'],
  },
};
const popupTabIds = new Set();
async function syncPopupTabRule() {
  try {
    const ids = [...popupTabIds];
    await chrome.declarativeNetRequest?.updateSessionRules({
      removeRuleIds: [3],
      addRules: ids.length ? [{
        id: 3,
        priority: 2,
        action: ALLOW_POPUP_FRAMES.action,
        condition: { tabIds: ids, resourceTypes: ['sub_frame'] },
      }] : [],
    });
  } catch { /* fallback if unsupported */ }
}
const ensureSessionRules = () => {
  try {
    chrome.declarativeNetRequest?.updateSessionRules({
      removeRuleIds: [1, 2],
      addRules: [NO_SIGNIN_BOX, ALLOW_POPUP_FRAMES],
    }).catch(() => {});
  } catch { /* not supported: fallback continues cleanly */ }
};
ensureSessionRules();
chrome.runtime?.onInstalled?.addListener(ensureSessionRules);
chrome.runtime?.onStartup?.addListener(ensureSessionRules);
chrome.tabs?.onRemoved?.addListener((tabId) => {
  if (popupTabIds.delete(tabId)) syncPopupTabRule();
});
chrome.tabs?.onUpdated?.addListener((tabId, info) => {
  if (info.url && !info.url.startsWith(chrome.runtime.getURL('')) && popupTabIds.delete(tabId)) {
    syncPopupTabRule();
  }
});

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

async function readGmailSlot(u) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    // Don't follow a redirect to Google's sign-in page; a signed-in inbox answers on its own.
    const r = await fetch(`https://mail.google.com/mail/u/${u}/feed/atom`, { credentials: 'include', redirect: 'manual', cache: 'no-store', signal: ctrl.signal });
    if (r.type === 'opaqueredirect' || !r.ok) return null;
    const xml = await r.text();
    // <title>Gmail - Inbox for name@gmail.com</title>
    const email = ((xml.match(/<title>([^<]*)<\/title>/) || [])[1]?.match(EMAIL) || xml.match(EMAIL) || [])[0];
    return email ? { index: u, email } : null;
  } catch {
    return { error: true }; // offline, or took too long: not the same as "nobody signed in here"
  } finally {
    clearTimeout(t);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (msg?.type === 'popup-frame-tab' && sender.tab?.id >= 0 && sender.url?.startsWith(chrome.runtime.getURL(''))) {
    if (msg.active) popupTabIds.add(sender.tab.id);
    else popupTabIds.delete(sender.tab.id);
    syncPopupTabRule().then(() => reply({ ok: true }));
    return true;
  }
  // Only BetterTab's own pages ask (content scripts on websites never send this).
  if (msg?.type !== 'gmail-slot' || sender.tab?.url?.startsWith('http')) return false;
  readGmailSlot(Number(msg.u) | 0).then(reply);
  return true; // reply comes later
});
