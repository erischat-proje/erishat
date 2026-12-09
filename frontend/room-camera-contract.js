(() => {
  'use strict';

  function normalizeState(raw, roomId, layout) {
    if (!raw || typeof raw.enabled !== 'boolean')
      return null;

    if (raw.enabled === false) {
      return {
        enabled: false,
        mode: 'voice',
        canManage: false,
        slots: [],
        requests: []
      };
    }

    if (raw.room_id !== roomId ||
        !['voice', 'camera'].includes(raw.mode) ||
        raw.max_cameras !== 6 ||
        raw.max_guests !== 5 ||
        typeof raw.can_manage !== 'boolean' ||
        typeof raw.requests_enabled !== 'boolean')
      return null;

    const result = {
      enabled: true,
      roomId,
      mode: raw.mode,
      canManage: raw.can_manage,
      requestsEnabled: raw?.enabled === true && raw.requests_enabled === true,
      canRequest: false,
      slots: [],
      requests: []
    };

    if (raw.mode === 'voice') return result;

    if (!Array.isArray(raw.slots) ||
        !Array.isArray(raw.requests) ||
        raw.requests.length > 30 ||
        raw.slots.length > 6)
      return null;

    if (raw.slots.some(slot =>
      !slot || typeof slot.camera_enabled !== 'boolean'
    )) return null;

    try {
      result.cameraMicEnabled =
        raw.camera_mic_enabled === true;

      result.cameraMicAllowed =
        result.cameraMicEnabled &&
        raw.camera_mic_allowed === true;

      if (result.cameraMicEnabled) {
        if (typeof raw.camera_mic_allowed !== 'boolean')
          return null;

        if (raw.slots.some(slot =>
          typeof slot.microphone_muted !== 'boolean'
        )) return null;
      }

      const mutedUsers = new Set(
        raw.slots.filter(
          slot => slot.microphone_muted === true
        ).map(slot => slot.user_id)
      );

      result.slots = layout.normalizeSlots(
        raw.slots
      ).map(slot => ({
        ...slot,
        microphoneMuted: mutedUsers.has(slot.user_id)
      }));

      const host = result.slots.some(
        slot => slot.slot_number === 0
      );

      if (raw.host_reserved !== host ||
          raw.available_slots !== 6 - result.slots.length ||
          raw.layout !== layout.layoutSize(result.slots.length))
        return null;

      result.requests = raw.requests.slice();

      result.canRequest =
        raw.requests_enabled === true &&
        host && raw.available_slots > 0;

      return result;

    } catch {
      return null;
    }
  }

  const exported = {normalizeState};

  if (typeof module !== 'undefined' && module.exports)
    module.exports = exported;
  else window.LidyaCameraContract = exported;
})();
