(() => {
  'use strict';

  function createRequests({api, userId, isActive = () => true}) {
    const pending = new Set();

    let disposed = false;
    let requests = [];

    function update(rows) {
      if (disposed || !isActive()) return [];

      requests = (Array.isArray(rows) ? rows : [])
        .filter(row =>
          row &&
          typeof row.id === 'string' &&
          row.status === 'pending' &&
          ['invite', 'join'].includes(row.kind) &&
          row.recipient_id === userId &&
          Date.parse(row.expires_at) > Date.now()
        ).slice(0, 30);

      return requests.slice();
    }

    function incoming() {
      return requests.filter(row =>
        Date.parse(row.expires_at) > Date.now()
      );
    }

    async function decide(id, accept) {
      if (disposed || !isActive() ||
          typeof accept !== 'boolean' ||
          pending.has(id)) return false;

      if (!incoming().some(row => row.id === id))
        return false;

      pending.add(id);

      try {
        await api.decide(id, accept);

        if (disposed || !isActive()) return false;

        requests = requests.filter(
          row => row.id !== id
        );

        return true;

      } finally {
        pending.delete(id);
      }
    }

    return {
      update,
      incoming,
      decide,

      dispose() {
        disposed = true;
        requests = [];
        pending.clear();
      }
    };
  }

  const exported = {createRequests};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraRequests = exported;
  }
})();
