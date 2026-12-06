'use strict';

(() => {
  if (!window.location.pathname.endsWith('/recommended_versions.html')) return;
  const EXT_SOURCE = '75f-token-bridge-ext';
  const PAGE_SOURCE = '75f-recommended-versions';
  let requestPending = false;

  function postToPage(type, data = {}) {
    window.postMessage({ source: EXT_SOURCE, type, ...data }, '*');
  }

  function requestAndSendTokens(automatic = false) {
    if (requestPending) return;
    requestPending = true;
    let settled = false;
    const timeout = setTimeout(() => {
      settled = true;
      requestPending = false;
      postToPage('PORTAL_TOKENS_ERROR', { error: 'Portal token scan timed out.' });
    }, 15000);
    chrome.runtime.sendMessage({ type: 'EXTRACT_PORTAL_TOKENS' }, (resp) => {
      const error = chrome.runtime.lastError;
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      requestPending = false;
      if (error) {
        postToPage('PORTAL_TOKENS_ERROR', { error: error.message });
        return;
      }
      if (!resp?.ok) {
        postToPage('PORTAL_TOKENS_ERROR', { error: resp?.error || 'Portal token scan failed.' });
        return;
      }
      postToPage('PORTAL_TOKENS_RESULT', { payload: resp, automatic });
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== PAGE_SOURCE) return;
    if (event.data.type === 'PING_BRIDGE') {
      postToPage('BRIDGE_READY', { version: chrome.runtime.getManifest().version });
    } else if (event.data.type === 'PULL_PORTAL_TOKENS') {
      requestAndSendTokens();
    }
  });

  function refreshVisiblePage() {
    if (document.visibilityState === 'visible') requestAndSendTokens(true);
  }

  setInterval(refreshVisiblePage, 5000);
  window.addEventListener('focus', refreshVisiblePage);
  document.addEventListener('visibilitychange', refreshVisiblePage);

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'PUSH_PORTAL_TOKENS' && msg.payload) {
      postToPage('PORTAL_TOKENS_RESULT', { payload: msg.payload });
      sendResponse({ ok: true });
    }
    return false;
  });

  // Announce presence once DOM is ready
  postToPage('BRIDGE_READY', { version: chrome.runtime.getManifest().version });
})();
