(() => {
 'use strict';
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const colors=['#b52332','#165fa7','#202832','#946000'], names=['Kırmızı','Mavi','Siyah','Sarı'];
 const host=()=>document.getElementById('erisRoomSurface');
 let rid='',epoch=0,data=null,hidden='',visible=false,pending=false,polling=null,error='',order=[],selected=[],groups=[],editor=null,lastRound='',lastHand=0,offset=0,stake=50,mode='solo',progressive=false,handCount=3,retry=null,menu=false,penalties=true,processing=null,showScores=false,rulesOpen=false;
 const dismissedResults=new Set(),retiredRounds=new Set();
 let connectionError='',tableView='table',drag=null,suppressClickUntil=0;
 let slots=[];
 function cancelDrag(){if(!drag)return;drag.ghost?.remove();drag.source?.classList.remove('o101-drag-source');host()?.querySelectorAll('.o101-drop-hover').forEach(n=>n.classList.remove('o101-drop-hover'));drag=null;}
 const resultKey=s=>rid+'/'+s?.round_id;
 const state=()=>data?.state, me=()=>state()?.players.find(p=>p.user_id===data.my_id);
 const mine=()=>state()?.status==='playing'&&me()?.seat===state().turn&&data?.seats.some(q=>q.user_id===data.my_id&&q.seat===me()?.seat);
 const api=opts=>window.ErisPlatform.api('/rooms/'+encodeURIComponent(rid)+'/okey101',opts);
 const face=t=>t>=104?state().joker:[Math.floor(t/26),t%13+1];
 const wild=t=>t<104&&face(t).every((v,i)=>v===state().joker[i]);
 function tile(t,f=face(t),attrs='') {
   const isWild=wild(t),isFake=t>=104,selectable=attrs.includes('data-tile=');
   return '<button type="button" class="o101-tile '+(isWild?'wild ':'')+(isFake?'fake ':'')+(selected.includes(t)&&selectable?'chosen':'')+'" data-suit="'+f[0]+'" style="--tile-color:'+colors[f[0]]+'" '+attrs+(selectable?' aria-pressed="'+selected.includes(t)+'"':attrs?'':' tabindex="-1"')+' aria-label="'+names[f[0]]+' '+f[1]+(isWild?' gerçek okey':isFake?' sahte okey':'')+'"><b>'+f[1]+'</b><i aria-hidden="true">'+(isWild?'★':isFake?'◇':['●','◆','♠','✦'][f[0]])+'</i></button>';
 }

 function clear(){cancelDrag();slots=[];host()?.querySelectorAll('.o101-root').forEach(n=>n.remove());host()?.classList.remove('okey101-mode');visible=false;editor=null;processing=null;}
 function hide(){hidden=state()?.round_id||'empty';clear();}
 function viewSignature(v){if(!v)return '';const s=v.state?{...v.state}:null;if(s){delete s.version;delete s.events;delete s.deadline;delete s.bot_due;delete s.server_time;}return JSON.stringify({...v,state:s,server_time:undefined});}
 function receive(v){if(v.state&&retiredRounds.has(v.state.round_id))return;const previous=state();if(previous&&v.state&&previous.round_id!==v.state.round_id)retiredRounds.add(previous.round_id);if(previous&&v.state?.round_id===previous.round_id&&v.state.version<previous.version)return;const same=previous&&viewSignature(v)===viewSignature(data);data=v;offset=v.server_time-Date.now()/1000;const s=v.state;
   if((window.ErisUnoActive||host()?.classList.contains('ludo-mode'))&&(!s||!['lobby','playing','hand_finished'].includes(s.status))){hidden=s?.round_id||'empty';clear();window.ErisOkey101Active=false;return;}
   if(s?.status==='finished'&&(window.ErisUnoActive||host()?.classList.contains('ludo-mode'))){hidden=s.round_id;clear();window.ErisOkey101Active=false;return;}
   window.ErisOkey101Active=!!s&&['lobby','playing','hand_finished'].includes(s.status);
   if(s&&['lobby','playing','hand_finished'].includes(s.status))window.dispatchEvent(new CustomEvent('erischat:okey101-active'));
   if(!s||s.status==='closed'){if(visible&&hidden!=='empty')render();else clear();return;}
   if(s.round_id!==lastRound||s.hand_number!==lastHand){order=[];selected=[];groups=[];editor=null;processing=null;showScores=false;rulesOpen=false;menu=s.status==='finished'&&dismissedResults.has(resultKey(s));lastRound=s.round_id;lastHand=s.hand_number;slots=[];tableView='table';mode=s.mode;progressive=s.progressive;handCount=s.hand_count;penalties=!!s.penalties;}
   if(hidden===s.round_id)return;
   if(hidden&&hidden!==s.round_id)hidden='';
   if(!same||!visible||!host()?.querySelector('.o101-root'))render();
 }
 async function poll(){if(!rid||polling||document.hidden||!window.ErisPlatform?.api)return;const token={};polling=token;const id=rid,gen=epoch;
   try{const v=await api();if(id===rid&&gen===epoch){turboDeniedUntil=0;const recovered=!!connectionError&&error===connectionError;if(recovered)error='';connectionError='';receive(v);if(recovered&&visible)render();}}catch(e){
     if(id===rid&&gen===epoch){
       if([401,403].includes(e.status))
         turboDeniedUntil=Date.now()+30000;

       if(visible){
         connectionError=e.message||'Bağlantı kurulamadı.';
         if(!retry)error=connectionError;
         render();
       }
     }
   }finally{if(polling===token)polling=null;}
 }
 async function send(action,extra={},key=null){if(pending||!rid)return;pending=true;error='';render();const id=rid,gen=epoch;
   const body={action,round_id:state()?.round_id||'',version:state()?.version||0,request_key:key||crypto.randomUUID(),...extra};
   try{const v=await api({method:'POST',body:JSON.stringify(body)});if(id!==rid||gen!==epoch)return;retry=null;if(action==='preview_lay'&&state()?.round_id===v.state?.round_id&&state()?.version>v.state?.version)return;if(action==='preview_lay'){processing={plan:v.processing_plan,version:v.state.version,tiles:extra.tiles??null};}else{groups=[];selected=[];editor=null;processing=null;}receive(v);
     const penalty=v.state?.events?.filter(e=>e.kind==='penalty'&&e.seat===me()?.seat).at(-1);
     if(action==='open'&&penalty?.reason==='wrong_open'&&penalty.seq>body.version)error='Hatalı açılış: '+(penalty.message||'Perleri kontrol edin.')+' • 101 ceza puanı';}
   catch(e){if(id!==rid||gen!==epoch)return;error=e.message||'İşlem tamamlanamadı.';if(!e.status||e.status>=500)retry=body;await poll();}
   finally{if(id===rid&&gen===epoch){pending=false;render();}}
 }
 const btn=(label,action,disabled=false)=>'<button type="button" data-action="'+action+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
 const reasons={wrong_open:'Hatalı açılış',discard_working:'İşlek taş atma',discard_okey:'Bitmeden okey atma',okey_retrieved:'Okeyinizin başka oyuncu tarafından alınması',wrong_take:'Soldan alınan taşı kullanmadan geri bırakma'};
 const rules='<details class="o101-rules"><summary>Oyun kuralları</summary><p>106 taş • Dört oyuncu • Başlayan 22, diğerleri 21 taş. Gösterge +1 aynı renk okeydir; sahte okey yalnızca o sayıyı temsil eder.</p><p>Aynı renkte ardışık en az 3 taş veya aynı sayıda farklı renkli 3–4 taş perdir. 12–13–1 geçersizdir. İlk açılış en az 101 puan ya da 5 aynı renk/sayı çifti. Katlamalı oyunda önceki açılışı geçmelisiniz. Çift açan oyuncu tur başına en fazla iki taş işler. Dört oyuncu çift açarsa aynı el yeniden dağıtılır.</p><p>Açmadan taş işlenmez. Çift açan yeni seri açamaz. Soldan alınan taş açılmalı veya işlenmelidir. Masadaki okey temsil ettiği taşla değiştirilir; grupta dört renk tamamlanmalıdır. Son taş atılarak bitilir.</p><p>Normal bitiş −101; açmayan 202, açan eldeki toplam, çift açan iki katı. Eldeki her gerçek okey +101; bu ek ceza bitiş çarpanıyla katlanmaz. Okeyle bitişte −202 ve rakiplerin cezası iki kat. Elden bitiş aynı turda açıp bitmektir. Kimse açmadan doğrudan bitiş rakibe 404; okeyle 808. Taş biterse aynı elde kalan cezaları yazılır. Eşlide bitenin ortağı elde kalanlardan ceza almaz; daha önceki oyun içi cezalar korunur.</p><p>Cezalı masada hatalı açılış, bitmeden gerçek okey atma, işlek taş atma ve okeyinizin başka oyuncu tarafından alınması otomatik +101 puandır. Ceza puanları Lidya kesintisi değildir. Oyun içi cezalar ayrıca tutulur; bitiş çarpanlarıyla büyümez. Cezasız masada bu cezalar yoktur. Soldan alınan taşı kullanmadan geri bırakmak cezalı masada +101’dir. Taş değeri ×10/×20 ve gösterge çifti varyantları kullanılmaz.</p><p>Maç sonunda en düşük toplam kazanır. Eşlide 1+3 ve 2+4 takım. Eşit puanda havuz paylaşılır; bölünmeyen Lidya koltuk sırasıyla dağıtılır. Ayrılanın yerine bot oynar; süre 45 saniye. X yalnızca görünümü kapatır. Oda yönetimi iptal ederse paylar iade edilir.</p></details>';
  function syncSeats(){
    const strip=host()?.querySelector('.o101-seat-strip');if(!strip)return;
    const originals=[...host().querySelectorAll('.eris-room-stage > .eris-seat')];
    const scroll=strip.scrollLeft;
    const existing=new Map([...strip.children].map(n=>[n.dataset.seatNumber,n]));
    const keep=new Set();
    originals.forEach((real,index)=>{
      const number=String(real.dataset.seatNumber||index+1);
      let clone=existing.get(number);
      if(!clone){
        clone=real.cloneNode(true);
        clone.classList.remove('eris-seat');clone.classList.add('o101-seat-proxy');
        clone.dataset.seatNumber=number;
        clone.addEventListener('click',e=>{
          e.preventDefault();e.stopImmediatePropagation();
          const live=[...host().querySelectorAll('.eris-room-stage > .eris-seat')].find(n=>String(n.dataset.seatNumber)===number);
          if(!live)return;
          if(window.ErisRoomSeatMenu)window.ErisRoomSeatMenu(live,clone);else live.click();
        });
      }
      if(clone.__sourceHTML!==real.outerHTML){
        clone.innerHTML=real.innerHTML;
        clone.className=real.className.replace(/\beris-seat\b/g,'').trim()+' o101-seat-proxy';
        for(const [key,value] of Object.entries(real.dataset))clone.dataset[key]=value;
        clone.dataset.seatNumber=number;
        clone.removeAttribute('id');clone.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));
        clone.style.visibility='visible';clone.style.pointerEvents='auto';
        clone.__sourceHTML=real.outerHTML;
      }
      keep.add(clone);
      // Appending an existing button unnecessarily also moves the scroll.
      if(strip.children[index]!==clone)strip.insertBefore(clone,strip.children[index]||null);
    });
    [...strip.children].forEach(n=>{if(!keep.has(n))n.remove();});
    strip.scrollLeft=scroll;
    strip.style.setProperty('--room-seat-rows',String(Math.max(1,Math.ceil(originals.length/8))));
  }
 function render(){cancelDrag();if(!data||!rid||hidden===state()?.round_id)return;const h=host();if(!h)return;
   let root=h.querySelector('.o101-root');if(!root){root=document.createElement('section');root.className='o101-root';root.innerHTML='<div class="o101-seat-strip" aria-label="Oda koltukları"></div><header class="o101-head"></header><div class="o101-content"></div><div class="o101-error" role="alert"></div>';h.append(root);}h.classList.add('okey101-mode');visible=true;
   const s=state(),p=me(),lobby=!s||['closed','lobby'].includes(s.status)||menu;
   root.dataset.phase=lobby?'lobby':'playing';root.setAttribute('aria-label','Lidya 101 Okey');root.setAttribute('aria-busy',String(pending));
   root.querySelector('.o101-head').innerHTML='<strong><span class="o101-brand-mark" aria-hidden="true">101</span><span>LİDYA<small>101 OKEY</small></span></strong><span class="o101-head-meta">'+esc(s?(s.mode==='paired'?'Eşli':'Tekli')+' • '+(s.progressive?'Katlamalı':'Katlamasız'):'Dört kişilik oda oyunu')+(s?'<small>Havuz '+Number(s.pool||s.players.reduce((n,p)=>n+p.stake,0)).toLocaleString('tr-TR')+' Lidya</small>':'')+'</span>'+btn('?', 'rules').replace('data-action="rules"','data-action="rules" aria-label="Oyun kuralları"')+btn('×','hide').replace('data-action="hide"','data-action="hide" aria-label="Oyunu gizle; odada kal"');

   root.querySelector('.o101-error').innerHTML=esc(error)+(retry?btn('İşlemi tekrar dene','retry'):'');
   syncSeats();
   const content=root.querySelector('.o101-content');
   const scrollTop=content.scrollTop;
   const scrollSelector='.o101-table,.o101-table-melds,.o101-rack-area,.o101-meld-row,.o101-editor,.o101-processing,.o101-score-panel';
   const scrollKey=n=>n.matches('.o101-meld-row')?'meld:'+n.closest('[data-meld]').dataset.meld:[...n.classList].find(c=>scrollSelector.includes('.'+c));
   const scrolls=new Map([...content.querySelectorAll(scrollSelector)].map(n=>[scrollKey(n),{top:n.scrollTop,left:n.scrollLeft}]));
   const toolsOpen=!!content.querySelector('.o101-tools')?.open;
   const focusKey=['data-tile','data-action','data-color','data-number','data-kind'].find(k=>content.contains(document.activeElement)&&document.activeElement?.hasAttribute(k));
   const focusValue=focusKey?document.activeElement.getAttribute(focusKey):null;
   const editorValues=[...content.querySelectorAll('.o101-editor select')].map(n=>({color:n.dataset.color,number:n.dataset.number,value:n.value}));
   const detailsOpen=!!content.querySelector('.o101-rules')?.open;
   const editorKind=content.querySelector('[data-kind]')?.value;
   const focused=document.activeElement;
   const editingConfig=lobby&&focused?.matches?.('select[data-config]')&&content.contains(focused);
   if(editingConfig&&!pending){
     root.addEventListener('focusout',()=>setTimeout(()=>{if(!root.contains(document.activeElement))render();else if(!document.activeElement?.matches?.('select[data-config]'))render();},0),{once:true});
     syncSeats();clock();return;
   }
   if(lobby){renderLobby(content);}
   else {renderGame(content);}
   content.scrollTop=scrollTop;
   if(toolsOpen&&content.querySelector('.o101-tools'))content.querySelector('.o101-tools').open=true;
   for(const n of content.querySelectorAll(scrollSelector)){const pos=scrolls.get(scrollKey(n));if(pos){n.scrollTop=pos.top;n.scrollLeft=pos.left;}}
   if(focusKey)content.querySelector('['+focusKey+'="'+CSS.escape(focusValue)+'"]')?.focus({preventScroll:true});
   const detail=content.querySelector('.o101-rules');if(detail)detail.open=detailsOpen;
   if(editorKind&&content.querySelector('[data-kind]'))content.querySelector('[data-kind]').value=editorKind;
   if(editor)for(const v of editorValues){const select=content.querySelector(v.color!==undefined?'[data-color="'+v.color+'"]':'[data-number="'+v.number+'"]');if(select)select.value=v.value;}
   root.querySelector('.o101-rule-overlay')?.remove();
   if(rulesOpen){const overlay=document.createElement('section');overlay.className='o101-rule-overlay';overlay.innerHTML=btn('×','close-rules')+rules;overlay.querySelector("details").open=true;root.append(overlay);}
   root.onclick=e=>{if(Date.now()<suppressClickUntil){e.preventDefault();return;}const b=e.target.closest('button');if(!b||b.disabled)return;
     if(b.dataset.tile!==undefined){const t=+b.dataset.tile;selected=selected.includes(t)?selected.filter(x=>x!==t):[...selected,t];render();return;}
     if(b.dataset.option!==undefined){const o=(data.lay_options||[])[+b.dataset.option];if(o)send('lay',{tile:o.tile,meld_id:o.meld_id,end:o.end,face:o.face});return;}
     if(b.dataset.lay){if(selected.length!==1)return notice('İşlemek için bir taş seçin.');const g=s.melds.find(x=>x.id===b.dataset.lay);openLay(g,b.dataset.end);return;}
     if(b.dataset.replace){if(selected.length!==1)return notice('Okey yerine koyacağınız tek taşı seçin.');send('replace',{tile:selected[0],meld_id:b.dataset.replace,index:+b.dataset.index});return;}
     action(b.dataset.action,b);
   };
   bindGestures(root);
 }

 function bindGestures(root){
   root.onpointerdown=e=>{
     suppressClickUntil=0;
     if(e.button!==0||!e.isPrimary||pending||editor||processing||rulesOpen||showScores)return;
     const source=e.target.closest('.o101-rack [data-tile],.o101-deck [data-source],.o101-discards [data-source="discard"]');
     if(!source||source.disabled)return;
     const t=source.dataset.tile===undefined?null:Number(source.dataset.tile),kind=t===null?source.dataset.source:'tile';
     if(kind!=='tile'&&(!mine()||state().phase!=='draw'||(kind==='discard'&&!source.querySelector('.o101-tile'))))return;
     drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,t,kind,source,version:state().version,round:state().round_id,active:false};

   };
   root.onpointermove=e=>{
     const d=drag;if(!d||d.pointer!==e.pointerId)return;
     if(!d.active&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<7)return;
     e.preventDefault();
     if(!d.active){root.setPointerCapture(e.pointerId);d.active=true;d.ghost=(d.source.querySelector('.o101-tile')||d.source).cloneNode(true);d.ghost.classList.add('o101-drag-ghost');d.ghost.removeAttribute('id');d.ghost.setAttribute('aria-hidden','true');root.append(d.ghost);d.source.classList.add('o101-drag-source');}
     d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';
     root.querySelectorAll('.o101-drop-hover').forEach(n=>n.classList.remove('o101-drop-hover'));
     const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-slot],[data-drop],.o101-meld');
     if(target&&root.contains(target))target.classList.add('o101-drop-hover');
   };
   root.onpointerup=e=>{
     const d=drag;if(!d||d.pointer!==e.pointerId)return;
     const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-slot],[data-drop],.o101-meld');
     const active=d.active;cancelDrag();if(root.hasPointerCapture(e.pointerId))root.releasePointerCapture(e.pointerId);
     if(!active){if(e.pointerType==='touch'&&d.kind==='tile'){e.preventDefault();suppressClickUntil=Date.now()+400;selected=selected.includes(d.t)?selected.filter(t=>t!==d.t):[...selected,d.t];render();}return;}suppressClickUntil=Date.now()+400;e.preventDefault();
     if(!target||!root.contains(target)||d.round!==state().round_id||d.version!==state().version||pending)return;
     if(target.dataset.slot!==undefined){
       if(d.kind!=='tile'){if(mine()&&state().phase==='draw')send('draw',{source:d.kind});return;}
       const from=slots.indexOf(d.t),to=Number(target.dataset.slot);if(from<0)return;
       [slots[from],slots[to]]=[slots[to],slots[from]];order=slots.filter(t=>t!==null);render();return;
     }
     if(d.kind!=='tile'||!me()?.hand.includes(d.t)||!mine()||state().phase!=='discard')return;
     if(target.dataset.drop==='discard'){send('discard',{tile:d.t});return;}
     if(target.dataset.drop==='open'){
       selected=selected.includes(d.t)?selected:[d.t];
       if(selected.length<2)return notice('Per açmak için birlikte kullanılacak taşları seçip masaya sürükle.');
       editor={tiles:[...selected]};render();return;
     }
     if(target.dataset.meld){
       const opts=(data.lay_options||[]).filter(o=>o.tile===d.t&&o.meld_id===target.dataset.meld);
       selected=[d.t];
       if(opts.length===1){const o=opts[0];send('lay',{tile:o.tile,meld_id:o.meld_id,end:o.end,face:o.face});}
       else if(opts.length){processing={};render();}
       else notice('Bu taş bu pere işlenemez.');
     }
   };
   root.onpointercancel=()=>cancelDrag();root.onlostpointercapture=e=>{if(e.target===root)cancelDrag();};
 }
 function notice(s){error=s;render();}
 function renderLobby(out){const s=state(),p=me(),seat=data.seats.find(p=>p.user_id===data.my_id)?.seat,first=s?.players.find(p=>p.seat===1),active=s?.status==='lobby';
   const configurable=(!active||(!s.players.length&&(s.host===data.my_id||data.can_manage)))&&!pending;
   if(active){mode=s.mode;progressive=s.progressive;handCount=s.hand_count;penalties=!!s.penalties;if(first&&seat!==1)stake=first.stake;}
   out.className='o101-content o101-lobby';
   out.innerHTML='<p data-l10n="İlk dört koltuk oyuncu, diğer oda üyeleri izleyicidir.">İlk dört koltuk oyuncu, diğer oda üyeleri izleyicidir.</p><div class="o101-settings"><label>Mod<select data-config="mode" '+(!configurable?'disabled':'')+'><option value="solo" '+(mode==='solo'?'selected':'')+'>Tekli</option><option value="paired" '+(mode==='paired'?'selected':'')+'>Eşli • 1+3 / 2+4</option></select></label><label>Açılış<select data-config="progressive" '+(!configurable?'disabled':'')+'><option value="0" '+(!progressive?'selected':'')+'>Katlamasız</option><option value="1" '+(progressive?'selected':'')+'>Katlamalı</option></select></label><label>El sayısı<select data-config="handCount" '+(!configurable?'disabled':'')+'>'+[1,3,5,7].map(n=>'<option '+(n===handCount?'selected':'')+'>'+n+'</option>').join('')+'</select></label><label>Hata cezaları<select data-config="penalties" '+(!configurable?'disabled':'')+'><option value="1" '+(penalties?'selected':'')+'>Cezalı • otomatik</option><option value="0" '+(!penalties?'selected':'')+'>Cezasız</option></select></label></div><div class="o101-players">'+[1,2,3,4].map(n=>{const q=active?s.players.find(p=>p.seat===n):null,card=data.seats.find(p=>p.seat===n);return '<article><b>'+n+'. '+esc(card?.name||'Boş koltuk')+'</b><small>'+(q?'Hazır • '+q.stake+' Lidya':'Hazır değil')+'</small></article>';}).join('')+'</div><p>Bakiye: '+data.balance.toLocaleString('tr-TR')+' Lidya</p><div class="o101-stakes">'+[50,100,150,200,250,300].map(n=>'<button data-action="stake" data-stake="'+n+'" class="'+(n===stake?'chosen':'')+'" '+((active&&first&&seat!==1)||pending?'disabled':'')+'>'+n+'</button>').join('')+'</div><div class="o101-lobby-actions">'+(!active?btn(menu?'Aynı ayarlarla yeni oyun':'Yeni oyun','create',pending||(!seat&&!data.can_manage)||!data.unlocked):((seat?btn(p?'Hazır payımı güncelle':'Hazırım • '+stake+' Lidya','ready',pending||(!first&&seat!==1)):'<p data-l10n="Oynamak için ilk dört koltuktan birine oturun.">Oynamak için ilk dört koltuktan birine oturun.</p>')+(p?btn('Vazgeç • Payımı iade et','withdraw',pending):'')+((s.host===data.my_id||data.can_manage)?btn('Oyunu başlat','start',pending||s.players.length!==4):'')))+(active&&data.can_manage?btn('Oyunu iptal et ve iade et','close',pending):'')+'</div>'+rules;
   out.querySelectorAll('[data-config]').forEach(el=>el.onchange=()=>{mode=out.querySelector('[data-config="mode"]').value;progressive=out.querySelector('[data-config="progressive"]').value==='1';handCount=+out.querySelector('[data-config="handCount"]').value;penalties=out.querySelector('[data-config="penalties"]').value==='1';if(active)send('configure',{mode,progressive,hand_count:handCount,penalties});});
 }
 function validGroup(g){const f=g.faces;
   if(new Set(g.tiles).size!==g.tiles.length)return false;
   if(g.kind==='pair')return f.length===2&&f[0][0]===f[1][0]&&f[0][1]===f[1][1];
   if(g.kind==='set')return f.length>=3&&f.length<=4&&new Set(f.map(x=>x[0])).size===f.length&&new Set(f.map(x=>x[1])).size===1;
   return f.length>=3&&new Set(f.map(x=>x[0])).size===1&&f.every((x,i)=>x[1]===f[0][1]+i&&x[1]<=13);
 }
 function meldArt(g){
   const opts=(data.lay_options||[]).filter(o=>selected.length===1&&o.tile===selected[0]&&o.meld_id===g.id);
   const owner=state().players.find(p=>p.seat===g.owner);
   const target=end=>{const list=opts.filter(o=>o.end===end);return list.map(o=>'<button type="button" class="o101-target" data-option="'+data.lay_options.indexOf(o)+'" aria-label="'+names[o.face[0]]+' '+o.face[1]+' işle">＋'+o.face[1]+'</button>').join('');};
   return '<article data-meld="'+g.id+'" class="o101-meld '+(opts.length?'can-lay':'')+'"><small>'+esc(owner?.name||g.owner)+ ' • '+(g.kind==='pair'?'Çift':g.kind==='run'?'Seri':'Grup')+'</small><div class="o101-meld-row">'+target('left')+g.tiles.map((t,i)=>tile(t,g.faces[i],wild(t)?'data-replace="'+g.id+'" data-index="'+i+'"':'')).join('')+target('right')+'</div></article>';
 }
 function renderScores(){
   const s=state();
   const table='<div class="o101-score-scroll"><table><thead><tr><th>El</th>'+s.players.map(p=>'<th>'+esc(p.name)+'</th>').join('')+'</tr></thead><tbody>'+s.history.map(h=>'<tr><td>'+h.hand+(h.kind==='redeal'?' • yeniden':'')+'</td>'+s.players.map(p=>'<td>'+h.scores[String(p.seat)]+'</td>').join('')+'</tr>').join('')+'<tr><th>Toplam</th>'+s.players.map(p=>'<th>'+p.score+'</th>').join('')+'</tr></tbody></table></div>';
   const breakdown=s.score_breakdown?'<div class="o101-breakdown">'+s.players.map(p=>{const b=s.score_breakdown[String(p.seat)];return '<p><b>'+esc(p.name)+'</b>: elde '+b.base+' × '+b.multiplier+'; elde okey '+b.held_okey+'; oyun içi ceza '+b.in_play+' → <strong>'+b.result+'</strong></p>';}).join('')+'</div>':'';
   const hands=['hand_finished','finished'].includes(s.status)?'<div class="o101-revealed-hands">'+s.players.map(p=>'<article><strong>'+esc(p.name)+'</strong><div>'+(p.hand||[]).map(t=>tile(t)).join('')+'</div></article>').join('')+'</div>':'';
   const ledger='<div class="o101-penalty-ledger">'+(s.penalty_log||[]).map(e=>'<p>'+esc(s.players.find(p=>p.seat===e.seat)?.name)+' • '+esc(reasons[e.reason]||e.reason)+' • +'+e.points+'</p>').join('')+'</div>';
   return '<section class="o101-score-panel"><strong>Puan cetveli</strong>'+btn('Kapat','scores')+table+breakdown+hands+ledger+'</section>';
 }
 function renderProcessing(){const plan=processing?.plan,chosen=selected.length===1?selected[0]:null;
   const opts=(data.lay_options||[]).filter(o=>o.tile===chosen);
   return '<section class="o101-processing" role="dialog" aria-label="Taş işle"><header><strong data-l10n="Taş işle">Taş işle</strong>'+btn('×','cancel-processing')+'</header><p data-l10n="Elle işlemek için bir taş seçip masada vurgulanan yere dokun. Okeyin temsil edeceği renk ve sayı hedefte gösterilir.">Elle işlemek için bir taş seçip masada vurgulanan yere dokun. Okeyin temsil edeceği renk ve sayı hedefte gösterilir.</p>'+btn('Elle seç: ıstakaya dön','manual-processing')+btn('Otomatik planı göster','preview-auto',pending)+ (selected.length?btn('Yalnız seçtiğim taşları planla','preview-selected',pending):'')+(plan?'<div class="o101-plan"><strong>'+plan.length+' taş işlenecek</strong>'+plan.map(o=>{const g=state().melds.find(g=>g.id===o.meld_id),owner=state().players.find(p=>p.seat===g?.owner);return '<div>'+tile(o.tile,o.face)+'<span>→ '+esc(owner?.name||'Masa')+' / '+(g?.kind==='run'?'Seri':'Grup')+' / '+(g?.faces||[]).map(f=>f[1]).join('–')+' / '+(o.end==='left'?'Başına':'Sonuna')+'</span></div>';}).join('')+'</div><p data-l10n="Gerçek okey otomatik kullanılmaz; son atış taşı elde kalır.">Gerçek okey otomatik kullanılmaz; son atış taşı elde kalır.</p>'+btn('Onayla ve işle','confirm-auto',pending||!plan.length||processing.version!==state().version):'')+'<small>Birden fazla geçerli yer varsa otomatik planı uygulamak yerine kendi yerini seçebilirsin. Otomatik plan geçerli bir öneridir; her durumda en iyi stratejiyi bulma iddiası yoktur. Çift açan oyuncu tur başına en fazla iki taş işler.</small>'+ (chosen!==null?'<div class="o101-manual-options">'+opts.map(o=>{const g=state().melds.find(g=>g.id===o.meld_id),owner=state().players.find(p=>p.seat===g?.owner);return btn(names[o.face[0]]+' '+o.face[1]+' → '+esc(owner?.name||'Masa')+' / '+(g?.faces||[]).map(f=>f[1]).join('–')+' / '+(o.end==='left'?'Başına':'Sonuna'),'manual-option').replace('data-action="manual-option"','data-option="'+data.lay_options.indexOf(o)+'"');}).join('')+'</div>':'')+'</section>';
 }
 function renderGame(out){const s=state(),p=me(),hand=p?.hand||[];
   order=order.filter(t=>hand.includes(t));hand.forEach(t=>{if(!order.includes(t))order.push(t);});selected=selected.filter(t=>hand.includes(t));
   groups=groups.filter(g=>g.tiles.every(t=>hand.includes(t)));
   if(editor&&(!mine()||s.phase!=='discard'||!editor.tiles.every(t=>hand.includes(t))))editor=null;
   if(processing&&(!mine()||s.phase!=='discard'))processing=null;
   const draft=new Set(groups.flatMap(g=>g.tiles)),remaining=hand.filter(t=>!draft.has(t));
   const total=groups.reduce((n,g)=>n+(g.kind==='pair'?0:g.faces.reduce((a,f)=>a+f[1],0)),0),pairCount=groups.filter(g=>g.kind==='pair').length;
   out.className='o101-content o101-game';
   const mineTurn=mine()&&s.phase==='discard'&&!pending;
   const mySeat=p?.seat||1;
   const position=n=>['bottom','right','top','left'][(n-mySeat+4)%4];
   const meldSection=(pair)=>'<section class="o101-meld-section"><h3>'+(pair?'Çift alanı':'Seri ve grup alanı')+'</h3><div class="o101-melds">'+s.melds.filter(g=>(g.kind==='pair')===pair).map(meldArt).join('')+'</div></section>';
   const cards='<div class="o101-players o101-table-players">'+s.players.map(q=>'<article data-position="'+position(q.seat)+'" class="'+(q.seat===s.turn?'turn':'')+'"><b>'+esc(q.name)+(q.user_id===data.my_id?' (Sen)':'')+'</b><small>'+q.hand_count+' taş • '+q.score+' puan'+(q.opened?' • '+(q.opened==='pair'?'Çift':'Seri'):'')+(q.bot?' • BOT':'')+'</small></article>').join('')+'</div>';
   const info='<div class="o101-info"><span>El '+s.hand_number+'/'+s.hand_count+' • Açılış '+s.threshold+' / '+s.pair_threshold+' çift • '+(s.penalties?'Cezalı':'Cezasız')+'</span><span data-clock></span>'+btn('Puanlar','scores')+'</div>';
   const deck='<div class="o101-deck"><div>Gösterge '+tile(s.indicator)+'</div>'+'<button class="o101-stock-count o101-draw-source" data-source="stock" data-action="draw-stock" '+(!mine()||s.phase!=='draw'||pending?'disabled':'')+' aria-label="Kapalı desteden taş çek; ıstakana sürükle"><span class="o101-tile-back">101</span><b>'+s.stock_count+' taş</b></button>'+'<div>Okey <span class="o101-joker-face" style="color:'+colors[s.joker[0]]+'">'+s.joker[1]+' ★</span></div></div>';
   const discards='<div class="o101-discards o101-spatial-discards">'+[1,2,3,4].map(n=>{const t=s.discards[String(n)].at(-1);const who=s.players.find(p=>p.seat===n);return '<div data-drop="'+(n===mySeat?'discard':'')+'" data-source="'+(n===(mySeat+2)%4+1?'discard':'')+'" data-position="'+position(n)+'"><small>'+esc(who?.name||n+'. oyuncu')+(n===mySeat?' • Buraya at':n===(mySeat+2)%4+1?' • Soldan çek':' • Son taş')+'</small>'+(t===undefined?'<span class="o101-empty-discard">—</span>':tile(t,face(t),n===(mySeat+2)%4+1?'data-action="draw-discard" '+(!mine()||s.phase!=='draw'||pending?'disabled':''):''))+'</div>';}).join('')+'</div>';
   const table='<div data-view="'+tableView+'" class="o101-table o101-premium-table" role="region" aria-label="Oyun masası ve açılan perler" tabindex="0"><nav class="o101-table-nav" aria-label="Masa görünümü">'+btn('Masa','table-view').replace('data-action="table-view"','data-action="table-view" aria-pressed="'+(tableView==='table')+'"')+btn('Açılan perler · '+s.melds.length,'meld-view').replace('data-action="meld-view"','data-action="meld-view" aria-pressed="'+(tableView==='melds')+'"')+'</nav>'+cards+deck+discards+'<div class="o101-table-melds">'+meldSection(false)+meldSection(true)+'</div><div class="o101-open-drop" data-drop="open">Seçtiğin per taşlarını buraya sürükle</div></div>';
   const result=s.status==='finished'?'<div class="o101-result"><strong data-l10n="Maç tamamlandı">Maç tamamlandı</strong><p>'+s.players.filter(q=>s.winners.includes(q.seat)).map(q=>esc(q.name)+' • '+s.payouts?.[String(q.seat)]+' Lidya').join('<br>')+'</p>'+btn('Ana menü','menu')+btn('Tekrar','restart',pending)+btn('Puan cetveli','scores')+'</div>':s.status==='hand_finished'?'<div class="o101-result"><strong>'+(s.redeal?'Dört oyuncu çift açtı':'El tamamlandı')+'</strong><p>'+s.players.map(q=>esc(q.name)+': '+s.round_scores[String(q.seat)]).join(' • ')+'</p><small>'+(s.redeal?'Aynı el yeniden dağıtılacak.':'Sonraki el otomatik başlayacak.')+'</small>'+btn('Puan cetveli','scores')+'</div>':'';
   const rackTiles=order.filter(t=>!draft.has(t));
   slots=slots.map(t=>rackTiles.includes(t)?t:null);
   if(!slots.length)slots=Array(30).fill(null);
   for(const t of rackTiles)if(!slots.includes(t)){let i=slots.indexOf(null);if(i<0)i=slots.length;slots[i]=t;}
   const rack=p&&s.status==='playing'?'<div class="o101-rack-title"><strong>Istakan · '+hand.length+' taş</strong><span aria-live="polite">'+(selected.length?selected.length+' taş seçili':'Taşları sürükleyerek diz' )+'</span></div><div class="o101-rack" role="group" aria-label="Elinizdeki taşlar">'+slots.map((t,i)=>'<div class="o101-rack-slot" data-slot="'+i+'">'+(t===null?'':tile(t,face(t),'data-tile="'+t+'"'))+'</div>').join('')+'</div><div class="o101-quick-tools">'+btn('Seri diz','sort')+btn('Çift diz','sort-pairs')+btn('Per aç','editor',!mineTurn||!selected.length)+btn('İşle','process',!mineTurn||!p.opened)+'</div><details class="o101-tools"><summary>Diğer işlemler</summary><div class="o101-actions o101-primary-actions">'+(s.phase==='draw'?btn('Kapalıdan çek','draw-stock',!mine()||pending):btn('Per hazırla','editor',!mineTurn||!selected.length))+(s.phase==='draw'?btn('Soldan çek','draw-discard',!mine()||pending):btn('Taş işle','process',!mineTurn||!p.opened))+btn('Taşı at','discard',!mineTurn||selected.length!==1)+'</div><div class="o101-actions">'+btn('Seri diz','sort')+btn('Çift diz','sort-pairs')+btn('Per ekle','editor',!mineTurn||!selected.length)+btn('Seri öner','suggest',!mineTurn)+btn('Çift öner','suggest-pairs',!mineTurn)+btn('Sola taşı','move-left',selected.length!==1)+btn('Sağa taşı','move-right',selected.length!==1)+btn('Seçimi temizle','clear-selection',!selected.length)+btn('Alınan taşı geri bırak','return-discard',!mineTurn||!data.can_return_discard)+'</div></details>' :(!p?'<p class="o101-watch" data-l10n="İzleyicisiniz. Oyun sürerken oyuncuların taşları gizlidir.">İzleyicisiniz. Oyun sürerken oyuncuların taşları gizlidir.</p>':'');
   const draftHtml=groups.length?'<div class="o101-draft"><strong>Açılış: '+(pairCount?pairCount+' çift / '+s.pair_threshold+' çift':total+' puan / '+s.threshold+' puan')+'</strong>'+groups.map((g,i)=>'<article>'+g.tiles.map((t,j)=>tile(t,g.faces[j])).join('')+'<button data-action="remove-group" data-group="'+i+'">×</button></article>').join('')+btn('Perleri aç','open',pending)+(remaining.length===1?btn('Aç ve bitir','open-finish',pending):'')+btn('Taslağı temizle','clear-groups')+'</div>':'';
   const lastPenalty=s.penalty_log?.at(-1);const notice=lastPenalty?'<div class="o101-penalty"><b>'+esc(s.players.find(q=>q.seat===lastPenalty.seat)?.name)+'</b> • '+esc(reasons[lastPenalty.reason]||lastPenalty.reason)+' • +'+lastPenalty.points+' puan</div>':'';
   const current=s.players.find(q=>q.seat===s.turn);
   const turnHint=s.status==='playing'?'<div class="o101-turn-status '+(mine()?'is-mine':'')+'" role="status">'+(pending?'Hamle gönderiliyor…':mine()?(s.phase==='draw'?'Sıra sende · Kapalıdan veya soldan taş çek':'Sıra sende · Per aç, taş işle veya bir taş at'):esc(current?.name||'Oyuncu')+' oynuyor · Sıranı bekle')+'</div>':'';
   out.innerHTML=info+turnHint+notice+table+'<div class="o101-rack-area" aria-label="Istaka ve oyun işlemleri">'+result+rack+draftHtml+'</div>'+(showScores?renderScores():'')+(processing?renderProcessing():'');
   if(editor){renderEditor(out);const f=editor.tiles.map(face),kind=['pair','run','set'].find(kind=>validGroup({kind,tiles:editor.tiles,faces:f}));if(kind)out.querySelector('[data-kind]').value=kind;}clock();

 }
 function renderEditor(out){const edit=document.createElement('section');edit.className='o101-editor';edit.setAttribute('role','dialog');edit.setAttribute('aria-label','Per düzenle');
   edit.innerHTML='<strong>'+ (editor.lay?'Okeyin temsil edeceği taş':'Per düzenle • seçtiğiniz sırada')+'</strong><div>'+editor.tiles.map(t=>'<label>'+tile(t)+'<span data-l10n="Temsil ettiği">Temsil ettiği</span><select data-color="'+t+'" '+(!wild(t)?'disabled':'')+'>'+names.map((n,c)=>'<option value="'+c+'" '+(face(t)[0]===c?'selected':'')+'>'+n+'</option>').join('')+'</select><select data-number="'+t+'" '+(!wild(t)?'disabled':'')+'>'+Array.from({length:13},(_,i)=>'<option '+(face(t)[1]===i+1?'selected':'')+'>'+(i+1)+'</option>').join('')+'</select></label>').join('')+'</div>'+(editor.lay?'':'<select data-kind><option value="run">Seri</option><option value="set">Grup</option><option value="pair">Çift</option></select>')+btn('Onayla','confirm-editor')+btn('Vazgeç','cancel-editor');out.append(edit);
 }
 function openLay(g,end){const t=selected[0];if(wild(t)){editor={tiles:[t],lay:g.id,end};render();}else send('lay',{tile:t,meld_id:g.id,end});}
 function action(a,b){const s=state();if(!a)return;
   if(a==='table-view'||a==='meld-view'){tableView=a==='table-view'?'table':'melds';render();host()?.querySelector('.o101-table')?.scrollTo(0,0);return;}
   if(a==='hide')return hide();
   if(a==='rules'){editor=null;processing=null;showScores=false;rulesOpen=true;render();return;}
   if(a==='close-rules'){rulesOpen=false;render();return;}
   if(a==='retry'&&retry){const q=retry;return send(q.action,q,q.request_key);}
   if(a==='menu'){menu=true;dismissedResults.add(resultKey(state()));rulesOpen=false;editor=null;processing=null;showScores=false;render();return;}
   if(a==='create')return send(menu?'restart':'create',{mode,progressive,hand_count:handCount,penalties});
   if(a==='restart')return send('restart');
   if(a==='stake'){stake=+b.dataset.stake;render();return;}
   if(['start','withdraw'].includes(a))return send(a);
   if(a==='close'){if(window.confirm((globalThis.window?.LidyaI18n?.t?.("Oyunu kapatıp katılım paylarını iade etmek istiyor musunuz?")??"Oyunu kapatıp katılım paylarını iade etmek istiyor musunuz?")))send('close');return;}
   if(a==='ready')return send('ready',{stake});
   if(a==='draw-stock'||a==='draw-discard')return send('draw',{source:a==='draw-stock'?'stock':'discard'});
   if(a==='return-discard'){if(window.confirm('Soldan aldığın taş hâlâ elindeyse geri bırakılır ve kapalıdan çekilir.'+(state().penalties?' Kullanılmadan geri bırakılan taş için 101 ceza yazılır.':'')))send('return_discard');return;}
   if(a==='clear-selection'){selected=[];render();return;}
   if(a==='move-left'||a==='move-right'){if(selected.length!==1)return;const t=selected[0],i=order.indexOf(t),j=i+(a==='move-left'?-1:1);if(i>=0&&j>=0&&j<order.length){const a=slots.indexOf(order[i]),b=slots.indexOf(order[j]);[slots[a],slots[b]]=[slots[b],slots[a]];[order[i],order[j]]=[order[j],order[i]];render();}return;}
   if(a==='discard')return send('discard',{tile:selected[0]});
   if(a==='sort'||a==='sort-pairs'){slots=[];order.sort((x,y)=>a==='sort'?face(x)[0]-face(y)[0]||face(x)[1]-face(y)[1]:face(x)[1]-face(y)[1]||face(x)[0]-face(y)[0]);render();return;}
   if(a==='scores'){editor=null;processing=null;rulesOpen=false;showScores=!showScores;render();return;}
   if(a==='process'){editor=null;showScores=false;rulesOpen=false;processing={};render();return;}
   if(a==='manual-processing'){processing=null;tableView='melds';notice('Istakadan tek taş seç; masada vurgulanan işleme yerine dokun.');return;}
   if(a==='cancel-processing'){processing=null;render();return;}
   if(a==='preview-auto'||a==='preview-selected')return send('preview_lay',{tiles:a==='preview-selected'?[...selected]:null});
   if(a==='confirm-auto')return send('auto_lay',{tiles:processing.tiles,plan:processing.plan});
   if(a==='open-finish'){const used=new Set(groups.flatMap(g=>g.tiles));const rest=me().hand.filter(t=>!used.has(t));if(rest.length===1)send('open',{groups,finish_tile:rest[0]});return;}
   if(a==='editor'){processing=null;showScores=false;rulesOpen=false;editor={tiles:[...selected]};render();return;}
   if(a==='cancel-editor'){editor=null;render();return;}
   if(a==='confirm-editor'){const root=host().querySelector('.o101-editor');const faces=editor.tiles.map(t=>[+root.querySelector('[data-color="'+t+'"]').value,+root.querySelector('[data-number="'+t+'"]').value]);if(editor.lay)return send('lay',{tile:editor.tiles[0],meld_id:editor.lay,end:editor.end,face:faces[0]});const g={kind:root.querySelector('[data-kind]').value,tiles:editor.tiles,faces};if(!validGroup(g))return notice('Bu taşlar seçtiğin türde geçerli per oluşturmuyor. Seri taşlarını küçükten büyüğe seç.');groups.push(g);editor=null;selected=[];render();return;}
   if(a==='remove-group'){groups.splice(+b.dataset.group,1);render();return;}
   if(a==='clear-groups'){groups=[];render();return;}
   if(a==='suggest'||a==='suggest-pairs'){groups=((a==='suggest-pairs'?data.pair_suggestions:data.suggestions)||[]).map(g=>({...g}));selected=[];render();return;}
   if(a==='open'){const pairs=groups.every(g=>g.kind==='pair'),value=pairs?groups.length:groups.reduce((n,g)=>n+g.faces.reduce((a,f)=>a+f[1],0),0),limit=pairs?s.pair_threshold:s.threshold;if(!me().opened&&value<limit)return notice('Açılış yetersiz: '+value+' / '+limit+'. Tek seferde bitiyorsan Aç ve bitir seçeneğini kullan.');return send('open',{groups});}
 }
 function clock(){const s=state();host()?.querySelectorAll('[data-clock]').forEach(n=>n.textContent=s?.status==='playing'?Math.max(0,Math.ceil(s.deadline-(Date.now()/1000+offset)))+' sn':'');}
 async function open(){if(window.ErisUnoActive||host()?.classList.contains('ludo-mode')){window.toast?.((globalThis.window?.LidyaI18n?.t?.("Önce açık oda oyununu kapatın.")??"Önce açık oda oyununu kapatın."));return;}rid=String(window.ErisCurrentRoomId||window.currentRoomId||rid);hidden='';visible=true;await poll();if(!state()||state().status==='closed'){menu=false;render();}}

  // ROOM TURBO V1.3 - Adaptive game polling.
  let turboNextIdlePoll=0;
  let turboDeniedUntil=0;

  function turboPollTick(){
    if(!rid||document.hidden)return;

    const now=Date.now();

    if(now<turboDeniedUntil)return;
    const status=state()?.status;

    const active=
      ['lobby','playing','hand_finished'].includes(status)||
      pending||Boolean(visible);

    if(active){
      turboNextIdlePoll=now+6000;
      poll();
      return;
    }

    if(document.hidden)return;

    if(now<turboNextIdlePoll)return;

    turboNextIdlePoll=now+6000;
    poll();
  }

function leave(){turboDeniedUntil=0;turboNextIdlePoll=Date.now()+6000;cancelDrag();slots=[];retiredRounds.clear();epoch++;pending=false;polling=null;error='';connectionError='';menu=false;showScores=false;rid='';data=null;hidden='';order=[];groups=[];selected=[];retry=null;lastRound='';lastHand=0;window.ErisOkey101Active=false;rulesOpen=false;clear();}
 window.addEventListener('erischat:room-opened',e=>{const id=String(e.detail?.room?.id||window.ErisCurrentRoomId||'');if(!id)return;if(id!==rid){leave();rid=id;}poll();});
 window.addEventListener(
    'erischat:room-closing',()=>{
      if(rid)leave();
    }
  );
  window.addEventListener('erischat:room-closed',leave);
 window.addEventListener('erischat:ludo-active',()=>{if(state()?.status==='finished'){hide();window.ErisOkey101Active=false;}});
 window.addEventListener('erischat:room-state-updated',syncSeats);
 setInterval(()=>{turboPollTick();clock();},1000);
 window.addEventListener('erischat:uno-active',()=>{if(state()?.status==='finished'||!state()){hide();window.ErisOkey101Active=false;}});
 window.ErisOkey101={open};
})();
