/* Local attachment review. File selection never starts an upload. */
(() => {
  'use strict';
  const MIMES={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',mp4:'video/mp4',webm:'video/webm'};
  function tr(key,args=[]){
    return window.LidyaI18n?.format?.(key,args)??
      key.replace(/[{]([0-9]+)[}]/g,
        (_,i)=>String(args[Number(i)]??''));
  }

  function paint(node,key,args=[],attr='textContent'){
    if(!node)return;
    if(window.LidyaI18n?.bindText)
      window.LidyaI18n.bindText(node,key,args,attr);
    else if(attr==='textContent')
      node.textContent=tr(key,args);
    else node.setAttribute(attr,tr(key,args));
  }

  function raw(node,value){
    if(window.LidyaI18n?.rawText)
      window.LidyaI18n.rawText(node,value);
    else node.textContent=value;
  }

  function prepare(file,type,seconds=0){
    const maximum=type==='video'?25*1024*1024:type==='document'?20*1024*1024:12*1024*1024;
    if(!file||!file.size)throw new Error(tr('Dosya boş. Başka bir dosya seçin.'));
    if(file.size>maximum)throw new Error(tr('Dosya en fazla {0} MB olabilir.',[maximum/(1024*1024)]));
    const ext=String(file.name||'').split('.').at(-1).toLowerCase(),mime=String(file.type||'').split(';',1)[0].toLowerCase();
    if(type==='document'){
      if(!/^(pdf|txt|csv|zip|docx|xlsx|pptx)$/.test(ext))throw new Error(tr('PDF, TXT, CSV, ZIP, DOCX, XLSX veya PPTX belgesi seçin.'));
    }else{
      const actual=mime||MIMES[ext];
      if(type==='image'&&!['image/jpeg','image/png','image/webp','image/gif'].includes(actual))throw new Error(tr('JPEG, PNG, WEBP veya GIF fotoğrafı seçin.'));
      if(type==='video'&&!['video/mp4','video/webm'].includes(actual))throw new Error(tr('MP4 veya WEBM videosu seçin.'));
      if(!['image','video'].includes(type))throw new Error(tr('Dosya türü desteklenmiyor.'));
      if(!mime)file=new File([file],file.name,{type:actual,lastModified:file.lastModified});
    }
    if(type==='image'&&![0,10,20,30].includes(seconds)||type!=='image'&&seconds!==0)throw new Error(tr('Geçersiz gönderim süresi.'));
    return file;
  }
  function open({panel,host,file,type,seconds=0,name,valid,send,reselect,closed=()=>{}}){
    file=prepare(file,type,seconds);let alive=true,sending=false,url=null,media=null,invalid=false;
    const content=panel.querySelector('[data-content]'),status=panel.querySelector('[data-status]');panel.dataset.attachmentPreview='';panel.dataset.kind=type;
    content.innerHTML='<p data-preview-target></p><b data-preview-name></b><small data-preview-size></small><p data-preview-duration></p><div data-preview-art></div><label data-preview-caption-label><span data-preview-caption-title>Açıklama (isteğe bağlı)</span><textarea data-preview-caption maxlength="1000" rows="3" placeholder="Bu dosya için bir açıklama yaz…"></textarea><small data-preview-caption-count>0 / 1000</small></label><footer><button type="button" data-preview-cancel>Vazgeç</button><button type="button" data-preview-change>Başka dosya seç</button><button type="button" data-preview-send>Gönder</button></footer>';
    paint(content.querySelector('[data-preview-target]'),
      name?'Gönderilecek sohbet: {0}':'Gönderilecek sohbet: Sohbet',
      [name]);if(file.name)
      raw(content.querySelector('[data-preview-name]'),file.name);
    else paint(content.querySelector('[data-preview-name]'),'Dosya');
    const size=file.size/(1024*1024)<1
      ?(file.size/1024).toFixed(1)+' KB'
      :(file.size/(1024*1024)).toFixed(1)+' MB';

    paint(content.querySelector('[data-preview-size]'),
      {image:'{0} · Fotoğraf',
       video:'{0} · Video',
       document:'{0} · Belge'}[type],[size]);
    paint(content.querySelector('[data-preview-duration]'),
      seconds?'Süreli fotoğraf · {0} saniye · Süre alıcı açtığında başlar.':
      type==='image'?'Normal fotoğraf':
      type==='video'?'Video · En fazla 2 dakika':
      'Belgenin içeriği bu ekranda açılmaz.',[seconds]);
    const labels=[
      ['[data-preview-caption-title]','Açıklama (isteğe bağlı)'],
      ['[data-preview-cancel]','Vazgeç'],
      ['[data-preview-change]','Başka dosya seç'],
      ['[data-preview-send]','Gönder']
    ];

    for(const [selector,key] of labels)
      paint(content.querySelector(selector),key);

    paint(content.querySelector('[data-preview-caption]'),
      'Bu dosya için bir açıklama yaz…',[],'placeholder');

    const sendButton=content.querySelector('[data-preview-send]');
    const caption=content.querySelector('[data-preview-caption]'),captionCount=content.querySelector('[data-preview-caption-count]');
    content.querySelector('[data-preview-caption-label]').hidden=seconds>0;caption.disabled=seconds>0;caption.oninput=()=>{captionCount.textContent=caption.value.length+' / 1000'};
    const update=()=>{panel.dataset.sending=String(sending);panel.querySelectorAll('button').forEach(b=>b.disabled=sending);sendButton.disabled=sending||invalid;caption.disabled=sending||seconds>0};
    function close(){
      if(!alive)return;alive=false;observer.disconnect();window.removeEventListener('pagehide',close);
      if(media){media.onerror=media.onloadedmetadata=null;if(type==='video'){media.pause();media.removeAttribute('src');media.load()}else media.removeAttribute('src')}
      if(url)URL.revokeObjectURL(url);file=null;panel.remove();closed();
    }
    const ensure=()=>{if(!alive)return false;if(!panel.isConnected||!valid()){close();return false}return true};
    const observer=new MutationObserver(()=>{if(alive&&(!panel.isConnected||!host.isConnected||!valid()))close()});
    observer.observe(document.body,{childList:true});observer.observe(host,{attributes:true,attributeFilter:['class','hidden']});window.addEventListener('pagehide',close);
    if(type==='image'||type==='video'){
      url=URL.createObjectURL(file);media=document.createElement(type==='image'?'img':'video');media.src=url;paint(media,type==='image'?'Gönderilecek fotoğraf':
      'Gönderilecek video',[],'aria-label');
      if(type==='image')paint(media,'Gönderilecek fotoğraf',[],'alt');else{media.controls=true;media.preload='metadata';media.playsInline=true;media.onloadedmetadata=()=>{if(!alive)return;invalid=Number.isFinite(media.duration)&&media.duration>120;if(invalid)paint(status,'Video en fazla 2 dakika olabilir. Başka bir video seçin.');update()}};
      media.onerror=()=>{if(alive&&!sending)paint(status,'Önizleme bu cihazda açılamadı. Göndermeden önce dosyanı kontrol edebilirsin.')};content.querySelector('[data-preview-art]').append(media);
    }else{const art=document.createElement('span');art.className='dm-document-review-icon';art.textContent='▤';art.setAttribute('aria-hidden','true');content.querySelector('[data-preview-art]').append(art)}
    content.querySelector('[data-preview-cancel]').onclick=()=>{if(!sending)close()};content.querySelector('[data-preview-change]').onclick=()=>{if(!sending&&ensure()){close();reselect?.()}};
    panel.querySelector('[data-close]').onclick=()=>{if(!sending)close()};const originalKeys=panel.onkeydown;panel.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();if(!sending)close()}else if(sending&&e.key==='Tab')e.preventDefault();else originalKeys?.(e)};
    sendButton.onclick=async()=>{
      if(sending||invalid||!ensure())return;const text=seconds?'':caption.value.trim();if(text.length>1000){paint(status,'Açıklama en fazla 1000 karakter olabilir.');caption.focus();return}sending=true;paint(status,'Dosya gönderiliyor…');if(type==='video')media.pause();update();status.tabIndex=-1;status.focus();
      try{await send(file,text);if(alive)close()}
      catch(e){if(ensure()){sending=false;if(e.message)raw(status,e.message);
    else paint(status,'Gönderilemedi. Dosyan burada; yeniden deneyebilirsin.');update();sendButton.focus()}}
    };
    paint(status,'Kontrol ettikten sonra Gönder düğmesine dokun.');update();sendButton.focus();return {close};
  }
  window.ErisAttachmentPreview={open,prepare};
})();
