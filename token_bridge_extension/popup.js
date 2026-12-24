'use strict';

(() => {
  const listEl = document.getElementById('env-list');
  const statusEl = document.getElementById('status-line');
  const refreshBtn = document.getElementById('btn-refresh');
  const pushBtn = document.getElementById('btn-push');
  let scanning = false;

  document.getElementById('ext-version').textContent = `v${chrome.runtime.getManifest().version}`;

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderResult(byEnv) {
    const badges = {
      scanning: ['muted', 'Scanning'],
      ok: ['ok', 'Valid Token'],
      expired: ['err', 'Expired'],
      invalid_token: ['err', 'Invalid JWT'],
      token_missing: ['warn', 'No bearer_token'],
      script_error: ['err', 'Read Error'],
      tab_not_open: ['muted', 'Not Open']
    };
    listEl.innerHTML = Object.values(byEnv).map(item => {
      const [badgeClass, badgeLabel] = badges[item.status];
      return `
        <div class="env-item">
          <div class="env-top">
            <strong>${escapeHtml(item.label)}</strong>
            <span class="badge ${badgeClass}">${badgeLabel}</span>
          </div>
          <div class="sub">${escapeHtml(item.origin)}${item.email ? ` • ${escapeHtml(item.email)}` : ''}</div>
          ${item.error ? `<div class="sub">${escapeHtml(item.error)}</div>` : ''}
          <div class="actions">
            ${item.token ? `<button type="button" data-copy-tok="${escapeHtml(item.key)}">📋 Copy</button>` : ''}
            <a class="btn" href="${escapeHtml(item.origin)}" target="_blank" rel="noopener noreferrer">Open Portal ↗</a>
          </div>
        </div>`;
    }).join('');

    listEl.querySelectorAll('[data-copy-tok]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const item = byEnv[btn.getAttribute('data-copy-tok')];
        try {
          await navigator.clipboard.writeText(item.token);
          statusEl.textContent = `Copied ${item.label} token to clipboard.`;
        } catch (error) {
          statusEl.textContent = `Copy failed: ${error.message || error}`;
        }
      });
    });
  }

  async function scan(push = false) {
    if (scanning) return;
    scanning = true;
    refreshBtn.disabled = true;
    pushBtn.disabled = true;
    const byEnv = Object.fromEntries(PORTAL_ENVS.map(env => [env.key, {
      ...env, status: 'scanning', token: ''
    }]));
    renderResult(byEnv);
    statusEl.textContent = 'Querying browser tabs...';
    try {
      const result = await extractAllPortalTokens(item => {
        byEnv[item.key] = item;
        renderResult(byEnv);
        statusEl.textContent = 'Reading portal storage...';
      });
      const errors = Object.values(result.byEnv).filter(item => item.status === 'script_error');
      statusEl.textContent = errors.length ? `Scan finished with ${errors.length} portal read error(s).` : 'Scan complete.';
      if (push) {
        statusEl.textContent = 'Sending tokens to Recommended Versions tabs...';
        const { pushedCount, pushErrors } = await pushTokensToToolTabs(result);
        statusEl.textContent = [
          pushedCount ? `Pushed tokens to ${pushedCount} tab(s).` : 'No tool tab received tokens.',
          ...pushErrors,
          !pushedCount && !pushErrors.length ? 'Open recommended_versions.html in this browser profile.' : ''
        ].filter(Boolean).join(' ');
      }
    } catch (error) {
      const message = error.message || String(error);
      for (const item of Object.values(byEnv)) {
        if (item.status === 'scanning') {
          item.status = 'script_error';
          item.error = message;
        }
      }
      renderResult(byEnv);
      statusEl.textContent = `Scan failed: ${message}`;
    } finally {
      scanning = false;
      refreshBtn.disabled = false;
      pushBtn.disabled = false;
    }
  }

  refreshBtn.addEventListener('click', () => scan());
  pushBtn.addEventListener('click', () => scan(true));
  scan();
})();
