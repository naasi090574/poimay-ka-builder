const imageKeys=new Set(),assets=[];
const params=new URLSearchParams(location.search),game_id=params.get('game');
let manifest,source;
const path='published/'+encodeURIComponent(game_id)+'/';
const mirrored=new Map();
let withdrawn=false;
function unpack(bytes,slots,info){
 let offset=0;
 const parts=new Map();
 for(const i of slots){
  const size=info.assets[i].bytes;
  if(!Number.isSafeInteger(size)||size<=0)throw Error('Invalid entry');
  parts.set(i,bytes.slice(offset,offset+size));offset+=size
 }
 if(offset!==bytes.byteLength)throw Error('Incomplete package');
 for(const [i,part] of parts)mirrored.set(i,part)
}
async function fetchPackage(url,timeout=45000){
 const response=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(timeout)});
 if(!response.ok)throw Error('Package HTTP '+response.status);
 return response.arrayBuffer()
}
async function openPack(){
 let pending;
 try{pending=parent.firstPack}catch{}
 let bytes=await pending?.catch(()=>null);
 if(!bytes)bytes=await fetchPackage(path+'start.bin?check='+Date.now());
 const size=new DataView(bytes).getUint32(0,true);
 const info=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,size)));
 if(!/^[a-f0-9]{64}$/.test(info.tail))throw Error('Invalid package');
 unpack(bytes.slice(4+size),info.first,info);
 return info
}
async function loadTail(){
 if(!manifest.later?.length)return;
 const bytes=await fetchPackage(path+manifest.tail+'.bin');
 if(!await matches(bytes,{hash:manifest.tail,bytes:bytes.byteLength}))throw Error('Invalid package');
 unpack(bytes,manifest.later,manifest)
}
async function publicationState(){
 try{
  const r=await fetch('https://nhruzmshflvowjrnfbvo.supabase.co/rest/v1/pk_releases?select=published_at&id=eq.'+encodeURIComponent(game_id),{
   headers:{apikey:'sb_publishable_OoXSpxLr2XU3P5EVp2C_yQ_k7B_PMJI'},cache:'no-store',signal:AbortSignal.timeout(2000)
  });
  if(!r.ok)return undefined;
  const rows=await r.json();
  return rows.length?rows[0].published_at:null
 }catch{return undefined}
}
async function selectRelease(){
 // Choose one immutable version BEFORE the session. A late server response
 // must never reload or interrupt a game already running.
 const [info,state]=await Promise.all([openPack().catch(()=>null),publicationState()]);
 if(state===null){withdrawn=true;return null}
 // Keep the currently deployed complete version until the next deployment.
 // A new cloud snapshot alone is not yet a ready static publication.
 if(info)return info;
 // No static package yet: live playback is a startup-only fallback.
 mirrored.clear();
 return rpc('pk_play_manifest',{game_id})
}
const cachePromise=Promise.resolve().then(()=>caches.open('poimay-assets-v1')).catch(()=>null);
async function matches(buffer,meta){
 if(buffer.byteLength!==meta.bytes)return false;
 const hash=await crypto.subtle.digest('SHA-256',buffer);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')===meta.hash
}
async function obtain(order){
 const files=new Map(),cache=await cachePromise;
 const key=i=>new URL('./assets/'+manifest.assets[i].hash,location.href).href;
 async function useMirror(){
  await Promise.all(order.filter(i=>!files.has(i)).map(async i=>{
   const bytes=mirrored.get(i);
   if(bytes&&await matches(bytes,manifest.assets[i]))files.set(i,bytes)
  }))
 }
 await useMirror();
 // Prefer individually verified resources already stored locally.
 if(cache)await Promise.all(order.filter(i=>!files.has(i)).map(async i=>{
  try{
   const hit=await cache.match(key(i));
   if(!hit)return;
   const data=await hit.arrayBuffer();
   if(await matches(data,manifest.assets[i]))files.set(i,data)
  }catch{}
 }));
 if(manifest.tail&&order.some(i=>!files.has(i))){
  await loadTail().catch(()=>loadTail()).catch(()=>{});
  await useMirror()
 }
 // Download missing resources in small batches, before exposing the game.
 // Avoid one potentially huge RPC request for a long game.
 const missing=order.filter(i=>!files.has(i)),batches=[];
 let batch=[],size=0;
 for(const i of missing){
  const n=manifest.assets[i].bytes;
  if(batch.length&&size+n>3*1024*1024){batches.push(batch);batch=[];size=0}
  batch.push(i);size+=n
 }
 if(batch.length)batches.push(batch);
 for(const slots of batches){
  const request=()=>rpc('pk_play_bytes',{game_id,version_at:manifest.version,slots},true);
  const buffer=await request().catch(request);
  let offset=0;
  for(const i of slots){
   const meta=manifest.assets[i],data=buffer.slice(offset,offset+meta.bytes);
   offset+=meta.bytes;
   if(!await matches(data,meta))throw Error('Asset checksum mismatch');
   files.set(i,data)
  }
  if(offset!==buffer.byteLength)throw Error('Unexpected asset size')
 }
 if(cache)for(const [i,data] of files)cache.put(key(i),new Response(data)).catch(()=>{});
 return files
}
async function rpc(name,args,binary=false){
 const response=await fetch('https://nhruzmshflvowjrnfbvo.supabase.co/rest/v1/rpc/'+name,{
  method:'POST',headers:{apikey:'sb_publishable_OoXSpxLr2XU3P5EVp2C_yQ_k7B_PMJI',
   'Content-Type':'application/json',Accept:binary?'application/vnd.poimay.assets':'application/json'},
  body:JSON.stringify(args),signal:AbortSignal.timeout(30000)
 });
 if(!response.ok)throw Error('Playback HTTP '+response.status);
 return binary?response.arrayBuffer():response.json()
}
async function resolveAssets(data){
 const slots=new Set();
 const json=JSON.stringify(data,(_,v)=>{
  if(Number.isInteger(v?.pkAsset)&&!assets[v.pkAsset])slots.add(v.pkAsset);
  return v
 });
 if(slots.size){
  const order=[...slots].sort((a,b)=>a-b);
  const files=await obtain(order);
  for(const slot of order){
   const {type}=manifest.assets[slot];
   const blob=new Blob([files.get(slot)],{type});
   if(/^image\/(png|jpeg|webp|gif)$/i.test(type)){
    assets[slot]=URL.createObjectURL(blob);
    imageKeys.add(assets[slot])
   }else if(/^font\/(ttf|otf|woff2?)$/i.test(type)){
    assets[slot]=await new Promise((resolve,reject)=>{
     const reader=new FileReader();
     reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)
    })
   }else throw Error('Unsupported asset')
  }
 }
 return JSON.parse(json,(_,v)=>Number.isInteger(v?.pkAsset)?assets[v.pkAsset]:v)
}
async function nextRound(t){
 if(t!==token)return;
 idx++;loadRound()
}
async function checkImages(){
 const urls=[...imageKeys];
 for(let i=0;i<urls.length;i+=8){
  await Promise.all(urls.slice(i,i+8).map(async url=>{
   const image=new Image();image.src=url;await image.decode()
  }))
 }
}
async function boot(){
 try{manifest=await selectRelease()}catch(err){
  params.set('viewer','1');
  location.replace('index.html?'+params);return
 }
 if(!manifest){
  playerError($('loadStatus'),'Игра не найдена или снята с публикации. Проверьте ссылку.');
  return
 }
 source=JSON.parse(manifest.data);
 for(const round of source.rounds){
  for(const a of round.decor||[])if(Number.isInteger(a.img))a.img=source.images?.[a.img]
 }
 const {rounds,...common}=source;
 for(const a of common.decor||[])if(Number.isInteger(a.img))a.img=common.images?.[a.img];
 delete common.images;
 // All rounds, illustrations, decorations and fonts are resolved at once.
 // After poimay-ready there are no network requests in round navigation.
 game=validate(await resolveAssets({...common,rounds}));
 document.title=game.title;
 await checkImages();
 await Promise.allSettled(Object.entries(game.type.fonts).map(([id,f])=>installFont(id,f,false)));
 mirrored.clear();
 start(0);
 await prepareField();
 document.documentElement.classList.add('loaded');
 parent.postMessage({type:'poimay-ready',title:game.title},location.origin)
}
boot().catch(err=>{
 console.warn('Game startup failed:',err);
 if(!withdrawn)playerError($('loadStatus'),'Не удалось подготовить все раунды игры. Проверьте соединение и повторите загрузку.')
});
