import { WEAPONS } from '../shared/physics'

export class Sound {
  ctx?: AudioContext
  gain?: GainNode
  volume = 0.5
  lastStep = 0
  start() {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.gain = this.ctx.createGain()
      this.gain.gain.value = this.volume
      this.gain.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }
  setVolume(v: number) {
    this.volume = v
    if (this.gain) this.gain.gain.value = v
  }
  // `at` schedules the sound `at` seconds from now on the audio clock, so
  // timed sequences stay tight even when the main thread is busy.
  noise(duration: number, volume: number, freq: number, at = 0) {
    if (!this.ctx || !this.gain) return
    const c = this.ctx,
      buffer = c.createBuffer(1, c.sampleRate * duration, c.sampleRate),
      data = buffer.getChannelData(0),
      t0 = c.currentTime + Math.max(0, at)
    for (let i = 0; i < data.length; i++)
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2)
    const source = c.createBufferSource()
    source.buffer = buffer
    const filter = c.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = freq
    const gain = c.createGain()
    gain.gain.value = volume
    source.connect(filter).connect(gain).connect(this.gain)
    source.start(t0)
  }
  tone(
    f: number,
    to: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine',
    at = 0,
  ) {
    if (!this.ctx || !this.gain) return
    const c = this.ctx,
      o = c.createOscillator(),
      g = c.createGain(),
      t0 = c.currentTime + Math.max(0, at)
    o.type = type
    o.frequency.setValueAtTime(f, t0)
    o.frequency.exponentialRampToValueAtTime(to, t0 + duration)
    g.gain.setValueAtTime(volume, t0)
    g.gain.exponentialRampToValueAtTime(0.001, t0 + duration)
    o.connect(g).connect(this.gain)
    o.start(t0)
    o.stop(t0 + duration)
  }
  shot(remote = false) {
    this.noise(0.16, remote ? 0.09 : 0.23, remote ? 1300 : 5500)
    this.tone(145, 42, 0.12, remote ? 0.03 : 0.17, 'triangle')
  }
  sniper(remote = false, dist = 0, cycle = WEAPONS.sniper.interval, bolts = true) {
    // Loud crack with a low boom tail; a distant shot fades with range.
    const fall = remote ? Math.max(0.22, 1 - dist / 70) : 1
    this.noise(0.055, 0.3 * fall, 5200)
    this.noise(0.42, 0.15 * fall, 900)
    this.tone(150, 38, 0.24, 0.18 * fall, 'triangle')
    if (remote) return
    this.tone(2400, 900, 0.05, 0.05, 'square')
    // `bolts` is off when a killcam replays a shot too close to the respawn for
    // the whole cycle to ring out.
    if (!bolts) return
    // Bolt action spread across the fire cycle: lift, draw, rear stop, push,
    // seat, lock. The last clunk lands just before the next shot is ready.
    const at = (f: number) => f * cycle
    this.noise(0.035, 0.14, 5400, at(0.17))
    this.tone(1900, 1200, 0.04, 0.07, 'square', at(0.17))
    this.noise(0.16, 0.075, 2600, at(0.24))
    this.tone(540, 380, 0.15, 0.04, 'sawtooth', at(0.24))
    this.noise(0.045, 0.15, 4200, at(0.42))
    this.tone(1250, 700, 0.05, 0.095, 'triangle', at(0.42))
    this.noise(0.13, 0.07, 2300, at(0.56))
    this.tone(400, 560, 0.11, 0.036, 'sawtooth', at(0.56))
    this.noise(0.045, 0.16, 3600, at(0.72))
    this.tone(900, 420, 0.055, 0.105, 'triangle', at(0.72))
    this.noise(0.06, 0.18, 2800, at(0.9))
    this.tone(620, 220, 0.075, 0.135, 'triangle', at(0.9))
  }
  ward() {
    // Sword ward: steel turning a bullet into a bright ring.
    this.tone(2100, 1150, 0.09, 0.085, 'triangle')
    this.tone(3300, 2400, 0.045, 0.035, 'square')
    this.noise(0.05, 0.09, 6000)
  }
  sword() {
    // Blade whoosh: a short filtered breath through the air.
    this.noise(0.2, 0.1, 1400)
    this.tone(420, 110, 0.2, 0.045, 'sine')
  }
  clang() {
    this.tone(1480, 720, 0.09, 0.06, 'triangle')
    this.noise(0.05, 0.08, 6000)
  }
  hit() {
    this.tone(920, 660, 0.06, 0.11, 'triangle')
  }
  kill() {
    this.tone(880, 1400, 0.14, 0.14)
    setTimeout(() => this.tone(1320, 1760, 0.13, 0.1), 90)
  }
  downed() {
    // Death sting: the blow that drops you, then a dark two-voice brass fall
    // through a closing filter with a sub thump under it. The long tail sits
    // behind the DOWNED stamp while the death view holds.
    if (!this.ctx || !this.gain) return
    const c = this.ctx,
      t0 = c.currentTime
    this.noise(0.16, 0.2, 1900)
    this.tone(165, 44, 0.24, 0.2, 'triangle')
    this.tone(72, 29, 0.8, 0.19, 'sine', 0.03)
    for (const [detune, vol] of [
      [-8, 0.085],
      [8, 0.06],
    ] as const) {
      const o = c.createOscillator(),
        f = c.createBiquadFilter(),
        g = c.createGain()
      o.type = 'sawtooth'
      o.detune.value = detune
      o.frequency.setValueAtTime(196, t0 + 0.04)
      o.frequency.exponentialRampToValueAtTime(92, t0 + 1.0)
      f.type = 'lowpass'
      f.Q.value = 1.3
      f.frequency.setValueAtTime(1500, t0 + 0.04)
      f.frequency.exponentialRampToValueAtTime(230, t0 + 0.95)
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.07)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.1)
      o.connect(f).connect(g).connect(this.gain)
      o.start(t0)
      o.stop(t0 + 1.15)
    }
  }
  // Clicks land on the same beats as the first-person reload animation.
  reload(kind: 'rifle' | 'sniper' = 'rifle') {
    if (kind === 'sniper') {
      this.noise(0.06, 0.14, 3200)
      setTimeout(() => this.noise(0.12, 0.12, 1200), 520)
      setTimeout(() => this.noise(0.06, 0.16, 4300), 1900)
      setTimeout(() => this.noise(0.07, 0.15, 2100), 2200)
      setTimeout(() => this.noise(0.06, 0.14, 5200), 2380)
    } else {
      this.noise(0.06, 0.13, 3500)
      setTimeout(() => this.noise(0.1, 0.12, 1700), 420)
      setTimeout(() => this.noise(0.05, 0.15, 4800), 1180)
      setTimeout(() => this.noise(0.07, 0.14, 2600), 1400)
    }
  }
  step(time: number, speed: number) {
    if (time - this.lastStep > Math.max(0.2, 0.43 - speed * 0.013)) {
      this.noise(0.065, 0.045, 650)
      this.lastStep = time
    }
  }
}
