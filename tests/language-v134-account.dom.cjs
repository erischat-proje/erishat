const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
const dom=new JSDOM(
  '<section id="profile"><div class="profile"></div>'+
  '<div id="erisProfileHub"><div class="eph-tabs"></div></div></section>',
  {url:'https://test.invalid',runScripts:'outside-only'}
);

const w=dom.window,d=w.document;
const actions=[];

let accounts=[
  {id:'1',nickname:'Ayarlar',public_id:'1234567890'},
  {id:'2',nickname:'Gizlilik',public_id:'1234567891'}
];

w.ErisAuth={
  user:accounts[0],
  rememberedAccounts:()=>accounts,
  switchAccount:async id=>{
    actions.push(['switch',id]);
    return false;
  },
  openAccountLogin:(host,account)=>{
    actions.push(['verify',account.id]);
  },
  forgetAccount:id=>{
    actions.push(['forget',id]);
    accounts=accounts.filter(a=>a.id!==id);
  },
  cancelAccountLogin:()=>{},
  logout:async()=>actions.push(['logout'])
};

const tick=()=>new Promise(r=>setTimeout(r,25));

try{

for(const file of [
  'lidya-i18n.js','session-ui-live.js'
]){
  w.eval(fs.readFileSync(
    'frontend/'+file,'utf8'
  ));
}

w.LidyaI18n.setLanguage('az');
await tick();

d.querySelector('[data-account-action=switch]').click();
await tick();

const picker=d.querySelector('#erisAccountPicker');
assert.ok(picker);

assert.equal(
  picker.querySelector('h2').textContent,
  'Qeyd edilmiş hesablar'
);

assert.match(picker.textContent,/ən çox 5 hesab/);

console.log('PASS: AZ account picker');

assert.equal(
  picker.querySelector('.eris-picker-copy b').textContent,
  'Ayarlar'
);

assert.match(
  picker.textContent,
  /Aktiv hesab · ID: 1234567890/
);

console.log('PASS: Account identity preserved');

w.LidyaI18n.setLanguage('tr');

assert.equal(
  picker.querySelector('h2').textContent,
  'Kayıtlı hesaplar'
);

w.LidyaI18n.setLanguage('az');

assert.equal(actions.length,0);

console.log('PASS: Language change causes no account action');

assert.equal(
  picker.querySelectorAll('.eris-picker-select')[0]
    .getAttribute('aria-current'),
  'true'
);

console.log('PASS: Active account preserved');

picker.querySelectorAll('.eris-picker-select')[1].click();

await tick();

assert.deepEqual(actions,[
  ['switch','2'],['verify','2']
]);

assert.match(
  picker.querySelector('.eris-picker-status').textContent,
  /ilkin təsdiqini/
);

console.log('PASS: Account verification fallback');

assert.equal(w.ErisAuth.user.id,'1');

console.log('PASS: Current account unchanged before verification');

picker.querySelectorAll('.eris-picker-remove')[1].click();

assert.deepEqual(actions.at(-1),['forget','2']);
assert.equal(accounts.length,1);

console.log('PASS: Exact account removed from local list');

picker.querySelector('.eris-picker-close').click();

assert.equal(d.querySelector('#erisAccountPicker'),null);
assert.equal(actions.some(a=>a[0]==='logout'),false);

console.log('PASS: Closing picker does not logout');

console.log('=== AZ ACCOUNT TESTS 8/8 PASS ===');

}finally{
  dom.window.close();
}
})().catch(e=>{
  console.error(e);
  process.exit(1);
});
