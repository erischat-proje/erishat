(() => {
  'use strict';

  // V23: Dedicated E2E origin.
  // Never use stored production configuration here.
  if (window.location?.hostname ===
      'welcome-e2e.lidyachat.com') {

    const api =
      'https://welcome-e2e-api.lidyachat.com';

    Object.defineProperties(window, {
      ERIS_API: {
        value: api + '/v1',
        writable: false,
        configurable: false
      },
      ERISCHAT_API: {
        value: api + '/v1',
        writable: false,
        configurable: false
      },
      ERISCHAT_API_BASE: {
        value: api,
        writable: false,
        configurable: false
      }
    });

    return;
  }

  // All modules must use the same service, regardless of root / v1 configuration.
  let saved = '';
  try { saved = localStorage.getItem('erischat.apiBase') || ''; } catch {}
  const configured = window.ERIS_API || window.ERISCHAT_API || window.ERISCHAT_API_BASE || saved;
  let base = String(configured || 'https://erischat-api-production.up.railway.app/v1').trim().replace(/\/+$/, '');
  if (!base.endsWith('/v1')) base += '/v1';
  window.ERIS_API = window.ERISCHAT_API = base;
  window.ERISCHAT_API_BASE = base.replace(/\/v1$/, '');
})();
