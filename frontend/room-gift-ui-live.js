/* One room gift picker owner. Prices and sends remain authoritative on the API. */
(() => {
  'use strict';
  const state={roomId:null,gifts:[],favoriteIds:new Set(),recipients:[],recipient:null,gift:null,category:'agora',quantity:1,balance:0,sending:false,loading:false,request:0,search:''};
  const giftTr=key=>
    window.LidyaI18n?.t(key)??key;

  function giftText(
    node,key,args=[],attr='textContent'
  ){
    if(!node)return;

    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(
        node,key,args,attr
      );
      return;
    }

    const value=giftTr(key).replace(
      /[{]([0-9]+)[}]/g,
      (_,i)=>{
        const arg=args[Number(i)];
        return String(
          (typeof arg==='function'
            ?arg():arg)??''
        );
      }
    );

    if(attr==='textContent')
      node.textContent=value;
    else
      node.setAttribute(attr,value);
  }

  const giftNumber=value=>()=>
    Number(value||0).toLocaleString(
      window.LidyaI18n?.language()==='az'
        ?'az-AZ':'tr-TR'
    );

  const recipientName=r=>
    r.id==='@mic'
      ?giftTr('Mikrofondaki herkes'):
    r.id==='@room'
      ?giftTr('Odadaki herkes'):
    r.fallback
      ?giftTr('Kullanıcı'):r.name;

  const cats=[['favorites','⭐ Favorilerim',0,0],['agora','Agora & Halk Pazarı',1,29],['rings','💍 Yüzükler',0,0],['sofra','Antik Sofra & Bağlar',30,99],['zanaat','Zanaat & Atölye',100,499],['muhafiz','Saray Muhafızları',500,999],['tuccar','Sardis Tüccarları',1000,9999],['krallik','Krallık Hazinesi',10000,19999],['ihtisam','Antik İhtişam',20000,49999],['mitoloji','Mitoloji & Tanrılar',50000,89999],['krezus','Krezus’un Mirası',90000,Infinity]];
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const amount=x=>Number(x||0).toLocaleString('tr-TR');
  const key=g=>String(g.gift_key||g.id||g.name);
  const gift=()=>state.gifts.find(g=>key(g)===state.gift);
  const displayGiftName=g=>{
    const i=window.LidyaI18n,name=g?.name??'',k=i?.giftNameKey?.(g?.gift_key??g?.id,name);
    return k?(i.catalogText(k)):name;
  };
  const price=g=>Number(g?.price??g?.unit_price??0);
  const root=()=>document.getElementById('erischatGiftPanel');
  const isRing=g=>/^(copper|silver|gold)-(?:[1-9]|1[0-9]|20)$/.test(key(g));
  function notice(message,raw=false){const el=root()?.querySelector('[data-note]');if(!el)return;if(raw&&window.LidyaI18n?.rawText)window.LidyaI18n.rawText(el,message);else if(raw)el.textContent=message;else giftText(el,message);}
  let opener=null,savedOverflow=null;
  let selectionMode=null,pkScope=null;

  const selectionLabel=()=>
    window.LidyaI18n?.language?.()==='az'
      ?'Hədiyyə seç':'Hediye seç';

  const artworkUrl=g=>
    window.ErisGiftArt?.url(
      g.id||g.gift_key,g.image_url
    )||g.image_url||'';
  function lockPage(){if(savedOverflow!==null)return;opener=document.activeElement;savedOverflow=document.body.style.overflow;document.body.style.overflow='hidden'}
  function unlockPage(){if(savedOverflow===null)return;document.body.style.overflow=savedOverflow;savedOverflow=null;if(opener?.isConnected)opener.focus({preventScroll:true});opener=null}
  function close(){
    const selection=selectionMode;
    selectionMode=null;pkScope=null;
    const panel=root();

    if(selection){
      state.category=selection.previousCategory;
      panel?.removeAttribute('data-lrv-pick');
      giftText(panel,'Hediye gönder',[],'aria-label');
    }panel?.classList.remove('show');panel?.style.removeProperty('display');panel?.style.removeProperty('z-index');document.getElementById('erisGiftPickerShade')?.setAttribute('hidden','');state.request++;state.loading=false;unlockPage();
    selection?.onDone(selection.selected||null);
  }
  function artwork(g){const src=artworkUrl(g);return '<img src="'+esc(src)+'" alt="'+esc(g.name)+'" loading="lazy">'}
  function renderCards(){
    const panel=root();if(!panel)return;const cat=cats.find(c=>c[0]===state.category)||cats[0],query=state.search.toLocaleLowerCase('tr-TR');const list=state.gifts.filter(g=>{
      const ring=isRing(g);
      const categoryMatch=state.category==='favorites'
        ? state.favoriteIds.has(key(g))
        : state.category==='rings'
        ? ring
        : !ring&&price(g)>=cat[2]&&price(g)<=cat[3];
      return categoryMatch&&[g.name,displayGiftName(g)].some(name=>String(name||'').toLocaleLowerCase('tr-TR').includes(query));
    });giftText(
      panel.querySelector('[data-category-title]'),
      cat[1]
    );

    giftText(
      panel.querySelector('[data-category-count]'),
      state.loading?'Yükleniyor…':'{0} hediye',
      [list.length]
    );
    panel.querySelector('#egpGifts').innerHTML=state.loading?'<div class="agora-empty">Hediyeler yükleniyor…</div>':list.length?list.map(g=>'<article class="egp-gift'+(state.gift===key(g)?' active':'')+'"><button class="egp-select" type="button" data-gift="'+esc(key(g))+'" aria-pressed="'+String(state.gift===key(g))+'" aria-label="'+esc(g.name)+' seç">'+artwork(g)+'<span class="egp-name">'+esc(g.name)+'</span><span class="egp-price">'+amount(price(g))+' Lidya</span></button><button class="gift-preview-button" data-preview="'+esc(key(g))+'" aria-label="'+esc(g.name)+' ücretsiz önizle" type="button">▷ Önizle</button></article>').join(''):'<div class="agora-empty">Bu aramaya uygun hediye yok.</div>';
    const empty=panel.querySelector('.agora-empty');

    if(empty)giftText(empty,empty.textContent);

    for(const card of panel.querySelectorAll('.egp-gift')){
      const select=card.querySelector('[data-gift]');
      const preview=card.querySelector('[data-preview]');
      const item=state.gifts.find(
        g=>key(g)===select.dataset.gift
      );

      if(!item)continue;

      giftText(card.querySelector('.egp-name'),'{0}',[()=>displayGiftName(item)]);
      giftText(card.querySelector('img'),'{0}',[()=>displayGiftName(item)],'alt');

      giftText(
        select,'{0} seç',
        [()=>displayGiftName(item)],'aria-label'
      );

      giftText(
        card.querySelector('.egp-price'),
        '{0} Lidya',[giftNumber(price(item))]
      );

      giftText(preview,'▷ Önizle');

      giftText(
        preview,'{0} ücretsiz önizle',
        [()=>displayGiftName(item)],'aria-label'
      );
    }

    panel.querySelectorAll('[data-gift]').forEach(b=>b.onclick=()=>{if(state.sending)return;state.gift=b.dataset.gift;renderCards();renderSummary()});
    panel.querySelectorAll('[data-preview]').forEach(b=>b.onclick=()=>{const g=state.gifts.find(g=>key(g)===b.dataset.preview);if(g){
      if(isRing(g)){
        window.LidyaRingGiftStage?.preview?.({gift_key:key(g)});
      }else{
        window.ErisGiftStage?.preview?.({gift_key:key(g),quantity:1});
      }
    }});
  }
  function renderRecipients(){root().querySelector('#egpRecipients').innerHTML=state.recipients.map(r=>'<button type="button" class="egp-chip'+(state.recipient===r.id?' active':'')+'" data-rec="'+esc(r.id)+'" aria-pressed="'+String(state.recipient===r.id)+'">'+esc(r.name)+'</button>').join('');root().querySelectorAll('[data-rec]').forEach(b=>{
      const r=state.recipients.find(
        item=>item.id===b.dataset.rec
      );

      if(r&&(r.id==='@mic'||r.id==='@room'||r.fallback)){
        giftText(b,'{0}',[()=>recipientName(r)]);
      }
    });

    root().querySelectorAll('[data-rec]').forEach(b=>b.onclick=()=>{if(state.sending)return;state.recipient=b.dataset.rec;renderRecipients();renderSummary()});}
  function renderSummary(){
    const panel=root();
    const g=gift();
    const recipient=state.recipients.find(
      r=>r.id===state.recipient
    );

    if(selectionMode){
      const button=panel.querySelector('.egp-send');

      button.disabled=
        state.loading||state.sending||!g;

      if(window.LidyaI18n?.rawText)
        window.LidyaI18n.rawText(
          button,selectionLabel()
        );
      else
        button.textContent=selectionLabel();

      giftText(
        panel.querySelector('[data-selected]'),
        g?'{0}':'Bir hediye seç',
        g?[()=>displayGiftName(g)]:[]
      );

      giftText(
        panel.querySelector('[data-total]'),
        '{0} Lidya',[giftNumber(price(g))]
      );

      return;
    }

    const total=price(g)*state.quantity;

    giftText(
      panel.querySelector('#egpBalance'),
      '{0} Lidya',[giftNumber(state.balance)]
    );

    giftText(
      panel.querySelector('[data-selected]'),
      g?'{0} × {1}':'Bir hediye seç',
      g?[()=>displayGiftName(g),state.quantity]:[]
    );

    giftText(
      panel.querySelector('[data-target]'),
      recipient?'Alıcı: {0}':'Alıcı seç',
      recipient?[()=>recipientName(recipient)]:[]
    );

    giftText(
      panel.querySelector('[data-total]'),
      '{0} Lidya',[giftNumber(total)]
    );

    const sendButton=panel.querySelector('.egp-send');

    sendButton.disabled=
      state.loading||state.sending||
      !g||!recipient||total>state.balance||Boolean(pkScope&&!pkScope.valid());

    giftText(
      sendButton,
      state.sending?'Gönderiliyor…':'Hediye gönder'
    );

    giftText(
      panel.querySelector('[data-budget]'),
      g&&total>state.balance
        ?'Bu seçim için bakiyen yetersiz.'
        :'Önizlemeler ücretsizdir.'
    );
  }

  async function refreshSelection(){
    const mode=selectionMode;
    const room=state.roomId;
    const request=++state.request;

    state.loading=true;
    state.gifts=[];
    state.gift=null;

    renderCards();
    renderSummary();
    notice('');

    try{
      const [catalog,favorites]=await Promise.all([
        window.ErisRoomGift.catalog(room),
        Promise.resolve().then(()=>
          window.ErisPlatform?.api(
            '/me/vip/benefits/favorites/gifts'
          )
        ).catch(()=>({items:[]}))
      ]);

      if(selectionMode!==mode||
         room!==state.roomId||
         request!==state.request)return;

      const rows=Array.isArray(catalog)
        ?catalog:catalog?.items||catalog?.gifts||[];

      const seen=new Set();

      state.gifts=rows.filter(item=>{
        const p=price(item);
        const id=key(item);

        if(!(item.gift_key||item.id)||
           seen.has(id)||
           !Number.isSafeInteger(p)||
           p<1||p>1000000)return false;

        seen.add(id);
        return true;
      });

      state.favoriteIds=new Set(
        (favorites?.items||[]).map(i=>String(i.id))
      );

      const fav=root().querySelector(
        '[data-cat="favorites"]'
      );

      if(fav)fav.hidden=!state.favoriteIds.size;

      if(!state.favoriteIds.size&&
         state.category==='favorites')
        state.category='agora';

      root().querySelectorAll('[data-cat]').forEach(b=>
        b.classList.toggle(
          'active',b.dataset.cat===state.category
        )
      );

      state.loading=false;
      renderCards();
      renderSummary();

    }catch(e){
      if(selectionMode!==mode||
         room!==state.roomId||
         request!==state.request)return;

      state.loading=false;
      renderCards();
      renderSummary();

      notice(
        'Hediyeler yüklenemedi. Yenile düğmesiyle tekrar dene.'
      );
    }
  }

  async function refresh(){
    if(selectionMode)return refreshSelection();const room=state.roomId,request=++state.request;state.loading=true;renderCards();renderSummary();notice('');try{
const [me,members,catalog,favorites]=await Promise.all([window.ErisPlatform.getMe(),window.ErisPlatform.api('/rooms/'+encodeURIComponent(room)+'/members'),window.ErisRoomGift.catalog(room),window.ErisPlatform.api('/me/vip/benefits/favorites/gifts').catch(()=>({items:[]}))]);if(room!==state.roomId||request!==state.request)return;state.balance=Number(me.lidya||0);state.gifts=Array.isArray(catalog)?catalog:catalog.items||catalog.gifts||[];const favoritesSet=new Set((favorites.items||[]).map(i=>i.id));state.favoriteIds=favoritesSet;const favTab=root().querySelector('[data-cat="favorites"]');if(favTab)favTab.hidden=!favoritesSet.size;if(!favoritesSet.size&&state.category==='favorites')state.category='agora';root().querySelectorAll('[data-cat]').forEach(b=>b.classList.toggle('active',b.dataset.cat===state.category));state.gifts.sort((a,b)=>Number(favoritesSet.has(key(b)))-Number(favoritesSet.has(key(a))));state.recipients=[{id:'@mic',name:'Mikrofondaki herkes'},{id:'@room',name:'Odadaki herkes'},...(Array.isArray(members)?members:[]).map(m=>({id:String(m.user_id),name:m.nickname||'Kullanıcı',fallback:!m.nickname}))];if(pkScope){state.recipients=[{id:pkScope.uid,name:pkScope.name,fallback:!pkScope.name}];state.recipient=pkScope.uid;}if(!state.recipients.some(r=>r.id===state.recipient))state.recipient=null;state.loading=false;renderRecipients();renderCards();renderSummary();}catch(e){if(room===state.roomId&&request===state.request){state.loading=false;renderCards();renderSummary();notice(e.message||'Hediyeler yüklenemedi. Yenile düğmesiyle tekrar dene.',!!e.message)}}}
  async function send(){
    if(selectionMode){
      const item=gift();

      if(state.loading||state.sending||!item)return;
      if(selectionMode.room!==state.roomId)return;

      selectionMode.selected={
        kind:'gift',
        key:key(item),
        name:String(item.name||key(item)),
        price:price(item),
        image:artworkUrl(item)
      };

      close();
      return;
    }const g=gift(),r=state.recipients.find(r=>r.id===state.recipient),room=state.roomId;if(state.sending||state.loading||!g||!r||price(g)*state.quantity>state.balance)return;const quantity=state.quantity,target=r.id==='@mic'?'mic':r.id==='@room'?'room':'user';const scope=pkScope;if(scope&&(!scope.valid()||r.id!==scope.uid||target!=='user'))return;state.sending=true;renderSummary();try{const request=scope?scope.request('wallet',key(g),quantity):null;await window.ErisPlatform.api('/rooms/'+encodeURIComponent(room)+'/gifts',{method:'POST',body:JSON.stringify({target,recipient_id:target==='user'?r.id:null,gift_key:key(g),quantity,...(scope?{pk_battle_id:scope.id,pk_request_id:request}:{})})});if(scope)scope.complete('wallet',key(g),quantity,request);if(state.roomId===room&&(!scope||pkScope===scope)){state.balance=Math.max(0,state.balance-price(g)*quantity);close();}window.toast?.(giftTr('Hediye gönderildi'));}catch(e){if(state.roomId===room)notice(e.message||'Hediye gönderilemedi.',!!e.message)}finally{state.sending=false;renderSummary();}}
  function ensureUi(){if(root()||!document.body)return;const shade=document.createElement('button');shade.id='erisGiftPickerShade';shade.type='button';shade.hidden=true;shade.setAttribute('aria-label','Hediye menüsünü kapat');shade.onclick=close;document.body.append(shade);const p=document.createElement('section');p.id='erischatGiftPanel';p.className='agora-picker';p.setAttribute('role','dialog');p.setAttribute('aria-modal','true');p.setAttribute('aria-label','Hediye gönder');p.innerHTML='<header class="egp-head"><div><small>LİDYACHAT · HEDİYELER</small><h2>Bir hediye, bir mutluluk.</h2><div class="egp-balance" id="egpBalance">Bakiye yükleniyor…</div></div><button class="egp-close" type="button" aria-label="Kapat">×</button></header><div class="agora-picker-body"><div class="agora-label">Kime göndermek istersin?</div><div class="egp-row" id="egpRecipients"></div><div class="egp-cats" id="egpCategories"></div><div class="agora-category-head"><div><b data-category-title></b><small data-category-count></small></div><button type="button" data-gift-sound aria-pressed="true">Ses açık</button></div><label class="agora-search"><span data-l10n="Hediye ara">Hediye ara</span><input type="search" placeholder="Örn. Zeytin Dalı" aria-label="Hediye ara" maxlength="80"></label><div class="egp-grid" id="egpGifts"></div><div class="egp-note" data-note role="status"></div><button type="button" data-retry>Listeyi yenile</button></div><footer class="agora-footer"><div class="egp-qty" id="egpQuantity"><span>Adet</span></div><div class="agora-summary"><div><b data-selected>Bir hediye seç</b><small data-target>Alıcı seç</small></div><strong data-total>0 Lidya</strong></div><button type="button" class="egp-send">Hediye gönder</button><small data-budget>Önizlemeler ücretsizdir.</small></footer>';
    for(const node of p.querySelectorAll(
      '.egp-head small,.egp-head h2,'
      +'#egpBalance,.agora-label,'
      +'[data-retry],#egpQuantity span,'
      +'[data-selected],[data-target],'
      +'.egp-send,[data-budget]'
    )){
      giftText(node,node.textContent);
    }

    for(const node of p.querySelectorAll(
      '[aria-label]'
    )){
      giftText(
        node,node.getAttribute('aria-label'),
        [],'aria-label'
      );
    }

    const search=p.querySelector(
      'input[type=search]'
    );

    giftText(
      search,'Örn. Zeytin Dalı',
      [],'placeholder'
    );

    giftText(
      shade,'Hediye menüsünü kapat',
      [],'aria-label'
    );

    giftText(
      p,'Hediye gönder',[],'aria-label'
    );

    document.body.append(p);
    window.LidyaI18n?.apply(p);p.addEventListener('keydown',e=>{if(e.key!=='Tab'||document.querySelector('.eris-gift-cinema[data-mode="preview"]'))return;const list=[...p.querySelectorAll('button:not(:disabled),input:not(:disabled)')].filter(el=>el.getClientRects().length);const first=list[0],last=list.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}});p.querySelector('.egp-close').onclick=close;p.querySelector('.egp-send').onclick=send;p.querySelector('[data-retry]').onclick=refresh;p.querySelector('input[type=search]').oninput=e=>{state.search=e.target.value;renderCards()};p.querySelector('[data-gift-sound]').onclick=()=>window.ErisGiftStage?.soundEnabled?.(!window.ErisGiftStage.soundEnabled());
    p.querySelector('#egpCategories').innerHTML=cats.map(c=>'<button class="egp-cat'+(c[0]===state.category?' active':'')+'" type="button" data-cat="'+c[0]+'">'+esc(c[1])+'</button>').join('');p.querySelectorAll('[data-cat]').forEach(b=>{
      const cat=cats.find(c=>c[0]===b.dataset.cat);
      if(cat)giftText(b,cat[1]);
    });

    p.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{if(state.sending)return;state.category=b.dataset.cat;p.querySelectorAll('[data-cat]').forEach(el=>el.classList.toggle('active',el===b));renderCards()});
    for(const q of [1,3,5,9,49,99]){const b=document.createElement('button');b.type='button';b.dataset.qty=q;b.textContent=q;b.onclick=()=>{if(state.sending)return;state.quantity=q;p.querySelectorAll('[data-qty]').forEach(el=>{el.classList.toggle('active',el===b);el.setAttribute('aria-pressed',String(el===b))});renderSummary()};p.querySelector('#egpQuantity').append(b)}
  }
  function setRoom(id,open=false,selection=null,recipient=null,scope=null){
    ensureUi();

    if(selectionMode){
      if(open)return false;

      if(String(id||'')!==String(state.roomId||''))
        close();
    }if(String(id||'')!==String(state.roomId||''))state.request++;state.roomId=id?String(id):null;if(!open){if(!id)close();return}if(state.sending)return window.toast?.(giftTr('Hediye gönderimi tamamlanıyor.'));selectionMode=selection;pkScope=scope;

    if(selectionMode){
      selectionMode.previousCategory=state.category;
      state.category='agora';

      root().setAttribute('data-lrv-pick','1');
      root().setAttribute(
        'aria-label',selectionLabel()
      );
    }else{
      root().removeAttribute('data-lrv-pick');
    }

    state.gift=null;
    state.recipient=recipient?String(recipient):null;
    state.quantity=1;
    state.search='';state.gifts=[];state.favoriteIds=new Set();const favTab=root().querySelector('[data-cat="favorites"]');if(favTab)favTab.hidden=true;state.recipients=[];root().querySelector('input[type=search]').value='';root().querySelectorAll('[data-qty]').forEach(b=>b.classList.toggle('active',b.dataset.qty==='1'));lockPage();root().classList.add('show');root().querySelector('.egp-close').focus({preventScroll:true});document.getElementById('erisGiftPickerShade').hidden=false;const enabled=window.ErisGiftStage?.soundEnabled?.()!==false;giftText(
      root().querySelector('[data-gift-sound]'),
      enabled?'Ses açık':'Ses kapalı'
    );root().querySelector('[data-gift-sound]').setAttribute('aria-pressed',String(enabled));refresh();return true;}
  window.openRoomGift=id=>setRoom(id||window.ErisCurrentRoomId||window.currentRoomId,true);
  window.ErisRoomGiftUI={
    close,
    openForRecipient(room,recipient){
      if(!room||!recipient||state.sending||selectionMode||root()?.classList.contains('show'))return false;
      return setRoom(room,true,null,recipient)===true;
    },

    openForPK(room,recipient,scope){
      if(!scope||!scope.valid()||String(recipient)!==scope.uid||state.sending||selectionMode||root()?.classList.contains('show'))return false;
      return setRoom(room,true,null,recipient,scope)===true;
    },
    openPKBag(){
      const scope=pkScope;
      if(!scope)return false;
      if(state.sending||!scope.valid())return true;
      close();scope.openBag();return true;
    },
    closePK(){if(pkScope&&!pkScope.valid())close();},
    openSelection(room,onDone){
      ensureUi();

      if(!room||
         typeof onDone!=='function'||
         state.sending||
         selectionMode||
         root()?.classList.contains('show'))
        return false;

      return setRoom(room,true,{
        room:String(room),
        onDone,
        selected:null
      })===true;
    },

    closeSelection(){
      if(selectionMode)close();
    }
  };window.addEventListener('erischat:room-ws',e=>{if(e.detail?.state==='open')setRoom(e.detail.roomId);if(e.detail?.state==='closed'&&String(e.detail.roomId)===state.roomId)setRoom(null)});window.addEventListener('erischat:room-closed',()=>setRoom(null));
  window.addEventListener('lidyachat:language-change',()=>{if(root()?.classList.contains('show')){renderCards();renderSummary();}});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&root()?.classList.contains('show')&&!document.querySelector('.eris-gift-cinema'))close()});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ensureUi,{once:true});else ensureUi();
})();
