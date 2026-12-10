const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {install}=require(
  '../frontend/room-toolbar.js'
);

function fixture(){
  const dom=new JSDOM(`
    <section id="erisRoomSurface" class="show">
      <div class="eris-room-top">
        <button id="lidyaRoomFireControl">
          Fire
        </button>
      </div>
      <button id="erisRoomContributionButton">
        25.207M
      </button>
      <div class="eris-room-quick-actions">
        <button id="erisRoomPKButton">PK</button>
        <div id="lrv-wrap">
          <button id="lrv-open">Rain</button>
          <div id="lrv-timer"></div>
        </div>
        <button id="erisRoomGift">Gift</button>
        <button id="erisRoomMusic">Music</button>
        <button id="erisRoomWallpaper"
          style="display:none">Wall</button>
        <button id="lidyaRoomCameraButton"
          hidden>Camera</button>
      </div>
      <div class="room-v5-panel show">
        <section class="room-v5-dialog" data-lrt-menu="tools">
          <div class="room-center-identity"></div>
          <section class="room-center-section"></section>
        </section>
      </div>
    </section>
  `,{pretendToBeVisual:true});

  const win=dom.window,doc=win.document;
  const get=q=>doc.querySelector(q);

  let language='tr';
  let clicks=0;

  win.ErisCurrentRoomId='room-a';

  win.LidyaI18n={
    language:()=>language
  };

  const panel=get('.room-v5-dialog');

  get('#erisRoomPKButton').onclick=()=>{
    clicks++;
  };

  const toolbar=install(win,doc);

  toolbar.mount(panel,()=>{
    get('.room-v5-panel')
      .classList.remove('show');
  });

  return {
    win,doc,get,toolbar,
    clicks:()=>clicks,
    card:id=>get(`[data-lrt-source="${id}"]`),
    az(){
      language='az';
      toolbar.refresh();
    },
    close(){
      toolbar.dispose();
      win.close();
    }
  };
}

test('Toolbar keeps contribution gift and tools',()=>{
  const f=fixture();
  try{
    assert.ok(f.get('#lidyaRoomTools'));
    assert.ok(f.get('#erisRoomContributionButton'));
    assert.equal(
      f.get('#erisRoomGift').dataset.lrtOverflow,
      undefined
    );
    assert.equal(
      f.get('#erisRoomPKButton').dataset.lrtOverflow,
      'true'
    );
    assert.equal(
      f.get('#erisRoomPKButton').tabIndex,-1
    );
  }finally{f.close()}
});

test('Toolbar preserves original action handler',()=>{
  const f=fixture();
  try{
    f.card('erisRoomPKButton').click();
    assert.equal(f.clicks(),1);
    assert.equal(
      f.get('.room-v5-panel').classList.contains('show'),
      false
    );
  }finally{f.close()}
});

test('Toolbar excludes unauthorized hidden controls',()=>{
  const f=fixture();
  try{
    assert.equal(
      f.card('erisRoomWallpaper'),null
    );
    assert.equal(
      f.card('lidyaRoomCameraButton'),null
    );
  }finally{f.close()}
});

test('Toolbar reflects live permission changes',()=>{
  const f=fixture();
  try{
    const camera=f.get('#lidyaRoomCameraButton');
    camera.hidden=false;

    f.toolbar.refresh();

    assert.ok(f.card('lidyaRoomCameraButton'));

    camera.hidden=true;
    f.toolbar.refresh();

    assert.equal(
      f.card('lidyaRoomCameraButton'),null
    );
  }finally{f.close()}
});

test('Toolbar rejects removed action',()=>{
  const f=fixture();
  try{
    const card=f.card('erisRoomPKButton');

    f.get('#erisRoomPKButton').remove();

    card.onclick();

    assert.equal(f.clicks(),0);

    f.toolbar.refresh();

    assert.equal(
      f.card('erisRoomPKButton'),null
    );
  }finally{f.close()}
});

test('Toolbar rejects disabled action',()=>{
  const f=fixture();
  try{
    const card=f.card('erisRoomPKButton');

    f.get('#erisRoomPKButton').disabled=true;

    card.onclick();

    assert.equal(f.clicks(),0);

    f.toolbar.refresh();

    assert.equal(
      f.card('erisRoomPKButton').disabled,true
    );
  }finally{f.close()}
});

test('Toolbar rejects actions after room change',()=>{
  const f=fixture();
  try{
    const card=f.card('erisRoomPKButton');

    f.win.ErisCurrentRoomId='room-b';

    card.onclick();

    assert.equal(f.clicks(),0);
  }finally{f.close()}
});

test('Toolbar rejects closed menu actions',()=>{
  const f=fixture();
  try{
    const card=f.card('erisRoomPKButton');

    f.get('.room-v5-panel')
      .classList.remove('show');

    card.onclick();

    assert.equal(f.clicks(),0);
  }finally{f.close()}
});

test('Toolbar updates TR and AZ labels',()=>{
  const f=fixture();
  try{
    assert.equal(
      f.get('#lidyaRoomTools b').textContent,
      'Araçlar'
    );

    f.az();

    assert.equal(
      f.get('#lidyaRoomTools b').textContent,
      'Alətlər'
    );

    assert.equal(
      f.card('erisRoomPKButton')
        .querySelector('b').textContent,
      'PK Hədiyyə Döyüşü'
    );
  }finally{f.close()}
});

test('Toolbar reflects active rain and fire',()=>{
  const f=fixture();
  try{
    const fire=f.get('#lidyaRoomFireControl');

    fire.dataset.activeFire='normal';
    fire.setAttribute(
      'aria-label','Normal Ateş 3/10'
    );

    f.get('#lrv-timer').textContent='00:45';

    f.toolbar.refresh();

    const tools=f.get('#lidyaRoomTools');

    assert.equal(tools.dataset.fireActive,'true');
    assert.equal(tools.dataset.rainActive,'true');

    assert.match(
      tools.getAttribute('aria-label'),/00:45/
    );

    assert.match(
      f.get('.lrt-active-status').textContent,
      /3\/10/
    );
  }finally{f.close()}
});

test('Toolbar refresh is idempotent',()=>{
  const f=fixture();
  try{
    const card=f.card('erisRoomPKButton');
    const tools=f.get('#lidyaRoomTools');

    for(let i=0;i<20;i++)
      f.toolbar.refresh();

    assert.equal(
      f.card('erisRoomPKButton'),card
    );

    assert.equal(
      f.get('#lidyaRoomTools'),tools
    );

    assert.equal(
      f.doc.querySelectorAll('#lidyaRoomTools').length,1
    );
  }finally{f.close()}
});
