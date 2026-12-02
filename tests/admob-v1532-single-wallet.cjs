const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');

const source=fs.readFileSync(
 'frontend/shop-expansion-live.js','utf8'
);

const start=source.indexOf(
 ' function rentalPayment(me,price)'
);

const end=source.indexOf(
 ' async function chooseRental(',start
);

assert(start>=0&&end>start);

const context=vm.createContext({});

vm.runInContext(
 source.slice(start,end),context
);

const payment=(normal,total,price)=>
 context.rentalPayment({
   lidya:normal,total_lidya:total
 },price);

const cases=[
 [2700,2705,2700,5],
 [2600,2700,2700,100],
 [2700,2700,2700,0],
 [0,2700,2700,2700],
 [100,105,2700,null],
 [100,90,50,null],
 [-1,100,50,null],
 [100,105,0,null],
 [100,105,5.5,null],
 [100,NaN,50,null]
];

for(const [normal,total,price,expected] of cases){
 const result=payment(normal,total,price);
 assert.equal(
  result===null?null:result.ad_reward_spend,
  expected
 );
}

console.log('PASS: 10 single-wallet payment scenarios');
