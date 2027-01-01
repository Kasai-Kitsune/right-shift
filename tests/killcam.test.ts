import { describe, expect, test } from 'bun:test'
import { body, RESPAWN_DELAY, WEAPONS } from '../src/shared/physics'
import type { GameEvent, Player, Snapshot } from '../src/shared/protocol'
import {
  HISTORY_FRAMES,
  KILLCAM_DELAY,
  KILLCAM_HOLD,
  KILLCAM_SPAN,
  planKillcam,
  record,
  replayTime,
  sample,
  type KillcamFrame,
} from '../src/client/killcam'

const player = (id: string, x: number, z: number, yaw = 0, extra: Partial<Player> = {}): Player => ({
  ...body(x, 0, z),
  id,
  name: id === 'you' ? 'You' : id[0].toUpperCase() + id.slice(1),
  yaw,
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
  bot: id !== 'you',
  shot: 0,
  aim: false,
  ...extra,
})
const snap = (time: number, players: Player[], events: GameEvent[] = []): Snapshot => ({
  type: 'snapshot',
  time,
  roundEnds: 240,
  restartAt: 0,
  roundId: 'r1',
  players,
  events,
})
const shot = (time: number, id: string, weapon: Player['weapon'] = 'rifle'): GameEvent => ({
  type: 'shot',
  id,
  from: { x: 0, y: 1.5, z: 0 },
  to: { x: 1, y: 1.2, z: -4 },
  weapon,
  hit: 'you',
})
const kill = (killer: string, weapon: Player['weapon'] = 'rifle'): GameEvent => ({
  type: 'kill',
  killer,
  victim: 'you',
  weapon,
  head: false,
  parry: false,
})

describe('killcam', () => {
  test('records copies of each snapshot and keeps a bounded history', () => {
    const history: KillcamFrame[] = []
    const bot = player('flint', 0, 0)
    const s = snap(1, [bot, player('you', 4, 4)], [
      { type: 'round', winner: null },
      shot(1, 'flint'),
    ])
    record(history, s)
    bot.x = 99 // later mutation of the live player must not rewrite history
    expect(history[0].players[0].x).toBe(0)
    expect(history[0].events.length).toBe(1)
    expect(history[0].events[0].type).toBe('shot')
    for (let n = 0; n < HISTORY_FRAMES + 40; n++) record(history, snap(2 + n / 60, [player('you', 0, 4)]))
    expect(history.length).toBe(HISTORY_FRAMES)
    expect(history[history.length - 1].t).toBeCloseTo(2 + (HISTORY_FRAMES + 39) / 60, 5)
  })

  test('replays the seconds before the kill with blended motion and yaw wrap', () => {
    const history: KillcamFrame[] = []
    const dt = 1 / 60
    for (let n = 0; n <= 240; n++) {
      const t = n * dt
      // Flint runs along +X and spins past the +-PI seam; You stands still.
      const yaw = n < 120 ? 3.0 : -3.0
      record(
        history,
        snap(t, [
          player('flint', t, 0, yaw, { aim: true, shot: n >= 180 ? 2 : 1 }),
          player('you', 0, 6, 0, { health: t >= 4 ? 0 : 100 }),
        ], n === 240 ? [shot(t, 'flint'), kill('flint')] : []),
      )
    }
    const end = 240 * dt
    const plan = planKillcam(history, { killer: 'flint', weapon: 'rifle', head: false }, end)
    expect(plan).not.toBeNull()
    if (!plan) return
    expect(plan.from).toBeCloseTo(end - KILLCAM_SPAN, 5)
    expect(plan.killerName).toBe('Flint')
    expect(plan.frames[0].t).toBeLessThanOrEqual(plan.from)
    expect(plan.frames[1].t).toBeGreaterThan(plan.from)
    expect(plan.frames[plan.frames.length - 1].t).toBeCloseTo(end, 5)

    // Halfway into the window: halfway between two snapshots.
    const mid = plan.from + 1.0
    const out = sample(plan, mid)
    expect(out.killer?.x).toBeCloseTo(mid, 5)
    expect(out.killer?.z).toBe(0)
    expect(out.killer?.aim).toBe(true)
    expect(out.players.find((p) => p.id === 'you')?.z).toBe(6)
    // No replay events before the killing frame.
    expect(out.events.length).toBe(0)

    // Across the +-PI seam the turn is short, not a full spin.
    const before = sample(plan, 119.5 * dt)
    const turn = before.killer!.yaw - 3.0
    expect(Math.abs(turn)).toBeLessThan(0.2)

    // The final snapshot was never sampled before: it carries the killing shot.
    const atEnd = sample(plan, end)
    expect(atEnd.events.length).toBe(2)
    expect(atEnd.events[0].type).toBe('shot')
    expect(atEnd.events[1].type).toBe('kill')
    expect(atEnd.killer?.x).toBeCloseTo(end, 5)
    expect(atEnd.killer?.shot).toBe(2)
    expect(atEnd.players.find((p) => p.id === 'you')?.health).toBe(0)
    // Sampling again at the same or a later time never repeats events.
    expect(sample(plan, end).events.length).toBe(0)
    const late = sample(plan, end + 5)
    expect(late.events.length).toBe(0)
    expect(late.killer?.x).toBeCloseTo(end, 5)
  })

  test('a short history replays what exists and skips events before the window', () => {
    const history: KillcamFrame[] = []
    record(history, snap(10.0, [player('flint', 0, 0), player('you', 0, 4)], [shot(10.0, 'flint')]))
    record(history, snap(10.5, [player('flint', 2, 0), player('you', 0, 4)]))
    record(history, snap(11.0, [player('flint', 4, 0), player('you', 0, 4, 0, { health: 0 })], [
      { type: 'kill', killer: 'flint', victim: 'you', weapon: 'sniper', head: true, parry: true },
    ]))
    const plan = planKillcam(history, { killer: 'flint', weapon: 'sniper', head: true, parry: true }, 11.0)
    expect(plan).not.toBeNull()
    if (!plan) return
    expect(plan.from).toBe(10.0)
    expect(plan.head).toBe(true)
    expect(plan.parry).toBe(true)
    expect(plan.weapon).toBe('sniper')
    // A shorter span starts the window later in the same history.
    const short = planKillcam(history, { killer: 'flint', weapon: 'sniper', head: true }, 11.0, 0.5)
    expect(short?.from).toBeCloseTo(10.5, 5)
    expect(sample(plan, 10.25).killer?.x).toBeCloseTo(1, 5)
    expect(sample(plan, 10.75).events.length).toBe(0)
    const end = sample(plan, 11.0)
    expect(end.events.length).toBe(1)
    expect(end.events[0].type).toBe('kill')
  })

  test('the replay fits inside the respawn wait, after the death-view delay', () => {
    // 1.5 s death view + 3.0 s replay + 0.2 s hold = 4.7 s respawn wait.
    expect(RESPAWN_DELAY).toBe(4.7)
    expect(KILLCAM_DELAY).toBe(1.5)
    expect(KILLCAM_HOLD).toBeCloseTo(RESPAWN_DELAY - KILLCAM_DELAY - KILLCAM_SPAN, 6)
    const hold = KILLCAM_HOLD
    // The hold after the killing blow is short but still reads as a beat.
    expect(hold).toBeCloseTo(0.2, 6)
    // A sniper shot on the killing frame has no room for its 1.125 s bolt cycle.
    expect(hold).toBeLessThan(WEAPONS.sniper.interval * 0.9)
  })

  test('the killcam waits out the short death view, then holds the last frame', () => {
    const history: KillcamFrame[] = []
    record(history, snap(0, [player('flint', 0, 0), player('you', 0, 4)]))
    record(
      history,
      snap(0.1, [player('flint', 1, 0), player('you', 0, 4, 0, { health: 0 })], [kill('flint')]),
    )
    const plan = planKillcam(history, { killer: 'flint', weapon: 'rifle', head: false }, 0.1)
    expect(plan).not.toBeNull()
    if (!plan) return
    // The old death view is still up for the first 1.5 seconds.
    expect(replayTime(plan, 0)).toBeNull()
    expect(replayTime(plan, KILLCAM_DELAY - 0.01)).toBeNull()
    // Then the replay runs from the window start to the killing blow.
    expect(replayTime(plan, KILLCAM_DELAY)).toBeCloseTo(plan.from, 5)
    const span = plan.to - plan.from
    expect(replayTime(plan, KILLCAM_DELAY + span / 2)).toBeCloseTo(plan.from + span / 2, 5)
    // Held on the killing frame from the end of the replay until respawn.
    expect(replayTime(plan, KILLCAM_DELAY + span)).toBeCloseTo(plan.to, 5)
    expect(replayTime(plan, RESPAWN_DELAY + 2)).toBeCloseTo(plan.to, 5)
  })

  test('needs at least two frames and a death time inside the history', () => {
    expect(planKillcam([], { killer: 'flint', weapon: 'rifle', head: false }, 1)).toBeNull()
    const one: KillcamFrame[] = [{ t: 1, players: [], events: [] }]
    expect(planKillcam(one, { killer: 'flint', weapon: 'rifle', head: false }, 1)).toBeNull()
    const two: KillcamFrame[] = [
      { t: 1, players: [], events: [] },
      { t: 1.1, players: [], events: [] },
    ]
    expect(planKillcam(two, { killer: 'flint', weapon: 'rifle', head: false }, 0.5)).toBeNull()
    const plan = planKillcam(two, { killer: 'flint', weapon: 'rifle', head: false }, 1.1)
    expect(plan?.killerName).toBe('Player')
  })
})
