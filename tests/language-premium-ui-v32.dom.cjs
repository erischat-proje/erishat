const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');

const read = name =>
    fs.readFileSync('frontend/' + name, 'utf8');

const html = read('erischat-main.html');

test('Premium home exists before JavaScript execution', () => {
    const dom = new JSDOM(html);

    try {
        const d = dom.window.document;

        const buttons = [
            ...d.querySelectorAll('#home button[data-lub-art]')
        ];

        assert.equal(buttons.length, 19);

        for (const b of buttons) {
            assert(b.dataset.lubKind);
            assert(b.dataset.lubFormat);
            assert(b.dataset.lubMotif);
        }

        assert(d.getElementById('lidyaWelcomeHistory').hidden);
        assert(d.getElementById('lidyaWelcomePackages').hidden);

        assert(
            d.head.querySelector(
                'link[href*="profile-fit-v24.css"]'
            )
        );

        assert.equal(
            d.querySelectorAll(
                'link[href*="profile-fit-v24.css"]'
            ).length,
            1
        );

    } finally {
        dom.window.close();
    }
});

test('Profile uses approved catalog before insertion', () => {
    const source = read('profile-hub.js');

    const match = source.match(
        /const premiumProfileArt = (\{.*\});/
    );

    assert(match);

    const art = JSON.parse(match[1]);

    assert.equal(Object.keys(art).length, 17);

    assert.deepEqual(art['gift-bag'], {
        lubArt: 'profile-gifts',
        lubKind: 'profile',
        lubFormat: 'card',
        lubMotif: 'gift'
    });

    assert.equal(
        art['game-ranking'].lubMotif,
        'trophy'
    );

    assert.equal(
        art.nobility.lubMotif,
        'crown'
    );

    assert(source.includes(
        'Object.assign(button.dataset,premiumProfileArt[key]);'
    ));

    assert(source.indexOf(
        'Object.assign(button.dataset,premiumProfileArt[key]);'
    ) < source.indexOf('strip.append(button)'));
});

test('Legacy profile decorators preserve premium buttons', async () => {
    const dom = new JSDOM(`
      <main id="profile">
        <div id="erisProfileHub">
          <div class="eph-tabs">
            <button data-tab="info"
              data-lub-art="profile-info"
              data-lub-kind="profile"
              data-lub-format="card"
              data-lub-motif="receipt">
              <span data-l10n="Bilgilerim">Bilgilerim</span>
            </button>
          </div>
        </div>
      </main>
    `, {
        url: 'https://www.lidyachat.com/',
        runScripts: 'outside-only'
    });

    const w = dom.window;
    const d = w.document;

    try {
        if (d.readyState === 'loading') {
            await new Promise(resolve => {
                d.addEventListener(
                    'DOMContentLoaded', resolve, {once:true}
                );
            });
        }

        let clicked = 0;
        let historyOpened = 0;

        w.ErisPaymentAssistance = {
            openHistory() { historyOpened++; }
        };

        const b = d.querySelector('[data-tab="info"]');

        b.addEventListener('click', () => clicked++);

        w.eval(read('menu-buttons-polish.js'));

        Object.defineProperty(d, 'currentScript', {
            configurable: true,
            value: {
                src: 'https://www.lidyachat.com/profile-png-premium.js'
            }
        });

        w.eval(read('profile-png-premium.js'));

        assert.equal(b.querySelector('.emp-icon'), null);
        assert.equal(b.querySelector('.pp-icon'), null);
        assert.equal(b.dataset.lubArt, 'profile-info');
        assert.equal(b.dataset.pngProfile, 'info');
        assert.equal(b.textContent.trim(), 'Bilgilerim');

        const history = d.querySelector(
            '[data-payment-history]'
        );

        assert(history);
        assert.equal(history.dataset.lubArt, 'payments-history');
        assert.equal(history.querySelector('img'), null);

        for (const theme of ['dark', 'light']) {
            d.documentElement.dataset.erisTheme = theme;
            w.dispatchEvent(new w.Event('erischat:theme'));

            await new Promise(resolve => setTimeout(resolve, 0));

            assert.equal(b.dataset.lubArt, 'profile-info');
            assert.equal(b.querySelector('.pp-icon'), null);
            assert.equal(history.querySelector('img'), null);
        }

        b.click();
        history.click();

        assert.equal(clicked, 1);
        assert.equal(historyOpened, 1);

    } finally {
        dom.window.close();
    }
});

test('Legacy home artwork does not cover premium cards', () => {
    assert(read('lidya-menu-premium.js').includes(
        'function art(parent,key){if(parent.dataset.lubArt)'
    ));

    const css = read('profile-fit-v24.css');

    assert(css.includes(
        'background-position:right 6px center,center!important'
    ));

    assert(css.includes('text-align:left!important'));
});
