'use strict';
const rigOrder=['rail','cord','pincer','mount','carried'];
const rigLabels={rail:'Направляющая',mount:'Крепление',cord:'Трос',pincer:'Клешня',carried:'Игрушка'};
const partSpec={
 scale:['Общий масштаб',10,300,100],width:['Ширина',10,400,100],height:['Высота',10,400,100],
 x:['Смещение по горизонтали',-30,30,0],y:['Смещение по вертикали',-30,30,0],
 opacity:['Прозрачность',0,100,0]
};
const cableSpec={thickness:['Толщина',10,500,100]};
function partSettings(id,src){
 return {...defaults(partSpec,src),...(id==='cord'?defaults(cableSpec,src):{}),locked:src?.locked!==false}
}
function rigDetails(src){
 const order=src?.order;
 const valid=Array.isArray(order)&&order.length===rigOrder.length&&rigOrder.every(id=>order.includes(id));
 return {order:valid?[...order]:[...rigOrder],
  details:Object.fromEntries(Object.keys(parts).map(id=>[id,partSettings(id,src?.details?.[id])]))}
}

function moveRigLayer(id,index){
 const order=game.rig.order;
 order.splice(order.indexOf(id),1);
 order.splice(clamp(index,0,order.length),0,id)
}
function updatePart(){
 const claw=$('claw');
 claw.style.transitionProperty='none';
 showRig();claw.getBoundingClientRect();claw.style.transitionProperty='';
 changed()
}
function syncStack(){
 const order=game.rig.order,index=order.indexOf($('stackPick').value);
 $('stackOrder').textContent='От заднего плана к переднему: '+order.map(k=>rigLabels[k]).join(' → ');
 $('stackBack').disabled=index===0;
 $('stackForward').disabled=index===order.length-1
}
function partControls(){
 const pick=$('stackPick');
 for(const id of rigOrder)pick.add(new Option(rigLabels[id],id));
 pick.onchange=syncStack;
 for(const [button,step] of [['stackBack',-1],['stackForward',1]]){
  $(button).onclick=()=>{moveRigLayer(pick.value,game.rig.order.indexOf(pick.value)+step);updatePart()}
 }
 for(const [id,title] of Object.entries(parts)){
  const section=document.createElement('details');
  section.id='part-'+id;
  section.innerHTML=`<summary>${title}</summary><fieldset>
   <div class="row"><label class="filelabel"><span id="upload-${id}"></span><input type="file" id="file-${id}" accept="image/*"></label>
   <button id="clear-${id}" class="small danger">Удалить изображение</button></div>
   <label class="field"><input type="checkbox" id="lock-${id}"> Сохранять пропорции</label>
   <div id="values-${id}"></div><div class="muted" id="layer-${id}"></div>
   <div class="row partLayers"></div>
   <button class="small" id="reset-${id}">Сбросить настройки детали</button>
   </fieldset>`;
  $('parts').append(section);
  const fields={...partSpec};
  if(id==='cord')Object.assign(fields,cableSpec,{length:['Исходная длина подвеса',...rigSpec.length.slice(1)]});
  for(const [key,[label,min,max]] of Object.entries(fields)){
   const row=document.createElement('div');row.className='partValue';
   const name=id+'-'+key;
   row.innerHTML=`<label for="${name}">${label}, %</label><input id="${name}" type="number" aria-label="${title}: ${label}" min="${min}" max="${max}" step="0.1">
   <input type="range" aria-label="${title}: ${label}" min="${min}" max="${max}" step="0.1" data-part-key="${key}">`;
   $('values-'+id).append(row);
   for(const input of row.querySelectorAll('input')){
    input.oninput=()=>{
     const value=input.valueAsNumber;
     if(!Number.isFinite(value)||value<min||value>max)return;
     const r=game.rig,p=r.details[id];
     if(key==='length')r.length=value;
     else{
      if(p.locked&&(key==='width'||key==='height')){
       const other=key==='width'?'height':'width',ratio=p[other]/p[key];
       p[key]=clamp(value,Math.max(min,min/ratio),Math.min(max,max/ratio));
       p[other]=p[key]*ratio
      }else p[key]=value
     }
     updatePart()
    };
    if(input.type==='number')input.onblur=()=>syncPartControls(true)
   }
  }
  $('lock-'+id).onchange=e=>{game.rig.details[id].locked=e.target.checked;updatePart()};
  $('file-'+id).onchange=async e=>{
   const file=e.target.files[0],r=game.rig,part=r.details[id];e.target.value='';
   if(!file)return;
   try{
    const img=await readImage(file,1024);
    if(game.rig!==r||part!==r.details[id]||busy||play)return;
    r[id]=img;updatePart()
   }catch{status('Не удалось загрузить изображение захвата')}
  };
  $('clear-'+id).onclick=()=>{game.rig[id]='';updatePart()};
  $('reset-'+id).onclick=()=>{
   const r=game.rig;
   r.details[id]=partSettings(id);r[id]='';
   if(id==='cord')r.length=rigSpec.length[3];
   moveRigLayer(id,rigOrder.indexOf(id));updatePart()
  };
  for(const [label,step] of [['На слой назад',-1],['На слой вперёд',1],['На задний план',-5],['На передний план',5]]){
   const b=document.createElement('button');b.textContent=label;b.className='small';b.dataset.step=step;
   b.onclick=()=>{moveRigLayer(id,game.rig.order.indexOf(id)+step);updatePart()};
   section.querySelector('.partLayers').append(b)
  }
 }
}
function syncPartControls(force=false){
 syncStack();
 const r=game.rig;
 for(const id in parts){
  const section=$('part-'+id),p=r.details[id],index=r.order.indexOf(id);
  $('upload-'+id).textContent=r[id]?'Заменить изображение':'Загрузить изображение';
  $('clear-'+id).disabled=!r[id];$('lock-'+id).checked=p.locked;
  for(const range of section.querySelectorAll('[data-part-key]')){
   const key=range.dataset.partKey,number=range.previousElementSibling;
   const val=+(key==='length'?r.length:p[key]).toFixed(3);
   range.value=val;
   if(force||number!==document.activeElement)number.value=val
  }
  $('layer-'+id).textContent='От заднего плана к переднему: '+r.order.map(k=>rigLabels[k]).join(' → ');
  for(const b of section.querySelectorAll('[data-step]'))b.disabled=+b.dataset.step<0?index===0:index===r.order.length-1
 }
}

// The claw's height is the animated distance from the rail to the jaw tips.
// All measurements below use untransformed CSS pixels inside the same window.
const partImages=new Map();
function fittedPart(id,w,h){
 const src=game.rig[id];
 if(!src)partImages.delete(id);
 if(src){
  let image=partImages.get(id);
  if(image?.getAttribute('src')!==src){
   image=new Image();partImages.set(id,image);
   image.onload=()=>{if(game.rig[id]===src)paintGripper()};
   image.src=src
  }
  if(image.naturalWidth){
   const ratio=image.naturalWidth/image.naturalHeight;
   w=Math.min(w,h*ratio);h=w/ratio
  }
 }
 const p=game.rig.details[id];
 return {w:w*p.scale*p.width/10000,h:h*p.scale*p.height/10000}
}
function tipShift(){
 const {cord,pincer}=game.rig.details;
 return cord.x+pincer.x
}
function suspensionLength(base){
 const {mount,cord,pincer}=game.rig.details;
 return Math.max(mount.y+3,base*cord.scale*cord.height/10000+mount.y+cord.y+pincer.y)
}
function paintGripper(){
 const claw=$('claw'),r=game.rig;
 if(!r?.details||!items.length)return;
 const windowStyle=getComputedStyle($('toys')),W=parseFloat(windowStyle.width),H=parseFloat(windowStyle.height);
 const travel=parseFloat(getComputedStyle(claw).height);
 if(!W||!H||!Number.isFinite(travel))return;
 const unit=parseFloat(getComputedStyle(stageEl).width)/100;
 const {mount,cord,pincer}=r.details,base=W*.14*r.size/100;
 const m=fittedPart('mount',base*(r.mount ? .85 : .54),unit*(r.mount ? 2.5 : 1.55));
 const nominal=Math.min(base,base*Math.max(.01,(restHeight()-1)/(.14*r.size*windowRatio()*.72)));
 const jaw=fittedPart('pincer',nominal,nominal*.72);
 const mx=W*mount.x/100,my=H*mount.y/100;
 const px=W*tipShift()/100;
 const startX=mx+clamp(W*cord.x/100,-m.w*.4,m.w*.4);
 const startY=my+clamp(H*cord.y/100,-m.h*.4,m.h*.4);
 const fit=Math.min(1,Math.max(1,H*restHeight()/100-startY-1)/(.85*jaw.h));
 jaw.w*=fit;jaw.h*=fit;
 const dx=px-startX,dy=travel-jaw.h*.82-startY;
 const thickness=(r.cord ? base*.17 : unit*.38)*cord.scale*cord.width*cord.thickness/1e6;
 Object.assign($('mount').style,{left:base/2+mx+'px',top:my+'px',width:m.w+'px',height:m.h+'px'});
 Object.assign($('pincer').style,{left:base/2+px-jaw.w/2+'px',width:jaw.w+'px',height:jaw.h+'px'});
 Object.assign($('cord').style,{left:base/2+startX+'px',top:startY+'px',width:thickness+'px',
  height:Math.hypot(dx,dy)+'px',transform:'translateX(-50%) rotate('+Math.atan2(-dx,dy)+'rad)'})
}
function styleGripper(){
 const r=game.rig;
 for(const id in parts){
  const el=$(id);
  el.classList.toggle('skin',!!r[id]);
  el.style.backgroundImage=r[id]?'url("'+r[id]+'")':'';
  el.style.opacity=1-r.details[id].opacity/100
 }
 // No transform on the common parent: the rail and the individual parts share one stack.
 $('claw').style.marginLeft=-.07*r.size+'%';
 r.order.forEach((id,index)=>{
  if(id!=='carried')$(id).style.zIndex=id==='rail'&&!index?'0':String(index+5)
 });
 paintGripper();
 syncPartControls()
}
function carryLayer(){
 const order=game.rig.order,index=order.indexOf('carried'),local=index!==order.length-1;
 const carried=$('carried');
 $('window').classList.toggle('layeredCarry',local);
 if(local)$('window').append(carried);
 return local?index+5:0
}
function clearCarryLayer(){
 const carried=$('carried');
 carried.replaceChildren();
 $('window').classList.remove('layeredCarry');
 if(carried.parentNode!==stageEl)stageEl.prepend(carried)
}

function addRigNumbers(){
 for(const range of document.querySelectorAll('#railFields input[type=range],#rigFields input[type=range]')){
  const label=range.parentElement,num=document.createElement('input');
  num.type='number';num.min=range.min;num.max=range.max;
  num.step=range.step='.1';
  num.setAttribute('aria-label',label.firstChild.textContent);
  label.insertBefore(num,range.previousElementSibling);
  num.oninput=()=>{
   if(!num.value||num.valueAsNumber<+num.min||num.valueAsNumber>+num.max)return;
   range.value=num.value;range.dispatchEvent(new Event('input'))
  };
  num.onblur=()=>num.value=range.value
 }
}
function syncRigNumbers(){
 for(const range of document.querySelectorAll('#railFields input[type=range],#rigFields input[type=range]')){
  const num=range.previousElementSibling.previousElementSibling;
  if(num!==document.activeElement)num.value=range.value;
  num.disabled=range.disabled
 }
}
