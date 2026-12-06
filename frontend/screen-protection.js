/* Browsers cannot reliably block operating-system screenshots. */
(() => {
  'use strict';
  const active = new Set();

  function shouldProtect() {
    const chat = document.getElementById('chat');

    return active.size > 0 || !!(
      chat &&
      chat.classList.contains('show') &&
      (
        !chat.dataset.conversationType ||
        chat.dataset.conversationType === 'dm'
      )
    );
  }

  function refreshNative() {
    try {
      window.ErisChatAndroid
        ?.requestScreenProtectionRefresh?.();
    } catch (_) {}
  }

  function observeChat() {
    const chat = document.getElementById('chat');

    if (chat) {
      new MutationObserver(refreshNative).observe(
        chat, {
          attributes: true,
          attributeFilter: [
            'class', 'data-conversation-type'
          ]
        }
      );
    }

    refreshNative();
  }

  document.addEventListener(
    'DOMContentLoaded', observeChat, {once:true}
  );

  window.addEventListener('pageshow', refreshNative);

  document.addEventListener(
    'visibilitychange', refreshNative
  );

  function set(key, enabled) {
    if (enabled) active.add(String(key)); else active.delete(String(key));
    refreshNative();
  }
  document.addEventListener('keydown', event => {
    if (!active.size) return;
    const key = String(event.key || '').toLowerCase();
    if (key === 'printscreen' || (event.ctrlKey && ['p', 's'].includes(key))) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);
  window.ErisScreenProtection = { set, shouldProtect, active: () => [...active] };
})();
