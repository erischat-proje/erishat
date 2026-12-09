(() => {
  'use strict';

  const API_URL =
    'https://www.youtube.com/iframe_api';

  const loaders = new WeakMap();

  const MIN_SIZE = 200;
  const TIMEOUT = 15000;

  function apiReady(win) {
    return typeof win.YT?.Player === 'function';
  }

  function loadYouTubeAPI({
    win = window,
    doc = document
  } = {}) {
    if (apiReady(win))
      return Promise.resolve(win.YT);

    if (loaders.has(win))
      return loaders.get(win);

    const promise = new Promise((resolve, reject) => {
      let script = Array.from(
        doc.querySelectorAll('script[src]')
      ).find(node => node.src === API_URL);

      const owned = !script;

      if (owned) {
        script = doc.createElement('script');
        script.src = API_URL;
        script.async = true;
        script.referrerPolicy =
          'strict-origin-when-cross-origin';
      }

      let finished = false;

      function finish(error) {
        if (finished) return;

        finished = true;

        clearInterval(interval);
        clearTimeout(timeout);

        script.removeEventListener(
          'error', failed
        );

        if (error) {
          if (owned) script.remove();
          reject(error);
        } else {
          resolve(win.YT);
        }
      }

      function failed() {
        finish(new Error(
          'cinema_youtube_script_failed'
        ));
      }

      function check() {
        if (apiReady(win))
          finish();
      }

      const interval = setInterval(check, 50);

      const timeout = setTimeout(() => {
        finish(new Error(
          'cinema_youtube_api_timeout'
        ));
      }, TIMEOUT);

      script.addEventListener(
        'error', failed, {once: true}
      );

      if (owned) {
        try {
          doc.head.appendChild(script);
        } catch (error) {
          finish(error);
        }
      }

      check();
    });

    loaders.set(win, promise);

    const cleanup = () => {
      if (loaders.get(win) === promise)
        loaders.delete(win);
    };

    promise.then(cleanup, cleanup);

    return promise;
  }

  function playerError(code) {
    const errors = {
      2: 'cinema_youtube_invalid_video',
      5: 'cinema_youtube_player_error',
      100: 'cinema_youtube_video_unavailable',
      101: 'cinema_youtube_embedding_denied',
      150: 'cinema_youtube_embedding_denied',
      153: 'cinema_youtube_identity_required'
    };

    return errors[code] ||
      'cinema_youtube_unknown_error';
  }

  function validViewport(mount, doc) {
    if (!mount?.isConnected || doc.hidden)
      return false;

    const rect = mount.getBoundingClientRect();

    return (
      rect.width >= MIN_SIZE &&
      rect.height >= MIN_SIZE
    );
  }

  function createYouTubePlayer({
    mount,
    win = window,
    doc = document,
    onError = () => {},
    onStateChange = () => {},
    onAutoplayBlocked = () => {},
    controls = 1,
    loader = loadYouTubeAPI
  }) {
    if (
      win.location.protocol !== 'https:' ||
      !win.location.origin ||
      win.location.origin === 'null'
    ) {
      throw new Error(
        'cinema_youtube_origin_required'
      );
    }

    if (!validViewport(mount, doc)) {
      throw new Error(
        'cinema_youtube_viewport_required'
      );
    }

    let disposed = false;
    let settled = false;
    let player = null;
    let resolveReady;
    let rejectReady;

    const wrapper = doc.createElement('div');

    wrapper.style.width = '100%';
    wrapper.style.height = '100%';
    wrapper.style.minWidth = '200px';
    wrapper.style.minHeight = '200px';

    const target = doc.createElement('div');

    wrapper.appendChild(target);
    mount.appendChild(wrapper);

    const ready = new Promise((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });

    function emit(callback, payload) {
      if (disposed) return;

      try {
        callback(payload);
      } catch {}
    }

    function dispose(reason = 'cinema_player_disposed') {
      if (disposed) return;

      disposed = true;

      clearTimeout(timer);

      if (!settled) {
        settled = true;
        rejectReady(new Error(reason));
      }

      try {
        player?.destroy();
      } catch {}

      player = null;
      wrapper.remove();
    }

    function fail(code) {
      emit(onError, code);
      dispose(code);
    }

    const timer = setTimeout(() => {
      fail('cinema_youtube_player_timeout');
    }, TIMEOUT * 2);

    Promise.resolve().then(() => {
      if (disposed) return null;

      return loader({win, doc});
    }).then(YT => {
      if (disposed) return;

      if (!validViewport(mount, doc)) {
        fail('cinema_youtube_viewport_required');
        return;
      }

      player = new YT.Player(target, {
        width: '100%',
        height: '100%',

        playerVars: {
          autoplay: 0,
          controls: controls === 0 ? 0 : 1,
          playsinline: 1,
          fs: 0,
          enablejsapi: 1,
          origin: win.location.origin
        },

        events: {
          onReady(event) {
            if (disposed || settled) return;

            settled = true;
            clearTimeout(timer);

            resolveReady(event.target);
          },

          onError(event) {
            const code = playerError(event.data);

            if (!settled) {
              fail(code);
            } else {
              emit(onError, code);
            }
          },

          onStateChange(event) {
            emit(onStateChange, event.data);
          },

          onAutoplayBlocked() {
            emit(onAutoplayBlocked);
          }
        }
      });
    }).catch(() => {
      if (!disposed)
        fail('cinema_youtube_init_failed');
    });

    return {
      ready,
      dispose
    };
  }

  const exported = {
    loadYouTubeAPI,
    playerError,
    validViewport,
    createYouTubePlayer
  };

  if (
    typeof module !== 'undefined' &&
    module.exports
  ) {
    module.exports = exported;
  } else {
    window.LidyaCinemaYouTube = exported;
  }
})();
