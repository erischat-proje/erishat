(()=>{
'use strict';

const core=()=>window.LidyaRoomVersus;
const az=()=>window.LidyaI18n?.language?.()==='az';
const t=(tr,a)=>az()?a:tr;

function el(tag,cls,text){
  const n=document.createElement(tag);
  n.dataset.lidyaDynamic='1';
  if(cls)n.className=cls;
  if(text!==undefined)n.textContent=text;
  return n;
}

function button(text,icon,fn){
  const n=el('button','lrv-btn');
  n.type='button';
  n.append(el('span','',text),el('span','',icon));
  n.onclick=fn;
  return n;
}

function fmt(value){
  return core().points(value).toLocaleString(
    az()?'az-AZ':'tr-TR'
  );
}

function time(n){
  return String(Math.floor(n/60)).padStart(2,'0')
    +':'+String(n%60).padStart(2,'0');
}

function team(name,value,icon){
  const n=el('div','lrv-team');
  const score=el('strong','lrv-score',fmt(value));
  score.title=fmt(value);

  n.append(
    el('span','lrv-emblem',icon),
    el('b','lrv-name',name),
    score
  );

  return n;
}

function paint(host,battle){
  const b=battle;
  const left=b.left_name||t('Oda A','Otaq A');
  const right=b.right_name||t('Oda B','Otaq B');

  const clock=el('div','lrv-clock');
  clock.dataset.versusClock='1';

  const grid=el('div','lrv-grid');

  grid.append(
    team(left,b.left_score,'♛'),
    team(right,b.right_score,'♜')
  );

  const track=el('div','lrv-track');
  const bar=el('i');

  bar.style.width=core().percent(
    b.left_score,b.right_score
  )+'%';

  track.append(bar);
  host.replaceChildren(clock,grid,track);

  if(b.status==='finished'){
    const results={
      left:t('Kazanan: ','Qalib: ')+left,
      right:t('Kazanan: ','Qalib: ')+right,
      draw:t('Beraberlik','Bərabərlik'),
      no_contest:t('Kazanan yok','Qalib yoxdur')
    };

    host.append(el('p','lrv-info',
      results[b.result]||''
    ));
  }

  tick(host,b);
}

function tick(host,b){
  const n=host.querySelector('[data-versus-clock]');
  if(!n)return;

  let value;

  if(b.status==='running'){
    const start=core().remaining(b.starts_at);
    value=start
      ?String(start)
      :time(core().remaining(b.ends_at));

  }else if(b.status==='pending'){
    value=time(
      core().remaining(b.invite_expires_at)
    );

  }else{
    const statuses={
      finished:t('Sonuç','Nəticə'),
      declined:t('Davet reddedildi','Dəvət rədd edildi'),
      expired:t('Davet süresi doldu','Dəvətin müddəti bitdi'),
      cancelled:t('İptal edildi','Ləğv edildi')
    };

    value=statuses[b.status]||'';
  }

  if(n.textContent!==value){
    n.textContent=value;
  }
}

window.LidyaRoomVersusBoard={
  el,button,paint,tick,t,fmt
};

})();
