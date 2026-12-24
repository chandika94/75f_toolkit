'use strict';

const PORTAL_ENVS = [
  {
    key: 'prod',
    label: '75F Prod',
    origin: 'https://altius.75f.io',
    urlPattern: 'https://altius.75f.io/*'
  },
  {
    key: 'carrier',
    label: 'Carrier',
    origin: 'https://supportui.carrierclimavision.com',
    urlPattern: 'https://supportui.carrierclimavision.com/*'
  },
  {
    key: 'airoverse',
    label: 'Airoverse',
    origin: 'https://portal.airoverse.com',
    urlPattern: 'https://portal.airoverse.com/*'
  },
  {
    key: 'staging',
    label: 'Staging',
    origin: 'https://internal-staging.75f.io',
    urlPattern: 'https://internal-staging.75f.io/*'
  },
  {
    key: 'qa',
    label: 'QA',
    origin: 'https://internal-qa.75f.io',
    urlPattern: 'https://internal-qa.75f.io/*'
  }
];

const TAB_READ_TIMEOUT_MS = 3000;

function callBrowserApi(label, invoke, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs / 1000} seconds. Check Edge extension site access and wake sleeping portal tabs.`));
    }, timeoutMs);
    try {
      invoke((result) => {
        const error = chrome.runtime.lastError;
        clearTimeout(timer);
        if (error) reject(new Error(`${label}: ${error.message}`));
        else resolve(result);
      });
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

function extractBearerFromPortalPage() {
  const unwrap = (raw) => {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw.trim();
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith('{') && s.endsWith('}'))) {
      try {
        const p = JSON.parse(s);
        if (typeof p === 'string') {
          s = p;
        } else if (p && typeof p === 'object') {
          const c = p.bearer_token || p.token || p.access_token || p.jwt;
          if (typeof c === 'string') s = c;
        }
      } catch (e) { /* ignore */ }
    }
    return String(s).trim().replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
  };

  let raw = null;
  let foundKey = '';
  let foundStorage = '';

  try {
    raw = window.localStorage.getItem('bearer_token');
    if (raw) {
      foundKey = 'bearer_token';
      foundStorage = 'localStorage';
    }
  } catch (e) { /* ignore */ }

  if (!raw) {
    try {
      raw = window.sessionStorage.getItem('bearer_token');
      if (raw) {
        foundKey = 'bearer_token';
        foundStorage = 'sessionStorage';
      }
    } catch (e) { /* ignore */ }
  }

  if (!raw) {
    for (const name of ['localStorage', 'sessionStorage']) {
      try {
        const storage = window[name];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          const v = storage.getItem(k);
          if (k && /bearer|token|jwt|auth/i.test(k) && v && v.includes('.')) {
            raw = v;
            foundKey = k;
            foundStorage = name;
            break;
          }
        }
      } catch (e) { /* ignore */ }
      if (raw) break;
    }
  }

  if (!raw) {
    let lsKeys = [];
    try { lsKeys = Object.keys(window.localStorage); } catch (e) { /* ignore */ }
    return { found: false, lsKeys };
  }

  const token = unwrap(raw);
  return { found: Boolean(token), token, key: foundKey, storage: foundStorage };
}

function decodeJwtExp(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return { validFormat: false };
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '==='.slice((b64.length + 3) % 4);
    const payload = JSON.parse(atob(padded));
    const exp = typeof payload.exp === 'number'
      ? (payload.exp > 1e12 ? Math.floor(payload.exp / 1000) : payload.exp)
      : null;
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      validFormat: true,
      exp,
      expired: exp !== null ? exp <= nowSec : false,
      email: payload?.userData?.emailId || payload?.email || ''
    };
  } catch (e) {
    return { validFormat: false };
  }
}

async function extractEnvToken(envCfg, allTabs) {
  const tabs = (allTabs || []).filter(tab => {
    try {
      const tabUrl = new URL(tab.url || tab.pendingUrl || '');
      return tabUrl.origin === envCfg.origin;
    } catch (e) {
      return false;
    }
  });
  if (tabs.length === 0) {
    return {
      key: envCfg.key,
      label: envCfg.label,
      origin: envCfg.origin,
      status: 'tab_not_open',
      tabCount: 0,
      token: '',
      error: `No open tab for ${envCfg.origin}`
    };
  }

  let bestCandidate = null;
  let lastError = '';

  // Edge Sleeping Tabs freeze pages without discarding them, and script injection
  // into a frozen tab can stall. Prefer awake/recent tabs and read them in parallel.
  const readable = tabs
    .filter(tab => {
      if (tab.id == null) return false;
      if (tab.discarded || tab.frozen) {
        lastError = 'Portal tab is sleeping/discarded. Click the portal tab to wake it, then refresh the scan.';
        return false;
      }
      return true;
    })
    .sort((a, b) => (Number(Boolean(b.active)) - Number(Boolean(a.active))) ||
      ((b.lastAccessed || 0) - (a.lastAccessed || 0)));

  const readTab = async (tab) => {
    try {
      const results = await callBrowserApi(`Read ${envCfg.label} tab ${tab.id}`, callback =>
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: extractBearerFromPortalPage
        }, callback),
        TAB_READ_TIMEOUT_MS
      );
      const res = results && results[0] && results[0].result;
      if (!res || !res.found || !res.token) return null;
      const meta = decodeJwtExp(res.token);
      const candidate = {
        key: envCfg.key,
        label: envCfg.label,
        origin: envCfg.origin,
        status: !meta.validFormat ? 'invalid_token' : meta.expired ? 'expired' : 'ok',
        tabCount: tabs.length,
        token: res.token,
        foundKey: res.key,
        storage: res.storage,
        exp: meta.exp ?? null,
        expired: Boolean(meta.expired),
        email: meta.email || ''
      };
      if (!bestCandidate) bestCandidate = candidate;
      return meta.validFormat && !meta.expired ? candidate : null;
    } catch (err) {
      lastError = err?.message || String(err);
      return null;
    }
  };

  const firstValid = await new Promise(resolve => {
    let pending = readable.length;
    if (!pending) return resolve(null);
    for (const tab of readable) {
      readTab(tab).then(candidate => {
        if (candidate) resolve(candidate);
        if (--pending === 0) resolve(null);
      });
    }
  });

  if (firstValid) return firstValid;
  if (bestCandidate) return bestCandidate;

  return {
    key: envCfg.key,
    label: envCfg.label,
    origin: envCfg.origin,
    status: lastError ? 'script_error' : 'token_missing',
    tabCount: tabs.length,
    token: '',
    error: lastError || `No bearer_token found in ${envCfg.origin} storage`
  };
}

async function extractAllPortalTokens(onProgress) {
  const tabs = await callBrowserApi('Query browser tabs', callback => chrome.tabs.query({}, callback));
  const entries = await Promise.all(PORTAL_ENVS.map(async env => {
    const item = await extractEnvToken(env, tabs);
    if (onProgress) onProgress(item);
    return item;
  }));
  const byEnv = {};
  for (const item of entries) byEnv[item.key] = item;
  return { timestamp: Date.now(), byEnv };
}

async function pushTokensToToolTabs(payload) {
  const allTabs = await callBrowserApi('Query tool tabs', callback => chrome.tabs.query({}, callback));
  const toolTabs = (allTabs || []).filter(tab => {
    try {
      const url = new URL(tab.url || tab.pendingUrl || '');
      return ['file:', 'http:', 'https:'].includes(url.protocol) &&
        url.pathname.endsWith('/recommended_versions.html');
    } catch (error) {
      return false;
    }
  });
  let pushedCount = 0;
  const pushErrors = [];
  for (const tab of toolTabs) {
    if (!tab.id) continue;
    try {
      const response = await callBrowserApi(`Send to tool tab ${tab.id}`, callback =>
        chrome.tabs.sendMessage(tab.id, { type: 'PUSH_PORTAL_TOKENS', payload }, callback));
      if (!response?.ok) throw new Error(`Tool tab ${tab.id} did not acknowledge the tokens.`);
      pushedCount++;
    } catch (error) {
      pushErrors.push(error.message || String(error));
    }
  }
  return { pushedCount, pushErrors };
}

if (typeof document === 'undefined') {
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'EXTRACT_PORTAL_TOKENS') {
    extractAllPortalTokens()
      .then(result => sendResponse({ ok: true, ...result }))
      .catch(err => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (msg.type === 'EXTRACT_AND_PUSH') {
    extractAllPortalTokens()
      .then(async result => {
        const delivery = await pushTokensToToolTabs(result);
        sendResponse({ ok: true, ...delivery, ...result });
      })
      .catch(err => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  return false;
});
}
