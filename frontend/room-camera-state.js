(() => {
  'use strict';

  function createStateSync({
    api, onState,
    isActive = () => true,
    intervalMs = 4000,
    idleIntervalMs = intervalMs
  }) {
    let running = false;
    let disposed = false;
    let timer = null;
    let pending = null;
    let nextInterval = intervalMs;
    let generation = 0;
    let paused = 0;

    function valid(ticket) {
      return running && !disposed &&
        isActive() && ticket === generation;
    }

    function emit(value) {
      try { onState(value); } catch {}
    }

    function schedule() {
      clearTimeout(timer);

      if (!running || disposed || !isActive() || paused > 0)
        return;

      timer = setTimeout(() => {
        refresh();
      }, nextInterval);
    }

    function refresh() {
      if (!running || disposed || !isActive() || paused > 0)
        return Promise.resolve(false);

      if (pending) return pending;

      clearTimeout(timer);

      const ticket = generation;

      pending = Promise.resolve().then(async () => {
        try {
          if (!valid(ticket)) return false;

          nextInterval = intervalMs;
          const state = await api.state();

          if (state?.enabled === false)
            nextInterval = Math.max(
              intervalMs, idleIntervalMs
            );

          if (!valid(ticket)) return false;

          if (!state || typeof state !== 'object' ||
              Array.isArray(state)) {
            throw new Error('Invalid camera state');
          }

          emit(state);

          return true;

        } catch {
          if (valid(ticket)) emit(null);

          return false;

        } finally {
          pending = null;
          schedule();
        }
      });

      return pending;
    }

    function stop() {
      running = false;
      generation++;

      clearTimeout(timer);
      timer = null;

      emit(null);
    }

    return {
      start() {
        if (disposed) return Promise.resolve(false);

        running = true;
        return refresh();
      },

      refresh,
      pause() {
        paused++;
        generation++;
        clearTimeout(timer);
        timer = null;
        let released = false;

        return () => {
          if (released) return;
          released = true;
          paused--;
          schedule();
        };
      },

      async invalidate(clear = true) {
        generation++;
        if (clear) emit(null);

        if (pending) await pending;

        return refresh();
      },

      stop,

      dispose() {
        disposed = true;
        stop();
      }
    };
  }

  const exported = {createStateSync};

  if (typeof module !== 'undefined' && module.exports)
    module.exports = exported;
  else window.LidyaCameraState = exported;
})();
