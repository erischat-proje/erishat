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
    let generation = 0;
    let pending = null;
    let writing = false;
    let subscribedSocket = null;

    function valid() {
      return !disposed && isActive();
    }

    function activeSocket() {
      const ws = getSocket();

      if (!ws || ws.readyState !== 1)
        return null;

      const id = String(ws.__erisRoomId || '');

      if (
        id !== requestedRoom &&
        id !== canonicalRoom
      ) return null;

      return ws;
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
      if (!valid() || !gate || !activeSocket())
        return null;

      const stamp = generation;
      const requestSocket = activeSocket();

      if (pending?.stamp === stamp)
        return pending.promise;

      const task = (async () => {
        try {
          const result = await client.playback();

          if (
            !valid() ||
            stamp !== generation ||
            activeSocket() !== requestSocket
          ) return null;

          if (gate.accept(result, {
            allowEpochChange: true
          })) {
            emit(gate.current());
          }

          return gate.current();

        } catch (error) {
          if (
            valid() &&
            stamp === generation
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
        if (pending?.promise === task)
          pending = null;
      }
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
        refresh();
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
            refresh();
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
          invalidate();
          report(new Error(message.code));
        }

        return true;
      }

      return false;
    }

    function socketOpened(ws) {
      if (!valid() || ws !== activeSocket())
        return;

      if (subscribedSocket !== ws)
        invalidate();

      subscribe();
      refresh();
    }

    function socketClosed(ws) {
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
        !activeSocket() ||
        !gate?.current()
      ) {
        throw new Error('cinema_sync_required');
      }

      if (writing)
        throw new Error('cinema_command_pending');

      const stamp = generation;
      const requestSocket = activeSocket();
      writing = true;

      try {
        const result = await client.command(
          action,
          gate.current(),
          fields
        );

        if (
          !valid() ||
          stamp !== generation ||
          activeSocket() !== requestSocket
        ) return null;

        if (gate.accept(result)) {
          emit(gate.current());
        }

        return gate.current();

      } catch (error) {
        if (valid() && stamp === generation) {
          refresh();
          report(error);
        }

        throw error;

      } finally {
        writing = false;
      }
    }

    return {
      start,
      receive,
      refresh,
      subscribe,
      command,
      socketOpened,
      socketClosed,

      current: () =>
        valid() ? gate?.current() || null : null,

      roles: () => {
        if (!valid() || !gate)
          throw new Error('cinema_sync_required');
        return client.roles();
      },

      search: (...args) => {
        if (!valid() || !gate)
          throw new Error('cinema_sync_required');
        return client.search(...args);
      },

      setDJ: uid => {
        if (!valid() || !gate)
          throw new Error('cinema_sync_required');
        return client.setDJ(uid);
      },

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

      timer = setInterval(() => {
        if (!isActive()) {
          close();
          return;
        }

        if (doc.hidden) return;

        session.subscribe();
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
      'erischat:room-closed',
      close
    );

    win.addEventListener(
      'erischat:room-opened',
      close
    );

    doc.addEventListener(
      'visibilitychange',
      () => {
        if (!doc.hidden && active) {
          active.subscribe();
          active.refresh();
        }
      }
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
