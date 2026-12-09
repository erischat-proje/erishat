(() => {
  'use strict';

  const MAX_CAMERAS = 6;

  function layoutSize(count) {
    if (!Number.isInteger(count) ||
        count < 0 || count > MAX_CAMERAS) {
      throw new Error('Invalid camera count');
    }

    if (count <= 1) return 1;
    if (count === 2) return 2;
    if (count <= 4) return 4;
    return 6;
  }

  function normalizeSlots(slots) {
    if (!Array.isArray(slots) ||
        slots.length > MAX_CAMERAS) {
      throw new Error('Invalid camera slots');
    }

    const numbers = new Set();
    const users = new Set();

    const result = slots.map(slot => {
      const number = slot?.slot_number;
      const id = slot?.user_id;

      if (!Number.isInteger(number) ||
          number < 0 || number >= MAX_CAMERAS ||
          typeof id !== 'string' || !id ||
          numbers.has(number) || users.has(id)) {
        throw new Error('Invalid camera slot');
      }

      numbers.add(number);
      users.add(id);

      return {
        slot_number: number,
        user_id: id,
        is_host: number === 0,
        camera_enabled: slot.camera_enabled === true
      };
    });

    if (result.length && !numbers.has(0)) {
      throw new Error('Host required');
    }

    return result.sort(
      (a, b) => a.slot_number - b.slot_number
    );
  }

  function buildLayout(slots) {
    const active = normalizeSlots(slots);
    const size = layoutSize(active.length);

    return {
      size,
      columns: size === 1 ? 1 : 2,
      rows: size <= 2 ? 1 : size / 2,
      slots: Array.from(
        {length: size},
        (_, i) => active[i] || null
      )
    };
  }

  function buildBroadcastLayout(slots) {
    const active = normalizeSlots(slots).filter(
      slot => slot.camera_enabled === true
    );

    const count = active.length;

    return {
      size: count,
      columns: count <= 1 ? 1 : 2,
      rows: Math.max(1, Math.ceil(count / 2)),
      slots: active
    };
  }

  const exported = {
    MAX_CAMERAS,
    layoutSize,
    normalizeSlots,
    buildLayout,
    buildBroadcastLayout
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraLayout = exported;
  }
})();
