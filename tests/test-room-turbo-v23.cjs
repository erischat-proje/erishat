const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');

const {createMicrophone}=require(
  '../frontend/room-sfu-microphone.js'
);

const {createClient}=require(
  '../frontend/room-sfu-client.js'
);

const flush=()=>new Promise(
  resolve=>setImmediate(resolve)
);

function fixture(options={}){
  const room=new EventEmitter();
  const grants=[];

  let publishes=0;
  let unpublishes=0;
  let stops=0;

  const track={
    mediaStreamTrack:{enabled:true},
    stop(){
      stops++;
      this.mediaStreamTrack.enabled=false;
    }
  };

  room.localParticipant={
    permissions:{
      canPublish:!!options.ready
    },

    async publishTrack(t){
      assert.equal(t,track);
      assert.equal(t.mediaStreamTrack.enabled,false);

      publishes++;

      if(options.revoke)
        this.permissions.canPublish=false;
    },

    async unpublishTrack(){
      unpublishes++;
    }
  };

  const mic=createMicrophone({
    sdk:{
      RoomEvent:options.noEvent
        ?{}
        :{ParticipantPermissionsChanged:'permission'},

      Track:{
        Source:{Microphone:'microphone'}
      },

      createLocalAudioTrack:async()=>track
    },

    room,
    roomId:'test-room',

    capturePermission:async()=>true,

    api:async(path,request)=>{
      const enabled=
        JSON.parse(request.body).enabled;

      grants.push(enabled);

      return {
        can_publish:enabled,
        can_subscribe:true
      };
    }
  });

  function grant(){
    room.localParticipant.permissions
      .canPublish=true;

    room.emit(
      'permission',
      {},
      room.localParticipant
    );
  }

  return {
    mic,room,track,grant,grants,
    publishes:()=>publishes,
    unpublishes:()=>unpublishes,
    stops:()=>stops
  };
}

test('Existing permission starts without listener',async()=>{
  const f=fixture({ready:true});

  assert.equal(await f.mic.start(),true);
  assert.equal(f.publishes(),1);
  assert.equal(f.track.mediaStreamTrack.enabled,true);
  assert.equal(f.room.listenerCount('permission'),0);

  await f.mic.stop();
});

test('Permission event wakes pending microphone',async()=>{
  const f=fixture();

  const starting=f.mic.start();

  await flush();

  assert.equal(f.room.listenerCount('permission'),1);
  assert.equal(f.publishes(),0);
  assert.equal(f.track.mediaStreamTrack.enabled,false);

  f.grant();

  assert.equal(await starting,true);
  assert.equal(f.room.listenerCount('permission'),0);
  assert.equal(f.track.mediaStreamTrack.enabled,true);

  await f.mic.stop();
});

test('Foreign permission event cannot publish',async()=>{
  const f=fixture();

  const starting=f.mic.start();

  await flush();

  f.room.emit(
    'permission',{},
    {permissions:{canPublish:true}}
  );

  await flush();

  assert.equal(f.publishes(),0);
  assert.equal(f.track.mediaStreamTrack.enabled,false);

  f.grant();

  assert.equal(await starting,true);

  await f.mic.stop();
});

test('Stop cancels pending permission immediately',async()=>{
  const f=fixture();

  const starting=f.mic.start();

  await flush();

  assert.equal(f.room.listenerCount('permission'),1);

  const stopping=f.mic.stop();

  assert.equal(f.room.listenerCount('permission'),0);

  assert.equal(await starting,false);

  await stopping;

  f.grant();

  assert.equal(f.publishes(),0);
  assert.equal(f.track.mediaStreamTrack.enabled,false);
  assert.deepEqual(f.grants,[true,false]);
});

test('Disposal cancels pending permission',async()=>{
  const f=fixture();

  const starting=f.mic.start();

  await flush();

  f.mic.dispose();

  assert.equal(f.room.listenerCount('permission'),0);
  assert.equal(await starting,false);

  f.grant();

  assert.equal(f.publishes(),0);
  assert.equal(f.track.mediaStreamTrack.enabled,false);
});

test('SDK without event uses polling fallback',async()=>{
  const f=fixture({noEvent:true});

  const starting=f.mic.start();

  await flush();

  f.room.localParticipant.permissions
    .canPublish=true;

  assert.equal(await starting,true);
  assert.equal(f.publishes(),1);

  await f.mic.stop();
});

test('Revoked publication never enables track',async()=>{
  const f=fixture({
    ready:true,
    revoke:true
  });

  await assert.rejects(
    f.mic.start(),
    /Microphone unavailable/
  );

  assert.equal(f.track.mediaStreamTrack.enabled,false);
  assert.equal(f.mic.state().microphone,false);
  assert.equal(f.unpublishes(),1);
  assert.deepEqual(f.grants,[true,false]);
});

function audioFixture(){
  let room;

  const audio=[];
  const blocked=new Set();

  class Room extends EventEmitter{
    constructor(){
      super();
      room=this;
    }

    async connect(){}

    async disconnect(){}
  }

  const client=createClient({
    sdk:{
      Room,
      RoomEvent:{
        TrackSubscribed:'subscribed',
        TrackUnsubscribed:'unsubscribed',
        ParticipantDisconnected:'left',
        Reconnecting:'reconnecting',
        Reconnected:'reconnected',
        Disconnected:'disconnected',
        ParticipantPermissionsChanged:'permission'
      }
    },

    api:async()=>({
      provider:'livekit',
      url:'wss://example.up.railway.app/',
      token:'fixture-token',
      expires_in:30,
      can_publish:false
    }),

    audioHost:{
      appendChild(){}
    },

    isBlocked:id=>blocked.has(id),

    makeAudio(){
      const el={
        muted:true,
        plays:0,

        async play(){
          this.plays++;
        },

        pause(){},
        remove(){}
      };

      audio.push(el);
      return el;
    }
  });

  function subscribe(identity){
    room.emit(
      'subscribed',
      {
        kind:'audio',
        attach(){},
        detach(){}
      },
      {},
      {identity}
    );
  }

  return {
    client,audio,blocked,subscribe
  };
}

test('New audio does not replay existing tracks',async()=>{
  const f=audioFixture();

  await f.client.connect('test-room');

  for(let i=0;i<12;i++){
    f.subscribe('user-'+i);
    await flush();
  }

  assert.equal(f.audio.length,12);

  assert(f.audio.every(
    item=>item.plays===1
  ));

  await f.client.close();
});

test('New blocked audio remains silent',async()=>{
  const f=audioFixture();

  await f.client.connect('test-room');

  f.blocked.add('blocked');

  f.subscribe('blocked');
  f.subscribe('allowed');

  await flush();

  assert.equal(f.audio[0].muted,true);
  assert.equal(f.audio[0].plays,0);

  assert.equal(f.audio[1].muted,false);
  assert.equal(f.audio[1].plays,1);

  await f.client.close();
});

test('Output switch still controls all tracks',async()=>{
  const f=audioFixture();

  await f.client.connect('test-room');

  f.subscribe('first');
  f.subscribe('second');

  await flush();

  f.client.setOutput(false);

  assert(f.audio.every(item=>item.muted));

  f.client.setOutput(true);

  await flush();

  assert(f.audio.every(item=>!item.muted));

  f.blocked.add('second');
  f.client.refreshBlocks();

  assert.equal(f.audio[0].muted,false);
  assert.equal(f.audio[1].muted,true);

  await f.client.close();
});
