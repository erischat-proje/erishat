(() => {
  'use strict';

  function createControls({
    root, translate, actions,
    getState, onError = () => {}
  }) {
    const doc = root.ownerDocument;
    let disposed = false;
    let busy = false;
    let revision = 0;

    function render() {
      if (disposed) return;

      const ticket = ++revision;
      root.replaceChildren();

      const state = getState();

      root.hidden = state.enabled !== true;

      if (root.hidden) return;

      function add(label, icon, action, disabled = false) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'lc-camera-control';

        const text = doc.createElement('span');
        text.textContent = translate(label);

        const symbol = doc.createElement('span');
        symbol.textContent = icon;
        symbol.setAttribute('aria-hidden', 'true');

        button.append(text, symbol);
        button.disabled = busy || disabled;

        button.onclick = async () => {
          if (disposed || busy || button.disabled ||
              ticket !== revision)
            return;

          busy = true;
          render();

          try {
            await action();
          } catch {
            if (!disposed) onError();
          } finally {
            busy = false;
            if (!disposed) render();
          }
        };

        root.appendChild(button);
      }

      if (state.canManage) {
        add(
          state.mode === 'camera'
            ? 'Sesli oda' : 'Kameralı oda',
          '⇄',
          () => actions.setMode(
            state.mode === 'camera'
              ? 'voice' : 'camera'
          )
        );
      }

      if (state.mode !== 'camera') return;

      if (Array.isArray(state.slots)) {
        const capacity = root.ownerDocument
          .createElement('div');

        capacity.className = 'lc-camera-capacity';
        capacity.textContent =
          translate('Kamera kapasitesi') + ': ' +
          state.slots.length + ' / 6';

        root.appendChild(capacity);

        if (state.canManage) {
          for (const slot of state.slots) {
            if (slot.is_host) continue;

            add(
              translate('Kameradan çıkar') + ' · ' +
              (slot.displayName || translate('Konuk')) +
                ' (' + slot.slot_number + ')',
              '×',
              () => actions.remove(slot.user_id)
            );
          }
        }
      }

      if (state.canManage) {
        add(
          state.requestsEnabled
            ? 'Katılım isteklerini kapat'
            : 'Katılım isteklerini aç',
          state.requestsEnabled ? '⊘' : '✓',
          () => actions.setRequestsEnabled(
            !state.requestsEnabled
          )
        );
      }

      if (state.hasSlot) {
        add(
          state.camera ? 'Kamera kapat' : 'Kamera aç',
          state.camera ? '◼' : '▷',
          () => state.camera
            ? actions.stop() : actions.start(),
          state.pending === true
        );

        if (state.camera) {
          add('Kamera değiştir', '⇄',
            actions.switchCamera,
            state.pending === true);
        }

        add('Kameradan ayrıl', '×', actions.leave);

      } else if (state.canManage) {
        add('Kamera aç', '▷', actions.reserveHost);
      } else {
        add('Kamera isteği gönder', '+',
          actions.joinRequest,
          state.canRequest !== true);
      }
    }

    return {
      render,
      dispose() {
        disposed = true;
        root.replaceChildren();
        root.hidden = true;
      }
    };
  }

  const exported = {createControls};

  if (typeof module !== 'undefined' && module.exports)
    module.exports = exported;
  else window.LidyaCameraControls = exported;
})();
