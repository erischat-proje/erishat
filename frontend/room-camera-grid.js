(() => {
  'use strict';

  function createGrid({
    root, layout, fullscreen,
    resolveName = id => id,
    translate = key => key
  }) {
    const doc = root.ownerDocument;
    const tiles = new Map();

    function createTile() {
      const tile = doc.createElement('div');
      tile.className = 'lc-camera-tile';

      const video = doc.createElement('div');
      video.className = 'lc-camera-video-host';

      const name = doc.createElement('div');
      name.className = 'lc-camera-name';

      tile.append(video, name);

      tile.onclick = () => {
        if (tile.dataset.userId)
          fullscreen.toggle(tile);
      };

      return {tile, video, name};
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
