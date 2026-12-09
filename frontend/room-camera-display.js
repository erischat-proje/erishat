(() => {
  'use strict';

  function createDisplay({
    modules: m, sdk, room, userId,
    getSlots, getContainer,
    isBlocked = () => false,
    isActive = () => true
  }) {
    let disposed = false;

    const active = () => !disposed && isActive();

    const localRegistry =
      m.LidyaCameraVideo.createVideoRegistry();

    const remoteRegistry =
      m.LidyaCameraVideo.createVideoRegistry();

    const preview =
      m.LidyaCameraPreview.createPreview({
        sdk,
        registry: localRegistry,
        userId,
        getContainer,
        isActive: active
      });

    const remote =
      m.LidyaCameraRemote.createRemote({
        sdk,
        registry: remoteRegistry,
        getContainer,
        isBlocked,
        isActive: active
      });

    const subscriptions =
      m.LidyaCameraSubscriptions.createSubscriptions({
        sdk, room, isBlocked,
        isActive: active
      });

    const combined = {
      offline() {
        subscriptions.clear();
      },

      sync(target, slots) {
        if (!active()) return this.clear();

        try {
          subscriptions.sync(slots);
          preview.sync(target, slots);

          remote.sync(target, slots.filter(
            slot => slot.user_id !== userId
          ));

        } catch {
          subscriptions.clear();
          this.clear();
        }
      },

      clear() {
        preview.clear();
        remote.clear();
      },

      dispose() {
        preview.dispose();
        remote.dispose();
      }
    };

    const events =
      m.LidyaCameraEvents.createEvents({
        sdk,
        room,
        remote: combined,
        getSlots,
        isActive: active
      });

    const localEvents = [
      sdk.RoomEvent.LocalTrackPublished,
      sdk.RoomEvent.LocalTrackUnpublished,
      sdk.RoomEvent.TrackPublished
    ].filter(Boolean);

    function refresh() {
      if (active()) events.refresh();
    }

    for (const event of localEvents)
      room.on(event, refresh);

    return {
      refresh,

      dispose() {
        if (disposed) return;
        disposed = true;

        for (const event of localEvents)
          room.off(event, refresh);

        subscriptions.dispose();
        events.dispose();
        localRegistry.clear();
        remoteRegistry.clear();
      }
    };
  }

  const exported = {createDisplay};

  if (typeof module !== 'undefined' && module.exports)
    module.exports = exported;
  else window.LidyaCameraDisplay = exported;
})();
