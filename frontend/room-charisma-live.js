(()=>{
'use strict';

const room=()=>String(
  window.ErisCurrentRoomId||
  window.currentRoomId||''
);

const uid=()=>String(
  window.ErisCurrentUserId||
  window.__erisCurrentRoomUserId||''
);

const token=()=>window.ErisPlatform
  ?.getAccessToken?.()||'';

const surface=()=>document.querySelector(
  '#erisRoomSurface.show'
);

let ctx=null;

function valid(c){
  return Boolean(c&&ctx===c&&surface()
    &&room()===c.id&&uid()===c.uid
    &&token()===c.token);
}

function score(value){
  try{
    const v=String(value??'0');
    return /^\d{1,19}$/.test(v)?BigInt(v):0n;
  }catch{
    return 0n;
  }
}

function compact(value){
  const n=score(value);

  const units=[
    [1000000000000000000n,'E'],
    [1000000000000000n,'Q'],
    [1000000000000n,'T'],
    [1000000000n,'B'],
    [1000000n,'M'],
    [1000n,'K']
  ];

  for(const [base,label] of units){
    if(n>=base){
      const whole=n/base;
      const decimal=(n%base)*10n/base;

      return String(whole)+
        (decimal?'.'+decimal:'')+label;
    }
  }

  return String(n);
}

function az(){
  return window.LidyaI18n?.language?.()==='az';
}

function timeText(seconds){
  const n=Math.max(0,Math.ceil(seconds));

  return [
    Math.floor(n/3600),
    Math.floor(n%3600/60),
    n%60
  ].map(v=>String(v).padStart(2,'0')).join(':');
}

function removeClock(){
  document.querySelectorAll(
    '#erisRoomSurface > .lrc-clock'
  ).forEach(n=>n.remove());
}

function renderClock(c){
  if(!running(c)){
    removeClock();
    return;
  }

  const root=surface();

  const anchor=root.querySelector(
    '#erisRoomContributionButton'
  );

  const gameMode=[
    'ludo-mode','okey-mode',
    'okey101-mode','uno-mode'
  ].some(name=>root.classList.contains(name));

  if(gameMode||!anchor||!anchor.getClientRects().length){
    removeClock();
    return;
  }

  const bounds=root.getBoundingClientRect();
  const a=anchor.getBoundingClientRect();

  if(!a.width||!a.height){
    removeClock();
    return;
  }

  const unlimited=c.deadline===Infinity;

  const remaining=unlimited
    ?Infinity
    :Math.max(
      0,(c.deadline-performance.now())/1000
    );

  if(!unlimited&&remaining<=0){
    removeClock();
    return;
  }

  let clock=root.querySelector('.lrc-clock');

  if(!clock){
    clock=document.createElement('span');
    clock.className='lrc-clock';
    clock.dataset.lidyaDynamic='1';

    const gem=document.createElement('span');
    gem.className='lrc-clock-gem';
    gem.textContent='◆';

    const text=document.createElement('span');
    text.className='lrc-clock-value';

    clock.append(gem,text);
    root.append(clock);
  }

  const label=unlimited
    ?'∞'
    :timeText(remaining);

  const value=clock.querySelector(
    '.lrc-clock-value'
  );

  if(value.textContent!==label){
    value.textContent=label;
  }

  clock.title=unlimited
    ?(az()?'Müddətsiz karizma':'Süresiz karizma')
    :(az()?'Qalan müddət: ':'Kalan süre: ')+label;

  clock.setAttribute('aria-label',clock.title);

  clock.classList.toggle(
    'lrc-ending',
    !unlimited&&remaining<=30
  );

  let top=a.bottom+2;

  const pk=root.querySelector('#erisRoomPKPanel');

  if(pk&&pk.getClientRects().length){
    top=Math.min(
      top,pk.getBoundingClientRect().top-14
    );
  }else{
    const seat=root.querySelector(
      '#erisLiveSeats > .eris-seat'
    );

    if(seat){
      const b=seat.getBoundingClientRect();

      if(b.height){
        top=Math.min(top,b.top-16);
      }
    }
  }

  if(top<a.bottom-12){
    removeClock();
    return;
  }

  const leftValue=(
    a.left+a.width/2-bounds.left
  )+'px';

  const topValue=(
    top-bounds.top
  )+'px';

  if(clock.style.left!==leftValue)
    clock.style.left=leftValue;

  if(clock.style.top!==topValue)
    clock.style.top=topValue;
}

function removeBadges(){
  removeClock();
  document.querySelectorAll(
    '#erisRoomSurface .lrc-badge'
  ).forEach(n=>n.remove());
}

function clear(){
  ctx=null;
  removeBadges();
}

function running(c){
  return valid(c)
    &&c.data?.enabled===true
    &&c.data?.active===true
    &&performance.now()<c.freshUntil
    &&performance.now()<c.deadline;
}

function render(){
  const c=ctx;

  if(!running(c)){
    removeBadges();
    return;
  }

  renderClock(c);

  const seats=surface().querySelectorAll(
    '#erisLiveSeats > .eris-seat'
  );

  for(const seat of seats){
    const userId=seat.dataset.userId;
    const pod=seat.querySelector('.seat-pod');

    if(!pod)continue;

    let badge=pod.querySelector('.lrc-badge');

    if(!userId||!seat.classList.contains('occupied')){
      badge?.remove();
      continue;
    }

    const value=score(
      c.data.scores?.[userId]
    ).toString();

    let label;

    if(!badge){
      badge=document.createElement('span');
      badge.className='lrc-badge';
      badge.dataset.lidyaDynamic='1';

      const gem=document.createElement('span');
      gem.className='lrc-gem';
      gem.textContent='◆';

      label=document.createElement('span');
      label.className='lrc-value';

      badge.append(gem,label);
      pod.append(badge);
    }else{
      label=badge.querySelector('.lrc-value');
    }

    const previous=badge.dataset.points;

    badge.title=(az()
      ?'Karizma xalı: '
      :'Karizma: ')+value;

    if(previous===value)continue;

    badge.dataset.points=value;
    label.textContent=compact(value);

    if(previous!==undefined
      &&score(value)>score(previous)){
      badge.classList.remove('lrc-pulse');
      void badge.offsetWidth;
      badge.classList.add('lrc-pulse');
    }
  }
}

function sync(){
  const id=room();
  const user=uid();
  const access=token();

  if(!surface()||!id||!user||!access){
    if(ctx)clear();
    return;
  }

  if(valid(ctx)){
    render();
    return;
  }

  clear();

  ctx={
    id,uid:user,token:access,
    data:null,busy:false,
    deadline:0,freshUntil:0,
    next:0
  };

  refresh();
}

function invalidate(){
  const c=ctx;

  if(!valid(c))return;
  if(performance.now()<(c.deniedUntil||0))return;

  c.next=0;

  if(c.busy||c.action){
    c.pendingRefresh=true;
    return;
  }

  refresh();
}

async function refresh(){
  const c=ctx;

  if(!valid(c)||c.busy||c.action||document.hidden)return;

  // ROOM TURBO V2.5B: scoped denial backoff.
  if(performance.now()<(c.deniedUntil||0))return;

  c.busy=true;
  const requestStarted=performance.now();
  const revision=c.revision||0;

  try{
    const data=await window.ErisPlatform.api(
      '/rooms/'+encodeURIComponent(c.id)+'/charisma'
    );

    if(!valid(c)||(c.revision||0)!==revision)return;

    if(data?.enabled&&String(data.room_id)!==c.id){
      throw new Error('wrong_room');
    }

    c.data=data;
    c.deniedUntil=0;
    c.freshUntil=performance.now()+8000;

    const remaining=
      Date.parse(data.ends_at)-
      Date.parse(data.server_time);

    c.deadline=data.ends_at===null
      ?Infinity
      :requestStarted+
        Math.max(0,remaining||0);

    c.next=performance.now()+
      (data.active?2500:6000);

    render();

  }catch(error){
    if(valid(c)&&(c.revision||0)===revision){
      c.data=null;
      c.deadline=0;
      const denied=[401,403].includes(error?.status);
      c.deniedUntil=denied
        ?performance.now()+30000:0;
      c.next=denied
        ?c.deniedUntil:performance.now()+5000;
      render();
    }
  }finally{
    c.busy=false;

    if(valid(c)&&c.pendingRefresh){
      c.pendingRefresh=false;
      c.next=0;
    }
  }
}

function managerState(){
  const c=ctx;

  if(!valid(c)
    ||c.data?.enabled!==true
    ||c.data?.can_manage!==true
    ||performance.now()>=c.freshUntil){
    return null;
  }

  return {
    ...c.data,
    remaining_seconds:c.deadline===Infinity
      ?null
      :Math.max(0,Math.ceil(
        (c.deadline-performance.now())/1000
      ))
  };
}

async function command(kind,payload){
  const c=ctx;

  if(!managerState()||c.action){
    throw new Error('charisma_forbidden');
  }

  if(!['start','stop'].includes(kind)){
    throw new Error('invalid_action');
  }

  c.action=true;
  const requestStarted=performance.now();
  c.revision=(c.revision||0)+1;

  try{
    const data=await window.ErisPlatform.api(
      '/rooms/'+encodeURIComponent(c.id)
      +'/charisma/'+kind,
      {
        method:'POST',
        body:JSON.stringify(payload)
      }
    );

    if(!valid(c))return;

    if(String(data.room_id)!==c.id){
      throw new Error('wrong_room');
    }

    c.data=data;
    c.freshUntil=performance.now()+8000;

    c.deadline=data.ends_at===null
      ?Infinity
      :requestStarted+Math.max(
        0,Date.parse(data.ends_at)
        -Date.parse(data.server_time)||0
      );

    render();
    return data;

  }finally{
    c.action=false;
    c.next=0;
  }
}

window.LidyaRoomCharisma={
  sync,
  refresh,
  render,
  compact,
  managerState,
  command,
  invalidate
};

window.addEventListener(
  'erischat:room-opened',sync
);

window.addEventListener(
  'erischat:room-state-updated',sync
);

window.addEventListener(
  'erischat:room-closing',clear
);

window.addEventListener(
  'erischat:room-closed',clear
);

window.addEventListener(
  'erischat:auth',()=>{
    clear();
    sync();
  }
);

window.addEventListener(
  'lidyachat:charisma-changed',invalidate
);

window.addEventListener(
  'erischat:room-state-updated',()=>{
    // Ordinary room refreshes must not bypass cadence.
    if(valid(ctx)&&performance.now()>=ctx.next)
      refresh();
  }
);

document.addEventListener(
  'visibilitychange',()=>{
    if(!document.hidden){
      sync();
      refresh();
    }
  }
);

setInterval(()=>{
  if(document.hidden)return;
  if(!valid(ctx)){
    sync();
    return;
  }

  render();

  if(performance.now()>=ctx.next){
    refresh();
  }
},500);

sync();

})();
