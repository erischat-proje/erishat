const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');

const {createControls}=require(
  '../frontend/room-cinema-controls.js'
);

function fixture(){
  const dom=new JSDOM('<main></main>');
  const win=dom.window,doc=win.document;

  let allowed=true,language='tr',resolve;

  const calls=[];

  const state={
    room_id:'room-a',
    activation_epoch:'cinema-test-epoch',
    revision:1,
    video_id:'abcdefghijk',
    position:30,
    duration_seconds:100,
    playing:false
  };

  win.LidyaI18n={language:()=>language};

  const panel=createControls({
    mount:doc.querySelector('main'),
    win,doc,
    isActive:()=>true,
    canControl:()=>allowed,
    view:{
      current:()=>state,
      command(action,fields){
        calls.push([action,fields]);
        return new Promise(r=>resolve=r);
      }
    }
  });

  return {
    panel,calls,
    finish:()=>resolve(state),
    revoke(){
      allowed=false;
      panel.render();
    },
    az(){
      language='az';
      win.dispatchEvent(new win.Event(
        'lidyachat:language-change'
      ));
    },
    close(){
      panel.dispose();
      win.close();
    }
  };
}

test('Cinema controller sends play command',async()=>{
  const f=fixture();

  try{
    const task=f.panel.run('play');

    assert.deepEqual(f.calls,[['play',{}]]);

    f.finish();
    assert.equal(await task,true);
  }finally{f.close()}
});

test('Cinema viewer cannot control video',async()=>{
  const f=fixture();

  try{
    f.revoke();

    assert.equal(f.panel.root.hidden,true);
    assert.equal(await f.panel.run('play'),false);
    assert.equal(f.calls.length,0);
  }finally{f.close()}
});

test('Cinema concurrent commands blocked',async()=>{
  const f=fixture();

  try{
    const task=f.panel.run('play');

    assert.equal(await f.panel.run('clear'),false);
    assert.equal(f.calls.length,1);

    f.finish();
    await task;
  }finally{f.close()}
});

test('Cinema revocation ignores pending success',async()=>{
  const f=fixture();

  try{
    const task=f.panel.run('play');

    f.revoke();
    f.finish();

    assert.equal(await task,false);
    assert.equal(f.panel.canSelect(),false);
  }finally{f.close()}
});

test('Cinema playback controls localize live',()=>{
  const f=fixture();

  try{
    f.az();

    assert.equal(
      f.panel.root.querySelector('h3').textContent,
      'Birgə video idarəetməsi'
    );

    for(const b of
      f.panel.root.querySelectorAll('button')){
      assert.equal(b.lastElementChild.className,'lc-icon');
    }
  }finally{f.close()}
});
