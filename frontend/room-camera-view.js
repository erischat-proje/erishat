(() => {
  'use strict';

  function createView({
    roomId, userId, layout, normalizeState,
    grid, requests, requestPanel, rtc,
    renderControls,
    onSlots = () => {}
  }) {
    let model = null;
    let disposed = false;

    function state() {
      const local = rtc.state(roomId);

      const slot = model?.slots.find(
        item => item.user_id === userId
      );

      return {
        enabled: model?.enabled === true,
        mode: model?.mode || 'voice',
        canManage: model?.canManage === true,
        requestsEnabled: model?.requestsEnabled === true,
        canRequest: model?.canRequest === true,
        hasSlot: Boolean(slot),

        joinPending: Boolean(
          model?.requests?.some(row =>
            row.kind === 'join' &&
            row.status === 'pending' &&
            row.requester_id === userId &&
            Date.parse(row.expires_at) > Date.now()
          )
        ),
        cameraMicEnabled:
          model?.cameraMicEnabled === true,
        cameraMicAllowed:
          model?.cameraMicEnabled === true &&
          model?.cameraMicAllowed === true &&
          Boolean(slot) &&
          slot.microphoneMuted !== true,
        camera: local.camera === true,
        pending: local.pending === true
      };
    }

    function stopCamera() {
      const local = rtc.state(roomId);

      if (local.camera || local.pending) {
        Promise.resolve(rtc.stop(roomId))
          .catch(() => {});
      }
    }

    function clear() {
      model = null;

      stopCamera();
      onSlots([]);
      grid.clear();
      requests.update([]);
      requestPanel.render();
      renderControls();
    }

    function apply(raw) {
      if (disposed) return false;

      const next = normalizeState(
        raw, roomId, layout
      );

      if (!next?.enabled) {
        clear();
        return false;
      }

      model = next;

      if (model.mode !== 'camera') {
        stopCamera();
        onSlots([]);
        grid.clear();
      } else {
        const local = rtc.state(roomId);
        const slot = model.slots.find(
          item => item.user_id === userId
        );

        if (!slot ||
            (local.camera === true &&
             local.pending !== true &&
             slot.camera_enabled !== true)) {
          stopCamera();
        }

        if (!grid.render(model.slots)) {
          clear();
          return false;
        }

        onSlots(model.slots);
      }

      requests.update(model.requests);
      requestPanel.render();
      renderControls();

      return true;
    }

    return {
      apply,
      state,
      slots: () => model?.slots.slice() || [],

      dispose() {
        if (disposed) return;

        clear();
        disposed = true;
        requests.dispose();
        requestPanel.dispose();
        grid.dispose();
      }
    };
  }

  const exported = {createView};

  if (typeof module !== 'undefined' && module.exports)
    module.exports = exported;
  else window.LidyaCameraView = exported;
})();
