const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');

const read = p => fs.readFileSync('frontend/'+p,'utf8');

test('All five stake steps preserve decrease boundaries', () => {
    const stakes = require('../frontend/games/slot-stakes.js');

    for(const step of stakes.presets){
        stakes.selectStep(step);

        assert.equal(stakes.next(step*3,-1),step*2);
        assert.equal(stakes.next(step*3,1),step*4);
        assert.equal(stakes.next(1,-1),1);
        assert.equal(stakes.next(step,-1),1);
    }
});

for(const game of ['wheel','crash']){
    test(game+' live stake controls and lock', async () => {
        const dom = new JSDOM(
            '<body><section id="game"><div class="lw-stakes"></div></section></body>',
            {
                url:'https://lidya.test/',
                runScripts:'outside-only',
                pretendToBeVisual:true
            }
        );

        const w = dom.window;
        const observers = [];
        const NativeObserver = w.MutationObserver;

        w.MutationObserver = class extends NativeObserver {
            constructor(callback){
                super(callback);
                observers.push(this);
            }
        };

        try{
            w.visualViewport = {height:800};

            w.eval(read('games/slot-stakes.js'));

            w.eval(read('games/nonroom-standard.js').replace(
                'document.currentScript.src',
                '"https://lidya.test/games/nonroom-standard.js"'
            ));

            const root = w.document.querySelector('#game');

            let stake=300, locked=false;

            w.LidyaNonRoom.live(root,{
                game,
                getStake:()=>stake,
                setStake:value=>{stake=value},
                isLocked:()=>locked
            });

            const [minus,plus] = root.querySelectorAll(
                '.nrs-live-bet button'
            );

            w.SlotStakes.selectStep(100);

            minus.click();
            assert.equal(stake,200);

            plus.click();
            assert.equal(stake,300);

            minus.click();
            minus.click();
            minus.click();

            assert.equal(stake,10);
            assert.equal(minus.disabled,true);

            plus.click();
            assert.equal(stake,110);

            locked=true;
            w.LidyaNonRoom.refresh(root);

            minus.click();
            plus.click();

            assert.equal(stake,110);
            assert.equal(minus.disabled,true);
            assert.equal(plus.disabled,true);

        }finally{
            for(const observer of observers){
                observer.disconnect();
            }

            await new Promise(resolve => setImmediate(resolve));

            w.close();
        }
    });
}

test('Minus artwork remains separate from plus',()=>{
    const css=read('lidya-button-art-v2.css');

    assert(css.includes('icons/minus-bet-v1.png'));
    assert(css.includes('icons/plus.png'));

    const png=fs.readFileSync(
        'frontend/assets/lidya-button-art-v2/icons/minus-bet-v1.png'
    );

    assert.equal(png.readUInt32BE(16),128);
    assert.equal(png.readUInt32BE(20),128);
    assert.equal(png[25],6);
});
