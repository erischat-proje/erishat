(() => {
  'use strict';
  const root=document.getElementById('search');if(!root)return;
  const input=root.querySelector('#searchInput'),form=root.querySelector('form'),
    status=root.querySelector('[data-lgs-status]'),list=root.querySelector('#searchResults'),
    more=root.querySelector('[data-lgs-more]'),tabs=[...root.querySelectorAll('[data-lgs-kind]')];
  let kind='people',query='',next=null,generation=0,controller=null;
  const ranks=['','Şövalye','Kont','Dük','Kral'];
  const node=(tag,cls,value)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(value!=null)el.textContent=value;return el;};
  const session=()=>window.ErisPlatform?.getAccessToken?.()||'';
  const searchTr=key=>window.LidyaI18n?.t(key)??key;
  const searchFormat=(key,args=[])=>window.LidyaI18n?.format(key,args)??searchTr(key).replace(/[{]([0-9]+)[}]/g,(_,i)=>String((typeof args[Number(i)]==='function'?args[Number(i)]():args[Number(i)])??''));
  function searchText(el,key,args=[]){if(window.LidyaI18n?.bindText)window.LidyaI18n.bindText(el,key,args);else el.textContent=searchFormat(key,args);}
  function searchRaw(el,value){if(window.LidyaI18n?.rawText)window.LidyaI18n.rawText(el,value);else el.textContent=value;}
  window.LidyaI18n?.apply?.(root);
  function asset(value){
    if(!value)return '';const raw=String(value);
    const resolved=window.ErisChatCosmetics?.assetUrl?.(raw)||raw;
    return /^(https?:\/\/|\/|assets\/|\.\/)/i.test(resolved)&&!resolved.startsWith('//')?resolved:'';
  }
  function portrait(row,room){
    const data=room?{avatar:row.owner_avatar,avatar_asset:row.owner_avatar_asset,frame_asset:row.owner_frame_asset,nobility:row.owner_nobility}:row;
    const el=node('span','lgs-portrait',data.avatar||'👤');
    const royal=window.LidyaNobilityAppearance?.royalPortrait?.(data);
    const av=asset(royal?.avatar||data.avatar_asset);
    const frame=asset(royal?.frame||(!royal?.embedded&&data.frame_asset));
    if(av){const img=node('img','lgs-avatar');img.alt='';img.src=av;img.onerror=()=>{img.remove();el.prepend(document.createTextNode(data.avatar||'👤'));};el.replaceChildren(img);}
    if(frame){const img=node('img','lgs-frame');img.alt='';img.src=frame;img.onerror=()=>img.remove();el.append(img);}
    return el;
  }
  function card(row,mode){
    const room=mode==='rooms',button=node('button','card lgs-card');button.type='button';
    const info=node('span','lgs-info');
    const label=node('b','',room?row.name:row.nickname);
    if(room)window.LidyaRoomUnicode?.mark(label);
    info.append(label,node('small','','ID: '+row.public_id));
    const details=()=>room?[searchFormat('Seviye {0}',[row.level]),searchFormat('{0} kişi',[row.member_count]),searchTr(row.locked?'Şifreli':'Açık')]:
      [searchTr(row.online?'● Çevrim içi':'Çevrim dışı'),row.vip_level?'VIP '+row.vip_level:'',row.nobility?.privileges?.includes('badge')&&ranks[row.nobility.rank]?searchTr(ranks[row.nobility.rank]):''];
    const meta=node('small',!room&&row.online?'lgs-online':'');searchText(meta,'{0}',[()=>details().filter(Boolean).join(' · ')]);info.append(meta);
    button.append(portrait(row,room),info,node('span','lgs-arrow','›'));
    button.onclick=()=>{if(room){window.openRoom?.(row.room_id,row.name);}else window.openUserProfile?.(row.user_id);};
    return button;
  }
  function clear(){
    generation++;controller?.abort();controller=null;next=null;query='';list.replaceChildren();more.hidden=true;
    searchText(status,kind==='rooms'?'Oda adı veya ID gir.':'Kullanıcı adı veya ID gir.');
  }
  async function run(append=false){
    const value=input.value.trim();if(!append){clear();query=value;}if(!query)return;
    if(!session()){searchText(status,'Arama yapmak için giriş yap.');return;}
    if(!append&&kind!=='rooms'&&query.length<2){searchText(status,'En az 2 karakter gir.');return;}
    if(append&&next===null)return;
    controller?.abort();controller=new AbortController();
    const stamp=++generation,token=session(),mode=kind,offset=append?next:0;
    const params=new URLSearchParams({q:query,kind:mode,limit:'20',offset:String(offset)});
    searchText(status,'Aranıyor…');more.hidden=true;
    try{
      const data=await window.ErisPlatform.api('/discover/search?'+params,{signal:controller.signal});
      if(stamp!==generation||token!==session())return;
      if(!Array.isArray(data.items))throw Object.assign(Error('Geçersiz arama yanıtı.'),{searchKey:'Geçersiz arama yanıtı.'});
      data.items.forEach(row=>list.append(card(row,mode)));
      next=data.has_more&&Number.isInteger(data.next_offset)?data.next_offset:null;more.hidden=next===null;
      if(list.children.length)searchText(status,'{0} sonuç gösteriliyor.',[list.children.length]);else searchText(status,'Eşleşme bulunamadı.');
    }catch(error){
      if(stamp!==generation||token!==session())return;
      if(error.searchKey)searchText(status,error.searchKey);else if(error.message)searchRaw(status,error.message);else searchText(status,'Arama yapılamadı. Tekrar dene.');more.hidden=!(append&&next!==null);
    }
  }
  form.addEventListener('submit',e=>{e.preventDefault();run();});input.addEventListener('input',clear);
  tabs.forEach(tab=>tab.addEventListener('click',()=>{kind=tab.dataset.lgsKind;
    input.maxLength=kind==='rooms'?512:80;tabs.forEach(t=>t.setAttribute('aria-pressed',String(t===tab)));clear();if(input.value.trim())run();}));
  more.addEventListener('click',()=>run(true));root.querySelector('[data-lgs-back]').onclick=()=>window.showView?.('explore');
  window.addEventListener('erischat:view-changed',e=>{if(e.detail?.id!=='search'){clear();input.value='';}});
  for(const event of ['erischat:auth','erischat:auth-state','erischat:auth-state-changed','erischat:auth-ready'])window.addEventListener(event,()=>{clear();input.value='';});
  searchText(status,'Kullanıcı adı veya ID gir.');
  window.ErisSearch={run:()=>run()};
})();
