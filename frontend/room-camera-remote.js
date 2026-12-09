(() => {
  'use strict';

  function createRemote({
    sdk,
    registry,
    getContainer,
    isBlocked = () => false,
    isActive = () => true
  }) {
    let disposed = false;

    function clear() {
      registry.clear();
    }

    function sync(room, slots) {
      if (disposed || !isActive() ||
          !Array.isArray(slots) ||
          slots.length > 6) {
        clear();
        return 0;
      }

      const allowed = new Set();
      const seen = new Set();

      for (const slot of slots) {
        const id = slot?.user_id;

        if (typeof id !== 'string' ||
            !id || seen.has(id)) {
          clear();
          return 0;
        }

        seen.add(id);
      }

      for (const slot of slots) {
        const id = slot.user_id;

        if (slot.camera_enabled !== true ||
            isBlocked(id)) continue;

        const participant =
          room.remoteParticipants?.get(id);

        if (!participant ||
            participant.identity !== id) continue;

        const publications = Array.from(
          participant.trackPublications?.values() || []
        ).filter(pub =>
          pub.source === sdk.Track.Source.Camera &&
          pub.isSubscribed === true &&
          pub.isMuted !== true &&
          pub.track?.kind === 'video'
        );

        if (publications.length !== 1) continue;

        const container = getContainer(id);

        if (!container) continue;

        try {
          registry.attach(
            id, publications[0].track, container
          );

          allowed.add(id);

        } catch {
          registry.detach(id);
        }
      }

      registry.retain(Array.from(allowed));

      return allowed.size;
    }

    return {
      sync,
      clear,

      dispose() {
        disposed = true;
        clear();
      }
    };
  }

  const exported = {createRemote};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraRemote = exported;
  }
})();
