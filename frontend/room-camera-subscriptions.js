(() => {
  'use strict';

  function createSubscriptions({
    sdk, room,
    isBlocked = () => false,
    isActive = () => true
  }) {
    let disposed = false;

    function desired(pub, enabled) {
      if (typeof pub.setSubscribed !== 'function')
        return;

      if (pub.isDesired !== enabled)
        pub.setSubscribed(enabled);
    }

    function sync(slots = []) {
      if (disposed) return;

      const allowed = new Set();

      if (isActive() &&
          Array.isArray(slots) &&
          slots.length <= 6) {
        for (const slot of slots) {
          if (slot?.camera_enabled === true &&
              typeof slot.user_id === 'string')
            allowed.add(slot.user_id);
        }
      }

      for (const person of
        room.remoteParticipants?.values() || []) {

        const publications = [
          ...(person.trackPublications?.values() || [])
        ];

        const cameras = publications.filter(pub =>
          pub.kind === 'video' &&
          pub.source === sdk.Track.Source.Camera
        );

        const permitted =
          allowed.has(person.identity) &&
          !isBlocked(person.identity) &&
          cameras.length === 1;

        for (const pub of publications) {
          if (pub.kind === 'audio') {
            desired(pub, true);
          } else {
            desired(
              pub,
              permitted && pub === cameras[0]
            );
          }
        }
      }
    }

    return {
      sync,
      clear: () => sync([]),

      dispose() {
        if (disposed) return;
        sync([]);
        disposed = true;
      }
    };
  }

  const exported = {createSubscriptions};

  if (typeof module !== 'undefined' && module.exports)
    module.exports = exported;
  else window.LidyaCameraSubscriptions = exported;
})();
