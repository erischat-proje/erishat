(() => {
  'use strict';

  const common =
    typeof module !== 'undefined' &&
    module.exports;

  const Player = common
    ? require('./room-cinema-player.js')
    : window.LidyaCinemaPlayer;

  const YouTube = common
    ? require('./room-cinema-youtube.js')
    : window.LidyaCinemaYouTube;

  function createCinemaView({
    roomId,
    bridge,
    mount,
    win = window,
    doc = document,
    isActive = () => true,
    isVisible = () => true,
    autoWatch = false,
    onState = () => {},
    onStatus = () => {},
    createPlayer = YouTube.createYouTubePlayer
  }) {
    let disposed = false;
    let generation = 0;
    let handle = null;
    let adapter = null;
    let pending = null;
    let sessionHandle = null;
    let autoplayBlocked = false;

    function visible() {
      return (
        !disposed &&
        isActive() &&
        isVisible() &&
        !doc.hidden &&
        YouTube.validViewport(mount, doc)
      );
    }

    function status(code) {
      if (disposed) return;
      try { onStatus(code); } catch {}
    }

    function stateChanged(value) {
      if (disposed) return;

      if (!value || !visible()) {
        const hadPlayer = !!handle;
        stopPlayer();

        if (hadPlayer)
          status('cinema_player_hidden');

      } else if (adapter) {
        try {
          const changed = adapter.apply(value);

          if (autoWatch && !changed &&
              !autoplayBlocked)
            adapter.reconcile(value);
        } catch {
          stopPlayer();
          status('cinema_player_error');
        }
      }

      try { onState(value); } catch {}
    }

    function stopPlayer() {
      generation++;

      const previous = handle;

      handle = null;
      adapter = null;
      pending = null;
      autoplayBlocked = false;

      try {
        previous?.dispose();
      } catch {}
    }

    sessionHandle = bridge.open({
      roomId,
      onState: stateChanged,
      onError: error => {
        stopPlayer();
        status(
          error?.message ||
          'cinema_session_error'
        );
      }
    });

    const session = sessionHandle.session;

    function prepare() {
      if (!visible() || !session.current())
        return Promise.resolve(false);

      if (adapter)
        return Promise.resolve(true);

      if (pending)
        return pending;

      const stamp = ++generation;

      status('cinema_player_loading');

      try {
        handle = createPlayer({
          mount, win, doc,
          controls: autoWatch ? 0 : 1,

          onError(code) {
            if (stamp !== generation)
              return;

            stopPlayer();
            status(code);
          },

          onAutoplayBlocked() {
            if (
              stamp === generation &&
              visible()
            ) {
              autoplayBlocked = true;
              status('cinema_tap_to_play');
            }
          }
        });

      } catch (error) {
        status(
          error?.message ||
          'cinema_player_error'
        );

        return Promise.resolve(false);
      }

      const task = Promise.resolve(
        handle.ready
      ).then(player => {
        if (
          stamp !== generation ||
          !visible() ||
          !session.current()
        ) {
          if (stamp === generation)
            stopPlayer();

          return false;
        }

        const state = session.current();

        adapter = Player.createPlayerAdapter({
          player,
          roomId: state.room_id,
          isVisible: visible
        });

        status('cinema_player_ready');

        if (autoWatch && state.video_id) {
          const latest = session.current();

          if (!latest || !visible()) {
            stopPlayer();
            return false;
          }

          const started = adapter.joinPlayback(latest);

          if (started && !autoplayBlocked)
            status('cinema_joined');
        } else {
          adapter.apply(state);
        }

        return true;

      }).catch(error => {
        if (stamp === generation) {
          stopPlayer();

          status(
            error?.message ||
            'cinema_player_error'
          );
        }

        return false;
      }).finally(() => {
        if (pending === task)
          pending = null;
      });

      pending = task;

      return task;
    }

    function join() {
      if (!visible() || !adapter)
        return false;

      const state = session.current();

      if (!state || state.video_id === null)
        return false;

      try {
        autoplayBlocked = false;

        const result = adapter.joinPlayback(
          state
        );

        if (result && !autoplayBlocked)
          status('cinema_joined');

        return result;

      } catch {
        stopPlayer();
        status('cinema_player_error');
        return false;
      }
    }

    function leavePlayback() {
      stopPlayer();
      status('cinema_player_closed');
    }

    function visibilityChanged() {
      if (!visible()) {
        stopPlayer();
        status('cinema_player_hidden');
      }
    }

    function dispose() {
      if (disposed) return;

      disposed = true;

      doc.removeEventListener(
        'visibilitychange',
        visibilityChanged
      );

      win.removeEventListener(
        'pagehide',
        dispose
      );

      win.removeEventListener(
        'erischat:room-closing',
        dispose
      );

    win.removeEventListener(
        'erischat:room-closed',
        dispose
      );

      win.removeEventListener(
        'erischat:room-opened',
        dispose
      );

      stopPlayer();

      sessionHandle.close();
    }

    doc.addEventListener(
      'visibilitychange',
      visibilityChanged
    );

    win.addEventListener(
      'pagehide',
      dispose
    );

    win.addEventListener(
      'erischat:room-closing',
      dispose
    );

    win.addEventListener(
      'erischat:room-closed',
      dispose
    );

    win.addEventListener(
      'erischat:room-opened',
      dispose
    );

    const ready = Promise.resolve(
      sessionHandle.ready
    ).then(value => {
      if (disposed) return null;
      return value;
    }).catch(error => {
      if (!disposed) {
        stopPlayer();
        status(
          error?.message ||
          'cinema_session_error'
        );
      }

      return null;
    });

    return {
      ready,
      prepare,
      join,
      leavePlayback,
      dispose,

      current: () =>
        disposed || !isActive()
          ? null
          : session.current(),

      refresh: () =>
        disposed
          ? Promise.resolve(null)
          : session.refresh(),

      command(action, fields) {
        if (disposed || !isActive())
          throw new Error('cinema_disposed');

        return session.command(action, fields);
      },

      roles() {
        if (disposed || !isActive())
          throw new Error('cinema_disposed');

        return session.roles();
      },

      search(...args) {
        if (disposed || !isActive())
          throw new Error('cinema_disposed');

        return session.search(...args);
      },

      setDJ(uid) {
        if (disposed || !isActive())
          throw new Error('cinema_disposed');

        return session.setDJ(uid);
      }
    };
  }

  const exported = {
    createCinemaView
  };

  if (common) {
    module.exports = exported;
  } else {
    window.LidyaCinemaView = exported;
  }
})();
