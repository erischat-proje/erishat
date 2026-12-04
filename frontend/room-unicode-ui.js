(() => {
  'use strict';

  const small = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢı';
  const plain = 'abcdefghijklmnopqrstuvwyzi';

  const map = new Map(
    Array.from(small).map(
      (c,i)=>[c,plain[i]]
    )
  );

  function key(value) {
    const source=Array.from(
      String(value??'')
    ).map(c=>{
      const cp=c.codePointAt(0);

      if(cp>=0x1F170&&cp<=0x1F189)
        return String.fromCharCode(
          cp-0x1F170+65
        );

      if(cp>=0x1F130&&cp<=0x1F149)
        return String.fromCharCode(
          cp-0x1F130+65
        );

      return c;
    }).join('').normalize('NFKD');

    return Array.from(source)
      .map(c=>map.get(c)??c)
      .join('')
      .toLowerCase()
      .replace(/ə/g,'e')
      .replace(/ß/g,'ss')
      .replace(/ς/g,'σ')
      .replace(/[\u115f\u1160\u3164\uffa0]/gu,'')
      .replace(/[^\p{L}\p{N}]/gu,'');
  }

  function matches(name,query) {
    const raw=String(name??'');
    const needle=String(query??'').trim();

    if(!needle)return true;

    if(raw.toLocaleLowerCase('tr-TR').includes(
      needle.toLocaleLowerCase('tr-TR')
    ))return true;

    const a=key(raw),b=key(needle);

    return !!b&&a.includes(b);
  }

  function mark(node) {
    if(!node)return node;

    node.removeAttribute('data-l10n');

    node.classList.add(
      'lidya-room-unicode-name'
    );

    node.setAttribute('dir','auto');

    node.setAttribute(
      'title',
      node.textContent||''
    );

    return node;
  }

  const style=document.createElement('style');

  style.textContent=`
    .lidya-room-unicode-name {
      unicode-bidi:isolate;
      overflow-wrap:anywhere;
      min-width:0;
      max-width:100%;
    }

    #roomV3Name,
    #newRoomName,
    #erisDirectRoomName,
    #ehRoomName {
      unicode-bidi:isolate;
    }
  `;

  document.head.append(style);

  window.LidyaRoomUnicode=Object.freeze({
    key,matches,mark
  });

})();
