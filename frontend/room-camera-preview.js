(() => {
  'use strict';

  function createPreview({
    sdk, registry, userId, getContainer,
    isActive = () => true
  }) {
    let disposed = false;

    function clear() {
      registry.clear();
    }

    function sync(room, slots) {
      if (disposed || !isActive()) {
        clear();
        return false;
      }

      const slot = Array.isArray(slots)
        ? slots.find(s => s.user_id === userId)
        : null;

      const local = room?.localParticipant;

      if (!slot?.camera_enabled ||
          local?.identity !== userId) {
        clear();
        return false;
      }

      const pub = local.getTrackPublication(
        sdk.Track.Source.Camera
      );

      const track = pub?.track;
      const container = getContainer(userId);

      if (!container ||
          pub?.isMuted === true ||
          track?.kind !== 'video' ||
          track.mediaStreamTrack?.enabled !== true) {
        clear();
        return false;
      }

      registry.attach(userId, track, container);
      registry.retain([userId]);

      return true;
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

  const exported = {createPreview};

  if (typeof module !== 'undefined' && module.exports)
    module.exports = exported;
  else window.LidyaCameraPreview = exported;
})();
