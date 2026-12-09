(() => {
  'use strict';

  const Player =
    typeof module !== 'undefined' && module.exports
      ? require('./room-cinema-player.js')
      : window.LidyaCinemaPlayer;

  function createSession({
    roomId,
    api,
    getSocket,
    isActive = () => true,
    onState = () => {},
    onError = () => {}
  }) {
    const requestedRoom = String(roomId);

    let canonicalRoom = null;
    let client = Player.createCinemaAPI({
      api, roomId: requestedRoom
    });

    let gate = null;
    let disposed = false;
    let blocked = false;
    let suspended = false;
    const closedSockets = new WeakSet();
    let generation = 0;
    let pending = null;
    let writing = false;
    let acceptedWrites = 0;
    let subscribedSocket = null;

    function valid() {
      return !disposed && !blocked && isActive();
    }

    function activeSocket() {
      if (suspended) return null;

      const ws = getSocket();

      if (!ws || ws.readyState !== 1 ||
          closedSockets.has(ws))
        return null;

      const id = String(ws.__erisRoomId || '');

      if (
        id !== requestedRoom &&
        id !== canonicalRoom
      ) return null;

      return ws;
    }

    function boundSocket() {
      const ws = activeSocket();

      return ws && ws === subscribedSocket
        ? ws : null;
    }

    function emit(state) {
      try { onState(state); } catch {}
    }

    function report(error) {
      try { onError(error); } catch {}
    }

    function invalidate() {
      generation++;
      gate?.reset();
      emit(null);
    }

    function subscribe() {
      if (!valid() || !gate) return false;

      const ws = activeSocket();

      if (!ws) return false;

      if (subscribedSocket &&
          subscribedSocket !== ws) {
        subscribedSocket = null;
        invalidate();
      }

      try {
        ws.send(JSON.stringify({
          type: 'cinema_sync'
        }));

        subscribedSocket = ws;
        return true;

      } catch {
        return false;
      }
    }

    async function refresh() {
      if (!valid() || !gate || !boundSocket())
        return null;

      const stamp = generation;
      const requestSocket = boundSocket();

      if (pending?.stamp === stamp)
        return pending.promise;

      const writesAtStart = acceptedWrites;

      const task = (async () => {
        try {
          const result = await client.playback();

          if (
            !valid() ||
            stamp !== generation ||
            boundSocket() !== requestSocket
          ) return null;

          if (
            acceptedWrites !== writesAtStart &&
            result?.activation_epoch !==
              gate.current()?.activation_epoch
          ) {
            if (pending?.stamp === stamp)
              pending.followup = true;

            return gate.current();
          }

          if (gate.accept(result, {
            allowEpochChange: true
          })) {
            emit(gate.current());
          }

          return gate.current();

        } catch (error) {
          if (
            valid() &&
            stamp === generation &&
            boundSocket() === requestSocket
          ) {
            invalidate();
            report(error);
          }

          return null;
        }
      })();

      pending = {
        stamp, promise: task
      };

      try {
        return await task;
      } finally {
        if (pending?.promise === task) {
          const followup = pending.followup;
          pending = null;

          if (
            followup &&
            valid() &&
            generation === stamp &&
            boundSocket() === requestSocket
          ) {
            refresh();
          }
        }
      }
    }

    function refreshHint() {
      if (!valid() || !boundSocket())
        return;

      if (pending?.stamp === generation) {
        pending.followup = true;
        return;
      }

      refresh();
    }

    async function start() {
      if (!valid() || gate)
        throw new Error('cinema_session_invalid');

      const info = await client.state();

      if (!valid())
        throw new Error('cinema_session_closed');

      if (info?.enabled !== true) {
        throw new Error('cinema_disabled');
      }

      if (
        typeof info.room_id !== 'string' ||
        !info.room_id ||
        info.room_id.length > 128
      ) {
        throw new Error('cinema_invalid_room');
      }

      canonicalRoom = info.room_id;

      client.dispose();

      client = Player.createCinemaAPI({
        api, roomId: canonicalRoom
      });

      gate = Player.createStateGate({
        roomId: canonicalRoom
      });

      subscribe();

      return refresh();
    }

    function receive(ws, message) {
      if (
        !valid() ||
        !gate ||
        ws !== activeSocket() ||
        ws !== subscribedSocket
      ) return false;

      if (message?.type === 'cinema_changed') {
        refreshHint();
        return true;
      }

      if (message?.type === 'cinema_state') {
        try {
          const next = Player.normalizeState(
            message.state,
            canonicalRoom
          );

          const current = gate.current();

          if (
            !current ||
            current.activation_epoch !==
              next.activation_epoch ||
            next.revision > current.revision
          ) {
            refreshHint();
          }

        } catch {}

        return true;
      }

      if (
        message?.type === 'cinema_sync_error'
      ) {
        if ([
          'cinema_disabled',
          'cinema_access_denied'
        ].includes(message.code)) {
          blocked = true;
          subscribedSocket = null;
          client.dispose();
          invalidate();
          report(new Error(message.code));
        }

        return true;
      }

      return false;
    }

    function setSuspended(value) {
      const next = value === true;

      if (!valid() || next === suspended)
        return Promise.resolve(null);

      suspended = next;

      if (suspended) {
        subscribedSocket = null;
        invalidate();
        return Promise.resolve(null);
      }

      if (subscribe())
        return refresh();

      return Promise.resolve(null);
    }

    function socketOpened(ws) {
      if (!valid() || ws !== activeSocket())
        return;

      if (subscribe())
        refresh();
    }

    function socketClosed(ws) {
      if (ws && typeof ws === 'object')
        closedSockets.add(ws);

      if (
        !valid() ||
        ws !== subscribedSocket
      ) return;

      subscribedSocket = null;
      invalidate();
    }

    async function command(action, fields = {}) {
      if (
        !valid() ||
        !boundSocket() ||
        !gate?.current()
      ) {
        throw new Error('cinema_sync_required');
      }

      if (writing)
        throw new Error('cinema_command_pending');

      const stamp = generation;
      const requestSocket = boundSocket();
      const expected = gate.current();
      writing = true;

      try {
        const result = await client.command(
          action,
          expected,
          fields
        );

        if (
          !valid() ||
          stamp !== generation ||
          boundSocket() !== requestSocket
        ) return null;

        if (
          result?.activation_epoch !==
            expected.activation_epoch ||
          gate.current()?.activation_epoch !==
            expected.activation_epoch
        ) {
          refreshHint();
          return null;
        }

        if (gate.accept(result)) {
          acceptedWrites++;
          emit(gate.current());
        }

        return gate.current();

      } catch (error) {
        if (
          valid() &&
          stamp === generation &&
          boundSocket() === requestSocket &&
          gate.current()?.activation_epoch ===
            expected.activation_epoch
        ) {
          refreshHint();
          report(error);
        }

        throw error;

      } finally {
        writing = false;
      }
    }

    async function guarded(run) {
      const ws = boundSocket();
      const state = gate?.current();

      if (!valid() || !ws || !state)
        throw new Error('cinema_sync_required');

      const stamp = generation;
      const epoch = state.activation_epoch;

      const result = await run();

      if (
        !valid() ||
        generation !== stamp ||
        boundSocket() !== ws ||
        gate?.current()?.activation_epoch !== epoch
      ) {
        throw new Error('cinema_stale_response');
      }

      return result;
    }

    return {
      start,
      receive,
      refresh,
      subscribe,
      command,
      socketOpened,
      socketClosed,
      setSuspended,
      isSuspended: () => suspended,

      current: () =>
        valid() && boundSocket()
          ? gate?.current() || null : null,

      roles: () =>
        guarded(() => client.roles()),

      search: (...args) =>
        guarded(() => client.search(...args)),

      setDJ: uid =>
        guarded(() => client.setDJ(uid)),

      dispose() {
        if (disposed) return;

        disposed = true;
        subscribedSocket = null;
        client.dispose();
        invalidate();
      }
    };
  }

  function installRoomBridge(win, doc) {
    let active = null;
    let timer = null;

    function close() {
      clearInterval(timer);
      timer = null;

      const previous = active;
      active = null;

      previous?.dispose();
    }

    function open({
      roomId, onState, onError
    }) {
      close();

      const id = String(roomId);
      const platform = win.ErisPlatform;
      const token = platform.getAccessToken?.();

      const isActive = () =>
        !!token &&
        platform.getAccessToken?.() === token &&
        String(win.ErisCurrentRoomId || '') === id;

      if (!isActive())
        throw new Error('cinema_room_inactive');

      const session = createSession({
        roomId: id,
        api: (path, options) =>
          platform.api(path, options),
        getSocket: () => win.__erisRoomSocket,
        isActive,
        onState,
        onError
      });

      active = session;

      if (doc.hidden ||
          win.navigator?.onLine === false)
        session.setSuspended(true);

      timer = setInterval(() => {
        if (!isActive()) {
          close();
          return;
        }

        if (doc.hidden ||
            win.navigator?.onLine === false) {
          session.setSuspended(true);
          return;
        }

        if (session.isSuspended()) {
          session.setSuspended(false);
          return;
        }

        if (session.subscribe())
          session.refresh();
      }, 15000);

      return {
        session,

        close() {
          if (active === session) close();
        },

        ready: session.start().catch(error => {
          if (active === session)
            close();

          throw error;
        })
      };
    }

    win.addEventListener(
      'erischat:room-closing',
      close
    );

    win.addEventListener(
      'erischat:room-closed',
      close
    );

    win.addEventListener(
      'erischat:room-opened',
      close
    );

    win.addEventListener(
      'erischat:auth',
      close
    );

    function updateAvailability() {
      if (!active) return;

      active.setSuspended(
        doc.hidden ||
        win.navigator?.onLine === false
      );
    }

    doc.addEventListener(
      'visibilitychange',
      updateAvailability
    );

    win.addEventListener(
      'offline',
      updateAvailability
    );

    win.addEventListener(
      'online',
      updateAvailability
    );

    win.addEventListener(
      'pagehide',
      close
    );

    return {
      open,
      close,

      receive: (ws, data) =>
        active?.receive(ws, data),

      socketOpened: ws =>
        active?.socketOpened(ws),

      socketClosed: ws =>
        active?.socketClosed(ws)
    };
  }

  const exported = {
    createSession,
    installRoomBridge
  };

  if (
    typeof module !== 'undefined' &&
    module.exports
  ) {
    module.exports = exported;
  } else {
    window.LidyaCinemaRoom =
      installRoomBridge(window, document);
  }
})();
