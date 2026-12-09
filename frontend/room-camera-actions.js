(() => {
  'use strict';

  function createActions({
    api, rtc, roomId, userId,
    getState, refresh, getSlots = () => [],
    pausePolling = () => () => {},
    isActive = () => true
  }) {
    let busy = false;

    async function run(check, action) {
      if (busy || !isActive() || !check(getState()))
        return false;

      busy = true;

      try {
        const resume = pausePolling();
        let result;

        try {
          result = await action();
        } finally {
          resume();
        }

        if (!isActive()) return false;

        await refresh();

        return isActive() && result !== false;

      } finally {
        busy = false;
      }
    }

    const owner = s =>
      s.enabled && s.canManage;

    const camera = s =>
      s.enabled && s.mode === 'camera';

    const reserved = s =>
      camera(s) && s.hasSlot;

    return {
      setMode: mode => run(
        s => owner(s) &&
          ['voice','camera'].includes(mode),
        () => api.setMode(mode)
      ),

      setRequestsEnabled: enabled => run(
        s => owner(s) && camera(s) &&
          typeof enabled === 'boolean',
        () => api.setRequestsEnabled(enabled)
      ),

      reserveHost: () => run(
        s => owner(s) && camera(s) && !s.hasSlot,
        () => api.reserveHost()
      ),

      startHost: () => run(
        s => owner(s) && camera(s) &&
          !s.hasSlot && !s.pending,
        async () => {
          const reserved = await api.reserveHost();

          if (reserved === false || !isActive())
            return false;

          return rtc.start(roomId);
        }
      ),

      joinRequest: () => run(
        s => camera(s) && !s.canManage &&
          !s.hasSlot && s.canRequest &&
          !s.joinPending,
        () => api.joinRequest()
      ),

      invite: id => run(
        s => owner(s) && reserved(s) &&
          typeof id === 'string' &&
          id.length > 0 && id.length <= 64 &&
          id !== userId &&
          getSlots().length < 6 &&
          !getSlots().some(slot => slot.user_id === id),
        () => api.invite(id)
      ),

      start: () => run(
        s => reserved(s) && !s.camera && !s.pending,
        () => rtc.start(roomId)
      ),

      stop: () => run(
        s => s.camera || s.pending,
        () => rtc.stop(roomId)
      ),

      switchCamera: () => run(
        s => reserved(s) && s.camera && !s.pending,
        () => rtc.switchCamera(roomId)
      ),

      leave: () => run(reserved, async () => {
        // Stop capture locally before releasing
        // the canonical server reservation.

        try {
          await rtc.stopMicrophone?.(roomId);
        } catch {}

        if (!isActive()) return false;

        try {
          await rtc.stop(roomId);
        } catch {}

        if (!isActive()) return false;

        // Server revocation is mandatory even when
        // local media cleanup encounters an error.
        return api.remove(userId);
      }),

      moderateMicrophone: (id, muted) => run(
        s => owner(s) &&
          camera(s) &&
          s.cameraMicEnabled === true &&
          typeof muted === 'boolean' &&
          typeof id === 'string' &&
          id.length > 0 && id.length <= 64 &&
          id !== userId &&
          getSlots().some(slot =>
            slot.user_id === id &&
            slot.is_host !== true
          ),
        () => api.moderateMicrophone(id, muted)
      ),

      remove: id => run(
        s => owner(s) && camera(s) &&
          typeof id === 'string' &&
          id.length > 0 && id.length <= 64 &&
          id !== userId &&
          getSlots().some(slot =>
            slot.user_id === id && slot.is_host !== true
          ),
        () => api.remove(id)
      )
    };
  }

  const exported = {createActions};

  if (typeof module !== 'undefined' && module.exports)
    module.exports = exported;
  else window.LidyaCameraActions = exported;
})();
