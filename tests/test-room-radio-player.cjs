'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  create,
  validPlayback,
  targetPosition
} = require('../frontend/room-radio-player.js');

function fixture(){
  let time = 1000;
  const players = [];

  const player = create({
    now: () => time,

    createMedia(id){
      const audio = {
        id,
        readyState: 1,
        currentTime: 0,
        paused: true,
        volume: 1,
        muted: false,
        released: false,
        playCount: 0,

        play(){
          this.paused = false;
          this.playCount++;
          return Promise.resolve();
        },

        pause(){
          this.paused = true;
        }
      };

      players.push(audio);
      return audio;
    },

    releaseMedia(audio){
      audio.released = true;
    }
  });

  player.setScope('room1','session1');

  function state(overrides = {}){
    return {
      room_id: 'room1',
      session_id: 'session1',
      revision: 1,

      playback: {
        source_id: 'approved_track_1',
        state: 'playing',
        duration_ms: 180000,
        effective_position_ms: 10000,
        server_time_ms: 100000
      },

      ...overrides
    };
  }

  function apply(overrides = {}, rtt = 0){
    return player.apply(state(overrides), rtt);
  }

  return {
    player,
    players,
    state,
    apply,
    advance(ms){time += ms;},
    media(){return players.at(-1);}
  };
}

test('initial synchronized playback', () => {
  const f = fixture();

  assert.equal(f.apply(),true);
  assert.equal(f.media().currentTime,10);
  assert.equal(f.media().paused,false);
});

test('late listener playback position', () => {
  const f = fixture();

  const s = f.state();
  s.playback.effective_position_ms = 65000;

  f.player.apply(s);

  assert.equal(f.media().currentTime,65);
});

test('network latency compensation', () => {
  const f = fixture();

  f.apply({},400);

  assert.equal(f.media().currentTime,10.2);
});

test('network latency compensation bounded', () => {
  const f = fixture();

  f.apply({},100000);

  assert.equal(f.media().currentTime,11);
});

test('drift correction', () => {
  const f = fixture();

  f.apply();
  f.advance(5000);

  f.player.tick();

  assert.equal(f.media().currentTime,15);
});

test('small drift preserved', () => {
  const f = fixture();

  f.apply();
  f.media().currentTime = 10.3;

  f.player.tick();

  assert.equal(f.media().currentTime,10.3);
});

test('pause synchronization', () => {
  const f = fixture();

  f.apply();

  const s = f.state({revision:2});
  s.playback.state = 'paused';
  s.playback.effective_position_ms = 15000;

  f.player.apply(s);
  f.advance(5000);
  f.player.tick();

  assert.equal(f.media().paused,true);
  assert.equal(f.media().currentTime,15);
});

test('resume synchronization', () => {
  const f = fixture();

  const paused = f.state();
  paused.playback.state = 'paused';

  f.player.apply(paused);

  assert.equal(f.media().paused,true);

  f.apply({revision:2});

  assert.equal(f.media().paused,false);
});

test('DJ seek synchronization', () => {
  const f = fixture();

  f.apply();

  const s = f.state({revision:2});
  s.playback.effective_position_ms = 70000;

  f.player.apply(s);

  assert.equal(f.media().currentTime,70);
});

test('old revision rejected', () => {
  const f = fixture();

  f.apply({revision:5});

  assert.equal(f.apply({revision:4}),false);
  assert.equal(f.player.status().revision,5);
});

test('old server snapshot rejected', () => {
  const f = fixture();

  f.apply();

  const s = f.state();
  s.playback.server_time_ms = 99999;

  assert.equal(f.player.apply(s),false);
});

test('cross room response rejected', () => {
  const f = fixture();

  assert.equal(
    f.apply({room_id:'other_room'}),false
  );

  assert.equal(f.players.length,0);
});

test('cross session response rejected', () => {
  const f = fixture();

  assert.equal(
    f.apply({session_id:'old_session'}),false
  );

  assert.equal(f.players.length,0);
});

test('room change releases previous audio', () => {
  const f = fixture();

  f.apply();
  const old = f.media();

  f.player.setScope('room2','session2');

  assert.equal(old.paused,true);
  assert.equal(old.released,true);

  assert.equal(f.apply(),false);
});

test('source change releases previous audio', () => {
  const f = fixture();

  f.apply();
  const old = f.media();

  const s = f.state({revision:2});
  s.playback.source_id = 'approved_track_2';

  f.player.apply(s);

  assert.equal(old.released,true);
  assert.equal(f.media().id,'approved_track_2');
});

test('stop releases audio', () => {
  const f = fixture();

  f.apply();
  const old = f.media();

  f.apply({
    revision:2,
    playback:{
      state:'idle',
      server_time_ms:110000
    }
  });

  assert.equal(old.released,true);
});

test('automatic end releases audio', () => {
  const f = fixture();

  f.apply();
  const old = f.media();

  f.advance(200000);
  f.player.tick();

  assert.equal(old.released,true);
});

test('independent listener volume', () => {
  const f = fixture();

  f.apply();
  f.player.setVolume(0.35);

  assert.equal(f.media().volume,0.35);
});

test('volume clamping', () => {
  const f = fixture();

  f.apply();
  f.player.setVolume(5);
  assert.equal(f.media().volume,1);

  f.player.setVolume(-5);
  assert.equal(f.media().volume,0);
});

test('listener mute', () => {
  const f = fixture();

  f.apply();
  f.player.setMuted(true);

  assert.equal(f.media().muted,true);
  assert.equal(f.media().paused,false);
});

test('untrusted source rejected', () => {
  const f = fixture();

  const s = f.state();
  s.playback.source_id = 'https://untrusted.test/x';

  assert.equal(f.player.apply(s),false);
  assert.equal(f.players.length,0);
});

test('invalid playback rejected', () => {
  const f = fixture();

  const s = f.state();
  s.playback.effective_position_ms = -1;

  assert.equal(validPlayback(s.playback),false);
  assert.equal(f.player.apply(s),false);
});

test('paused position does not advance', () => {
  const f = fixture();

  const p = f.state().playback;
  p.state = 'paused';

  assert.equal(targetPosition(p,50000,500),10);
});

test('autoplay restriction and manual unlock', async () => {
  const f = fixture();

  const audio = {
    paused:true,
    readyState:1,
    currentTime:0,

    pause(){this.paused = true;},

    play(){
      return Promise.reject(
        Object.assign(
          new Error('Gesture required'),
          {name:'NotAllowedError'}
        )
      );
    }
  };

  const player = create({
    now:() => 1000,
    createMedia:() => audio
  });

  player.setScope('room1','session1');
  player.apply(f.state());

  await new Promise(resolve => setImmediate(resolve));

  assert.equal(player.status().blocked,true);

  audio.play = function(){
    this.paused = false;
    return Promise.resolve();
  };

  player.unlock();

  assert.equal(player.status().blocked,false);
  assert.equal(audio.paused,false);
});

test('late play completion cannot restore old room', async () => {
  const f = fixture();
  let finish;

  const audio = {
    paused:true,
    readyState:1,
    currentTime:0,

    pause(){this.paused = true;},

    play(){
      return new Promise(resolve => {
        finish = () => {
          this.paused = false;
          resolve();
        };
      });
    }
  };

  const player = create({
    createMedia:() => audio,
    now:() => 1000
  });

  player.setScope('room1','session1');
  player.apply(f.state());

  player.reset();

  finish();

  await new Promise(resolve => setImmediate(resolve));

  assert.equal(audio.paused,true);
  assert.equal(player.status().scope,null);
});

function liveState(f, revision = 1){
  return f.state({
    revision,
    playback:{
      source_id:'approved_station',
      kind:'live',
      state:'playing',
      duration_ms:null,
      effective_position_ms:0,
      server_time_ms:100000
    }
  });
}

test('live station starts playback', () => {
  const f = fixture();

  assert.equal(
    f.player.apply(liveState(f)),true
  );

  assert.equal(f.media().paused,false);

  assert.equal(
    f.player.status().mediaKind,'live'
  );
});

test('live station never seeks', () => {
  const f = fixture();

  f.player.apply(liveState(f));

  f.media().currentTime = 42;
  f.advance(10000);
  f.player.tick();

  assert.equal(f.media().currentTime,42);
});

test('live station does not expire', () => {
  const f = fixture();

  f.player.apply(liveState(f));
  const audio = f.media();

  f.advance(999999999);
  f.player.tick();

  assert.equal(audio.released,false);
  assert.equal(audio.paused,false);
});

test('live station has no seek target', () => {
  const f = fixture();

  assert.equal(
    targetPosition(
      liveState(f).playback,5000,300
    ),
    null
  );
});

test('finite to live replaces previous audio', () => {
  const f = fixture();

  f.apply();

  const old = f.media();

  f.player.apply(liveState(f,2));

  assert.equal(old.paused,true);
  assert.equal(old.released,true);
  assert.equal(f.media().paused,false);
});

test('live to finite replaces previous audio', () => {
  const f = fixture();

  f.player.apply(liveState(f));

  const old = f.media();

  f.apply({revision:2});

  assert.equal(old.paused,true);
  assert.equal(old.released,true);

  assert.equal(
    f.player.status().mediaKind,'finite'
  );

  assert.equal(f.media().currentTime,10);
});

test('invalid live playback rejected', () => {
  const f = fixture();

  const s = liveState(f);

  s.playback.duration_ms = 100000;

  assert.equal(f.player.apply(s),false);

  s.playback.duration_ms = null;
  s.playback.state = 'paused';

  assert.equal(f.player.apply(s),false);

  s.playback.state = 'playing';
  s.playback.effective_position_ms = 5000;

  assert.equal(f.player.apply(s),false);

  assert.equal(f.players.length,0);
});

test('live stream stops on room leave', () => {
  const f = fixture();

  f.player.apply(liveState(f));

  const old = f.media();

  f.player.reset();

  assert.equal(old.paused,true);
  assert.equal(old.released,true);
  assert.equal(f.player.status().scope,null);
});
