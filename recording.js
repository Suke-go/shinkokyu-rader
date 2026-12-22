// Only elapsed time, displacement and quality/turning point flags enter a trace.
export function parse(bytes) {
  const view=new DataView(bytes);
  let pos=0;
  function read(){
    const n=view.getUint32(pos,true),duration=view.getFloat32(pos+4,true);
    pos+=8;
    const t=new Float32Array(bytes.slice(pos,pos+4*n));
    const x=new Float32Array(bytes.slice(pos+4*n,pos+8*n));
    const flags=new Uint8Array(bytes,pos+8*n,n);
    pos+=9*n;
    return {t,x,flags,duration};
  }
  return {task:read(),rest:read()};
}
export function lower(t,v){
  let a=0,b=t.length;
  while(a<b){const m=(a+b)>>>1;if(t[m]<v)a=m+1;else b=m}
  return a;
}
// At 100 Hz in source time, use a short symmetric difference on the original timestamps.
export function envelopes(r,start,end){
  const {t,x,flags}=r;
  const n=Math.max(2,Math.ceil((end-start)*100)+1),amp=new Float32Array(n),hz=new Float32Array(n);
  let j=lower(t,start);
  for(let i=0;i<n;i++){
    const u=start+(end-start)*i/(n-1);
    while(j<t.length && t[j]<u)j++;
    hz[i]=293.665;
    if(!j || j>=t.length || ((flags[j]|flags[j-1])&3))continue;
    amp[i]=1;
    const a=Math.max(0,j-4),b=Math.min(t.length-1,j+3);
    const v=(x[b]-x[a])/Math.max(.025,t[b]-t[a]);
    hz[i]*=2**(.62*Math.tanh(v/3));
  }
  // Soften transitions into masked sections, without filling in a gap.
  amp[0]=amp[n-1]=0;
  for(let i=1;i<n;i++)amp[i]=Math.min(amp[i],amp[i-1]+.25);
  for(let i=n-2;i>=0;i--)amp[i]=Math.min(amp[i],amp[i+1]+.25);
  return {amp,hz};
}
function chime(ctx,hz){
  const buf=ctx.createBuffer(1,Math.round(ctx.sampleRate*1.4),ctx.sampleRate);
  const samples=buf.getChannelData(0);
  for(let i=0;i<samples.length;i++){
    const s=i/ctx.sampleRate,a=Math.PI*2*hz*s;
    samples[i]=(1-Math.exp(-560*s))*(.52*Math.sin(a)*Math.exp(-6*s)+
      .13*Math.sin(2.01*a)*Math.exp(-10*s)+.08*Math.sin(4.12*a)*Math.exp(-25*s));
  }
  return buf;
}
// A short dry tap. Only time is encoded, never key identity.
function tap(ctx){
  const buffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.046),ctx.sampleRate);
  const samples=buffer.getChannelData(0);
  let seed=17;
  for(let i=0;i<samples.length;i++){
    const t=i/ctx.sampleRate,w=2*Math.PI*t;
    seed=seed*16807%2147483647;
    samples[i]=(1-Math.exp(-7500*t))*(.42*(2*seed/2147483647-1)*Math.exp(-340*t)
      +(.35*Math.sin(w*931)+.2*Math.sin(w*1883))*Math.exp(-145*t));
  }
  return buffer;
}
// Schedule against the audio clock, independent of drawing and browser timers.
export function playTrace(player,r,mode,start,end,speed,keys,keyLevel=0){
  player.stop();
  const ctx=player.ctx,gate=ctx.createGain(),gain=ctx.createGain();
  gate.connect(gain).connect(ctx.destination);
  const {amp,hz}=envelopes(r,start,end);
  const duration=(end-start)/speed;
  const nodes=[];
  let tone;
  if(mode==='flow'){
    tone=ctx.createOscillator();
    const scale=ctx.createGain();
    scale.gain.value=.20;
    tone.connect(scale).connect(gate);
  }else{
    player.bells??=[chime(ctx,293.665),chime(ctx,440)];
    for(let j=lower(r.t,start);j<r.t.length && r.t[j]<end;j++){
      if(!(r.flags[j]&12))continue;
      const src=ctx.createBufferSource();
      src.buffer=player.bells[(r.flags[j]&4)?1:0];
      src.connect(gate);
      nodes.push([src,(r.t[j]-start)/speed]);
    }
  }
  const taps=keys?ctx.createGain():null;
  if(taps){
    taps.gain.value=keyLevel;
    taps.connect(ctx.destination);
    player.tap??=tap(ctx);
    for(let j=lower(keys,start*1000-1e-6);j<keys.length&&keys[j]<end*1000-1e-6;j++){
      const node=ctx.createBufferSource();
      node.buffer=player.tap;
      node.connect(taps);
      nodes.push([node,(keys[j]/1000-start)/speed]);
    }
  }
  const origin=ctx.currentTime+.04;
  gain.gain.value=player.level;
  gate.gain.setValueCurveAtTime(amp,origin,duration);
  if(tone){
    tone.frequency.setValueCurveAtTime(hz,origin,duration);
    tone.start(origin);tone.stop(origin+duration);
  }
  for(const [node,delay] of nodes)node.start(origin+delay);
  player.gain=gain;
  player.src={
    get elapsed(){return Math.min(end,start+Math.max(0,ctx.currentTime-origin)*speed)},
    keyVolume(level){taps?.gain.setTargetAtTime(level,ctx.currentTime,.012)},
    stop(when){
      taps?.gain.setTargetAtTime(0,ctx.currentTime,.006);
      tone?.stop(when);for(const [node] of nodes)node.stop(when)
    }
  };
}
export const clock=t=>[Math.floor(t/60),Math.floor(t%60)].map(v=>String(v).padStart(2,'0')).join(':');
function add(host,kind,attrs,text=''){
  const element=document.createElementNS('http://www.w3.org/2000/svg',kind);
  for(const [k,v] of Object.entries(attrs))element.setAttribute(k,v);
  element.textContent=text;
  host.append(element);
  return element;
}
export function plot(host,r,start,end,bins,marks,seek,pairedScale=0){
  const {t,x,flags}=r,w=host.clientWidth,h=host.clientHeight;
  const from=lower(t,start),to=lower(t,end),compact=w<540;
  const left=compact?32:45,right=w-18,bottom=h-(bins?64:30),top=34,mid=(top+bottom)/2;
  let peak=Math.max(.5,pairedScale);
  for(let j=from;j<to;j++)if(!(flags[j]&2))peak=Math.max(peak,Math.abs(x[j]));
  peak=Math.ceil(peak*2)/2;
  const X=s=>left+(right-left)*(s-start)/(end-start),Y=v=>mid-(bottom-top)*.5*v/peak;
  host.replaceChildren();
  const label=(xx,yy,text,anchor='middle',cls='')=>add(host,'text',{x:xx,y:yy,'text-anchor':anchor,class:cls},text);
  const line=(x1,y1,x2,y2,stroke)=>add(host,'line',{x1,y1,x2,y2,stroke});
  line(left,mid,right,mid,'#d4d9dc');
  label(left-7,top+4,peak,'end');label(left-7,mid+4,'mm','end');label(left-7,bottom,'−'+peak,'end');
  const ticks=compact?2:6;
  for(let i=0;i<=ticks;i++){
    const s=start+(end-start)*i/ticks;
    label(X(s),h-5,clock(s));
  }
  let paths=['',''];
  for(let j=from+1;j<to;j++){
    const flag=flags[j]|flags[j-1];
    if(flag&2)continue;
    const a=X(t[j-1]).toFixed(2),b=Y(x[j-1]).toFixed(2);
    const c=X(t[j]).toFixed(2),d=Y(x[j]).toFixed(2);
    paths[flag&1]+='M'+a+' '+b+'L'+c+' '+d;
  }
  paths.forEach((d,i)=>add(host,'path',{d,stroke:i?'#a3a8ad':'#234e9b','stroke-linecap':'round','stroke-width':end-start>65?1:1.7,fill:'none'}));
  if(end-start<=61){
    for(let j=from;j<to;j++)if(flags[j]&12)add(host,'circle',{cx:X(t[j]),cy:Y(x[j]),r:compact?2.4:3.1,stroke:'#234e9b',fill:flags[j]&4?'#234e9b':'#f8f8f5'});
  }
  if(bins){
    const base=h-28;
    label(left-6,base-3,'打鍵','end');
    let path='';
    for(let i=Math.ceil(start*5);i<end*5;i++){
      if(bins[i])path+='M'+X(i/5).toFixed(2)+' '+base+'v-'+Math.min(23,5+bins[i]*5);
    }
    add(host,'path',{d:path,stroke:'#65798f','stroke-width':Math.max(1,Math.min(3,.11*(right-left)/(end-start)))});
  }
  for(const [time,name] of marks){
    if(time<start||time>end)continue;
    const xx=X(time);
    line(xx,23,xx,h-26,'#9fa9b3').setAttribute('stroke-dasharray','3 4');
    label(xx,16,name,name==='確定'||name==='停止'?'end':marks.length===1?'middle':'start','tag');
  }
  const cursor=line(left,top-7,left,h-26,'#234e9b');
  const dot=add(host,'circle',{r:4.8,fill:'#234e9b',stroke:'#f8f8f5','stroke-width':1.4});
  host.onclick=e=>seek(start+(end-start)*Math.min(1,Math.max(0,(e.clientX-host.getBoundingClientRect().left-left)/(right-left))));
  return time=>{
    const j=lower(t,time),xx=X(time);
    cursor.setAttribute('x1',xx);cursor.setAttribute('x2',xx);
    if(j<1||j>=t.length||((flags[j]|flags[j-1])&2)){dot.setAttribute('opacity','0');return}
    const v=x[j-1]+(x[j]-x[j-1])*(time-t[j-1])/Math.max(1e-6,t[j]-t[j-1]);
    dot.setAttribute('opacity','1');dot.setAttribute('cx',xx);dot.setAttribute('cy',Y(v));
  };
}
