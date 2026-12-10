const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');

const {installMenu}=require(
  '../frontend/room-cinema-menu.js'
);

function fixture(){
  const dom=new JSDOM(`
    <div class="room-v5-panel show">
      <section id="menu">
        <div class="room-center-grid"></div>
      </section>
    </div>
  `,{pretendToBeVisual:true});

  const win=dom.window,doc=win.document;
  const panel=doc.querySelector('#menu');

  let resolve,opened=0,closed=0,requests=0;
  let language='tr',token='test-token';

  win.ErisCurrentRoomId='room-a';

  win.ErisPlatform={
    getAccessToken:()=>token
  };

  win.LidyaI18n={language:()=>language};

  const menu=installMenu(win,doc,{
    createAPI(){
      return {
        state(){
          requests++;
          return new Promise(r=>resolve=r);
        },
        dispose(){}
      };
    },
    createPanel(options){
      assert.equal(options.roomId,'room-a');
      opened++;

      return {close(){closed++}};
    }
  });

  return {
    menu,win,panel,

    start(){
      return menu.mount(
        panel,menu.begin(),()=>{
          panel.parentElement.classList.remove('show');
          menu.cancelMenu();
        }
      );
    },

    finish(enabled=true){
      resolve({enabled,room_id:'room-a'});
    },

    entry:()=>panel.querySelector('[data-cinema-entry]'),
    opened:()=>opened,
    closed:()=>closed,
    requests:()=>requests,

    az(){
      language='az';

      win.dispatchEvent(new win.Event(
        'lidyachat:language-change'
      ));
    },

    changeAccount(){
      token='another-token';

      win.dispatchEvent(new win.Event(
        'erischat:auth'
      ));
    },

    cleanup(){
      menu.dispose();
      win.close();
    }
  };
}

test('Cinema disabled hides menu entry',async()=>{
  const f=fixture();

  try{
    const task=f.start();
    f.finish(false);
    await task;

    assert.equal(f.entry(),null);
    assert.equal(f.opened(),0);
  }finally{f.cleanup()}
});

test('Cinema enabled opens panel only on user click',async()=>{
  const f=fixture();

  try{
    const task=f.start();
    f.finish();
    await task;

    assert.equal(f.requests(),1);
    assert.equal(f.opened(),0);

    assert.equal(
      f.entry().firstElementChild.tagName,'B'
    );

    assert.equal(
      f.entry().lastElementChild.tagName,'SPAN'
    );

    f.entry().click();

    assert.equal(f.opened(),1);
  }finally{f.cleanup()}
});

test('Cinema menu localizes live',async()=>{
  const f=fixture();

  try{
    const task=f.start();
    f.finish();
    await task;

    f.az();

    assert.equal(
      f.entry().firstElementChild.textContent,
      'Kino'
    );
  }finally{f.cleanup()}
});

test('Cinema late response after room change ignored',async()=>{
  const f=fixture();

  try{
    const task=f.start();

    f.win.ErisCurrentRoomId='room-b';

    f.finish();
    await task;

    assert.equal(f.entry(),null);
  }finally{f.cleanup()}
});

test('Cinema account change cancels pending menu',async()=>{
  const f=fixture();

  try{
    const task=f.start();

    f.changeAccount();

    f.finish();
    await task;

    assert.equal(f.entry(),null);
  }finally{f.cleanup()}
});

test('Cinema closes active panel on logout',async()=>{
  const f=fixture();

  try{
    const task=f.start();
    f.finish();
    await task;

    f.entry().click();

    f.changeAccount();

    assert.equal(f.closed(),1);
  }finally{f.cleanup()}
});

test('Cinema closing menu rejects pending response',async()=>{
  const f=fixture();

  try{
    const task=f.start();

    f.menu.cancelMenu();

    f.finish();
    await task;

    assert.equal(f.entry(),null);
  }finally{f.cleanup()}
});

function sharedFixture(owner=false){
  const dom=new JSDOM(
    '<section id="erisRoomSurface" class="show">'+
    '<div id="erisLiveSeats"></div></section>',
    {pretendToBeVisual:true}
  );

  const win=dom.window,doc=win.document;

  let opened=0,closed=0;
  const permissions=[];

  const state={
    available:true,
    room_id:'room-a',
    active:true,
    camera_active:false,
    can_manage:owner,
    activation_epoch:'cinema-test-epoch',
    revision:1
  };

  win.ErisCurrentRoomId='room-a';

  win.ErisPlatform={
    getAccessToken:()=> 'test-token'
  };

  const menu=installMenu(win,doc,{
    createAPI(){
      return {
        mode:async()=>({...state}),
        dispose(){}
      };
    },

    createPanel(options){
      assert.equal(options.sharedMode,true);
      permissions.push(options.canManage);
      assert.equal(options.roomId,'room-a');

      opened++;

      const root=doc.createElement('section');
      doc.body.append(root);

      return {
        root,
        isActive:()=>root.isConnected,
        setCanManage(value){
          permissions.push(value);
        },
        close(){
          closed++;
          root.remove();
        }
      };
    }
  });

  return {
    win,doc,state,permissions,
    opened:()=>opened,
    closed:()=>closed,

    async start(){
      win.dispatchEvent(new win.Event(
        'erischat:room-opened'
      ));
      await new Promise(setImmediate);
    },

    async refresh(){
      doc.dispatchEvent(new win.Event(
        'visibilitychange'
      ));
      await new Promise(setImmediate);
    },

    cleanup(){
      menu.dispose();
      win.close();
    }
  };
}

test('Shared Cinema automatically opens for guest',async()=>{
  const f=sharedFixture();

  try{
    await f.start();
    assert.equal(f.opened(),1);

    await f.refresh();
    assert.equal(f.opened(),1);
  }finally{f.cleanup()}
});

test('Shared Cinema closes when owner disables mode',async()=>{
  const f=sharedFixture();

  try{
    await f.start();

    f.state.active=false;
    f.state.revision++;

    await f.refresh();

    assert.equal(f.closed(),1);
  }finally{f.cleanup()}
});

test('Shared Cinema closes on camera conflict',async()=>{
  const f=sharedFixture();

  try{
    await f.start();

    f.state.camera_active=true;

    await f.refresh();

    assert.equal(f.closed(),1);
  }finally{f.cleanup()}
});

test('Shared Cinema closes on account change',async()=>{
  const f=sharedFixture();

  try{
    await f.start();

    f.win.dispatchEvent(new f.win.Event(
      'erischat:auth'
    ));

    assert.equal(f.closed(),1);
  }finally{f.cleanup()}
});


test('Room closing cancels pending shared mode',async()=>{
  const f=sharedFixture();

  try{
    const pending=f.start();

    f.win.dispatchEvent(new f.win.Event(
      'erischat:room-closing'
    ));

    await pending;

    assert.equal(f.opened(),0);
  }finally{f.cleanup()}
});

test('Closed room cannot reopen shared cinema',async()=>{
  const f=sharedFixture();

  try{
    await f.start();
    assert.equal(f.opened(),1);

    f.win.dispatchEvent(new f.win.Event(
      'erischat:room-closing'
    ));

    await f.refresh();

    assert.equal(f.opened(),1);
    assert.equal(f.closed(),1);
  }finally{f.cleanup()}
});


test('Shared role changes do not recreate player',async()=>{
  const f=sharedFixture();

  try{
    await f.start();
    assert.deepEqual(f.permissions,[false]);

    f.state.can_manage=true;
    await f.refresh();

    assert.equal(f.permissions.at(-1),true);

    f.state.can_manage=false;
    await f.refresh();

    assert.equal(f.permissions.at(-1),false);
    assert.equal(f.opened(),1);
    assert.equal(f.closed(),0);
  }finally{f.cleanup()}
});

test('Cinema closes when room surface is hidden',async()=>{
  const f=sharedFixture(true);

  try{
    await f.start();
    assert.equal(f.opened(),1);

    f.doc.getElementById('erisRoomSurface')
      .style.display='none';

    await new Promise(setImmediate);

    assert.equal(f.closed(),1);

    await f.refresh();

    assert.equal(f.opened(),1);
  }finally{f.cleanup()}
});

test('Cinema closes when room surface is removed',async()=>{
  const f=sharedFixture();

  try{
    await f.start();

    f.doc.getElementById('erisRoomSurface').remove();

    await new Promise(setImmediate);

    assert.equal(f.closed(),1);
  }finally{f.cleanup()}
});
