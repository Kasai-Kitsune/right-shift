import { describe, expect, test } from 'bun:test'
import { body, DT, EYE, idleInput, move, RADIUS, validInput, WEAPONS, type Input } from '../src/shared/physics'
import { Game } from '../src/shared/game'
import { arena, direction, spawns, wallDistance } from '../src/shared/world'
const run = (
  p: ReturnType<typeof body>,
  input: ReturnType<typeof idleInput>,
  ticks: number,
) => {
  for (let n = 0; n < ticks; n++) move(p, input)
}
describe('movement', () => {
  test('gravity lands and standing remains stable', () => {
    const p = body(0, 5, 12)
    run(p, idleInput(), 180)
    expect(p.y).toBeCloseTo(0, 5)
    expect(p.grounded).toBe(true)
  })
  test('walls block movement at speed without tunneling', () => {
    const p = body(-22, 0, 16)
    const i = { ...idleInput(), side: -1, weapon: 'sword' as const }
    run(p, i, 600)
    expect(p.x).toBeGreaterThanOrEqual(-arena.hx + RADIUS - 0.001)
    expect(p.x).toBeLessThan(-arena.hx + 1)
  })
  test('jump lands, held jump chains and the sword is faster', () => {
    const p = body(0, 0, 10)
    run(p, idleInput(), 2)
    run(p, { ...idleInput(), jump: true }, 20)
    expect(p.y).toBeGreaterThan(1)
    run(p, idleInput(), 100)
    expect(p.y).toBeCloseTo(0, 5)
    const rifle = body(0, 0, 10),
      sword = body(0, 0, 10)
    run(rifle, { ...idleInput(), side: 1 }, 35)
    run(sword, { ...idleInput(), side: 1, weapon: 'sword' }, 35)
    expect(sword.x).toBeGreaterThan(rifle.x)
    const scoped = body(0, 0, 10),
      sniper = body(0, 0, 10)
    run(scoped, { ...idleInput(), side: 1, aim: true }, 35)
    run(sniper, { ...idleInput(), side: 1, aim: true, weapon: 'sniper' }, 35)
    expect(sniper.x).toBeLessThan(scoped.x)
    run(p, { ...idleInput(), jump: true }, 55)
    expect(p.y).toBeGreaterThan(0)
  })
  test('diagonal input cannot exceed cardinal ground speed', () => {
    const a = body(0, 0, 12),
      b = body(0, 0, 12)
    run(a, { ...idleInput(), forward: 1 }, 20)
    run(b, { ...idleInput(), forward: 1, side: 1 }, 20)
    expect(Math.hypot(b.vx, b.vz)).toBeCloseTo(Math.hypot(a.vx, a.vz), 4)
  })
  test('malformed and time-cheating inputs are rejected', () => {
    expect(validInput({ ...idleInput(), seq: 1 })).toBe(true)
    for (const patch of [
      { yaw: NaN },
      { forward: 3 },
      { pitch: Infinity },
      { seq: -1 },
      { jump: 1 },
      { weapon: 'rocket' },
    ])
      expect(validInput({ ...idleInput(), seq: 1, ...patch })).toBe(false)
    expect(validInput({ ...idleInput(), seq: 1, weapon: 'sniper' })).toBe(true)
    expect(validInput({ ...idleInput(), seq: 1, weapon: 'sword' })).toBe(true)
  })
})
describe('combat', () => {
  function setup() {
    const g = new Game()
    g.add('a', 'A')
    g.add('b', 'B')
    const a = g.actors.get('a')!,
      b = g.actors.get('b')!
    Object.assign(a.p, body(0, 0, 12), {
      yaw: 0,
      pitch: -0.04,
      protectedUntil: 0,
    })
    Object.assign(b.p, body(0, 0, 7), { protectedUntil: 0 })
    a.input = { ...idleInput(), pitch: -0.04 }
    return { g, a, b }
  }
  test('rifle damages, kills and respawns in the simulation', () => {
    const { g, a, b } = setup()
    for (let n = 0; n < 3; n++) {
      g.time += 0.11
      g.fire(a)
    }
    expect(b.p.health).toBe(0)
    expect(a.p.kills).toBe(1)
    expect(b.p.deaths).toBe(1)
    // The death wait is 4.7 s: the client fills it with the 1.5 s death view,
    // the killcam and a short hold, so the player stays down well past the old
    // 2.2 s wait.
    const left = b.p.respawnAt - g.time
    expect(left).toBeGreaterThan(4.2)
    expect(left).toBeLessThanOrEqual(4.7)
    let n = 0
    while (g.time < b.p.respawnAt - 0.05 && n++ < 400) g.tick()
    expect(b.p.health).toBe(0)
    for (let k = 0; k < 6; k++) g.tick()
    expect(b.p.health).toBe(100)
    expect(b.p.protectedUntil).toBeGreaterThan(g.time)
  })
  test('walls absorb bullets', () => {
    const { g, a, b } = setup()
    Object.assign(a.p, body(-1, 0, 6), { yaw: 0, pitch: 0 })
    Object.assign(b.p, body(-1, 0, -6))
    g.fire(a)
    expect(b.p.health).toBe(100)
    expect(wallDistance({ x: -1, y: 1.5, z: 6 }, direction(0, 0))).toBeLessThan(
      10,
    )
  })
  test('sword sticks to a target near the crosshair and lunges into it', () => {
    const { g, a, b } = setup()
    // b sits 4 m ahead, slightly below the level crosshair line (eye 1.53, chest 1.02).
    Object.assign(a.p, body(0, 0, 12), { yaw: 0, pitch: 0, weapon: 'sword', protectedUntil: 0 })
    Object.assign(b.p, body(0, 0, 8), { protectedUntil: 0 })
    a.input = { ...idleInput(), weapon: 'sword', yaw: 0, pitch: 0 }
    g.fire(a)
    // One clean cut kills: the longsword hits as hard as a sniper round.
    expect(b.p.health).toBe(100 - WEAPONS.sword.damage)
    expect(b.p.health).toBe(0)
    expect(a.p.kills).toBe(1)
    // No lunge is applied inside fire(); the next ticks glide the attacker in.
    for (let n = 0; n < 20; n++) g.tick()
    expect(a.p.z).toBeCloseTo(12 - 2.4, 2)
    expect(Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z)).toBeCloseTo(1.6, 2)
  })
  test('sword misses outside its reach and will not grab through cover', () => {
    const { g, a, b } = setup()
    Object.assign(a.p, body(0, 0, 12), { yaw: 0, pitch: 0, weapon: 'sword', protectedUntil: 0 })
    // Beyond the stick range: even a full lunge could not get there.
    Object.assign(b.p, body(0, 0, 6.2), { protectedUntil: 0 })
    a.input = { ...idleInput(), weapon: 'sword', yaw: 0, pitch: 0 }
    g.fire(a)
    expect(b.p.health).toBe(100)
    expect(a.lunge).toBeUndefined()
    // Close enough, but far off the crosshair: the swing does not bend to it.
    Object.assign(b.p, body(2.4, 0, 9.6), { protectedUntil: 0 })
    g.fire(a)
    expect(b.p.health).toBe(100)
    expect(a.lunge).toBeUndefined()
    // A low wall between the two blocks the grab even at sticky range.
    Object.assign(a.p, body(2, 0, 20.2), { yaw: 0, pitch: -0.08, weapon: 'sword', protectedUntil: 0 })
    Object.assign(b.p, body(2, 0, 16.6), { protectedUntil: 0 })
    a.input = { ...idleInput(), weapon: 'sword', yaw: 0, pitch: -0.08 }
    g.fire(a)
    expect(b.p.health).toBe(100)
    expect(a.lunge).toBeUndefined()
  })
  test('sword ward softens frontal bullets but not flanking fire', () => {
    const { g, a, b } = setup()
    Object.assign(a.p, body(0, 0, 12), { yaw: 0, pitch: -0.1, protectedUntil: 0 })
    Object.assign(b.p, body(0, 0, 7), { weapon: 'sword', yaw: Math.PI, protectedUntil: 0 })
    a.input = { ...idleInput(), yaw: 0, pitch: -0.1 }
    g.fire(a)
    const warded = 100 - Math.round(WEAPONS.rifle.damage * (1 - WEAPONS.sword.ward!))
    expect(b.p.health).toBe(warded)
    expect(warded).toBe(80)
    const first = g.events[g.events.length - 1]
    expect(first.type === 'shot' && first.parry).toBe(true)
    // Facing away and side-on both take the full round.
    b.p.yaw = 0
    g.fire(a)
    expect(b.p.health).toBe(warded - WEAPONS.rifle.damage)
    const rear = g.events[g.events.length - 1]
    expect(rear.type === 'shot' && !rear.parry).toBe(true)
    b.p.yaw = Math.PI / 2
    g.fire(a)
    expect(b.p.health).toBe(warded - 2 * WEAPONS.rifle.damage)
  })
  test('sword ward turns a sniper body shot aside, but a headshot still kills', () => {
    const { g, a, b } = setup()
    Object.assign(a.p, body(0, 0, 12), { yaw: 0, pitch: -0.1, weapon: 'sniper', ammo: 5, protectedUntil: 0 })
    Object.assign(b.p, body(0, 0, 7), { weapon: 'sword', yaw: Math.PI, protectedUntil: 0 })
    a.input = { ...idleInput(), weapon: 'sniper', aim: true, pitch: -0.1 }
    g.fire(a)
    expect(b.p.health).toBe(100 - Math.round(WEAPONS.sniper.damage * (1 - WEAPONS.sword.ward!)))
    expect(b.p.health).toBe(40)
    // The same shot to the head is still lethal through the ward.
    Object.assign(a.p, body(0, 0, 12), { yaw: 0, pitch: 0, weapon: 'sniper', ammo: 5, protectedUntil: 0 })
    Object.assign(b.p, body(0, 0, 7), { weapon: 'sword', yaw: Math.PI, health: 100, protectedUntil: 0 })
    a.input = { ...idleInput(), weapon: 'sniper', aim: true, pitch: 0 }
    g.fire(a)
    expect(b.p.health).toBe(0)
    expect(a.p.kills).toBe(1)
    // The kill feed marks this kill as both a headshot and through the guard.
    const kill = g.events[g.events.length - 1]
    expect(kill.type === 'kill' && kill.head && kill.parry).toBe(true)
  })
  test('sniper one-shots the body and a headshot, and holds five rounds', () => {
    const { g, a, b } = setup()
    Object.assign(a.p, { weapon: 'sniper', ammo: WEAPONS.sniper.mag })
    a.input = { ...idleInput(), weapon: 'sniper', aim: true, pitch: -0.18 }
    g.fire(a)
    expect(b.p.health).toBe(0)
    expect(a.p.ammo).toBe(WEAPONS.sniper.mag - 1)
    expect(a.p.kills).toBe(1)
    const kill = g.events[g.events.length - 1]
    expect(kill.type === 'kill' && kill.head && !kill.parry).toBe(true)
  })
  test('sniper cycles slowly, then auto-reloads; switching cancels the reload', () => {
    const g = new Game()
    g.add('a', 'A')
    g.add('b', 'B')
    const a = g.actors.get('a')!
    Object.assign(a.p, body(0, 0, 12), { yaw: 0, pitch: -0.18, protectedUntil: 0 })
    Object.assign(g.actors.get('b')!.p, body(0, 0, 4), { protectedUntil: 0 })
    g.time = 1
    let seq = 0
    const press = (extra: Partial<Input>) => {
      g.enqueue('a', [{ ...idleInput(), seq: ++seq, yaw: 0, pitch: -0.18, weapon: 'sniper', aim: true, ...extra }])
      g.tick()
    }
    for (let n = 0; n < WEAPONS.sniper.mag; n++) {
      if (n) g.time += WEAPONS.sniper.interval
      press({ fire: true })
    }
    expect(a.p.ammo).toBe(0)
    expect(a.p.kills).toBe(1)
    // The next trigger pull with an empty magazine starts a long reload.
    g.time += WEAPONS.sniper.interval
    press({ fire: true })
    expect(a.p.reloadUntil).toBeGreaterThan(0)
    expect(a.p.reloadUntil - g.time).toBeGreaterThan(WEAPONS.sniper.reload - 0.05)
    expect(a.p.reloadUntil - g.time).toBeGreaterThan(WEAPONS.rifle.reload)
    press({ weapon: 'rifle' })
    expect(a.p.weapon).toBe('rifle')
    expect(a.p.reloadUntil).toBe(0)
    expect(a.p.ammo).toBe(WEAPONS.rifle.mag)
  })
  test('fire rate and ammo enforced through inputs', () => {
    const { g, a } = setup()
    for (let n = 1; n <= 120; n++) {
      g.enqueue('a', [{ ...idleInput(), seq: n, fire: true }])
      g.tick()
    }
    expect(a.p.ammo).toBeGreaterThan(10)
    expect(a.p.ammo).toBeLessThan(18)
  })
  test('input flooding cannot speed up simulation', () => {
    const g = new Game()
    g.add('a', 'A')
    const a = g.actors.get('a')!
    Object.assign(a.p, body(0, 0, 12))
    g.enqueue(
      'a',
      Array.from({ length: 100 }, (_, n) => ({
        ...idleInput(),
        seq: n + 1,
        side: 1,
      })),
    )
    g.tick()
    expect(a.p.ack).toBe(1)
    expect(a.queue.length).toBeLessThanOrEqual(11)
    expect(a.p.x).toBeLessThan(0.1)
  })
  test('a long stall that jumps the sequence ahead resumes instead of locking the player out', () => {
    const g = new Game()
    g.add('a', 'A')
    const a = g.actors.get('a')!
    Object.assign(a.p, body(0, 0, 12))
    // Fill the buffer: 12 inputs accepted, the flood rejected.
    g.enqueue('a', Array.from({ length: 40 }, (_, n) => ({ ...idleInput(), seq: n + 1 })))
    expect(a.queue.length).toBe(12)
    // The client keeps sending while the buffer stays full (a long stall or a
    // frozen round screen) until its sequence is far ahead of the last ack.
    g.enqueue('a', Array.from({ length: 700 }, (_, n) => ({ ...idleInput(), seq: 41 + n })))
    for (let n = 0; n < 14; n++) g.tick()
    // The stale buffer was dropped and the newer inputs accepted, so later
    // input is not rejected for good: the player can still move.
    const z = a.p.z
    g.enqueue('a', [{ ...idleInput(), seq: 900, forward: 1 }])
    for (let n = 0; n < 4; n++) g.tick()
    expect(a.p.ack).toBe(900)
    expect(a.p.z).toBeLessThan(z)
  })
  test('25 kills ends the round and stats are saved once', () => {
    const { g, a } = setup()
    a.p.kills = 25
    a.earned.kills = 25
    a.joined = -20
    const receipts: any[] = []
    g.onResult = (...r) => receipts.push(r)
    g.tick()
    expect(g.restartAt).toBeGreaterThan(g.time)
    expect(receipts).toHaveLength(1)
    expect(receipts[0][1]).toEqual({
      kills: 25,
      deaths: 0,
      wins: 1,
      matches: 1,
    })
    for (let n = 0; n < 30; n++) g.tick()
    expect(receipts).toHaveLength(1)
  })
  test('spawn protection rejects damage', () => {
    const { g, a, b } = setup()
    b.p.protectedUntil = 10
    g.fire(a)
    expect(b.p.health).toBe(100)
  })
})

describe('spawn safety', () => {
  test('respawns keep clear of enemies and their sight lines', () => {
    const g = new Game()
    g.add('a', 'A')
    g.add('b', 'B')
    const a = g.actors.get('a')!,
      b = g.actors.get('b')!
    for (let n = 0; n < 60; n++) {
      const from = spawns[n % spawns.length]
      Object.assign(b.p, body(from.x, from.y, from.z), { protectedUntil: 0 })
      g.spawn(a)
      const d = Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z)
      expect(d).toBeGreaterThanOrEqual(9 - 0.001)
      expect(a.p.protectedUntil).toBeGreaterThan(g.time)
      if (d < 24) {
        const eye = { x: b.p.x, y: b.p.y + EYE, z: b.p.z }
        const dx = a.p.x - eye.x,
          dy = a.p.y + 1.2 - eye.y,
          dz = a.p.z - eye.z
        const len = Math.hypot(dx, dy, dz)
        const sight = wallDistance(eye, { x: dx / len, y: dy / len, z: dz / len }) > len - 0.25
        expect(sight).toBe(false)
      }
    }
  })
  test('snapshots carry the aim pose flag for bots and players', () => {
    const g = new Game()
    g.add('a', 'A')
    g.add('flint', 'Flint', true)
    const snap = g.snapshot()
    expect(snap.players).toHaveLength(2)
    expect(snap.players.every((p) => p.aim === false)).toBe(true)
  })
  test('the marksman bot carries a sniper and no bot ever draws the sword', () => {
    const g = new Game()
    g.add('you', 'You')
    for (const name of ['Flint', 'Mica', 'Slate', 'Onyx', 'Jasper'])
      g.add(name.toLowerCase(), name, true)
    const snap = g.snapshot()
    const slate = snap.players.find((p) => p.id === 'slate')!
    expect(slate.weapon).toBe('sniper')
    expect(slate.ammo).toBe(WEAPONS.sniper.mag)
    for (const p of snap.players)
      if (p.bot && p.id !== 'slate') expect(p.weapon).toBe('rifle')
    for (let n = 0; n < 900; n++) g.tick()
    for (const a of g.actors.values())
      if (a.p.bot) expect(a.input.weapon === 'sniper' || a.input.weapon === 'rifle').toBe(true)
  })
})
