const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const s=fs.readFileSync('frontend/visual-layout.js','utf8');
const a=s.indexOf('async function describe(key)');
const b=s.indexOf('const properties=',a);
assert(a>=0&&b>a);

class Image{
  set src(value){
    this.naturalWidth=value.includes('_bubble_')?640:512;
    this.naturalHeight=value.includes('_bubble_')?240:512;
    queueMicrotask(()=>this.onload());
  }
}

const describe=new Function(
  'Image','window','clean','manifest','pending','metadata','wheelGeometry','url',
  s.slice(a,b)+'\nreturn describe;'
)(Image,{},k=>k,Promise.resolve(),new Map(),new Map(),()=>null,k=>k);

for(const gender of ['male','female']){
  for(const tier of ['bronze','silver','gold']){
    test(gender+' '+tier+' frame geometry',async()=>{
      const m=await describe(`welcome_${gender}_${tier}_frame_v1`);
      const {x,y,diameter:d}=m.aperture;
      assert(d>=.50&&d<=.85);
      assert(x-d/2>=0&&x+d/2<=1);
      assert(y-d/2>=0&&y+d/2<=1);
    });
  }
}

for(const gender of ['male','female']){
  for(const tier of ['bronze','silver','gold']){
    test(gender+' '+tier+' bubble geometry',async()=>{
      const m=await describe(`welcome_${gender}_${tier}_bubble_v1`);
      assert.equal(m.fill,true);
      assert.match(m.ink,/^#[0-9a-f]{6}$/i);
      assert.equal(m.slice.length,4);
      assert(m.slice.every(n=>n>0));
      assert(m.slice[0]+m.slice[2]<m.height);
      assert(m.slice[1]+m.slice[3]<m.width);
      assert.deepEqual(m.border_cap,[24,38,24,38]);
    });
  }
}
