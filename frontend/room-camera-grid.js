(() => {
  'use strict';

  function createGrid({
    root, layout, fullscreen,
    resolveName = id => id,
    translate = key => key,
    getState = () => ({}),
    onRemove = async () => false,
    onError = () => {}
  }) {
    const doc = root.ownerDocument;
    const tiles = new Map();
    let removing = false;

    function createTile() {
      const tile = doc.createElement('div');
      tile.className = 'lc-camera-tile';

      const video = doc.createElement('div');
      video.className = 'lc-camera-video-host';

      const name = doc.createElement('div');
      name.className = 'lc-camera-name';

      const kick = doc.createElement('button');
      kick.type = 'button';
      kick.className = 'lc-camera-kick';
      kick.hidden = true;

      tile.append(video, name, kick);

      kick.onclick = async event => {
        event?.stopPropagation?.();

        const id = tile.dataset.userId;
        const item = tiles.get('user:' + id);
        const state = getState();

        if (removing || kick.hidden ||
            kick.disabled ||
            !id || item?.tile !== tile ||
            item?.slot?.is_host === true ||
            state.enabled !== true ||
            state.mode !== 'camera' ||
            state.canManage !== true)
          return;

        removing = true;
        kick.disabled = true;

        try {
          const result = await onRemove(id);

          if (result === false) onError();

        } catch {
          onError();
        } finally {
          removing = false;
          kick.disabled = false;
        }
      };

      tile.onclick = () => {
        if (tile.dataset.userId)
          fullscreen.toggle(tile);
      };

      return {tile, video, name, kick, slot:null};
    }

    function clear() {
      fullscreen.close();
      root.replaceChildren();
      tiles.clear();
      root.hidden = true;
    }

    function render(slots) {
      let model;

      try {
        model = layout.buildBroadcastLayout(slots);
      } catch {
        clear();
        return false;
      }

      const wanted = new Set();

      model.slots.forEach((slot, index) => {
        const key = slot
          ? 'user:' + slot.user_id
          : 'empty:' + index;

        wanted.add(key);

        if (!tiles.has(key))
          tiles.set(key, createTile());

        const item = tiles.get(key);

        item.tile.dataset.userId =
          slot?.user_id || '';

        item.tile.dataset.enabled =
          String(slot?.camera_enabled === true);

        item.name.textContent =
          slot ? resolveName(slot.user_id) : '';

        item.slot = slot;

        const state = getState();

        item.kick.hidden = !(
          slot &&
          slot.is_host !== true &&
          state.enabled === true &&
          state.mode === 'camera' &&
          state.canManage === true
        );

        item.kick.textContent =
          translate('Mikten at') + '  ×';

        item.kick.disabled = removing;

        if (root.children[index] !== item.tile) {
          root.insertBefore(
            item.tile,
            root.children[index] || null
          );
        }
      });

      for (const [key, item] of tiles) {
        if (!wanted.has(key)) {
          item.tile.remove();
          tiles.delete(key);
        }
      }

      root.dataset.columns = String(model.columns);
      root.dataset.rows = String(model.rows);
      root.dataset.count = String(model.size);
      root.dataset.emptyLabel =
        translate('Kamera kapalı');

      root.hidden = false;

      fullscreen.refresh();

      return true;
    }

    return {
      render,
      clear,
      getContainer: id =>
        tiles.get('user:' + id)?.video || null,
      dispose: clear
    };
  }

  const exported = {createGrid};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraGrid = exported;
  }
})();
