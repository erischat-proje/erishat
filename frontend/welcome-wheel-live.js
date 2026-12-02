(()=>{'use strict';
const api=(path,method='GET',data)=>window.ErisPlatform.api(path,{method,cache:'no-store',...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
// V1412B: only explicitly marked system-owned copy is localized.
const wheelCopy=Symbol('wheelCopy');
const W=(key,...args)=>({[wheelCopy]:true,key,args});
const wf=v=>v?.[wheelCopy]?(window.LidyaI18n?.format?.(v.key,v.args.map(a=>()=>wf(a)))??v.key.replace(/[{]([0-9]+)[}]/g,(_,i)=>String(wf(v.args[Number(i)])??''))):v;
function wt(el,v,attr='textContent'){
 if(v?.[wheelCopy]){
   if(window.LidyaI18n?.bindText)window.LidyaI18n.bindText(el,v.key,v.args.map(a=>()=>wf(a)),attr);
   else if(attr==='textContent')el.textContent=wf(v);else el.setAttribute(attr,wf(v));
 }else if(window.LidyaI18n?.rawText)window.LidyaI18n.rawText(el,v,attr);
 else if(attr==='textContent')el.textContent=v;else el.setAttribute(attr,v);
}
function rewardCopy(asset,name){
 const key=window.LidyaI18n?.welcomeRewardKey?.(asset,name);
 return key?W(key):name;
}
function collectionCopy(wheel,name){
 const key=window.LidyaI18n?.welcomeCollectionKey?.(wheel,name);
 return key?W(key):name;
}
const wheelErrorKeys=new Set(["Uyumsuz koleksiyon nesnesi.", "Geçersiz premium çark.", "Geçersiz çark görseli.", "Çark ödülleri doğrulanamadı.", "Geçersiz ödül sonucu.", "Geçersiz görsel ödül sonucu.", "Güvenli ödeme anahtarı oluşturulamadı.", "Geçerli ödeme bilgisi bulunamadı.", "Ödeme hesabı doğrulanamadı.", "Bekleyen ödeme kaydı geçersiz.", "Ödeme kaydı hesapla uyuşmuyor.", "Önce bekleyen ödeme kontrol edilmelidir.", "Ödeme anahtarı güvenli saklanamadı.", "Ödeme hesabı değişti.", "İşlem sonucu doğrulanamadı.", "Makbuz cevabı doğrulanamadı.", "Ödeme makbuzu uyuşmuyor.", "Geçersiz makbuz sonucu.", "Geçersiz koleksiyon nesnesi.", "Koleksiyon bilgileri doğrulanamadı.", "Geçersiz koleksiyon kaydı.", "Geçersiz ödül sahipliği.", "Geçersiz kalıcı ödül kaydı.", "Geçersiz ödül anahtarı.", "İşlem geçmişi doğrulanamadı.", "Geçersiz işlem geçmişi.", "Geçersiz çark geçmişi.", "Başlangıç ücreti 1.000–100.000 Lidya olmalıdır.", "Geçersiz ayar sürümü.", "10 çarkın fiyatı gerekli.", "10 haneli kullanıcı ID giriniz.", "Kullanıcı kayıtları doğrulanamadı.", "Geçersiz sahiplik kaydı.", "Çark işlem kaydı uyuşmuyor.", "Kullanıcı ID uyuşmuyor."]);
function wheelErrorCopy(message){return wheelErrorKeys.has(message)?W(message):message;}
// Keep nested form controls intact when language changes.
function appendWheelControl(label,input){
 const caption=node('span');
 // Rebind the original label before moving the control into it.
 const value=wheelLabelCopy.get(label);
 if(value){wt(label,'');wt(caption,value);label.append(caption);}
 label.append(input);
}
const wheelLabelCopy=new WeakMap();
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)wt(e,text);if(tag==='label'&&text?.[wheelCopy])wheelLabelCopy.set(e,text);if(cls)e.className=cls;return e};
let active=null,activeAccount="";

function createWheelSound(){
 let enabled=false,ctx=null;

 function stop(){
   const old=ctx;
   ctx=null;

   try{
     if(old&&old.state!=='closed')
       Promise.resolve(old.close()).catch(()=>{});
   }catch(_){}
 }

 function prime(){
   if(!enabled||document.hidden)return;

   try{
     const Audio=window.AudioContext||
       window.webkitAudioContext;

     if(!Audio)return;

     if(!ctx||ctx.state==='closed')
       ctx=new Audio();

     if(ctx.state==='suspended')
       Promise.resolve(ctx.resume()).catch(()=>{});
   }catch(_){stop()}
 }

 function tone(at,frequency,duration,volume,type){
   const oscillator=ctx.createOscillator();
   const gain=ctx.createGain();

   oscillator.type=type;
   oscillator.frequency.setValueAtTime(frequency,at);

   gain.gain.setValueAtTime(.0001,at);
   gain.gain.exponentialRampToValueAtTime(
     volume,at+.006
   );
   gain.gain.exponentialRampToValueAtTime(
     .0001,at+duration
   );

   oscillator.connect(gain);
   gain.connect(ctx.destination);

   oscillator.start(at);
   oscillator.stop(at+duration+.01);

   oscillator.onended=()=>{
     oscillator.disconnect();
     gain.disconnect();
   };
 }

 function play(kind){
   if(!enabled||document.hidden||
      !ctx||ctx.state!=='running')return;

   try{
     const start=ctx.currentTime+.025;

     if(kind==='spin'){
       for(let i=0;i<24;i++){
         const at=start+2.25*Math.pow(i/23,1.65);

         tone(
           at,1250-i*21,.042,.035,'triangle'
         );
       }
     }else if(kind==='win'){
       [523.25,659.25,783.99,1046.5]
         .forEach((frequency,i)=>{
           tone(
             start+i*.105,
             frequency,.24,.04,'sine'
           );
         });
     }
   }catch(_){stop()}
 }

 function toggle(){
   enabled=!enabled;
   if(!enabled)stop();
   return enabled;
 }

 return {prime,play,stop,toggle};
}

function wheelSoundButton(sound){
 const b=button(W('Ses: Kapalı'),()=>{
   const on=sound.toggle();

   wt(b,on?W('Ses: Açık'):W('Ses: Kapalı'));
   b.setAttribute('aria-pressed',String(on));
 });

 b.setAttribute('aria-pressed','false');

 return b;
}

function matchingAwardSlot(data,award){
 if(!award||award.wheel!==data.wheel||
    !Number.isInteger(award.slot)||
    award.slot<0||award.slot>7)return null;

 const slot=data.slots?.[award.slot];

 return slot&&slot.slot===award.slot&&
   slot.asset_key===award.asset_key&&
   slot.type===award.type?slot:null;
}

function rewardCard(data,award,demo=false){
 const card=node('section',undefined,'lww-reward-card');

 const slot=matchingAwardSlot(data,award);

 card.append(node(
   'h3',demo?W('Deneme ödülü'):W('Kazanılan ödül')
 ));

 if(slot){
   const img=node('img');
   img.src='./'+slot.preview_asset;
   wt(img,rewardCopy(slot.asset_key,slot.name),'alt');
   img.loading='lazy';
   card.append(img);
 }

 card.append(node('strong',(award.name||slot?.name)?rewardCopy(award.asset_key||slot?.asset_key,award.name||slot?.name):W('Ödül')));

 if(demo){
   card.append(
     node('p',W('Önizleme · Envantere eklenmez.')),
     node('p',slot
       ?slot.permanent===true
         ?W('Kalıcı ödül önizlemesi')
         :W('{0} gün',slot.duration_days)
       :'')
   );
 }else{
   const expiry=award.expires_at
     ?new Date(award.expires_at):null;

   if(award.permanent===true){
     card.append(node(
       'p',W('Kalıcı ödül · Süresiz kullanım')
     ));
   }

   if(expiry&&Number.isFinite(expiry.getTime())){
     card.append(node(
       'p',W('Geçerlilik: {0}',expiry.toLocaleString('tr-TR'))
     ));
   }

   card.append(node(
     'p',W('Ödülünü görünüm koleksiyonundan yönetebilirsin.')
   ));
 }

 return card;
}

function removeWheelPanel(root){
 root?._wheelAudio?.stop();
 root?.remove();
}

function panel(title){removeWheelPanel(active);const account=token(),root=node('div',undefined,'lww-overlay'),body=node('section',undefined,'lww-panel'),head=node('header',undefined,'lww-head'),close=node('button','×');close.type='button';wt(close,W('Kapat'),'aria-label');const prior=document.activeElement;const dismiss=()=>{removeWheelPanel(root);if(active===root)active=null;if(prior?.isConnected)prior.focus()};close.onclick=dismiss;head.append(node('h2',title),close);body.append(head);root.append(body);root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');wt(root,title,'aria-label');root.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();dismiss()}});document.body.append(root);active=root;activeAccount=account;
root._wheelAudio=createWheelSound();
close.focus();return {body,audio:root._wheelAudio,valid:()=>root.isConnected&&account===token()&&!!account,dismiss};}
function button(text,fn){const b=node('button',text,'lww-btn');b.type='button';b.onclick=fn;return b}
// V2: premium vector artwork; all actual reward slots remain server-owned.
const premiumThemes=Object.freeze({
 bronze:    {rim:['#ffe0a8','#b56b32','#542615'],dark:'#30170e',light:'#784020',gem:'#ffc07d',mark:'swords',orn:'laurel'},
 rose:      {rim:['#ffead5','#b77574','#603039'],dark:'#371c27',light:'#824c52',gem:'#ffc3be',mark:'rose',orn:'petal'},
 silver:    {rim:['#f5f6ed','#859aa8','#39424c'],dark:'#222c37',light:'#4b6579',gem:'#c2e7ff',mark:'shield',orn:'crystal'},
 pearl:     {rim:['#fff8e5','#a9adb9','#5b576e'],dark:'#302f3e',light:'#62596c',gem:'#fff2df',mark:'tiara',orn:'pearl'},
 gold:      {rim:['#fff1aa','#ce922c','#674112'],dark:'#34200d',light:'#89601f',gem:'#ffdf6e',mark:'crown',orn:'laurel'},
 queen:     {rim:['#fff1c4','#d9a86b','#805132'],dark:'#3a2225',light:'#85564a',gem:'#ffdf9d',mark:'queen',orn:'petal'},
 dragon:    {rim:['#ffcd80','#aa4735','#63291d'],dark:'#271414',light:'#783427',gem:'#ff9169',mark:'dragon',orn:'scale'},
 phoenix:   {rim:['#fff1bc','#db7841','#8a3c2b'],dark:'#391c19',light:'#8d472b',gem:'#ffbe75',mark:'phoenix',orn:'flame'},
 conqueror: {rim:['#fff0b4','#c0a15b','#625030'],dark:'#26241d',light:'#6c5833',gem:'#ffe1a0',mark:'sun',orn:'crystal'},
 empress:   {rim:['#fff3d3','#c28a85','#744851'],dark:'#37232d',light:'#875359',gem:'#ffd5c6',mark:'butterfly',orn:'pearl'}
});
const slotLabels=Object.freeze({frame:'Çerçeve',bubble:'Balon',profile:'Profil',entrance:'Giriş',title:'Unvan'});
const wheelArtworkGeometry=Object.freeze({"male_bronze":[264.5,327.9,197.3],"female_bronze":[250.3,331.3,210.6],"male_silver":[246.9,331.2,209.5],"female_silver":[257.3,328.9,210.8],"male_gold":[251.8,330.8,204.6],"female_gold":[263.0,304.6,203.3],"male_dragon":[259.8,306.8,192.5],"female_phoenix":[248.9,304.6,199.1],"male_conqueror":[254.5,306.8,196.9],"female_empress":[253.5,306.8,199.1]});
let wheelSerial=0;
function wheelDisplaySlots(slots, compact){
 const visualSlots=[];
 const slotToVisual=new Map();
 const byType=new Map();

 for(const slot of slots){
   const key=compact?slot.type:slot.slot;

   if(!byType.has(key)){
     byType.set(key,visualSlots.length);
     visualSlots.push({
       ...slot,
       probability:Number(slot.probability),
       sourceSlots:[slot.slot]
     });
   }else{
     const item=visualSlots[byType.get(key)];
     if(item.preview_asset!==slot.preview_asset)
       throw Error('Uyumsuz koleksiyon nesnesi.');
     item.probability+=Number(slot.probability);
     item.owned=item.owned===true||slot.owned===true;
     item.sourceSlots.push(slot.slot);
   }

   slotToVisual.set(slot.slot,byType.get(key));
 }

 return {
   visualSlots,
   slotToVisual,
   step:360/visualSlots.length
 };
}

function wheel(data){
 const NS='http://www.w3.org/2000/svg', svg=document.createElementNS(NS,'svg');
 const t=premiumThemes[data.theme]||premiumThemes.gold, id='lww-premium-'+(++wheelSerial), C=180, Y=192;
 const slots=Array.isArray(data.slots)?data.slots:[];
 const artEnabled=data.wheel_asset!==undefined;
 let art=null;

 if(artEnabled){
   if(!Object.hasOwn(wheelArtworkGeometry,data.wheel))
     throw Error('Geçersiz premium çark.');

   const file='welcome-wheel-v3/wheels/'+data.wheel+'.webp';

   if(data.wheel_asset!==file)
     throw Error('Geçersiz çark görseli.');

   const [cx,cy,r]=wheelArtworkGeometry[data.wheel];
   const scale=153/r;

   art={
     file,
     x:C-cx*scale,
     y:Y-cy*scale,
     width:512*scale,
     height:640*scale
   };
 }

 const validAsset=s=>art
   ?s.preview_asset==='welcome-wheel-v3/welcome_wheel_'+data.wheel+'_'+s.type+'_v1.svg'
   :/^welcome-premium-v3\/welcome_(male|female)_(bronze|silver|gold)_(frame|bubble|profile|entrance|title)_v1\.svg$/.test(s.preview_asset);

 if(slots.length!==8||slots.some((s,i)=>
   s.slot!==i||
   !Object.hasOwn(slotLabels,s.type)||
   !(artEnabled && s.permanent===true &&
     s.duration_days===null) &&
   (!Number.isInteger(s.duration_days) ||
     s.duration_days<1)||
   typeof s.preview_asset!=='string'||
   !validAsset(s)
 ))throw Error('Çark ödülleri doğrulanamadı.');

 const compact=artEnabled&&slots.every(
   slot=>slot.permanent===true&&slot.duration_days===null
 );
 const {visualSlots,slotToVisual,step}=
   wheelDisplaySlots(slots,compact);

 function shape(tag,attrs={},parent=svg){const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));parent.append(e);return e}
 const circle=(x,y,r,fill,stroke,sw,parent)=>shape('circle',{cx:x,cy:y,r,fill,...(stroke?{stroke,'stroke-width':sw}: {})},parent);
 const path=(d,fill,stroke,sw,parent,extra={})=>shape('path',{d,fill,...(stroke?{stroke,'stroke-width':sw,'stroke-linecap':'round','stroke-linejoin':'round'}:{}),...extra},parent);
 const text=(x,y,s,size,fill,parent,extra={})=>{const e=shape('text',{x,y,'text-anchor':'middle','font-family':'system-ui, sans-serif','font-size':size,'font-weight':700,fill,...extra},parent);wt(e,s);return e};
 const at=(r,a)=>[C+r*Math.cos(a*Math.PI/180),Y+r*Math.sin(a*Math.PI/180)];
 const url=n=>`url(#${id}-${n})`;
 const defs=shape('defs');

 function artImage(parent,extra={}){
   return shape('image',{
     x:art.x,
     y:art.y,
     width:art.width,
     height:art.height,
     href:'./'+art.file,
     preserveAspectRatio:'xMidYMid meet',
     ...extra
   },parent);
 }
 function grad(n,colors,radial=false){const g=shape(radial?'radialGradient':'linearGradient',{id:id+'-'+n,...(radial?{cx:'45%',cy:'30%',r:'75%'}:{x1:'0%',y1:'0%',x2:'85%',y2:'100%'})},defs);colors.forEach((c,i)=>shape('stop',{offset:(i/(colors.length-1)*100)+'%','stop-color':c},g));return url(n)}
 const metal=grad('metal',[t.rim[0],t.rim[1],t.rim[2],t.rim[0],t.rim[1]]),shade=grad('shade',[t.light,t.dark,'#120d10'],true),bright=grad('bright',[t.rim[2],t.light,t.dark],true),dim=grad('dim',[t.light,t.dark,'#171214'],true),gem=grad('gem',['#fff8e4',t.gem,t.rim[1],t.rim[2]]),hub=grad('hub',[t.light,t.dark,'#100e11'],true);
 svg.setAttribute(
   'viewBox',
   art
     ?`${art.x} ${art.y} ${art.width} ${art.height}`
     :'0 0 360 384'
 );svg.setAttribute('role','img');wt(svg,W('{0} · {1} ödül bölmeli çark',collectionCopy(data.wheel,data.name),visualSlots.length),'aria-label');svg.setAttribute('data-wheel-theme',data.theme);
 svg.style.maxWidth='400px';svg.style.width='100%';svg.style.overflow='visible';
 // Fixed decorative frame and back plate; never rotate with prizes.
 const back=shape('g',{'data-layer':'frame'});

 if(art){
   svg.setAttribute('data-wheel-art',data.wheel);
   artImage(back);
 }
 if(!art){circle(C,Y,173,'#150f12',t.rim[2],1,back);circle(C,Y,169,metal,t.rim[0],1,back);circle(C,Y,162,shade,t.rim[2],3,back);circle(C,Y,157,metal,t.rim[0],.7,back);}
 function jewel(x,y,s,parent){path(`M${x} ${y-s} L${x+s*.72} ${y} L${x} ${y+s} L${x-s*.72} ${y} Z`,gem,t.rim[0],.7,parent);path(`M${x} ${y-s} L${x} ${y+s} M${x-s*.72} ${y} H${x+s*.72}`,'none',t.rim[0],.55,parent)}
 if(!art)for(let i=0;i<32;i++){
  const a=i*11.25-90,[x,y]=at(165,a), g=shape('g',{transform:`translate(${x} ${y}) rotate(${a+90})`},back);
  if(i%4===0){jewel(0,0,5.8,g);continue;}
  if(t.orn==='pearl')circle(0,0,2.9,gem,t.rim[0],.6,g);
  else if(t.orn==='petal')path('M0 -5 Q7 0 0 5 Q-7 0 0 -5Z',gem,t.rim[0],.6,g);
  else if(t.orn==='flame')path('M0 -5 Q5 0 2 5 L-2 5 Q-5 2 0 -5Z',gem,t.rim[0],.6,g);
  else if(t.orn==='scale')path('M-4 -2 Q0 -6 4 -2 L0 4Z',metal,t.rim[0],.7,g);
  else if(t.orn==='crystal')jewel(0,0,3.6,g);
  else path('M-4 4 Q-4 -4 4 -4 Q4 2 -4 4Z',metal,t.rim[0],.6,g);
 }
 // Dynamic unique reward segments. Server probabilities remain authoritative.
 const group=shape('g',{'data-layer':'rotor'}),sectors=[];
 group.style.transformBox='view-box';group.style.transformOrigin=`${C}px ${Y}px`;group.style.transform='rotate(0deg)';
 for(let i=0;i<visualSlots.length;i++){
  const center=i*step-90;
  const a=center-step/2,b=a+step;
  const [x1,y1]=at(153,a),[x2,y2]=at(153,b);
  const [x,y]=at(107,center),s=visualSlots[i];
  const seg=shape('g',{
    'data-slot':s.slot,
   'data-visual-slot':i,
   'data-source-slots':s.sourceSlots.join(','),
    'data-reward-type':s.type,
    'data-owned':String(s.owned===true)
  });group.append(seg);

  if(s.owned===true)seg.style.opacity='.48';
  const sector=path(`M${C} ${Y} L${x1} ${y1} A153 153 0 0 1 ${x2} ${y2} Z`,i%2?dim:bright,t.rim[1],1.6,seg);sectors.push(sector);
  const title=shape('title',{},seg);

  const durationLabel=s.owned===true
    ?W('Kazanıldı')
    :s.permanent===true
      ?W('Kalıcı')
      :W('{0} gün',s.duration_days);

  wt(title,W('{0} · {1} · %{2}',rewardCopy(s.asset_key,s.name),durationLabel,(Number(s.probability)*100).toFixed(2)));
  circle(x,y-8,25,'#181319',t.rim[1],1,seg);
  shape('image',{x:x-22,y:y-30,width:44,height:44,href:'./'+s.preview_asset,preserveAspectRatio:'xMidYMid meet'},seg);
  text(x,y+25,W(slotLabels[s.type]),11,'#fff8e9',seg,{'paint-order':'stroke','stroke':'#1d1416','stroke-width':2});
  text(x,y+38,durationLabel,10,t.rim[0],seg,{'paint-order':'stroke','stroke':'#1d1416','stroke-width':2});
 }
 // Fixed central medallion, custom vector motif per collection (no emoji font dependency).
 const fixed=shape('g',{'data-layer':'medallion'});
 circle(C,Y,49,'#1b1213',t.rim[2],2,fixed);circle(C,Y,45,metal,t.rim[0],1,fixed);circle(C,Y,39,hub,t.rim[1],1.5,fixed);
 const icon=shape('g',{transform:`translate(${C} ${Y}) scale(.8)`},fixed);
 const emblem=(d,fill=metal,stroke=t.rim[0],sw=1.1)=>path(d,fill,stroke,sw,icon);
 const mark=t.mark;
 if(mark==='swords'){
  for(const angle of [-42,42]){const q=shape('g',{transform:`rotate(${angle})`},icon);path('M0 -35 L7 -23 L5 11 H-5 L-7 -23 Z',metal,t.rim[0],1,q);path('M0 -28 V10','none',t.rim[0],.7,q);path('M-13 11 H13 L11 16 H-11Z',gem,t.rim[0],1,q);path('M-4 16 H4 V29 H-4Z',metal,t.rim[0],1,q);circle(0,31,5,gem,t.rim[0],1,q)}
 }else if(mark==='rose'){
  for(let i=0;i<8;i++){const q=shape('g',{transform:`rotate(${i*45})`},icon);path('M0 3 C-22 -3 -18 -29 0 -31 C18 -29 22 -3 0 3Z',gem,t.rim[0],1,q)}circle(0,0,11,metal,t.rim[0],1,icon);path('M-5 4 Q-9 -5 0 -8 Q11 -5 6 4 Q2 9 -5 4Z',hub,t.rim[0],1,icon);
 }else if(mark==='shield'){
  emblem('M0 -34 L28 -24 L25 8 Q20 26 0 35 Q-20 26 -25 8 L-28 -24Z');emblem('M0 -25 L19 -18 L17 7 Q13 20 0 26 Q-13 20 -17 7 L-19 -18Z',hub);emblem('M0 -20 L13 0 L0 20 L-13 0Z',gem);
 }else if(mark==='tiara'||mark==='crown'||mark==='queen'){
  const queen=mark==='queen',tiara=mark==='tiara';emblem(tiara?'M-32 14 Q-28 -8 -23 0 L-12 10 L0 -29 L12 10 L23 0 Q28 -8 32 14 L27 23 H-27Z':queen?'M-32 -17 L-20 0 L-13 -25 L0 -4 L13 -25 L20 0 L32 -17 L25 21 H-25Z':'M-32 -19 L-13 -2 L0 -30 L13 -2 L32 -19 L24 22 H-24Z');emblem('M-24 15 H24 L22 23 H-22Z',gem);jewel(0,5,8,icon);for(const x of [-29,29])circle(x,-19,3.2,gem,t.rim[0],.8,icon);circle(0,-30,3.7,gem,t.rim[0],.8,icon);
 }else if(mark==='dragon'){
  emblem('M-27 24 Q-39 -7 -15 -26 L-22 -34 L-5 -29 L1 -37 L10 -27 L26 -22 L17 -15 L32 -5 L20 1 L10 -5 Q-6 5 5 16 Q19 29 31 13 Q29 37 4 34 Q-15 32 -20 15 L-27 24Z');emblem('M-22 -5 L-12 -20 L1 -24 L-5 -13 L9 -18 L4 -6 L-8 0 L-15 16Z',hub);circle(12,-20,2.5,t.gem,t.rim[0],.5,icon);emblem('M5 17 Q21 24 27 12 Q24 27 8 28Z',gem);
 }else if(mark==='phoenix'){
  emblem('M0 30 Q-12 16 -10 3 Q-33 -2 -35 -30 Q-21 -17 -12 -13 L-22 -32 Q-6 -24 0 -10 Q6 -24 22 -32 L12 -13 Q21 -17 35 -30 Q33 -2 10 3 Q12 16 0 30Z');emblem('M0 -20 L7 -10 L3 -4 L9 0 L1 9 L0 23 L-6 9 L-1 0 L-5 -9Z',gem);emblem('M-25 -13 L-11 -3 M25 -13 L11 -3','none',t.rim[0],1.5);
 }else if(mark==='sun'){
  for(let i=0;i<12;i++){const q=shape('g',{transform:`rotate(${i*30})`},icon);path('M-6 -17 L0 -36 L6 -17Z',metal,t.rim[0],.8,q)}circle(0,0,23,gem,t.rim[0],1,icon);circle(0,0,15,hub,t.rim[0],1,icon);emblem('M0 -12 L4 -4 L12 0 L4 4 L0 12 L-4 4 L-12 0 L-4 -4Z',metal);
 }else if(mark==='butterfly'){
  for(const sign of [-1,1]){const q=shape('g',{transform:`scale(${sign} 1)`},icon);path('M3 0 C10 -32 36 -37 32 -12 Q30 2 13 7 Q36 12 25 27 Q11 32 3 6Z',gem,t.rim[0],1.2,q);path('M7 0 Q22 -20 28 -20 M8 9 L22 19','none',t.rim[2],1.2,q)}emblem('M0 -19 Q6 -9 3 21 L0 27 L-3 21 Q-6 -9 0 -19Z');emblem('M0 -14 Q-9 -29 -15 -26 M0 -14 Q9 -29 15 -26','none',t.rim[0],1.5);
 }
 // Preserve the approved artwork's central medallion.
 if(art){
   fixed.setAttribute('display','none');

   const clip=shape('clipPath',{
     id:id+'-art-hub'
   },defs);

   circle(C,Y,49,'white',null,0,clip);

   const artworkHub=shape('g',{
     'data-layer':'artwork-medallion'
   });

   artImage(artworkHub,{
     'clip-path':'url(#'+id+'-art-hub)'
   });

   circle(C,Y,49,'none',t.rim[0],1.2,artworkHub);
 }

 // Fixed pointer and small bottom ornament.
 const arrow=shape('g',{'data-layer':'pointer'});path('M160 6 Q180 0 200 6 L194 31 L180 52 L166 31Z',metal,t.rim[0],1.5,arrow);jewel(180,20,10,arrow);path('M173 34 L180 49 L187 34Z',gem,t.rim[0],.6,arrow);
 if(!art){const footer=shape('g',{'data-layer':'ornament'});path('M150 366 Q180 376 210 366 L201 375 L180 381 L159 375Z',metal,t.rim[0],.8,footer);jewel(180,372,7,footer);}
 const reduced=()=>typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 let epoch=0,angle=0;
 function spin(slot,animate=true){
  if(!Number.isInteger(slot)||slot<0||slot>7)throw Error('Geçersiz ödül sonucu.');
  const visualIndex=slotToVisual.get(slot);
  if(!Number.isInteger(visualIndex))
    throw Error('Geçersiz görsel ödül sonucu.');
  const current=++epoch, duration=animate&&!reduced()?2400:0;
  sectors.forEach(s=>{s.setAttribute('stroke',t.rim[1]);s.setAttribute('stroke-width','1.6')});
  group.style.transition=duration?`transform ${duration}ms cubic-bezier(.13,.76,.16,1)`:'none';
  angle=(duration
    ?2160+(art?Math.ceil(angle/360)*360:0)
    :0)-visualIndex*step;

  group.style.transform=`rotate(${angle}deg)`;
  return new Promise(resolve=>{const done=()=>{if(current===epoch){sectors[visualIndex].setAttribute('stroke',t.rim[0]);sectors[visualIndex].setAttribute('stroke-width','4');svg.setAttribute('data-winning-slot',slot);
    svg.setAttribute('data-winning-visual-slot',visualIndex)}resolve()};if(duration)setTimeout(done,duration+40);else done()});
 }
 return {svg,group,spin,visualSlots};
}

function adminPreviews(data,premium=false,p=null){
 const box=node('details');
 box.setAttribute('data-wheel-preview','1');
 box.append(node('summary',premium
 ? (data.paid_preview
     ?W('10 Kalıcı Premium Çark · Önizleme')
     :W('Yeni 10 Premium Çark · Taslak Önizleme'))
 : W('Mevcut Çark Önizlemeleri')));

 const original=premium
 ? (data.premium_previews||{})
 : (data.previews||{});

 const catalog=premium&&data.paid_preview
   ?Object.fromEntries(
     Object.entries(original).map(([key,item])=>[
       key,{
         ...item,
         slots:item.slots.map(slot=>({
           ...slot,
           permanent:true,
           duration_days:null,
           owned:false
         }))
       }
     ])
   )
   :original;
 const entries=Object.entries(catalog);

 if(!entries.length){
   box.append(node('p',W('Önizleme bulunamadı.')));
   return box;
 }

 const selector=node('select');
 wt(selector,W('Çark seçiniz'),'aria-label');
 selector.style.width='100%';
 selector.style.margin='12px 0';

 for(const [key,item] of entries){
   const option=node('option',collectionCopy(item.wheel,item.name));
   option.value=key;
   selector.append(option);
 }

 const content=node('div');
 box.append(selector);
 if(premium&&p)box.append(wheelSoundButton(p.audio));
 box.append(content);

 function render(){
   if(premium)p?.audio.stop();
   content.replaceChildren();
   const item=catalog[selector.value];
   if(!item)return;

   try{
     const visual=wheel(item);
     const artwork=visual.svg;
     const previewSlots=visual.visualSlots;
     content.append(
       node('h3',collectionCopy(item.wheel,item.name)),
       artwork,
       node('p',W('{0} ödül bölmesi',previewSlots.length)),
       node('p',W('Salt okunur önizleme. Ödül verilmez.')),
       node('h3',premium
       ? W('Planlanan ödüller ve olasılıklar')
       : W('Kayıtlı ödüller ve olasılıklar'))
     );

     if(premium){
       let demoSlot=0;
       const demoResult=node('div');
       demoResult.setAttribute('aria-live','polite');

       const demo=button(
         W('Deneme dönüşü · Ödül verilmez'),
         async()=>{
           if(demo.disabled||!p?.valid())return;

           demo.disabled=true;
           demoResult.replaceChildren();
           p.audio.prime();

           try{
             if(!window.matchMedia?.(
               '(prefers-reduced-motion: reduce)'
             ).matches)p.audio.play('spin');

             const slot=previewSlots[demoSlot];

             await visual.spin(slot.slot);

             if(!p.valid()||!content.contains(demo))
               return;

             p.audio.play('win');

             demoResult.replaceChildren(
               rewardCard(item,{
                 wheel:item.wheel,
                 slot:slot.slot,
                 type:slot.type,
                 asset_key:slot.asset_key,
                 name:slot.name
               },true)
             );

             demoSlot=(demoSlot+1)%previewSlots.length;
           }finally{
             demo.disabled=false;
           }
         }
       );

       content.append(demo,demoResult);
     }

     for(const [index,slot] of previewSlots.entries()){
       const line=node('div');
       line.style.display='flex';
       line.style.alignItems='center';
       line.style.gap='10px';
       line.style.padding='8px 0';
       line.style.borderBottom='1px solid #b58c5640';

       const image=node('img');
       image.src='./'+slot.preview_asset;
       wt(image,rewardCopy(slot.asset_key,slot.name),'alt');
       image.width=52;
       image.height=52;
       image.loading='lazy';

       line.append(image,node('p',
         W('{0}. {1} · {2} · %{3}',index+1,rewardCopy(slot.asset_key,slot.name),slot.permanent===true?W('Kalıcı'):W('{0} gün',slot.duration_days),(slot.probability*100).toFixed(2))
       ));

       content.append(line);

       if(premium&&slot.type==='profile'){
         content.append(button(
           W('Profil kartını önizle'),
           ()=>{
             if(!p?.valid())return;

             if(!window.ErisChatVIP
               ?.previewWheelProfile(slot.asset_key))
               window.toast?.(
                 wf(W('Profil önizlemesi kullanılamıyor.'))
               );
           }
         ));
       }

       if(premium&&slot.type==='entrance'){
         const preview=button(
           W('Odaya giriş efektini izle'),
           ()=>{
             if(!p?.valid())return;

             const played=window.ErisRoomEntrance
               ?.previewWheel(slot.asset_key);

             if(!played)
               window.toast?.(
                 wf(W('Giriş önizlemesi kullanılamıyor.'))
               );
           }
         );

         content.append(preview);
       }
     }
   }catch(error){
     content.append(node('p',wheelErrorCopy(error.message)));
   }
 }

 selector.value=entries[0][0];
 selector.onchange=render;
 render();

 return box;
}

async function openLegacy(){
 const p=panel(W('Hoş Geldin Çarkı'));
 const status=node('p',W('Yükleniyor…'));

 api('/welcome-wheel/paid/collections').then(data=>{
   if(p.valid()&&data.owned_count>0)
     p.body.append(button(
       W('Kalıcı koleksiyonlarım'),
       ()=>openPaidLibrary('collections')
     ));
 }).catch(()=>{});

 p.body.append(status);

 try{
   const d=await api('/welcome-wheel/status');

   if(!p.valid())return;

   if(!d.available){
     wt(status,W('Şu anda etkin bir çark yok.'));
     return;
   }

   wt(status,W('{0} · Haftalık koleksiyon',collectionCopy(d.wheel,d.name)));

   const w=wheel(d);
   const remaining=node(
     'p',W('Günlük ücretsiz hak: {0}/1',d.remaining)
   );

   p.body.append(
     w.svg,remaining,wheelSoundButton(p.audio)
   );

   const odds=node('details');

   odds.append(
     node('summary',W('Ödüller ve olasılıklar')),
     node('p',W('Dilimler görsel olarak eşit; gerçek kazanma olasılıkları aşağıdadır.'))
   );

   for(const slot of d.slots){
     odds.append(node(
       'p',W('{0} · {1} gün · %{2}',rewardCopy(slot.asset_key,slot.name),slot.duration_days,(slot.probability*100).toFixed(2))
     ));
   }

   p.body.append(odds);

   const result=node('p','','lww-result');
   const reward=node('div');

   result.setAttribute('aria-live','polite');

   if(d.last_award){
     wt(result,W('Bugünkü ödül: {0}',rewardCopy(d.last_award.asset_key,d.last_award.name)));

     if(matchingAwardSlot(d,d.last_award))
       w.spin(d.last_award.slot,false);

     reward.replaceChildren(
       rewardCard(d,d.last_award)
     );
   }

   const spin=button(W('Ücretsiz çevir'),async()=>{
     if(!p.valid()||spin.disabled)return;

     spin.disabled=true;
     p.audio.prime();

     try{
       const r=await api(
         '/welcome-wheel/spin','POST',{
           wheel:d.wheel,
           week_id:d.week_id,
           local_day:d.local_day,
           revision:d.revision
         }
       );

       if(!p.valid())return;

       const a=r.award;

       if(matchingAwardSlot(d,a)){
         if(!r.already_used){
           wt(result,W('Çark dönüyor…'));

           if(!window.matchMedia?.(
             '(prefers-reduced-motion: reduce)'
           ).matches)p.audio.play('spin');
         }

         await w.spin(a.slot,!r.already_used);

         if(!p.valid())return;
       }

       wt(remaining,W('Günlük ücretsiz hak: {0}/1',0));

       wt(result,W(r.already_used?'Bugünkü ödül: {0}':'Kazandın: {0}',rewardCopy(a.asset_key,a.name)));

       reward.replaceChildren(rewardCard(d,a));

       if(!r.already_used)p.audio.play('win');

       wt(spin,W('Bugünkü hak kullanıldı'));

     }catch(e){
       p.audio.stop();

       if(p.valid()){
         wt(result,wheelErrorCopy(e.message));
         wt(spin,W('Yeniden açıp kontrol et'));
       }
     }
   });

   spin.disabled=!d.remaining;

   p.body.append(
     spin,result,reward,
     node('p',W('Ücretsizdir. Lidya harcanmaz; ödüller görünüm koleksiyonuna eklenir.'))
   );

 }catch(e){
   if(p.valid())wt(status,wheelErrorCopy(e.message));
 }
}

// === V4.5.1 PERMANENT PAID WHEEL ===

const paidPending=new Map();

function lidya(value){
 return Number.isSafeInteger(value)&&value>=0
   ?value.toLocaleString('tr-TR')+' Lidya'
   :'—';
}

function paidRequestId(){
 const c=window.crypto;

 if(c?.randomUUID)return c.randomUUID();

 if(!c?.getRandomValues)
   throw Error('Güvenli ödeme anahtarı oluşturulamadı.');

 const bytes=c.getRandomValues(new Uint8Array(16));

 bytes[6]=(bytes[6]&15)|64;
 bytes[8]=(bytes[8]&63)|128;

 const h=Array.from(bytes,
   n=>n.toString(16).padStart(2,'0')
 ).join('');

 return h.slice(0,8)+'-'+
   h.slice(8,12)+'-'+
   h.slice(12,16)+'-'+
   h.slice(16,20)+'-'+
   h.slice(20);
}

function paidPayload(data,requestId){
 if(data.paid!==true||
    data.available!==true||
    data.can_spin!==true||
    data.completed===true||
    !Number.isSafeInteger(data.current_price)||
    data.current_price<=0||
    !Number.isInteger(data.owned_count)||
    data.owned_count<0||
    data.owned_count>4||
    !Number.isInteger(data.revision)||
    data.revision<1||
    typeof data.week_id!=='string'||
    typeof data.wheel!=='string')
   throw Error('Geçerli ödeme bilgisi bulunamadı.');

 return {
   request_id:requestId,
   wheel:data.wheel,
   week_id:data.week_id,
   revision:data.revision,
   expected_spins:data.owned_count,
   expected_price:data.current_price
 };
}

function paidReceiptMatches(request,result){
 return !!(
   result&&
   result.request_id===request.request_id&&
   result.wheel===request.wheel&&
   result.week_id===request.week_id&&
   result.charged_lidya===request.expected_price&&
   result.spin_number===request.expected_spins+1&&
   result.award?.wheel===request.wheel&&
   result.award?.permanent===true&&
   result.award?.expires_at===null
 );
}


// === V4.6.2 DURABLE PAYMENT RECOVERY ===

function pendingStorageKey(account){
 if(typeof account!=='string'||
    !/^[0-9]{10}$/.test(account))
   throw Error('Ödeme hesabı doğrulanamadı.');

 return 'lidya.wheel.pending.v1.'+account;
}

function validatePendingRequest(request){
 if(!request||
    typeof request.request_id!=='string'||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(request.request_id)||
    !Object.hasOwn(wheelArtworkGeometry,request.wheel)||
    typeof request.week_id!=='string'||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(request.week_id)||
    !Number.isSafeInteger(request.revision)||
    request.revision<1||
    !Number.isInteger(request.expected_spins)||
    request.expected_spins<0||
    request.expected_spins>4||
    !Number.isSafeInteger(request.expected_price)||
    request.expected_price<=0||
    request.expected_price>1600000)
   throw Error('Bekleyen ödeme kaydı geçersiz.');

 return {
   request_id:request.request_id,
   wheel:request.wheel,
   week_id:request.week_id,
   revision:request.revision,
   expected_spins:request.expected_spins,
   expected_price:request.expected_price
 };
}

function readPaidPending(account){
 const key=pendingStorageKey(account);

 const memory=paidPending.get(account);

 if(memory?.inFlight)return memory;

 const raw=window.localStorage.getItem(key);

 if(raw===null){
   paidPending.delete(account);
   return null;
 }

 const data=JSON.parse(raw);

 if(data.version!==1||data.account!==account)
   throw Error('Ödeme kaydı hesapla uyuşmuyor.');

 const request=validatePendingRequest(data.request);

 if(memory&&
    memory.request.request_id===request.request_id)
   return memory;

 const entry={
   request,
   inFlight:false
 };

 paidPending.set(account,entry);

 return entry;
}

function storePaidPending(account,request){
 const key=pendingStorageKey(account);

 request=validatePendingRequest(request);

 if(readPaidPending(account))
   throw Error('Önce bekleyen ödeme kontrol edilmelidir.');

 const value=JSON.stringify({
   version:1,
   account,
   request
 });

 // Persist before sending any debit request.
 window.localStorage.setItem(key,value);

 if(window.localStorage.getItem(key)!==value)
   throw Error('Ödeme anahtarı güvenli saklanamadı.');

 const entry={
   request,
   inFlight:false
 };

 paidPending.set(account,entry);

 return entry;
}

function clearPaidPending(account,entry){
 const key=pendingStorageKey(account);

 const raw=window.localStorage.getItem(key);

 if(raw!==null){
   const data=JSON.parse(raw);

   // Do not delete a newer payment from another tab.
   if(data.account===account&&
      data.request?.request_id===
        entry.request.request_id){
     window.localStorage.removeItem(key);
   }
 }

 const current=paidPending.get(account);

 if(current?.request.request_id===
    entry.request.request_id)
   paidPending.delete(account);
}

function stalePaidQuote(request,current){
 if(!current||
    current.available!==true||
    current.paid!==true)
   return false;

 return (
   current.wheel!==request.wheel||
   current.week_id!==request.week_id||
   current.revision!==request.revision||
   current.owned_count!==request.expected_spins||
   current.current_price!==request.expected_price||
   current.completed===true
 );
}

function paidSummary(data){
 const card=node('section',undefined,'lww-paid-summary');

 card.append(
   node('h3',collectionCopy(data.wheel,data.name)),
   node('p',W('{0}/5 kalıcı nesne',data.owned_count)),
   node('p',W('Bakiye: {0}',lidya(data.balance))),
   node('p',W('Son ödeme: {0}',lidya(data.last_paid))),
   node('p',W('Toplam harcama: {0}',lidya(data.total_spent))),
   node('strong',data.completed
     ?W('Koleksiyon tamamlandı')
     :W('Çevirme ücreti: {0}',lidya(data.current_price))),
   node('p',data.next_price===null
     ?W('Sonraki dönüş: Koleksiyon tamamlanır')
     :W('Sonraki dönüş: {0}',lidya(data.next_price)))
 );

 const progress=node('progress');

 progress.max=5;
 progress.value=data.owned_count;

 wt(progress,W('Koleksiyon ilerlemesi'),'aria-label');

 card.append(progress);

 return card;
}

async function openPaid(){
 let account=null;
 const p=panel(W('Premium Koleksiyon Çarkı'));

 p.body.classList.add('lww-paid-fullscreen');
 p.body.parentElement.classList.add('lww-paid-overlay');

 const status=node('p',W('Yükleniyor…'));
 const content=node('div',undefined,'lww-paid-content');
 const message=node('p','','lww-result');
 const reward=node('div');

 message.setAttribute('aria-live','polite');

 const toolbar=node('div',undefined,'lww-paid-toolbar');
 toolbar.append(status,wheelSoundButton(p.audio));

 reward.classList.add('lww-paid-receipt');

 p.body.append(
   paidLibraryNavigation('active'),
   toolbar,
   content,
   message,
   reward
 );

 let loading=false,busy=false;
 let latest=null,visual=null;

 async function load(){
   if(!p.valid()||loading)return;

   loading=true;

   try{
     const data=await api('/welcome-wheel/paid/status');

     if(!p.valid())return;

     pendingStorageKey(data.account_public_id);

     if(account&&account!==data.account_public_id)
       throw Error('Ödeme hesabı değişti.');

     account=data.account_public_id;

     latest=data;

     render(data);

     return data;

   }catch(e){
     if(p.valid())
       wt(status,wheelErrorCopy(e.message));
   }finally{
     loading=false;
   }
 }

 function showReceipt(result){
   wt(message,W('Kazanılan kalıcı ödül: {0} · Ödenen: {1}',rewardCopy(result.award.asset_key,result.award.name),lidya(result.charged_lidya)));

   reward.replaceChildren(
     rewardCard(latest||{},result.award)
   );
 }

 async function submit(entry){
   if(!p.valid()||busy||entry.inFlight)return;

   if(paidPending.get(account)!==entry)return;

   busy=true;
   entry.inFlight=true;

   render(latest);
   p.audio.prime();

   wt(message,W('Ödeme doğrulanıyor…'));

   try{
     const result=await api(
       '/welcome-wheel/paid/spin',
       'POST',
       entry.request
     );

     if(!paidReceiptMatches(entry.request,result))
       throw Error('İşlem sonucu doğrulanamadı.');

     clearPaidPending(account,entry);

     if(!p.valid())return;

     if(visual&&matchingAwardSlot(latest,result.award)){
       wt(message,W('Çark dönüyor…'));

       if(!result.already_used)
         p.audio.play('spin');

       await visual.spin(
         result.award.slot,
         !result.already_used
       );

       if(!p.valid())return;
     }

     showReceipt(result);

     if(!result.already_used)p.audio.play('win');

     await load();

   }catch(e){
     p.audio.stop();

     if(p.valid()){
       wt(message,W('{0} · Yeniden ödeme yapmadan önce işlem durumunu kontrol et.',wheelErrorCopy(e.message)));
     }
   }finally{
     entry.inFlight=false;
     busy=false;

     if(p.valid())render(latest);
   }
 }


 async function checkHistory(entry,release=false){
   if(!p.valid()||busy||entry.inFlight)return;

   busy=true;

   try{
     const result=await api(
       '/welcome-wheel/paid/receipt/'+
       encodeURIComponent(entry.request.request_id)+
       '?allow_missing=true'
     );

     if(!p.valid())return;

     if(result.read_only!==true||
        result.wallet_changed!==false)
       throw Error('Makbuz cevabı doğrulanamadı.');

     if(result.found===true){
       if(!paidReceiptMatches(entry.request,result))
         throw Error('Ödeme makbuzu uyuşmuyor.');

       clearPaidPending(account,entry);

       showReceipt(result);

       await load();

     }else if(result.found===false&&
              result.request_id===
                entry.request.request_id){

       const current=await load();

       if(!p.valid())return;

       if(release&&stalePaidQuote(
         entry.request,current
       )){
         clearPaidPending(account,entry);

         wt(message,W('Eski ödeme isteğinin fiyatı veya rotasyonu değişmiş. Yeni dönüş için güncel ücreti onaylamalısın.'));

       }else{
         wt(message,W('Henüz tamamlanmış makbuz bulunamadı. Aynı işlem anahtarıyla yeniden deneyebilirsin.'));
       }

     }else{
       throw Error('Geçersiz makbuz sonucu.');
     }

   }catch(e){
     if(p.valid())
       wt(message,W('{0} · Bekleyen işlem korunuyor.',wheelErrorCopy(e.message)));
   }finally{
     busy=false;

     if(p.valid())render(latest);
   }
 }

 function render(data){
   if(!p.valid())return;

   content.replaceChildren();
   visual=null;

   wt(status,data?.available
     ?W('Haftanın premium koleksiyonu')
     :W('Şu anda etkin premium çark yok.'));

   if(data?.available){
     content.append(paidSummary(data));

     visual=wheel(data);

     const stage=node('div',undefined,'lww-paid-stage');
     stage.append(visual.svg);
     content.append(stage);

     const odds=node('details');

     odds.append(node(
       'summary',W('Ödüller ve kazanma olasılıkları')
     ));

     const seen=new Set();

     for(const slot of data.slots){
       if(seen.has(slot.asset_key))continue;

       seen.add(slot.asset_key);

       const probability=data.slots
         .filter(s=>s.asset_key===slot.asset_key)
         .reduce((sum,s)=>sum+s.probability,0);

       const line=node('div',undefined,'lww-paid-prize');

       const image=node('img');
       image.src='./'+slot.preview_asset;
       wt(image,rewardCopy(slot.asset_key,slot.name),'alt');
       image.loading='lazy';

       line.append(
         image,
         node('p',W('{0} · {1}',rewardCopy(slot.asset_key,slot.name),slot.owned?W('Kazanıldı'):W('Kalıcı · %{0}',(probability*100).toFixed(2))))
       );

       odds.append(line);
     }

     odds.append(node(
       'p',W('Kazanılmış nesneler tekrar seçilmez. Her başarılı dönüşte ücret iki katına çıkar.')
     ));
     odds.classList.add('lww-paid-odds');
     content.append(odds);
   }

   const actions=node('div',undefined,'lww-paid-actions');
   content.append(actions);

   let entry;

   try{
     entry=readPaidPending(account);
   }catch(e){
     actions.append(node(
       'p',W('Ödeme kaydı okunamıyor. Güvenlik nedeniyle yeni ödeme başlatılamaz.')
     ));

     return;
   }

   if(entry){
     const retry=button(
       W('Aynı işlemi yeniden dene'),
       ()=>submit(entry)
     );

     const check=button(
       W('Ödeme geçmişinden kontrol et'),
       ()=>checkHistory(entry)
     );

     retry.disabled=busy||entry.inFlight;
     check.disabled=busy||entry.inFlight;

     actions.append(
       node('p',W('Bekleyen işlem: {0}',lidya(entry.request.expected_price))),
       retry,
       check
     );


     const abandon=button(
       W('Eski isteği kontrol et ve yenile'),
       ()=>checkHistory(entry,true)
     );

     abandon.disabled=busy||entry.inFlight;

     actions.append(
       abandon,
       button(W('Ekranı yenile'),load)
     );

     return;
   }

   if(!data?.available)return;

   if(data.completed){
     actions.append(node(
       'p',W('Bu çarkın beş nesnesini de kazandın.')
     ));

     return;
   }

   if(!data.can_spin){
     actions.append(node(
       'p',data.affordable===false
         ?W('Yetersiz Lidya.')
         :W('Dönüş şu anda kullanılamıyor.')
     ));

     actions.append(button(W('Yenile'),load));

     return;
   }

   const start=button(
     W('{0} · Çevir',lidya(data.current_price)),
     ()=>{
       if(!p.valid()||busy||paidPending.has(account))return;

       confirmation.replaceChildren();

       confirmation.append(node(
         'p',W('{0} harcanacak. Bir yeni kalıcı nesne kazanacaksın.',lidya(data.current_price))
       ));

       const accept=button(
         W('Ödemeyi onayla · {0}',lidya(data.current_price)),
         ()=>{
           if(!p.valid()||busy||paidPending.has(account))return;

           try{
             const entry=storePaidPending(
               account,
               paidPayload(data,paidRequestId())
             );

             submit(entry);

           }catch(e){
             wt(message,wheelErrorCopy(e.message));
           }
         }
       );

       confirmation.append(
         accept,
         button(W('Vazgeç'),()=>{
           confirmation.replaceChildren();
           start.disabled=false;
           start.hidden=false;
         })
       );

       start.disabled=true;
       start.hidden=true;
     }
   );

   start.disabled=busy;

   const confirmation=node('div',undefined,'lww-paid-confirmation');

   actions.append(start,confirmation);
 }

 await load();

 if(p.valid()&&account){
   try{
     const pending=readPaidPending(account);

     if(pending&&!pending.inFlight){
       // Read-only recovery. Never automatically POST.
       await checkHistory(pending);
     }
   }catch(e){
     wt(message,wheelErrorCopy(e.message));
   }
 }
}


// === V4.5.2 COLLECTION LIBRARY AND HISTORY ===

const paidKinds=Object.freeze({
 frame:'Avatar çerçevesi',
 bubble:'Sohbet balonu',
 profile:'Premium profil',
 entrance:'Odaya giriş efekti',
 title:'Özel unvan'
});

function collectionAsset(wheel,kind){
 if(!Object.hasOwn(wheelArtworkGeometry,wheel)||
    !Object.hasOwn(paidKinds,kind))
   throw Error('Geçersiz koleksiyon nesnesi.');

 const key='welcome_wheel_'+wheel+'_'+kind+'_v1';

 return {
   key,
   image:'welcome-wheel-v3/'+key+'.svg'
 };
}

function validatePaidLibrary(data){
 if(!data||
    !['male','female'].includes(data.gender)||
    !Array.isArray(data.collections)||
    data.collections.length!==5)
   throw Error('Koleksiyon bilgileri doğrulanamadı.');

 const seen=new Set();

 for(const c of data.collections){
   if(!Object.hasOwn(wheelArtworkGeometry,c.wheel)||
      !c.wheel.startsWith(data.gender+'_')||
      c.gender!==data.gender||
      seen.has(c.wheel)||
      !Array.isArray(c.owned_assets)||
      c.owned_assets.length!==c.owned_count||
      c.owned_count<0||
      c.owned_count>5||
      new Set(c.owned_assets).size!==c.owned_count)
     throw Error('Geçersiz koleksiyon kaydı.');

   const allowed=Object.keys(paidKinds).map(
     kind=>collectionAsset(c.wheel,kind).key
   );

   if(c.owned_assets.some(key=>!allowed.includes(key)))
     throw Error('Geçersiz ödül sahipliği.');

   seen.add(c.wheel);
 }

 return data.collections;
}

function paidProgress(count,max){
 const progress=node('progress');

 progress.value=count;
 progress.max=max;

 wt(progress,W('Koleksiyon ilerlemesi'),'aria-label');

 return progress;
}

function paidAssetCard(wheel,kind,owned){
 const asset=collectionAsset(wheel,kind);

 const card=node(
   'div',undefined,'lww-library-asset'
 );

 card.dataset.owned=String(owned);

 const image=node('img');

 image.src='./'+asset.image;
 wt(image,W(paidKinds[kind]),'alt');
 image.loading='lazy';

 card.append(
   image,
   node('strong',W(paidKinds[kind])),
   node('p',owned?W('✓ Kalıcı · Kazanıldı'):W('Henüz kazanılmadı'))
 );

 return card;
}

function paidCollectionCard(c,activeWheel){
 const card=node(
   'article',undefined,'lww-library-card'
 );

 const head=node(
   'div',undefined,'lww-library-head'
 );

 const image=node('img');

 image.src='./welcome-wheel-v3/wheels/'+c.wheel+'.webp';
 wt(image,collectionCopy(c.wheel,c.name),'alt');
 image.loading='lazy';

 const info=node('div');

 info.append(
   node('h3',collectionCopy(c.wheel,c.name)),
   node('p',c.completed
     ?W('✓ Koleksiyon tamamlandı')
     :c.wheel===activeWheel
       ?W('Haftanın aktif çarkı')
       :W('Rotasyon bekleniyor')),
   node('p',W('{0}/5 kalıcı nesne',c.owned_count)),
   paidProgress(c.owned_count,5)
 );

 head.append(image,info);

 card.append(
   head,
   node('p',W('Başlangıç ücreti: {0}',lidya(c.starting_price))),
   node('p',W('Son ödeme: {0}',lidya(c.last_paid))),
   node('p',W('Toplam harcama: {0}',lidya(c.total_spent))),
   node('strong',c.completed
     ?W('Tüm nesneler kazanıldı')
     :W('Sonraki dönüş: {0}',lidya(c.current_price)))
 );

 const details=node('details');

 details.append(
   node('summary',W('5 özel koleksiyon nesnesi'))
 );

 const grid=node(
   'div',undefined,'lww-library-grid'
 );

 for(const kind of Object.keys(paidKinds)){
   const asset=collectionAsset(c.wheel,kind);

   grid.append(paidAssetCard(
     c.wheel,
     kind,
     c.owned_assets.includes(asset.key)
   ));
 }

 details.append(grid);

 card.append(details);

 return card;
}

function renderPaidCollections(parent,data,activeWheel){
 const collections=validatePaidLibrary(data);

 const summary=node(
   'section',undefined,'lww-paid-summary'
 );

 summary.append(
   node('h3',W('Koleksiyonlarım')),
   node('strong',W('{0}/25 kalıcı nesne',data.owned_count)),
   paidProgress(data.owned_count,25),
   node('p',W('Tamamlanan koleksiyon: {0}',data.completed_collections+'/5')),
   node('p',W('Toplam harcama: {0}',lidya(data.total_spent))),
   node('p',W('Kazanılan nesneler süresiz olarak hesabında kalır.'))
 );

 parent.replaceChildren(summary);

 for(const collection of collections){
   parent.append(
     paidCollectionCard(collection,activeWheel)
   );
 }
}

function paidHistoryCard(record){
 const award=record?.award;

 if(!award||
    award.permanent!==true||
    award.expires_at!==null||
    award.wheel!==record.wheel)
   throw Error('Geçersiz kalıcı ödül kaydı.');

 const asset=collectionAsset(
   record.wheel,award.type
 );

 if(award.asset_key!==asset.key)
   throw Error('Geçersiz ödül anahtarı.');

 const card=node(
   'article',undefined,'lww-library-card'
 );

 const head=node(
   'div',undefined,'lww-library-head'
 );

 const image=node('img');

 image.src='./'+asset.image;
 wt(image,rewardCopy(award.asset_key,award.name),'alt');
 image.loading='lazy';

 const info=node('div');

 info.append(
   node('h3',rewardCopy(award.asset_key,award.name)),
   node('p',W('✓ Kalıcı ödül')),
   node('p',W('{0}. dönüş',record.spin_number)),
   node('strong',lidya(record.charged_lidya))
 );

 head.append(image,info);

 const date=new Date(record.created_at);

 card.append(
   head,
   node('p',W('İşlem tarihi: {0}',Number.isFinite(date.getTime())?date.toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'}):'—')),
   node('p',W('İşlem haftası: {0}',record.week_id)),
   node('p',W('İşlem sonrası bakiye: {0}',lidya(record.balance_after))),
   node('p',W('İşlem numarası: {0}',record.transaction_id))
 );

 return card;
}

function renderPaidHistory(parent,data,filter='all'){
 if(!data||!Array.isArray(data.transactions))
   throw Error('İşlem geçmişi doğrulanamadı.');

 const summary=node(
   'section',undefined,'lww-paid-summary'
 );

 summary.append(
   node('h3',W('Çark geçmişim')),
   node('strong',W('Toplam: {0}',lidya(data.total_spent))),
   node('p',W('{0} başarılı dönüş',data.count))
 );

 parent.replaceChildren(summary);

 const records=data.transactions.filter(
   row=>filter==='all'||row.wheel===filter
 );

 if(!records.length){
   parent.append(node(
     'p',W('Bu bölümde henüz işlem bulunmuyor.')
   ));

   return;
 }

 for(const record of records)
   parent.append(paidHistoryCard(record));
}

function paidLibraryNavigation(active){
 const nav=node(
   'nav',undefined,'lww-library-nav'
 );

 wt(nav,W('Premium çark bölümleri'),'aria-label');

 for(const [key,label,action] of [
   ['active',W('Aktif Çark'),()=>openPaid()],
   ['collections',W('Koleksiyonlarım'),()=>openPaidLibrary('collections')],
   ['history',W('Geçmişim'),()=>openPaidLibrary('history')]
 ]){
   const b=button(label,action);

   if(active===key){
     b.disabled=true;

     b.setAttribute('aria-current','page');
   }

   nav.append(b);
 }

 return nav;
}

async function openPaidLibrary(tab='collections'){
 const p=panel(
   tab==='history'
     ?W('Çark Geçmişim')
     :W('Premium Koleksiyonlarım')
 );

 const info=node('p',W('Yükleniyor…'));

 const content=node('div');

 p.body.append(
   paidLibraryNavigation(tab),
   info,
   content
 );

 try{
   if(tab==='collections'){
     const [data,status]=await Promise.all([
       api('/welcome-wheel/paid/collections'),
       api('/welcome-wheel/paid/status')
         .catch(()=>null)
     ]);

     if(!p.valid())return;

     renderPaidCollections(
       content,
       data,
       status?.available?status.wheel:null
     );

     wt(info,'');

   }else{
     const data=await api(
       '/welcome-wheel/paid/history'
     );

     if(!p.valid())return;

     if(!Array.isArray(data.transactions))
       throw Error('Geçersiz işlem geçmişi.');

     const filter=node('select');

     wt(filter,W('Çarka göre geçmişi filtrele'),'aria-label');

     const all=node('option',W('Tüm çarklar'));
     all.value='all';

     filter.append(all);

     const wheels=new Set(
       data.transactions.map(row=>row.wheel)
     );

     for(const wheel of wheels){
       if(!Object.hasOwn(wheelArtworkGeometry,wheel))
         throw Error('Geçersiz çark geçmişi.');

       const option=node(
         'option',
         collectionCopy(wheel,window.LidyaI18n?.welcomeCollectionName?.(wheel)??wheel.replace(/^(male|female)_/,''))
       );

       option.value=wheel;

       filter.append(option);
     }

     const results=node('div');

     content.append(filter,results);

     const render=()=>{
       if(!p.valid())return;

       renderPaidHistory(
         results,data,filter.value
       );
     };

     filter.value='all';
     filter.onchange=render;

     render();

     wt(info,'');
   }

 }catch(e){
   if(p.valid()){
     content.replaceChildren();
     wt(info,wheelErrorCopy(e.message));
   }
 }
}

async function wheelMode(){
 try{
   const data=await api('/welcome-wheel/paid/status');

   if(data.available||data.pilot_access===true)
     return 'paid';

   if(data.account_public_id&&
      readPaidPending(data.account_public_id))
     return 'paid';
 }catch(_){}

 const old=await api('/welcome-wheel/status');



 if(old.available)return 'legacy';

 try{
   const library=await api(
     '/welcome-wheel/paid/collections'
   );

   if(library.owned_count>0)return 'paid';
 }catch(_){}

 return 'off';
}

async function open(){
 const account=token();

 try{
   const mode=await wheelMode();

   if(!account||account!==token())return;

   if(mode==='paid')return openPaid();

   if(mode==='legacy')return openLegacy();

   const p=panel(W('Premium Koleksiyon Çarkı'));

   p.body.append(node(
     'p',W('Şu anda etkin bir çark yok.')
   ));

 }catch(e){
   if(account!==token())return;

   const p=panel(W('Premium Koleksiyon Çarkı'));
   p.body.append(node('p',wheelErrorCopy(e.message)));
 }
}

function mount(parent){
 const account=token();

 wheelMode().then(mode=>{
   if(mode==='off'||!parent.isConnected||
      account!==token()||
      parent.querySelector('[data-welcome-wheel]'))
     return;

   const b=button(
     mode==='paid'
       ?W('✦ Premium Koleksiyon Çarkı')
       :W('✦ Haftanın ücretsiz Hoş Geldin Çarkı'),
     open
   );

   b.dataset.welcomeWheel='1';

   parent.prepend(b);
 }).catch(()=>{});
}


// === V4.5.3 DA PERMANENT WHEEL MANAGEMENT ===

function paidAdminPriceRows(base){
 if(!Number.isSafeInteger(base)||
    base<1000||base>100000)
   throw Error('Başlangıç ücreti 1.000–100.000 Lidya olmalıdır.');

 return Array.from(
   {length:5},
   (_,index)=>base*2**index
 );
}

function paidAdminPricePayload(data,values){
 if(!Number.isInteger(data.revision)||
    data.revision<0)
   throw Error('Geçersiz ayar sürümü.');

 const wheels=Object.keys(wheelArtworkGeometry);

 if(Object.keys(values).length!==wheels.length)
   throw Error('10 çarkın fiyatı gerekli.');

 const prices={};

 for(const wheel of wheels){
   const value=values[wheel];

   paidAdminPriceRows(value);

   prices[wheel]=value;
 }

 return {
   revision:data.revision,
   prices
 };
}

function paidAdminPublicId(value){
 const id=String(value).trim();

 if(!/^[0-9]{10}$/.test(id))
   throw Error('10 haneli kullanıcı ID giriniz.');

 return id;
}

function renderPaidAdminAccount(parent,data){
 if(!data||
    data.read_only!==true||
    data.wallet_changed!==false||
    !Array.isArray(data.collections)||
    data.collections.length>10)
   throw Error('Kullanıcı kayıtları doğrulanamadı.');

 const seen=new Set();

 for(const c of data.collections){
   if(!Object.hasOwn(wheelArtworkGeometry,c.wheel)||
      seen.has(c.wheel)||
      !Array.isArray(c.owned_assets)||
      !Array.isArray(c.transactions)||
      c.owned_count!==c.owned_assets.length||
      c.owned_count!==c.transactions.length||
      c.owned_count>5)
     throw Error('Geçersiz koleksiyon kaydı.');

   const allowed=Object.keys(paidKinds).map(
     kind=>collectionAsset(c.wheel,kind).key
   );

   if(new Set(c.owned_assets).size!==c.owned_count||
      c.owned_assets.some(key=>!allowed.includes(key)))
     throw Error('Geçersiz sahiplik kaydı.');

   seen.add(c.wheel);
 }

 const summary=node(
   'section',undefined,'lww-paid-summary'
 );

 summary.append(
   node('h3',data.nickname||W('Kullanıcı')),
   node('p','ID: '+data.public_id),
   node('p',W('Hesap: {0}',data.is_active?W('Aktif'):W('Pasif'))),
   node('p',W('Cinsiyet: {0}',data.gender==='male'?W('Erkek'):data.gender==='female'?W('Kadın'):W('Belirtilmemiş'))),
   node('strong',W('Kalıcı ödül: {0}',data.owned_count)),
   node('p',W('Tamamlanan koleksiyon: {0}',data.completed_collections)),
   node('strong',W('Toplam harcama: {0}',lidya(data.total_spent))),
   node('p',W('Salt okunur kayıt. Bakiye veya ödül değiştirilemez.'))
 );

 parent.replaceChildren(summary);

 for(const c of data.collections){
   const card=paidCollectionCard(c,null);

   if(c.compatible===false){
     card.prepend(node(
       'p',W('Önceki cinsiyete ait arşivlenmiş koleksiyon')
     ));
   }

   const history=node('details');

   history.append(node(
     'summary',W('İşlem kayıtları ({0})',c.transactions.length)
   ));

   if(!c.transactions.length){
     history.append(node('p',W('Henüz dönüş yapılmadı.')));
   }

   for(const record of c.transactions){
     if(record.wheel!==c.wheel)
       throw Error('Çark işlem kaydı uyuşmuyor.');

     history.append(
       paidHistoryCard(record)
     );
   }

   card.append(history);

   parent.append(card);
 }
}

function paidAdminTools(p,legacyData){
 const section=node(
   'section',undefined,'lww-paid-summary'
 );

 section.append(
   node('h3',W('Kalıcı Premium Çark Yönetimi')),
   node('p',W('Fiyatlandırma ve hesap bazlı koleksiyon kayıtları'))
 );

 // === Independent price administration ===

 const priceBox=node('details');

 priceBox.append(node(
   'summary',W('10 çarkın başlangıç fiyatları')
 ));

 const priceInfo=node('p','');
 const priceContent=node('div');

 let priceBusy=false;

 const loadPrices=button(
   W('Güncel fiyatları getir'),
   async()=>{
     if(priceBusy||!p.valid())return;

     priceBusy=true;
     loadPrices.disabled=true;

     priceContent.replaceChildren();

     wt(priceInfo,W('Yükleniyor…'));

     try{
       const data=await api(
         '/admin/welcome-wheel/paid/prices'
       );

       if(!p.valid())return;

       renderPrices(data);

       wt(priceInfo,'');

     }catch(e){
       if(p.valid())wt(priceInfo,wheelErrorCopy(e.message));
     }finally{
       priceBusy=false;
       loadPrices.disabled=false;
     }
   }
 );

 function renderPrices(data){
   const inputs={};
   const values={};

   for(const wheel of Object.keys(wheelArtworkGeometry)){
     values[wheel]=data.prices[wheel];
   }

   paidAdminPricePayload(data,values);

   priceContent.replaceChildren();

   for(const wheel of Object.keys(wheelArtworkGeometry)){
     const card=node(
       'section',undefined,'lww-library-card'
     );

     card.append(node(
       'h3',data.names[wheel]||wheel
     ));

     const label=node('label',W('Başlangıç ücreti'));

     const input=node('input');

     input.type='number';
     input.min='1000';
     input.max='100000';
     input.step='1';
     input.value=String(values[wheel]);

     wt(input,W('{0} başlangıç ücreti',wheel),'aria-label');

     inputs[wheel]=input;

     appendWheelControl(label,input);

     const preview=node('div');

     const render=()=>{
       preview.replaceChildren();

       try{
         const amounts=paidAdminPriceRows(
           Number(input.value)
         );

         amounts.forEach((amount,index)=>{
           preview.append(node(
             'p',W('{0}. dönüş: {1}',index+1,lidya(amount))
           ));
         });

         preview.append(node(
           'strong',W('Tam koleksiyon: {0}',lidya(amounts.reduce((a,b)=>a+b,0)))
         ));

       }catch(e){
         preview.append(node('p',wheelErrorCopy(e.message)));
       }
     };

     input.oninput=render;

     render();

     card.append(label,preview);

     priceContent.append(card);
   }

   const confirm=node('input');
   confirm.type='checkbox';

   const confirmLabel=node(
     'label',W('Yeni başlangıç ücretlerini onaylıyorum')
   );

   appendWheelControl(confirmLabel,confirm);

   const save=button(
     W('10 çarkın fiyatlarını kaydet'),
     async()=>{
       if(!p.valid()||priceBusy||!confirm.checked)
         return;

       priceBusy=true;
       save.disabled=true;
       loadPrices.disabled=true;

       try{
         const current=Object.fromEntries(
           Object.entries(inputs).map(([key,input])=>[
             key,Number(input.value)
           ])
         );

         const payload=paidAdminPricePayload(
           data,current
         );

         const result=await api(
           '/admin/welcome-wheel/paid/prices',
           'PUT',
           payload
         );

         if(!p.valid())return;

         // Keep the other admin settings form's revision
         // synchronized only if it was current beforehand.
         if(legacyData.revision===payload.revision)
           legacyData.revision=result.revision;

         renderPrices(result);

         wt(priceInfo,W('Fiyatlar kaydedildi. Mevcut koleksiyon ilerlemeleri korunuyor.'));

       }catch(e){
         if(p.valid())wt(priceInfo,wheelErrorCopy(e.message));
       }finally{
         priceBusy=false;
         loadPrices.disabled=false;
         save.disabled=!confirm.checked;
       }
     }
   );

   save.disabled=true;

   confirm.onchange=()=>{
     save.disabled=priceBusy||!confirm.checked;
   };

   priceContent.append(
     node('p',W('Yeni fiyatlar yalnızca ilgili çarka henüz başlamamış kullanıcıları etkiler.')),
     confirmLabel,
     save
   );
 }

 priceBox.append(
   loadPrices,priceInfo,priceContent
 );

 // === Account history inspection ===

 const accountBox=node('details');

 accountBox.append(
   node('summary',W('Kullanıcı ID sorgulaması'))
 );

 const id=node('input');

 id.type='text';
 id.inputMode='numeric';
 id.maxLength=10;
 wt(id,W('10 haneli kullanıcı ID'),'placeholder');

 wt(id,W('Kullanıcı ID'),'aria-label');

 const accountInfo=node('p','');
 const results=node('div');

 accountInfo.setAttribute(
   'aria-live','polite'
 );

 let lookupBusy=false;

 const lookup=button(
   W('Kullanıcı kayıtlarını getir'),
   async()=>{
     if(lookupBusy||!p.valid())return;

     results.replaceChildren();

     try{
       const publicId=paidAdminPublicId(
         id.value
       );

       lookupBusy=true;
       lookup.disabled=true;

       wt(accountInfo,W('Sorgulanıyor…'));

       const data=await api(
         '/admin/welcome-wheel/paid/account?public_id='+
         encodeURIComponent(publicId)
       );

       if(!p.valid())return;

       if(String(data.public_id)!==publicId)
         throw Error('Kullanıcı ID uyuşmuyor.');

       renderPaidAdminAccount(
         results,data
       );

       wt(accountInfo,'');

     }catch(e){
       if(p.valid()){
         results.replaceChildren();
         wt(accountInfo,wheelErrorCopy(e.message));
       }
     }finally{
       lookupBusy=false;
       lookup.disabled=false;
     }
   }
 );

 id.addEventListener('keydown',event=>{
   if(event.key==='Enter'){
     event.preventDefault();
     lookup.click();
   }
 });

 accountBox.append(
   id,lookup,accountInfo,results
 );

 section.append(priceBox,accountBox);

 return section;
}

async function admin(){const p=panel(W('DA · Hoş Geldin Çark Yönetimi')),info=node('p',W('Yükleniyor…'));p.body.append(info);try{const d=await api('/admin/welcome-wheel');if(!p.valid())return;const s=d.settings;wt(info,d.enabled?W('Altyapı etkin · mevcut mod: {0} · Premium: {1}',s.mode,s.premium_rewards?W('Açık'):W('Kapalı')):W('Altyapı kapalı (Railway kilidi)'));function field(label,input){const l=node('label',label);appendWheelControl(l,input);p.body.append(l);return input}function select(opts,value){const el=node('select');for(const [v,n] of opts){const o=node('option',n);o.value=v;el.append(o)}el.value=value;return el}const mode=field(W('Çalışma modu'),select([['off',W('Kapalı')],['manual',W('Manuel')],['auto',W('Otomatik')]],s.mode)),anchor=node('input');anchor.type='date';anchor.value=s.anchor_monday||d.current.week_id;field(W('Başlangıç pazartesisi'),anchor);const order=node('input');order.value=s.order.map(n=>n+1).join(',');field(W('Haftalık sıra (1–5)'),order);const pick=g=>select([['',W('Kapalı')],...Object.entries(d.names).filter(([k])=>k.startsWith(g+'_'))],s['manual_'+g]||'');const m=field(W('Erkek çarkı'),pick('male')),f=field(W('Kadın çarkı'),pick('female'));const premiumRewards=node('input');

premiumRewards.type='checkbox';
premiumRewards.checked=s.premium_rewards===true;
wt(premiumRewards,W('Premium ödül sistemini etkinleştir'),'aria-label');

field(
  W('Premium ödül sistemini etkinleştir'),
  premiumRewards
);

p.body.append(node(
  'p',
  W('Kapalı: Eski ödül sistemi. Açık: Her çark kendi premium koleksiyonunu dağıtır. Kazanılmış ödüller korunur.')
));

const weights={};const details=node('details');details.append(node('summary',W('10 çarkın ödül ağırlıkları')));for(const [k,n] of Object.entries(d.names)){const l=node('label',n),inp=node('input');inp.value=(s.weights[k]||d.default_weights).join(',');l.append(inp);details.append(l);weights[k]=inp}p.body.append(
      details,
      adminPreviews(d),
      adminPreviews({...d,paid_preview:true},true,p),
      paidAdminTools(p,d)
    );const feedback=node('p','','lww-result');const save=button(W('Ayarları kaydet'),async()=>{if(!p.valid()||save.disabled)return;save.disabled=true;try{const data={revision:d.revision,mode:mode.value,premium_rewards:premiumRewards.checked,anchor_monday:anchor.value||null,order:order.value.split(',').map(x=>Number(x.trim())-1),manual_male:m.value||null,manual_female:f.value||null,weights:Object.fromEntries(Object.entries(weights).map(([k,v])=>[k,v.value.split(',').map(x=>Number(x.trim()))]))};await api('/admin/welcome-wheel','PUT',data);if(p.valid())wt(feedback,W('Kaydedildi. Yeni ayarları görmek için paneli yeniden aç.'));}catch(e){if(p.valid()){wt(feedback,wheelErrorCopy(e.message));save.disabled=false}}});p.body.append(save,feedback,node('h3',W('Son ödüller')));for(const a of d.recent)p.body.append(node('p',a.local_day+' · '+a.public_id+' · '+a.name));}catch(e){if(p.valid())wt(info,wheelErrorCopy(e.message));}}
const style=node('style');style.textContent=`.lww-overlay{position:fixed;inset:0;z-index:2147483500;background:rgba(22,15,10,.75);display:grid;place-items:center;padding:12px;box-sizing:border-box}.lww-panel{box-sizing:border-box;width:min(100%,480px);max-height:94dvh;overflow:auto;padding:18px;border-radius:20px;background:var(--ui-raised,#f7efdd);color:var(--ui-ink,#392719);border:1px solid #bd9452;box-shadow:0 10px 45px #0006}.lww-panel svg{display:block;width:min(100%,400px);margin:0 auto}.lww-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.lww-panel h2{font-size:18px;margin:0}.lww-head button,.lww-btn{border:1px solid #ac8245;border-radius:12px;background:#815529;color:#fff8e8;padding:10px 14px;font:inherit;font-weight:700;cursor:pointer}.lww-btn{width:100%;margin:8px 0}.lww-btn:disabled{opacity:.5;cursor:default}.lww-panel p,.lww-panel label{font-size:14px;line-height:1.5}.lww-panel label{display:grid;gap:5px;margin:12px 0}.lww-panel input,.lww-panel select{background:var(--ui-raised,#fff8e8);color:inherit;border:1px solid #b58c56;border-radius:9px;padding:8px;font:inherit;min-width:0}.lww-result{font-weight:700}


.lww-library-nav{
 display:grid;
 grid-template-columns:repeat(3,minmax(0,1fr));
 gap:5px;
 margin:12px 0
}
.lww-library-nav button{
 padding:10px 4px;
 font-size:12px;
 overflow-wrap:anywhere
}
.lww-library-nav button[aria-current=page]{
 background:#bd9452;
 color:#24180c;
 opacity:1
}
.lww-library-card{
 display:grid;
 gap:7px;
 padding:14px;
 margin:12px 0;
 border:1px solid #bd9452;
 border-radius:16px;
 overflow-wrap:anywhere
}
.lww-library-card h3,.lww-library-card p{
 margin:0
}
.lww-library-head{
 display:grid;
 grid-template-columns:85px minmax(0,1fr);
 align-items:center;
 gap:12px
}
.lww-library-head img{
 width:85px;
 height:105px;
 object-fit:contain
}
.lww-library-head progress{
 width:100%;
 accent-color:#bd9452
}
.lww-library-grid{
 display:grid;
 grid-template-columns:repeat(2,minmax(0,1fr));
 gap:8px;
 margin-top:12px
}
.lww-library-asset{
 display:grid;
 justify-items:center;
 gap:6px;
 text-align:center;
 border:1px solid #b58c5666;
 padding:8px;
 border-radius:12px;
 font-size:12px
}
.lww-library-asset img{
 width:100%;
 height:95px;
 object-fit:contain
}
.lww-library-asset[data-owned=false] img{
 opacity:.45;
 filter:grayscale(.65)
}
.lww-library-asset[data-owned=true]{
 border-color:#bd9452;
 box-shadow:inset 0 0 14px #bd945222
}
.lww-paid-summary{
 display:grid;
 gap:7px;
 border:1px solid #bd9452;
 border-radius:16px;
 padding:14px;
 margin:12px 0
}
.lww-paid-summary h3,.lww-paid-summary p{
 margin:0
}
.lww-paid-summary progress{
 width:100%;
 height:12px;
 accent-color:#bd9452
}
.lww-paid-prize{
 display:flex;
 align-items:center;
 gap:10px;
 padding:8px 0;
 border-bottom:1px solid #bd945244
}
.lww-paid-prize img{
 width:52px;
 height:52px;
 object-fit:contain
}
.lww-reward-card{
 display:grid;
 justify-items:center;
 gap:8px;
 padding:18px 12px;
 margin:12px 0;
 border:1px solid #e6bc6d;
 border-radius:16px;
 background:radial-gradient(ellipse at top,#6d4528,#21150f);
 color:#fff1d2;
 text-align:center;
 box-shadow:inset 0 0 20px #e7bb6920
}
.lww-reward-card h3{margin:0;color:#ffe1a0}
.lww-reward-card img{
 display:block;
 width:min(100%,220px);
 height:180px;
 object-fit:contain
}
.lww-reward-card p{margin:0;color:#f4dfbd}
.lww-reward-card strong{overflow-wrap:anywhere}.lww-panel details{border:1px solid #b58c56;border-radius:10px;padding:10px} @media(prefers-reduced-motion:reduce){.lww-panel svg g{transition:none!important}}
/* V4.12: Fullscreen paid wheel only. */

.lww-paid-overlay{
 padding:0!important;
 background:var(--ui-raised,#f7efdd)!important;
}

.lww-panel.lww-paid-fullscreen{
 width:100%!important;
 max-width:540px!important;
 height:100dvh!important;
 max-height:100dvh!important;
 padding:calc(8px + env(safe-area-inset-top,0px))
  12px calc(8px + env(safe-area-inset-bottom,0px))!important;
 border:0!important;
 border-radius:0!important;
 display:flex!important;
 flex-direction:column!important;
 gap:5px!important;
 overflow:hidden!important;
 box-shadow:none!important;
}

.lww-paid-fullscreen .lww-head{
 flex:none;
 min-height:40px;
}

.lww-paid-fullscreen .lww-head h2{
 font-size:16px!important;
}

.lww-paid-fullscreen .lww-head button{
 min-width:40px;
 min-height:40px;
 padding:5px!important;
}

.lww-paid-fullscreen .lww-library-nav{
 flex:none;
 margin:0!important;
 gap:4px!important;
}

.lww-paid-fullscreen .lww-library-nav button{
 margin:0!important;
 min-height:40px;
 padding:6px 3px!important;
 font-size:11px!important;
}

.lww-paid-toolbar{
 display:flex;
 align-items:center;
 justify-content:space-between;
 gap:6px;
 flex:none;
}

.lww-paid-toolbar p{
 margin:0!important;
 font-size:11px!important;
}

.lww-paid-toolbar .lww-btn{
 width:auto!important;
 margin:0!important;
 padding:5px 8px!important;
 font-size:11px!important;
 min-height:32px;
 flex-shrink:0;
}

.lww-paid-content{
 display:flex;
 flex-direction:column;
 flex:1 1 0;
 min-height:0;
 gap:5px;
 overflow:auto;
 overscroll-behavior:contain;
}

.lww-paid-fullscreen .lww-paid-summary{
 display:grid!important;
 grid-template-columns:repeat(2,minmax(0,1fr));
 align-items:center;
 gap:3px 8px!important;
 padding:8px!important;
 margin:0!important;
 flex:none;
}

.lww-paid-fullscreen .lww-paid-summary h3{
 font-size:15px!important;
 line-height:1.25!important;
}

.lww-paid-fullscreen .lww-paid-summary p,
.lww-paid-fullscreen .lww-paid-summary strong{
 font-size:11px!important;
 line-height:1.3!important;
 overflow-wrap:anywhere;
}

.lww-paid-fullscreen .lww-paid-summary progress{
 grid-column:1/-1;
 height:6px!important;
 margin:2px 0!important;
}

.lww-paid-stage{
 position:relative;
 flex:0 0 auto;
 width:100%;
 max-width:480px;
 aspect-ratio:4 / 5;
 height:auto;
 min-height:0;
 align-self:center;
 margin-inline:auto;
 overflow:hidden;
 border-radius:10px;
}

.lww-paid-fullscreen .lww-paid-stage>svg{
 position:absolute!important;
 inset:0!important;
 width:100%!important;
 height:100%!important;
 max-width:100%!important;
 max-height:100%!important;
 margin:0!important;
 overflow:hidden!important;
}

.lww-paid-fullscreen .lww-paid-odds{
 padding:7px 9px!important;
 font-size:12px!important;
 flex:none;
}

.lww-paid-fullscreen .lww-paid-odds[open]{
 max-height:110px;
 overflow:auto;
}

.lww-paid-actions{
 flex:none;
 display:grid;
 gap:4px;
}

.lww-paid-actions:empty,
.lww-paid-confirmation:empty,
.lww-paid-receipt:empty,
.lww-paid-fullscreen .lww-result:empty{
 display:none!important;
}

.lww-paid-actions .lww-btn{
 margin:0!important;
 min-height:42px;
 padding:8px!important;
 font-size:13px!important;
}

.lww-paid-actions button[hidden]{
 display:none!important;
}

.lww-paid-actions p{
 margin:2px 0!important;
 font-size:11px!important;
}

.lww-paid-confirmation{
 display:grid;
 grid-template-columns:2fr 1fr;
 gap:5px;
}

.lww-paid-confirmation>p{
 grid-column:1/-1;
}

.lww-paid-fullscreen .lww-result{
 flex:none;
 font-size:11px!important;
 margin:0!important;
 line-height:1.3!important;
 max-height:48px;
 overflow:auto;
}

.lww-paid-fullscreen .lww-reward-card{
 display:grid!important;
 grid-template-columns:48px minmax(0,1fr);
 text-align:left;
 gap:3px 8px!important;
 margin:0!important;
 padding:6px!important;
 justify-items:start;
}

.lww-paid-fullscreen .lww-reward-card img{
 grid-column:1;
 grid-row:1/5;
 width:48px!important;
 height:48px!important;
 object-fit:contain;
 align-self:center;
}

.lww-paid-fullscreen .lww-reward-card h3,
.lww-paid-fullscreen .lww-reward-card strong,
.lww-paid-fullscreen .lww-reward-card p{
 grid-column:2;
 font-size:11px!important;
 line-height:1.2!important;
}

.lww-paid-receipt{
 flex:none;
 max-height:104px;
 overflow:auto;
}

@media(max-height:650px){
 .lww-paid-fullscreen{gap:3px!important}
 .lww-paid-stage{min-height:0}
 .lww-paid-fullscreen .lww-paid-summary{
   padding:5px!important;
 }
}

`;document.head.append(style);
for(const ev of ['erischat:auth','erischat:auth-state','erischat:auth-state-changed','storage'])window.addEventListener(ev,()=>{if(active&&token()!==activeAccount){removeWheelPanel(active);active=null}});document.addEventListener('visibilitychange',()=>{
 if(document.hidden)active?._wheelAudio?.stop();
});
// V4.11: independent home entry; server remains authoritative.
function homeWheelVisibility(button,getAccount,readMode){
 let account=null, sequence=0, flight=null;
 return function refresh(){
   const next=getAccount();
   if(next!==account){
     account=next; sequence++; flight=null; button.hidden=true;
   }
   if(!next){button.hidden=true;return Promise.resolve();}
   if(flight)return flight;
   const ticket=++sequence;
   flight=Promise.resolve().then(()=>readMode()).then(mode=>{
     if(ticket!==sequence||next!==getAccount())return;
     button.hidden=mode!=='paid'&&mode!=='legacy';
   }).catch(()=>{
     if(ticket===sequence&&next===getAccount())button.hidden=true;
   }).finally(()=>{if(ticket===sequence)flight=null;});
   return flight;
 };
}
function setupHomeWheel(){
 const button=document.getElementById('lidyaHomeWheel');
 if(!button)return;
 const refresh=homeWheelVisibility(button,token,wheelMode);
 button.addEventListener('click',()=>{if(!button.hidden&&token())open();});
 for(const event of ['erischat:auth','erischat:auth-state','erischat:auth-ready','erischat:auth-state-changed','storage','focus'])
   window.addEventListener(event,refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
 setInterval(()=>{if(!document.hidden)refresh();},30000);
 refresh();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setupHomeWheel,{once:true});
else setupHomeWheel();

window.LidyaWelcomeWheel={mount,open,admin};})();
