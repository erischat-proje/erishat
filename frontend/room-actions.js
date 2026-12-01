/* ErisChat room REST actions. Keeps room controls behind the authenticated platform API. */
(() => {
  const tr=key=>window.LidyaI18n?.t(key)??key;
  const api = (path, options = {}) => window.ErisPlatform && window.ErisPlatform.api
    ? window.ErisPlatform.api(path, options)
    : Promise.reject(new Error(tr('ErisPlatform hazır değil')));
  const id = value => encodeURIComponent(String(value));
  const body = payload => ({ method: 'POST', body: JSON.stringify(payload) });

  window.ErisRoom = {
    list: () => api('/rooms'),
    listFollowing: () => api('/rooms/following'),
    followRoom: roomId => api(`/rooms/${id(roomId)}/follow`, body({})),
    callFollowers: roomId => api(`/rooms/${id(roomId)}/call-followers`, body({})),
    pendingInvites: () => api('/rooms/invites/pending'),
    acceptInvite: inviteId => api(`/rooms/invites/${id(inviteId)}/accept`,body({})),
    rejectInvite: inviteId => api(`/rooms/invites/${id(inviteId)}/reject`,body({})),
    unfollowRoom: roomId => api(`/rooms/${id(roomId)}/follow`, { method: 'DELETE' }),
    get: roomId => api(`/rooms/${id(roomId)}`),
    create: name => api('/rooms', body({ name })),
    join: (roomId,password='') => api(`/rooms/${id(roomId)}/join`, body(password ? {password} : {})),
    leave: roomId => api(`/rooms/${id(roomId)}/leave`, body({})),
    joinSeat: (roomId, seatNumber) => api(`/rooms/${id(roomId)}/seats/${Number(seatNumber)}/join`, body({})),
    leaveSeat: roomId => {if(String(roomId)===String(window.ErisCurrentRoomId||window.currentRoomId))window.ErisRoomRTC?.stop?.();return api(`/rooms/${id(roomId)}/seats/leave`, { method: 'DELETE' });},
    setChat: (roomId, enabled) => api(`/rooms/${id(roomId)}/chat`, { method: 'PATCH', body: JSON.stringify({ enabled: !!enabled }) }),
    rename: (roomId, name) => api(`/rooms/${id(roomId)}/name`, { method: 'PATCH', body: JSON.stringify({ name: String(name || '').trim() }) }),
    setCapacity: (roomId, seatCount) => api(`/rooms/${id(roomId)}/seats`, { method: 'PATCH', body: JSON.stringify({ seat_count: Number(seatCount) }) }),
    setTheme: (roomId, theme) => api(`/rooms/${id(roomId)}/theme`, { method: 'PATCH', body: JSON.stringify({ theme: String(theme || 'normal') }) }),
    addModerator: (roomId, userId) => api(`/rooms/${id(roomId)}/moderators`, body({ user_id: userId })),
    removeModerator: (roomId, userId) => api(`/rooms/${id(roomId)}/moderators/${id(userId)}`, { method: 'DELETE' }),
    members: roomId => api(`/rooms/${id(roomId)}/members`),
    onlineMembers: roomId => api(`/rooms/${id(roomId)}/members?online_only=true`),
    moderators: roomId => api(`/rooms/${id(roomId)}/moderators`),
    chatMutes: roomId => api(`/rooms/${id(roomId)}/chat-mutes`),
    muteChat: (roomId,userId) => api(`/rooms/${id(roomId)}/chat-mutes/${id(userId)}`,body({})),
    unmuteChat: (roomId,userId) => api(`/rooms/${id(roomId)}/chat-mutes/${id(userId)}`,{method:'DELETE'}),
    bans: roomId => api(`/rooms/${id(roomId)}/bans`),
    ban: (roomId, userId) => api(`/rooms/${id(roomId)}/bans`, body({ user_id: userId })),
    superKickStatus: roomId =>
      api(`/rooms/${id(roomId)}/super-kick/status`),
    superKick: (roomId, userId, requestId) =>
      api(`/rooms/${id(roomId)}/super-kick`, body({
        user_id: userId,
        request_id: requestId
      })),
    unban: (roomId, userId) => api(`/rooms/${id(roomId)}/bans/${id(userId)}`, { method: 'DELETE' }),
    lockSeat: (roomId, seatNumber) => api(`/rooms/${id(roomId)}/seats/${Number(seatNumber)}/lock`, body({})),
    unlockSeat: (roomId, seatNumber) => api(`/rooms/${id(roomId)}/seats/${Number(seatNumber)}/lock`, { method: 'DELETE' }),
    muteSeat: (roomId, seatNumber) => api(`/rooms/${id(roomId)}/seats/${Number(seatNumber)}/mute`, body({})),
    unmuteSeat: (roomId, seatNumber) => api(`/rooms/${id(roomId)}/seats/${Number(seatNumber)}/mute`, { method: 'DELETE' }),
    lock: roomId => api(`/rooms/${id(roomId)}/lock`, body({})),
    setPassword: (roomId,password,currentPassword=null) => api(`/rooms/${id(roomId)}/password`, { method:'PUT', body:JSON.stringify({password,current_password:currentPassword}) }),
    getCurrentPassword: roomId => api(`/rooms/${id(roomId)}/password/current`),
    clearPassword: roomId => api(`/rooms/${id(roomId)}/password`, { method:'DELETE' }),
    unlock: roomId => api(`/rooms/${id(roomId)}/lock`, { method: 'DELETE' }),
    giftCatalog: roomId => api(`/rooms/${id(roomId)}/gift-catalog`),
    applyWallpaper: roomId => api(`/rooms/${id(roomId)}/wallpaper/apply`, body({})),
    resetWallpaper: roomId => api(`/rooms/${id(roomId)}/wallpaper`, { method: 'DELETE' }),
    giftEvents: (roomId, limit = 50) => api(`/rooms/${id(roomId)}/gift-events?limit=${Math.max(1, Math.min(100, Number(limit) || 50))}`),
    leaderboard: roomId => api(`/rooms/${id(roomId)}/gift-leaderboard`),
    sendGift: (roomId, recipientId, giftKey, quantity = 1) => api(`/rooms/${id(roomId)}/gifts`, body({ recipient_id: recipientId, gift_key: giftKey, quantity: Number(quantity) })),
    addMusic: async (roomId, title, file) => {
      if (!(file instanceof File)) throw new Error(tr('Telefonundan bir müzik dosyası seç.'));
      if (file.size > 8 * 1024 * 1024) throw new Error(tr('Müzik en fazla 8 MB olabilir.'));
      const form = new FormData(); form.append('title', title || file.name); form.append('file', file);
      const token = localStorage.getItem('erischat_access_token') || localStorage.getItem('erischat.accessToken.v1') || localStorage.getItem('token') || '';
      const base = (window.ERIS_API || window.ERISCHAT_API || 'https://erischat-api-production.up.railway.app/v1').replace(/\/$/, '');
      const response = await fetch(`${base}/rooms/${id(roomId)}/music`, {method:'POST', body:form, headers:{Authorization:`Bearer ${token}`}});
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || tr('Müzik yüklenemedi.'));
      return data;
    },
    music: roomId => api(`/rooms/${id(roomId)}/music`),
    deleteMusic: (roomId, musicId) => api(`/rooms/${id(roomId)}/music/${id(musicId)}`, { method: 'DELETE' })
  };

  window.dispatchEvent(new CustomEvent('erischat:room-actions-ready'));
})();
