// One buffer per mean cycle. Both voices share the exact same timebase.
const tau = Math.PI * 2;
export function render(row, mode, rate) {
  const [period, top, ...shape] = row;
  const n = Math.round(period * rate), samples = new Float32Array(n);
  if (mode === 'attack') {
    // Rounded wood-like onset and a quieter, slightly inharmonic ring.
    for (const [at, hz] of [[0, 293.665], [top, 440]]) {
      const offset = Math.round(at * rate);
      for (let i = 0; i < rate * 1.4; i++) {
        const t = i / rate, a = tau * hz * t;
        const attack = 1 - Math.exp(-t * 560);
        samples[(offset+i)%n] += attack * (
          .52 * Math.sin(a) * Math.exp(-6*t) +
          .13 * Math.sin(2.01*a) * Math.exp(-10*t) +
          .08 * Math.sin(4.12*a) * Math.exp(-25*t));
      }
    }
  } else {
    // Signed, normalized chest speed. Round the phase integral for a seamless loop.
    const slope = shape.map((_,i) => {
      if (i === 0 || i === 32 || i === 64) return 0;
      return (shape[i+1]-shape[i-1]) * 16 / (i<32 ? top : period-top);
    });
    const freq = new Float64Array(n);
    let turns = 0;
    for (let i=0;i<n;i++) {
      const t=i*period/n, u=t<top ? 32*t/top : 32+32*(t-top)/(period-top);
      const j=Math.floor(u), v=slope[j]+(u-j)*(slope[j+1]-slope[j]);
      freq[i]=293.665 * 2**(.62*Math.tanh(v)) / rate;
      turns+=freq[i];
    }
    let phase=0;
    const correction=(Math.round(turns)-turns)/n;
    for (let i=0;i<n;i++) {
      samples[i]=.20*Math.sin(phase)+.032*Math.sin(2*phase)+.009*Math.sin(3*phase);
      phase+=tau*(freq[i]+correction);
    }
  }
  return samples;
}

export class Player {
  async enable() {
    if (!this.ctx) this.ctx = new AudioContext();
    await this.ctx.resume();
  }
  volume(v) {
    this.level = (v/100)**1.6;
    if (this.src) this.gain.gain.setTargetAtTime(this.level,this.ctx.currentTime,.012);
  }
  stop() {
    if (!this.src) return;
    const t=this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setTargetAtTime(0,t,.008);
    this.src.stop(t+.06);
    this.src=null;
  }
  start(row,mode,offset=0) {
    this.stop();
    const ctx=this.ctx, samples=render(row,mode,ctx.sampleRate);
    const src=ctx.createBufferSource(), gain=ctx.createGain();
    src.buffer=ctx.createBuffer(1,samples.length,ctx.sampleRate);
    src.buffer.copyToChannel(samples,0);
    src.loop=true;
    src.connect(gain).connect(ctx.destination);
    const t=ctx.currentTime+.02;
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(this.level,t+(mode==='attack'?.003:.06));
    this.length=src.buffer.duration;
    this.origin=t-offset;
    this.src=src;
    this.gain=gain;
    src.start(t,offset);
  }
  get position() {
    return Math.max(0,this.ctx.currentTime-this.origin) % this.length;
  }
}
