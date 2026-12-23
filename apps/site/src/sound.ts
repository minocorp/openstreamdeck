type Track = { name: string; bpm: number; root: number; notes: number[]; chord: number[]; wave: OscillatorType; rows: boolean[][] };

const row = (steps: string) => [...steps].map((step) => step !== ".");
const note = (name: number, notes: number[]) => notes.map((offset) => name + offset);

// Written for this page, so there is nothing to license or to download. The rows are kick, snare, hat, bass and chord.
export const TRACKS: Track[] = [
  { name: "Fifteen Keys", bpm: 112, root: 45, notes: note(45, [0, 0, 0, 0, 0, 0, 3, 3, 5, 5, 5, 5, 5, -2, -2, -2]), chord: [69, 72, 76], wave: "sawtooth", rows: [row("x...x...x...x..."), row("....x.......x..."), row("..x...x...x...xx"), row("x..x..x.x..x.x.."), row("x.....x.........")] },
  { name: "Second Row", bpm: 96, root: 41, notes: note(41, [0, 0, 0, 0, 0, 3, 3, 3, -5, -5, -5, -5, -2, -2, 0, 0]), chord: [68, 72, 75], wave: "triangle", rows: [row("x..x....x..x...."), row("....x.......x..x"), row("x.x.x.x.x.x.x.x."), row("x...x.x.x...x.x."), row("x.......x.......")] },
  { name: "Long Press", bpm: 124, root: 38, notes: note(38, [0, 0, 0, 0, 0, 0, 3, 3, 0, 0, 0, 0, 0, 7, 5, 5]), chord: [65, 69, 74], wave: "square", rows: [row("x...x...x...x.x."), row("....x.......x..."), row("..x...x...x...x."), row("xx.x.xx.xx.x.xx."), row("x.....x...x.....")] },
];

const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

class Sound extends EventTarget {
  playing = false;
  muted = false;
  volume = 0.7;
  track = 0;
  private context?: AudioContext;
  private master?: GainNode;
  private noise?: AudioBuffer;
  private timer = 0;
  private step = 0;
  private next = 0;

  /** Browsers allow sound only after a press, so everything is set up on the first one. */
  private start() {
    if (!this.context) {
      const context = new AudioContext();
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -8;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      this.master = context.createGain();
      this.master.connect(limiter).connect(context.destination);
      this.noise = context.createBuffer(1, context.sampleRate / 5, context.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      this.context = context;
      this.level();
    }
    if (this.context.state !== "running") void this.context.resume();
    return this.context;
  }

  unlock() {
    this.start();
  }

  private level() {
    this.master?.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.5, this.context?.currentTime ?? 0, 0.01);
    this.dispatchEvent(new Event("change"));
  }

  private shape(source: AudioScheduledSourceNode, filter: BiquadFilterNode, at: number, length: number, gain: number) {
    const envelope = this.context!.createGain();
    envelope.gain.setValueAtTime(gain, at);
    envelope.gain.exponentialRampToValueAtTime(0.001, at + length);
    source.connect(filter).connect(envelope).connect(this.master!);
    source.start(at);
    source.stop(at + length);
  }

  private tone(at: number, from: number, to: number, length: number, gain: number, wave: OscillatorType = "sine", cutoff = 12_000) {
    const source = this.context!.createOscillator();
    const filter = this.context!.createBiquadFilter();
    source.type = wave;
    source.frequency.setValueAtTime(from, at);
    if (to !== from) source.frequency.exponentialRampToValueAtTime(to, at + length);
    filter.frequency.value = cutoff;
    this.shape(source, filter, at, length, gain);
  }

  private hiss(at: number, length: number, gain: number, frequency: number) {
    const source = this.context!.createBufferSource();
    const filter = this.context!.createBiquadFilter();
    source.buffer = this.noise!;
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    this.shape(source, filter, at, length, gain);
  }

  click() {
    const at = this.start().currentTime;
    this.hiss(at, 0.025, 0.35, 2600);
    this.tone(at, 210, 90, 0.05, 0.28);
  }

  shutter() {
    const at = this.start().currentTime;
    this.hiss(at, 0.05, 0.7, 4200);
    this.hiss(at + 0.09, 0.07, 0.5, 2400);
  }

  toggle(playing = !this.playing) {
    const context = this.start();
    this.playing = playing;
    clearInterval(this.timer);
    if (playing) {
      this.step = 0;
      this.next = context.currentTime + 0.05;
      this.timer = window.setInterval(() => this.schedule(), 25);
    }
    this.dispatchEvent(new Event("change"));
  }

  skip(by: number) {
    this.track = (this.track + by + TRACKS.length) % TRACKS.length;
    this.toggle(true);
  }

  mute() {
    this.muted = !this.muted;
    this.level();
  }

  louder(by: number) {
    this.muted = false;
    this.volume = Math.round(Math.min(1, Math.max(0.1, this.volume + by)) * 10) / 10;
    this.level();
  }

  private schedule() {
    const context = this.context!;
    const { bpm, rows, notes, chord, wave } = TRACKS[this.track]!;
    // A background tab wakes this timer rarely. Skip what was missed instead of playing it all at once.
    if (this.next < context.currentTime) this.next = context.currentTime + 0.02;
    while (this.next < context.currentTime + 0.12) {
      const { step, next: at } = this;
      const [kick, snare, hat, bass, chords] = rows.map((steps) => steps[step]);
      if (kick) this.tone(at, 150, 42, 0.22, 0.9);
      if (snare) this.hiss(at, 0.13, 0.5, 1800);
      if (hat) this.hiss(at, 0.045, 0.2, 8500);
      if (bass) this.tone(at, hertz(notes[step]!), hertz(notes[step]!), 0.2, 0.36, wave, 700);
      if (chords) for (const pitch of chord) this.tone(at, hertz(pitch), hertz(pitch), 0.5, 0.08, "sawtooth", 1900);
      setTimeout(() => this.playing && this.dispatchEvent(new CustomEvent("step", { detail: step })), Math.max(0, (at - context.currentTime) * 1000));
      this.next += 15 / bpm;
      this.step = (step + 1) % 16;
    }
  }
}

export const sound = new Sound();
