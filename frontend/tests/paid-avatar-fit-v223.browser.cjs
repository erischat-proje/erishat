'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(
  path.join(root, file), 'utf8'
);

const source = read('stories-live.js');

const storyStyle = source.match(
  /style\.textContent\s*=\s*("(?:\\.|[^"\\])*")/
);

assert(storyStyle, 'Story CSS missing');

const css = [
  JSON.parse(storyStyle[1]),
  read('explore-lidya.css'),
  read('visual-layout.css'),
  read('nobility.css'),
  read('home-rooms-strip-v1.css'),
  read('game-ranking.css'),
  read('paid-avatar-fit-v22.css')
].join('\n');

const sizes = [
  [720, 1280],
  [1280, 720],
  [720, 720]
];

async function main() {
  const browser = await chromium.launch({
    headless: true
  });

  let passed = 0;

  try {
    for (const theme of ['light', 'dark']) {
      for (const viewport of [320, 393, 480]) {
        const page = await browser.newPage({
          viewport: {
            width: viewport,
            height: 850
          },
          deviceScaleFactor: 2
        });

        try {
          await page.route(
            'https://avatar.test/**',
            route => {
              const u = new URL(
                route.request().url()
              );

              const w = Number(
                u.searchParams.get('w')
              ) || 720;

              const h = Number(
                u.searchParams.get('h')
              ) || 720;

              return route.fulfill({
                contentType: 'image/svg+xml',
                body: `<svg xmlns="http://www.w3.org/2000/svg"
                  width="${w}" height="${h}">
                  <rect width="100%" height="100%"
                    fill="#b28b46"/>
                  <circle cx="${w/2}" cy="${h/2}"
                    r="${Math.min(w,h)/3}"
                    fill="#63492f"/>
                </svg>`
              });
            }
          );

          for (const [w,h] of sizes) {
            const img =
              'https://avatar.test/v1/custom-avatar/image/' +
              '12345678-1234-4234-8234-123456789012' +
              `?w=${w}&h=${h}`;

            await page.setContent(`
              <!doctype html>
              <html data-eris-theme="${theme}">
              <head>
              <style>
              body {
                margin: 20px;
                --ui-panel: #eee0c5;
                --ui-button: #b28b46;
                --ui-gold: #b28b46;
                --ui-line: #876b42;
                --ui-danger-bg: #62452a;
                --lydia-panel: #eee0c5;
                --lydia-gold: #b28b46;
                --lydia-bronze: #62452a;
              }
              .fixture {
                margin: 12px;
              }
              .ec-social-avatar,
              .ec-comment-avatar,
              .eris-mini-portrait,
              .personal-fan-avatar,
              .dm-message-portrait {
                width: 48px;
                height: 48px;
                position: relative;
                display: grid;
              }
              .fixture > img {
                width: 100%;
                height: 100%;
              }
              .visual-portrait {
                width: 80px;
                height: 80px;
                position: relative;
              }
              .seat-ava {
                width: 44px;
                height: 44px;
              }
              .lca-preview {
                display: grid;
                width: 108px;
                height: 108px;
              }
              </style>
              <style>${css}</style>
              </head>
              <body>
                <div id="explore">
                  <span class="eris-story-face fixture"
                    data-check="story">
                    <img class="eris-story-avatar-image"
                      src="${img}">
                  </span>

                  <span class="eris-story-face fixture
                    lidya-social-royal-portrait"
                    data-check="royal-story">
                    <img src="${img}">
                    <img class="lidya-social-royal-frame"
                      src="https://avatar.test/frame.svg">
                  </span>

                  <span class="ec-person-avatar fixture"
                    data-check="discovery">
                    <img class="ec-discovery-avatar-img"
                      src="${img}">
                  </span>

                  <span class="ec-social-avatar fixture"
                    data-check="feed">
                    <img src="${img}">
                  </span>

                  <span class="ec-comment-avatar fixture"
                    data-check="comment">
                    <img src="${img}">
                  </span>
                </div>

                <div id="lidyaHomeRoomsV1">
                  <span class="lhr-avatar fixture"
                    data-check="live-room">
                    <img src="${img}">
                  </span>
                </div>

                <span class="eris-mini-portrait fixture"
                  data-check="mini-profile">
                  <img src="${img}">
                </span>

                <span class="dm-message-portrait fixture"
                  data-check="dm">
                  <img src="${img}">
                </span>

                <span class="personal-fan-avatar fixture"
                  data-check="fan-ranking">
                  <img src="${img}">
                </span>

                <div class="visual-portrait fixture"
                  style="--art-avatar-size:70%"
                  data-check="measured-frame">
                  <img class="visual-art-avatar"
                    src="${img}">
                  <img class="visual-art-frame"
                    src="https://avatar.test/frame.svg">
                </div>

                <div class="lca-preview fixture"
                  data-check="upload-preview">
                  <img src="${img}">
                </div>

                <div class="seat-ava"
                  id="room-seat"
                  style="background-image:url('${img}')">
                </div>

                <div id="admin-preview">
                  <img width="120" src="${img}">
                </div>

              </body>
              </html>
            `);

            await page.evaluate(async () => {
              await Promise.all(
                [...document.images].map(
                  image => image.decode()
                )
              );
            });

            const results = await page.evaluate(() =>
              [...document.querySelectorAll(
                '[data-check]'
              )].map(parent => {
                const image = parent.querySelector(
                  'img[src*="/custom-avatar/image/"]'
                );

                const p = parent.getBoundingClientRect();
                const r = image.getBoundingClientRect();
                const c = getComputedStyle(image);

                return {
                  name: parent.dataset.check,
                  loaded: image.naturalWidth > 0,
                  square:
                    Math.abs(r.width-r.height) <= 1,
                  inside:
                    r.left >= p.left-1 &&
                    r.top >= p.top-1 &&
                    r.right <= p.right+1 &&
                    r.bottom <= p.bottom+1,
                  cover: c.objectFit === 'cover',
                  radius: c.borderRadius === '50%',
                  centered:
                    Math.abs(
                      r.left+r.width/2 -
                      p.left-p.width/2
                    ) <= 1 &&
                    Math.abs(
                      r.top+r.height/2 -
                      p.top-p.height/2
                    ) <= 1
                };
              })
            );

            for (const row of results) {
              for (const [key,value] of Object.entries(row)) {
                if (key === 'name') continue;

                assert.equal(
                  value, true,
                  `${row.name} ${key} ${theme} ` +
                  `${viewport}px ${w}x${h}`
                );
              }
              passed++;
            }

            const frame = await page.evaluate(() => {
              const frame = document.querySelector(
                '.lidya-social-royal-frame'
              );

              const admin = document.querySelector(
                '#admin-preview img'
              );

              const seat = document.getElementById(
                'room-seat'
              );

              return {
                frameFit:
                  getComputedStyle(frame).objectFit,
                frameClip:
                  getComputedStyle(frame).clipPath,
                adminClip:
                  getComputedStyle(admin).clipPath,
                seatFit:
                  getComputedStyle(seat).backgroundSize
              };
            });

            assert.equal(frame.frameFit, 'contain');
            assert.equal(frame.frameClip, 'none');
            assert.equal(frame.adminClip, 'none');
            assert.equal(frame.seatFit, 'cover');

            const geometry = await page.evaluate(() => {
              const measure = selector => {
                const el = document.querySelector(selector);
                const r = el.getBoundingClientRect();
                const css = getComputedStyle(el);
                return {
                  width: r.width,
                  height: r.height,
                  innerWidth: el.clientWidth,
                  innerHeight: el.clientHeight,
                  x: r.left+r.width/2,
                  y: r.top+r.height/2,
                  clip: css.clipPath,
                  fit: css.objectFit,
                  position: css.objectPosition
                };
              };

              return {
                parent: measure(
                  '[data-check="measured-frame"]'
                ),
                avatar: measure(
                  '.visual-art-avatar'
                ),
                frame: measure(
                  '.visual-art-frame'
                ),
                royalParent: measure(
                  '[data-check="royal-story"]'
                ),
                royalAvatar: measure(
                  '[data-check="royal-story"] img:first-child'
                ),
                seat: getComputedStyle(
                  document.getElementById('room-seat')
                ).backgroundPosition
              };
            });

            assert(
              Math.abs(
                geometry.avatar.width -
                geometry.parent.width * 0.70
              ) <= 1,
              'Measured avatar opening changed'
            );

            assert(
              Math.abs(
                geometry.frame.width -
                geometry.parent.width
              ) <= 1,
              'Decorative frame width changed'
            );

            assert.equal(
              geometry.frame.clip, 'none'
            );

            assert.equal(
              geometry.frame.fit, 'contain'
            );

            assert(
              Math.abs(
                geometry.avatar.x-geometry.parent.x
              ) <= 1
            );

            assert(
              Math.abs(
                geometry.avatar.y-geometry.parent.y
              ) <= 1
            );

            const royalExpectedWidth =
              geometry.royalParent.innerWidth * 0.78;

            const royalExpectedHeight =
              geometry.royalParent.innerHeight * 0.78;

            assert(
              Math.abs(
                geometry.royalAvatar.width -
                royalExpectedWidth
              ) <= 1,
              'Royal avatar width: ' +
              JSON.stringify(geometry)
            );

            assert(
              Math.abs(
                geometry.royalAvatar.height -
                royalExpectedHeight
              ) <= 1,
              'Royal avatar height: ' +
              JSON.stringify(geometry)
            );

            assert(
              Math.abs(
                geometry.royalAvatar.x -
                geometry.royalParent.x
              ) <= 1,
              'Royal avatar horizontal alignment'
            );

            assert(
              Math.abs(
                geometry.royalAvatar.y -
                geometry.royalParent.y
              ) <= 1,
              'Royal avatar vertical alignment'
            );

            assert.equal(
              geometry.seat, '50% 50%'
            );

            passed += 8;

            passed += 4;
          }

          console.log(
            `PASS: ${theme} ${viewport}px ` +
            'portrait geometries'
          );

        } finally {
          await page.close();
        }
      }
    }

    console.log(
      `PASS: ${passed} browser verification groups`
    );
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
