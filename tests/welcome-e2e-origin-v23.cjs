'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(
  'frontend/runtime-config.js', 'utf8'
);

const PROD =
  'https://erischat-api-production.up.railway.app';

const TEST =
  'https://welcome-e2e-api.lidyachat.com';

let passed = 0;

function check(name, fn) {
  fn();
  passed++;
  console.log('PASS:', name);
}

function boot(host, saved = '', initial = {}) {
  const window = {
    location: {hostname: host},
    ...initial
  };

  vm.runInNewContext(source, {
    window,
    localStorage: {
      getItem: () => saved
    }
  });

  return window;
}

check('Production default preserved', () => {
  const w = boot('www.lidyachat.com');
  assert.equal(w.ERIS_API, PROD + '/v1');
});

check('Production alias preserved', () => {
  const w = boot('lidyachat.com');
  assert.equal(w.ERIS_API, PROD + '/v1');
});

check('E2E routes to dedicated API', () => {
  const w = boot('welcome-e2e.lidyachat.com');
  assert.equal(w.ERIS_API, TEST + '/v1');
  assert.equal(w.ERISCHAT_API, TEST + '/v1');
  assert.equal(w.ERISCHAT_API_BASE, TEST);
});

check('Stored production URL ignored in E2E', () => {
  const w = boot(
    'welcome-e2e.lidyachat.com',
    PROD + '/v1'
  );
  assert.equal(w.ERIS_API, TEST + '/v1');
});

check('Injected API configuration ignored', () => {
  const w = boot(
    'welcome-e2e.lidyachat.com',
    '',
    {ERIS_API: PROD + '/v1'}
  );
  assert.equal(w.ERIS_API, TEST + '/v1');
});

check('E2E API cannot be reassigned', () => {
  const w = boot('welcome-e2e.lidyachat.com');

  for (const key of [
    'ERIS_API',
    'ERISCHAT_API',
    'ERISCHAT_API_BASE'
  ]) {
    assert.throws(() => {
      w[key] = PROD;
    }, TypeError);

    assert.equal(
      Object.getOwnPropertyDescriptor(w, key)
        .configurable,
      false
    );
  }
});

check('Fake staging hostname not trusted', () => {
  const w = boot(
    'welcome-e2e.lidyachat.com.evil.example'
  );
  assert.notEqual(w.ERIS_API, TEST + '/v1');
});

check('Production custom configuration preserved', () => {
  const w = boot(
    'www.lidyachat.com',
    'https://example.invalid'
  );
  assert.equal(
    w.ERIS_API,
    'https://example.invalid/v1'
  );
});

console.log(
  `=== FRONTEND ORIGIN SECURITY: ${passed}/8 PASS ===`
);
