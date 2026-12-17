const imageKeys=new Set(),assets=[],pendingRounds=new Map();
const params=new URLSearchParams(location.search),game_id=params.get('game');
let manifest,source;
const path='published/'+encodeURIComponent(game_id)+'/';
const mirrored=new Map();
let tailRequest,withdrawn=false;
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
async function openPack(){
 let pending;
 try{pending=parent.firstPack}catch{}
 const bytes=await (pending||fetch(path+'start.bin',{cache:'no-cache',signal:AbortSignal.timeout(12000)}).then(r=>r.ok?r.arrayBuffer():null));
 if(!bytes)throw Error('No mirror');
 const size=new DataView(bytes).getUint32(0,true);
 const info=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,size)));
 if(!/^[a-f0-9]{64}$/.test(info.tail))throw Error('Invalid package');
 unpack(bytes.slice(4+size),info.first,info);
 return info
}
async function loadTail(){
 const response=await fetch(path+manifest.tail+'.bin',{signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('No remaining package');
 const bytes=await response.arrayBuffer();
 if(!await matches(bytes,{hash:manifest.tail,bytes:bytes.byteLength}))throw Error('Invalid package');
 unpack(bytes,manifest.later,manifest)
}
async function selectRelease(){
 // Check publication changes concurrently. Never wait for the database to show a valid mirror.
 let state,chosen;
 if(params.has('live'))return rpc('pk_play_manifest',{game_id});
 fetch('https://nhruzmshflvowjrnfbvo.supabase.co/rest/v1/pk_releases?select=published_at&id=eq.'+encodeURIComponent(game_id),{
  headers:{apikey:'sb_publishable_OoXSpxLr2XU3P5EVp2C_yQ_k7B_PMJI'},cache:'no-store',signal:AbortSignal.timeout(5000)
 }).then(async r=>{
  if(!r.ok)return;
  const rows=await r.json();
  state=rows.length?rows[0].published_at:null;
  if(state===null){
   withdrawn=true;
   playerError($('loadStatus'),'Игра не найдена или снята с публикации. Проверьте ссылку.')
  }else if(chosen&&Date.parse(state)!==Date.parse(chosen.version)){
   params.set('live','1');
   location.replace('play.html?'+params)
  }
 }).catch(()=>{});
 const info=await openPack().catch(()=>null);
 if(state===null)return null;
 if(info&&(!state||Date.parse(state)===Date.parse(info.version))){
  chosen=info;
  return info
 }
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
 const files=new Map();
 if(manifest.tail&&order.some(i=>!mirrored.has(i))){
  tailRequest??=loadTail().catch(()=>{tailRequest=null});
  await tailRequest
 }
 await Promise.all(order.map(async i=>{
  const bytes=mirrored.get(i);
  if(bytes&&await matches(bytes,manifest.assets[i]))files.set(i,bytes)
 }));
 if(files.size===order.length)return files;
 const cache=await cachePromise;
 const key=i=>new URL('./assets/'+manifest.assets[i].hash,location.href).href;
 if(cache)await Promise.all(order.filter(i=>!files.has(i)).map(async i=>{
  try{
   const hit=await cache.match(key(i));
   if(!hit)return;
   const data=await hit.arrayBuffer();
   if(await matches(data,manifest.assets[i]))files.set(i,data)
  }catch{}
 }));
 const missing=order.filter(i=>!files.has(i));
 if(!missing.length)return files;
 const request=()=>rpc('pk_play_bytes',{game_id,version_at:manifest.version,slots:missing},true);
 const buffer=await request().catch(request);
 let offset=0;
 await Promise.all(missing.map(async i=>{
  const meta=manifest.assets[i],data=buffer.slice(offset,offset+meta.bytes);
  offset+=meta.bytes;
  if(!await matches(data,meta))throw Error('Asset checksum mismatch');
  files.set(i,data);
  if(cache)cache.put(key(i),new Response(data)).catch(()=>{})
 }));
 if(offset!==buffer.byteLength)throw Error('Unexpected asset size');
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
function legacy(){
 params.set('viewer','1');
 location.replace('index.html?'+params)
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
function warmRound(n){
 if(n>=source.rounds.length||pendingRounds.has(n))return;
 pendingRounds.set(n,resolveAssets(source.rounds[n]).then(round=>{
  game.rounds[n]=validate({shared:source.shared,rounds:[round]}).rounds[0];
  return true
 }).catch(()=>false))
}
async function nextRound(t){
 const n=idx+1,status=$('loadStatus');
 const timer=setTimeout(()=>{
  if(t===token){status.textContent='Загружаем следующий раунд…';status.hidden=false}
 },400);
 const ready=await pendingRounds.get(n);
 clearTimeout(timer);
 if(t!==token)return;
 status.hidden=true;
 if(!ready){
  const retry=document.createElement('button');
  retry.textContent='Не удалось загрузить раунд. Повторить';
  retry.onclick=()=>{
   status.hidden=true;
   pendingRounds.delete(n);warmRound(n);nextRound(t)
  };
  status.replaceChildren(retry);status.hidden=false;
  return
 }
 idx=n;loadRound()
}
async function boot(){
 manifest=await selectRelease();
 if(!manifest){
  if(!withdrawn)playerError($('loadStatus'),'Игра не найдена или снята с публикации. Проверьте ссылку.');
  return
 }
 source=JSON.parse(manifest.data);
 for(const round of source.rounds){
  for(const a of round.decor||[])if(Number.isInteger(a.img))a.img=source.images?.[a.img]
 }
 const {rounds,...common}=source;
 for(const a of common.decor||[])if(Number.isInteger(a.img))a.img=common.images?.[a.img];
 delete common.images;
 const first=await resolveAssets({...common,rounds:[rounds[0]]});
 game=validate({...first,rounds:[first.rounds[0],...rounds.slice(1)]});
 document.title=game.title;
 await Promise.allSettled(Object.entries(game.type.fonts).map(([id,f])=>installFont(id,f,false)));
 if(withdrawn)return;
 start(0);
 await prepareField();
 if(withdrawn)return;
 document.documentElement.classList.add('loaded');
 parent.postMessage({type:'poimay-ready',title:game.title},location.origin)
}
boot().catch(err=>{console.warn(err);if(!withdrawn)legacy()});
