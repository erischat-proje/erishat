(() => {
  'use strict';

  function createVideoRegistry({
    makeVideo = () => document.createElement('video')
  } = {}) {
    const entries = new Map();

    function detach(userId) {
      const entry = entries.get(userId);

      if (!entry) return false;

      entries.delete(userId);

      try { entry.video.pause(); } catch {}
      try { entry.track.detach(entry.video); } catch {}
      try { entry.video.srcObject = null; } catch {}
      try { entry.video.remove(); } catch {}

      return true;
    }

    function attach(userId, track, container) {
      if (typeof userId !== 'string' || !userId ||
          !track || track.kind !== 'video' ||
          !container) {
        throw new Error('Invalid camera attachment');
      }

      const previous = entries.get(userId);

      if (previous?.track === track) {
        if (previous.video.parentNode !== container) {
          container.appendChild(previous.video);
        }

        return previous.video;
      }

      detach(userId);

      const video = makeVideo();

      video.autoplay = true;
      video.playsInline = true;
      video.muted = true;

      video.setAttribute('playsinline', '');
      video.className = 'lc-camera-video';

      try {
        track.attach(video);
        container.appendChild(video);

        entries.set(userId, {track, video});

        return video;
      } catch (error) {
        try { track.detach(video); } catch {}
        try { video.srcObject = null; } catch {}
        try { video.remove(); } catch {}

        throw error;
      }
    }

    function retain(userIds) {
      const allowed = new Set(userIds);

      for (const id of entries.keys()) {
        if (!allowed.has(id)) detach(id);
      }
    }

    function clear() {
      for (const id of entries.keys()) detach(id);
    }

    return {
      attach,
      detach,
      retain,
      clear,
      size: () => entries.size
    };
  }

  const exported = {createVideoRegistry};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraVideo = exported;
  }
})();
