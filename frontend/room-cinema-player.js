(() => {
  'use strict';

  const VIDEO = /^[A-Za-z0-9_-]{11}$/;
  const EPOCH = /^[A-Za-z0-9_-]{16,64}$/;

  function normalizeState(value, roomId) {
    if (!value || typeof value !== 'object') {
      throw new Error('cinema_invalid_state');
    }

    if (
      value.room_id !== roomId ||
      typeof value.activation_epoch !== 'string' ||
      !EPOCH.test(value.activation_epoch) ||
      !Number.isSafeInteger(value.revision) ||
      value.revision < 0 ||
      !Number.isFinite(value.server_now) ||
      value.server_now < 0 ||
      value.server_now > 1e12 ||
      !Number.isFinite(value.position) ||
      value.position < 0 ||
      typeof value.playing !== 'boolean' ||
      typeof value.ended !== 'boolean'
    ) {
      throw new Error('cinema_invalid_state');
    }

    if (value.video_id === null) {
      if (
        value.duration_seconds !== null ||
        value.position !== 0 ||
        value.playing ||
        value.ended
      ) {
        throw new Error('cinema_invalid_state');
      }
    } else {
      if (
        typeof value.video_id !== 'string' ||
        !VIDEO.test(value.video_id) ||
        !Number.isInteger(value.duration_seconds) ||
        value.duration_seconds < 1 ||
        value.duration_seconds > 86400 ||
        value.position > value.duration_seconds ||
        value.ended !== (
          value.position >= value.duration_seconds
        ) ||
        (value.ended && value.playing)
      ) {
        throw new Error('cinema_invalid_state');
      }
    }

    return Object.freeze({
      room_id: value.room_id,
      activation_epoch: value.activation_epoch,
      revision: value.revision,
      server_now: value.server_now,
      video_id: value.video_id,
      duration_seconds: value.duration_seconds,
      position: value.position,
      playing: value.playing,
      ended: value.ended
    });
  }

  function createStateGate({
    roomId,
    clock = () => performance.now()
  }) {
    let state = null;
    let receivedAt = 0;

    function accept(payload, {
      allowEpochChange = false
    } = {}) {
      const next = normalizeState(
        payload, roomId
      );

      if (state) {
        if (
          next.activation_epoch !==
          state.activation_epoch
        ) {
          if (!allowEpochChange) return false;

        } else {
          if (next.revision < state.revision)
            return false;

          if (
            next.revision === state.revision &&
            next.server_now <= state.server_now
          ) return false;
        }
      }

      state = next;
      receivedAt = clock();

      return true;
    }

    function current() {
      if (!state) return null;

      if (state.video_id === null)
        return {...state};

      const elapsed = state.playing
        ? Math.max(
            0, (clock() - receivedAt) / 1000
          )
        : 0;

      const position = Math.min(
        state.duration_seconds,
        state.position + elapsed
      );

      const ended =
        position >= state.duration_seconds;

      return {
        ...state,
        position,
        ended,
        playing: state.playing && !ended
      };
    }

    return {
      accept,
      current,

      reset() {
        state = null;
        receivedAt = 0;
      }
    };
  }

  function createCinemaAPI({api, roomId}) {
    if (
      typeof api !== 'function' ||
      typeof roomId !== 'string' ||
      !roomId ||
      roomId.length > 128
    ) {
      throw new Error('cinema_invalid_room');
    }

    const base =
      '/rooms/' +
      encodeURIComponent(roomId) +
      '/cinema';

    let disposed = false;
    const pending = new Set();

    async function request(
      path, method = 'GET', body
    ) {
      if (disposed)
        throw new Error('cinema_disposed');

      const controller = new AbortController();

      pending.add(controller);

      const timer = setTimeout(
        () => controller.abort(),
        15000
      );

      try {
        const result = await api(
          base + path,
          {
            method,
            signal: controller.signal,
            ...(body === undefined ? {} : {
              body: JSON.stringify(body)
            })
          }
        );

        if (disposed || controller.signal.aborted)
          throw new Error('cinema_disposed');

        return result;

      } finally {
        clearTimeout(timer);
        pending.delete(controller);
      }
    }

    function command(action, state, fields = {}) {
      const clean = normalizeState(
        state, roomId
      );

      if (![
        'load', 'play', 'pause',
        'seek', 'clear'
      ].includes(action)) {
        throw new Error('cinema_invalid_action');
      }

      const body = {
        action,
        expected_epoch: clean.activation_epoch,
        expected_revision: clean.revision
      };

      const allowed = action === 'load'
        ? ['video_id']
        : action === 'seek'
          ? ['position']
          : [];

      if (
        Object.keys(fields).length !== allowed.length ||
        Object.keys(fields).some(
          key => !allowed.includes(key)
        )
      ) {
        throw new Error('cinema_invalid_fields');
      }

      if (action === 'load') {
        if (
          typeof fields.video_id !== 'string' ||
          !VIDEO.test(fields.video_id)
        ) {
          throw new Error('cinema_invalid_video');
        }

        body.video_id = fields.video_id;
      }

      if (action === 'seek') {
        if (
          !Number.isFinite(fields.position) ||
          fields.position < 0 ||
          clean.video_id === null ||
          fields.position > clean.duration_seconds
        ) {
          throw new Error('cinema_invalid_position');
        }

        body.position = fields.position;
      }

      return request(
        '/playback', 'POST', body
      );
    }

    return {
      state: () => request(''),

      mode: () => request('/mode'),

      setMode(active, state) {
        if (
          typeof active !== 'boolean' ||
          state?.can_manage !== true ||
          !EPOCH.test(state.activation_epoch || '') ||
          !Number.isSafeInteger(state.revision) ||
          state.revision < 0 ||
          state.revision >= Number.MAX_SAFE_INTEGER
        ) {
          throw new Error('cinema_invalid_mode');
        }

        return request('/mode', 'PUT', {
          active,
          expected_epoch: state.activation_epoch,
          expected_revision: state.revision
        });
      },

      roles: () => request('/roles'),
      playback: () => request('/playback'),

      search(query, category = 'all', language = 'tr') {
        return request('/search', 'POST', {
          query, category, language
        });
      },

      setDJ(userId) {
        return request('/dj', 'PUT', {
          user_id: userId
        });
      },

      command,

      dispose() {
        disposed = true;

        for (const controller of pending)
          controller.abort();

        pending.clear();
      }
    };
  }

  function createPlayerAdapter({
    player,
    roomId,
    isVisible = () => false
  }) {
    let disposed = false;
    let consent = false;
    let applied = null;

    function apply(payload, {
      force = false
    } = {}) {
      if (disposed) return false;

      const state = normalizeState(
        payload, roomId
      );

      if (!isVisible()) {
        player.pauseVideo();
        applied = null;

        return false;
      }

      if (
        applied &&
        state.activation_epoch === applied.activation_epoch &&
        state.revision < applied.revision
      ) return false;

      if (
        applied &&
        applied.activation_epoch === state.activation_epoch &&
        applied.revision === state.revision &&
        !force
      ) return false;

      if (state.video_id === null) {
        player.stopVideo();
        applied = state;
        return true;
      }

      const changed =
        !applied ||
        applied.video_id !== state.video_id ||
        applied.activation_epoch !==
          state.activation_epoch;

      const video = {
        videoId: state.video_id,
        startSeconds: state.position
      };

      if (!consent) {
        // Cueing does not initiate playback.
        player.cueVideoById(video);

      } else if (!state.playing) {
        // Seeking from a cued player may start playback.
        if (!changed)
          player.pauseVideo();

        player.cueVideoById(video);

      } else if (changed) {
        player.loadVideoById(video);

      } else {
        player.seekTo(state.position, true);
        player.playVideo();
      }

      applied = state;

      return true;
    }

    function reconcile(payload) {
      if (disposed || !consent ||
          !applied || !isVisible())
        return false;

      const state = normalizeState(
        payload, roomId
      );

      if (
        state.activation_epoch !==
          applied.activation_epoch ||
        state.revision !== applied.revision ||
        state.video_id !== applied.video_id ||
        state.server_now < applied.server_now ||
        state.video_id === null
      ) return false;

      if (
        typeof player.getCurrentTime !== 'function' ||
        typeof player.getPlayerState !== 'function'
      ) return false;

      const local = player.getCurrentTime();
      const playerState = player.getPlayerState();

      if (!Number.isFinite(local))
        return false;

      if (state.ended) {
        if (playerState === 1 ||
            playerState === 3)
          player.pauseVideo();

        return true;
      }

      if (!state.playing) {
        if (playerState === 1 ||
            playerState === 3)
          player.pauseVideo();

        return true;
      }

      // Let the current buffering operation finish.
      if (playerState === 3)
        return false;

      const drift = Math.abs(
        local - state.position
      );

      if (playerState === 1 && drift <= 2)
        return false;

      if (playerState === 1 ||
          playerState === 2) {
        if (drift > 2)
          player.seekTo(state.position, true);

        if (playerState === 2)
          player.playVideo();

        return true;
      }

      if ([-1, 0, 5].includes(playerState)) {
        player.loadVideoById({
          videoId: state.video_id,
          startSeconds: state.position
        });

        return true;
      }

      return false;
    }

    return {
      apply,
      reconcile,

      joinPlayback(state) {
        if (disposed || !isVisible())
          return false;

        consent = true;

        return apply(state, {force: true});
      },

      leavePlayback() {
        consent = false;
        applied = null;

        if (!disposed)
          player.stopVideo();
      },

      dispose() {
        if (disposed) return;

        disposed = true;
        consent = false;
        applied = null;
        player.destroy();
      }
    };
  }

  const exported = {
    normalizeState,
    createStateGate,
    createCinemaAPI,
    createPlayerAdapter
  };

  if (
    typeof module !== 'undefined' &&
    module.exports
  ) {
    module.exports = exported;
  } else {
    window.LidyaCinemaPlayer = exported;
  }
})();
