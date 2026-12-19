'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
const allowed=new Set('toyShadow enabled strength softness ending window dim again img moved dimLevel scale x y type labels title value width size color weight font italic hidden align spacing leading outline edge shadow shade offsetX offsetY blur backdrop fill alpha radius border line padding picture pictureOn pictureAlpha pictureScale legacyPicture resized always edited task pkAsset round prize bag count wrong hint success missing finish result fonts name data globalFont look alignment main utility machine w h drop plain targetX targetY depth chute toySize toyX toyY noTitle basket columns rows rowGap prizeSize closed mode bottom shelves height opacity glass visible preview left linked right grab sound restart home rig length travel lift order details mount locked cord thickness pincer rail offset shared decor angle bg speed shuffle rounds letter pos items emoji ok reward turn layer images'.split(' '));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const endpoint='https://nhruzmshflvowjrnfbvo.supabase.co/rest/v1/pk_releases?';
const headers={apikey:fs.readFileSync(__dirname+'/cloud.js','utf8').match(/const apikey='(sb_publishable_\w+)'/)[1]};
async function get(query){
 const r=await fetch(endpoint+query,{headers,signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw Error('Release HTTP '+r.status);
 return r.json()
}
async function catalog(){
 const rows=[];
 for(;;){
  const part=await get('select=id,published_at&order=id&limit=100&offset='+rows.length);
  if(!part.length)return rows;
  for(const row of part)if(!/^[a-f0-9-]{36}$/.test(row.id)||!Date.parse(row.published_at))throw Error('Invalid release');
  rows.push(...part)
 }
}
function pack(snapshot,version){
 const {data,assets}=JSON.parse(snapshot);
 // Never export account fields, source filenames or unused binary attachments.
 const doc=JSON.parse(data,function(k,v){
  if(k&&!Array.isArray(this)&&!allowed.has(k)&&!/^font_[a-f0-9]{64}$/.test(k))return undefined;
  if(k==='name'&&this.data)return 'Font';
  if(k==='pkAsset'&&(!Number.isInteger(v)||v<0||v>=assets.length))throw Error('Invalid slot');
  if(typeof v==='string'&&/(?:@|https?:\/\/|sb_secret_|github_pat_|gh[pousr]_|eyJ[\w-]+\.[\w-]+\.|(?:\d[\s()+-]*){10,})/i.test(v)&&!/^font_[0-9a-f]{64}$/.test(v)&&!/^data:(image|font)\//.test(v))throw Error('Review public text');
  return v
 });
 const refs=value=>{
  const ids=new Set();
  JSON.stringify(value,(_,v)=>{if(Number.isInteger(v?.pkAsset))ids.add(v.pkAsset);return v});
  return [...ids].sort((a,b)=>a-b)
 };
 const ids=refs(doc),first=refs({...doc,rounds:doc.rounds.slice(0,1)});
 const later=ids.filter(i=>!first.includes(i));
 const meta=[],files=new Map();
 for(const i of ids){
  const src=assets[i],type=/^data:(image\/(?:png|jpeg|gif|webp)|font\/(?:otf|ttf|woff2?));base64,/i.exec(src)?.[1];
  if(!type)throw Error('Unknown asset');
  const bytes=Buffer.from(src.slice(src.indexOf(',')+1),'base64');
  if(bytes.includes(Buffer.from('Exif\0\0'))||bytes.includes(Buffer.from('http://ns.adobe.com/xap/')))throw Error('Review image metadata');
  meta[i]={type,bytes:bytes.length,hash:hash(bytes)};
  files.set(i,bytes)
 }
 const rest=Buffer.concat(later.map(i=>files.get(i)));
 const info=Buffer.from(JSON.stringify({version,assets:meta,data:JSON.stringify(doc),first,later,tail:hash(rest)}));
 const prefix=Buffer.alloc(4);prefix.writeUInt32LE(info.length);
 return {start:Buffer.concat([prefix,info,...first.map(i=>files.get(i))]),rest,tail:hash(rest)}
}
async function preservePrevious(out,id,failedVersion,reason){
 const dir=out+'/published/'+id;
 fs.mkdirSync(dir,{recursive:true});
 const base='https://naasi090574.github.io/poimay-ka-builder/published/'+id+'/';
 const read=async file=>{
  const r=await fetch(base+file+'?check='+Date.now(),{signal:AbortSignal.timeout(30000)});
  if(file==='ready.json'&&r.status===404)return null;
  if(!r.ok)throw Error('Previous package HTTP '+r.status);
  return Buffer.from(await r.arrayBuffer())
 };
 const raw=await read('ready.json');
 const previous=raw&&JSON.parse(raw);
 if(previous?.version){
  const start=await read('start.bin');
  const info=JSON.parse(start.subarray(4,4+start.readUInt32LE(0)));
  if(start.length!==previous.startBytes||info.version!==previous.version||info.tail!==previous.tail||!/^[a-f0-9]{64}$/.test(info.tail))throw Error('Previous package mismatch');
  fs.writeFileSync(dir+'/start.bin',start);
  if(previous.tailBytes){
   const tail=await read(info.tail+'.bin');
   if(tail.length!==previous.tailBytes||hash(tail)!==info.tail)throw Error('Previous resources mismatch');
   fs.writeFileSync(dir+'/'+info.tail+'.bin',tail)
  }
 }
 fs.writeFileSync(dir+'/ready.json',JSON.stringify({...previous,failedVersion,reason}))
}
async function main(out='_site'){
 const rows=await catalog(),revision=hash(JSON.stringify([process.env.GITHUB_SHA,rows]));
 const url='https://naasi090574.github.io/poimay-ka-builder/revision.txt?check='+Date.now();
 if(process.env.GITHUB_EVENT_NAME==='schedule'){
  const r=await fetch(url);
  if(r.ok&&(await r.text()).trim()===revision)return
 }
 fs.mkdirSync(out);
 for(const f of ['index.html','player.html','play.html','cloud.js','collection.js','gripper.js','button-alignment.js','games.js'])fs.copyFileSync(__dirname+'/'+f,out+'/'+f);
 // Bound peak memory while downloading independent snapshots in parallel.
 const queue=rows.slice();
 async function worker(){
 while(queue.length){
  const {id,published_at}=queue.shift();
  const [row]=await get('select=snapshot,published_at&id=eq.'+id);
  if(row?.published_at!==published_at)throw Error('Publication changed during build');
  let bundle;
  try{bundle=pack(row.snapshot,published_at)}catch(error){
   const reason=error.message==='Review public text'?'text':error.message==='Review image metadata'?'metadata':'assets';
   console.warn('::warning::Release validation failed: '+reason);
   await preservePrevious(out,id,published_at,reason);
   continue
  }
  const {start,rest,tail}=bundle;
  const dir=out+'/published/'+id;
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(dir+'/start.bin',start);
  if(rest.length)fs.writeFileSync(dir+'/'+tail+'.bin',rest);
  fs.writeFileSync(dir+'/ready.json',JSON.stringify({version:published_at,startBytes:start.length,tailBytes:rest.length,tail}));
  console.log('Start and remaining bytes:',start.length,rest.length)
 }
 }
 await Promise.all([worker(),worker()]);
 if(JSON.stringify(rows)!==JSON.stringify(await catalog()))throw Error('Release list changed');
 fs.writeFileSync(out+'/revision.txt',revision);
 if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'deploy=true\n')
}
module.exports={pack,main};
if(require.main===module)main().catch(e=>{console.error('Site build failed:',e.name,/^(Release HTTP|Previous |Publication changed|Release list changed)/.test(e.message)?e.message:'Check release data and connectivity');process.exitCode=1});
