(() => {
  'use strict';

  function createCameraAPI({api, roomId}) {
    if (typeof api !== 'function' ||
        typeof roomId !== 'string' || !roomId) {
      throw new Error('Invalid camera API');
    }

    const base =
      '/rooms/' + encodeURIComponent(roomId) + '/camera';

    async function request(path, method, body) {
      const controller = new AbortController();

      const timer = setTimeout(
        () => controller.abort(), 12000
      );

      try {
        return await api(base + path, {
          method,
          signal: controller.signal,
          ...(body === undefined ? {} : {
            body: JSON.stringify(body)
          })
        });
      } finally {
        clearTimeout(timer);
      }
    }

    async function authorize(enabled) {
      if (typeof enabled !== 'boolean')
        throw new Error('Invalid camera permission');

      const result = await request(
        '/publish', 'POST', {enabled}
      );

      if (result?.camera_allowed !== enabled ||
          result?.can_subscribe !== true) {
        throw new Error('Camera permission unconfirmed');
      }

      return result;
    }

    function identifier(value) {
      if (typeof value !== 'string' ||
          !value || value.length > 64) {
        throw new Error('Invalid camera identifier');
      }

      return value;
    }

    return {
      authorize,

      state: () => request('', 'GET'),

      setRequestsEnabled(enabled) {
        if (typeof enabled !== 'boolean')
          throw new Error('Invalid request policy');

        return request(
          '/request-policy', 'PATCH', {enabled}
        );
      },

      setMode(mode) {
        if (!['voice', 'camera'].includes(mode))
          throw new Error('Invalid room mode');

        return request('/mode', 'PATCH', {mode});
      },

      reserveHost() {
        return request('/host', 'POST');
      },

      invite(userId) {
        return request('/invite', 'POST', {
          user_id: identifier(userId)
        });
      },

      joinRequest() {
        return request('/join-request', 'POST');
      },

      decide(requestId, accept) {
        if (typeof accept !== 'boolean')
          throw new Error('Invalid decision');

        return request(
          '/requests/' +
          encodeURIComponent(identifier(requestId)) +
          '/decision',
          'POST',
          {accept}
        );
      },

      moderateMicrophone(userId, muted) {
        if (typeof muted !== 'boolean')
          throw new Error('Invalid camera mute');

        return request(
          '/slots/' +
          encodeURIComponent(identifier(userId)) +
          '/microphone',
          'PATCH',
          {enabled: !muted}
        );
      },

      remove(userId) {
        return request(
          '/slots/' +
          encodeURIComponent(identifier(userId)),
          'DELETE'
        );
      }
    };
  }

  const exported = {createCameraAPI};

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    window.LidyaCameraAPI = exported;
  }
})();
