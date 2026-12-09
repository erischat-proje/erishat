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
