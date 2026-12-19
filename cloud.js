'use strict';
const cloud=(()=>{
 const origin='https://nhruzmshflvowjrnfbvo.supabase.co';
 const apikey='sb_publishable_OoXSpxLr2XU3P5EVp2C_yQ_k7B_PMJI';
 const loginKey='poimay:nhruzmshflvowjrnfbvo:auth';
 const session=()=>JSON.parse(localStorage.getItem(loginKey)||'null');
 let auth=null,renewing,queue=Promise.resolve(),syncTimer;
 const owner=()=>auth?.user.id||null;
 const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
 const activeKey=()=>owner()?'active-game:'+owner():'active-game';
 function display(text){
  $('cloudStatus').textContent=text;
  if($('account').open)$('accountNote').textContent=text
 }
 async function request(url,method='GET',body,token){
  const headers={apikey,'Content-Type':'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  if(url.startsWith('/rest/')&&method!=='GET')headers.Prefer='return=representation';
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),120000);
  try{
   const res=await fetch(origin+url,{method,headers,cache:'no-store',signal:controller.signal,body:body?JSON.stringify(body):undefined});
   const raw=await res.text();
   if(!res.ok){
    let msg;try{msg=JSON.parse(raw).msg}catch{}
    const error=Error(msg==='Invalid login credentials'?'Проверь почту и пароль.':
     msg==='Email not confirmed'?'Подтверди почту по ссылке из письма.':
     res.status===409?'Версия игры изменилась. Синхронизируй библиотеку.':
     res.status===401?'Сеанс истёк. Войди снова.':res.status===429?'Слишком много попыток. Попробуй позже.':
     res.status===413?'Игра слишком велика для загрузки. Уменьши изображения.':msg||'Ошибка Supabase ('+res.status+').');
    error.status=res.status;throw error
   }
   return raw?JSON.parse(raw):null
  }finally{clearTimeout(timeout)}
 }
 function remember(value){
  auth={user:{id:value.user.id,email:value.user.email},access_token:value.access_token,refresh_token:value.refresh_token,expires_at:value.expires_at||Date.now()/1000+value.expires_in};
  localStorage.setItem(loginKey,JSON.stringify(auth))
 }
 async function token(){
  if(!owner()||session()?.user.id!==owner())throw Error('Войди в личный кабинет.');
  auth=session();
  if(auth.expires_at<Date.now()/1000+60){
   renewing??=request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:auth.refresh_token}).then(v=>{
    if(session()?.user.id!==v.user.id)throw Error('Войди снова.');
    remember(v)
   }).finally(()=>renewing=null);
   await renewing
  }
  return auth.access_token
 }
 async function api(path,method,body){return request('/rest/v1/'+path,method,body,await token())}
 // Repeated embedded images and fonts are sent once. A snapshot is one atomic read.
 function split(value){
  const assets=[],seen=new Map();
  const data=JSON.stringify(value,(_,v)=>{
   if(typeof v!=='string'||!/^data:(image|font)\//.test(v)||v.length<500)return v;
   if(!seen.has(v)){seen.set(v,assets.length);assets.push(v)}
   return {pkAsset:seen.get(v)}
  });
  return {assets,data}
 }
 async function digest(resources){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(resources));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
 }
 function decode({assets,data}){
  return JSON.parse(data,(_,v)=>v&&Number.isInteger(v.pkAsset)?assets[v.pkAsset]:v)
 }
 async function publicGame(id){
  if(!uuid.test(id))throw Error('Неверная ссылка.');
  const rows=await request('/rest/v1/pk_releases?select=snapshot&id=eq.'+id);
  if(!rows.length)throw Error('Игра не найдена или снята с публикации.');
  return decode(JSON.parse(rows[0].snapshot))
 }
 function serial(fn){
  const task=queue.then(()=>navigator.locks?navigator.locks.request('poimay-sync',fn):fn());queue=task.catch(()=>{});return task
 }
 function localMeta(id,change){
  return write(store=>{
   const r=store.get(metaKey(id));
   r.onsuccess=()=>{if(r.result&&r.result.owner===owner())store.put({...r.result,...change},metaKey(id))}
  })
 }
 async function upload(id,retry=true){
  // Read the revision and its content from one IndexedDB snapshot.
  const store=gameDB.transaction('files').objectStore('files');
  const meta=store.get(metaKey(id)),content=store.get(dataKey(id));
  await new Promise((ok,fail)=>{store.transaction.oncomplete=ok;store.transaction.onabort=()=>fail(store.transaction.error)});
  const info=meta.result,data=content.result;
  if(!owner()||!info||info.owner!==owner()||info.starter)return;
  if(info.conflict)throw Error('В «Моих играх» выбери версию для «'+info.title+'».');
  if(info.revision===info.base&&info.base)return;
  if(!data)throw Error('Не найдены данные игры.');
  const {title,comment,cover,created,modified,revision,base}=info;
  const parts=split({title,comment,cover,created,modified,data});
  const payload=parts.data,resources=JSON.stringify(parts.assets),resourceHash=await digest(resources);
  const changes={revision,payload,updated_at:new Date().toISOString()};
  // Only omit the resource column when the server revision and its hash both match.
  if(!base||info.resourceHash!==resourceHash)changes.resources=resources;
  // Persist the attempted revision before sending. A lost response can
  // otherwise make our own earlier save look like another device's edit.
  if(info.pending&&info.pending!==revision)return reconcile(id,info,retry);
  await localMeta(id,{pending:revision});
  let rows;
  try{
   rows=base?await api('pk_games?id=eq.'+id+'&revision=eq.'+base+'&select=id','PATCH',changes):
    await api('pk_games?select=id','POST',{id,...changes})
  }catch(err){if(err.status!==409)throw err}
  if(!rows?.length)return reconcile(id,{...info,pending:revision},retry);
  await localMeta(id,{base:revision,resourceHash,pending:null,conflict:null})
 }
 async function reconcile(id,info,retry){
  const [row]=await api('pk_games?select=revision&id=eq.'+id);
  const remote=row?.revision;
  if(remote&&remote===info.pending){
   await localMeta(id,{base:remote,pending:null,resourceHash:null,conflict:null});
   if(remote===info.revision)return
  }else if((remote||null)===(info.base||null)){
   await localMeta(id,{pending:null})
  }else{
   await localMeta(id,{conflict:remote||'deleted',pending:null,resourceHash:null});
   throw Error('Выбери версию игры в «Моих играх».')
  }
  if(retry)return upload(id,false);
  throw Error('Отправка не подтверждена. Повтори синхронизацию.')
 }
 let running,retryTimer;
 function retryLater(err){
  display('Локально · '+err.message);
  if(err.status&&err.status<500&&err.status!==429)return;
  clearTimeout(retryTimer);
  retryTimer=setTimeout(background,30000)
 }
 function background(){
  if(!owner()||viewing||running)return;
  running=sync().catch(retryLater).finally(()=>{
   running=null;
   if($('games').open)runAction(()=>renderGames(true))
  })
 }
 function schedule(){
  if(!owner()||viewing)return;
  clearTimeout(syncTimer);display('Сохранено на устройстве · ожидает отправки');
  syncTimer=setTimeout(()=>serial(async()=>{
   let failure;
   for(const g of await catalog()){
    if(g.conflict||g.starter||g.revision===g.base)continue;
    try{await upload(g.id)}catch(err){failure=err}
   }
   if(failure)throw failure;
   display((await catalog()).some(g=>g.conflict)?'Проверь версии в «Моих играх»':'Облако · '+auth.user.email)
  }).catch(retryLater).finally(()=>{
   if($('games').open)runAction(()=>renderGames(true))
  }),1100)
 }
 // Keep an independent draft before replacing either side of a conflict.
 async function backup(info,data,label){
  const copy=record(info.title+' ? '+label,info);
  if(!data||info.owner!==owner())throw Error('Не удалось сохранить обе версии.');
  validate(data);
  await write(store=>insert(store,copy,data,false));
  // Do not change the original cloud draft unless the backup reached the server.
  await upload(copy.id)
 }
 async function remoteGame(row,local){
  const [remote]=await api('pk_games?select=revision,payload,resources&id=eq.'+row.id);
  if(local?.conflict&&remote?.revision!==local.conflict)throw Error('Облачная версия изменилась. Синхронизируй библиотеку и выбери версию снова.');
  if(!remote)throw Error('Облачная игра не найдена.');
  const {title,cover,comment,created,modified,data}=decode({data:remote.payload,assets:JSON.parse(remote.resources)});
  validate(data);
  const info={id:row.id,title:String(title),cover:/^data:image\/(png|webp|jpeg);base64,/.test(cover)?cover:'',comment:String(comment||''),created,modified,
   owner:owner(),resourceHash:await digest(remote.resources),base:remote.revision,revision:remote.revision,published:row.published};
  return {info,data}
 }
 async function download(row,local){
  const {info,data}=await remoteGame(row,local);
  if(local?.conflict)await backup(local,await read(dataKey(local.id)),'местная версия');
  await write(store=>{
   const r=store.get(metaKey(row.id));
   r.onsuccess=()=>{
    if(r.result?.revision!==local?.revision||r.result&&r.result.owner!==owner()||row.id===currentId&&(timer||dirty)){store.transaction.abort();return}
    store.put(info,metaKey(row.id));store.put(data,dataKey(row.id))
   }
  });
  if(row.id===currentId&&!timer&&!dirty){
   game=validate(data);selected=Math.min(selected,game.rounds.length-1);beginEditHistory(currentId);editor();start(selected)
  }
 }
 async function sync(){
  if(!owner())return;
  clearTimeout(syncTimer);clearTimeout(retryTimer);
  return serial(async()=>{
   display('Синхронизация…');
   const local=new Map((await catalog()).map(g=>[g.id,g]));
   const rows=[];
   for(let offset=0;;offset+=200){
    const part=await api('pk_games?select=id,revision,pk_releases(published_at)&order=id&limit=200&offset='+offset);
    rows.push(...part);if(part.length<200)break
   }
   let conflicts=0,failure;
   for(const row of rows){
    const g=local.get(row.id);local.delete(row.id);
    row.published=Date.parse(row.pk_releases?.published_at||row.pk_releases?.[0]?.published_at)||null;
    try{
     if(g&&row.revision===g.pending){
      await localMeta(g.id,{base:g.pending,pending:null,resourceHash:null,published:row.published,conflict:null});
      await upload(g.id)
     }else if(!g||g.base===g.revision&&g.base!==row.revision)await download(row,g);
     else if(row.revision===g.revision)await localMeta(g.id,{base:g.revision,resourceHash:g.base===g.revision?g.resourceHash:null,published:row.published,conflict:null});
     else if(row.revision!==g.base){
      conflicts++;await localMeta(g.id,{conflict:row.revision,resourceHash:null,published:row.published})
     }else{
      await localMeta(g.id,{published:row.published,conflict:null});await upload(g.id)
     }
    }catch(err){failure=err}
   }
   for(const g of local.values()){
    try{
     if(g.base){
      conflicts++;await localMeta(g.id,{conflict:'deleted'})
     }else await upload(g.id)
    }catch(err){failure=err}
   }
   if(failure)throw failure;
   display(conflicts?'Открой «Мои игры». Сверху выделены игры, где нужен твой выбор. Всего — '+conflicts:'Синхронизировано · '+auth.user.email)
  })
 }
 async function resolve(info,keepLocal){
  if(info.conflict!=='deleted'&&!confirm(keepLocal?'Оставить местную версию основной? Облачную сохраним отдельной игрой.':'Оставить облачную версию основной? Местную сохраним отдельной игрой.'))return;
  await serial(async()=>{
   const fresh=await read(metaKey(info.id));
   if(!fresh?.conflict||fresh.conflict!==info.conflict||fresh.revision!==info.revision)throw Error('Обнови список игр.');
   if(keepLocal){
    if(fresh.conflict!=='deleted'){
     const remote=await remoteGame(fresh,fresh);
     await backup(remote.info,remote.data,'облачная версия')
    }
    await localMeta(info.id,{base:info.conflict==='deleted'?null:info.conflict,conflict:null,pending:null,resourceHash:null});
    await upload(info.id)
   }else await download(fresh,fresh)
  });
  await showGames()
 }
 async function publish(id){
  if(!owner())throw Error('Для публикации войди в личный кабинет.');
  display('Подготовка публикации…');
  await flush();
  return serial(async()=>{
   const original=await read(metaKey(id));
   if(!original.owner){
    await write(store=>{
     const r=store.get(metaKey(id));
     r.onsuccess=()=>{
      if(!r.result||r.result.owner){store.transaction.abort();return}
      store.put({...r.result,owner:owner(),starter:false,published:null,localArchive:!!r.result.published},metaKey(id))
     }
    })
   }else if(original.starter)await localMeta(id,{starter:false});
   await upload(id);
   const item=await read(metaKey(id));
   if(item.owner!==owner())throw Error('Сначала перенеси игру в свой кабинет.');
   const data=await read(dataKey(id));playable(data);
   const fonts=Object.values(data.type?.fonts||{});
   if(fonts.length&&!confirm('Лицензии разрешают распространение этих шрифтов в игре?\n'+fonts.map(f=>f.name).join(', ')+'\nОК — опубликовать со шрифтами. Отмена — не публиковать.'))throw Error('Публикация отменена. Для замены выбери стандартный шрифт.');
   const published_at=new Date().toISOString(),snapshot=JSON.stringify(split(data));
   const rows=item.published?await api('pk_releases?id=eq.'+id+'&select=id','PATCH',{published_at,snapshot}):
    await api('pk_releases?select=id','POST',{id,published_at,snapshot});
   if(!rows.length)throw Error('Обнови библиотеку и повтори публикацию.');
   await localMeta(id,{published:Date.parse(published_at)});display('Опубликовано')
  })
 }
 async function remove(id){
  await serial(async()=>{
   await api('pk_releases?id=eq.'+id+'&select=id','DELETE');
   await localMeta(id,{published:null})
  })
 }
 async function erase(info){
  if(!info.owner)return true;
  return serial(async()=>{
   const fresh=await read(metaKey(info.id));
   if(!fresh||fresh.owner!==owner()||fresh.revision!==info.revision||fresh.conflict!==info.conflict)return false;
   if(fresh.conflict==='deleted')return true;
   if(fresh.conflict)return false;
   const rows=await api('pk_games?id=eq.'+info.id+'&select=id&revision=eq.'+(fresh.base||fresh.revision),'DELETE');
   if(rows.length)return true;
   const [remote]=await api('pk_games?select=revision&id=eq.'+info.id);
   if(!remote)return true;
   await localMeta(info.id,{conflict:remote.revision,resourceHash:null});
   return false
  })
 }
 async function migrate(){
  const games=(await allGames()).filter(g=>!g.owner&&!g.starter);
  if(!games.length){display('Все локальные игры уже перенесены.');return}
  if(!confirm('Перенести локальные игры ('+games.length+') в личный кабинет '+auth.user.email+'? Они останутся в браузере для этого аккаунта. Публикации останутся закрытыми до твоей команды.'))return;
  await write(store=>{
   for(const g of games){
    const req=store.get(metaKey(g.id));
    req.onsuccess=()=>{
     if(!req.result||req.result.owner)return;
     store.put({...req.result,owner:owner(),revision:uid(),localArchive:!!req.result.published,published:null},metaKey(g.id))
    }
   }
   if(games.some(g=>g.id===currentId))store.put(currentId,activeKey())
  })
 }
 function account(){
  $('accountForm').hidden=!!owner();$('signedIn').hidden=!owner();
  $('accountNote').textContent=owner()?auth.user.email:'Войди для облачного хранения и публикации. Локальные игры можно перенести после входа.';
  $('account').showModal()
 }
 async function signIn(signup){
  const email=$('email').value.trim(),password=$('password').value;
  if(!$('accountForm').reportValidity())return;
  await flush();
  const path=signup?'/auth/v1/signup?redirect_to='+encodeURIComponent('https://naasi090574.github.io/poimay-ka-builder/'):'/auth/v1/token?grant_type=password';
  const value=await request(path,'POST',{email,password});
  $('password').value='';
  if(!value.access_token){display('Подтверди почту по ссылке в письме, затем вернись сюда и нажми «Войти».');return}
  remember(value);
  try{await migrate()}finally{location.reload()}
 }
 async function signOut(){
  await flush();
  try{await sync()}catch{if(!confirm('Есть несинхронизированные данные. Они сохранятся на устройстве для этого аккаунта. Выйти?'))return}
  try{await request('/auth/v1/logout?scope=local','POST',undefined,await token())}catch{}
  localStorage.removeItem(loginKey);location.reload()
 }
 function setup(){
  auth=session();
  // Confirmation links may include credentials. Never keep them in browser history.
  if(/^#(access_token|error|error_code)=/.test(location.hash)){
   const confirmed=location.hash.startsWith('#access_token=');
   history.replaceState(null,'',location.pathname+location.search);
   display(confirmed?'Почта подтверждена. Войди через «Личный кабинет».':'Ссылка недействительна или устарела.')
  }
  $('cabinet').onclick=account;
  $('closeAccount').onclick=()=>$('account').close();
  const handle=fn=>async e=>{
   e.preventDefault();const button=e.submitter||e.currentTarget;button.disabled=true;
   try{await fn()}catch(err){display(err.message)}finally{button.disabled=false}
  };
  $('accountForm').onsubmit=handle(()=>signIn(false));
  $('signup').onclick=handle(()=>signIn(true));
  $('signout').onclick=handle(signOut);
  $('sync').onclick=handle(sync);
  $('transfer').onclick=handle(async()=>{await flush();await migrate();await sync();$('account').close();await showGames()});
  $('account').onkeydown=e=>e.stopPropagation();
  if(owner())display('Личный кабинет · '+auth.user.email);
  window.addEventListener('online',background);
  window.addEventListener('storage',e=>{
   if(e.key===loginKey&&session()?.user.id!==auth?.user.id)flush().then(()=>location.reload()).catch(err=>display(err.message))
  })
 }
 async function delivery(id,published){
  try{
   const r=await fetch(origin+'/rest/v1/rpc/pk_delivery',{
    method:'POST',headers:{apikey,Authorization:'Bearer '+await token(),'Content-Type':'application/json'},
    body:JSON.stringify({game:id,stamp:new Date(published).toISOString()}),signal:AbortSignal.timeout(4500)
   });
   if(r.status===404)return 'Быстрый запуск ещё не настроен. Доступна резервная сборка по расписанию.';
   if(!r.ok)return 'Ошибка проверки запуска (HTTP '+r.status+').';
   const status=await r.json();
   if(status==='accepted')return Date.now()-published>=600000?'GitHub принял запрос, но сайт не обновился за 10 минут. Проверь журнал сборки.':'GitHub принял запрос на сборку.';
   return status||''
  }catch{return 'Нет связи с сервером публикации.'}
 }
 return {delivery,owner,activeKey,sync,background,setup,schedule,publicGame,publish,remove,erase,resolve,display,account}
})();
