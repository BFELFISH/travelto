'use strict';
(() => {
  const el = (id) => document.getElementById(id);
  let database;
  async function db() {
    if (database) return database;
    const opening = indexedDB.open('travelto', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('data');
    database = await new Promise((resolve,reject) => {
      opening.onsuccess=()=>resolve(opening.result);
      opening.onerror=()=>reject(opening.error);
    });
    database.onversionchange=()=>{database.close();database=null;};
    database.onclose=()=>{database=null;};
    return database;
  }
  async function run(mode, work) {
    const connection=await db();
    return new Promise((resolve,reject)=>{
      const tx=connection.transaction('data',mode);
      tx.onabort=()=>reject(tx.error);
      try {
        const request=work(tx.objectStore('data'));
        tx.oncomplete=()=>resolve(request?.result??null);
      } catch(e){tx.abort();reject(e);}
    });
  }
  const read=key=>run('readonly',store=>store.get(key));
  const put=(key,value)=>run('readwrite',store=>store.put(value,key));
  const photoId=()=> 'pic-'+crypto.getRandomValues(new Uint32Array(4)).join('-');
  async function getPhoto(id){
    if(id.startsWith('blob:'))return (await fetch(id)).blob();
    const file=await read(id);
    if(!(file instanceof Blob))throw Error('缺少本地照片');
    return file;
  }
  const photoRefs=data=>data.trips.flatMap(t=>[t,...t.stickers]).filter(s=>s.photo);
  let download;
  function clearLink(){
    if(download)URL.revokeObjectURL(download);
    el('download').hidden=true;
  }
  const tell=s=>{el('notice').textContent=s;};
  el('close').onclick=()=>el('tools').close();
  el('tools').onclose=clearLink;
  el('export').onclick=async()=>{
    clearLink();
    el('export').disabled=true;
    try{
      tell('正在整理照片与手记…');
      const data=JSON.parse(await read('book'));
      if(!data){tell('还没有要备份的内容');return;}
      const photos={};
      for(const id of new Set(photoRefs(data).map(s=>s.photo))){
        const file=await getPhoto(id);
        photos[id]=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result);
          reader.onerror=()=>reject(reader.error);
          reader.readAsDataURL(file);
        });
      }
      const blob=new Blob([JSON.stringify({format:'Travelto-1',data,photos})],{type:'application/json'});
      download=URL.createObjectURL(blob);
      const link=el('download');
      link.download='Travelto-'+new Date().toISOString().slice(0,10)+'.json';
      link.href=download;
      link.hidden=false;
      tell('已整理 '+data.trips.length+' 次出游、'+Object.keys(photos).length+' 张照片。请点「下载备份」并保存到文件。');
    }catch{tell('备份未完成，请检查照片和可用空间。');}
    finally{el('export').disabled=false;}
  };
  function validTrip(t){
    const string=x=>typeof x==='string';
    const size=x=>Number.isInteger(x)&&x>0&&x<=99;
    const coord=x=>Number.isFinite(x)&&x>=0&&x<=1;
    return string(t.name)&&string(t.place)&&string(t.journal)&&size(t.days)&&
      (t.departure==null||string(t.departure))&&string(t.scene)&&string(t.style)&&
      t.categories.every(string)&&t.items.every(i=>string(i.name)&&string(i.group)&&size(i.quantity)&&typeof i.packed==='boolean')&&
      t.stickers.every(s=>Number.isInteger(s.icon)&&s.icon>=0&&s.icon<3900&&coord(s.x)&&coord(s.y)&&coord(s.size)&&s.size>0&&
        string(s.text??'')&&[s.dx??0,s.dy??0,s.zoom??1].every(Number.isFinite));
  }
  el('import').onclick=()=>el('file').click();
  el('file').onchange=async()=>{
    const file=el('file').files[0];
    el('file').value='';
    if(!file)return;
    try {
      const {format,data,photos}=JSON.parse(await file.text());
      if(format!=='Travelto-1'||data.version!==2||!Array.isArray(data.trips)||!Array.isArray(data.templates)||
          !data.trips.every(validTrip)||!data.templates.every(validTrip))throw Error('格式错误');
      if(!confirm('导入 '+data.trips.length+' 条足迹？已有足迹和本机修改过的模板会保留。重复导入会产生副本。'))return;
      const ids=new Map(),files=new Map();
      for(const ref of photoRefs(data)){
        if(!ids.has(ref.photo)){
          const src=photos[ref.photo];
          if(typeof src!=='string'||!src.startsWith('data:image/png;base64,'))throw Error('照片格式错误');
          const bytes=Uint8Array.from(atob(src.split(',')[1]),c=>c.charCodeAt(0));
          const id=photoId();
          ids.set(ref.photo,id);
          files.set(id,new Blob([bytes],{type:'image/png'}));
        }
        ref.photo=ids.get(ref.photo);
      }
      const existing=JSON.parse(await read('book'))||{version:2,trips:[],templates:[]};
      existing.trips=existing.trips.concat(data.trips);
      for(const t of data.templates)if(!existing.templates.some(s=>s.scene===t.scene))existing.templates.push(t);
      await run('readwrite',store=>{
        for(const [key,blob] of files)store.put(blob,key);
        store.put(JSON.stringify(existing),'book');
      });
      location.reload();
    }catch{tell('恢复失败，原有记录已保留。请检查备份文件和可用空间。');}
  };
  // iPhone / iPad 走分享面板；桌面和安卓照旧用 <a download>。
  const apple=/iP(hone|ad|od)/.test(navigator.userAgent)||
    (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  let shot;
  function closeShot(){
    if(shot)URL.revokeObjectURL(shot.url);
    shot=null;
    el('shot').hidden=true;
    el('shotImg').removeAttribute('src');
  }
  function showShot(blob,name){
    if(shot)URL.revokeObjectURL(shot.url);
    const file=new File([blob],name+'.png',{type:'image/png'});
    shot={url:URL.createObjectURL(blob),name,file};
    el('shotImg').src=shot.url;
    el('shotImg').alt=name;
    const can=!!navigator.share&&!!navigator.canShare&&navigator.canShare({files:[file]});
    el('shotSave').hidden=!can;
    // 少数版本在独立窗口里会禁掉长按菜单，留一条在新页面里打开的退路。
    el('shotOpen').hidden=can;
    el('shotOpen').href=shot.url;
    el('shotHint').textContent=can
      ? '点「存储到照片」，在系统面板里选「存储图像」；也可以长按图片 →「存储到照片」。'
      : '长按上面这张图，选择「存储到照片」；不行就「在新页面打开」再长按。';
    el('shot').hidden=false;
  }
  el('shotSave').onclick=async()=>{
    if(!shot)return;
    try{
      await navigator.share({files:[shot.file],title:shot.name});
      closeShot();
    }catch(error){
      if(error.name==='AbortError')return;
      el('shotHint').textContent='系统没有打开分享面板，请长按图片 →「存储到照片」。';
    }
  };
  el('shotClose').onclick=closeShot;
  window.travelto={
    readBook:()=>read('book'),
    writeBook:json=>put('book',json),
    temporary:bytes=>URL.createObjectURL(new Blob([bytes],{type:'image/png'})),
    savePhoto:async url=>{
      const blob=await getPhoto(url),id=photoId();
      await put(id,blob);
      return id;
    },
    deletePhoto:id=>run('readwrite',store=>{if(id.startsWith('pic-'))store.delete(id);}),
    photoBytes:async id=>new Uint8Array(await (await getPhoto(id)).arrayBuffer()),
    share:async text=>{
      try {await navigator.share({text});}
      catch(e){if(e.name!=='AbortError')throw e;}
    },
    // iOS 既不认 <a download>，也不能把图片直接写进「照片」：改成
    // 弹层里点「存储到照片」走系统分享的「存储图像」，或长按图片保存。
    download:(bytes,name)=>{
      const blob=new Blob([bytes],{type:'image/png'});
      if(apple){showShot(blob,name);return '';}
      const url=URL.createObjectURL(blob);
      const link=document.createElement('a');
      link.href=url;link.download=name+'.png';
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),4000);
      return '浏览器下载目录';
    },
    tools:()=>{tell('');el('tools').showModal();checkCache();}
  };
  const state=s=>{el('state').textContent=s;};
  const checkCache=()=>{
    if(navigator.serviceWorker?.controller)navigator.serviceWorker.controller.postMessage('status');
  };
  if('serviceWorker' in navigator && isSecureContext){
    const sw=navigator.serviceWorker;
    sw.addEventListener('message',e=>{if(e.data?.travelto)state(e.data.travelto);});
    sw.addEventListener('controllerchange',checkCache);
    sw.register('./offline.js',{updateViaCache:'none'}).then(reg=>{
      if(!reg.active)state('正在下载离线包，请保持联网。');
      const worker=reg.installing;
      worker?.addEventListener('statechange',()=>{if(worker.state==='redundant'&&!reg.active)state('缓存未完成，请联网刷新后重试。');});
      return sw.ready;
    }).then(checkCache).catch(()=>state('离线包未就绪，请联网刷新后重试。'));
    navigator.storage?.persist?.().catch(()=>{});
  }else state('此环境不支持离线安装，请使用 HTTPS 或本机地址。');
  window.addEventListener('flutter-first-frame',()=>el('boot')?.remove(),{once:true});
})();
