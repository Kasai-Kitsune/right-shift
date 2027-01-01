import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/inter'
import './style.css'
import { World } from './scene'
import { Sound } from './audio'
import { DT, idleInput, RESPAWN_DELAY, WEAPONS, WEAPON_ORDER, type Input, type Weapon } from '../shared/physics'
import { feedWeapon } from './icons'
import { KILLCAM_DELAY, KILLCAM_HOLD, planKillcam, record, replayTime, sample, type KillcamFrame, type KillcamPlan } from './killcam'
import type { GameEvent, Player, Snapshot } from '../shared/protocol'
import { SoloSession, readStats } from '../shared/session'
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T
const icon = (name: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${({ arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>', plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="m6 6 12 12M6 18 18 6"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="m10 3-1 3-3 1-3 3v4l3 1 1 3 3 3h4l1-3 3-1 3-3v-4l-3-1-1-3-3-3z"/>', sound: '<path d="M11 4 5 9H2v6h3l6 5zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>', target: '<circle cx="12" cy="12" r="7"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/>', user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>', chevron: '<path d="m9 5 7 7-7 7"/>', link: '<path d="m10 13 4-4m-7 6-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m4 2 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(2 0)"/>' } as Record<string, string>)[name] ?? ''}</svg>`
const logo = `<svg class="brand-mark" viewBox="0 0 36 32" aria-hidden="true"><path d="m2 3 9 13-9 13h8l9-13L10 3zm14 0 9 13-9 13h8l9-13-9-13z" fill="currentColor"/></svg>`
const swordBadge = `<svg class="melee-glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 15.2 21 3.1l-.3 2.6L8.9 16.6z" fill="currentColor"/><path d="M6.1 14 10.3 18.2M8 16.1l-3.1 3.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><circle cx="4.4" cy="19.8" r="1.2" fill="currentColor"/></svg>`
const scopeMarkup = `<div id="scope" aria-hidden="true"><div class="lens"><i class="lh"></i><i class="rh"></i><i class="tv"></i><i class="bv"></i><i class="pl"></i><i class="pr"></i><i class="pt"></i><i class="pb"></i><b class="dot"></b></div></div>`
$('app').innerHTML = `
 <div id="menu" class="menu">
  <header>${logo}<span class="wordmark">Right-Shift</span><div class="header-right"><button id="statsButton" class="quiet">Your record</button></div></header>
  <main class="entry"><div class="eyebrow"><span class="live-dot"></span> Solo deathmatch</div><h1>Make<br>your mark.</h1><div class="play-panel"><div class="name-field">${icon('user')}<input id="nickname" maxlength="20" aria-label="Player name" placeholder="Your name" autocomplete="off" spellcheck="false"></div><button id="play" class="primary">Play now ${icon('arrow')}</button></div></main>
  <div class="map-caption"><span class="map-line"></span><div><span>Quarry</span><small>First to 25</small></div><span class="map-number">01</span></div>
  <footer><button id="controls" class="quiet">${icon('target')} Controls</button><button id="settings" class="quiet">${icon('gear')} Settings</button></footer>
 </div>
 <div id="hud" hidden>${scopeMarkup}<div class="match-top"><span id="matchName">Quarry</span><div id="matchClock">4:00</div><span id="matchScore">0 / 25</span></div><div class="connection"><span id="fps">— fps</span></div><div id="feed"></div><div id="crosshair"><i></i><i></i><i></i><i></i><svg class="sword-reticle" viewBox="0 0 28 28" aria-hidden="true"><path d="M5 19 14 9l9 10"/></svg></div><div id="hitmarker"></div><div id="damage"></div><div id="killConfirm"></div><div id="respawn" hidden></div><div class="health"><span class="health-icon">+</span><span id="health">100</span><div class="health-track"><i id="healthBar"></i></div></div><div class="weapon"><div class="weapon-title"><span id="weaponName">Ak-47</span><kbd id="weaponKey">1</kbd></div><div id="ammo">30 <small>/ 30</small></div><div id="reloadProgress"><i></i></div></div><div class="game-bottom"><span id="speed"></span><span><kbd>tab</kbd> Score <kbd>esc</kbd> Menu</span></div><div id="killcam" aria-hidden="true"><i class="kc-bar top"></i><i class="kc-bar bottom"></i><div class="kc-plate"><span class="kc-title">Killcam</span><div class="kc-row"><strong id="kcName"></strong><span id="kcWeapon"></span><span id="kcTags"></span></div></div></div><svg class="dirt-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs><filter id="downedDirt" x="-8%" y="-25%" width="116%" height="150%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.028 0.052" numOctaves="2" seed="8" result="wobble"/><feDisplacementMap in="SourceGraphic" in2="wobble" scale="9" xChannelSelector="R" yChannelSelector="G" result="stamp"/><feTurbulence type="fractalNoise" baseFrequency="0.38" numOctaves="2" seed="3" result="grain"/><feColorMatrix in="grain" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 3.6 -1.45" result="specks"/><feComposite in="stamp" in2="specks" operator="out" result="worn"/><feTurbulence type="fractalNoise" baseFrequency="0.012 0.024" numOctaves="2" seed="14" result="dirt"/><feColorMatrix in="dirt" type="matrix" values="0 0 0 0 0.26 0 0 0 0 0.03 0 0 0 0 0.025 0 0 0 1.55 -0.62" result="grime"/><feComposite in="grime" in2="worn" operator="in" result="stained"/><feMerge><feMergeNode in="worn"/><feMergeNode in="stained"/></feMerge></filter></defs></svg><div id="downed" aria-hidden="true"><b>DOWNED</b></div><div id="banner" aria-hidden="true"><strong id="bannerTitle"></strong><i></i></div></div>
 <div id="pause" class="scrim" hidden><section class="dialog compact"><div class="eyebrow">Right-Shift</div><h2>Paused.</h2><button id="resume" class="primary">Resume ${icon('arrow')}</button><button id="freeLook" class="secondary" hidden>Play without mouse capture</button><button id="pauseSettings" class="secondary">Settings</button><button id="leave" class="quiet">End match</button></section></div>
 <div id="scoreboard" class="scrim" hidden><section class="dialog score-dialog"><div class="dialog-heading"><div><div class="eyebrow" id="scoreLabel">Deathmatch</div><h2 id="scoreTitle">Quarry</h2></div><span id="roundCountdown"></span></div><div class="score-head"><span>Player</span><span>Kills</span><span>Deaths</span></div><div id="scoreRows"></div></section></div>
 <div id="modal" class="scrim" hidden><section class="dialog"><div class="dialog-heading"><h2 id="modalTitle"></h2><button id="modalClose" class="icon-button" aria-label="Close">${icon('close')}</button></div><div id="modalBody"></div></section></div>
 
 <div id="toast" role="status" hidden></div><div id="unsupported" hidden>Mouse & keyboard required</div>`
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  )
const canvas = $<HTMLCanvasElement>('world'),
  sound = new Sound(),
  splashStart = performance.now()
let world: World
try {
  world = new World(canvas)
} catch {
  $('menu').hidden = true
  $('splash')?.remove()
  $('unsupported').textContent = 'WebGL is unavailable in this browser.'
  $('unsupported').hidden = false
  throw Error('WebGL unavailable')
}
// Splash: static markup in index.html, so it paints before the world is built.
// It stays up while the body, rifle and cliff meshes load, with a short
// minimum so the Poly Haven credit is always readable.
const splash = $('splash')
Promise.race([world.ready, new Promise((r) => setTimeout(r, 7000))]).then(() => {
  const wait = Math.max(0, 1150 - (performance.now() - splashStart))
  setTimeout(() => {
    splash.classList.add('done')
    setTimeout(() => splash.remove(), 700)
  }, wait)
})
const storage = {
  getItem(key: string) { try { return localStorage.getItem(key) } catch { return null } },
  setItem(key: string, value: string) { try { localStorage.setItem(key, value) } catch { toast('Browser storage is unavailable.') } },
}
let sensitivity = Number(storage.getItem('rightshift-sensitivity') ?? 1),
  volume = Number(storage.getItem('rightshift-volume') ?? 0.5)
world.fov = Number(storage.getItem('rightshift-fov') ?? 85)
sound.setVolume(volume)
$<HTMLInputElement>('nickname').value =
  storage.getItem('rightshift-name') ?? ''
const selfId = 'you'
let session: SoloSession | undefined,
  local: Player | undefined,
  latest: Snapshot | undefined,
  previous: Snapshot | undefined,
  yaw = 0, pitch = 0,
  weapon: Weapon = 'rifle',
  fire = false, aim = false, reload = false,
  keys = new Set<string>(),
  accumulator = 0, hudClock = 0,
  frameCount = 0, fpsTime = 0, fps = 0,
  tab = false, lastReload = 0, lastRound = '',
  freeLook = false, captureFailed = false,
  killcam: KillcamPlan | null = null, history: KillcamFrame[] = [],
  killcamLive = false, camScope = false, downedDur = 1.5
let errorTimer: ReturnType<typeof setTimeout> | undefined,
  killTimer: ReturnType<typeof setTimeout> | undefined,
  bannerTimer: ReturnType<typeof setTimeout> | undefined
const active = () => !!session
const running = () => !!session && !session.paused

function toast(message: string) {
  $('toast').textContent = message
  $('toast').hidden = false
  if (errorTimer) clearTimeout(errorTimer)
  errorTimer = setTimeout(() => ($('toast').hidden = true), 4500)
}
function clearInput() {
  keys.clear()
  fire = aim = reload = tab = false
  accumulator = 0
  updateScope()
}
// The scope overlay mirrors the weapon state: only up while scoped and alive.
// In a killcam it follows the killer's recorded scope instead.
function updateScope() {
  const cam = killcamLive
  const on = cam
    ? camScope
    : !!local &&
      running() &&
      aim &&
      weapon === 'sniper' &&
      local.health > 0 &&
      !latest?.restartAt
  $('scope').classList.toggle('active', on)
  $('scope').setAttribute('aria-hidden', on ? 'false' : 'true')
  if (!cam) updateReticle()
}
// One reticle for the whole game: the local player's weapon, or the killer's
// weapon during a killcam. Rifles and the sniper use four bars, the sword a
// caret; the sniper reticle hides while the scope overlay is up.
function showReticle(
  w: Weapon,
  aiming: boolean,
  scoped: boolean,
  show: boolean,
  speed: number,
  kick: number,
) {
  const el = $('crosshair')
  el.className =
    (w === 'sword' ? 'sword ' : '') +
    (w !== 'sword' && aiming && !scoped ? 'aim ' : '') +
    (w === 'sniper' && !aiming ? 'hip ' : '') +
    (!show || scoped ? 'hidden' : '')
  el.style.setProperty(
    '--gap',
    5 + speed * 0.35 + kick * 90 + (w === 'sniper' && !aiming ? 9 : 0) + 'px',
  )
}
// Live reticle: follows the local player's weapon and stance.
function updateReticle() {
  if (killcamLive || !local) return
  const alive = local.health > 0 && !latest?.restartAt
  const scoped = running() && aim && weapon === 'sniper' && alive
  showReticle(weapon, aim, scoped, alive, Math.hypot(local.vx, local.vz), world.kick)
}
// Killcam: after your death the last seconds before the killing blow replay
// from the killer's own eyes while the respawn clock runs.
function setKillcamUi(on: boolean) {
  $('hud').classList.toggle('killcam', on)
  $('killcam').classList.toggle('active', on)
  $('killcam').setAttribute('aria-hidden', on ? 'false' : 'true')
  updateScope()
}
// A death starts the killcam clock. The first moments keep the old death view;
// once the delay has passed the replay takes over the screen.
function startKillcam(e: Extract<GameEvent, { type: 'kill' }>, end: number) {
  const plan = planKillcam(history, e, end)
  if (!plan) return
  killcam = plan
  killcamLive = false
  camScope = false
}
function beginKillcamReplay(plan: KillcamPlan) {
  killcamLive = true
  camScope = false
  $('kcName').textContent = plan.killerName
  $('kcWeapon').innerHTML = feedWeapon(plan.weapon, WEAPONS[plan.weapon].label, plan)
  $('kcTags').innerHTML =
    (plan.head ? '<span class="kc-tag">Headshot</span>' : '') +
    (plan.parry ? '<span class="kc-tag">Through guard</span>' : '')
  // Seed the first-person rig from the killer's recorded stance, so a killer
  // who was already scoped opens the killcam scoped (no zoom-in pop).
  const seed = sample(plan, plan.from).killer
  world.viewAs(plan.weapon, seed?.aim ? 1 : 0)
  hideDowned()
  setKillcamUi(true)
  flashBanner('KILL-CAM')
}
function endKillcam() {
  if (!killcam) return
  const live = killcamLive
  killcam = null
  killcamLive = false
  camScope = false
  if (live) setKillcamUi(false)
}
// Short call-out banner over the top of the screen: KILL-CAM when the replay
// starts, REDEPLOYED when you come back.
function flashBanner(title: string) {
  const el = $('banner')
  $('bannerTitle').textContent = title
  el.classList.remove('show')
  void el.offsetWidth
  el.classList.add('show')
  if (bannerTimer) clearTimeout(bannerTimer)
  bannerTimer = setTimeout(() => el.classList.remove('show'), 1050)
}
function hideBanner() {
  if (bannerTimer) clearTimeout(bannerTimer)
  bannerTimer = undefined
  $('banner').classList.remove('show')
}
// Dirty red DOWNED stamp that slams across the screen when you go down. It
// plays over the death view, then clears when the killcam or respawn takes over.
function showDowned() {
  const el = $('downed')
  el.classList.remove('show')
  void el.offsetWidth
  el.classList.add('show')
  // The animation is paused in CSS and scrubbed from the sim clock below, so
  // its length only sets the look; KILLCAM_DELAY sets how long the stamp lives.
  downedDur = parseFloat(getComputedStyle(el).animationDuration) || KILLCAM_DELAY
  el.style.animationDelay = '0s'
}
function syncDowned(elapsed: number) {
  const el = $('downed')
  if (!el.classList.contains('show')) return
  const frac = Math.min(1, Math.max(0, elapsed / KILLCAM_DELAY))
  el.style.animationDelay = (-frac * downedDur).toFixed(3) + 's'
  if (frac >= 1) hideDowned()
}
function hideDowned() {
  $('downed').classList.remove('show')
}
function pause() {
  if (!session) return
  session.paused = true
  session.save()
  freeLook = false
  clearInput()
  $('pause').hidden = false
  $('scoreboard').hidden = true
  canvas.classList.remove('playing')
  if (document.pointerLockElement) document.exitPointerLock()
}
function resume(capture = true) {
  if (!session) return
  clearInput()
  sound.start()
  session.paused = false
  freeLook = !capture
  $('pause').hidden = true
  $('modal').hidden = true
  canvas.classList.add('playing')
}
function captureError() {
  if (!session) return
  captureFailed = true
  pause()
  $('freeLook').hidden = false
  toast('Mouse capture is unavailable here. You can still play in this window.')
}
function lock() {
  if (captureFailed) { resume(false); return }
  sound.start()
  try {
    const result = canvas.requestPointerLock()
    if (result) result.catch(captureError)
  } catch { captureError() }
}
function start() {
  const name = $<HTMLInputElement>('nickname').value.trim() || 'You'
  storage.setItem('rightshift-name', name)
  session = new SoloSession(name, storage)
  latest = session.game.snapshot()
  previous = latest
  local = latest.players.find(p => p.id === selfId)!
  yaw = local.yaw
  pitch = local.pitch
  weapon = 'rifle'
  lastRound = latest.roundId
  lastReload = 0
  world.reload = 0
  world.kick = 0
  $('feed').innerHTML = ''
  $('killConfirm').className = ''
  $('damage').className = ''
  $('hitmarker').className = ''
  $('respawn').hidden = true
  endKillcam()
  hideBanner()
  hideDowned()
  history.length = 0
  world.viewAs(weapon)
  $('menu').hidden = true
  $('hud').hidden = false
  displayHud()
  lock()
}
function leave() {
  session?.finish()
  session = undefined
  local = undefined
  latest = previous = undefined
  freeLook = false
  endKillcam()
  hideBanner()
  hideDowned()
  history.length = 0
  clearInput()
  if (document.pointerLockElement) document.exitPointerLock()
  canvas.classList.remove('playing')
  $('menu').hidden = false
  for (const id of ['hud', 'pause', 'scoreboard', 'modal']) $(id).hidden = true
  world.updatePlayers([], '')
}
function receive(s: Snapshot) {
  previous = latest
  latest = s
  const p = s.players.find(p => p.id === selfId)!
  const respawned = local && local.health <= 0 && p.health > 0
  const round = lastRound !== s.roundId
  const wasAlive = local && local.health > 0
  const died = wasAlive && p.health === 0
  if (respawned || round) {
    yaw = p.yaw
    pitch = p.pitch
    weapon = 'rifle'
    world.kick = 0
    previous = s
    clearInput()
    endKillcam()
    hideDowned()
    world.viewAs('rifle')
    if (round) history.length = 0
    if (respawned) flashBanner('REDEPLOYED')
  }
  lastRound = s.roundId
  if (local && p.health < local.health) {
    $('damage').classList.remove('flash')
    void $('damage').offsetWidth
    $('damage').classList.add('flash')
  }
  local = p
  record(history, s)
  // Scrub the DOWNED stamp with the sim clock: paused games freeze it and
  // slow frames do not cut it short.
  if (p.health <= 0 && !s.restartAt && p.respawnAt > s.time)
    syncDowned(Math.max(0, RESPAWN_DELAY - (p.respawnAt - s.time)))
  // A death starts the death view: the downed sting and stamp, then the
  // killcam clock for the killer's last seconds up to this blow.
  if (died) {
    sound.downed()
    showDowned()
    const kill = s.events.find(
      (e): e is Extract<GameEvent, { type: 'kill' }> => e.type === 'kill' && e.victim === selfId,
    )
    if (kill) startKillcam(kill, s.time)
  }
  if (killcam && (p.health > 0 || s.restartAt)) endKillcam()
  if (p.reloadUntil && lastReload !== p.reloadUntil) {
    lastReload = p.reloadUntil
    sound.reload(p.weapon === 'sniper' ? 'sniper' : 'rifle')
  }
  // While the replay runs, live match events would not match what is on
  // screen: they stay silent and unseen until you respawn. The short death
  // view before the replay still hears the match the old way.
  if (!killcamLive) for (const e of s.events) {
    world.event(e, selfId)
    if (e.type === 'shot') {
      if (e.id === selfId) playShot(e, yaw)
      if (e.id !== selfId) {
        const d = local
          ? Math.hypot(e.from.x - local.x, e.from.z - local.z)
          : 100
        if (e.weapon === 'sniper') {
          if (d < 70) sound.sniper(true, d)
        } else if (e.weapon === 'rifle' && d < 30) sound.shot(true)
      }
      // The sword ward turned a bullet aside: a steel ring and a quick ring marker.
      if (e.hit === selfId && e.parry) {
        sound.ward()
        $('hitmarker').className = 'guard'
        setTimeout(() => ($('hitmarker').className = ''), 160)
      }
      if (e.id === selfId && e.hit) {
        sound.hit()
        if (e.weapon === 'sword') sound.clang()
        $('hitmarker').className = e.head ? 'head hit' : (e.weapon === 'sword' ? 'slash hit' : 'hit')
        setTimeout(() => ($('hitmarker').className = ''), 120)
      }
    }
    if (e.type === 'kill') {
      const killer = s.players.find((p) => p.id === e.killer)?.name ?? 'Player',
        victim = s.players.find((p) => p.id === e.victim)?.name ?? 'Player'
      const item = document.createElement('div')
      item.className = 'feed-item' + (e.killer === selfId ? ' yours' : '')
      item.innerHTML = `<span>${esc(killer)}</span>${feedWeapon(e.weapon, WEAPONS[e.weapon].label, e)}<span>${esc(victim)}</span>`
      $('feed').prepend(item)
      while ($('feed').children.length > 4) $('feed').lastChild?.remove()
      setTimeout(() => item.remove(), 4500)
      if (e.killer === selfId) {
        sound.kill()
        $('killConfirm').textContent =
          (e.head ? 'Headshot · ' : '') + (e.parry ? 'Through guard · ' : '') + victim
        $('killConfirm').className = 'visible'
        if (killTimer) clearTimeout(killTimer)
        killTimer = setTimeout(() => ($('killConfirm').className = ''), 1700)
      }
    }
  }
  if (wasAlive && p.health === 0) {
    fire = aim = false
    keys.clear()
  }
  $('respawn').hidden = p.health > 0 || !!s.restartAt
  updateScope()
  updateScore()
}
function modal(title: string, body: string) {
  pause()
  $('modalTitle').textContent = title
  $('modalBody').innerHTML = body
  $('modal').hidden = false
  $('modalClose').focus()
}
function settings() {
  modal(
    'Settings',
    `<label class="setting"><span>Sensitivity</span><output id="sensitivityValue">${sensitivity.toFixed(2)}</output><input id="sensitivityInput" type="range" min="0.3" max="2.5" step=".05" value="${sensitivity}"></label><label class="setting"><span>Field of view</span><output id="fovValue">${world.fov}°</output><input id="fovInput" type="range" min="70" max="105" step="1" value="${world.fov}"></label><label class="setting"><span>Volume</span><output id="volumeValue">${Math.round(volume * 100)}%</output><input id="volumeInput" type="range" min="0" max="1" step=".05" value="${volume}"></label>`,
  )
  $<HTMLInputElement>('sensitivityInput').oninput = (e) => {
    sensitivity = Number((e.target as HTMLInputElement).value)
    $('sensitivityValue').textContent = sensitivity.toFixed(2)
    storage.setItem('rightshift-sensitivity', String(sensitivity))
  }
  $<HTMLInputElement>('fovInput').oninput = (e) => {
    world.fov = Number((e.target as HTMLInputElement).value)
    $('fovValue').textContent = world.fov + '°'
    storage.setItem('rightshift-fov', String(world.fov))
  }
  $<HTMLInputElement>('volumeInput').oninput = (e) => {
    volume = Number((e.target as HTMLInputElement).value)
    sound.setVolume(volume)
    $('volumeValue').textContent = Math.round(volume * 100) + '%'
    storage.setItem('rightshift-volume', String(volume))
  }
}
$('settings').onclick = settings
$('pauseSettings').onclick = settings
$('controls').onclick = () =>
  modal(
    'Controls',
    `<dl class="controls-list">${[
      ['Move', 'w a s d'],
      ['Look', 'Mouse'],
      ['Fire', 'Left click'],
      ['Aim / scope', 'Right click'],
      ['Jump / bunny hop', 'Hold space'],
      ['Reload', 'r'],
      ['Rifle / sword / sniper', '1 / 2 / 3'],
      ['Score', 'tab'],
      ['Menu', 'esc'],
    ]
      .map(([label, key]) => `<div><dt>${label}</dt><dd>${key}</dd></div>`)
      .join('')}</dl>`,
  )
$('modalClose').onclick = () => {
  $('modal').hidden = true
}
$('statsButton').onclick = () => {
  const s = readStats(storage)
  modal(
    'Your record',
    s
      ? `<div class="stats-grid">${[
          ['Wins', s.wins],
          ['Kills', s.kills],
          ['Deaths', s.deaths],
          ['Matches', s.matches],
        ]
          .map(
            ([label, value]) =>
              `<div><strong>${value}</strong><span>${label}</span></div>`,
          )
          .join('')}</div><p class="record-note">Saved in this browser</p>`
      : '<p>No matches yet.</p>',
  )
}
$('play').onclick = start
$('resume').onclick = lock
$('freeLook').onclick = () => resume(false)
$('leave').onclick = leave
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).matches('input,textarea')) return
  if (active() && ['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault()
  if (e.code === 'Escape') {
    $('modal').hidden = true
    pause()
    return
  }
  if (!running()) return
  if (e.code === 'Tab') { tab = true; updateScore() }
  keys.add(e.code)
  if (e.code === 'Digit1') weapon = 'rifle'
  if (e.code === 'Digit2') weapon = 'sword'
  if (e.code === 'Digit3') weapon = 'sniper'
  if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') updateScope()
  if (e.code === 'KeyR') reload = true
})
window.addEventListener('keyup', (e) => {
  keys.delete(e.code)
  if (e.code === 'Tab') { tab = false; updateScore() }
})
window.addEventListener('blur', pause)
window.addEventListener('pagehide', () => session?.save())
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) resume()
  else if (running() && !freeLook) pause()
})
canvas.addEventListener('mousemove', (e) => {
  if (!running()) return
  // Scoped shots turn slower: the view is magnified about three and a half times.
  const scale = sensitivity * (aim && weapon === 'sniper' ? 0.34 : 1)
  yaw -= e.movementX * 0.002 * scale
  pitch = Math.max(-1.48, Math.min(1.48, pitch - e.movementY * 0.002 * scale))
  yaw = ((((yaw + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI
})
canvas.addEventListener('mouseleave', () => { if (freeLook) { fire = aim = false } })
canvas.addEventListener('mousedown', (e) => {
  if (!running()) return
  if (e.button === 0) fire = true
  if (e.button === 2) {
    aim = true
    updateScope()
  }
})
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) fire = false
  if (e.button === 2) {
    aim = false
    updateScope()
  }
})
canvas.addEventListener('contextmenu', (e) => e.preventDefault())
canvas.addEventListener('wheel', (e) => {
  if (running()) {
    e.preventDefault()
    weapon = WEAPON_ORDER[(WEAPON_ORDER.indexOf(weapon) + 1) % WEAPON_ORDER.length]
    updateScope()
  }
}, { passive: false })
function updateScore() {
  const s = latest
  if (!s) return
  $('scoreboard').hidden = !running() || !(tab || s.restartAt)
  if ($('scoreboard').hidden) return
  const ranked = [...s.players].sort(
    (a, b) => b.kills - a.kills || a.deaths - b.deaths,
  )
  $('scoreLabel').textContent = s.restartAt ? 'Round complete' : 'Deathmatch'
  $('scoreTitle').textContent = s.restartAt
    ? ranked[0]?.kills
      ? ranked[0].id === selfId
        ? 'Your round.'
        : ranked[0].name + ' wins'
      : 'Good warm-up.'
    : 'Quarry'
  $('roundCountdown').textContent = s.restartAt
    ? 'Next round in ' + Math.max(0, Math.ceil(s.restartAt - s.time))
    : ''
  $('scoreRows').innerHTML = ranked
    .map(
      (p, n) =>
        `<div class="score-row ${p.id === selfId ? 'self' : ''}"><span><b>${n + 1}</b>${esc(p.name)}${p.bot ? '<small>Bot</small>' : ''}</span><span>${p.kills}</span><span>${p.deaths}</span></div>`,
    )
    .join('')
}
// Reload progress is sampled every frame so the weapon animation stays smooth;
// the HUD itself only refreshes at 10 Hz.
function reloadProgress(): number {
  if (!local || !latest || local.reloadUntil <= 0) return 0
  const def = WEAPONS[local.weapon]
  if (def.melee) return 0
  return Math.max(0, Math.min(1, 1 - Math.max(0, local.reloadUntil - latest.time) / def.reload))
}
function displayHud() {
  if (!local || !latest) return
  const p = local,
    s = latest,
    remaining = Math.max(0, Math.ceil(s.roundEnds - s.time))
  $('matchClock').textContent =
    Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0')
  $('matchScore').textContent = p.kills + ' / 25'
  $('health').textContent = String(p.health)
  $('healthBar').style.width = p.health + '%'
  $('healthBar').className = p.health <= 34 ? 'low' : ''
  // The sim's weapon and ammo always belong together; the client's pick catches
  // up within one tick, so read the label from the same snapshot.
  const def = WEAPONS[p.weapon]
  $('weaponName').textContent = def.label
  $('weaponKey').textContent = def.slot
  $('ammo').innerHTML = def.melee
    ? swordBadge
    : p.ammo + ' <small>/ ' + def.mag + '</small>'
  const reloaded = reloadProgress()
  $('reloadProgress').className = reloaded > 0 ? 'active' : ''
  ;($('reloadProgress').firstElementChild as HTMLElement).style.width = reloaded * 100 + '%'
  updateScope()
  $('respawn').textContent =
    'Back in ' + Math.max(1, Math.ceil(p.respawnAt - s.time))
  $('speed').textContent = Math.hypot(p.vx, p.vz).toFixed(1) + ' m/s'
  $('fps').textContent = fps + ' fps'
  if (s.restartAt) updateScore()
}
function interpolated(): Player[] {
  if (!latest) return []
  const alpha = accumulator / DT
  return latest.players.map(p => {
    const b = previous?.players.find(q => q.id === p.id)
    if (!b || p.health <= 0 || b.health <= 0 || Math.hypot(b.x - p.x, b.z - p.z) > 4) return p
    const turn = ((p.yaw - b.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI
    return { ...p, x: b.x + (p.x - b.x) * alpha, y: b.y + (p.y - b.y) * alpha,
      z: b.z + (p.z - b.z) * alpha, yaw: b.yaw + turn * alpha }
  })
}
let last = performance.now()
function frame(now: number) {
  requestAnimationFrame(frame)
  const dt = Math.min((now - last) / 1000, 0.05)
  last = now
  frameCount++
  fpsTime += dt
  if (fpsTime >= 0.5) {
    fps = Math.round(frameCount / fpsTime)
    frameCount = 0
    fpsTime = 0
  }
  if (running() && session && local) {
    accumulator += dt
    hudClock += dt
    while (accumulator >= DT) {
      accumulator -= DT
      const alive = local.health > 0 && !latest?.restartAt
      const input: Input = { ...idleInput(), yaw, pitch, weapon,
        forward: alive ? Number(keys.has('KeyW')) - Number(keys.has('KeyS')) : 0,
        side: alive ? Number(keys.has('KeyD')) - Number(keys.has('KeyA')) : 0,
        jump: alive && keys.has('Space'), fire: alive && fire,
        reload: alive && reload, aim: alive && aim }
      reload = false
      const snapshot = session.step(input)
      if (snapshot) receive(snapshot)
    }
    if (hudClock >= 0.1) { hudClock = 0; displayHud() }
    if (local.grounded && Math.hypot(local.vx, local.vz) > 2 && local.health > 0)
      sound.step(session.game.time, Math.hypot(local.vx, local.vz))
  }
  const kc = killcam && local && local.health <= 0 && !latest?.restartAt ? killcam : null
  if (kc && running()) kc.t = Math.min(kc.t + dt, RESPAWN_DELAY)
  // The death view holds for KILLCAM_DELAY seconds (or the pause menu freezes
  // it); after that the replay takes over.
  if (kc && !killcamLive && kc.t >= KILLCAM_DELAY) beginKillcamReplay(kc)
  const replay = kc && killcamLive ? replayTime(kc, kc.t) : null
  if (kc && replay !== null) {
    // Killcam: the recorded match, seen through the killer's own eyes.
    const live = running()
    const tc = replay
    const view = sample(kc, tc)
    const k = view.killer
    if (live) playReplay(kc, tc, view.events, k)
    let kView: Player | undefined
    if (k) {
      const def = WEAPONS[k.weapon]
      const reloading = !def.melee && k.reloadUntil > tc
      world.reload = reloading ? Math.max(0, Math.min(1, 1 - (k.reloadUntil - tc) / def.reload)) : 0
      kView = reloading ? k : { ...k, reloadUntil: 0 }
    }
    world.updatePlayers(view.players, kc.killerId)
    world.render(live ? dt : 0, kView, kView ? { yaw: kView.yaw, pitch: kView.pitch, aim: kView.aim } : undefined, false)
    const scoped = !!kView && kView.weapon === 'sniper' && kView.health > 0 && world.scoped
    if (scoped !== camScope) {
      camScope = scoped
      updateScope()
    }
    // The killer's own reticle stays on screen during the replay.
    if (kView)
      showReticle(
        kView.weapon,
        !!kView.aim,
        scoped,
        kView.health > 0,
        Math.hypot(kView.vx, kView.vz),
        world.kick,
      )
    else $('crosshair').className = 'hidden'
  } else {
    const players = running() ? interpolated() : latest?.players ?? []
    world.updatePlayers(players, selfId)
    world.reload = reloadProgress()
    world.render(running() || !active() ? dt : 0, players.find(p => p.id === selfId), local ? { yaw, pitch, aim } : undefined, false)
  }
}
// One shot's first-person feedback: viewmodel kick, muzzle flash, bolt cycle
// and sound. Shared by your own live shots and the shots replayed in a killcam.
function playShot(e: Extract<GameEvent, { type: 'shot' }>, yaw: number, bolts = true) {
  if (e.weapon === 'sword') {
    // Signed angle from the view to the sticky target, so the slash bends toward it.
    const off = Math.atan2(-(e.to.x - e.from.x), -(e.to.z - e.from.z)) - yaw
    world.shot('sword', Math.atan2(Math.sin(off), Math.cos(off)), !!e.hit)
    sound.sword()
  } else {
    world.shot(e.weapon)
    if (e.weapon === 'sniper') sound.sniper(false, 0, WEAPONS.sniper.interval, bolts)
    else sound.shot()
  }
}
// Replay the killer's shots during a killcam with the same effects and sounds
// as live play, so the viewmodel kick, muzzle flash and bolt match the replay.
function playReplay(kc: KillcamPlan, tc: number, events: GameEvent[], killer?: Player) {
  // Bolt clicks keep ringing for 1.125 s after a sniper shot. Near the end of
  // the replay they would spill over the respawn, so schedule them only with room.
  const room = kc.to - tc + KILLCAM_HOLD
  const bolts = room >= WEAPONS.sniper.interval * 0.9 + 0.02
  for (const e of events) {
    if (e.type !== 'shot') continue
    world.event(e, kc.killerId)
    if (e.id === kc.killerId) playShot(e, killer?.yaw ?? 0, bolts)
  }
}
requestAnimationFrame(frame)
if (matchMedia('(pointer: coarse)').matches) {
  $('unsupported').hidden = false
  $('play').setAttribute('disabled', '')
}
