const test = require('node:test');
const assert = require('node:assert/strict');
const layout = require('../frontend/room-camera-layout.js');
const {createGrid} =
  require('../frontend/room-camera-grid.js');

function setup() {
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
