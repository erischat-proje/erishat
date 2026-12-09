(() => {
  'use strict';

  function createEvents({
    sdk, room, remote, getSlots,
    isActive = () => true
  }) {
    let disposed = false;
    let online = true;
    let queued = false;

    const listeners = [];

    function refresh() {
      if (disposed || !online || !isActive()) {
        remote.clear();
        return 0;
      }

      try {
        return remote.sync(room, getSlots());
      } catch {
        remote.clear();
        return 0;
      }
    }

    function schedule() {
      if (disposed || queued || !online) return;

      queued = true;

      Promise.resolve().then(() => {
        queued = false;
        if (!disposed) refresh();
      });
    }

    function listen(name, handler) {
      const event = sdk.RoomEvent[name];

      if (!event) return;

      room.on(event, handler);
      listeners.push([event, handler]);
    }

    for (const name of [
      'TrackSubscribed',
      'TrackUnmuted',
      'ParticipantConnected'
    ]) {
      listen(name, schedule);
    }

    for (const name of [
      'TrackUnsubscribed',
      'TrackUnpublished',
      'TrackMuted',
      'ParticipantDisconnected'
    ]) {
      listen(name, () => {
        remote.clear();
        schedule();
      });
    }

    listen('Reconnecting', () => {
      online = false;
      try { remote.offline?.(); } catch {}
      remote.clear();
    });

    listen('Reconnected', () => {
      online = true;
      schedule();
    });

    listen('Disconnected', () => {
      online = false;
      try { remote.offline?.(); } catch {}
      remote.clear();
    });

    return {
      refresh,

      dispose() {
        if (disposed) return;

        disposed = true;

        for (const [event, handler] of listeners) {
          room.off(event, handler);
        }

        listeners.length = 0;
        remote.dispose();
      }
    };
  }

  const exported = {createEvents};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraEvents = exported;
  }
})();
