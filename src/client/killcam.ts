import type { GameEvent, Player, Snapshot } from '../shared/protocol'
import { RESPAWN_DELAY, type Weapon } from '../shared/physics'

// The death wait is 4.7 s. Death first holds the old view for 1.5 s, then the
// killcam replays the last 3.0 s before the killing blow from the killer's own
// eyes, and holds the final frame for the short rest of the wait. Everything
// here is pure so it can be tested without a DOM.
export const KILLCAM_DELAY = 1.5
export const KILLCAM_SPAN = 3.0
/** Hold on the killing frame after the replay, up to the respawn (0.2 s). */
export const KILLCAM_HOLD = RESPAWN_DELAY - KILLCAM_DELAY - KILLCAM_SPAN
// About five seconds of snapshots at 60 Hz: enough to cover the replay window.
export const HISTORY_FRAMES = 300

export type KillcamFrame = { t: number; players: Player[]; events: GameEvent[] }

export type KillcamPlan = {
  killerId: string
  killerName: string
  weapon: Weapon
  head: boolean
  parry: boolean
  frames: KillcamFrame[]
  /** Time of the first replay moment and of the killing blow (sim seconds). */
  from: number
  to: number
  /** Seconds since death, from 0 up to RESPAWN_DELAY. */
  t: number
  /** Cursor for interpolation and for the events already played. */
  cur: number
  next: number
}

export type KillcamSample = { players: Player[]; killer?: Player; events: GameEvent[] }

const TAU = Math.PI * 2
const turnTo = (from: number, to: number) => ((((to - from + Math.PI * 3) % TAU) + TAU) % TAU) - Math.PI
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** Copy one snapshot into the rolling history, dropping round-change events. */
export function record(history: KillcamFrame[], s: Snapshot) {
  history.push({
    t: s.time,
    players: s.players.map((p) => ({ ...p })),
    events: s.events.filter((e) => e.type !== 'round').map((e) => ({ ...e })),
  })
  if (history.length > HISTORY_FRAMES) history.shift()
}

/** Plan a killcam that ends at `end` (the snapshot time of the killing blow). */
export function planKillcam(
  history: KillcamFrame[],
  e: { killer: string; weapon: Weapon; head: boolean; parry?: boolean },
  end: number,
  span = KILLCAM_SPAN,
): KillcamPlan | null {
  const last = history[history.length - 1]
  if (history.length < 2 || !last || end < history[0].t) return null
  const want = end - span
  // Keep one frame at or before the window start so the first replay moment
  // can be interpolated, and nothing after the death frame.
  let i = 0
  while (i < history.length - 2 && history[i + 1].t <= want) i++
  const frames: KillcamFrame[] = []
  for (let n = i; n < history.length && history[n].t <= end; n++) frames.push(history[n])
  if (!frames.length) return null
  const from = clamp(want, frames[0].t, end)
  const killer = (last.players.find((p) => p.id === e.killer) ??
    frames[frames.length - 1].players.find((p) => p.id === e.killer))
  const plan: KillcamPlan = {
    killerId: e.killer,
    killerName: killer?.name ?? 'Player',
    weapon: e.weapon,
    head: e.head,
    parry: !!e.parry,
    frames,
    from,
    to: end,
    t: 0,
    cur: 0,
    next: 0,
  }
  // Events from before the replay window are never shown.
  while (plan.next < frames.length && frames[plan.next].t <= from) plan.next++
  return plan
}

/**
 * Replay clock for `elapsed` seconds since death: null while the old death view
 * still shows (the first KILLCAM_DELAY seconds), then the window time, held at
 * the killing blow once the replay is over.
 */
export function replayTime(plan: KillcamPlan, elapsed: number): number | null {
  if (elapsed < KILLCAM_DELAY) return null
  const span = plan.to - plan.from
  return Math.min(plan.to, plan.from + Math.min(span, elapsed - KILLCAM_DELAY))
}

/**
 * World state at replay time `tc` (sim seconds), with the replay's own event
 * feed since the previous call. Calling it again at the same or a later time
 * never repeats an event.
 */
export function sample(plan: KillcamPlan, tc: number): KillcamSample {
  const { frames } = plan
  const time = clamp(tc, plan.from, plan.to)
  if (frames[plan.cur].t > time) plan.cur = 0
  while (plan.cur + 1 < frames.length && frames[plan.cur + 1].t <= time) plan.cur++
  const a = frames[plan.cur],
    b = frames[Math.min(plan.cur + 1, frames.length - 1)]
  const u = b.t > a.t ? clamp((time - a.t) / (b.t - a.t), 0, 1) : 1
  const players = a.players.map((p) => {
    const q = b.players.find((x) => x.id === p.id) ?? p
    // One value or the other for fields that flip between snapshots (weapon,
    // aim, health, shot counter); motion is blended.
    const s = u < 0.5 ? p : q
    const turn = turnTo(p.yaw, q.yaw)
    return {
      ...p,
      x: p.x + (q.x - p.x) * u,
      y: p.y + (q.y - p.y) * u,
      z: p.z + (q.z - p.z) * u,
      yaw: p.yaw + turn * u,
      pitch: p.pitch + (q.pitch - p.pitch) * u,
      vx: p.vx + (q.vx - p.vx) * u,
      vz: p.vz + (q.vz - p.vz) * u,
      weapon: s.weapon,
      health: s.health,
      aim: s.aim,
      grounded: s.grounded,
      reloadUntil: s.reloadUntil,
      shot: s.shot,
      ammo: s.ammo,
    }
  })
  const events: GameEvent[] = []
  while (plan.next < frames.length && frames[plan.next].t <= time) {
    events.push(...frames[plan.next].events)
    plan.next++
  }
  return { players, killer: players.find((p) => p.id === plan.killerId), events }
}
