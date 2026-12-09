const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');

const load=name=>require(
  '../frontend/room-cinema-'+name+'.js'
);

test('Cinema complete panel integration',async()=>{
  const dom=new JSDOM('<main></main><section id="erisRoomSurface" class="show"><div id="erisLiveSeats"></div></section>');
  const win=dom.window,doc=win.document;

  win.ErisCurrentRoomId='room-a';
  win.LidyaI18n={language:()=> 'tr'};
  win.ErisRoom={onlineMembers:async()=>[]};

  win.LidyaCinemaSearch=load('search');
  win.LidyaCinemaDJ=load('dj');
  win.LidyaCinemaControls=load('controls');

  win.HTMLDialogElement.prototype.showModal=
    function(){this.setAttribute('open','')};

  win.HTMLDialogElement.prototype.close=
    function(){this.removeAttribute('open')};

  let hooks;
  let state={
    room_id:'room-a',
    activation_epoch:'cinema-test-epoch',
    revision:1,
    video_id:'abcdefghijk',
    position:10,
    duration_seconds:100,
    playing:false,
    ended:false
  };

  const calls=[];

  const panel=load('panel').createPanel({
    roomId:'room-a',win,doc,bridge:{},

    createView(options){
      hooks=options;

      return {
        ready:Promise.resolve(state),
        current:()=>state,

        roles:async()=>({
          room_id:'room-a',
          owner_id:'owner',
          dj_user_id:null,
          is_owner:true,
          is_dj:false,
          can_control:true,
          can_assign_dj:true
        }),

        search:async()=>({
          room_id:'room-a',
          results:[{
            source:'youtube',
            video_id:'ABCDEFGHIJK',
            title:'Video',
            channel:'Channel',
            duration_seconds:120
          }]
        }),

        async command(action,fields){
          calls.push([action,fields]);

          state={
            ...state,
            revision:2,
            video_id:fields.video_id,
            position:0,
            duration_seconds:120
          };

          hooks.onState(state);
          return state;
        },

        dispose(){}
      };
    }
  });

  try{
    await panel.ready;
    await new Promise(setImmediate);

    const get=s=>panel.root.querySelector(s);

    assert.ok(get('.lc-search'));
    assert.ok(get('.lc-dj'));
    assert.ok(get('.lc-controls'));

    assert.equal(get('.lc-controls').hidden,false);

    get('.lc-search input').value='film';

    await get('.lc-search form').onsubmit({
      preventDefault(){}
    });

    const choose=get('[data-video-select]');

    assert.ok(choose);
    assert.equal(choose.hidden,false);
    assert.equal(choose.disabled,false);

    await choose.onclick();

    assert.deepEqual(calls,[
      ['load',{video_id:'ABCDEFGHIJK'}]
    ]);

    state=null;
    hooks.onState(null);

    assert.equal(get('.lc-controls').hidden,true);
    assert.equal(get('.lc-dj-owner').hidden,true);
    assert.equal(get('[data-video-select]'),null);

  }finally{
    panel.close();
    win.close();
  }
});
