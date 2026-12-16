'use strict';
const keyAlign=(()=>{
 const panel=document.createElement('div');
 panel.id='keyAlignment';
 panel.innerHTML=`<h3>Выравнивание кнопок</h3>
 <select aria-label="Группа кнопок" id="keyGroup">
  <option value="main">Игровые кнопки</option><option value="utility">Служебные кнопки</option>
 </select>
 <p class="muted" id="keyOrder"></p>
 <div class="row"><button class="small" id="keyLine">По центрам в одну линию</button>
 <button class="small" id="keySize">Одинаковый видимый размер</button>
 <button class="small" id="keySpread">Равные промежутки</button></div>
 <div id="keyMeasures"></div>
 <p class="muted">Размер берётся по большей стороне первой кнопки слева. Промежуток — в % ширины поля. Чтобы двигать группу, перетаскивай кнопку с Shift. Скрытые кнопки не участвуют.</p>
 <div id="keyHint" role="status" class="muted"></div>`;
 $('section-buttons').append(panel);
 const pick=$('keyGroup'),cache=new WeakMap();
 const normal={dx:0,dy:0,w:1,h:1};
 const round=v=>+v.toFixed(4);
 const groupOfKey=id=>smallKeys.includes(id)?'utility':'main';
 const ids=group=>group==='utility'?smallKeys:keys.slice(0,3);
 // Measure the image after object-fit:contain and the button's circular clip.
 // All values here are fractions of the square button, independent of screen zoom.
 function ink(id){
  const src=game.look[id].img;
  if(!src)return normal;
  const img=$('skin-'+id);
  if(!img.complete||!img.naturalWidth||img.getAttribute('src')!==src)return null;
  const prior=cache.get(img);
  if(prior?.src===src)return prior.box;
  const n=Math.min(1024,Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement('canvas');canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d'),k=n/Math.max(img.naturalWidth,img.naturalHeight);
  const w=img.naturalWidth*k,h=img.naturalHeight*k;
  ctx.beginPath();ctx.arc(n/2,n/2,n/2,0,Math.PI*2);ctx.clip();
  ctx.drawImage(img,(n-w)/2,(n-h)/2,w,h);
  const data=ctx.getImageData(0,0,n,n).data;
  let l=n,t=n,r=0,b=0;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   if(!data[4*(y*n+x)+3])continue;
   l=Math.min(l,x);r=Math.max(r,x+1);t=Math.min(t,y);b=Math.max(b,y+1)
  }
  const box=r>l?{dx:(l+r-n)/(2*n),dy:(t+b-n)/(2*n),w:(r-l)/n,h:(b-t)/n}:false;
  cache.set(img,{src,box});return box
 }
 function visible(id){
  const p=game.look[id];return !p.hidden&&p.opacity<100
 }
 function measure(group){
  const list=[];
  for(const id of ids(group)){
   if(!visible(id))continue;
   const shape=ink(id);
   if(shape===null)return null;
   if(!shape)continue;
   const a=posSize(id);
   list.push({id,shape,x:a.x+a.w*shape.dx,y:a.y+a.h*shape.dy,w:a.w,h:a.h,scale:a.zoom*100})
  }
  return list.sort((a,b)=>a.x-b.x)
 }
 function bounds(list,visibleOnly=true){
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const a of list){
   const x=visibleOnly?a.x:a.x-a.w*a.shape.dx,y=visibleOnly?a.y:a.y-a.h*a.shape.dy;
   const w=a.w*(visibleOnly?a.shape.w:1),h=a.h*(visibleOnly?a.shape.h:1);
   l=Math.min(l,x-w/2);r=Math.max(r,x+w/2);t=Math.min(t,y-h/2);b=Math.max(b,y+h/2)
  }
  return {x:(l+r)/2,y:(t+b)/2,l,r,t,b,w:r-l,h:b-t}
 }
 const width=a=>a.w*a.shape.w;
 const gaps=list=>list.slice(1).map((a,i)=>a.x-list[i].x-(width(a)+width(list[i]))/2);
 const average=values=>values.reduce((sum,v)=>sum+v,0)/Math.max(1,values.length);
 function resize(a,k){a.w*=k;a.h*=k;a.scale*=k}
 function spread(list,gap,cx){
  const total=list.reduce((sum,a)=>sum+width(a),0);
  // Cap the gap before moving any key so the row always stays equally spaced.
  let limit=Infinity,offset=0;
  for(let i=0;i<list.length;i++){
   const a=list[i];
   a.x=offset+width(a)/2;offset+=width(a);
   const right=a.x+a.w*(.5-a.shape.dx);
   for(let j=0;j<i;j++){
    const prev=list[j],left=prev.x-prev.w*(.5+prev.shape.dx);
    limit=Math.min(limit,(100-right+left)/(i-j))
   }
  }
  if(limit<0)return false;
  gap=clamp(gap,0,limit);
  const start=cx-(total+gap*(list.length-1))/2;
  list.forEach((a,i)=>a.x+=start+i*gap);
  return true
 }
 function commit(list){
  const frame=bounds(list,false);
  if(frame.w>100.0001||frame.h>100.0001)return false;
  const dx=clamp(0,-frame.l,100-frame.r),dy=clamp(0,-frame.t,100-frame.b);
  for(const a of list){
   const p=game.look[a.id];
   Object.assign(p,{linked:false,x:a.x-a.w*a.shape.dx+dx,y:a.y-a.h*a.shape.dy+dy,scale:a.scale})
  }
  changeLook();
  if(keys.includes(focused))syncFields(focused);
  return true
 }
 function snapshot(group=pick.value){
  const list=measure(group);
  if(!list?.length)return null;
  return {list,group,center:bounds(list),scale:game.look.alignment[group]}
 }
 function transform(state,action,value){
  if(!state)return;
  if(busy)start(selected);
  const {group,center,scale}=state,list=state.list.map(a=>({...a}));
  const hint=$('keyHint');hint.textContent='';
  const fail=()=>{hint.textContent='Недостаточно места. Уменьши масштаб группы.';sync()};
  let newScale=scale;
  if(action==='line'){
   const y=average(list.map(a=>a.y));
   for(const a of list)a.y=y
  }else if(action==='size'){
   const size=a=>Math.max(a.shape.w,a.shape.h)*a.w;
   const low=Math.max(...list.map(a=>size(a)*6.25/a.scale));
   const high=Math.min(...list.map(a=>size(a)*600/a.scale));
   if(high<low){hint.textContent='Слишком разные отступы. Уменьши прозрачные поля изображения.';return}
   const target=clamp(size(list[0]),low,high);
   for(const a of list)resize(a,target/size(a))
  }else if(action==='gap'||action==='spread'){
   const gap=action==='gap'?value:Math.max(0,average(gaps(list)));
   if(!spread(list,gap,center.x))return fail()
  }else if(action==='zoom'){
   const box=bounds(list,false);
   const k=clamp(value/scale,Math.max(...list.map(a=>6.25/a.scale)),
    Math.min(100/box.w,100/box.h,...list.map(a=>600/a.scale)));
   for(const a of list){
    a.x=center.x+(a.x-center.x)*k;a.y=center.y+(a.y-center.y)*k;resize(a,k)
   }
   newScale=scale*k
  }else{
   const dx=action==='x'?value-center.x:action==='drag'?value.dx:0;
   const dy=action==='y'?value-center.y:action==='drag'?value.dy:0;
   for(const a of list){a.x+=dx;a.y+=dy}
  }
  game.look.alignment[group]=newScale;
  if(!commit(list)){game.look.alignment[group]=scale;fail()}
 }
 // Numeric fields keep their editing text while the paired ranges follow the preview.
 function control(host,key,title,min,max,apply,capture){
  const row=document.createElement('div');row.className='keyMeasure';
  row.dataset.measure=key;
  row.innerHTML=`<label>${title}</label><input type="number" step="any" min="${min}" max="${max}"><span>%</span>
   <input type="range" min="${min}" max="${max}" step="0.01">`;
  const [number,range]=row.querySelectorAll('input');
  number.id=host.id+'-'+key;row.firstChild.htmlFor=number.id;
  range.setAttribute('aria-label',title);
  let base=null;
  for(const el of [number,range]){
   el.onfocus=()=>base=capture?.();
   el.oninput=()=>{
    if(!Number.isFinite(el.valueAsNumber))return;
    if(el===number&&!el.validity.valid)return;
    apply(el.valueAsNumber,base)
   };
   el.onblur=()=>{
    base=null;
    if(el===number)number.value=row.dataset.value||''
   }
  }
  range.onpointerdown=()=>base=capture?.();
  range.onpointerup=()=>base=null;
  host.append(row)
 }
 function update(host,key,value,disabled=false,mixed=false){
  const row=host.querySelector('[data-measure="'+key+'"]');
  if(!row)return;
  const [number,range]=row.querySelectorAll('input');
  row.dataset.value=mixed?'':String(round(value));
  number.placeholder=mixed?'Разные':'';
  number.disabled=range.disabled=disabled;
  if(document.activeElement!==number)number.value=row.dataset.value;
  range.value=value
 }
 function individual(box,id,spec){
  for(const key of ['x','y','scale']){
   const [label,min,max]=spec[key];
   control(box,key,label,min,max,v=>setProperty(id,key,v));
   delete spec[key]
  }
 }
 function updateIndividual(box,id,b){
  for(const el of box.querySelectorAll('[data-measure="scale"] input')){
   el.min=game.look[id].linked?25:6.25;
   el.max=game.look[id].linked?300:600
  }
  update(box,'x',b.x);update(box,'y',b.y);update(box,'scale',game.look[id].scale)
 }
 function sync(){
  if(viewing||play||!$('section-buttons').open)return;
  const main=measure('main')||[];
  const sizes=main.map(a=>game.look[a.id].scale);
  update($('keyScale'),'all',sizes[0]??100,!sizes.length,sizes.some(s=>Math.abs(s-sizes[0])>.0001));
  const state=snapshot(),list=state?.list||[],n=list.length;
  $('keyOrder').textContent=n?list.map(a=>names[a.id]).join(' → '):'Нет доступных кнопок';
  for(const id of ['keyLine','keySize','keySpread'])$(id).disabled=n<2;
  const distances=gaps(list),gap=average(distances);
  update(panel,'gap',Math.max(0,gap),n<2,distances.some(v=>Math.abs(v-gap)>.0001)||gap<-.0001);
  update(panel,'x',state?.center.x??0,!n);
  update(panel,'y',state?.center.y??0,!n);
  update(panel,'zoom',state?.scale??100,!n)
 }
 function choose(id){
  if(!keys.includes(id))return;
  pick.value=groupOfKey(id);$('keyHint').textContent='';sync()
 }
 pick.onchange=()=>{ $('keyHint').textContent='';sync() };
 control($('keyScale'),'all','Масштаб игровых кнопок',25,300,value=>{
  if(busy)start(selected);
  for(const a of measure('main')||[])game.look[a.id].scale=value;
  changeLook();if(keys.includes(focused))syncFields(focused)
 });
 for(const [id,action] of [['keyLine','line'],['keySize','size'],['keySpread','spread']]){
  $(id).onclick=()=>transform(snapshot(),action)
 }
 for(const [key,title,min,max] of [['gap','Промежуток',0,100],['x','Центр группы X',0,100],['y','Центр группы Y',0,100],['zoom','Масштаб группы',10,500]]){
  control($('keyMeasures'),key,title,min,max,(v,base)=>transform(base||snapshot(),key,v),()=>snapshot())
 }
 for(const id of keys)$('skin-'+id).addEventListener('load',sync);
 return {sync,choose,individual,updateIndividual,
  dragStart:id=>visible(id)&&ink(id)?snapshot(groupOfKey(id)):null,
  drag:(state,dx,dy)=>transform(state,'drag',{dx,dy})}
})();
