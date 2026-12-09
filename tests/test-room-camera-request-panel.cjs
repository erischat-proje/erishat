const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createPanel
} = require('../frontend/room-camera-request-panel.js');

function setup() {
  const calls = [];

  function element(tag) {
    return {
      tag,
      children: [],
      hidden: false,
      textContent: '',
      append(...items) {
        this.children.push(...items);
      },
      appendChild(item) {
        this.children.push(item);
      },
      replaceChildren() {
        this.children = [];
      }
    };
  }

  const root = element('root');
  root.ownerDocument = {createElement: element};

  let rows = [{
    id: 'request1',
    kind: 'invite',
    requester_id: 'owner'
  }];

  let language = 'tr';

  const az = {
    'Kamera daveti': 'Kamera dəvəti',
    'Kabul et': 'Qəbul et',
    'Reddet': 'Rədd et'
  };

  const panel = createPanel({
    root,
    requests: {
      incoming: () => rows,
      async decide(id, accept) {
        calls.push({id, accept});
        rows = [];
        return true;
      }
    },
    translate: key =>
      language === 'az' ? az[key] || key : key,
    resolveName: () => '<b>Owner</b>'
  });

  panel.render();

  return {
    root, panel, calls,
    card: () => root.children[0],
    setLanguage: value => { language = value; }
  };
}

test('invitation panel renders', () => {
  const {root, card} = setup();
  assert.equal(root.hidden, false);
  assert.equal(card().children[0].textContent,
    'Kamera daveti');
});

test('accept invitation', async () => {
  const {root, card, calls} = setup();

  await card().children[2].children[1].onclick();

  assert.equal(calls[0].accept, true);
  assert.equal(root.hidden, true);
});

test('reject invitation', async () => {
  const {card, calls} = setup();

  await card().children[2].children[0].onclick();

  assert.equal(calls[0].accept, false);
});

test('Azerbaijani rerender', () => {
  const {panel, card, setLanguage} = setup();

  setLanguage('az');
  panel.render();

  assert.equal(card().children[0].textContent,
    'Kamera dəvəti');
});

test('username rendered as text', () => {
  const {card} = setup();

  assert.equal(card().children[1].textContent,
    '<b>Owner</b>');
});

test('dispose removes panel', () => {
  const {panel, root} = setup();

  panel.dispose();
  panel.render();

  assert.equal(root.hidden, true);
  assert.equal(root.children.length, 0);
});
