const test = require('node:test');
const assert = require('node:assert/strict');
const layout = require('../frontend/room-camera-layout.js');
const {createGrid} =
  require('../frontend/room-camera-grid.js');

function setup(options = {}) {
  function element() {
    return {
      children: [],
      dataset: {},
      hidden: false,

      append(...items) {
        for (const item of items)
          this.insertBefore(item, null);
      },

      insertBefore(item, before) {
        item.remove();
        const index = this.children.indexOf(before);
        this.children.splice(
          index < 0 ? this.children.length : index,
          0, item
        );
        item.parent = this;
      },

      remove() {
        if (!this.parent) return;
        const items = this.parent.children;
        items.splice(items.indexOf(this), 1);
        this.parent = null;
      },

      replaceChildren() {
        while (this.children.length)
          this.children[0].remove();
      }
    };
  }

  const root = element();
  root.ownerDocument = {createElement: element};

  const grid = createGrid({
    root, layout,
    ...options,
    fullscreen: {
      close() {},
      refresh() {},
      toggle() {}
    }
  });

  const slots = count =>
    Array.from({length: count}, (_, i) => ({
      slot_number: i,
      user_id: 'u' + i,
      is_host: i === 0,
      camera_enabled: true
    }));

  return {grid, root, slots};
}

test('automatic exact 1-6 broadcast layout', () => {
  const {grid, root, slots} = setup();

  [1,2,3,4,5,6].forEach((size, i) => {
    assert.equal(grid.render(slots(i + 1)), true);
    assert.equal(root.children.length, size);
  });
});

test('expansion preserves video host', () => {
  const {grid, slots} = setup();

  grid.render(slots(1));
  const host = grid.getContainer('u0');

  grid.render(slots(6));

  assert.equal(grid.getContainer('u0'), host);
});

test('shrink preserves remaining cameras', () => {
  const {grid, root, slots} = setup();

  grid.render(slots(6));
  const host = grid.getContainer('u0');

  grid.render(slots(2));

  assert.equal(root.children.length, 2);
  assert.equal(grid.getContainer('u0'), host);
  assert.equal(grid.getContainer('u5'), null);
});

test('invalid layout clears grid', () => {
  const {grid, root, slots} = setup();

  grid.render(slots(2));

  assert.equal(grid.render(slots(7)), false);
  assert.equal(root.hidden, true);
  assert.equal(root.children.length, 0);
});

test('dispose removes all camera tiles', () => {
  const {grid, root, slots} = setup();

  grid.render(slots(6));
  grid.dispose();

  assert.equal(root.children.length, 0);
  assert.equal(grid.getContainer('u0'), null);
  assert.equal(root.hidden, true);
});


test('inactive guest has no visible video tile',()=>{
  const {grid,root,slots}=setup();
  const rows=slots(2);
  rows[1].camera_enabled=false;

  grid.render(rows);

  assert.equal(root.children.length,1);
  assert.equal(grid.getContainer('u1'),null);
});

test('waiting stage does not render empty slots',()=>{
  const {grid,root}=setup();

  assert.equal(grid.render([]),true);
  assert.equal(root.hidden,false);
  assert.equal(root.children.length,0);
});


test('owner can remove guest directly from tile',async()=>{
  const removed=[];
  const {grid,root,slots}=setup({
    getState:()=>({
      enabled:true,
      mode:'camera',
      canManage:true
    }),
    onRemove:async id=>{
      removed.push(id);
      return true;
    }
  });

  grid.render(slots(2));

  const host=root.children[0].children[2];
  const guest=root.children[1].children[2];

  assert.equal(host.hidden,true);
  assert.equal(guest.hidden,false);

  await guest.onclick();

  assert.deepEqual(removed,['u1']);
});

test('viewer cannot remove another publisher',async()=>{
  const removed=[];
  const {grid,root,slots}=setup({
    getState:()=>({
      enabled:true,
      mode:'camera',
      canManage:false
    }),
    onRemove:async id=>removed.push(id)
  });

  grid.render(slots(2));

  const guest=root.children[1].children[2];

  assert.equal(guest.hidden,true);
  await guest.onclick();

  assert.equal(removed.length,0);
});

test('removed tile cannot execute stale action',async()=>{
  const removed=[];
  const {grid,root,slots}=setup({
    getState:()=>({
      enabled:true,
      mode:'camera',
      canManage:true
    }),
    onRemove:async id=>removed.push(id)
  });

  grid.render(slots(2));

  const old=root.children[1].children[2];

  grid.render(slots(1));

  await old.onclick();

  assert.equal(removed.length,0);
});


test('camera tile identity cannot trigger profile navigation',()=>{
  const {grid,root,slots}=setup();

  grid.render(slots(2));

  const tile=root.children[1];

  assert.equal(tile.dataset.cameraUserId,'u1');
  assert.equal(tile.dataset.userId,undefined);
});

test('kick executes despite global profile capture listener',async()=>{
  const fs=require('node:fs');
  const vm=require('node:vm');

  const removed=[];
  const profiles=[];

  const {grid,root,slots}=setup({
    getState:()=>({
      enabled:true,
      mode:'camera',
      canManage:true
    }),
    onRemove:async id=>{
      removed.push(id);
      return true;
    }
  });

  grid.render(slots(2));

  const tile=root.children[1];
  const kick=tile.children[2];

  const source=fs.readFileSync(
    'frontend/user-profile-navigation.js','utf8'
  );

  const marker=source.indexOf(
    "const chatHeader=e.target.closest?.("
  );

  assert.ok(marker>=0,
    'Profile handler marker missing');

  const begin=source.lastIndexOf(
    "document.addEventListener('click',e=>{",
    marker
  );

  assert.ok(begin>=0,
    'Profile capture handler missing');

  const closing="},true);";

  const end=source.indexOf(
    closing,marker
  );

  assert.ok(end>begin,
    'Profile capture handler ending missing');

  let capture=null;

  vm.runInNewContext(
    source.slice(begin,end+closing.length),
    {
      document:{
        addEventListener(type,handler,capturing){
          assert.equal(type,'click');
          assert.equal(capturing,true);
          capture=handler;
        },
        getElementById:()=>null
      },
      openUserProfile:id=>profiles.push(id),
      window:{}
    }
  );

  let intercepted=false;

  const event={
    target:{
      closest(selector){
        if(selector==='[data-user-id]')
          return tile.dataset.userId ? tile : null;

        return null;
      }
    },
    preventDefault(){},
    stopPropagation(){},
    stopImmediatePropagation(){
      intercepted=true;
    }
  };

  // Document capture runs before target click.
  capture(event);

  assert.equal(intercepted,false);
  assert.deepEqual(profiles,[]);

  await kick.onclick(event);

  assert.deepEqual(removed,['u1']);

  // Normal user profiles must still work.
  capture({
    ...event,
    target:{
      closest(selector){
        return selector==='[data-user-id]'
          ? {dataset:{userId:'normal-user'}}
          : null;
      }
    }
  });

  assert.deepEqual(profiles,['normal-user']);
});

test('kick isolates pointer and touch events',()=>{
  const {grid,root,slots}=setup({
    getState:()=>({
      enabled:true,
      mode:'camera',
      canManage:true
    })
  });

  grid.render(slots(2));

  const kick=root.children[1].children[2];

  let stopped=0;

  for(const name of [
    'onpointerdown','onpointerup',
    'ontouchstart','ontouchend'
  ]){
    kick[name]({
      stopPropagation(){stopped++;}
    });
  }

  assert.equal(stopped,4);
});
