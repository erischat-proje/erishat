(()=>{
'use strict';

const core=()=>window.LidyaRoomVersus;
const board=()=>window.LidyaRoomVersusBoard;

let panel=null;
let root=null;
let session=null;
let key='';
let timer=null;

function stopTimer(){
  if(timer!==null){
    clearTimeout(timer);
    timer=null;
  }
}

function clear(){
  stopTimer();
  panel?.remove();
  root?.classList.remove('lrv-live-active');

  panel=root=session=null;
  key='';
}

function compact(s){
  const css=getComputedStyle(s);

  const header=parseFloat(
    css.getPropertyValue('--fit-header')
  );

  const chat=parseFloat(
    css.getPropertyValue('--fit-chat')
  );

  const game=[
    'ludo-mode','okey-mode',
    'okey101-mode','uno-mode'
  ].some(x=>s.classList.contains(x));

  return game
    ||s.classList.contains('lpk-active')
    ||!s.classList.contains('room-layout-v6')
    ||!Number.isFinite(header)
    ||!Number.isFinite(chat)
    ||s.clientHeight-header-chat-58<200;
}

function time(n){
  return String(
    Math.floor(n/60)
  ).padStart(2,'0')
  +':'+String(n%60).padStart(2,'0');
}

function team(name,score,side){
  const {el,fmt}=board();

  const team=el(
    'div','lrv-live-team lrv-live-'+side
  );

  const total=el(
    'strong','lrv-live-score',fmt(score)
  );

  total.title=fmt(score);

  team.append(
    el('b','lrv-live-name',name),
    total
  );

  return team;
}

function paint(b,small){
  const {el,t}=board();

  const left=b.left_name
    ||t('Oda A','Otaq A');

  const right=b.right_name
    ||t('Oda B','Otaq B');

  const center=el('div','lrv-live-center');

  center.append(
    el('small','',
      t('Odalar Arası PK','Otaqlar Arası PK')
    ),
    el('strong','lrv-live-clock','--:--')
  );

  const grid=el('div','lrv-live-grid');

  grid.append(
    team(left,b.left_score,'left'),
    center,
    team(right,b.right_score,'right')
  );

  const track=el('div','lrv-live-track');
  const bar=el('i');

  bar.style.width=core().percent(
    b.left_score,b.right_score
  )+'%';

  track.append(bar);

  panel.replaceChildren(grid,track);

  panel.classList.toggle(
    'lrv-live-compact',small
  );

  panel.setAttribute('aria-label',
    t('Odalar arası PK detayları',
      'Otaqlar arası PK detalları')
  );
}

function tick(){
  stopTimer();

  if(document.hidden){
    clear();
    return;
  }

  const api=core();
  const c=api?.session();
  const data=api?.snapshot();
  const b=data?.battle;

  const s=document.querySelector(
    '#erisRoomSurface.show'
  );

  if(!s||!c||!api.valid(c)
    ||!data?.enabled
    ||b?.status!=='running'){
    clear();
    return;
  }

  if(b.left_room_id!==c.id
    &&b.right_room_id!==c.id){
    clear();
    return;
  }

  const starts=Date.parse(b.starts_at);
  const ends=Date.parse(b.ends_at);

  if(!Number.isFinite(starts)
    ||!Number.isFinite(ends)
    ||ends<=starts){
    clear();
    return;
  }

  if(root!==s||session!==c){
    clear();
    root=s;
    session=c;
  }

  const small=compact(s);

  const actions=s.querySelector(
    '.eris-room-quick-actions'
  );

  const target=small&&actions
    ?actions:s;

  if(!panel){
    panel=board().el(
      'button','lrv-live-panel'
    );

    panel.id='erisRoomVersusPanel';
    panel.type='button';

    panel.onclick=()=>{
      const latest=core()?.session();

      if(latest!==session
        ||!core()?.valid(latest)
        ||core()?.snapshot()?.battle
          ?.status!=='running')return;

      window.LidyaRoomVersusUI?.open();
    };
  }

  if(panel.parentNode!==target){
    target.append(panel);
  }

  s.classList.toggle(
    'lrv-live-active',!small
  );

  const nextKey=JSON.stringify([
    b.id,b.left_name,b.right_name,
    b.left_score,b.right_score,
    small,board().t('tr','az')
  ]);

  if(key!==nextKey){
    key=nextKey;
    paint(b,small);
  }

  const clock=panel.querySelector(
    '.lrv-live-clock'
  );

  const countdown=api.remaining(b.starts_at);
  const remaining=api.remaining(b.ends_at);

  if(clock){
    const value=countdown
      ?String(countdown)
      :time(remaining);

    if(clock.textContent!==value){
      clock.textContent=value;
    }

    clock.classList.toggle(
      'lrv-live-last',
      !countdown&&remaining<=10
    );
  }

  // Schedule only while an authorized live panel exists.
  timer=setTimeout(tick,250);
}

window.LidyaRoomVersusPanel={tick,clear};

window.addEventListener(
  'lidyachat:versus-state',tick
);

window.addEventListener(
  'erischat:room-closed',clear
);

window.addEventListener(
  'erischat:auth',clear
);

window.addEventListener('resize',tick);

document.addEventListener(
  'visibilitychange',tick
);

// Handle an already available battle snapshot.
tick();

})();
