const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'../frontend');const read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('V2.5 scoped explore art has two themes, fixed icon zone and state styles',()=>{
 const css=read('explore-fit-v25.css');assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);assert.match(css,/background-size:22px auto,100% 100%/);assert.match(css,/word-break:normal/);assert.match(css,/\[aria-selected="true"\]/);assert.match(css,/\[hidden\].*display:none/);assert.doesNotMatch(css,/\.ec-post-card|\.ec-person-card|\.ec-room-card/);
 for(const t of ['light','dark'])for(const s of ['normal','selected','pressed','disabled','loading']){const p=`${t}/base-tab-${s}.png`;assert.ok(css.includes(p));assert.ok(fs.existsSync(path.join(root,'assets/lidya-button-art-v2',p)));}
 for(const k of ['scroll','family','heart','calendar','star','search','refresh','settings','plus','image'])assert.ok(fs.existsSync(path.join(root,'assets/lidya-button-art-v2/icons',k+'.png')));
 const html=read('erischat-main.html');assert.match(html,/explore-fit-v25\.css\?v=25/);assert.match(html,/profile-fit-v24\.css\?v=ui-v32-24/);assert.match(html,/games-art-v23\.css\?v=23/);
});
