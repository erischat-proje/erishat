(() => {
 'use strict';
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const colors=['#b52332','#165fa7','#202832','#946000'], names=['Kırmızı','Mavi','Siyah','Sarı'];
 const host=()=>document.getElementById('erisRoomSurface');
 let rid='',epoch=0,data=null,hidden='',visible=false,pending=false,polling=null,error='',order=[],selected=[],groups=[],editor=null,lastRound='',lastHand=0,offset=0,stake=50,mode='solo',progressive=false,handCount=3,retry=null,menu=false,penalties=true,processing=null,showScores=false,rulesOpen=false;
 const dismissedResults=new Set(),retiredRounds=new Set();
 let connectionError='',tableView='table',drag=null,suppressClickUntil=0;
 let slots=[];
 let retryDrawPlacement=null;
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


 // SMART_RACK_V21_BEGIN

 function smartRack(hand,suggestions){

   const unique=[...new Set(hand)];

   const owned=new Set(unique);
   const used=new Set();
   const groups=[];

   for(const g of suggestions||[]){

     const tiles=g?.tiles;

     if(!Array.isArray(tiles))continue;

     const min=g.kind==='pair'?2:3;

     if(!['pair','run','set'].includes(g.kind))continue;

     if(tiles.length<min||tiles.length>13)continue;

     if(g.kind==='pair'&&tiles.length!==2)continue;

     if(g.kind==='set'&&tiles.length>4)continue;

     if(new Set(tiles).size!==tiles.length)continue;

     if(tiles.some(t=>!owned.has(t)||used.has(t)))continue;

     groups.push([...tiles]);

     tiles.forEach(t=>used.add(t));
   }

   const loose=unique.filter(t=>!used.has(t));

   // Pack complete groups into two rows of 15.
   // Prefer a blank slot between separate groups.

   for(const gap of [1,0]){

     const rows=[[],[]];

     function search(index){

       if(index===groups.length){

         const spare=30-rows[0].length-rows[1].length;

         if(spare<loose.length)return null;

         return rows.map(r=>[...r]);
       }

       const group=groups[index];

       for(let row=0;row<2;row++){

         const previous=rows[row].length;

         const spacing=previous?gap:0;

         if(previous+spacing+group.length>15)continue;

         if(spacing)rows[row].push(null);

         rows[row].push(...group);

         const result=search(index+1);

         if(result)return result;

         rows[row].length=previous;
       }

       return null;
     }

     const packed=search(0);

     if(!packed)continue;

     const result=Array(30).fill(null);

     const reserve=new Set();

     for(let row=0;row<2;row++){

       for(let i=0;i<packed[row].length;i++){

         result[row*15+i]=packed[row][i];

         if(packed[row][i]===null){
           reserve.add(row*15+i);
         }
       }
     }

     const free=[];

     // Separate unmatched tiles from completed groups
     // wherever the rack has sufficient room.

     for(let row=0;row<2;row++){

       const start=packed[row].length;

       for(let i=start;i<15;i++){

         if(start&&i===start)continue;

         free.push(row*15+i);
       }
     }

     for(let i=0;i<30;i++){

       if(
         result[i]===null&&
         !reserve.has(i)&&
         !free.includes(i)
       )free.push(i);
     }

     if(free.length<loose.length)continue;

     loose.forEach((t,i)=>{
       result[free[i]]=t;
     });

     return result;
   }

   // Defensive fallback: never lose a physical tile.

   const result=[...groups.flat(),...loose];

   while(result.length<30)result.push(null);

   return result;
 }

 // SMART_RACK_V21_END


 // NATURAL_RACK_V22_BEGIN

 function moveRackTile(rack,from,to){

   if(!Array.isArray(rack)||rack.length!==30){
     return null;
   }

   if(
     !Number.isInteger(from)||
     !Number.isInteger(to)||
     from<0||from>=30||
     to<0||to>=30||
     rack[from]===null
   )return null;

   const result=[...rack];

   if(from===to)return result;

   const moving=result[from];

   // Empty destination: preserve every other position.

   if(result[to]===null){
     result[to]=moving;
     result[from]=null;
     return result;
   }

   result[from]=null;

   const rowStart=Math.floor(to/15)*15;
   const rowEnd=rowStart+14;

   let right=-1,left=-1;

   for(let i=to+1;i<=rowEnd;i++){
     if(result[i]===null){
       right=i;
       break;
     }
   }

   for(let i=to-1;i>=rowStart;i--){
     if(result[i]===null){
       left=i;
       break;
     }
   }

   // Shift toward the closest available space.
   // Prefer right when distances are equal.

   if(
     right!==-1&&
     (left===-1||right-to<=to-left)
   ){

     for(let i=right;i>to;i--){
       result[i]=result[i-1];
     }

     result[to]=moving;

   }else if(left!==-1){

     for(let i=left;i<to;i++){
       result[i]=result[i+1];
     }

     result[to]=moving;

   }else{

     // Destination row is completely full:
     // exchange the two physical tiles.

     result[from]=result[to];
     result[to]=moving;
   }

   return result;
 }

 // NATURAL_RACK_V22_END

 // DRAW_PLACEMENT_V211C_BEGIN

 function placeDrawnTile(rack,before,after,to){

   if(!Array.isArray(rack)||rack.length!==30||
      !Array.isArray(before)||!Array.isArray(after)||
      !Number.isInteger(to)||to<0||to>=30){
     return null;
   }

   const old=new Set(before);
   const fresh=after.filter(t=>!old.has(t));

   if(fresh.length!==1||
      after.length!==before.length+1||
      !before.every(t=>after.includes(t))||
      new Set(after).size!==after.length){
     return null;
   }

   const tileId=fresh[0];
   const next=rack.map(
     t=>after.includes(t)?t:null
   );

   let from=next.indexOf(tileId);

   if(from<0){
     from=next.indexOf(null);
     if(from<0)return null;
     next[from]=tileId;
   }

   return moveRackTile(next,from,to);
 }

 // DRAW_PLACEMENT_V211C_END

 function applyRackMove(tileId,destination){

   if(!me()?.hand?.includes(tileId))return false;

   const from=slots.indexOf(tileId);

   const next=moveRackTile(
     slots,from,destination
   );

   if(!next)return false;

   const reserved=new Set(
     groups.flatMap(g=>g.tiles)
   );

   slots=next;

   order=[
     ...slots.filter(t=>t!==null),
     ...me().hand.filter(t=>reserved.has(t))
   ];

   return true;
 }


 // RACK_OPENING_V23_BEGIN

 function rackOpeningPlan(rack,hand,joker,mode){

   const empty={
     groups:[],
     points:0,
     count:0,
     remaining:[...hand]
   };

   if(
     !Array.isArray(rack)||
     rack.length!==30||
     !['series','pair'].includes(mode)
   )return empty;

   const occupied=rack.filter(t=>t!==null);

   if(
     occupied.length!==hand.length||
     new Set(occupied).size!==occupied.length||
     occupied.some(t=>!hand.includes(t))
   )return empty;

   if(hand.length<2)return empty;

   const face=t=>t>=104
     ?[...joker]
     :[Math.floor(t/26),t%13+1];

   const wild=t=>t<104&&
     face(t).every((v,i)=>v===joker[i]);

   const equal=(a,b)=>
     a[0]===b[0]&&a[1]===b[1];

   function matches(tiles,faces){

     return tiles.every(
       (t,i)=>wild(t)||equal(face(t),faces[i])
     );
   }

   function points(g){

     return mode==='pair'
       ?1
       :g.faces.reduce((n,f)=>n+f[1],0);
   }

   function candidate(tiles){

     const natural=tiles
       .filter(t=>!wild(t))
       .map(face);

     if(!natural.length)return null;

     const candidates=[];

     if(mode==='pair'){

       if(tiles.length!==2)return null;

       const faces=[
         [...natural[0]],
         [...natural[0]]
       ];

       if(matches(tiles,faces)){
         return {
           kind:'pair',
           tiles:[...tiles],
           faces
         };
       }

       return null;
     }

     if(tiles.length<3)return null;

     // Ascending and descending same-color runs.

     for(const ts of [
       [...tiles],
       [...tiles].reverse()
     ]){

       for(let start=1;
         start+ts.length-1<=13;
         start++
       ){

         const faces=ts.map(
           (_,i)=>[natural[0][0],start+i]
         );

         if(matches(ts,faces)){
           candidates.push({
             kind:'run',
             tiles:ts,
             faces
           });
         }
       }
     }

     // Same number, different colors.

     if(tiles.length<=4){

       const rank=natural[0][1];

       const colors=natural.map(f=>f[0]);

       if(
         natural.every(f=>f[1]===rank)&&
         new Set(colors).size===colors.length
       ){

         const unused=[0,1,2,3].filter(
           c=>!colors.includes(c)
         );

         const faces=tiles.map(
           t=>wild(t)
             ?[unused.shift(),rank]
             :face(t)
         );

         candidates.push({
           kind:'set',
           tiles:[...tiles],
           faces
         });
       }
     }

     candidates.sort(
       (a,b)=>points(b)-points(a)
     );

     return candidates[0]||null;
   }

   const options=Array.from(
     {length:30},()=>[]
   );

   for(let i=0;i<30;i++){

     if(rack[i]===null)continue;

     const rowEnd=Math.floor(i/15)*15+15;

     const limit=mode==='pair'?2:13;

     for(let length=1;
       length<=limit&&i+length<=rowEnd;
       length++
     ){

       const tiles=rack.slice(i,i+length);

       if(tiles.includes(null))break;

       const g=candidate(tiles);

       if(g)options[i].push(g);
     }
   }

   const memo=new Map();

   function solve(i,budget){

     if(i>=30||budget<=0){
       return {groups:[],points:0,count:0};
     }

     const key=i+':'+budget;

     if(memo.has(key))return memo.get(key);

     let best=solve(i+1,budget);

     for(const g of options[i]){

       if(g.tiles.length>budget)continue;

       const rest=solve(
         i+g.tiles.length,
         budget-g.tiles.length
       );

       const next={
         groups:[g,...rest.groups],
         points:points(g)+rest.points,
         count:g.tiles.length+rest.count
       };

       if(
         next.points>best.points||
         (
           next.points===best.points&&
           next.count>best.count
         )
       )best=next;
     }

     memo.set(key,best);

     return best;
   }

   // At least one physical discard tile must remain.

   const plan=solve(0,hand.length-1);

   const used=new Set(
     plan.groups.flatMap(g=>g.tiles)
   );

   return {
     ...plan,
     remaining:hand.filter(t=>!used.has(t))
   };
 }

 function rackOpenAllowed(
   plan,mode,s,p,finish=false
 ){

   if(
     !p||
     s.status!=='playing'||
     s.turn!==p.seat||
     s.phase!=='discard'||
     !plan.groups.length||
     !plan.remaining.length
   )return false;

   if(finish){

     return !p.opened&&
       mode==='series'&&
       plan.remaining.length===1;
   }

   if(p.opened==='pair'&&mode==='series'){
     return false;
   }

   if(
     p.opened==='series'&&
     mode==='pair'&&
     !s.players.some(q=>q.opened==='pair')
   )return false;

   if(p.opened)return true;

   return plan.points>=(
     mode==='pair'
       ?s.pair_threshold
       :s.threshold
   );
 }

 // RACK_OPENING_V23_END

 function currentRackPlans(){

   const hand=me()?.hand||[];

   return {
     series:rackOpeningPlan(
       slots,hand,state().joker,'series'
     ),
     pair:rackOpeningPlan(
       slots,hand,state().joker,'pair'
     )
   };
 }


 // VISUAL_PROCESSING_V25_BEGIN

 function processingHints(snapshot,player){

   const result={
     lay:new Set(),
     replace:new Set()
   };

   const s=snapshot?.state;

   if(
     !player?.opened||
     s?.status!=='playing'||
     s.turn!==player.seat||
     s.phase!=='discard'
   )return result;

   const hand=new Set(player.hand||[]);

   for(const o of snapshot.lay_options||[]){

     if(hand.has(o.tile)){
       result.lay.add(o.tile);
     }
   }

   for(const o of snapshot.replace_options||[]){

     if(hand.has(o.tile)){
       result.replace.add(o.tile);
     }
   }

   return result;
 }

 function takenOpeningAllowed(plan,snapshot){

   if(!snapshot.can_return_discard)return true;

   if(!Number.isInteger(snapshot.taken_tile)){
     return false;
   }

   return plan.groups.some(
     g=>g.tiles.includes(snapshot.taken_tile)
   );
 }

 // VISUAL_PROCESSING_V25_END


 // PREMIUM_AVATAR_V27_BEGIN

 function safePlayerAvatar(raw,base){

   if(typeof raw!=='string')return '';

   raw=raw.trim();

   if(
     !raw||
     raw.length>2048||
     raw.startsWith('//')||
     /[\u0000-\u001f\u007f\\]/.test(raw)
   )return '';

   if(
     !/^https:\/\//i.test(raw)&&
     !/^(\/|\.\/|assets\/)/.test(raw)
   )return '';

   try{

     const url=new URL(raw,base);

     if(
       url.protocol!=='https:'||
       url.username||
       url.password
     )return '';

     return url.href;

   }catch(e){

     return '';
   }
 }

 // PREMIUM_AVATAR_V27_END

 function playerAvatar(q){

   const card=(data.seats||[]).find(
     item=>item.seat===q.seat&&
       item.user_id===q.user_id
   );

   let raw=card?.avatar||'';

   try{

     if(raw&&window.ErisChatCosmetics?.assetUrl){

       raw=window.ErisChatCosmetics.assetUrl(raw);
     }

   }catch(e){

     raw='';
   }

   const url=safePlayerAvatar(
     raw,window.location.href
   );

   const initial=esc(
     String(q.name||'?')
       .trim()
       .slice(0,1)
       .toLocaleUpperCase('tr-TR')
   );

   return '<span class="o101-player-avatar" '+
     'aria-hidden="true">'+initial+
     (
       url
       ?'<img class="o101-avatar-image" '+
         'src="'+esc(url)+'" alt="" '+
         'referrerpolicy="no-referrer" '+
         'decoding="async">'
       :''
     )+
     '</span>';
 }

 function bindPlayerAvatars(root){

   root.querySelectorAll(
     '.o101-avatar-image'
   ).forEach(img=>{

     const loaded=()=>{

       if(img.naturalWidth>0){

         img.classList.add('loaded');
       }
     };

     img.addEventListener('load',loaded);

     img.addEventListener(
       'error',()=>img.remove(),
       {once:true}
     );

     if(img.complete){

       if(img.naturalWidth>0)loaded();
       else img.remove();
     }
   });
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
 async function poll(){
   if(!rid||document.hidden||!window.ErisPlatform?.api)return false;
   if(polling)return polling.done;
   let finish,ok=false;
   const token={done:new Promise(r=>{finish=r;})};
   polling=token;
   const id=rid,gen=epoch;
   try{const v=await api();if(id===rid&&gen===epoch){turboDeniedUntil=0;const recovered=!!connectionError&&error===connectionError;if(recovered)error='';connectionError='';receive(v);if(recovered&&visible)render();ok=true;}}catch(e){
     if(id===rid&&gen===epoch){
       if([401,403].includes(e.status))
         turboDeniedUntil=Date.now()+30000;

       if(visible){
         connectionError=e.message||'Bağlantı kurulamadı.';
         if(!retry)error=connectionError;
         render();
       }
     }
   }finally{
     if(polling===token)polling=null;
     finish(ok);
   }
   return ok;
 }
 async function send(action,extra={},key=null,placement=null){if(pending||!rid)return;pending=true;error='';render();const id=rid,gen=epoch;
   const body={action,round_id:state()?.round_id||'',version:state()?.version||0,request_key:key||crypto.randomUUID(),...extra};
   try{const v=await api({method:'POST',body:JSON.stringify(body)});if(id!==rid||gen!==epoch)return;

     retry=null;
     retryDrawPlacement=null;

     if(action==='draw'&&placement&&
        v.state?.round_id===placement.round&&
        v.state?.hand_number===placement.hand&&
        state()?.round_id===placement.round&&
        state()?.hand_number===placement.hand&&
        state()?.version<=v.state.version){

       const received=v.state.players.find(
         q=>q.user_id===v.my_id
       )?.hand;

       const next=placeDrawnTile(
         slots,
         placement.before,
         received,
         placement.to
       );

       if(next){
         slots=next;
         order=next.filter(t=>t!==null);
       }
     }

     if(action==='preview_lay'&&state()?.round_id===v.state?.round_id&&state()?.version>v.state?.version)return;if(action==='preview_lay'){processing={plan:v.processing_plan,version:v.state.version,tiles:extra.tiles??null};}else{groups=[];selected=[];editor=null;processing=null;}receive(v);
     const penalty=v.state?.events?.filter(e=>e.kind==='penalty'&&e.seat===me()?.seat).at(-1);
     if(action==='open'&&penalty?.reason==='wrong_open'&&penalty.seq>body.version)error='Hatalı açılış: '+(penalty.message||'Perleri kontrol edin.')+' • 101 ceza puanı';}
   catch(e){if(id!==rid||gen!==epoch)return;error=e.message||'İşlem tamamlanamadı.';if(!e.status||e.status>=500){
       retry=body;
       retryDrawPlacement=placement
         ?{key:body.request_key,placement}
         :null;
     }else{
       retryDrawPlacement=null;
     }

     await poll();}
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
   for(const n of content.querySelectorAll(scrollSelector)){const pos=scrolls.get(scrollKey(n));if(pos){n.scrollTop=pos.top;n.scrollLeft=pos.left;}}
   if(focusKey)content.querySelector('['+focusKey+'="'+CSS.escape(focusValue)+'"]')?.focus({preventScroll:true});
   const detail=content.querySelector('.o101-rules');if(detail)detail.open=detailsOpen;
   if(editorKind&&content.querySelector('[data-kind]'))content.querySelector('[data-kind]').value=editorKind;
   if(editor)for(const v of editorValues){const select=content.querySelector(v.color!==undefined?'[data-color="'+v.color+'"]':'[data-number="'+v.number+'"]');if(select)select.value=v.value;}
   root.querySelector('.o101-rule-overlay')?.remove();
   if(rulesOpen){const overlay=document.createElement('section');overlay.className='o101-rule-overlay';overlay.innerHTML=btn('×','close-rules')+rules;overlay.querySelector("details").open=true;root.append(overlay);}
   root.onclick=e=>{

     if(Date.now()<suppressClickUntil){
       e.preventDefault();
       return;
     }

     const slot=e.target.closest(
       '.o101-rack [data-slot]'
     );

     if(
       slot&&
       !slot.querySelector('[data-tile]')&&
       selected.length===1&&
       !pending&&!editor&&!processing&&
       !rulesOpen&&!showScores
     ){

       if(applyRackMove(
         selected[0],
         Number(slot.dataset.slot)
       )){
         selected=[];
         render();
       }

       return;
     }

     const b=e.target.closest('button');
     if(!b||b.disabled)return;
     if(b.dataset.tile!==undefined){const t=+b.dataset.tile;selected=selected.includes(t)?selected.filter(x=>x!==t):[...selected,t];render();return;}
     if(b.dataset.option!==undefined){const o=(data.lay_options||[])[+b.dataset.option];if(o)send('lay',{tile:o.tile,meld_id:o.meld_id,end:o.end,face:o.face});return;}
     if(b.dataset.lay){if(selected.length!==1)return notice('İşlemek için bir taş seçin.');const g=s.melds.find(x=>x.id===b.dataset.lay);openLay(g,b.dataset.end);return;}
     if(b.dataset.replace){

       if(selected.length!==1)return notice(
         'Okey yerine koyacağınız tek taşı seçin.'
       );

       const match=(data.replace_options||[]).find(
         o=>o.tile===selected[0]&&
           o.meld_id===b.dataset.replace&&
           o.index===+b.dataset.index
       );

       if(
         !match||!mine()||
         state().phase!=='discard'||pending
       )return;

       send('replace',{
         tile:match.tile,
         meld_id:match.meld_id,
         index:match.index
       });

       return;
     }
     action(b.dataset.action,b);
   };
   bindPlayerAvatars(root);
   bindGestures(root);
 }

 function bindGestures(root){

   // TOUCH_SORT_V210C3

   let sortTouch=null;

   root.onpointerdown=e=>{
     suppressClickUntil=0;

     sortTouch=null;

     const sortButton=e.target.closest(
       '.o101-quick-tools [data-action="sort"],'+
       '.o101-quick-tools [data-action="sort-pairs"]'
     );

     if(
       e.pointerType==='touch'&&
       e.button===0&&e.isPrimary&&
       sortButton&&!sortButton.disabled&&
       !pending&&!editor&&!processing&&
       !rulesOpen&&!showScores
     ){

       sortTouch={
         pointer:e.pointerId,
         action:sortButton.dataset.action,
         x:e.clientX,
         y:e.clientY
       };

       return;
     }

     if(e.button!==0||!e.isPrimary||pending||editor||processing||rulesOpen||showScores)return;
     const source=e.target.closest('.o101-rack [data-tile],.o101-deck [data-source],.o101-discards [data-source="discard"]');
     if(!source||source.disabled)return;
     const t=source.dataset.tile===undefined?null:Number(source.dataset.tile),kind=t===null?source.dataset.source:'tile';
     if(kind!=='tile'&&(!mine()||state().phase!=='draw'||(kind==='discard'&&!source.querySelector('.o101-tile'))))return;
     drag={pointer:e.pointerId,x:e.clientX,y:e.clientY,t,kind,source,version:state().version,round:state().round_id,active:false};

   };
   root.onpointermove=e=>{

     if(sortTouch?.pointer===e.pointerId){

       if(Math.hypot(
         e.clientX-sortTouch.x,
         e.clientY-sortTouch.y
       )>7){

         sortTouch=null;
       }

       return;
     }

     const d=drag;if(!d||d.pointer!==e.pointerId)return;
     if(!d.active&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<7)return;
     e.preventDefault();
     if(!d.active){root.setPointerCapture(e.pointerId);d.active=true;d.ghost=(d.source.querySelector('.o101-tile')||d.source).cloneNode(true);d.ghost.classList.add('o101-drag-ghost');d.ghost.removeAttribute('id');d.ghost.setAttribute('aria-hidden','true');root.append(d.ghost);d.source.classList.add('o101-drag-source');}
     d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';
     root.querySelectorAll('.o101-drop-hover').forEach(n=>n.classList.remove('o101-drop-hover'));
     const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-slot],[data-drop],[data-option],[data-replace],.o101-meld');
     if(target&&root.contains(target))target.classList.add('o101-drop-hover');
   };
   root.onpointerup=e=>{

     if(sortTouch?.pointer===e.pointerId){

       const touch=sortTouch;
       sortTouch=null;

       const b=document.elementFromPoint(
         e.clientX,e.clientY
       )?.closest(
         '.o101-quick-tools [data-action]'
       );

       if(
         !pending&&!editor&&!processing&&
         !rulesOpen&&!showScores&&
         b&&!b.disabled&&
         b.dataset.action===touch.action&&
         Math.hypot(
           e.clientX-touch.x,
           e.clientY-touch.y
         )<=7
       ){

         e.preventDefault();

         suppressClickUntil=Date.now()+400;

         action(touch.action,b);
       }

       return;
     }

     const d=drag;if(!d||d.pointer!==e.pointerId)return;
     const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-slot],[data-drop],[data-option],[data-replace],.o101-meld');
     const active=d.active;cancelDrag();if(root.hasPointerCapture(e.pointerId))root.releasePointerCapture(e.pointerId);
     if(!active){if(e.pointerType==='touch'&&d.kind==='tile'){e.preventDefault();suppressClickUntil=Date.now()+400;selected=selected.includes(d.t)?selected.filter(t=>t!==d.t):[...selected,d.t];render();}return;}suppressClickUntil=Date.now()+400;e.preventDefault();
     if(!target||!root.contains(target)||d.round!==state().round_id||d.version!==state().version||pending)return;
     if(target.dataset.slot!==undefined){
       if(d.kind!=='tile'){

         if(mine()&&state().phase==='draw'){

           const destination=Number(
             target.dataset.slot
           );

           if(Number.isInteger(destination)&&
              destination>=0&&destination<30){

             send(
               'draw',
               {source:d.kind},
               null,
               {
                 before:[...me().hand],
                 round:state().round_id,
                 hand:state().hand_number,
                 to:destination
               }
             );
           }
         }

         return;
       }
       if(applyRackMove(
         d.t,Number(target.dataset.slot)
       ))render();

       return;
     }
     if(d.kind!=='tile'||!me()?.hand.includes(d.t)||!mine()||state().phase!=='discard')return;
     if(target.dataset.drop==='discard'){send('discard',{tile:d.t});return;}
     if(target.dataset.drop==='open'){
       selected=selected.includes(d.t)?selected:[d.t];
       if(selected.length<2)return notice('Per açmak için birlikte kullanılacak taşları seçip masaya sürükle.');
       editor={tiles:[...selected]};render();return;
     }

     if(target.dataset.replace){

       const match=(
         data.replace_options||[]
       ).find(o=>
         o.tile===d.t&&
         o.meld_id===target.dataset.replace&&
         o.index===+target.dataset.index
       );

       if(match){
         send('replace',{
           tile:match.tile,
           meld_id:match.meld_id,
           index:match.index
         });
       }

       return;
     }

     if(target.dataset.option!==undefined){

       const match=(data.lay_options||[])[
         +target.dataset.option
       ];

       if(match?.tile===d.t){

         send('lay',{
           tile:match.tile,
           meld_id:match.meld_id,
           end:match.end,
           face:match.face
         });
       }

       return;
     }

     if(target.dataset.meld){
       const opts=(data.lay_options||[]).filter(o=>o.tile===d.t&&o.meld_id===target.dataset.meld);
       selected=[d.t];
       if(opts.length===1){const o=opts[0];send('lay',{tile:o.tile,meld_id:o.meld_id,end:o.end,face:o.face});}
       else if(opts.length){processing={};render();}
       else notice('Bu taş bu pere işlenemez.');
     }
   };
   root.onpointercancel=()=>{
     sortTouch=null;
     cancelDrag();
   };root.onlostpointercapture=e=>{if(e.target===root)cancelDrag();};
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

   const opts=(data.lay_options||[]).filter(
     o=>selected.length===1&&
       o.tile===selected[0]&&
       o.meld_id===g.id
   );

   const replacements=(
     data.replace_options||[]
   ).filter(o=>o.meld_id===g.id);

   const owner=state().players.find(
     p=>p.seat===g.owner
   );

   const target=end=>opts
     .filter(o=>o.end===end)
     .map(o=>
       '<button type="button" '+
       'class="o101-target o101-live-target" '+
       'data-option="'+data.lay_options.indexOf(o)+'" '+
       'style="--target-color:'+colors[o.face[0]]+'" '+
       'aria-label="'+names[o.face[0]]+
       ' '+o.face[1]+' işle">'+
       '＋'+o.face[1]+'</button>'
     ).join('');

   const tiles=g.tiles.map((t,i)=>{

     const available=replacements.some(
       o=>o.index===i&&
         (
           selected.length!==1||
           o.tile===selected[0]
         )
     );

     return tile(
       t,g.faces[i],
       available
       ?'data-replace="'+g.id+'" data-index="'+i+'"'
       :''
     );
   }).join('');

   return '<article data-meld="'+g.id+
     '" class="o101-meld '+
     (opts.length?'can-lay':'')+'">'+
     '<small>'+esc(owner?.name||g.owner)+
     ' • '+(
       g.kind==='pair'?'Çift':
       g.kind==='run'?'Seri':'Grup'
     )+'</small>'+
     '<div class="o101-meld-row">'+
     target('left')+tiles+target('right')+
     '</div></article>';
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
   return '<section class="o101-processing" role="dialog" aria-label="Taş işle"><header><strong data-l10n="Taş işle">Taş işle</strong>'+btn('×','cancel-processing')+'</header><p data-l10n="Elle işlemek için bir taş seçip masada vurgulanan yere dokun. Okeyin temsil edeceği renk ve sayı hedefte gösterilir.">Elle işlemek için bir taş seçip masada vurgulanan yere dokun. Okeyin temsil edeceği renk ve sayı hedefte gösterilir.</p>'+btn('Elle seç: ıstakaya dön','manual-processing')+btn('Otomatik planı göster','preview-auto',pending)+ (selected.length?btn('Yalnız seçtiğim taşları planla','preview-selected',pending):'')+(plan?'<div class="o101-plan"><strong>'+plan.length+' taş işlenecek</strong>'+plan.map(o=>{const g=state().melds.find(g=>g.id===o.meld_id),owner=state().players.find(p=>p.seat===g?.owner);return '<div>'+tile(o.tile,o.face)+'<span>→ '+esc(owner?.name||'Masa')+' / '+(g?.kind==='run'?'Seri':'Grup')+' / '+(g?.faces||[]).map(f=>f[1]).join('–')+' / '+(o.end==='left'?'Başına':'Sonuna')+'</span></div>';}).join('')+'</div><p data-l10n="Gerçek okey otomatik kullanılmaz; son atış taşı elde kalır.">Gerçek okey otomatik kullanılmaz; son atış taşı elde kalır.</p>'+btn('Onayla ve işle','confirm-auto',pending||!plan.length||processing.version!==state().version):'')+'<small>Birden fazla geçerli yer varsa otomatik planı uygulamak yerine kendi yerini seçebilirsin. Otomatik plan farklı hedefleri ve işlem sıralarını değerlendirir. Gerçek okey kullanılmaz; son atış taşı korunur. Çift açan oyuncu tur başına en fazla iki taş işler.</small>'+ (chosen!==null?'<div class="o101-manual-options">'+opts.map(o=>{const g=state().melds.find(g=>g.id===o.meld_id),owner=state().players.find(p=>p.seat===g?.owner);return btn(names[o.face[0]]+' '+o.face[1]+' → '+esc(owner?.name||'Masa')+' / '+(g?.faces||[]).map(f=>f[1]).join('–')+' / '+(o.end==='left'?'Başına':'Sonuna'),'manual-option').replace('data-action="manual-option"','data-option="'+data.lay_options.indexOf(o)+'"');}).join('')+'</div>':'')+'</section>';
 }
 function renderGame(out){const s=state(),p=me(),hand=p?.hand||[];
   order=order.filter(t=>hand.includes(t));hand.forEach(t=>{if(!order.includes(t))order.push(t);});selected=selected.filter(t=>hand.includes(t));
   groups=groups.filter(g=>g.tiles.every(t=>hand.includes(t)));
   if(editor&&(!mine()||s.phase!=='discard'||!editor.tiles.every(t=>hand.includes(t))))editor=null;
   if(processing&&(!mine()||s.phase!=='discard'))processing=null;
   const draft=new Set(groups.flatMap(g=>g.tiles)),remaining=hand.filter(t=>!draft.has(t));
   const total=groups.reduce((n,g)=>n+(g.kind==='pair'?0:g.faces.reduce((a,f)=>a+f[1],0)),0),pairCount=groups.filter(g=>g.kind==='pair').length;
   // REAL_TABLE_V26
   out.className='o101-content o101-game o101-table-v26';
   const mineTurn=mine()&&s.phase==='discard'&&!pending;
   const mySeat=p?.seat||1;
   const position=n=>['bottom','right','top','left'][(n-mySeat+4)%4];
   const meldSection=(pair)=>'<section class="o101-meld-section"><h3>'+(pair?'Çift alanı':'Seri ve grup alanı')+'</h3><div class="o101-melds">'+s.melds.filter(g=>(g.kind==='pair')===pair).map(meldArt).join('')+'</div></section>';
   const cards='<div class="o101-players o101-table-players">'+s.players.map(q=>'<article data-position="'+position(q.seat)+'" class="'+(q.seat===s.turn?'turn':'')+'">'+playerAvatar(q)+'<b>'+esc(q.name)+(q.user_id===data.my_id?' (Sen)':'')+'</b><small>'+q.hand_count+' taş • '+q.score+' puan'+(q.opened?' • '+(q.opened==='pair'?'Çift':'Seri'):'')+(q.bot?' • BOT':'')+'</small></article>').join('')+'</div>';
   const info='<div class="o101-info"><span>El '+s.hand_number+'/'+s.hand_count+' • Açılış '+s.threshold+' / '+s.pair_threshold+' çift • '+(s.penalties?'Cezalı':'Cezasız')+'</span><span data-clock></span>'+btn('Puanlar','scores')+'</div>';
   const deck='<div class="o101-deck"><div>Gösterge '+tile(s.indicator)+'</div>'+'<button class="o101-stock-count o101-draw-source" data-source="stock" data-action="draw-stock" '+(!mine()||s.phase!=='draw'||pending?'disabled':'')+' aria-label="Kapalı desteden taş çek; ıstakana sürükle"><span class="o101-tile-back">101</span><b>'+s.stock_count+' taş</b></button>'+'<div>Okey <span class="o101-joker-face" style="color:'+colors[s.joker[0]]+'">'+s.joker[1]+' ★</span></div></div>';
   const discards='<div class="o101-discards o101-spatial-discards">'+[1,2,3,4].map(n=>{const t=s.discards[String(n)].at(-1);const who=s.players.find(p=>p.seat===n);return '<div data-drop="'+(n===mySeat?'discard':'')+'" data-source="'+(n===(mySeat+2)%4+1?'discard':'')+'" data-position="'+position(n)+'"><small>'+esc(who?.name||n+'. oyuncu')+'</small><small class="o101-discard-caption">'+(n===mySeat?'Taş at':n===(mySeat+2)%4+1?'Soldan al':'Son taş')+'</small>'+(t===undefined?'<span class="o101-empty-discard">—</span>':tile(t,face(t),n===(mySeat+2)%4+1?'data-action="draw-discard" '+(!mine()||s.phase!=='draw'||pending?'disabled':''):''))+'</div>';}).join('')+'</div>';
   const table='<div data-view="'+tableView+'" class="o101-table o101-premium-table" role="region" aria-label="Oyun masası ve açılan perler" tabindex="0"><nav class="o101-table-nav" aria-label="Masa görünümü">'+btn('Masa','table-view').replace('data-action="table-view"','data-action="table-view" aria-pressed="'+(tableView==='table')+'"')+btn('Açılan perler · '+s.melds.length,'meld-view').replace('data-action="meld-view"','data-action="meld-view" aria-pressed="'+(tableView==='melds')+'"')+'</nav>'+cards+deck+discards+'<div class="o101-table-melds">'+meldSection(false)+meldSection(true)+'</div>'+
     // FIXED_MELD_DROP_V210C5
     (mineTurn&&selected.length>=2
       ?'<div class="o101-open-drop" data-drop="open" role="region" aria-label="Per açmak için buraya bırak">Per açmak için buraya bırak</div>'
       :'')+
     '</div>';
   const result=s.status==='finished'?'<div class="o101-result"><strong data-l10n="Maç tamamlandı">Maç tamamlandı</strong><p>'+s.players.filter(q=>s.winners.includes(q.seat)).map(q=>esc(q.name)+' • '+s.payouts?.[String(q.seat)]+' Lidya').join('<br>')+'</p>'+btn('Ana menü','menu')+btn('Tekrar','restart',pending)+btn('Puan cetveli','scores')+'</div>':s.status==='hand_finished'?'<div class="o101-result"><strong>'+(s.redeal?'Dört oyuncu çift açtı':'El tamamlandı')+'</strong><p>'+s.players.map(q=>esc(q.name)+': '+s.round_scores[String(q.seat)]).join(' • ')+'</p><small>'+(s.redeal?'Aynı el yeniden dağıtılacak.':'Sonraki el otomatik başlayacak.')+'</small>'+btn('Puan cetveli','scores')+'</div>':'';
   const rackTiles=order.filter(t=>!draft.has(t));
   slots=slots.map(t=>rackTiles.includes(t)?t:null);
   if(!slots.length)slots=Array(30).fill(null);
   for(const t of rackTiles)if(!slots.includes(t)){let i=slots.indexOf(null);if(i<0)i=slots.length;slots[i]=t;}

   const plans=currentRackPlans();

   const hints=processingHints(data,p);


   const canSeries=mineTurn&&
     !groups.length&&
     rackOpenAllowed(
       plans.series,'series',s,p
     )&&(
       p.opened||takenOpeningAllowed(plans.series,data)
     );

   const canPairs=mineTurn&&
     !groups.length&&
     rackOpenAllowed(
       plans.pair,'pair',s,p
     )&&(
       p.opened||takenOpeningAllowed(plans.pair,data)
     );

   const canFinish=mineTurn&&
     !groups.length&&
     takenOpeningAllowed(plans.series,data)&&
     !canSeries&&
     rackOpenAllowed(
       plans.series,'series',s,p,true
     );

   const seriesTiles=new Set(
     plans.series.groups.flatMap(g=>g.tiles)
   );

   const pairTiles=new Set(
     plans.pair.groups.flatMap(g=>g.tiles)
   );

   const openingMeter=
     '<div class="o101-opening-meter">'+
       '<span class="'+
         (plans.series.points>=s.threshold
           ?'ready':'')+
       '">Seri: <b>'+
         plans.series.points+' / '+s.threshold+
       '</b></span>'+
       '<span class="'+
         (plans.pair.points>=s.pair_threshold
           ?'ready':'')+
       '">Çift: <b>'+
         plans.pair.points+' / '+s.pair_threshold+
       '</b></span>'+
       (p?.opened
         ?'<span class="opened">'+
           (p.opened==='pair'
             ?'Çift açıldı'
             :'Seri açıldı')+
         '</span>'
         :'')+
     '</div>';

   const quickTools=
     '<div class="o101-quick-tools">'+
       btn('Seri diz','sort')+
       btn('Çift diz','sort-pairs')+
       (
         p?.opened
         ?(
           btn(
             'Yeni per aç',
             p.opened==='pair'
               ?'rack-open-pair'
               :'rack-open-series',
             p.opened==='pair'
               ?!canPairs
               :!canSeries
           )+
           btn('İşle','process',!mineTurn)
         )
         :(
           btn(
             'Seri aç',
             'rack-open-series',
             !canSeries
           )+
           btn(
             'Çift aç',
             'rack-open-pair',
             !canPairs
           )
         )
       )+
     '</div>'+
     (
       canFinish
       ?'<div class="o101-rack-finish">'+
         btn('Aç ve bitir','rack-open-finish')+
       '</div>'
       :''
     );


   // NATURAL_TABLE_V211A
   const extraTools=(()=>{
     const actions=[];

     if(mineTurn&&selected.length){
       actions.push(btn('Per düzenle','editor'));
     }

     if(mineTurn&&selected.length===1){
       actions.push(btn('Taşı at','discard'));
     }

     if(mineTurn&&data.can_return_discard){
       actions.push(btn(
         'Alınan taşı geri bırak','return-discard'
       ));
     }

     if(selected.length){
       actions.push(btn(
         'Seçimi temizle','clear-selection'
       ));
     }

     if(selected.length===1){
       actions.push(btn('Sola taşı','move-left'));
       actions.push(btn('Sağa taşı','move-right'));
     }

     return actions.length
       ?'<div class="o101-context-actions">'+
         actions.join('')+'</div>'
       :'';
   })();

   const rack=p&&s.status==='playing'?'<div class="o101-rack-title"><strong>Istakan · '+hand.length+' taş</strong><span aria-live="polite">'+(selected.length?selected.length+' taş seçili':'Taşları sürükleyerek diz' )+'</span></div>'+extraTools+'<div class="o101-rack" role="group" aria-label="Elinizdeki taşlar">'+slots.map((t,i)=>'<div class="o101-rack-slot'+(seriesTiles.has(t)?' rack-series':'')+(pairTiles.has(t)?' rack-pair':'')+
       (hints.lay.has(t)?' rack-workable':'')+
       (hints.replace.has(t)?' rack-replaceable':'')+'" data-slot="'+i+'">'+(t===null?'':tile(t,face(t),'data-tile="'+t+'"'))+'</div>').join('')+'</div>'+openingMeter+quickTools :(!p?'<p class="o101-watch" data-l10n="İzleyicisiniz. Oyun sürerken oyuncuların taşları gizlidir.">İzleyicisiniz. Oyun sürerken oyuncuların taşları gizlidir.</p>':'');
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
   if(a==='retry'&&retry){
     const q=retry;
     const placement=
       retryDrawPlacement?.key===q.request_key
       ?retryDrawPlacement.placement
       :null;

     return send(
       q.action,q,q.request_key,placement
     );
   }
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
   if(a==='move-left'||a==='move-right'){

     if(selected.length!==1)return;

     const tileId=selected[0];
     const from=slots.indexOf(tileId);

     const to=from+(a==='move-left'?-1:1);

     if(from<0||to<0||to>=30)return;

     if(applyRackMove(tileId,to)){
       render();
     }

     return;
   }
   if(a==='discard')return send('discard',{tile:selected[0]});

   if(a==='sort'||a==='sort-pairs'){

     const reserved=new Set(
       groups.flatMap(g=>g.tiles)
     );

     const available=order.filter(
       t=>!reserved.has(t)
     );

     available.sort((x,y)=>
       a==='sort'
       ?face(x)[0]-face(y)[0]||face(x)[1]-face(y)[1]
       :face(x)[1]-face(y)[1]||face(x)[0]-face(y)[0]
     );

     const suggestions=a==='sort'
       ?data.suggestions
       :data.pair_suggestions;

     slots=smartRack(
       available,
       suggestions
     );

     order=[
       ...slots.filter(t=>t!==null),
       ...order.filter(t=>reserved.has(t))
     ];

     selected=[];

     render();

     return;
   }


   if([
     'rack-open-series',
     'rack-open-pair',
     'rack-open-finish'
   ].includes(a)){

     if(
       pending||!mine()||
       s.phase!=='discard'||
       groups.length
     )return;

     const mode=a==='rack-open-pair'
       ?'pair':'series';

     const finish=a==='rack-open-finish';

     const plan=currentRackPlans()[mode];

     if(
       !rackOpenAllowed(
         plan,mode,s,me(),finish
       )||
       ((!me().opened||finish)&&
        !takenOpeningAllowed(plan,data))
     )return;

     const payload={
       groups:plan.groups
     };

     if(finish){
       payload.finish_tile=plan.remaining[0];
     }

     return send('open',payload);
   }

   if(a==='scores'){editor=null;processing=null;rulesOpen=false;showScores=!showScores;render();return;}
   if(a==='process'){

     if(
       pending||retry||!mine()||
       !me()?.opened||
       s.phase!=='discard'
     )return;

     editor=null;
     showScores=false;
     rulesOpen=false;

     return send('preview_lay',{
       tiles:null
     });
   }
   if(a==='manual-processing'){processing=null;tableView='melds';notice('Istakadan tek taş seç; masada vurgulanan işleme yerine dokun.');return;}
   if(a==='cancel-processing'){processing=null;render();return;}
   if(a==='preview-auto'||a==='preview-selected')return send('preview_lay',{tiles:a==='preview-selected'?[...selected]:null});
   if(a==='confirm-auto'){

     if(
       pending||retry||!mine()||
       !me()?.opened||
       s.phase!=='discard'||
       !processing?.plan?.length||
       processing.version!==s.version
     )return;

     return send('auto_lay',{
       tiles:processing.tiles,
       plan:processing.plan
     });
   }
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
 async function open(){if(window.ErisUnoActive||host()?.classList.contains('ludo-mode')){window.toast?.((globalThis.window?.LidyaI18n?.t?.("Önce açık oda oyununu kapatın.")??"Önce açık oda oyununu kapatın."));return;}rid=String(window.ErisCurrentRoomId||window.currentRoomId||rid);hidden='';visible=true;
   const id=rid,gen=epoch;
   const ok=await poll();

   if(!ok||id!==rid||gen!==epoch||!visible)return;

   // SHARED_LOBBY_V213
   if(!state()||state().status==='closed'){
     menu=false;
     render();

     if(document.documentElement.dataset.demoGame)return;

     const seat=data.seats.find(
       q=>q.user_id===data.my_id
     )?.seat;

     if(
       data.unlocked&&
       (data.can_manage||[1,2,3,4].includes(seat))&&
       !pending&&!hidden&&
       !window.ErisUnoActive&&
       !host()?.classList.contains('ludo-mode')
     ){
       await send('create',{
         mode,progressive,
         hand_count:handCount,penalties
       });
     }
   }}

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

function leave(){turboDeniedUntil=0;turboNextIdlePoll=Date.now()+6000;cancelDrag();slots=[];retiredRounds.clear();epoch++;pending=false;polling=null;error='';connectionError='';menu=false;showScores=false;rid='';data=null;hidden='';order=[];groups=[];selected=[];retry=null;retryDrawPlacement=null;lastRound='';lastHand=0;window.ErisOkey101Active=false;rulesOpen=false;clear();}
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
