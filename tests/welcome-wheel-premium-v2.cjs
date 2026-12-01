'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),test=require('node:test');
const source=fs.readFileSync('frontend/welcome-wheel-live.js','utf8');
const start=source.indexOf('const premiumThemes='),end=source.indexOf('async function open()',start);assert(start>=0&&end>start);
class Element{constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.style={};this.parent=null;}setAttribute(k,v){this.attrs[k]=String(v);}append(e){if(e.parent)e.parent.children.splice(e.parent.children.indexOf(e),1);e.parent=this;this.children.push(e);}}
const context=vm.createContext({document:{createElementNS:(_,tag)=>new Element(tag)},window:{matchMedia:()=>({matches:true})},setTimeout});

// V1412B: load actual production localization helpers.
const copyStart=source.indexOf('const wheelCopy=');
const copyEnd=source.indexOf('const node=',copyStart);
assert(copyStart>=0&&copyEnd>copyStart);
const copySource=source.slice(copyStart,copyEnd);

vm.runInContext(copySource+source.slice(start,end)+'\nthis.makeWheel=wheel;this.themes=premiumThemes;',context);
const walk=(e,p)=>[...(p(e)?[e]:[]),...e.children.flatMap(x=>walk(x,p))];
const themeRows=[['bronze','male','bronze'],['rose','female','bronze'],['silver','male','silver'],['pearl','female','silver'],['gold','male','gold'],['queen','female','gold'],['dragon','male','gold'],['phoenix','female','gold'],['conqueror','male','gold'],['empress','female','gold']];
const kinds={bronze:['frame','bubble'],silver:['frame','bubble','profile','entrance'],gold:['frame','bubble','profile','entrance','title']};
function fixture(theme,gender,tier){return {theme,name:theme,slots:Array.from({length:8},(_,i)=>{const type=kinds[tier][i%kinds[tier].length];return {slot:i,type,name:'Reward '+i,duration_days:i<4?1:3,probability:[24,20,16,12,10,8,6,4][i]/100,preview_asset:`welcome-premium-v3/welcome_${gender}_${tier}_${type}_v1.svg`}})}}
for(const [theme,gender,tier] of themeRows)test(theme+' renders eight actual rewards and points at each server slot',async()=>{
 const d=fixture(theme,gender,tier),w=context.makeWheel(d);const rotor=walk(w.svg,e=>e.attrs['data-layer']==='rotor')[0],pointer=walk(w.svg,e=>e.attrs['data-layer']==='pointer')[0],hub=walk(w.svg,e=>e.attrs['data-layer']==='medallion')[0];
 assert.equal(rotor,w.group);assert.equal(pointer.parent,w.svg);assert.equal(hub.parent,w.svg);assert.equal(walk(rotor,e=>e.attrs['data-slot']!==undefined).length,8);
 for(const [i,img] of walk(rotor,e=>e.tag==='image').entries())assert.equal(img.attrs.href,'./'+d.slots[i].preview_asset);
 for(let i=0;i<8;i++){await w.spin(i);assert.equal(rotor.style.transform,`rotate(${-i*45}deg)`);assert.equal(w.svg.attrs['data-winning-slot'],String(i));assert.equal(pointer.style.transform,undefined);assert.equal(hub.style.transform,undefined);}
});
test('themes have distinct vector motifs',()=>assert.equal(new Set(Object.values(context.themes).map(t=>t.mark)).size,10));
test('invalid or external prize assets and non-eight-slot responses are rejected',()=>{for(const mutate of [d=>d.slots.pop(),d=>d.slots[0].preview_asset='https://bad.example/a.svg',d=>d.slots[0].slot=9,d=>d.slots[0].type='vip']){const d=fixture('bronze','male','bronze');mutate(d);assert.throws(()=>context.makeWheel(d));}});
test('server slot out of bounds cannot move the wheel',()=>{const w=context.makeWheel(fixture('gold','male','gold'));for(const slot of [-1,8,2.5,'5'])assert.throws(()=>w.spin(slot));assert.equal(w.group.style.transform,'rotate(0deg)');});
test('separate panels use distinct gradient IDs',()=>{const d=fixture('gold','male','gold'),a=context.makeWheel(d),b=context.makeWheel(d);const ai=walk(a.svg,e=>e.attrs.id).map(e=>e.attrs.id),bi=walk(b.svg,e=>e.attrs.id).map(e=>e.attrs.id);assert(ai.length>0);assert(!ai.some(id=>bi.includes(id)));});
test('non-reduced animation has five-plus rotations and updates after completion',async()=>{context.window.matchMedia=()=>({matches:false});context.setTimeout=(fn,ms)=>{assert.equal(ms,2440);fn()};const w=context.makeWheel(fixture('gold','male','gold'));await w.spin(7);assert.equal(w.group.style.transform,'rotate(1845deg)');assert.equal(w.svg.attrs['data-winning-slot'],'7');assert.match(w.group.style.transition,/2400ms/);});
