'use strict';
// Reuse the existing store without upgrading or rewriting the legacy draft and font entries.
let gameDB,currentId,writing=Promise.resolve(true),dirty=false;
const uid=()=>crypto.randomUUID();
const metaKey=id=>'game-meta:'+id, dataKey=id=>'game-data:'+id;
function read(key){
 return new Promise((resolve,reject)=>{
  const req=gameDB.transaction('files').objectStore('files').get(key);
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error)
 })
}
function write(apply){
 return new Promise((resolve,reject)=>{
  const tx=gameDB.transaction('files','readwrite');
  tx.oncomplete=()=>resolve(true);
  tx.onabort=()=>reject(tx.error||Error('Не удалось записать игру.'));
  try{apply(tx.objectStore('files'))}catch(err){tx.abort();reject(err)}
 })
}
async function catalog(){
 return (await allGames()).filter(g=>(g.owner||null)===cloud.owner())
}
function allGames(){
 return new Promise((resolve,reject)=>{
  const req=gameDB.transaction('files').objectStore('files').getAll(IDBKeyRange.bound(metaKey(''),metaKey('~')));
  req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.modified-a.modified));
  req.onerror=()=>reject(req.error)
 })
}
function record(title,source={}){
 const now=Date.now();
 return {id:uid(),owner:cloud.owner(),revision:uid(),title:title||'Новая игра',comment:source.comment||'',cover:source.cover||'',created:now,modified:now}
}
function insert(store,info,data,active){
 store.add(info,metaKey(info.id));store.add(data,dataKey(info.id));
 if(active)store.put(info.id,cloud.activeKey())
}
function patch(store,id,changes){
 const req=store.get(metaKey(id));
 req.onsuccess=()=>{
  if(!req.result){store.transaction.abort();return}
  store.put({...req.result,...changes,revision:uid(),starter:false,modified:Date.now()},metaKey(id))
 }
}
function notice(text){
 if($('games').open)$('gamesNotice').textContent=text;
 else status(text)
}
function runAction(action){
 return Promise.resolve().then(action).catch(err=>notice(err.name==='QuotaExceededError'?'Память браузера заполнена. Экспортируй игру в файл.':err.message||'Не удалось выполнить действие.'))
}
function save(){
 if(viewing)return Promise.resolve(true);
 clearTimeout(timer);timer=null;
 if(!currentId){status('Хранилище недоступно. Используй «Экспорт игры».');return Promise.resolve(false)}
 const id=currentId,snapshot=pack();
 dirty=true;
 const task=write(store=>{
  store.put(snapshot,dataKey(id));
  patch(store,id,{})
 });
 writing=task.then(()=>{
  if(id===currentId){dirty=false;saved();cloud.schedule()}
  return true
 },()=>{dirty=true;status('Игра не сохранена. Проверь память браузера или экспортируй игру.');return false});
 return writing
}
async function flush(){
 if(!await (timer||dirty?save():writing))throw Error('Сначала сохрани текущую игру. Если память заполнена, используй экспорт.')
}
async function initialize(){
 document.body.inert=true;
 try{
  if(viewing&&viewerParams.has('game')){await loadPlayer();return}
  gameDB=await draftDB();
  if(viewing){await loadPlayer();return}
  cloud.setup();
  const entries=await catalog(),active=await read(cloud.activeKey());
  const games=entries.some(g=>!g.starter)?entries.filter(g=>!g.starter):entries;
  if(games.length){
   currentId=games.find(g=>g.id===active)?.id||games[0].id;
   game=validate(await read(dataKey(currentId)))
  }else{
   const marker=cloud.owner()||await read('legacy-checked')||(await allGames()).length?null:localStorage.getItem(draftKey);
   const legacy=marker===largeDraft?await read(draftKey):marker;
   if(legacy)game=validate(JSON.parse(legacy));
   const info=record(game.title);info.starter=!legacy;
   await write(store=>insert(store,info,pack(),true));
   currentId=info.id
  }
  await write(store=>store.put(true,'legacy-checked'));
  // Old preview copies are disposable. Published snapshots have a separate key.
  await write(store=>store.delete(IDBKeyRange.bound('preview:','preview:'+(Date.now()-86400000))));
  beginEditHistory(currentId);editor();start(0);loadLibrary();cloud.background()
 }catch(err){
  if(viewing)playerError($('viewerMessage'),viewerParams.has('game')?undefined:err.message);
  else{
   currentId=null;beginEditHistory(null);

   editor();start(0);status('Не удалось открыть библиотеку. Исходный черновик сохранён. Используй экспорт.')
  }
 }finally{document.body.inert=false}
}
function activate(id,value){
 currentId=id;game=value;selected=0;dirty=false;beginEditHistory(id);
 if($('games').open)$('games').close();
 editor();start(0);settingsPane.scrollTop=0;status('Игра открыта')
}
async function createGame(value,title=value.title){
 await flush();
 const info=record(title);
 await write(store=>insert(store,info,value,true));
 activate(info.id,value);cloud.schedule()
}
function blankGame(){
 const result=sample();result.title='Новая игра';result.rounds=result.rounds.slice(0,1);return result
}
function newGame(title){return createGame(blankGame(),title)}
function askGameName(info){
 const dialog=$('gameNaming'),input=$('libraryName');
 $('namingTitle').textContent=info?'Копия игры':'Новая игра';
 $('confirmName').textContent=info?'Создать копию':'Создать игру';
 input.value=info?info.title.slice(0,112)+' — копия':'Новая игра';
 input.setCustomValidity('');
 dialog.returnValue='';
 dialog.onclose=()=>{
  if(dialog.returnValue!=='create')return;
  const title=input.value.trim();
  runAction(()=>info?duplicateGame(info,title):newGame(title))
 };
 dialog.showModal();input.focus();input.select()
}
$('cancelName').onclick=()=>$('gameNaming').close();
$('libraryName').oninput=e=>e.target.setCustomValidity(e.target.value.trim()?'':'Введи название игры.');
$('gameNaming').onkeydown=e=>e.stopPropagation();
async function editGame(id){
 await flush();
 const value=validate(await read(dataKey(id)));
 await write(store=>store.put(id,cloud.activeKey()));
 activate(id,value)
}
function playable(data){
 if(!data||data.rounds.some(r=>!r.items.some(it=>it.ok)))throw Error('Отметь хотя бы один верный ответ в каждом раунде.')
}
function playerURL(key,id){
 const url=new URL('player.html',location.href);url.searchParams.set(key,id);return url.href
}
async function previewGame(id){
 const tab=window.open('about:blank','_blank');
 if(!tab)throw Error('Разреши открытие новой вкладки для предпросмотра.');
 tab.opener=null;
 try{
  const snapshot=id===currentId?pack():await read(dataKey(id));
  playable(snapshot);
  const key=Date.now()+'-'+uid();
  await write(store=>store.put(snapshot,'preview:'+key));
  tab.location.replace(playerURL('preview',key))
 }catch(err){tab.close();throw err}
}
const publications={
 key:id=>'publication:'+id,
 url:id=>'https://naasi090574.github.io/poimay-ka-builder/player.html?game='+encodeURIComponent(id),
 load(id){return read(this.key(id))},
 publish:cloud.publish,remove:cloud.remove
};
function playerError(box,message='Не удалось загрузить игру. Проверьте подключение к интернету и попробуйте ещё раз.'){
 document.documentElement.classList.remove('loaded');
 const retry=document.createElement('button');
 retry.type='button';
 retry.textContent='Повторить попытку';
 retry.onclick=()=>location.reload();
 box.replaceChildren(message,retry);
 box.hidden=false;
 if(parent!==window)parent.postMessage({type:'poimay-error',message},location.origin==='null'?'*':location.origin)
}
async function prepareField(){
 const field=$('stage'),images=new Map();
 for(const img of field.querySelectorAll('img[src]')){
  if(img.getAttribute('src'))images.set(img.src,img)
 }
 // The stage, gripper, rails and captions also use CSS images.
 for(const el of [field,...field.querySelectorAll('[style]')]){
  for(const value of [el.style.backgroundImage,el.style.getPropertyValue('--picture')]){
   for(const [,url] of value.matchAll(/url\(["']?([^"')]+)["']?\)/g)){
    if(images.has(url))continue;
    const img=new Image();
    img.src=url;images.set(url,img)
   }
  }
 }
 await Promise.all([...images.values()].map(img=>img.decode()));
}
async function loadPlayer(){
 const preview=viewerParams.get('preview'),id=viewerParams.get('local');
 const data=viewerParams.has('game')?await cloud.publicGame(viewerParams.get('game')):preview&&/^\d{13}-[\da-f-]{36}$/.test(preview)?await read('preview:'+preview):
  id&&/^[\da-f-]{36}$/.test(id)?await publications.load(id):null;
 if(!data)throw Error(preview?'Предпросмотр недоступен. Открой его заново из редактора.':'Локальная игра недоступна. Открой ссылку в том же профиле браузера или проверь публикацию.');
 game=validate(data);playable(game);
 play=true;document.body.classList.add('playmode');
 document.title=game.title;
 await Promise.allSettled(Object.entries(game.type.fonts).map(([id,f])=>installFont(id,f,false)));
 editor();start(0);
 await prepareField();
 document.documentElement.classList.add('loaded');
 parent.postMessage({type:'poimay-ready',title:game.title},location.origin==='null'?'*':location.origin)
}
async function duplicateGame(info,title=info.title+' — копия'){
 await flush();
 const data=await read(dataKey(info.id)),copy=record(title,info);
 await write(store=>insert(store,copy,data,false));
 cloud.schedule();await showGames();$('gameList').scrollTop=0
}
async function deleteGame(info){
 if(!confirm(info.conflict==='deleted'?'Удалить с устройства последнюю копию «'+info.title+'»?':'Удалить игру «'+info.title+'» и её публикацию на всех устройствах?'))return;
 if(!await cloud.erase(info)){
  await renderGames();
  notice('Игра «'+info.title+'» изменилась. Удаление остановлено. Проверь её карточку.');
  return
 }
 const remaining=(await allGames()).filter(g=>g.id!==info.id&&(!g.owner||g.owner===cloud.owner()));
 const next=remaining[0]||record('Новая игра');
 const value=remaining.length?validate(await read(dataKey(next.id))):blankGame();
 await write(store=>{
  for(const key of [metaKey(info.id),dataKey(info.id),publications.key(info.id)])store.delete(key);
  if(!remaining.length)insert(store,next,value,true);
  else if(currentId===info.id)store.put(next.id,cloud.activeKey())
 });
 if(currentId===info.id)activate(next.id,value);
 if(!remaining.length)cloud.schedule();
 await showGames()
}
async function copyPublished(text){
 try{await navigator.clipboard.writeText(text);notice('Скопировано.')}
 catch{notice('Скопируй вручную · '+text)}
}
const formatDate=ms=>new Date(ms).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
function cardState(g){return JSON.stringify([g.owner,g.revision,g.conflict,g.published,g.id===currentId])}
function geniallyCode(id){
 const url=publications.url(id);
 return `<iframe title="Поймай-ка!" src="${url}" style="display:block;width:100%;height:auto;aspect-ratio:16/9;margin:0;padding:0;border:0;border-radius:0;box-shadow:none;background:transparent" allow="fullscreen" allowfullscreen></iframe>`
}
// A cloud save is not the same as a complete static publication.
async function staticReleaseStatus(id,published){
 try{
  const url=new URL('published/'+encodeURIComponent(id)+'/ready.json',location.href);
  url.searchParams.set('check',Date.now());
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!response.ok)return response.status===404?'pending':'HTTP '+response.status;
  const info=await response.json();
  if(Date.parse(info.failedVersion)===Number(published))return 'Ошибка упаковки. '+(info.reason==='text'?'Проверь текст на ссылки, контакты и длинные номера.':info.reason==='metadata'?'Сохрани изображения без метаданных EXIF и загрузи заново.':'Проверь изображения и шрифты.');
  if(!Number.isFinite(Date.parse(info.version))||!Number.isSafeInteger(info.startBytes)||info.startBytes<=0||!Number.isSafeInteger(info.tailBytes)||info.tailBytes<0)return 'Повреждён файл готовности';
  return Date.parse(info.version)===Number(published)?'ready':'older'
 }catch(e){return e.name==='TimeoutError'?'Сайт не ответил за 5 секунд':'Не удалось прочитать статус сайта'}
}
async function copyReadyCode(id,published){
 // The embed is permanent and can be copied even when Pages is unreachable.
 await copyPublished(geniallyCode(id));
 if($('gamesNotice').textContent==='Скопировано.')notice('Код скопирован. После обновления игры менять его не нужно. Готовность игры показана в карточке.')
}
let pagesRun,checkedAt=0;
async function buildProgress(published){
 if(Date.now()-checkedAt>60000){
  checkedAt=Date.now();
  pagesRun=fetch('https://api.github.com/repos/naasi090574/poimay-ka-builder/actions/workflows/pages.yml/runs?branch=main&per_page=1',{
   cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(4000)
  }).then(r=>r.ok?r.json():null).then(data=>data?.workflow_runs?.[0]).catch(()=>null)
 }
 const run=await pagesRun;
 if(!run||Date.parse(run.created_at)<published-1000)return '';
 if(run.conclusion==='failure')return 'Последняя сборка завершилась ошибкой. Открой журнал GitHub.';
 if(run.conclusion==='cancelled')return 'Последняя сборка отменена.';
 if(run.conclusion==='timed_out')return 'GitHub остановил сборку по тайм-ауту.';
 if(Date.now()-published>=600000)return '';
 if(run.status==='queued'||run.status==='pending')return 'Сборка в очереди GitHub.';
 if(run.status==='in_progress')return 'GitHub собирает сайт.';
 if(run.conclusion==='success')return 'Сборка завершена. Проверяем версию на сайте.';
 return ''
}
function gameCard(info){
 const id=info.id,card=document.createElement('article');
 card.dataset.id=id;card.dataset.state=cardState(info);
 card.className='gameCard'+(id===currentId?' current':'');
 card.innerHTML=`<div><div class="cover"></div><div class="row"><label class="filelabel">Обложка<input type="file" accept="image/png,image/jpeg,image/webp"></label><button class="small clearCover">Убрать</button></div></div>
 <div><label class="field">Название в библиотеке${id===currentId?' · открыта в редакторе':''}<input class="gameName" maxlength="120"></label>
 <label class="field">Комментарий<textarea rows="2" maxlength="2000"></textarea></label>
 <div class="muted dates"></div><div class="row actions"></div>
 <div class="publication"><div class="muted state"></div><div class="row sharing"></div></div></div>`;
 const find=selector=>card.querySelector(selector);
 const title=find('.gameName'),comment=find('textarea');
 title.value=info.title;comment.value=info.comment;
 function dates(){find('.dates').textContent='Создана '+formatDate(info.created)+' · Изменена '+formatDate(info.modified)}
 function cover(){
  const box=find('.cover');box.textContent='🎁';
  if(info.cover){const img=new Image();img.alt='Обложка';img.src=info.cover;box.replaceChildren(img)}
  find('.clearCover').hidden=!info.cover
 }
 dates();cover();
 function update(fields){
  Object.assign(info,fields,{modified:Date.now()});dates();
  return write(store=>patch(store,id,fields)).then(()=>cloud.schedule())
 }
 title.oninput=()=>runAction(()=>update({title:title.value.trim()||'Без названия'}));
 title.onblur=()=>title.value=info.title;
 comment.oninput=()=>runAction(()=>update({comment:comment.value}));
 const upload=find('input[type=file]');
 upload.onchange=()=>runAction(async()=>{
  if(!upload.files[0])return;
  const image=await readImage(upload.files[0],850);upload.value='';
  await update({cover:image});cover()
 });
 find('.clearCover').onclick=()=>runAction(async()=>{await update({cover:''});cover()});
 function button(group,text,fn,style=''){
  const b=document.createElement('button');b.className='small '+style;b.textContent=text;
  b.onclick=()=>runAction(async()=>{b.disabled=true;try{await fn()}finally{b.disabled=false}});
  find(group).append(b);return b
 }
 button('.actions','Редактировать',()=>editGame(id),'primary');
 button('.actions','Предпросмотр',()=>previewGame(id));
 button('.actions','Дублировать',()=>askGameName(info));
 if(!info.conflict)button('.actions','Удалить',()=>deleteGame(info),'danger');
 const state=find('.state');
 const published=info.owner&&info.published;
 if(info.localArchive||!info.owner&&info.published){
  button('.sharing','Открыть локальную версию',()=>window.open(playerURL('local',id),'_blank','noopener'))
 }
 if(info.conflict){
  card.classList.add('needsChoice');
  if(info.conflict==='deleted'){
   state.textContent='Игра осталась только на этом устройстве. Вернуть её в личный кабинет или удалить оставшуюся копию?';
   button('.sharing','Вернуть в личный кабинет',()=>cloud.resolve(info,true),'primary');
   button('.sharing','Удалить с устройства',()=>deleteGame(info),'danger')
  }else{
   state.textContent='На устройстве и в личном кабинете разные версии. В предпросмотре видна игра с устройства. Выбери основную версию. Вторая сохранится отдельной игрой, и её можно будет удалить.';
   button('.sharing','Основная — с устройства',()=>cloud.resolve(info,true),'primary');
   button('.sharing','Основная — из кабинета',()=>cloud.resolve(info,false))
  }
 }else{
  async function publish(withCode){
   if(!cloud.owner()){$('games').close();cloud.account();return}
   await publications.publish(id);
   await showGames();
   const fresh=await read(metaKey(id));
   if(withCode)await copyReadyCode(id,fresh.published);
   else notice('Игра сохранена в облаке. Готовность сайта показана в карточке.')
  }
  button('.sharing',published?'Обновить публикацию':'Опубликовать',()=>publish(false));
  if(!published)button('.sharing','Опубликовать и получить код',()=>publish(true))
 }
 if(info.conflict==='deleted')return card;
 if(info.conflict)state.append(document.createElement('br'));
 if(!info.owner)state.append(cloud.owner()?'На этом устройстве. При публикации игра перейдёт в твой кабинет.':'Для публикации войди в личный кабинет.');
 else state.append(published?'Сохранена для публикации · '+formatDate(published)+' · ':'Не опубликована');
 if(published){
  const url=publications.url(id),link=document.createElement('a');
  link.href=url;link.target='_blank';link.rel='noopener';link.textContent='Открыть игру';state.append(link);
  if(!info.conflict)button('.sharing','Снять с публикации',async()=>{await publications.remove(id);await showGames()});
  button('.sharing','Копировать ссылку',()=>copyPublished(url));
  button('.sharing','Копировать код для Genially',()=>copyReadyCode(id,published));
  const readiness=document.createElement('span');
  readiness.textContent=' · Проверяем готовность сайта…';state.append(readiness);
  let checking=false,timer;
  const check=async()=>{
   if(checking)return;
   checking=true;clearTimeout(timer);
   try{
    const result=await staticReleaseStatus(id,published);
    if(result==='ready'){readiness.textContent=' · Готова для Genially';retry.hidden=true;return}
    const age=Date.now()-Number(published);
    const expired=age>=600000||age< -60000;
    const pending=result==='older'||result==='pending';
    let reason=pending?'':result;
    if(pending&&age>15000)reason=await buildProgress(published)||await cloud.delivery(id,published);
    const old=result==='older'?'По ссылке пока открывается прежняя версия. ':'';
    readiness.textContent=' · '+old+(reason||(expired?'За 10 минут сайт не подтвердил новую версию. Проверь статус или повтори публикацию.':'Ждём подтверждения сайта…'));
    if(expired||reason.includes('журнал')){
     const log=document.createElement('a');
     log.href='https://github.com/naasi090574/poimay-ka-builder/actions/workflows/pages.yml';
     log.target='_blank';log.rel='noopener';log.textContent=' Журнал сборок';readiness.append(log)
    }
    retry.hidden=false;
    if(!expired&&!result.startsWith('Ошибка упаковки')&&card.isConnected&&$('games').open)
     timer=setTimeout(()=>{if(card.isConnected&&$('games').open)check()},age<90000?6000:20000)
   }finally{checking=false}
  };
  const retry=button('.sharing','Проверить статус',check);
  retry.hidden=true;
  check();
  button('.sharing','Создать копию из публикации',async()=>{
   const data=await cloud.publicGame(id);validate(data);
   await write(store=>insert(store,record(info.title+' — публикация',info),data,false));
   cloud.schedule();await showGames()
  })
 }else if(info.sourcePublication){
  const url=publications.url(info.sourcePublication);
  state.append(' Это копия. Ссылка и код ведут к исходной публикации.');
  button('.sharing','Копировать ссылку',()=>copyPublished(url));
  button('.sharing','Копировать код для Genially',()=>copyPublished(geniallyCode(info.sourcePublication)))
 }else{
  for(const name of ['Копировать ссылку','Копировать код для Genially']){
   const b=button('.sharing',name,()=>{});b.disabled=true;b.title='Сначала опубликуй игру'
  }
 }
 return card
}
async function showGames(){
 if(!$('games').open)$('games').showModal();
 $('gamesNotice').textContent='';
 try{await flush()}finally{await renderGames()}
 cloud.background()
}
async function renderGames(background=false){
 $('storageHint').textContent=cloud.owner()?'Черновики видны только тебе. Изменения попадают в открытую игру по кнопке «Обновить публикацию».':'Игры хранятся в этом браузере. Войди в личный кабинет для синхронизации и публикации.';
 const list=$('gameList'),top=list.scrollTop,entries=(await allGames()).filter(g=>(!g.owner||g.owner===cloud.owner())&&(!g.starter||g.id===currentId||g.published||g.conflict||g.base));
 if(!$('games').open)return;
 entries.sort((a,b)=>Number(!!b.conflict)-Number(!!a.conflict));
 const cards=new Map([...list.children].map(card=>[card.dataset.id,card]));
 const next=entries.map(info=>{
  const old=cards.get(info.id);
  if(background&&old&&(old.contains(document.activeElement)&&document.activeElement.matches('input,textarea')||old.dataset.state===cardState(info)))return old;
  return gameCard(info)
 });
 if(!background)list.replaceChildren(...next);
 else{
  // Keep focused inputs mounted while remote cards arrive.
  for(const card of cards.values())if(!next.includes(card))card.remove();
  next.forEach((card,i)=>{if(list.children[i]!==card)list.insertBefore(card,list.children[i]||null)})
 }
 list.scrollTop=!background&&entries[0]?.conflict?0:top
}
$('preview').onclick=()=>runAction(()=>previewGame(currentId));
$('myGames').onclick=()=>runAction(showGames);
$('closeGames').onclick=()=>$('games').close();
$('newGame').onclick=()=>askGameName();
$('games').addEventListener('keydown',e=>e.stopPropagation());

$('restoreGames').onclick=()=>$('gameFiles').click();
$('gameFiles').onchange=()=>{
 const files=Array.from($('gameFiles').files);
 $('gameFiles').value='';
 if(!files.length)return;
 runAction(async()=>{
  const account=cloud.owner(),entries=[];
  for(const file of files){
   const value=JSON.parse(await file.text());
   const games=Array.isArray(value?.poimayLibrary)?value.poimayLibrary:[{name:file.name.replace(/\.json$/i,''),data:value}];
   for(const {name,data} of games){
    const checked=validate(data);
    entries.push({info:record(String(name||checked.title).slice(0,120)),data})
   }
  }
  if(account!==cloud.owner())throw Error('Аккаунт изменился. Повтори импорт.');
  await write(store=>{
   for(const {info,data} of entries)insert(store,info,data,false)
  });
  await renderGames();
  $('gameList').scrollTop=0;
  notice('Добавлено игр · '+entries.length);
  cloud.schedule()
 })
};
