const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const {JSDOM}=require('jsdom');

test('Home legal links TR/AZ',()=>{
  const dom=new JSDOM(
    fs.readFileSync('frontend/erischat-main.html','utf8'),
    {url:'https://www.lidyachat.com',
     runScripts:'outside-only'}
  );

  try{
    const w=dom.window;
    const d=w.document;

    w.eval(fs.readFileSync(
      'frontend/lidya-i18n.js','utf8'
    ));

    const nav=d.querySelector('#home #lidyaHomeLegal');
    assert.ok(nav);

    const visible=()=>[...nav.querySelectorAll('a')]
      .filter(a=>w.getComputedStyle(a).display!=='none')
      .map(a=>a.getAttribute('href'));

    w.LidyaI18n.setLanguage('tr');

    assert.deepEqual(visible(),[
      'https://www.lidyachat.com/privacy.html',
      'https://www.lidyachat.com/terms.html'
    ]);

    console.log('PASS: Turkish legal links');

    w.LidyaI18n.setLanguage('az');

    assert.deepEqual(visible(),[
      'https://www.lidyachat.com/privacy-az.html',
      'https://www.lidyachat.com/terms-az.html'
    ]);

    console.log('PASS: Azerbaijani legal links');

    w.LidyaI18n.setLanguage('tr');
    assert.equal(visible().length,2);

    for(const a of nav.querySelectorAll('a')){
      assert.equal(a.target,'_blank');
      assert.ok(a.relList.contains('noopener'));
      assert.ok(a.relList.contains('noreferrer'));
    }

    assert.ok(d.querySelector('[data-home-privacy]'));

    console.log('PASS: Live language switching');
    console.log('PASS: Secure external links');
    console.log('PASS: Original privacy card preserved');

  }finally{
    dom.window.close();
  }
});
