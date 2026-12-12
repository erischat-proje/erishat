/* V7I.4E: account association only. No login, permissions or payment capability. */
(function () {
  'use strict';
  const BASE='/me/telegram-link/';
  const TOKEN=/^[A-Za-z0-9_-]{43}$/;
  const CODE=/^[A-Za-z0-9_-]{22}$/;
  const ID=/^[1-9][0-9]{0,18}$/;
  const labels={
    idle:'Telegram bağlantı durumunu kontrol edin.', loading:'Telegram bağlantısı kontrol ediliyor…',
    ready:'Telegram hesabınız bağlı değil.', ticket:'Kodu botun özel sohbetine gönderin.',
    pending:'Telegram kimliğini kontrol edip ikinci kodu onaylayın.', linked:'Telegram hesabınız bağlandı.',
    expired:'Bağlantı kodunun süresi doldu. Yeni kod oluşturun.',
    unavailable:'Telegram hesap bağlantısı şu anda kullanılamıyor.',
    error:'İşlem doğrulanamadı. Durumu kontrol edin; otomatik tekrar yapılmadı.',
    invalid:'İkinci doğrulama kodu 22 karakter olmalıdır.',
    copied:'Komut kopyalandı. Kodu kimseyle paylaşmayın.',
    copyFailed:'Kopyalanamadı. Kodu elle seçip kopyalayın.'
  };
  function controller({api,session,visible,paint,now=Date.now}) {
    let owner='', generation=0, request=null, state;
    const blank=()=>({phase:'idle',ticket:'',until:0,id:'',busy:false,note:''});
    state=blank();
    const active=()=>Boolean(owner&&owner===session()&&visible());
    function draw(){if(active())paint({...state,remaining:Math.max(0,Math.ceil((state.until-now())/1000))});}
    function reset(){generation++;request?.abort();request=null;owner='';state=blank();paint({...state,remaining:0});}
    function open(){reset();owner=session();if(active())draw();return refresh();}
    function tick(){if(!active()){if(owner)reset();return;}
      if(state.until&&now()>=state.until){state.ticket='';state.until=0;if(state.phase==='ticket'||state.phase==='pending'){state.id='';state.phase='expired';state.note='';}}
      draw();}
    async function perform(path,method,body,accept){
      if(!active()||state.busy)return false;
      const epoch=generation, start=now(), signal=new AbortController();request=signal;
      state.busy=true;state.note='';draw();
      const valid=()=>epoch===generation&&active()&&!signal.signal.aborted;
      try{
        const result=await api(BASE+path,{method,cache:'no-store',redirect:'error',signal:signal.signal,timeout:15000,...(body?{body:JSON.stringify(body)}:{})});
        if(!valid())return false;
        accept(result,start);return true;
      }catch(error){
        if(!valid())return false;
        state.ticket='';state.until=0;state.id='';
        state.phase=error?.status===503||error?.status===404?'unavailable':'error';state.note='';return false;
      }finally{if(epoch===generation){request=null;state.busy=false;if(active())draw();else reset();}}
    }
    function refresh(){return perform('status','GET',null,r=>{
      if(r?.linked===true&&typeof r.telegram_user_id==='string'&&ID.test(r.telegram_user_id)&&typeof r.bot_id==='string'&&ID.test(r.bot_id)){
        state.phase='linked';state.id=r.telegram_user_id;state.ticket='';state.until=0;return;
      }
      if(r?.linked!==false||typeof r.pending_confirmation!=='boolean')throw Error('invalid status');
      if(r.pending_confirmation){if(typeof r.telegram_user_id!=='string'||!ID.test(r.telegram_user_id))throw Error('invalid identity');state.phase='pending';state.id=r.telegram_user_id;state.ticket='';return;}
      if(r.telegram_user_id!==null)throw Error('invalid status');
      state.id='';state.phase=state.ticket&&state.until>now()?'ticket':'ready';
      if(state.phase==='ready'){state.ticket='';state.until=0;}
    });}
    function issue(){if(!active()||state.busy||!['ready','ticket','pending','expired'].includes(state.phase))return Promise.resolve(false);
      state.ticket='';state.until=0;state.id='';state.phase='ready';
      return perform('ticket','POST',null,(r,start)=>{
        if(r?.linked!==false||typeof r.ticket!=='string'||!TOKEN.test(r.ticket)||r.expires_in_seconds!==300)throw Error('invalid ticket');
        state.until=start+300000;if(state.until<=now()){state.until=0;state.phase='expired';return;}
        state.ticket=r.ticket;state.phase='ticket';
      });}
    function confirm(value){if(!active()||state.busy||state.phase!=='pending')return Promise.resolve(false);
      if(state.until&&state.until<=now()){tick();return Promise.resolve(false);}
      if(typeof value!=='string'||!CODE.test(value)){state.note='invalid';draw();return Promise.resolve(false);}
      const id=state.id;
      return perform('confirm','POST',{confirmation:value},r=>{
        if(r?.linked!==true||r.telegram_user_id!==id)throw Error('invalid confirmation');
        state.phase='linked';state.ticket='';state.until=0;state.id=id;
      });}
    async function copy(write){if(!active()||state.busy||state.phase!=='ticket'||!state.ticket||state.until<=now()){tick();return false;}
      const epoch=generation,ticket=state.ticket;
      try{await write('/linkaccount '+ticket);if(epoch!==generation||!active()||state.ticket!==ticket||state.phase!=='ticket')return false;state.note='copied';draw();return true;}
      catch{if(epoch===generation&&active()&&state.ticket===ticket){state.note='copyFailed';draw();}return false;}}
    return {open,reset,refresh,issue,confirm,copy,tick};
  }
  if(typeof module==='object'&&module.exports){module.exports={controller,labels};return;}
  function mount(){
    const root=document.getElementById('lidyaTelegramLinkV7I4E'), profile=document.getElementById('profile');
    if(!root||!profile)return;
    const q=id=>root.querySelector('[data-tgl="'+id+'"]');
    const tr=key=>window.LidyaI18n?.t(key)??key;
    const local=(node,key)=>{if(node.getAttribute('data-l10n')!==key)node.setAttribute('data-l10n',key);const value=tr(key);if(node.textContent!==value)node.textContent=value;};
    const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
    let opened=false;
    const shown=()=>opened&&profile.classList.contains('show')&&root.isConnected;
    const panel=q('panel'), opener=q('open'), ticket=q('ticket'), input=q('confirmation');
    function paint(s){
      const showTicket=s.phase==='ticket'&&!!s.ticket, pending=s.phase==='pending';
      panel.hidden=!opened;opener.setAttribute('aria-expanded',String(opened));
      q('ticketBox').hidden=!showTicket;q('confirmBox').hidden=!pending;q('identityBox').hidden=!(pending||s.phase==='linked');
      const cmd=showTicket?'/linkaccount '+s.ticket:'';if(ticket.value!==cmd)ticket.value=cmd;
      if(!pending)input.value='';q('identity').value=s.id||'';
      q('clock').hidden=!s.remaining;q('clock').textContent=s.remaining?`${Math.floor(s.remaining/60)}:${String(s.remaining%60).padStart(2,'0')}`:'';
      q('issue').hidden=!['ready','ticket','pending','expired'].includes(s.phase);
      local(q('issueLabel'),s.phase==='ready'?'Bağlantı kodu oluştur':'Yeni bağlantı kodu oluştur');
      for(const key of ['refresh','issue','copy','confirm'])q(key).disabled=s.busy;
      input.disabled=s.busy;
      local(q('status'),labels[s.note]||labels[s.busy?'loading':s.phase]||labels.idle);
    }
    const ctl=controller({api:(p,o)=>window.ErisPlatform.api(p,o),session:token,visible:shown,paint});
    const close=()=>{opened=false;input.value='';ctl.reset();};
    opener.addEventListener('click',()=>{if(opened){close();return;}if(!token()||!profile.classList.contains('show'))return;opened=true;ctl.open();});
    q('close').addEventListener('click',close);
    q('refresh').addEventListener('click',()=>ctl.refresh());
    q('issue').addEventListener('click',()=>ctl.issue());
    q('copy').addEventListener('click',()=>ctl.copy(text=>{if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');return navigator.clipboard.writeText(text);}));
    q('confirm').addEventListener('click',()=>{const value=input.value.trim();input.value='';ctl.confirm(value);});
    const auth=()=>{close();root.hidden=!token();};
    for(const name of ['erischat:auth','erischat:auth-state','erischat:auth-ready','erischat:auth-state-changed'])window.addEventListener(name,auth);
    window.addEventListener('storage',e=>{if(e.key===null||['erischat_access_token','erischat.accessToken.v1','token'].includes(e.key))auth();});
    window.addEventListener('erischat:view-changed',e=>{if(e.detail?.id!=='profile')close();root.hidden=!token();});
    window.addEventListener('pagehide',close);window.addEventListener('pageshow',e=>{if(e.persisted)auth();});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)input.value='';else ctl.tick();});
    window.addEventListener('lidyachat:language-change',()=>{if(opened)ctl.tick();});
    setInterval(()=>{if(opened)ctl.tick();},1000);
    auth();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
