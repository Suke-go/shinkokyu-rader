import {Player} from './sound.js';
const $=s=>document.querySelector(s);
const svg=(parent,kind,attrs,txt='')=>{
  const node=document.createElementNS('http://www.w3.org/2000/svg',kind);
  for(const [name,value] of Object.entries(attrs)) node.setAttribute(name,value);
  node.textContent=txt;
  parent.append(node);
  return node;
};
// Abstract frontispiece, independent of the protected measurements.
for(let i=0;i<26;i++){
  const p=137+5.8*i;
  svg($('#art'),'path',{d:`M4 118 C${p-74} 118 ${p-62} 14 ${p} 14 S${p+74} 118 416 118`,'stroke-width':.86,opacity:.25+i*.012});
}

const key=$('#key'),form=$('form'),chart=$('#chart'),person=$('#person');
let rows, mode='attack', dot, mapX, mapY, frame, offset=0;
const player=new Player();
async function unlock(password,bytes) {
  const cryptoKey=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  const aes=await crypto.subtle.deriveKey({
    name:'PBKDF2',salt:bytes.slice(0,16),iterations:800000,hash:'SHA-256'
  },cryptoKey,{name:'AES-GCM',length:256},false,['decrypt']);
  const result=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(16,28)},aes,bytes.slice(28));
  return JSON.parse(new TextDecoder().decode(result));
}
form.onsubmit=async e=>{
  e.preventDefault();
  const button=$('form button');
  if(button.disabled) return;
  button.disabled=true;
  $('#error').textContent='';
  try {
    const file=await fetch('./score.bin',{cache:'no-store'});
    if(!file.ok) throw Error();
    const data=await unlock(key.value.trim(),await file.arrayBuffer());
    const avg=data[0].map((_,i)=>data.reduce((sum,r)=>sum+r[i],0)/data.length);
    rows=[avg,...data].map(r=>r.map((x,i)=>i<2?x:x/1000));
  } catch(err) {
    $('#error').textContent=err.name==='OperationError'?'パスワードが違います。':'読み込めません。通信とブラウザをご確認ください。';
    key.select();
    return;
  } finally {button.disabled=false}
  key.value='';
  $('#gate').hidden=true;
  $('main').hidden=$('nav').hidden=false;
  rows.forEach((r,i)=>person.add(new Option(i?'No. '+String(i).padStart(2,'0')+'　'+r[0].toFixed(2)+' 秒':(rows.length-1)+'人の平均',String(i))));
  select(0);
  new ResizeObserver(draw).observe(chart);
  $('#play').focus({preventScroll:true});
};
$('#about').onclick=()=>$('dialog').showModal();
$('#close').onclick=()=>$('dialog').close();
$('#lock').onclick=()=>{player.stop();location.reload()};
window.addEventListener('pagehide',()=>{player.stop();key.value=''});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});

const current=()=>rows[person.selectedIndex];
function select(i){
  person.selectedIndex=(i+rows.length)%rows.length;
  const [duration,top]=current();
  $('#duration').textContent=duration.toFixed(2);
  $('#tin').textContent=top.toFixed(2)+' 秒';
  $('#tout').textContent=(duration-top).toFixed(2)+' 秒';
  offset=0;
  if(player.src) player.start(current(),mode);
  draw();
}
person.onchange=()=>select(person.selectedIndex);
$('#prev').onclick=()=>select(person.selectedIndex-1);
$('#next').onclick=()=>select(person.selectedIndex+1);

function point(row,u){
  const [period,top]=row;
  return [mapX(u<=32?top*u/32:top+(period-top)*(u-32)/32),mapY(row[u+2])];
}
function draw(){
  const w=chart.clientWidth,h=chart.clientHeight,pad=w<550?10:16;
  const row=current(),end=Math.ceil(rows.at(-1)[0]*2)/2;
  mapX=t=>pad+t*(w-2*pad)/end;
  mapY=v=>h-32-v*(h-72);
  chart.replaceChildren();
  const ink='#234e9b',base=mapY(0);
  svg(chart,'line',{x1:pad,x2:w-pad,y1:base,y2:base,stroke:'#c3c9ce'});
  for(let i=0;i<=end;i++){
    const x=mapX(i);
    svg(chart,'line',{x1:x,y1:base,x2:x,y2:base+5,stroke:'#a7afb7'});
    svg(chart,'text',{x,y:base+23,'text-anchor':'middle'},i+(i===Math.floor(end)?' s':''));
  }
  function line(r,focus){
    const pts=Array.from({length:65},(_,u)=>point(r,u));
    let d='M'+pts[0];
    for(let i=1;i<pts.length;i++){
      const a=pts[i-1],b=pts[i],prev=pts[i-2]||a,next=pts[i+1]||b;
      d+=' C'+[a[0]+(b[0]-a[0])/3,a[1]+(b[1]-prev[1])/6,
        b[0]-(b[0]-a[0])/3,b[1]-(next[1]-a[1])/6,...b];
    }
    svg(chart,'path',{d,stroke:ink,'stroke-width':focus?2.35:1.05,opacity:focus?1:.29,fill:'none'});
    if(!focus)svg(chart,'circle',{cx:mapX(r[0]),cy:base,r:2.25,fill:ink,opacity:.36});
  }
  rows.slice(1).forEach(r=>line(r,false));
  line(row,true);
  for(const [u,label] of [[32,'吸気末'],[64,'呼気末']]){
    const [x,y]=point(row,u);
    svg(chart,'circle',{cx:x,cy:y,r:3.5,fill:ink});
    const tx=u===64?Math.min(w-24,x+26):x;
    const text=svg(chart,'text',{x:tx,y:y-18,'text-anchor':'middle',class:'tag',stroke:'#f8f8f5','stroke-width':5,'paint-order':'stroke'},label);
    text.style.fill=ink;
  }
  dot=svg(chart,'circle',{r:6,fill:ink,stroke:'#f8f8f5','stroke-width':2});
  position(player.src?player.position:offset);
}
function position(t){
  const [duration,top]=current();
  const u=Math.min(64,t<=top?32*t/top:32+32*(t-top)/(duration-top));
  const a=point(current(),Math.floor(u)),b=point(current(),Math.ceil(u));
  const f=u%1;
  dot.setAttribute('cx',mapX(t));
  dot.setAttribute('cy',a[1]+(b[1]-a[1])*f);
}
function animate(){
  position(player.position);
  frame=requestAnimationFrame(animate);
}
$('#play').onclick=async()=>{
  const btn=$('#play');
  try{
    if(player.src){
      offset=player.position;
      player.stop();
      cancelAnimationFrame(frame);
    }else{
      btn.disabled=true;
      await player.enable();
      player.start(current(),mode,offset);
      animate();
    }
    $('#audioError').textContent='';
    btn.setAttribute('aria-label',player.src?'一時停止':'再生');
    $('#play path').setAttribute('d',player.src?'M6 4h4v16H6zM14 4h4v16h-4z':'M7 4 21 12 7 20Z');
  }catch{
    $('#audioError').textContent='音声を開始できませんでした。ブラウザの音声設定をご確認ください。';
  }finally{btn.disabled=false}
};
for(const id of ['attack','flow']) $('#'+id).onclick=()=>{
  if(mode===id)return;
  mode=id;
  for(const b of document.querySelectorAll('.modes button'))b.setAttribute('aria-pressed',String(b.id===mode));
  $('#hint').textContent=mode==='attack'?'吸いきると高い音、吐ききると低い音。':'上りが急なほど高く、下りが急なほど低く。';
  if(player.src)player.start(current(),mode,player.position);
};
const volume=$('#volume');
let saved=45;
volume.oninput=()=>{
  const v=Number(volume.value);
  if(v) saved=v;
  player.volume(v);
  $('#mute').setAttribute('aria-label',v?'消音':'消音解除');
  $('#mute path').setAttribute('d','M3 9h4l5-4v14l-5-4H3Z'+(v?'M16 9q3 3 0 6M19 6q6 6 0 12':'M16 10l5 5m0-5-5 5'));
};
$('#mute').onclick=()=>{volume.value=Number(volume.value)?0:saved;volume.oninput()};
volume.oninput();
