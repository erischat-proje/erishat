(() => {
  'use strict';

  function createFullscreen({root, onChange = () => {}}) {
    let active = null;
    let disposed = false;

    function close() {
      if (!active) return false;

      const previous = active;
      active = null;

      previous.classList.remove('lc-camera-expanded');
      root.classList.remove('lc-camera-fullscreen');

      onChange(null);

      return true;
    }

    function open(tile) {
      if (disposed || !tile || !root.contains(tile))
        return false;

      if (!tile.classList.contains('lc-camera-tile'))
        return false;

      if (active === tile) return true;

      close();

      active = tile;

      root.classList.add('lc-camera-fullscreen');
      tile.classList.add('lc-camera-expanded');

      onChange(tile);

      return true;
    }

    function toggle(tile) {
      return active === tile ? close() : open(tile);
    }

    function refresh() {
      if (active && !root.contains(active)) {
        close();
      }
    }

    function onKey(event) {
      if (event.key === 'Escape' && active) {
        event.preventDefault();
        close();
      }
    }

    root.ownerDocument.addEventListener('keydown', onKey);

    return {
      open,
      close,
      toggle,
      refresh,
      current: () => active,

      dispose() {
        disposed = true;
        close();

        root.ownerDocument.removeEventListener(
          'keydown', onKey
        );
      }
    };
  }

  const exported = {createFullscreen};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraFullscreen = exported;
  }
})();
