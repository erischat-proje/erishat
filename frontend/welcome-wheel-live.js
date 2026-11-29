(()=>{'use strict';
const api=(path,method='GET',data)=>window.ErisPlatform.api(path,{method,cache:'no-store',...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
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
 const b=button('Ses: Kapalı',()=>{
   const on=sound.toggle();

   b.textContent=on?'Ses: Açık':'Ses: Kapalı';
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
   'h3',demo?'Deneme ödülü':'Kazanılan ödül'
 ));

 if(slot){
   const img=node('img');
   img.src='./'+slot.preview_asset;
   img.alt=slot.name;
   img.loading='lazy';
   card.append(img);
 }

 card.append(node('strong',String(
   award.name||slot?.name||'Ödül'
 )));

 if(demo){
   card.append(
     node('p','Önizleme · Envantere eklenmez.'),
     node('p',slot?slot.duration_days+' gün':'')
   );
 }else{
   const expiry=new Date(award.expires_at);

   if(Number.isFinite(expiry.getTime())){
     card.append(node(
       'p','Geçerlilik: '+expiry.toLocaleString('tr-TR')
     ));
   }

   card.append(node(
     'p','Ödülünü görünüm koleksiyonundan yönetebilirsin.'
   ));
 }

 return card;
}

function removeWheelPanel(root){
 root?._wheelAudio?.stop();
 root?.remove();
}

function panel(title){removeWheelPanel(active);const account=token(),root=node('div',undefined,'lww-overlay'),body=node('section',undefined,'lww-panel'),head=node('header',undefined,'lww-head'),close=node('button','×');close.type='button';close.setAttribute('aria-label','Kapat');const prior=document.activeElement;const dismiss=()=>{removeWheelPanel(root);if(active===root)active=null;if(prior?.isConnected)prior.focus()};close.onclick=dismiss;head.append(node('h2',title),close);body.append(head);root.append(body);root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',title);root.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();dismiss()}});document.body.append(root);active=root;activeAccount=account;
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
   !Number.isInteger(s.duration_days)||
   s.duration_days<1||
   typeof s.preview_asset!=='string'||
   !validAsset(s)
 ))throw Error('Çark ödülleri doğrulanamadı.');

 function shape(tag,attrs={},parent=svg){const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));parent.append(e);return e}
 const circle=(x,y,r,fill,stroke,sw,parent)=>shape('circle',{cx:x,cy:y,r,fill,...(stroke?{stroke,'stroke-width':sw}: {})},parent);
 const path=(d,fill,stroke,sw,parent,extra={})=>shape('path',{d,fill,...(stroke?{stroke,'stroke-width':sw,'stroke-linecap':'round','stroke-linejoin':'round'}:{}),...extra},parent);
 const text=(x,y,s,size,fill,parent,extra={})=>{const e=shape('text',{x,y,'text-anchor':'middle','font-family':'system-ui, sans-serif','font-size':size,'font-weight':700,fill,...extra},parent);e.textContent=s;return e};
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
 );svg.setAttribute('role','img');svg.setAttribute('aria-label',data.name+' · sekiz ödüllü çark');svg.setAttribute('data-wheel-theme',data.theme);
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
 // Eight equal graphic segments. Real probabilities are displayed separately.
 const group=shape('g',{'data-layer':'rotor'}),sectors=[];
 group.style.transformBox='view-box';group.style.transformOrigin=`${C}px ${Y}px`;group.style.transform='rotate(0deg)';
 for(let i=0;i<8;i++){
  const a=i*45-112.5,b=a+45,[x1,y1]=at(153,a),[x2,y2]=at(153,b),[x,y]=at(107,i*45-90),s=slots[i];
  const seg=shape('g',{'data-slot':i,'data-reward-type':s.type});group.append(seg);
  const sector=path(`M${C} ${Y} L${x1} ${y1} A153 153 0 0 1 ${x2} ${y2} Z`,i%2?dim:bright,t.rim[1],1.6,seg);sectors.push(sector);
  const title=shape('title',{},seg);title.textContent=`${s.name} · ${s.duration_days} gün · %${(Number(s.probability)*100).toFixed(2)}`;
  circle(x,y-8,25,'#181319',t.rim[1],1,seg);
  shape('image',{x:x-22,y:y-30,width:44,height:44,href:'./'+s.preview_asset,preserveAspectRatio:'xMidYMid meet'},seg);
  text(x,y+25,slotLabels[s.type],11,'#fff8e9',seg,{'paint-order':'stroke','stroke':'#1d1416','stroke-width':2});
  text(x,y+38,s.duration_days+' gün',10,t.rim[0],seg,{'paint-order':'stroke','stroke':'#1d1416','stroke-width':2});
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
  const current=++epoch, duration=animate&&!reduced()?2400:0;
  sectors.forEach(s=>{s.setAttribute('stroke',t.rim[1]);s.setAttribute('stroke-width','1.6')});
  group.style.transition=duration?`transform ${duration}ms cubic-bezier(.13,.76,.16,1)`:'none';
  angle=(duration
    ?2160+(art?Math.ceil(angle/360)*360:0)
    :0)-slot*45;

  group.style.transform=`rotate(${angle}deg)`;
  return new Promise(resolve=>{const done=()=>{if(current===epoch){sectors[slot].setAttribute('stroke',t.rim[0]);sectors[slot].setAttribute('stroke-width','4');svg.setAttribute('data-winning-slot',slot)}resolve()};if(duration)setTimeout(done,duration+40);else done()});
 }
 return {svg,group,spin};
}

function adminPreviews(data,premium=false,p=null){
 const box=node('details');
 box.setAttribute('data-wheel-preview','1');
 box.append(node('summary',premium
 ? 'Yeni 10 Premium Çark · Taslak Önizleme'
 : 'Mevcut Çark Önizlemeleri'));

 const catalog=premium
 ? (data.premium_previews||{})
 : (data.previews||{});
 const entries=Object.entries(catalog);

 if(!entries.length){
   box.append(node('p','Önizleme bulunamadı.'));
   return box;
 }

 const selector=node('select');
 selector.setAttribute('aria-label','Çark seçiniz');
 selector.style.width='100%';
 selector.style.margin='12px 0';

 for(const [key,item] of entries){
   const option=node('option',item.name);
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
     content.append(
       node('h3',item.name),
       artwork,
       node('p','8 ödül bölmesi'),
       node('p','Salt okunur önizleme. Ödül verilmez.'),
       node('h3',premium
       ? 'Planlanan ödüller ve olasılıklar'
       : 'Kayıtlı ödüller ve olasılıklar')
     );

     if(premium){
       let demoSlot=0;
       const demoResult=node('div');
       demoResult.setAttribute('aria-live','polite');

       const demo=button(
         'Deneme dönüşü · Ödül verilmez',
         async()=>{
           if(demo.disabled||!p?.valid())return;

           demo.disabled=true;
           demoResult.replaceChildren();
           p.audio.prime();

           try{
             if(!window.matchMedia?.(
               '(prefers-reduced-motion: reduce)'
             ).matches)p.audio.play('spin');

             const slot=item.slots[demoSlot];

             await visual.spin(demoSlot);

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

             demoSlot=(demoSlot+1)%8;
           }finally{
             demo.disabled=false;
           }
         }
       );

       content.append(demo,demoResult);
     }

     for(const slot of item.slots){
       const line=node('div');
       line.style.display='flex';
       line.style.alignItems='center';
       line.style.gap='10px';
       line.style.padding='8px 0';
       line.style.borderBottom='1px solid #b58c5640';

       const image=node('img');
       image.src='./'+slot.preview_asset;
       image.alt=slot.name;
       image.width=52;
       image.height=52;
       image.loading='lazy';

       line.append(image,node('p',
         (slot.slot+1)+'. '+slot.name+
         ' · '+slot.duration_days+' gün'+
         ' · %'+(slot.probability*100).toFixed(2)
       ));

       content.append(line);
     }
   }catch(error){
     content.append(node('p',error.message));
   }
 }

 selector.value=entries[0][0];
 selector.onchange=render;
 render();

 return box;
}

async function open(){
 const p=panel('Hoş Geldin Çarkı');
 const status=node('p','Yükleniyor…');

 p.body.append(status);

 try{
   const d=await api('/welcome-wheel/status');

   if(!p.valid())return;

   if(!d.available){
     status.textContent='Şu anda etkin bir çark yok.';
     return;
   }

   status.textContent=d.name+' · Haftalık koleksiyon';

   const w=wheel(d);
   const remaining=node(
     'p','Günlük ücretsiz hak: '+d.remaining+'/1'
   );

   p.body.append(
     w.svg,remaining,wheelSoundButton(p.audio)
   );

   const odds=node('details');

   odds.append(
     node('summary','Ödüller ve olasılıklar'),
     node('p','Dilimler görsel olarak eşit; gerçek kazanma olasılıkları aşağıdadır.')
   );

   for(const slot of d.slots){
     odds.append(node(
       'p',slot.name+' · '+slot.duration_days+
       ' gün · %'+(slot.probability*100).toFixed(2)
     ));
   }

   p.body.append(odds);

   const result=node('p','','lww-result');
   const reward=node('div');

   result.setAttribute('aria-live','polite');

   if(d.last_award){
     result.textContent='Bugünkü ödül: '+d.last_award.name;

     if(matchingAwardSlot(d,d.last_award))
       w.spin(d.last_award.slot,false);

     reward.replaceChildren(
       rewardCard(d,d.last_award)
     );
   }

   const spin=button('Ücretsiz çevir',async()=>{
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
           result.textContent='Çark dönüyor…';

           if(!window.matchMedia?.(
             '(prefers-reduced-motion: reduce)'
           ).matches)p.audio.play('spin');
         }

         await w.spin(a.slot,!r.already_used);

         if(!p.valid())return;
       }

       remaining.textContent='Günlük ücretsiz hak: 0/1';

       result.textContent=
         (r.already_used?'Bugünkü ödül: ':'Kazandın: ')+
         a.name;

       reward.replaceChildren(rewardCard(d,a));

       if(!r.already_used)p.audio.play('win');

       spin.textContent='Bugünkü hak kullanıldı';

     }catch(e){
       p.audio.stop();

       if(p.valid()){
         result.textContent=e.message;
         spin.textContent='Yeniden açıp kontrol et';
       }
     }
   });

   spin.disabled=!d.remaining;

   p.body.append(
     spin,result,reward,
     node('p','Ücretsizdir. Lidya harcanmaz; ödüller görünüm koleksiyonuna eklenir.')
   );

 }catch(e){
   if(p.valid())status.textContent=e.message;
 }
}
function mount(parent){const account=token();api('/welcome-wheel/status').then(d=>{if(d.available&&parent.isConnected&&account===token()&&!parent.querySelector('[data-welcome-wheel]')){const b=button('✦ Haftanın ücretsiz Hoş Geldin Çarkı',open);b.dataset.welcomeWheel='1';parent.prepend(b)}}).catch(()=>{})}
async function admin(){const p=panel('DA · Hoş Geldin Çark Yönetimi'),info=node('p','Yükleniyor…');p.body.append(info);try{const d=await api('/admin/welcome-wheel');if(!p.valid())return;const s=d.settings;info.textContent=d.enabled?'Altyapı etkin · mevcut mod: '+s.mode+
    ' · Premium: '+(s.premium_rewards?'Açık':'Kapalı'):'Altyapı kapalı (Railway kilidi)';function field(label,input){const l=node('label',label);l.append(input);p.body.append(l);return input}function select(opts,value){const el=node('select');for(const [v,n] of opts){const o=node('option',n);o.value=v;el.append(o)}el.value=value;return el}const mode=field('Çalışma modu',select([['off','Kapalı'],['manual','Manuel'],['auto','Otomatik']],s.mode)),anchor=node('input');anchor.type='date';anchor.value=s.anchor_monday||d.current.week_id;field('Başlangıç pazartesisi',anchor);const order=node('input');order.value=s.order.map(n=>n+1).join(',');field('Haftalık sıra (1–5)',order);const pick=g=>select([['','Kapalı'],...Object.entries(d.names).filter(([k])=>k.startsWith(g+'_'))],s['manual_'+g]||'');const m=field('Erkek çarkı',pick('male')),f=field('Kadın çarkı',pick('female'));const premiumRewards=node('input');

premiumRewards.type='checkbox';
premiumRewards.checked=s.premium_rewards===true;
premiumRewards.setAttribute(
  'aria-label','Premium ödül sistemini etkinleştir'
);

field(
  'Premium ödül sistemini etkinleştir',
  premiumRewards
);

p.body.append(node(
  'p',
  'Kapalı: Eski ödül sistemi. Açık: Her çark kendi premium koleksiyonunu dağıtır. Kazanılmış ödüller korunur.'
));

const weights={};const details=node('details');details.append(node('summary','10 çarkın ödül ağırlıkları'));for(const [k,n] of Object.entries(d.names)){const l=node('label',n),inp=node('input');inp.value=(s.weights[k]||d.default_weights).join(',');l.append(inp);details.append(l);weights[k]=inp}p.body.append(
      details,
      adminPreviews(d),
      adminPreviews(d,true,p)
    );const feedback=node('p','','lww-result');const save=button('Ayarları kaydet',async()=>{if(!p.valid()||save.disabled)return;save.disabled=true;try{const data={revision:d.revision,mode:mode.value,premium_rewards:premiumRewards.checked,anchor_monday:anchor.value||null,order:order.value.split(',').map(x=>Number(x.trim())-1),manual_male:m.value||null,manual_female:f.value||null,weights:Object.fromEntries(Object.entries(weights).map(([k,v])=>[k,v.value.split(',').map(x=>Number(x.trim()))]))};await api('/admin/welcome-wheel','PUT',data);if(p.valid())feedback.textContent='Kaydedildi. Yeni ayarları görmek için paneli yeniden aç.'}catch(e){if(p.valid()){feedback.textContent=e.message;save.disabled=false}}});p.body.append(save,feedback,node('h3','Son ödüller'));for(const a of d.recent)p.body.append(node('p',a.local_day+' · '+a.public_id+' · '+a.name));}catch(e){if(p.valid())info.textContent=e.message}}
const style=node('style');style.textContent=`.lww-overlay{position:fixed;inset:0;z-index:2147483500;background:rgba(22,15,10,.75);display:grid;place-items:center;padding:12px;box-sizing:border-box}.lww-panel{box-sizing:border-box;width:min(100%,480px);max-height:94dvh;overflow:auto;padding:18px;border-radius:20px;background:var(--ui-raised,#f7efdd);color:var(--ui-ink,#392719);border:1px solid #bd9452;box-shadow:0 10px 45px #0006}.lww-panel svg{display:block;width:min(100%,400px);margin:0 auto}.lww-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.lww-panel h2{font-size:18px;margin:0}.lww-head button,.lww-btn{border:1px solid #ac8245;border-radius:12px;background:#815529;color:#fff8e8;padding:10px 14px;font:inherit;font-weight:700;cursor:pointer}.lww-btn{width:100%;margin:8px 0}.lww-btn:disabled{opacity:.5;cursor:default}.lww-panel p,.lww-panel label{font-size:14px;line-height:1.5}.lww-panel label{display:grid;gap:5px;margin:12px 0}.lww-panel input,.lww-panel select{background:var(--ui-raised,#fff8e8);color:inherit;border:1px solid #b58c56;border-radius:9px;padding:8px;font:inherit;min-width:0}.lww-result{font-weight:700}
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
.lww-reward-card strong{overflow-wrap:anywhere}.lww-panel details{border:1px solid #b58c56;border-radius:10px;padding:10px} @media(prefers-reduced-motion:reduce){.lww-panel svg g{transition:none!important}}`;document.head.append(style);
for(const ev of ['erischat:auth','erischat:auth-state','erischat:auth-state-changed','storage'])window.addEventListener(ev,()=>{if(active&&token()!==activeAccount){removeWheelPanel(active);active=null}});document.addEventListener('visibilitychange',()=>{
 if(document.hidden)active?._wheelAudio?.stop();
});
window.LidyaWelcomeWheel={mount,open,admin};})();
