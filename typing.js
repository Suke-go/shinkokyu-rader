import {lower} from './recording.js?v=5';
const $=s=>document.querySelector(s);
const labels=['•',...'ABCDEFGHIJKLMNOPQRSTUVWXYZ','Space','Enter','⌫','←','→','↑','↓','Del','⇧','⇧','Tab','変換','無変換','Esc',',','.','−'];
const history=$('#strokes'),prev=$('#priorKey'),next=$('#laterKey');
function fitKeys(){
  const left=history.getBoundingClientRect().left;
  const clipped=Array.from(history.children,k=>k.getBoundingClientRect().left<left-.5);
  clipped.forEach((clip,i)=>history.children[i].classList.toggle('clipped',clip));
}
new ResizeObserver(fitKeys).observe(history);
let shown,editIndex=0,documentText='',current,lastIndex=-2;
export function resetTyping(){
  current=shown=null;editIndex=0;documentText='';lastIndex=-2;
  history.replaceChildren();
  for(const id of ['confirmed','after','pending','activity','strikeCount'])$('#'+id).textContent='';
}
export function stepKeys(seek){
  function step(delta){
    if(!current)return;
    const k=lastIndex+delta;
    if(k<0||k>=current.keys.length)return;
    seek(current.keys[k]/1000);
    showKeys(current,k);
  }
  prev.onclick=()=>step(-1);
  next.onclick=()=>step(1);
}
function showKeys(replay,j){
  if(j===lastIndex&&current===replay)return;
  lastIndex=j;current=replay;
  const nodes=[];
  for(let k=Math.max(0,j-9);k<=j;k++){
    const el=document.createElement('kbd');
    el.textContent=labels[replay.strokes[k]]||'•';
    if(el.textContent==='•')el.title='キー名を非表示';
    if(k===j)el.setAttribute('aria-current','true');
    nodes.push(el);
  }
  history.replaceChildren(...nodes);
  fitKeys();
  $('#strikeCount').textContent=j<0?'打鍵前':(j+1).toLocaleString('ja-JP')+' 打目';
  prev.disabled=j<=0;
  next.disabled=j+1>=replay.keys.length;
}
const copy=$('#copy'),caret=$('#caret');
export function followCaret(force=true){
  const y=caret.offsetTop;
  if(force||y<copy.scrollTop+2||y+caret.offsetHeight+12>copy.scrollTop+copy.clientHeight){
    const line=parseFloat(getComputedStyle(copy).lineHeight);
    copy.scrollTop=Math.max(0,Math.ceil((y+caret.offsetHeight+10-copy.clientHeight)/line)*line);
  }
}
function renderDocument(replay,ms){
  const {edits,source}=replay;
  // Backward seeks rebuild from anonymized edits. Forward playback applies only new edits.
  if(editIndex&&edits[editIndex-1][0]>ms){editIndex=0;documentText=''}
  while(editIndex<edits.length&&edits[editIndex][0]<=ms){
    const edit=edits[editIndex++];
    if(edit.length===3)continue;
    const [, , ,from,removed]=edit;
    const insert=edit.slice(5).map(i=>i===-1?'\n':i===-2?'·':source[i]).join('');
    documentText=documentText.slice(0,from)+insert+documentText.slice(from+removed);
  }
  const state=edits[editIndex-1];
  if(shown!==state){
    shown=state;
    const [,pos,pending]=state||[0,0,0];
    $('#confirmed').textContent=documentText.slice(0,pos);
    $('#pending').textContent='·'.repeat(pending);
    $('#after').textContent=documentText.slice(pos);
    followCaret(false);
  }
  return state?.[2];
}
export function typing(t,replay,duration){
  if(!replay)return;
  const {keys}=replay,ms=Math.floor(t*1000+.0001);
  const j=lower(keys,ms+1)-1,age=ms-keys[j];
  showKeys(replay,j);
  const pending=renderDocument(replay,ms);
  caret.classList.toggle('hit',age<80);
  const restart=j>0&&keys[j]-keys[j-1]>=2000;
  const gap=(keys[j+1]??duration*1000)-keys[j];
  const activity=j<0?'入力前':gap>=2000&&age>=100?'休止 '+(age/1000).toFixed(1)+' 秒':
    restart&&age<600?'入力を再開':pending?'変換中':age<500?'打鍵中':'打鍵の合間';
  if($('#activity').textContent!==activity)$('#activity').textContent=activity;
}
