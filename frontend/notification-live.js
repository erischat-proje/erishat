(() => {
  'use strict';
  let account='', generation=0, cursor=0, baseline=false, pending=null, timer, enabled=null, tickRun=0;
  const nt=(node,key)=>{node.setAttribute("data-l10n",key);node.textContent=window.LidyaI18n?.t(key)??key;};
  const api=(path,options)=>window.ErisPlatform.api(path,options);
  const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
  const style=document.createElement('style');
  style.textContent=`#eris-notice-stack{position:fixed;z-index:2147483646;top:calc(env(safe-area-inset-top,0px) + 12px);left:12px;right:12px;max-width:440px;margin:auto;pointer-events:none}#eris-notice-stack .en-banner{pointer-events:auto;display:flex;gap:10px;padding:14px;margin-bottom:8px;background:var(--ui-panel);border:1px solid var(--ui-line);border-radius:20px;box-shadow:0 12px 40px var(--ui-shadow);color:var(--ui-ink)}#eris-notice-stack button{min-width:44px;min-height:44px;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer}#eris-notice-stack .en-open{text-align:left;flex:1;min-width:0}#eris-notice-stack b,#eris-notice-stack span{display:block;overflow-wrap:anywhere}#eris-notice-stack span{font-size:14px;color:var(--ui-ink);margin-top:4px}.en-center{min-width:0;color:var(--ui-ink)}.en-center .en-tools{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0}.en-center button{width:auto!important;height:auto!important;min-height:44px;padding:10px 16px!important;border:1px solid var(--ui-line)!important;border-radius:14px;background:var(--ui-raised);color:var(--ui-ink);font:inherit;white-space:normal!important;cursor:pointer}.en-center button[aria-pressed=true]{background:var(--ui-button)}.en-center .en-card{padding:18px;margin:12px 0;border:1px solid var(--ui-line);border-radius:20px;background:var(--ui-raised);overflow-wrap:anywhere}.en-center .en-card.unread{border-left:4px solid var(--ui-line)}.en-center .en-card b{font-size:17px}.en-center p{color:var(--ui-ink);line-height:1.6}.en-center time{display:block;color:var(--ui-ink);font-size:12px;margin:10px 0}.en-center .en-empty{padding:28px 18px;border:1px dashed var(--ui-line);border-radius:20px;text-align:center}`;
  document.head.append(style);
  const stack=document.createElement('div');stack.id='eris-notice-stack';stack.setAttribute('aria-live','polite');
  const mount=()=>{if(!stack.isConnected)document.body.append(stack)};
  function reset(next){account=next;enabled=null;generation++;cursor=0;baseline=false;pending=null;stack.replaceChildren();}
  function banner(row,g){
    if(enabled===false||g!==generation)return;mount();while(stack.children.length>=3)stack.firstElementChild.remove();
    const card=document.createElement('div');card.className='en-banner';
    const open=document.createElement('button');open.className='en-open';open.type='button';
    const title=document.createElement('b');if(row.title)title.textContent=row.title;
else{
  title.textContent='Yeni bildirim';
  title.setAttribute('data-l10n','Yeni bildirim');
}
    const text=document.createElement('span');const rawBody=String(row.body||'');
    text.textContent=['room_invite','room_level'].includes(row.kind)
      ?rawBody:Array.from(rawBody).slice(0,240).join('');
    text.setAttribute('dir','auto');open.append(title,text);
    const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Bildirimi kapat');
close.setAttribute('data-l10n-aria-label','Bildirimi kapat');close.onclick=()=>card.remove();
    open.onclick=()=>{if(g!==generation)return;card.remove();window.showView?.('profile');window.ErisProfileHub?.show('notifications');};
    card.append(open,close);stack.append(card);window.LidyaI18n?.apply(card);setTimeout(()=>card.remove(),9000);
  }
  async function refresh(){
    const next=token();if(next!==account)reset(next);if(!next)return [];
    if(pending)return pending;
    const g=generation;
    const job=(async()=>{
      if(enabled===null){const privacy=await api('/me/privacy');if(g!==generation||token()!==account)return [];enabled=!privacy.hide_notifications;}
      // This legacy endpoint remains the foreground banner source.
      const rows=await api('/me/notifications?limit=100');
      if(g!==generation||token()!==account)return [];
      const highest=rows.reduce((n,r)=>Math.max(n,Number(r.id)||0),cursor);
      if(baseline)rows.filter(r=>!r.read&&Number(r.id)>cursor&&(enabled!==false)).slice(0,3).reverse().forEach(r=>banner(r,g));
      cursor=highest;baseline=true;
      window.dispatchEvent(new CustomEvent('erischat:notifications',{detail:rows}));return rows;
    })();pending=job;
    try{return await job}finally{if(pending===job)pending=null}
  }
  async function render(root,valid=()=>true){
    if(window.ErisNotificationCenter)return window.ErisNotificationCenter.render(root,valid);
    let rows=[],filter='all',g=generation;
    root.classList.add('en-center');
    const draw=()=>{
      if(!valid()||!root.isConnected)return;
      root.replaceChildren();
      const intro=document.createElement('p');nt(intro,'Yeni bildirimler uygulama açıkken her ekranda üstte görünür. Son 100 bildirimin burada.');
      const tools=document.createElement('div');tools.className='en-tools';
      for(const [key,label] of [['all','Tümü'],['unread','Okunmamış']]){const b=document.createElement('button');nt(b,label);b.type='button';b.setAttribute('aria-pressed',String(filter===key));b.onclick=()=>{filter=key;draw()};tools.append(b)}
      const reload=document.createElement('button');reload.type='button';nt(reload,'Yenile');reload.onclick=load;tools.append(reload);root.append(intro,tools);
      const shown=rows.filter(r=>filter==='all'||!r.read);
      if(!shown.length){const empty=document.createElement('p');empty.className='en-empty';nt(empty,filter==='unread'?'Tüm bildirimler okundu.':'Henüz bildirim yok. Bildirimlerin gizli ise Gizlilik ayarlarından açabilirsin.');root.append(empty)}
      shown.forEach(row=>{const card=document.createElement('article');card.className='en-card'+(!row.read?' unread':'');const title=document.createElement('b');if(row.title)title.textContent=row.title;else nt(title,'Bildirim');const body=document.createElement('p');body.textContent=row.body||'';const time=document.createElement('time');const date=new Date(row.created_at);time.textContent=Number.isNaN(date.getTime())?'':date.toLocaleString('tr-TR');card.append(title,body,time);
        if(!row.read){const b=document.createElement('button');b.type='button';nt(b,'Okundu olarak işaretle');b.onclick=async()=>{if(g!==generation||token()!==account){const note=document.createElement('p');nt(note,'Hesap değişti. Bildirimler menüsünü yeniden aç.');root.replaceChildren(note);return}b.disabled=true;try{await api('/me/notifications/'+encodeURIComponent(row.id)+'/read',{method:'POST'});if(g!==generation||!valid())return;row.read=true;draw()}catch(e){b.disabled=false;nt(b,'Tekrar dene')}};card.append(b)}else{const status=document.createElement('small');nt(status,'Okundu');card.append(status)}root.append(card)});
    };
    async function load(){const note=document.createElement('p');nt(note,'Bildirimler yükleniyor…');root.replaceChildren(note);try{rows=await refresh();g=generation;if(valid())draw()}catch(e){if(!valid())return;nt(note,'Bildirimler yüklenemedi. ');root.replaceChildren(note);const b=document.createElement('button');b.type='button';nt(b,'Tekrar dene');b.onclick=load;root.append(b)}}
    await load();
  }
  async function tick(){const run=++tickRun;clearTimeout(timer);try{if(!document.hidden)await refresh()}catch(e){}if(run===tickRun)timer=setTimeout(tick,10000)}
  function apply(privacy){const next=!privacy.hide_notifications;if(enabled===next)return;enabled=next;generation++;pending=null;baseline=false;stack.replaceChildren();window.dispatchEvent(new CustomEvent('erischat:notification-preference',{detail:privacy}));}
  window.ErisNotifications={refresh,render,apply};
  for(const event of ['erischat:auth','erischat:auth-state','erischat:auth-ready','erischat:auth-state-changed'])window.addEventListener(event,()=>{if(token()!==account)reset(token());tick()});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',tick,{once:true});else tick();
})();
