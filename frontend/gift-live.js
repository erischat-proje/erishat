/* ErisChat live room gift + chat events. */
(function(){
  const API = window.ERIS_API || 'https://erischat-api-production.up.railway.app/v1';
  const token = () => localStorage.getItem('erischat_access_token') || localStorage.getItem('erischat.accessToken.v1') || localStorage.getItem('token') || '';
  const wsBase = () => {
    const api = (window.ERISCHAT_API_BASE || API).replace(/\/$/, '');
    return api.replace(/\/v1\/?$/, '').replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
  };
  const toastSafe = message => typeof window.toast === 'function' ? window.toast(message) : console.warn('[LidyaChat room]', message);
  let socket = null;
  let currentRoomId = null;

  function roomBox(){ return document.getElementById('realRoomChat'); }
  function appendRow(text, kind, gift){
    const box = roomBox();
    if(!box) return;
    const row = document.createElement('div');
    row.style.cssText='padding:7px 9px;margin:5px 0;border-radius:10px;background:#ffffff08;color:'+(kind==='gift'?'#f3d27d':'#c9c0d1')+';font-size:10px;';
    row.textContent=text;
    if(gift){const sender=document.createElement('span'),recipient=document.createElement('span');sender.textContent=gift.sender_name;recipient.textContent=gift.recipient_name;const middle=document.createElement('span'),tail=document.createElement('span');middle.textContent=' kişisi ';tail.textContent=' kişisine '+gift.gift_name+' verdi • 💎 '+gift.total_price.toLocaleString('tr-TR');window.LidyaI18n?.bindText?.(middle,' kişisi ');window.LidyaI18n?.bindText?.(tail,' kişisine {0} verdi • 💎 {1}',[()=>{const i=window.LidyaI18n,k=i?.giftNameKey?.(gift.gift_key,gift.gift_name);return k?i.catalogText(k):gift.gift_name;},()=>gift.total_price.toLocaleString(window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR')]);row.replaceChildren(document.createTextNode('📢 '),sender,middle,recipient,tail);window.ErisRoleBadges?.bind(sender,gift.sender_id);window.ErisRoleBadges?.bind(recipient,gift.recipient_id);}

    box.appendChild(row);
    box.scrollTop=box.scrollHeight;
  }
  function renderChatMessage(data){
    if(!data || data.type!=='room_chat') return;
    appendRow('💬 '+String(data.user_id||'')+': '+String(data.text||''),'chat');
    window.dispatchEvent(new CustomEvent('erischat:room-chat',{detail:data}));
  }
  function renderHistory(data){
    const box=roomBox();
    if(!box || !Array.isArray(data.messages)) return;
    box.innerHTML='';
    data.messages.forEach(renderChatMessage);
  }
  let giftCatalogCache=[];
  let roomPeopleCache={};
  const giftLevelByPrice=p=>p>=90000?9:p>=50000?8:p>=20000?7:p>=10000?6:p>=1000?5:p>=500?4:p>=100?3:p>=30?2:1;
  async function refreshGiftMeta(){
    try{
      if(window.ErisRoomGift&&currentRoomId) giftCatalogCache=await window.ErisRoomGift.catalog(currentRoomId);
      const room=await window.ErisRoom?.get?.(currentRoomId);
      roomPeopleCache={};
      if(room){
        if(room.current_user_id)roomPeopleCache[room.current_user_id]=room.current_user_name||'Sen';
        if(room.owner_id)roomPeopleCache[room.owner_id]=room.owner_name||'Oda sahibi';
        (room.seats||[]).forEach(s=>{if(s.user_id)roomPeopleCache[s.user_id]=s.user_name||s.nickname||('Koltuk '+s.seat_number);});
      }
    }catch(_){}
  }
  function giftDetail(data){
    const key=String(data.gift_key||'');
    const meta=(Array.isArray(giftCatalogCache)?giftCatalogCache:[]).find(g=>String(g.gift_key||g.name)===key)||{};
    const giftName=String(data.gift_name||meta.name||key||'Hediye');
    const unit=Number(data.unit_price||meta.price||meta.unit_price||0);
    const total=Number(data.total_price||unit);
    const quantity=Math.max(1,Number(data.quantity||1));
    const level=Number(data.tier||meta.tier||giftLevelByPrice(unit));
    const sender=String(data.sender_name||data.sender_nickname||roomPeopleCache[data.sender_id]||data.sender_id||'Bir kullanıcı');
    const recipient=String(data.recipient_name||data.recipient_nickname||roomPeopleCache[data.recipient_id]||data.recipient_id||'Bir kullanıcı');
    return {...meta,...data,gift_name:giftName,unit_price:unit,total_price:total,quantity,level,sender_name:sender,recipient_name:recipient};
  }
  const replacedGiftIds = new Set();

  function receiveNobilityBanner(data){
    const api = window.LidyaNobilityBanners;
    if(!api) return;

    const replaces = api.replacesGift?.(data) === true;
    const accepted = api.show(data);

    if(!accepted || !replaces) return;

    const ids = data.gift?.event_ids;
    if(!Array.isArray(ids)) return;

    for(const id of ids){
      if(typeof id === 'string' && /^[0-9]+$/.test(id)){
        replacedGiftIds.add(id);
      }
    }

    while(replacedGiftIds.size > 512){
      replacedGiftIds.delete(
        replacedGiftIds.values().next().value
      );
    }
  }

  function replacedGift(data){
    return data.id != null &&
      replacedGiftIds.has(String(data.id));
  }

  window.addEventListener('erischat:auth',()=>{
    replacedGiftIds.clear();
  });

  function renderGiftEvent(data){
    const detail=giftDetail(data);
    const replaced=replacedGift(data);

    window.dispatchEvent(new CustomEvent(
      'lidyachat:vip-gift-effect',
      {detail:{...detail,nobility_replaced:replaced}}
    ));

    if(replaced)return;

    window.dispatchEvent(new CustomEvent(
      'erischat:room-gift',{detail}
    ));
  }
  function renderGiftAnnouncement(data){
    const detail=giftDetail(data);
    appendRow('📢 '+detail.sender_name+' kişisi '+detail.recipient_name+' kişisine '+detail.gift_name+' verdi • 💎 '+detail.total_price.toLocaleString('tr-TR'),'gift',detail);
    if(!replacedGift(data)){
      window.dispatchEvent(new CustomEvent('erischat:room-gift',{detail:{...detail,global:true}}));
    }
  }

  // Chat, RTC and gifts share one room WebSocket.
  let detachGiftSocket = () => {};
  function connectRoomGiftSocket(roomId){
    if(!roomId) return null;
    const id=String(roomId);
    const ws=window.__erisRoomSocket;
    if(currentRoomId===id && socket===ws && ws) return ws;
    detachGiftSocket();
    socket=null;
    currentRoomId=id;
    if(!ws || ws.__erisRoomId!==id) return null;
    socket=ws;
    const active=()=>socket===ws && currentRoomId===id && window.__erisRoomSocket===ws;
    const status=state=>window.dispatchEvent(new CustomEvent('erischat:room-ws',{detail:{roomId:id,state}}));
    const onOpen=()=>{
      if(!active()) return;
      refreshGiftMeta();
      status('open');
    };
    const onMessage=ev=>{
      if(!active()) return;
      try{
        const data=JSON.parse(ev.data);
        if(data.type==='room_history') renderHistory(data);
        else if(data.type==='room_chat') renderChatMessage(data);
        else if(data.type==='room_gift') renderGiftEvent(data);
        else if(data.type==='gift_announcement') renderGiftAnnouncement(data);
        else if(data.type==='nobility_banner')
          receiveNobilityBanner(data);
      }catch(_){}
    };
    const onError=()=>{if(active()) status('error');};
    const onClose=()=>{
      if(!active()) return;
      status('closed');
      detachGiftSocket();
      socket=null;
    };
    ws.addEventListener('open',onOpen);
    ws.addEventListener('message',onMessage);
    ws.addEventListener('error',onError);
    ws.addEventListener('close',onClose);
    detachGiftSocket=()=>{
      ws.removeEventListener('open',onOpen);
      ws.removeEventListener('message',onMessage);
      ws.removeEventListener('error',onError);
      ws.removeEventListener('close',onClose);
      detachGiftSocket=()=>{};
    };
    if(ws.readyState===WebSocket.OPEN) onOpen();
    return ws;
  }
  window.connectRoomGiftSocket=connectRoomGiftSocket;
  window.disconnectRoomGiftSocket=function(){
    detachGiftSocket();
    socket=null;
    currentRoomId=null;
  };
  window.sendRoomChatMessage=function(text){
    const value=String(text||'').trim();
    if(!value) return false;
    if(!socket || socket.readyState!==WebSocket.OPEN){toastSafe('Oda bağlantısı hazır değil.');return false;}
    if(value.length>500){toastSafe('Mesaj en fazla 500 karakter olabilir.');return false;}
    socket.send(JSON.stringify({type:'room_chat',text:value}));
    return true;
  };

  // REST gift bridge: catalog, send, history and leaderboard are now exposed
  // separately from the WebSocket event stream so the UI can use real data.
  function roomApi(){ return window.ErisRoom || null; }
  window.ErisRoomGift = {
    catalog: roomId => roomApi() ? roomApi().giftCatalog(roomId) : Promise.reject(new Error('ErisRoom hazır değil')),
    send: (roomId, recipientId, giftKey, quantity=1) => roomApi() ? roomApi().sendGift(roomId, recipientId, giftKey, quantity) : Promise.reject(new Error('ErisRoom hazır değil')),
    events: (roomId, limit=50) => roomApi() ? roomApi().giftEvents(roomId, limit) : Promise.reject(new Error('ErisRoom hazır değil')),
    leaderboard: roomId => roomApi() ? roomApi().leaderboard(roomId) : Promise.reject(new Error('ErisRoom hazır değil'))
  };

  const originalFetch=window.fetch;
  window.fetch=async function(input,init){
    const target=typeof input==='string'&&input.startsWith('/v1/')?API+input:input;
    const response=await originalFetch.call(this,target,init);
    try{
      const url=typeof input==='string'?input:(input&&input.url)||'';
      const method=String((init&&init.method)||(input&&input.method)||'GET').toUpperCase();
      const match=url.match(/\/v1\/rooms\/([^/?#]+)\/join(?:[/?#]|$)/);
      if(method==='POST'&&match&&response.ok) connectRoomGiftSocket(decodeURIComponent(match[1]));
    }catch(_){}
    return response;
  };

  window.sendRealRoomMessage=function(){
    const input=document.getElementById('realRoomMsg');
    const value=input&&input.value||'';
    if(window.sendRoomChatMessage(value) && input) input.value='';
  };
})();
