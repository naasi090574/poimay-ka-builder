const imageKeys=new Set(),assets=[],pendingRounds=new Map();
const params=new URLSearchParams(location.search),game_id=params.get('game');
let manifest,source;
const cachePromise=Promise.resolve().then(()=>caches.open('poimay-assets-v1')).catch(()=>null);
async function matches(buffer,meta){
 if(buffer.byteLength!==meta.bytes)return false;
 const hash=await crypto.subtle.digest('SHA-256',buffer);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')===meta.hash
}
async function obtain(order){
 const cache=await cachePromise,files=new Map();
 const key=i=>new URL('./assets/'+manifest.assets[i].hash,location.href).href;
 if(cache)await Promise.all(order.map(async i=>{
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
 manifest=await rpc('pk_play_manifest',{game_id});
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
 start(0);
 document.documentElement.classList.add('loaded');
 parent.postMessage({type:'poimay-ready',title:game.title},location.origin)
}
boot().catch(err=>{console.warn(err);legacy()});
