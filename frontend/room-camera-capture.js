(() => {
  'use strict';

  function createCapture({sdk}) {
    let track = null;
    let epoch = 0;
    let disposed = false;
    let pending = false;

    function release(value) {
      if (!value) return;

      try {
        value.mediaStreamTrack.enabled = false;
      } catch {}

      try { value.stop(); } catch {}
    }

    function stop() {
      epoch++;

      const previous = track;
      track = null;

      release(previous);
    }

    async function start(facing = 'user') {
      if (!['user', 'environment'].includes(facing)) {
        throw new Error('Invalid camera direction');
      }

      if (disposed || pending) return null;
      if (track) return track;

      const ticket = ++epoch;
      pending = true;

      let captured = null;

      try {
        captured = await sdk.createLocalVideoTrack({
          facingMode: facing,
          resolution: {
            width: 640,
            height: 480,
            frameRate: 15
          }
        });

        if (disposed || ticket !== epoch) {
          release(captured);
          return null;
        }

        captured.mediaStreamTrack.enabled = false;

        track = captured;

        return track;

      } catch {
        release(captured);
        throw new Error('Camera unavailable');

      } finally {
        pending = false;
      }
    }

    function dispose() {
      disposed = true;
      stop();
    }

    return {
      start,
      stop,
      dispose,
      current: () => track,
      state: () => ({
        captured: Boolean(track),
        pending,
        disposed
      })
    };
  }

  const exported = {createCapture};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraCapture = exported;
  }
})();
