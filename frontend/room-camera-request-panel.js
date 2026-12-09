(() => {
  'use strict';

  function createPanel({
    root, requests, translate,
    resolveName = id => id,
    onDecision = () => {},
    onError = () => {}
  }) {
    const doc = root.ownerDocument;
    let disposed = false;
    let busy = false;

    function button(label, style) {
      const el = doc.createElement('button');

      el.type = 'button';
      el.className = style;
      el.textContent = translate(label);

      return el;
    }

    function render() {
      if (disposed || busy) return;

      root.replaceChildren();

      const row = requests.incoming()[0];

      root.hidden = !row;

      if (!row) return;

      const card = doc.createElement('section');
      card.className = 'lc-camera-request-card';

      const title = doc.createElement('h3');
      title.textContent = translate(
        row.kind === 'invite'
          ? 'Kamera daveti'
          : 'Kamera katılım isteği'
      );

      const name = doc.createElement('p');
      name.className = 'lc-camera-request-name';
      name.textContent = resolveName(row.requester_id);

      const actions = doc.createElement('div');
      actions.className = 'lc-camera-request-actions';

      const accept = button(
        'Kabul et', 'lc-camera-accept'
      );

      const reject = button(
        'Reddet', 'lc-camera-reject'
      );

      async function decide(value) {
        if (busy || disposed) return;

        busy = true;
        accept.disabled = true;
        reject.disabled = true;

        try {
          const success = await requests.decide(
            row.id, value
          );

          if (!disposed && success)
            await onDecision(value);

        } catch {
          if (!disposed) onError();

        } finally {
          busy = false;

          if (!disposed) render();
        }
      }

      accept.onclick = () => decide(true);
      reject.onclick = () => decide(false);

      actions.append(reject, accept);
      card.append(title, name, actions);
      root.appendChild(card);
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

  const exported = {createPanel};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraRequestPanel = exported;
  }
})();
