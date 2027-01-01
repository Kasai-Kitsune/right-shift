import {
  body,
  DT,
  EYE,
  HEIGHT,
  idleInput,
  move,
  RESPAWN_DELAY,
  slide,
  spray,
  WEAPONS,
  type Input,
  type Weapon,
} from './physics'
import { direction, rayBox, spawns, wallDistance, waypoints } from './world'
import { route } from './navigation'
import type { Vec3 } from './world'
import type { GameEvent, Player, Snapshot, Stats } from './protocol'

const SPAWN_PROTECT = 2
// Spawn safety. Fresh players avoid enemies, their sight lines and the open
// lanes around them; tune the respawn feel here.
const SPAWN_MIN_DISTANCE = 9
const SPAWN_NEAR = 16
const SPAWN_WATCHED = 24
const SPAWN_WATCH_PENALTY = 40
const SPAWN_SEEN_PENALTY = 14
const SPAWN_REACH = 36
// Longsword feel: the blade grabs at anyone near the crosshair, bends the
// swing toward them and lunges into striking distance.
const SWORD_REACH = 3
const SWORD_NEAR = 1.6
const SWORD_LUNGE_MAX = 2.6
const SWORD_LUNGE_SPEED = 15
// Stick range is exactly what one lunge can close, so a sticky hit never lands
// from further away than the attacker can actually reach.
const SWORD_STICK_RANGE = SWORD_NEAR + SWORD_LUNGE_MAX
const SWORD_CONE = 0.45
// Cosine of the half-angle of the sword's ward: shots arriving within about
// 72 degrees of straight ahead are turned aside; flank and rear shots are not.
const SWORD_WARD_ARC = 0.3
const TAU = Math.PI * 2
const wrap = (a: number) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

// Each opponent has a different set of human limits: reaction time, how fast
// they swing a rifle around, first-shot scatter, trigger discipline and eyes.
type BotProfile = {
  weapon: 'rifle' | 'sniper' // bots pick a gun at spawn; they never carry the sword
  reaction: number // seconds before a newly seen target can be fired on
  turn: number // radians per second the aim swings
  spread: number // steady aim wander in radians
  settle: number // how fast first-shot scatter tightens while tracking
  burst: [number, number] // rounds per burst
  rest: [number, number] // seconds between bursts
  fov: number // half-angle of clear vision in radians
  reach: number // furthest distance they will open fire at
  prowl: number // chance to wander instead of hunting
  trigger: [number, number] // metres of aim slack before a burst may start
  scatter: number // radians of aim error on each axis when the trigger breaks
}
// Slate is the marksman: a scoped rifle, a long reach and a slow, deliberate
// temperament. The other four press in with rifles.
const PROFILES: Record<string, BotProfile> = {
  flint: { weapon: 'rifle', reaction: 0.44, turn: 4.2, spread: 0.05, settle: 1.9, burst: [3, 5], rest: [0.7, 1.15], fov: 1.05, reach: 28, prowl: 0.5, trigger: [0.75, 0.8], scatter: 0 },
  mica: { weapon: 'rifle', reaction: 0.52, turn: 3.7, spread: 0.054, settle: 1.65, burst: [3, 4], rest: [0.75, 1.2], fov: 1.0, reach: 27, prowl: 0.6, trigger: [0.75, 0.8], scatter: 0 },
  slate: { weapon: 'sniper', reaction: 0.9, turn: 1.85, spread: 0.04, settle: 0.85, burst: [1, 1], rest: [0.55, 1.1], fov: 0.92, reach: 62, prowl: 0.62, trigger: [0.7, 0.5], scatter: 0.024 },
  onyx: { weapon: 'rifle', reaction: 0.48, turn: 3.9, spread: 0.052, settle: 1.8, burst: [3, 5], rest: [0.75, 1.25], fov: 1.0, reach: 27, prowl: 0.58, trigger: [0.75, 0.8], scatter: 0 },
  jasper: { weapon: 'rifle', reaction: 0.4, turn: 4.5, spread: 0.058, settle: 1.6, burst: [3, 4], rest: [0.8, 1.25], fov: 1.05, reach: 27, prowl: 0.55, trigger: [0.75, 0.8], scatter: 0 },
}
const DEFAULT_PROFILE: BotProfile = { weapon: 'rifle', reaction: 0.5, turn: 3.9, spread: 0.055, settle: 1.7, burst: [3, 4], rest: [0.75, 1.2], fov: 1.0, reach: 27, prowl: 0.6, trigger: [0.75, 0.8], scatter: 0 }

type Brain = {
  profile: BotProfile
  seed: number
  rand: () => number
  turnDir: number
  targetId?: string
  lastSeen: number
  lastSeenPos: Vec3
  trackSince: number
  reactUntil: number
  alertPos: Vec3 | null
  alertUntil: number
  dest: Vec3 | null
  destHunt: boolean
  routeAt: number
  scanUntil: number
  strafe: number
  advance: number
  strafeUntil: number
  jumpAt: number
  burstLeft: number
  burstUntil: number
  nextBurstAt: number
  lastAmmo: number
}

type Actor = {
  p: Player
  input: Input
  queue: Input[]
  lastSeq: number
  nextShot: number
  lastFire: number
  target: number
  stuck: number
  path: Vec3[]
  nextRoute: number
  joined: number
  earned: Stats
  brain: Brain
  lastHitBy?: string
  lastHitAt: number
  // Rounds still loaded for each gun, kept while the sword or the other gun is out.
  mags: Record<'rifle' | 'sniper', number>
  lunge?: { dx: number; dz: number; left: number; speed: number }
}

function hashText(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}
function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Game {
  actors = new Map<string, Actor>()
  events: GameEvent[] = []
  time = 0
  roundEnds = 240
  restartAt = 0
  roundId = crypto.randomUUID()
  onResult?: (id: string, stats: Stats) => void

  private brain(id: string, bot: boolean): Brain {
    const seed = hashText(id)
    return {
      profile: bot ? (PROFILES[id.toLowerCase()] ?? DEFAULT_PROFILE) : DEFAULT_PROFILE,
      seed: (seed % 1000) / 100,
      rand: seeded(seed),
      turnDir: 1,
      lastSeen: -99,
      lastSeenPos: { x: 0, y: 0, z: 0 },
      trackSince: -99,
      reactUntil: 0,
      alertPos: null,
      alertUntil: 0,
      dest: null,
      destHunt: false,
      routeAt: 0,
      scanUntil: 0,
      strafe: 0,
      advance: 0,
      strafeUntil: 0,
      jumpAt: -99,
      burstLeft: 0,
      burstUntil: 0,
      nextBurstAt: 0,
      lastAmmo: 30,
    }
  }

  add(id: string, name: string, bot = false) {
    if (this.actors.has(id)) return this.actors.get(id)!.p
    const a: Actor = {
      p: {
        ...body(),
        id,
        name,
        yaw: 0,
        pitch: 0,
        health: 100,
        kills: 0,
        deaths: 0,
        weapon: 'rifle',
        ammo: 30,
        reloadUntil: 0,
        respawnAt: 0,
        protectedUntil: 0,
        ack: 0,
        bot,
        shot: 0,
        aim: false,
      },
      input: idleInput(),
      queue: [],
      lastSeq: 0,
      nextShot: 0,
      lastFire: 0,
      target: Math.floor(Math.random() * waypoints.length),
      stuck: 0,
      path: [],
      nextRoute: 0,
      joined: this.time,
      earned: { kills: 0, deaths: 0, wins: 0, matches: 0 },
      brain: this.brain(id, bot),
      lastHitAt: -99,
      mags: { rifle: WEAPONS.rifle.mag, sniper: WEAPONS.sniper.mag },
    }
    this.actors.set(id, a)
    this.spawn(a)
    return a.p
  }
  remove(id: string) {
    const a = this.actors.get(id)
    if (a) this.save(a, false)
    this.actors.delete(id)
  }
  enqueue(id: string, inputs: Input[]) {
    const a = this.actors.get(id)
    if (!a) return
    for (const i of inputs) {
      if (i.seq <= a.lastSeq) continue
      // A jump past the window means the two sides lost step (a long stall or
      // pause): drop the stale buffer and carry on from the newest input
      // instead of locking this player out for good.
      if (i.seq > a.lastSeq + 512) a.queue.length = 0
      // A full buffer means a backlog: reject the surplus, do not let a flood
      // skip the simulation ahead.
      else if (a.queue.length >= 12) continue
      a.lastSeq = i.seq
      a.queue.push(i)
    }
  }
  // True when nothing solid blocks the straight line between two points.
  private sees(from: Vec3, to: Vec3) {
    const dx = to.x - from.x,
      dy = to.y - from.y,
      dz = to.z - from.z
    const d = Math.hypot(dx, dy, dz)
    if (d < 0.05) return true
    return wallDistance(from, { x: dx / d, y: dy / d, z: dz / d }) > d - 0.25
  }
  // Pick the spawn that is farthest from enemies and out of their sight lines.
  // A spawn near an enemy is never picked while a safe one exists; when every
  // spawn is close (late round, crowded ring) the least bad one wins.
  pickSpawn(a: Actor) {
    const enemies = [...this.actors.values()].filter((o) => o !== a && o.p.health > 0)
    let best: (typeof spawns)[number] | null = null,
      bestScore = -Infinity,
      fallback = spawns[0],
      fallbackScore = -Infinity
    for (const s of spawns) {
      let nearest = 64,
        seen = 0,
        watched = 0
      for (const e of enemies) {
        const d = Math.hypot(e.p.x - s.x, e.p.z - s.z)
        nearest = Math.min(nearest, d)
        const eye = { x: e.p.x, y: e.p.y + EYE, z: e.p.z }
        if (
          this.sees(eye, { x: s.x, y: s.y + 1.2, z: s.z }) ||
          this.sees(eye, { x: s.x, y: s.y + 0.55, z: s.z })
        ) {
          seen++
          if (d < SPAWN_WATCHED) watched++
        }
      }
      const score =
        Math.min(nearest, SPAWN_REACH) -
        seen * SPAWN_SEEN_PENALTY -
        watched * SPAWN_WATCH_PENALTY -
        (nearest < SPAWN_NEAR ? (SPAWN_NEAR - nearest) * 2.5 : 0) +
        a.brain.rand() * 2.5
      if (score > fallbackScore) {
        fallbackScore = score
        fallback = s
      }
      if (nearest < SPAWN_MIN_DISTANCE) continue
      if (score > bestScore) {
        bestScore = score
        best = s
      }
    }
    return best ?? fallback
  }
  spawn(a: Actor) {
    const s = this.pickSpawn(a)
    const weapon: Weapon = a.p.bot ? a.brain.profile.weapon : 'rifle'
    a.mags = { rifle: WEAPONS.rifle.mag, sniper: WEAPONS.sniper.mag }
    Object.assign(a.p, body(s.x, s.y, s.z), {
      yaw: s.yaw,
      pitch: 0,
      health: 100,
      weapon,
      ammo: WEAPONS[weapon].mag,
      reloadUntil: 0,
      respawnAt: 0,
      protectedUntil: this.time + SPAWN_PROTECT,
      shot: 0,
      aim: false,
    })
    a.lunge = undefined
    a.path = []
    a.nextRoute = 0
    a.input = idleInput()
    a.input.yaw = s.yaw
    a.queue = []
    a.nextShot = this.time + 0.3
    a.lastFire = -99
    a.stuck = 0
    a.lastHitBy = undefined
    a.lastHitAt = -99
    const b = a.brain
    b.targetId = undefined
    b.lastSeen = -99
    b.lastSeenPos = { x: s.x, y: 0, z: s.z }
    b.trackSince = -99
    b.reactUntil = this.time + b.profile.reaction
    b.alertPos = null
    b.alertUntil = 0
    b.dest = null
    b.destHunt = false
    b.routeAt = 0
    b.scanUntil = 0
    b.strafe = 0
    b.advance = 0
    b.strafeUntil = 0
    b.jumpAt = -99
    b.burstLeft = 0
    b.burstUntil = 0
    b.nextBurstAt = this.time + 0.3
    b.lastAmmo = a.p.ammo
  }
  save(a: Actor, completed: boolean) {
    if (a.p.bot) return
    const stats = {
      ...a.earned,
      matches: completed && this.time - a.joined > 10 ? 1 : 0,
    }
    if (Object.values(stats).some((n) => n > 0)) this.onResult?.(a.p.id, stats)
    a.earned = { kills: 0, deaths: 0, wins: 0, matches: 0 }
  }
  tick() {
    this.time += DT
    if (this.restartAt) {
      // Round over: the world is frozen for the result screen, but player
      // inputs keep arriving. Consume one per tick and acknowledge it with no
      // effect, so the buffer never fills (which used to freeze the sequence
      // and lock the player out of moving or shooting after the restart).
      for (const a of this.actors.values()) {
        if (a.p.bot) continue
        const next = a.queue.shift()
        if (next) a.p.ack = next.seq
        a.input = { ...a.input, forward: 0, side: 0, jump: false, fire: false, reload: false }
      }
      if (this.time >= this.restartAt) {
        this.roundEnds = this.time + 240
        this.restartAt = 0
        this.roundId = crypto.randomUUID()
        for (const a of this.actors.values()) {
          a.p.kills = a.p.deaths = 0
          a.joined = this.time
          this.spawn(a)
        }
      }
      return
    }
    if (
      this.time >= this.roundEnds ||
      [...this.actors.values()].some((a) => a.p.kills >= 25)
    ) {
      const ranked = [...this.actors.values()].sort(
        (a, b) => b.p.kills - a.p.kills || a.p.deaths - b.p.deaths,
      )
      const winner = ranked[0]?.p.kills > 0 ? ranked[0] : null
      if (winner) winner.earned.wins++
      this.events.push({ type: 'round', winner: winner?.p.id ?? null })
      for (const a of this.actors.values()) this.save(a, true)
      this.restartAt = this.time + 9
      return
    }
    for (const a of this.actors.values()) {
      const p = a.p
      if (p.health <= 0) {
        a.queue = []
        if (this.time >= p.respawnAt) this.spawn(a)
        continue
      }
      if (p.bot) this.bot(a)
      else {
        const next = a.queue.shift()
        if (next) {
          a.input = next
          p.ack = next.seq
        } else {
          a.input = {
            ...a.input,
            forward: 0,
            side: 0,
            jump: false,
            fire: false,
            reload: false,
          }
        }
      }
      const i = a.input
      p.yaw = i.yaw
      p.pitch = i.pitch
      p.aim = i.aim
      const def = WEAPONS[i.weapon]
      if (i.weapon !== p.weapon) {
        // Switching guns puts the old magazine aside and cancels a reload.
        if (!WEAPONS[p.weapon].melee) a.mags[p.weapon as 'rifle' | 'sniper'] = p.ammo
        p.weapon = i.weapon
        p.reloadUntil = 0
        if (!def.melee) p.ammo = a.mags[p.weapon as 'rifle' | 'sniper']
      }
      if (a.lunge) {
        // A melee lunge glides through the next ticks instead of teleporting.
        const step = Math.min(a.lunge.left, a.lunge.speed * DT)
        slide(p, a.lunge.dx * step, a.lunge.dz * step)
        a.lunge.left -= step
        if (a.lunge.left <= 1e-4) a.lunge = undefined
      }
      move(p, i)
      if (p.reloadUntil && this.time >= p.reloadUntil) {
        p.ammo = def.mag
        if (!def.melee) a.mags[p.weapon as 'rifle' | 'sniper'] = def.mag
        p.reloadUntil = 0
      }
      if (!def.melee && i.reload && p.ammo < def.mag && !p.reloadUntil)
        p.reloadUntil = this.time + def.reload
      if (this.time - a.lastFire > 0.25) p.shot = 0
      if (i.fire && this.time >= a.nextShot && !p.reloadUntil) {
        if (!def.melee && p.ammo === 0) {
          p.reloadUntil = this.time + def.reload
          continue
        }
        this.fire(a)
      }
    }
  }
  // Best sword target near the crosshair: inside the sticky cone and reach,
  // with a clear line to the chest. The result bends the swing and sets the lunge.
  private swordTarget(a: Actor, origin: Vec3, dir: Vec3) {
    let best: { dir: Vec3; dist: number; dx: number; dz: number } | null = null
    let bestScore = Infinity
    for (const other of this.actors.values()) {
      const q = other.p
      if (q.id === a.p.id || q.health <= 0 || q.protectedUntil > this.time) continue
      const dx = q.x - origin.x,
        dy = q.y + 1.02 - origin.y,
        dz = q.z - origin.z
      const dist = Math.hypot(dx, dy, dz)
      if (dist > SWORD_STICK_RANGE || dist < 0.05) continue
      const aim = { x: dx / dist, y: dy / dist, z: dz / dist }
      const ang = Math.acos(
        Math.max(-1, Math.min(1, dir.x * aim.x + dir.y * aim.y + dir.z * aim.z)),
      )
      // Aim slack widens at close range, where a person fills more of the view.
      if (ang > SWORD_CONE + Math.atan2(0.34, Math.max(1, dist))) continue
      if (!this.sees(origin, { x: q.x, y: q.y + 1.02, z: q.z })) continue
      const score = ang * 1.2 + dist * 0.05
      if (score < bestScore) {
        bestScore = score
        best = { dir: aim, dist, dx: q.x - a.p.x, dz: q.z - a.p.z }
      }
    }
    return best
  }
  fire(a: Actor) {
    const p = a.p,
      def = WEAPONS[p.weapon],
      melee = def.melee,
      sniper = p.weapon === 'sniper'
    a.nextShot = this.time + def.interval
    a.lastFire = this.time
    p.protectedUntil = 0
    if (!melee) {
      p.ammo--
      a.mags[p.weapon as 'rifle' | 'sniper'] = p.ammo
    }
    let yaw = p.yaw,
      pitch = p.pitch
    if (p.weapon === 'rifle') {
      const recoil = spray(p.shot, a.input.aim)
      yaw += recoil.yaw
      pitch += recoil.pitch
    } else if (sniper) {
      // An unscoped shot is a rough guess, and a bot's bolt gun never sits
      // perfectly still when the trigger breaks.
      const scatter = p.bot ? a.brain.profile.scatter : a.input.aim ? 0 : 0.032
      if (scatter) {
        yaw += (a.brain.rand() - 0.5) * 2 * scatter
        pitch += (a.brain.rand() - 0.5) * 2 * scatter
      }
    }
    let dir = direction(yaw, pitch)
    p.shot++
    const origin = { x: p.x, y: p.y + EYE, z: p.z }
    let distance = melee ? SWORD_REACH : sniper ? 150 : 90
    if (melee) {
      const sticky = this.swordTarget(a, origin, dir)
      if (sticky) {
        dir = sticky.dir
        distance = sticky.dist + 0.4
        const gap = Math.hypot(sticky.dx, sticky.dz)
        if (gap > SWORD_NEAR + 0.05) {
          const len = gap || 1
          a.lunge = {
            dx: sticky.dx / len,
            dz: sticky.dz / len,
            left: Math.min(gap - SWORD_NEAR, SWORD_LUNGE_MAX),
            speed: SWORD_LUNGE_SPEED,
          }
        }
      }
    }
    distance = Math.min(distance, wallDistance(origin, dir))
    let victim: Actor | undefined,
      head = false
    for (const other of this.actors.values()) {
      const q = other.p
      if (q.id === p.id || q.health <= 0 || q.protectedUntil > this.time)
        continue
      const position = q
      const d = rayBox(
        origin,
        dir,
        { x: position.x - 0.32, y: position.y, z: position.z - 0.32 },
        { x: position.x + 0.32, y: position.y + HEIGHT, z: position.z + 0.32 },
      )
      if (d < distance) {
        distance = d
        victim = other
        head = origin.y + dir.y * d > position.y + 1.3
      }
    }
    // Sword ward: a blade held across the body turns aside part of any bullet
    // that comes from the front. This is what lets a sword bearer close in.
    let damage = head ? def.headDamage : def.damage
    let parry = false
    if (victim && !melee) {
      const v = victim.p,
        ward = WEAPONS[v.weapon].ward ?? 0
      const flat = Math.hypot(dir.x, dir.z)
      // Facing is (-sin yaw, -cos yaw); the shot arrives along -dir.
      const front = flat > 1e-4 ? (Math.sin(v.yaw) * dir.x + Math.cos(v.yaw) * dir.z) / flat : 0
      if (ward > 0 && front > SWORD_WARD_ARC) {
        damage = Math.max(1, Math.round(damage * (1 - ward)))
        parry = true
      }
    }
    const to = {
      x: origin.x + dir.x * distance,
      y: origin.y + dir.y * distance,
      z: origin.z + dir.z * distance,
    }
    this.events.push({
      type: 'shot',
      id: p.id,
      from: origin,
      to,
      weapon: p.weapon,
      hit: victim?.p.id,
      head,
      parry,
    })
    if (victim) {
      const v = victim.p
      victim.lastHitBy = p.id
      victim.lastHitAt = this.time
      v.health = Math.max(0, v.health - damage)
      if (v.health === 0) {
        p.kills++
        a.earned.kills++
        v.deaths++
        victim.earned.deaths++
        v.respawnAt = this.time + RESPAWN_DELAY
        v.vx = v.vy = v.vz = 0
        this.events.push({
          type: 'kill',
          killer: p.id,
          victim: v.id,
          weapon: p.weapon,
          head,
          parry,
        })
      }
    }
  }
  bot(a: Actor) {
    const p = a.p,
      b = a.brain,
      pr = b.profile,
      now = this.time,
      rnd = b.rand
    const i = idleInput()
    i.seq = ++a.lastSeq
    i.yaw = p.yaw
    i.pitch = p.pitch
    i.weapon = p.weapon
    const sniper = p.weapon === 'sniper'

    // Perception: a sight cone with real line of sight, nearby gunfire and pain.
    const eye = { x: p.x, y: p.y + EYE, z: p.z }
    const seen = new Map<string, { o: Actor; d: number; dirYaw: number }>()
    let heard: { o: Actor; pos: Vec3 } | null = null
    for (const o of this.actors.values()) {
      if (o === a || o.p.health <= 0 || o.p.protectedUntil > now) continue
      const dx = o.p.x - p.x,
        dz = o.p.z - p.z
      const d = Math.hypot(dx, dz)
      if (!heard && now - o.lastFire < 0.32 && d < 22)
        heard = { o, pos: { x: o.p.x, y: 0, z: o.p.z } }
      if (d > pr.reach + 5) continue
      const dirYaw = Math.atan2(-dx, -dz)
      if (Math.abs(wrap(dirYaw - p.yaw)) > pr.fov && d > 3.5) continue
      if (!this.sees(eye, { x: o.p.x, y: o.p.y + 1.15, z: o.p.z })) continue
      seen.set(o.p.id, { o, d, dirYaw })
    }
    if (now - a.lastHitAt < 1.6 && a.lastHitBy) {
      const attacker = this.actors.get(a.lastHitBy)
      if (attacker && attacker.p.health > 0 && attacker.p.protectedUntil <= now) {
        b.alertPos = { x: attacker.p.x, y: 0, z: attacker.p.z }
        b.alertUntil = now + 1.6
        if (b.targetId !== attacker.p.id && !seen.size) {
          b.trackSince = now
          b.reactUntil = now + pr.reaction * 0.7
        }
      }
      if (now - a.lastHitAt > 0.25) a.lastHitBy = undefined
    }

    // Focus: stay on a visible enemy, otherwise walk to where one was seen or heard.
    let focus: { o: Actor; d: number; dirYaw: number } | null = null
    if (seen.size) {
      let pick = seen.values().next().value!
      for (const s of seen.values()) {
        const bias = (x: { o: Actor; d: number }) => (x.o.p.id === b.targetId ? -5 : 0)
        if (s.d + bias(s) < pick.d + bias(pick)) pick = s
      }
      const prev = b.targetId ? seen.get(b.targetId) : undefined
      if (prev && prev.d < pick.d + 4) pick = prev
      if (b.targetId !== pick.o.p.id || now - b.lastSeen > 1.1) {
        b.targetId = pick.o.p.id
        b.trackSince = now
        b.reactUntil = now + pr.reaction * (0.85 + rnd() * 0.3)
      }
      b.lastSeen = now
      b.lastSeenPos = { x: pick.o.p.x, y: 0, z: pick.o.p.z }
      if (pick.d <= pr.reach) focus = pick
      else {
        b.alertPos = b.lastSeenPos
        b.alertUntil = now + 1.6
      }
    } else {
      if (b.targetId && now - b.lastSeen > 3.2) b.targetId = undefined
      if (heard) {
        b.alertPos = heard.pos
        b.alertUntil = now + 2.4
      }
    }

    let engaging = false
    if (focus) {
      engaging = true
      const o = focus.o.p
      const dx = o.x - p.x,
        dz = o.z - p.z
      const d = Math.max(1.6, Math.hypot(dx, dz))
      const trueYaw = Math.atan2(-dx, -dz)
      const truePitch = Math.atan2(o.y + 1.02 - (p.y + EYE), d)
      // Wide on first sight, tighter while tracking; moving targets are harder.
      const fresh = Math.exp(-(now - b.trackSince) * pr.settle)
      const amp =
        pr.spread *
        (0.62 + 2.6 * fresh) *
        (1 + Math.hypot(o.vx, o.vz) / 10) *
        (d > 24 ? 1.6 : d > 16 ? 1.35 : 1)
      const wobbleYaw =
        Math.sin(now * 1.9 + b.seed) * 0.6 + Math.sin(now * 4.7 + b.seed * 2.3) * 0.4
      const wobblePitch =
        Math.sin(now * 2.3 + b.seed * 1.7) * 0.6 + Math.sin(now * 5.3 + b.seed * 0.7) * 0.4
      const wantYaw = trueYaw + wobbleYaw * amp
      const wantPitch = clamp(truePitch + wobblePitch * amp * 0.8, -1.15, 1.15)
      i.yaw = wrap(p.yaw + clamp(wrap(wantYaw - p.yaw), -pr.turn * DT, pr.turn * DT))
      i.pitch = clamp(
        p.pitch + clamp(wantPitch - p.pitch, -2.4 * DT, 2.4 * DT),
        -1.15,
        1.15,
      )
      i.aim = true

      // Bursts: a few rounds on target, then a breather.
      if (p.ammo < b.lastAmmo) b.burstLeft -= b.lastAmmo - p.ammo
      b.lastAmmo = p.ammo
      if (b.burstLeft <= 0) b.burstUntil = 0
      else if (now >= b.burstUntil) {
        b.burstLeft = 0
        b.nextBurstAt = now + pr.rest[0] + rnd() * (pr.rest[1] - pr.rest[0])
      }
      // A burst starts only once the true aim is roughly on the target; once it
      // starts the wander carries the rounds wherever the barrel happens to point.
      // Rifles open up once the wander swings near the target; a scoped shot
      // waits for a tighter window, but still breaks from wherever the sway is.
      const offYaw = Math.abs(wrap(trueYaw - i.yaw)),
        offPitch = Math.abs(truePitch - i.pitch)
      const linedUp = sniper
        ? offYaw < Math.atan2(pr.trigger[0], d) && offPitch < Math.atan2(pr.trigger[1], d)
        : offYaw < Math.min(0.2, Math.atan2(pr.trigger[0], d) + 0.03) &&
          offPitch < Math.min(0.2, Math.atan2(pr.trigger[1], d) + 0.03)
      if (
        b.burstLeft <= 0 &&
        linedUp &&
        now >= b.reactUntil &&
        now >= b.nextBurstAt &&
        p.ammo > 0 &&
        !p.reloadUntil
      ) {
        b.burstLeft = Math.round(pr.burst[0] + rnd() * (pr.burst[1] - pr.burst[0]))
        b.burstUntil = now + b.burstLeft * WEAPONS[p.weapon].interval + 0.24
      }
      i.fire = b.burstLeft > 0 && now < b.burstUntil && now >= b.reactUntil

      // Footwork: rifles press in and strafe; the marksman plants and waits.
      if (now >= b.strafeUntil) {
        if (sniper) {
          b.strafeUntil = now + 0.9 + rnd() * 1.4
          const r = rnd()
          b.strafe = r < 0.14 ? -1 : r < 0.28 ? 1 : 0
          b.advance = d > 34 ? 1 : d < 12 ? -1 : 0
          if (rnd() < 0.02) b.jumpAt = now
        } else {
          b.strafeUntil = now + 0.45 + rnd() * 0.75
          const r = rnd()
          b.strafe = r < 0.38 ? -1 : r < 0.76 ? 1 : 0
          b.advance = d > 15 ? 1 : d < 5.5 ? -1 : rnd() < 0.22 ? 1 : 0
          if (rnd() < 0.07) b.jumpAt = now
        }
      }
      i.side = b.strafe
      i.forward = b.advance
      if (now - b.jumpAt < 0.08) i.jump = true
    } else {
      b.lastAmmo = p.ammo
      if (now < b.scanUntil) {
        // Reached the search spot: sweep the area.
        i.yaw = wrap(p.yaw + b.turnDir * 1.8 * DT)
        i.pitch += (0 - i.pitch) * Math.min(1, 6 * DT)
      } else {
        if (!b.destHunt && b.dest && !a.path.length) b.dest = null
        const staleRoute = b.destHunt && (now >= b.routeAt || a.stuck > 0.5)
        if (!b.dest || staleRoute) {
          let dest: Vec3
          let hunt = false
          if (b.targetId && now - b.lastSeen <= 3.2) {
            dest = b.lastSeenPos
            hunt = true
          } else if (b.alertPos && now < b.alertUntil) {
            dest = b.alertPos
            hunt = true
          } else {
            b.targetId = undefined
            // Go looking for a fight only where someone fired recently;
            // otherwise walk the yards. Silent players stay hidden.
            let nearest: Actor | undefined,
              nd = Infinity
            if (rnd() > pr.prowl)
              for (const o of this.actors.values())
                if (o !== a && o.p.health > 0 && now - o.lastFire < 8) {
                  const dd = Math.hypot(o.p.x - p.x, o.p.z - p.z)
                  if (dd < nd) {
                    nd = dd
                    nearest = o
                  }
                }
            if (nearest) dest = { x: nearest.p.x, y: 0, z: nearest.p.z }
            else {
              let wp = waypoints[Math.floor(rnd() * waypoints.length)]
              for (let n = 0; n < 5 && Math.hypot(wp.x - p.x, wp.z - p.z) < 9; n++)
                wp = waypoints[Math.floor(rnd() * waypoints.length)]
              dest = wp
            }
          }
          b.dest = dest
          b.destHunt = hunt
          a.path = route(p, dest)
          b.routeAt = now + 2.6 + rnd() * 1.2
          a.stuck = 0
        }
        while (
          a.path.length &&
          Math.hypot(a.path[0].x - p.x, a.path[0].z - p.z) < 0.55
        )
          a.path.shift()
        if (
          b.destHunt &&
          b.dest &&
          Math.hypot(b.dest.x - p.x, b.dest.z - p.z) < 2.0
        ) {
          // Search spot reached: look around, then give up the trail.
          b.scanUntil = now + 0.7 + rnd() * 0.5
          b.turnDir = rnd() < 0.5 ? -1 : 1
          b.dest = null
          b.destHunt = false
          b.targetId = undefined
          b.alertPos = null
          b.alertUntil = 0
          a.path = []
          b.routeAt = 0
        } else if (a.path[0]) {
          const node = a.path[0]
          const wantYaw = Math.atan2(-(node.x - p.x), -(node.z - p.z))
          const dy = wrap(wantYaw - p.yaw)
          i.yaw = wrap(p.yaw + clamp(dy, -6.2 * DT, 6.2 * DT))
          i.forward = Math.abs(dy) < 1.0 ? 1 : 0
          i.pitch += (0 - i.pitch) * Math.min(1, 8 * DT)
        } else if (b.destHunt) {
          b.scanUntil = now + 0.6
          b.turnDir = rnd() < 0.5 ? -1 : 1
          b.dest = null
          b.destHunt = false
          b.targetId = undefined
          b.alertPos = null
          b.alertUntil = 0
          b.routeAt = 0
        }
      }
    }

    if (Math.hypot(p.vx, p.vz) < 0.4) a.stuck += DT
    else a.stuck = 0
    if (a.stuck > 0.5) {
      i.jump = p.grounded
      if (engaging && now >= b.strafeUntil) {
        b.strafe = b.strafe === 0 ? 1 : -b.strafe
        if (b.advance > 0 && rnd() < 0.5) b.advance = 0
        b.strafeUntil = now + 0.5
      }
      if (a.stuck > 1.4) a.stuck = 0
    }
    if (!WEAPONS[p.weapon].melee && !p.reloadUntil && (p.ammo === 0 || (p.weapon === 'rifle' && p.ammo <= 6))) i.reload = true
    a.input = i
  }
  snapshot(): Snapshot {
    return {
      type: 'snapshot',
      time: this.time,
      roundEnds: this.roundEnds,
      restartAt: this.restartAt,
      roundId: this.roundId,
      players: [...this.actors.values()].map((a) => ({ ...a.p })),
      events: this.events.splice(0),
    }
  }
}
