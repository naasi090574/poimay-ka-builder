'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {pack,main}=require('./mirror.cjs');
const id='11111111-2222-4333-8444-555555555555';
const snapshot=title=>JSON.stringify({
 data:JSON.stringify({title,owner_id:'private',draft:'private',toyShadow:{enabled:true,strength:41,size:112,softness:78},rounds:[
  {items:[{img:{pkAsset:1}}]},{items:[{img:{pkAsset:0}},{img:{pkAsset:1}}]}
 ]}),
 assets:['later','first','private'].map(s=>'data:image/webp;base64,'+Buffer.from(s).toString('base64'))
});
test('preserves asset bytes and rejects sensitive text',()=>{
 const {start,rest}=pack(snapshot('game'),'v1');
 const size=start.readUInt32LE(0);
 assert.equal(start.slice(size+4).toString(),'first');
 assert.equal(rest.toString(),'later');
 const info=JSON.parse(start.subarray(4,size+4));
 assert.deepEqual(JSON.parse(info.data).toyShadow,{enabled:true,strength:41,size:112,softness:78});
 assert(!start.includes('private'));
 assert.throws(()=>pack(snapshot('example@example.org'),'v2'));
});
test('publish, update, unchanged, withdraw, database unavailable',async t=>{
 const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'poimay-'));
 const previous=global.fetch;
 const env={...process.env};
 t.after(()=>{global.fetch=previous;process.env=env;fs.rmSync(dir,{recursive:true,force:true})});
 delete process.env.GITHUB_OUTPUT;
 process.env.GITHUB_EVENT_NAME='push';
 let rows=[{id,published_at:'2026-01-01T00:00:00Z'}],title='first version';
 global.fetch=async url=>{
  if(url.includes('revision.txt?'))return new Response(fs.readFileSync(dir+'/b/revision.txt'));
  const u=new URL(url);
  if(u.pathname.includes('/published/'))return new Response(fs.readFileSync(dir+'/b/published/'+id+'/'+u.pathname.split('/').pop()));
  assert.equal(u.pathname,'/rest/v1/pk_releases');
  if(u.searchParams.has('id'))return Response.json([{...rows[0],snapshot:snapshot(title)}]);
  return Response.json(rows.slice(Number(u.searchParams.get('offset'))))
 };
 const path='/published/'+id+'/start.bin';
 await main(dir+'/a');assert(fs.readFileSync(dir+'/a'+path).includes(title));
 assert.equal(JSON.parse(fs.readFileSync(dir+'/a/published/'+id+'/ready.json')).version,rows[0].published_at);
 title='updated version';rows[0].published_at='2026-02-01T00:00:00Z';
 await main(dir+'/b');assert(fs.readFileSync(dir+'/b'+path).includes(title));
 assert.equal(JSON.parse(fs.readFileSync(dir+'/b/published/'+id+'/ready.json')).version,rows[0].published_at);
 process.env.GITHUB_EVENT_NAME='schedule';
 await main(dir+'/c');assert(!fs.existsSync(dir+'/c'));
 title='blocked@example.org';rows[0].published_at='2026-03-01T00:00:00Z';
 await main(dir+'/bad');
 assert.deepEqual(fs.readFileSync(dir+'/bad'+path),fs.readFileSync(dir+'/b'+path));
 const rejected=JSON.parse(fs.readFileSync(dir+'/bad/published/'+id+'/ready.json'));
 assert.equal(rejected.failedVersion,rows[0].published_at);
 assert.equal(rejected.reason,'text');
 assert.equal(fs.readFileSync(dir+'/bad/published/'+id+'/'+rejected.tail+'.bin').toString(),'later');
 rows=[];await main(dir+'/d');assert(!fs.existsSync(dir+'/d'+path));
 assert(fs.existsSync(dir+'/d/player.html'));
 global.fetch=async()=>new Response('',{status:503});
 await assert.rejects(main(dir+'/e'));assert(!fs.existsSync(dir+'/e'))
});

test('all twelve rounds are prepared before ready; Supabase offline and no later fetches', async()=>{
 const vm=require('node:vm'),{webcrypto}=require('node:crypto');
 const data={title:'Test',type:{fonts:{}},rounds:Array.from({length:12},(_,i)=>({items:[{img:{pkAsset:i}}]}))};
 const assetStrings=data.rounds.map((_,i)=>'data:image/webp;base64,'+Buffer.from('toy '+i).toString('base64'));
 const version='2026-01-01T00:00:00Z',bundle=pack(JSON.stringify({data:JSON.stringify(data),assets:assetStrings}),version);
 let resolve,reject;
 const ready=new Promise((res,rej)=>{resolve=res;reject=rej});
 const calls=[];
 const context=vm.createContext({
  location:{search:'?game='+id,href:'http://localhost/play.html?game='+id,origin:'http://localhost'},
  URL,URLSearchParams,Blob,TextDecoder,DataView,Uint8Array,AbortSignal,Response,crypto:webcrypto,
  caches:{open:async()=>null},console,
  Image:class{async decode(){}},
  fetch:async url=>{
   calls.push(String(url));
   if(String(url).includes('supabase.co'))throw Error('offline');
   if(new URL(url,'http://localhost').pathname.endsWith('/start.bin'))return new Response(bundle.start);
   if(String(url).endsWith('/'+bundle.tail+'.bin'))return new Response(bundle.rest);
   throw Error('unexpected network request')
  },
  document:{documentElement:{classList:{add(){}}}},
  parent:{postMessage:message=>message.type==='poimay-ready'&&resolve()},
  game:null,idx:0,token:1,validate:x=>x,start(){},loadRound(){},prepareField:async()=>{},
  installFont:async()=>{},playerError:(_,message)=>reject(Error(message)),$:()=>({})
 });
 vm.runInContext(fs.readFileSync('stream.js','utf8'),context);
 await ready;
 assert.equal(context.game.rounds.length,12);
 assert(context.game.rounds.every(r=>r.items[0].img.startsWith('blob:')));
 assert(calls.some(url=>url.endsWith(bundle.tail+'.bin')));
 const n=calls.length;
 // No network access at all while advancing through the prepared rounds.
 context.fetch=()=>{throw Error('network must not be used')};
 for(let i=1;i<12;i++){
  await vm.runInContext('nextRound(token)',context);
  assert.equal(context.idx,i)
 }
 assert.equal(calls.length,n)
});
