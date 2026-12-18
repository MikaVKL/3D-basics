import * as THREE from 'three'
import './style.css'
import { Palette } from './palette'
import { createSky } from './sky'
import { buildArena } from './arena'
import { isMapId, type MapId } from './shared/maps'
import { buildSkylineArena, SKYLINE_FALL_Y, SKYLINE_LOOK } from './arenaSkyline'
import { Player } from './player'
import { LookControl } from './lookControl'
import { DesktopInput } from './input/DesktopInput'
import { TouchInput } from './input/TouchInput'
import { Weapon } from './weapon'
import { Target } from './target'
import { PlayerAvatar } from './playerAvatar'
import { DebugMarkers } from './debugMarkers'
import { Scoreboard } from './scoreboard'
import { NetworkClient } from './network'
import { MAX_PLAYERS } from './shared/protocol'
import { RemotePlayers } from './remotePlayers'
import { TEAMS, TeamColor, TeamLabel, isTeam, type Team } from './team'
import { renderRoundStats } from './roundStats'
import { Minimap } from './minimap'
import { DEFAULT_SETTINGS, SETTING_RANGES, clampSetting, loadSettings, saveSettings, type NumericSettingKey } from './settings'
import { KillFeed } from './killFeed'
import { HitFeedback } from './hitFeedback'
import { ScoreTable } from './scoreTable'
import { SoundFx } from './sound'
import { Effects, CameraShake, SlideView } from './effects'
import { WEAPONS, type WeaponId } from './shared/weapons'
import { LoadoutScreen, GadgetPicker, SkinPicker, WeaponSkinPicker, loadStoredWeaponSkins } from './loadoutScreen'
import { skinFromAddress } from './characterModel'
import { DEFAULT_SKIN } from './shared/skins'
import { GadgetSystem } from './gadgets'
import { GADGETS, GADGET_SLOT, GADGET_SLOTS, type GadgetId, type GadgetSlot } from './shared/gadgets'
import { weaponIcon } from './weaponIcons'

// --- Grundgerüst: Szene, Kamera, Renderer ---

const scene = new THREE.Scene()
// Testkarte Skyline (?map=skyline): offline, Tageslicht, Abgrund im hellen Dunst, Flugmodus mit H
// Karte: ?map= (Test) vor der zuletzt vom Server gemeldeten (localStorage) vor Nexus. Meldet der Server eine
// andere, merken wir sie und laden die Seite neu (die Arena wird beim Start gebaut)
const MAP_STORAGE_KEY = 'duskArena.map'
const mapFromUrl = new URLSearchParams(location.search).get('map')
const mapId: MapId = isMapId(mapFromUrl)
  ? mapFromUrl
  : (() => {
      try {
        const stored = localStorage.getItem(MAP_STORAGE_KEY)
        return isMapId(stored) ? stored : 'nexus'
      } catch {
        return 'nexus'
      }
    })()
const isSkyline = mapId === 'skyline'
function followServerMap(serverMap: MapId) {
  if (serverMap === mapId || isMapId(mapFromUrl)) return
  try {
    localStorage.setItem(MAP_STORAGE_KEY, serverMap)
  } catch {
    return
  }
  location.reload()
}
scene.background = new THREE.Color(isSkyline ? SKYLINE_LOOK.background : Palette.sky)
const sky = createSky(isSkyline ? SKYLINE_LOOK.sky : undefined)
scene.add(sky)
scene.fog = isSkyline ? new THREE.Fog(SKYLINE_LOOK.fog, 45, 140) : new THREE.Fog(Palette.fog, 15, 45)

const camera = new THREE.PerspectiveCamera(
  75, // FOV
  window.innerWidth / window.innerHeight,
  0.1,
  isSkyline ? 160 : 100
)
scene.add(camera)

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setSize(window.innerWidth, window.innerHeight)
// Bewusst ohne Schlagschatten (wirkten unpassend); Flächen bleiben durch
// die Schattierung des gerichteten Lichts unterscheidbar

const appElement = document.querySelector<HTMLDivElement>('#app')!
appElement.appendChild(renderer.domElement)

// --- Beleuchtung ---
// Grundhelligkeit + gerichtetes Abendlicht; so hell, dass Kanten im
// Dämmerlicht noch gut erkennbar sind
const ambientLight = new THREE.AmbientLight(isSkyline ? SKYLINE_LOOK.ambient : Palette.ambientLight, isSkyline ? 0.55 : 1.0)
scene.add(ambientLight)
const skyLight = isSkyline
  ? new THREE.HemisphereLight(SKYLINE_LOOK.skyLight, SKYLINE_LOOK.groundLight, 1.1)
  : new THREE.HemisphereLight(0x9fb4d8, 0x1a1f2e, 1.4)
scene.add(skyLight)

const sunLight = new THREE.DirectionalLight(isSkyline ? SKYLINE_LOOK.sun : Palette.sunLight, isSkyline ? 2.8 : 2.8)
if (isSkyline) sunLight.position.set(30, 55, 20)
else sunLight.position.set(-15, 20, 10)
scene.add(sunLight)

// --- Arena aufbauen ---

const arena = isSkyline ? buildSkylineArena() : buildArena()
// Nur die feste Welt (Spieler hängen sich später an arena.shootables): Granaten fliegen nur dagegen
const worldMeshes = [...arena.shootables]
scene.add(arena.group)

// --- Debug-Modus (F1): zeigt Spawn-Punkte, nur zum Entwickeln ---

const debugMarkers = new DebugMarkers(scene)
arena.spawnPoints.forEach((point, index) => debugMarkers.addSpawnPoint(point, index))

window.addEventListener('keydown', (event) => {
  if (event.code === 'F1') {
    event.preventDefault()
    debugMarkers.toggle()
  }
})

// --- Ziel-Dummies (nur Singleplayer, respawnen automatisch) ---

const targets = isSkyline
  ? []
  : [
      new Target(new THREE.Vector3(-14, 0.8, -6)), // freie Nord-Süd-Bahn x = -14 (z 8 bis -12)
      new Target(new THREE.Vector3(14, 0.8, 6)),
    ]
const effects = new Effects(scene)
const cameraShake = new CameraShake()
const slideView = new SlideView(camera)
for (const target of targets) {
  scene.add(target.mesh)
  arena.shootables.push(target.mesh)
  target.onDeath = (position) => effects.deathBurst(position, position.y - 0.8, TeamColor.red)
}

// --- Spieler (unabhängig von der Eingabequelle, siehe input/) ---

// Singleplayer: Team Blau gegen die roten Dummies; online teilt der Server zu
const player = new Player(camera, arena.solids, arena.ramps, 'blue')
const randomSpawnPoint =
  arena.spawnPoints[Math.floor(Math.random() * arena.spawnPoints.length)]
if (isSkyline) player.groundLevel = -Infinity
player.spawn(randomSpawnPoint)

// Eigene Figur: nicht in der Szene (die Kamera säße im Kopf) und nicht in
// shootables; hält nur Team und Zustand
const playerAvatar = new PlayerAvatar(player.team)
playerAvatar.mesh.userData.damageable = player


const lookControl = new LookControl(camera)
const scoreboard = new Scoreboard()
const weapon = new Weapon(camera, scene, arena.shootables, player.team, (killerTeam) =>
  scoreboard.addKill(killerTeam)
)

function setTargetsActive(active: boolean) {
  for (const target of targets) {
    const index = arena.shootables.indexOf(target.mesh)
    if (active && index === -1) {
      scene.add(target.mesh)
      arena.shootables.push(target.mesh)
    } else if (!active && index !== -1) {
      scene.remove(target.mesh)
      arena.shootables.splice(index, 1)
    }
  }
}

function setLocalTeam(team: Team) {
  player.team = team
  weapon.shooterTeam = team
  playerAvatar.setTeam(team)
}

const roundBanner = document.querySelector<HTMLDivElement>('#round-banner')!
const roundWinner = document.querySelector<HTMLDivElement>('#round-winner')!
const roundStatsElement = document.querySelector<HTMLDivElement>('#round-stats')!
const roundCountdown = document.querySelector<HTMLDivElement>('#round-countdown')!
const scoreGoal = document.querySelector<HTMLDivElement>('#score-goal')!
// Zeitpunkt der nächsten Runde (nur während der Sieger-Anzeige)
let nextRoundAt: number | null = null

const sound = new SoundFx()

// --- Gadget: Rauchgranate (Taste G / Button) ---
const gadgets = new GadgetSystem(scene, worldMeshes)
gadgets.viewer = camera
gadgets.onFuseBeep = (position) => sound.playAt('fuseBeep', position, 0.8)
gadgets.onLand = (kind, position) => sound.playAt(kind === 'flash' ? 'flashBang' : kind === 'jump' ? 'padPlace' : 'smokePop', position, 1)
// Seil-Ursprung: rechts unten vor der Kamera (wo die Hand wäre)
function ropeStart(cam: THREE.Camera): THREE.Vector3 {
  const origin = new THREE.Vector3(0.25, -0.22, -0.5)
  return cam.localToWorld(origin)
}
// Schwinghaken (Prototyp, nur Testkarte): F hängt ein, nochmal F löst das Seil; keine Abklingzeit
function toggleSwing() {
  if (player.isSwinging) {
    player.releaseSwing()
    return
  }
  const anchor = gadgets.trySwing(camera)
  if (!anchor) {
    showNotice(gadgets.rejectReason)
    return
  }
  sound.play('hookShot', 0.7)
  player.startSwing(anchor)
  gadgets.spawnRope(anchor, player.team, () => ropeStart(camera), 0, () => player.isSwinging)
}

function throwGadget(slot: GadgetSlot) {
  if (!isActive || !player.isAlive) return
  // Rundenpause: der Server lehnt Würfe ab, sie wären nur lokal zu sehen und kosteten die Abklingzeit
  if (nextRoundAt !== null) {
    showNotice('Runde vorbei – Gadgets gehen gleich wieder')
    return
  }
  if (gadgets.selected[slot] === 'swing') {
    toggleSwing()
    return
  }
  const thrown = gadgets.tryThrow(camera, player.team, slot)
  if (!thrown && gadgets.rejectReason) showNotice(gadgets.rejectReason)
  if (thrown?.pull) {
    sound.play('hookShot', 0.7)
    player.startGrapple(thrown.pull.target, thrown.pull.push)
    gadgets.spawnRope(thrown.to, player.team, () => ropeStart(camera), thrown.flight + 0.5, () => player.isGrappling)
  } else if (thrown) {
    sound.play('throw', 0.6)
  }
  if (thrown) {
    network.sendGadget(thrown.kind, thrown.from, thrown.to, thrown.flight, thrown.velocity)
  }
}
const noticeBanner = document.querySelector<HTMLDivElement>('#notice-banner')!
const screenFade = document.querySelector<HTMLDivElement>('#screen-fade')!
const NOTICE_MS = 3500
let noticeTimer: ReturnType<typeof setTimeout> | null = null
function showNotice(text: string) {
  noticeBanner.textContent = text
  noticeBanner.classList.remove('hidden')
  if (noticeTimer !== null) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => noticeBanner.classList.add('hidden'), NOTICE_MS)
}
function fadeScreen() {
  screenFade.classList.remove('active')
  void screenFade.offsetWidth // Animation neu starten
  screenFade.classList.add('active')
}
const SHOT_SOUNDS = { pistol: 'shot', rifle: 'rifleShot', shotgun: 'shotgunShot', sniper: 'sniperShot', heavyPistol: 'heavyShot', smg: 'smgShot', knife: 'knife' } as const
const hitFeedback = new HitFeedback(
  document.querySelector<HTMLDivElement>('#hitmarker')!,
  document.querySelector<HTMLDivElement>('#damage-indicators')!,
  document.querySelector<HTMLDivElement>('#damage-vignette')!
)
const remotePlayers = new RemotePlayers(scene, arena.shootables, (id, headshot, pellets) =>
  network.sendHit(id, headshot, pellets)
)
// localStorage kann werfen (privater Modus) - dann ohne gemerkten Namen
const NAME_STORAGE_KEY = 'duskArena.name'
const nameInput = document.querySelector<HTMLInputElement>('#name-input')!
try {
  nameInput.value = localStorage.getItem(NAME_STORAGE_KEY) ?? ''
} catch {
  // ignorieren
}
// Klick ins Feld soll nicht das Spiel starten (Overlay-Klick)
nameInput.addEventListener('click', (event) => event.stopPropagation())
nameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') nameInput.blur()
})
nameInput.addEventListener('change', () => {
  try {
    localStorage.setItem(NAME_STORAGE_KEY, nameInput.value.trim())
  } catch {
    // ignorieren
  }
  network.sendName(nameInput.value)
})

// ?skin= (Test/Vorschau) geht vor der gemerkten Wahl
const currentSkin = () => skinFromAddress() ?? skinPicker.skin

const network: NetworkClient = new NetworkClient({
  getLocalState: () => player.getNetworkState(),
  getName: () => nameInput.value,
  getLoadout: () => loadoutScreen.loadout,
  getSkin: () => currentSkin(),
  getWeaponSkins: () => weaponSkinStore.choice,
  getTeamChoice: () => teamChoice,
  onWelcome: (team, spawnIndex, scores, killsToWin, friendlyFire, serverMap) => {
    followServerMap(serverMap)
    player.flying = false
    weapon.friendlyFire = friendlyFire
    scoreGoal.textContent = `Erstes Team mit ${killsToWin} Kills gewinnt`
    setLocalTeam(team)
    player.networkControlled = true
    // Beitritt setzt einen an einen Spawn - ohne Hinweis wirkte das wie ein
    // zufälliger Teleport (z. B. wenn der Server erst nach dem Start aufwacht)
    if (isActive) {
      fadeScreen()
      showNotice(`Online-Runde beigetreten · Team ${TeamLabel[team]}`)
    }
    player.spawn(arena.spawnPoints[spawnIndex])
    // Für den Server beginnt hier ein neues Leben (Waffenwahl, Gadgets) - auch wenn man gerade lebt
    wasAlive = false
    scoreboard.setScores(scores)
    setTargetsActive(false)
  },
  onSnapshot: (entries) => remotePlayers.applySnapshot(entries),
  onOwnVitals: (health, shield, spawnProtected) =>
    player.applyServerVitals(health, shield, spawnProtected),
  onKill: (killer, victim, scores, headshot, killWeapon) => {
    if (victim === network.localId) {
      cameraShake.shake(0.18, 0.45)
    } else {
      const ground = remotePlayers.getGroundPosition(victim)
      const team = network.roster.get(victim)?.team
      if (ground && team) effects.deathBurst(ground, ground.y, TeamColor[team])
    }
    scoreboard.setScores(scores)
    if (killer === network.localId && victim !== killer) {
      hitFeedback.showHit(true)
      sound.play('kill')
    }
    killFeed.add(killer, victim, killWeapon, headshot, network.localId, (id) => network.nameOf(id))
  },
  onRespawn: (id, spawnIndex, team) => {
    if (id === network.localId) {
      // Team-Ausgleich: der Server kann uns per Respawn die Seite wechseln lassen
      if (team !== player.team) setLocalTeam(team)
      player.spawn(arena.spawnPoints[spawnIndex])
      // Rundenstart/Team-Ausgleich setzen auch Lebende neu: ohne neues Leben hielte man Waffen,
      // die der Server (neue Wahl gilt ab jedem Spawn) nicht mehr kennt
      wasAlive = false
    } else {
      remotePlayers.handleRespawn(id)
    }
  },
  onRoundEnd: (winner, nextRoundIn, stats) => {
    roundBanner.className = winner
    roundWinner.textContent = `Team ${TeamLabel[winner]} gewinnt!`
    renderRoundStats(roundStatsElement, stats, network.localId)
    nextRoundAt = performance.now() + nextRoundIn * 1000
  },
  onRoundStart: (scores) => {
    scoreboard.setScores(scores)
    nextRoundAt = null
    roundBanner.classList.add('hidden')
  },
  onRemoteShot: (from, to, hit, shotWeapon, shooter) => {
    if (shotWeapon === 'knife') {
      sound.playAt('knife', from, 0.8)
      return
    }
    // Der Strahl startet am Lauf der Waffe, die man an der Figur sieht (nicht an der Ego-Mündung des Schützen)
    const start = remotePlayers.getMuzzle(shooter) ?? new THREE.Vector3(from.x, from.y, from.z)
    sound.playAt(SHOT_SOUNDS[shotWeapon], start, 0.8)
    effects.muzzleFlash(start)
    if (hit) effects.impactSparks(new THREE.Vector3(to.x, to.y, to.z))
    weapon.showRemoteTracer(start, new THREE.Vector3(to.x, to.y, to.z), network.roster.get(shooter)?.team ?? 'red', shotWeapon)
  },
  onRemoteGadget: (kind, from, to, flight, thrower, velocity) => {
    if (kind === 'grapple') {
      sound.playAt('hookShot', from, 0.7)
      const team = network.roster.get(thrower)?.team ?? 'red'
      const hand = new THREE.Vector3(from.x, from.y - 0.4, from.z)
      gadgets.spawnRope(new THREE.Vector3(to.x, to.y, to.z), team, () => remotePlayers.getMuzzle(thrower) ?? hand, flight + 0.5)
      return
    }
    sound.playAt('throw', from, 0.6)
    gadgets.spawnRemoteFlight(
      new THREE.Vector3(from.x, from.y, from.z),
      new THREE.Vector3(to.x, to.y, to.z),
      flight,
      network.roster.get(thrower)?.team ?? 'red',
      kind,
      velocity ? new THREE.Vector3(velocity.x, velocity.y, velocity.z) : undefined
    )
  },
  onHurt: (by) => {
    hitFeedback.showDamageFrom(remotePlayers.getPosition(by), camera)
    sound.play('hurt')
    cameraShake.shake(0.06, 0.18)
  },
  onKicked: (reason) => {
    // Zurück auf den Startbildschirm; erneuter Klick tritt wieder bei
    if (document.pointerLockElement) document.exitPointerLock()
    setActive(false)
    cancelLeave()
    overlayNotice.textContent =
      reason === 'movement'
        ? 'Ungültige Bewegung erkannt - klicken, um wieder beizutreten'
        : 'Wegen Inaktivität aus dem Spiel genommen - klicken, um wieder beizutreten'
  },
  onCorrect: (position) => player.moveTo(new THREE.Vector3(position.x, position.y, position.z)),
  onDisconnect: () => {
    if (isActive && !document.hidden) showNotice('Verbindung zum Server verloren – Singleplayer, verbinde neu …')
    nextRoundAt = null
    weapon.friendlyFire = false
    roundBanner.classList.add('hidden')
    player.networkControlled = false
    player.spawnProtected = false
    setTargetsActive(true)
  },
})

weapon.onShot = (from, to, hit) => {
  network.sendShot(from, to, hit)
  sound.play(SHOT_SOUNDS[weapon.current], 0.7)
  effects.muzzleFlash(from)
  if (hit) effects.impactSparks(to)
  // Pumpgriff nach dem Schuss, solange noch Patronen drin sind und die Waffe in der Hand bleibt
  if (weapon.current === 'sniper') {
    setTimeout(() => {
      if (weapon.current === 'sniper' && weapon.getAmmoState().current > 0 && !weapon.getAmmoState().reloading) sound.play('sniperBolt', 0.5)
    }, 550)
  }
  if (weapon.current === 'shotgun') {
    setTimeout(() => {
      if (weapon.current === 'shotgun' && weapon.getAmmoState().current > 0 && !weapon.getAmmoState().reloading) sound.play('shotgunPump', 0.5)
    }, 400)
  }
}
weapon.onEnemyHit = (kill, point, damage, headshot) => {
  hitFeedback.showHit(kill)
  hitFeedback.showDamageNumber(point, damage, headshot, camera)
  sound.play(kill ? 'kill' : headshot ? 'headshot' : 'hit')
}
const RELOAD_SOUNDS = {
  pistol: ['reloadOut', 'reloadIn'],
  rifle: ['rifleReloadOut', 'rifleReloadIn'],
  shotgun: ['shotgunReloadOut', 'shotgunReloadIn'],
  sniper: ['sniperReloadOut', 'sniperReloadIn'],
  heavyPistol: ['heavyReloadOut', 'heavyReloadIn'],
  smg: ['smgReloadOut', 'smgReloadIn'],
  knife: ['reloadOut', 'reloadIn'],
} as const
weapon.onReload = () => sound.play(RELOAD_SOUNDS[weapon.current][0], 0.6)
weapon.onReloadDone = () => sound.play(RELOAD_SOUNDS[weapon.current][1], 0.6)
weapon.onDraw = (id) => sound.play(id === 'knife' ? 'drawKnife' : 'drawGun', 0.5)
weapon.onDryFire = () => sound.play('dryFire', 0.5)
weapon.onDrawAccent = (id) => {
  if (id === 'shotgun') sound.play('shotgunPump', 0.5)
  else if (id === 'sniper') sound.play('sniperBolt', 0.5)
}
weapon.onSwing = () => {
  sound.play('knife', 0.7)
  // Für den Ton bei den anderen (keine Leuchtspur)
  network.sendShot(camera.position, camera.position, false)
}
weapon.onSwitch = (id) => {
  player.weapon = id
}
remotePlayers.getWeaponSkins = (id) => network.roster.get(id)?.weaponSkins
remotePlayers.getSkin = (id) => network.roster.get(id)?.skin ?? DEFAULT_SKIN
remotePlayers.onFootstep = (position, sprinting) =>
  sound.playAt(position.y >= UPPER_FLOOR_FROM ? 'stepMetal' : 'step', position, sprinting ? 1 : 0.7)
player.onJump = () => sound.play('jump', 0.5)
player.onSlide = () => sound.play('slide', 0.6)
// Kleine Höhenwechsel (Rampe runter) sind keine Landung
player.onLand = (fallSpeed) => {
  if (fallSpeed > 3) sound.play(player.feetHeight >= UPPER_FLOOR_FROM ? 'landMetal' : 'land', Math.min(1, fallSpeed / 10))
}

// M schaltet den Ton um (nicht beim Tippen im Namensfeld)
window.addEventListener('keydown', (event) => {
  if (event.code === 'KeyM' && !(event.target instanceof HTMLInputElement)) sound.toggleMute()
})

// Nur im Dev-Build: Zugriff für die Browser-Tests (tests/)
if (import.meta.env.DEV) {
  Object.assign(window, { __dusk: { getFps: () => fps, gadgets, throwGadget: (slot?: GadgetSlot) => throwGadget(slot ?? GADGET_SLOT[gadgets.gadget]), throwSlot: throwGadget, player, network, remotePlayers, camera, weapon, arena, lookControl, hitFeedback, sound, effects, cameraShake, slideView, renderer } })
}

// --- Eingabe ---
// `pointer: coarse` erkennt Finger-Geräte zuverlässiger als Touch-Events
// (manche Laptops haben Touchscreen UND Maus)

const isTouchDevice = window.matchMedia('(pointer: coarse)').matches
const aimButtonEl = document.querySelector<HTMLButtonElement>('#aim-button')!

const overlay = document.querySelector<HTMLDivElement>('#overlay')!
const overlayInstruction = document.querySelector<HTMLParagraphElement>('#overlay-instruction')!
const overlayHint = document.querySelector<HTMLParagraphElement>('#overlay-hint')!
const overlayNotice = document.querySelector<HTMLParagraphElement>('#overlay-notice')!
const touchControls = document.querySelector<HTMLDivElement>('#touch-controls')!
const menuMain = document.querySelector<HTMLDivElement>('#menu-main')!
const menuSettings = document.querySelector<HTMLDivElement>('#menu-settings')!

let isActive = false

// Im Menü oder bei App-/Tab-Wechsel verlässt man das Spiel nach dieser Zeit
const LEAVE_AFTER_MENU_MS = 20000
let leaveTimer: ReturnType<typeof setTimeout> | null = null

function scheduleLeave() {
  if (leaveTimer === null) leaveTimer = setTimeout(() => network.leave(), LEAVE_AFTER_MENU_MS)
}

function cancelLeave() {
  if (leaveTimer !== null) clearTimeout(leaveTimer)
  leaveTimer = null
}

// Touch: Lehn-Umschalter zurücksetzen (neues Leben, Menü); wird mit der Touch-Steuerung belegt
let resetTouchLean: () => void = () => {}

function setActive(active: boolean) {
  isActive = active
  overlay.classList.toggle('hidden', active)
  if (active) {
    sound.unlock()
    overlayNotice.textContent = ''
    if (isSkyline) showNotice('Karte Skyline · H: Flugmodus (nur offline)')
    cancelLeave()
    network.join()
  } else {
    resetTouchLean()
    showSettings(false)
    scheduleLeave()
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) scheduleLeave()
  else if (isActive) {
    cancelLeave()
    network.join()
  }
})

// Hauptmenü, Einstellungen und Waffenauswahl; Klick auf die Fläche daneben setzt nur
// das Hauptmenü fort (nach dem ersten Start), nicht aus den Einstellungen/der Auswahl heraus
let activate = () => setActive(true)

const menuLoadout = document.querySelector<HTMLDivElement>('#menu-loadout')!
const startButton = document.querySelector<HTMLButtonElement>('#start-button')!
const resumeButton = document.querySelector<HTMLButtonElement>('#resume-button')!
const loadoutOpenButton = document.querySelector<HTMLButtonElement>('#loadout-open-button')!
const loadoutScreen = new LoadoutScreen(
  document.querySelector<HTMLDivElement>('#loadout-primary')!,
  document.querySelector<HTMLDivElement>('#loadout-secondary')!
)
const weaponSkinStore = { choice: loadStoredWeaponSkins() }
const weaponSkinPickers = {
  primary: new WeaponSkinPicker(document.querySelector<HTMLDivElement>('#loadout-primary-skin')!, weaponSkinStore, loadoutScreen.loadout.primary),
  secondary: new WeaponSkinPicker(document.querySelector<HTMLDivElement>('#loadout-secondary-skin')!, weaponSkinStore, loadoutScreen.loadout.secondary),
}
// Beide Auswahlen teilen die Wahl je Waffe (Primary und Secondary haben nie dieselbe Waffe)
for (const picker of Object.values(weaponSkinPickers)) {
  picker.onChange = (weaponId, skin) => {
    weapon.setWeaponSkin(weaponId, skin)
    network.sendWeaponSkins(weaponSkinStore.choice)
  }
  weapon.setWeaponSkin(picker.weaponId, picker.choice[picker.weaponId] ?? null)
}
loadoutScreen.onChange = (loadout) => {
  network.sendLoadout(loadout)
  for (const slot of ['primary', 'secondary'] as const) {
    weaponSkinPickers[slot].setWeapon(loadout[slot])
    weapon.setWeaponSkin(loadout[slot], weaponSkinPickers[slot].choice[loadout[slot]] ?? null)
  }
}
const skinPicker = new SkinPicker(document.querySelector<HTMLDivElement>('#loadout-skin')!)
skinPicker.onChange = (skin) => network.sendSkin(skin)
const gadgetPickers: Record<GadgetSlot, GadgetPicker> = {
  tactic: new GadgetPicker(document.querySelector<HTMLDivElement>('#loadout-gadget')!, 'tactic'),
  move: new GadgetPicker(document.querySelector<HTMLDivElement>('#loadout-gadget-move')!, 'move'),
}
// Erster "Spielen"-Klick hat das Spiel gestartet: ab dann gibt es "Weiter" statt "Starten"
let started = false

// Teamauswahl (erster Schritt nach "Starten"): Karten je Team mit Spielerzahl vom Server + "Automatisch"
const TEAM_KEY = 'duskArena.team'
let teamChoice: Team | null = null
try {
  const stored = localStorage.getItem(TEAM_KEY)
  if (isTeam(stored)) teamChoice = stored
} catch {
  // gesperrt: Standard automatisch
}
const menuTeam = document.querySelector<HTMLDivElement>('#menu-team')!
const teamCards = document.querySelector<HTMLDivElement>('#team-cards')!
const teamNote = document.querySelector<HTMLParagraphElement>('#team-note')!
const teamCardButtons = new Map<Team | 'auto', HTMLButtonElement>()
const teamCountLabels = new Map<Team | 'auto', HTMLElement>()
for (const option of [...TEAMS, 'auto'] as const) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'team-card'
  button.dataset.team = option
  if (option !== 'auto') button.style.setProperty('--team-color', '#' + TeamColor[option].toString(16).padStart(6, '0'))
  const name = document.createElement('span')
  name.className = 'team-card-name'
  name.textContent = option === 'auto' ? 'Automatisch' : TeamLabel[option]
  const count = document.createElement('span')
  count.className = 'team-card-count'
  count.textContent = option === 'auto' ? 'kleineres Team' : '–'
  button.append(name, count)
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    teamChoice = option === 'auto' ? null : option
    try {
      if (teamChoice) localStorage.setItem(TEAM_KEY, teamChoice)
      else localStorage.removeItem(TEAM_KEY)
    } catch {
      // nur für diese Sitzung
    }
    renderTeamChoice()
  })
  teamCards.append(button)
  teamCardButtons.set(option, button)
  teamCountLabels.set(option, count)
}

function renderTeamChoice() {
  for (const [option, button] of teamCardButtons) {
    const selected = (option === 'auto' ? null : option) === teamChoice
    button.classList.toggle('selected', selected)
    button.setAttribute('aria-pressed', String(selected))
  }
}

let teamPoll: ReturnType<typeof setInterval> | null = null
async function refreshTeamCounts() {
  const counts = await network.fetchTeamCounts()
  if (counts) followServerMap(counts.map)
  for (const team of TEAMS) {
    const n = counts?.[team]
    teamCountLabels.get(team)!.textContent = n === undefined ? '–' : n === 1 ? '1 Spieler' : `${n} Spieler`
  }
  teamNote.textContent = !network.hasServer
    ? 'Offline-Training: Die Teamwahl gilt nur in einer Online-Runde.'
    : counts
      ? 'Ein Team darf höchstens 2 Spieler mehr haben (1 gegen 3 geht). Darüber kommst du ins kleinere.'
      : 'Server nicht erreichbar oder schläft noch - die Zahlen erscheinen gleich.'
}
function pollTeamCounts(on: boolean) {
  if (teamPoll) clearInterval(teamPoll)
  teamPoll = null
  if (!on) return
  void refreshTeamCounts()
  teamPoll = setInterval(refreshTeamCounts, 3000)
}
renderTeamChoice()

function showScreen(screen: 'main' | 'settings' | 'loadout' | 'team') {
  menuTeam.classList.toggle('hidden', screen !== 'team')
  pollTeamCounts(screen === 'team')
  menuMain.classList.toggle('hidden', screen !== 'main')
  menuSettings.classList.toggle('hidden', screen !== 'settings')
  menuLoadout.classList.toggle('hidden', screen !== 'loadout')
  startButton.classList.toggle('hidden', started)
  resumeButton.classList.toggle('hidden', !started)
  loadoutOpenButton.classList.toggle('hidden', !started)
}

function showSettings(show: boolean) {
  showScreen(show ? 'settings' : 'main')
}

// Neues Leben (erster Start, Beitritt, Respawn): gewählte Waffen, volle Magazine, Secondary in der Hand
function startLife() {
  resetTouchLean()
  gadgets.reset()
  // Reihenfolge: Bewegung zuerst, damit `gadgets.gadget` (Kurzform für Tests) das Taktik-Gadget (Taste G) bleibt
  for (const slot of [...GADGET_SLOTS].reverse()) gadgets.setGadget(gadgetPickers[slot].gadget)
  applyGadgetUi()
  weapon.resetLoadout(loadoutScreen.loadout)
  player.weapon = weapon.current
  buildWeaponSlots()
}

function activateFromOverlay() {
  if (started && !menuMain.classList.contains('hidden')) activate()
}

startButton.addEventListener('click', (event) => {
  event.stopPropagation()
  showScreen('team')
})
loadoutOpenButton.addEventListener('click', (event) => {
  event.stopPropagation()
  showScreen('loadout')
})
document.querySelector('#team-back-button')!.addEventListener('click', (event) => {
  event.stopPropagation()
  showScreen('main')
})
document.querySelector('#team-next-button')!.addEventListener('click', (event) => {
  event.stopPropagation()
  showScreen('loadout')
})
document.querySelector('#loadout-back-button')!.addEventListener('click', (event) => {
  event.stopPropagation()
  showScreen(started ? 'main' : 'team')
})
document.querySelector('#loadout-play-button')!.addEventListener('click', (event) => {
  event.stopPropagation()
  if (!started) {
    started = true
    startLife()
  }
  activate()
})
resumeButton.addEventListener('click', (event) => {
  event.stopPropagation()
  activate()
})

document.querySelector('#settings-button')!.addEventListener('click', (event) => {
  event.stopPropagation()
  showSettings(true)
})
document.querySelector('#settings-back-button')!.addEventListener('click', (event) => {
  event.stopPropagation()
  showSettings(false)
})
menuSettings.addEventListener('click', (event) => event.stopPropagation())

// Minimap vor den Einstellungen: applySettings() blendet sie ein/aus
const minimap = new Minimap(document.querySelector<HTMLDivElement>('#minimap')!, arena.solids, arena.ramps)
if (import.meta.env.DEV) Object.assign((window as unknown as { __dusk: object }).__dusk, { minimap })

// --- Einstellungen: Regler im Menü, gemerkt im Browser ---
const settings = loadSettings()
if (isSkyline) settings.minimap = false // Karte kennt die Höhen der Testkarte noch nicht (wird nicht gespeichert)
const settingFormat: Record<NumericSettingKey, (value: number) => string> = {
  sensitivity: (value) => `${value.toFixed(2)}×`,
  fov: (value) => `${Math.round(value)}°`,
  volume: (value) => `${Math.round(value * 100)} %`,
  music: (value) => `${Math.round(value * 100)} %`,
  renderScale: (value) => `${Math.round(value * 100)} %`,
}

// Pixeldichte: höchstens 2 (3x-Handys wären 9x so viele Bildpunkte), dazu der Regler "Bildschärfe"
const MAX_PIXEL_RATIO = 2
function applyPixelRatio() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO) * settings.renderScale)
}

function applySettings() {
  applyPixelRatio()
  lookControl.setSensitivityScale(settings.sensitivity)
  camera.fov = settings.fov
  camera.updateProjectionMatrix()
  slideView.setBaseFov(settings.fov)
  sound.setVolume(settings.volume)
  sound.setMusicVolume(settings.music)
  minimap.setVisible(settings.minimap)
}

const settingSliders = {} as Record<NumericSettingKey, HTMLInputElement>
for (const key of Object.keys(SETTING_RANGES) as NumericSettingKey[]) {
  const slider = document.querySelector<HTMLInputElement>(`#setting-${key}`)!
  const output = document.querySelector<HTMLOutputElement>(`#setting-${key}-value`)!
  const { min, max, step } = SETTING_RANGES[key]
  slider.min = String(min)
  slider.max = String(max)
  slider.step = String(step)
  settingSliders[key] = slider
  slider.addEventListener('input', () => {
    settings[key] = clampSetting(key, Number(slider.value))
    output.textContent = settingFormat[key](settings[key])
    applySettings()
    saveSettings(settings)
  })
}

const minimapCheckbox = document.querySelector<HTMLInputElement>('#setting-minimap')!
const minimapCheckboxValue = document.querySelector<HTMLOutputElement>('#setting-minimap-value')!
const scopeBlurCheckbox = document.querySelector<HTMLInputElement>('#setting-scopeblur')!
const scopeBlurCheckboxValue = document.querySelector<HTMLOutputElement>('#setting-scopeblur-value')!
const aimToggleCheckbox = document.querySelector<HTMLInputElement>('#setting-aimtoggle')!
const aimToggleCheckboxValue = document.querySelector<HTMLOutputElement>('#setting-aimtoggle-value')!

function showSettingValues() {
  for (const key of Object.keys(settingSliders) as NumericSettingKey[]) {
    settingSliders[key].value = String(settings[key])
    document.querySelector(`#setting-${key}-value`)!.textContent = settingFormat[key](settings[key])
  }
  minimapCheckbox.checked = settings.minimap
  minimapCheckboxValue.textContent = settings.minimap ? 'An' : 'Aus'
  scopeBlurCheckbox.checked = settings.scopeBlur
  scopeBlurCheckboxValue.textContent = settings.scopeBlur ? 'An' : 'Aus'
  aimToggleCheckbox.checked = settings.aimToggle
  aimToggleCheckboxValue.textContent = settings.aimToggle ? 'Umschalten' : 'Halten'
}

function setMinimapEnabled(enabled: boolean) {
  settings.minimap = enabled
  showSettingValues()
  applySettings()
  saveSettings(settings)
}

minimapCheckbox.addEventListener('change', () => setMinimapEnabled(minimapCheckbox.checked))
scopeBlurCheckbox.addEventListener('change', () => {
  settings.scopeBlur = scopeBlurCheckbox.checked
  showSettingValues()
  saveSettings(settings)
})
aimToggleCheckbox.addEventListener('change', () => {
  settings.aimToggle = aimToggleCheckbox.checked
  showSettingValues()
  saveSettings(settings)
})
// Testkarte: H schaltet den Flugmodus (Leertaste hoch, Ducken runter, Shift schneller)
if (isSkyline) {
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyH' || event.repeat || event.target instanceof HTMLInputElement) return
    if (network.status === 'online') return
    player.flying = !player.flying
    showNotice(player.flying ? 'Flugmodus an (H zum Beenden)' : 'Flugmodus aus')
  })
}
// N schaltet die Karte um (nicht beim Tippen im Namensfeld)
window.addEventListener('keydown', (event) => {
  if (event.code === 'KeyN' && !event.repeat && !(event.target instanceof HTMLInputElement)) setMinimapEnabled(!settings.minimap)
})

document.querySelector('#settings-reset-button')!.addEventListener('click', (event) => {
  event.stopPropagation()
  Object.assign(settings, DEFAULT_SETTINGS)
  showSettingValues()
  applySettings()
  saveSettings(settings)
})

showSettingValues()
// Gleich beim Laden fragen, welche Karte der Server spielt (sonst erst beim Beitritt, mit Neuladen)
if (network.hasServer) void network.fetchTeamCounts().then((counts) => counts && followServerMap(counts.map))
applySettings()

if (isTouchDevice) {
  overlayInstruction.textContent = 'Tippen, um zu spielen'
  overlayHint.textContent =
    'Links: Joystick zum Bewegen (voll ausgelenkt = Sprinten) · Rechts: Wischen zum Umschauen · Buttons: Springen (halten = weiterhüpfen) / Schießen (halten + wischen = zielen) / Nachladen / Ducken (halten) / Waffe wechseln · Punktestand oben antippen: Tabelle'
  touchControls.classList.remove('hidden')

  const touchInput = new TouchInput(
    {
      moveZone: document.querySelector<HTMLDivElement>('#touch-move-zone')!,
      lookZone: document.querySelector<HTMLDivElement>('#touch-look-zone')!,
      joystickBase: document.querySelector<HTMLDivElement>('#joystick-base')!,
      joystickThumb: document.querySelector<HTMLDivElement>('#joystick-thumb')!,
      jumpButton: document.querySelector<HTMLButtonElement>('#jump-button')!,
      shootButton: document.querySelector<HTMLButtonElement>('#shoot-button')!,
      reloadButton: document.querySelector<HTMLButtonElement>('#reload-button')!,
      crouchButton: document.querySelector<HTMLButtonElement>('#crouch-button')!,
      switchButton: document.querySelector<HTMLButtonElement>('#switch-button')!,
      aimButton: document.querySelector<HTMLButtonElement>('#aim-button')!,
      gadgetButton: document.querySelector<HTMLButtonElement>('#gadget-button')!,
      gadgetMoveButton: document.querySelector<HTMLButtonElement>('#gadget-move-button')!,
      leanLeftButton: document.querySelector<HTMLButtonElement>('#lean-left-button')!,
      leanRightButton: document.querySelector<HTMLButtonElement>('#lean-right-button')!,
    },
    player,
    lookControl,
    weapon
  )
  touchInput.onGadget = throwGadget
  resetTouchLean = () => touchInput.setLeanToggle(0)

  document.querySelector('#menu-button')!.addEventListener('click', () => setActive(false))
  overlay.addEventListener('click', activateFromOverlay)
} else {
  const desktopInput = new DesktopInput(renderer.domElement, player, lookControl, weapon, (locked) => {
    setActive(locked)
  })
  desktopInput.onGadget = throwGadget
  desktopInput.aimToggle = () => settings.aimToggle
  resetTouchLean = () => player.setLean(0) // Umschalter: neues Leben/Menü richtet auf

  activate = () => desktopInput.requestActivation()
  overlay.addEventListener('click', activateFromOverlay)
}

// --- Fenstergröße ändern ---

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})

// --- Game Loop ---

const timer = new THREE.Timer()
const ammoHud = document.querySelector<HTMLDivElement>('#ammo-hud')!
const ammoCurrent = document.querySelector<HTMLSpanElement>('#ammo-current')!
const ammoMax = document.querySelector<HTMLSpanElement>('#ammo-max')!
const weaponName = document.querySelector<HTMLDivElement>('#weapon-name')!
const weaponCurrentIcon = document.querySelector<HTMLSpanElement>('#weapon-current-icon')!
const reloadBar = document.querySelector<HTMLDivElement>('#reload-bar')!
const reloadBarFill = document.querySelector<HTMLDivElement>('#reload-bar-fill')!
const healthBarFill = document.querySelector<HTMLDivElement>('#health-bar-fill')!
const healthText = document.querySelector<HTMLSpanElement>('#health-text')!
const shieldText = document.querySelector<HTMLSpanElement>('#shield-text')!
const deathOverlay = document.querySelector<HTMLDivElement>('#death-overlay')!
const respawnCountdown = document.querySelector<HTMLSpanElement>('#respawn-countdown')!
const scoreRed = document.querySelector<HTMLSpanElement>('#score-red')!
const scoreBlue = document.querySelector<HTMLSpanElement>('#score-blue')!
const shieldBarFill = document.querySelector<HTMLDivElement>('#shield-bar-fill')!
const staminaBarFill = document.querySelector<HTMLDivElement>('#stamina-bar-fill')!
const netStatus = document.querySelector<HTMLDivElement>('#net-status')!
const netText = document.querySelector<HTMLSpanElement>('#net-text')!
const netPing = document.querySelector<HTMLSpanElement>('#net-ping')!
const netFps = document.querySelector<HTMLSpanElement>('#net-fps')!
const connectionWarning = document.querySelector<HTMLDivElement>('#connection-warning')!
// Server schickt 20x/s - so lange Stille ist kein normales Schwanken mehr
const CONNECTION_WARNING_AFTER_MS = 1500
const spawnProtectionHud = document.querySelector<HTMLDivElement>('#spawn-protection')!
const scoreTable = new ScoreTable(document.querySelector<HTMLDivElement>('#score-table')!)

// Tab halten zeigt die Tabelle (Fokuswechsel unterdrücken); Touch: Punktestand antippen
window.addEventListener('keydown', (event) => {
  if (event.code !== 'Tab') return
  event.preventDefault()
  scoreTable.setVisible(true)
})
window.addEventListener('keyup', (event) => {
  if (event.code === 'Tab') scoreTable.setVisible(false)
})
if (isTouchDevice) {
  const scoreboardElement = document.querySelector<HTMLDivElement>('#scoreboard')!
  scoreboardElement.style.pointerEvents = 'auto'
  scoreboardElement.addEventListener('click', () => scoreTable.setVisible(!scoreTable.visible))
}
const killFeed = new KillFeed(document.querySelector<HTMLDivElement>('#kill-feed')!)

// Gratis-Server braucht nach dem Einschlafen bis ~1 Min.; die Anzeige
// hängt an der Versuchsdauer, damit sie zwischen Versuchen nicht flackert
const WAKE_HINT_AFTER_MS = 5000
const GIVE_UP_HINT_AFTER_MS = 90000

// Bildrate, alle 0,5 s aus den gezählten Frames (hilft bei "es laggt": Bildrate oder Verbindung?)
let fpsFrames = 0
let fpsSince = performance.now()
let fps = 0
function updateFps(now: number) {
  fpsFrames++
  if (now - fpsSince < 500) return
  fps = Math.round((fpsFrames * 1000) / (now - fpsSince))
  fpsFrames = 0
  fpsSince = now
  netFps.textContent = ` · ${fps} FPS`
  netFps.dataset.quality = fps >= 45 ? 'good' : fps >= 25 ? 'ok' : 'bad'
}

function updateNetStatusHud() {
  const tryingFor =
    network.connectingSince === null ? null : performance.now() - network.connectingSince
  let trying = network.hasServer ? 'Nicht im Spiel · Singleplayer' : 'Offline · Singleplayer'
  if (tryingFor !== null && tryingFor < WAKE_HINT_AFTER_MS) trying = 'Verbinde…'
  else if (tryingFor !== null && tryingFor < GIVE_UP_HINT_AFTER_MS) trying = 'Server wird geweckt… (bis ~1 Min.)'

  const labels = {
    offline: trying,
    idle: network.hasServer ? 'Nicht im Spiel · „Spielen“ tritt bei' : trying,
    connecting: trying,
    // Kleine Bildschirme: kurz, sonst stößt der Status an den Punktestand
    online:
      window.innerWidth < 1000
        ? `${network.playerCount}/${MAX_PLAYERS} · Team ${TeamLabel[player.team]}`
        : `Online · ${network.playerCount}/${MAX_PLAYERS} Spieler · Team ${TeamLabel[player.team]}`,
    full: 'Server voll · Singleplayer',
    outdated: 'Veraltete Version · bitte neu laden',
  }
  netText.textContent = labels[network.status]
  netStatus.dataset.status = network.status
  const ping = network.status === 'online' ? network.ping : null
  netPing.textContent = ping === null ? '' : ` · ${ping} ms`
  netPing.dataset.quality = ping === null ? '' : ping < 80 ? 'good' : ping <= 150 ? 'ok' : 'bad'
  connectionWarning.classList.toggle('hidden', network.silentFor < CONNECTION_WARNING_AFTER_MS)
}

function updateRoundHud() {
  scoreGoal.classList.toggle('hidden', network.status !== 'online')
  if (nextRoundAt === null) return
  const seconds = Math.max(0, Math.ceil((nextRoundAt - performance.now()) / 1000))
  roundCountdown.textContent = `Nächste Runde in ${seconds}s`
}

function updateScoreboardHud() {
  scoreRed.textContent = String(scoreboard.getScore('red'))
  scoreBlue.textContent = String(scoreboard.getScore('blue'))
}

const weaponSlots = document.querySelector<HTMLDivElement>('#weapon-slots')!
let slotElements: HTMLElement[] = []
// Leiste nach den Tasten 1-3 (Primary, Secondary, Messer) neu aufbauen
function buildWeaponSlots() {
  weaponSlots.replaceChildren()
  slotElements = weapon.slots.map((id, index) => {
    const element = document.createElement('span')
    element.className = 'weapon-slot'
    element.dataset.weapon = id
    const key = document.createElement('span')
    key.className = 'slot-key'
    key.textContent = String(index + 1)
    element.append(key, weaponIcon(id, 0.75))
    weaponSlots.appendChild(element)
    return element
  })
  shownWeapon = null
}
let shownWeapon: WeaponId | null = null
buildWeaponSlots()

const crosshair = document.querySelector<HTMLDivElement>('#crosshair')!
const CROSSHAIR_BASE_GAP = 4 // px
// Lücke = echte Streuung als Bildschirmabstand (Winkel -> Pixel über das FOV)
const scopeOverlay = document.querySelector<HTMLDivElement>('#scope')!
// Unscharfer Rand des Zielfernrohrs, komplett auf der GPU: die Szene wird zusätzlich in ein
// stark verkleinertes Bild gerendert; ein Vollbild-Dreieck zeigt es (weich hochskaliert,
// mit etwas Streuung) außerhalb des Kreises. Kein CSS-backdrop-filter (kostete spürbar Bildrate,
// vor allem auf Tablets) und kein Auslesen des Canvas.
const SCOPE_BLUR_DIVISOR = 6
const scopeTarget = new THREE.WebGLRenderTarget(8, 8, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
const scopeMaterial = new THREE.ShaderMaterial({
  uniforms: {
    map: { value: scopeTarget.texture },
    aspect: { value: 1 },
    strength: { value: 0 },
    texel: { value: new THREE.Vector2(1, 1) },
    blurOn: { value: 1 },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D map; uniform float aspect; uniform float strength; uniform vec2 texel; uniform float blurOn;
    varying vec2 vUv;
    void main() {
      // Kreisradius 40 vmin (wie die CSS-Maske des Rings): Abstand in Einheiten der kürzeren Bildkante
      float d = length((vUv - 0.5) * vec2(aspect, 1.0)) / min(aspect, 1.0);
      float edge = smoothstep(0.396, 0.406, d);
      if (edge < 0.002) discard;
      // 5 Abtastungen (Mitte doppelt, vier Diagonalen): glättet die Treppen des kleinen Bildes billig
      vec3 c = texture2D(map, vUv).rgb * 0.4;
      c += texture2D(map, vUv + texel * vec2(1.2, 1.2)).rgb * 0.15;
      c += texture2D(map, vUv + texel * vec2(-1.2, 1.2)).rgb * 0.15;
      c += texture2D(map, vUv + texel * vec2(1.2, -1.2)).rgb * 0.15;
      c += texture2D(map, vUv + texel * vec2(-1.2, -1.2)).rgb * 0.15;
      // Ohne Unschärfe (Einstellung aus): nur abgedunkelt
      gl_FragColor = blurOn > 0.5 ? vec4(c * 0.65, edge * strength) : vec4(0.015, 0.025, 0.04, edge * strength * 0.85);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthTest: false,
  depthWrite: false,
})
const scopeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), scopeMaterial)
scopeQuad.frustumCulled = false
const scopeScene = new THREE.Scene()
scopeScene.add(scopeQuad)
const scopeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
let scopeAmountNow = 0
let scopeBlurFrame = 0
function resizeScopeTarget() {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2())
  const w = Math.max(8, Math.round(size.x / SCOPE_BLUR_DIVISOR))
  const h = Math.max(8, Math.round(size.y / SCOPE_BLUR_DIVISOR))
  if (scopeTarget.width !== w || scopeTarget.height !== h) scopeTarget.setSize(w, h)
  scopeMaterial.uniforms.aspect.value = window.innerWidth / window.innerHeight
  scopeMaterial.uniforms.texel.value.set(1 / w, 1 / h)
}
// Statt renderer.render(scene, camera): zeichnet bei aktivem Zielfernrohr zusätzlich den unscharfen Rand
function renderFrame() {
  if (scopeAmountNow <= 0.01) {
    renderer.render(scene, camera)
    return
  }
  // Der unscharfe Rand wird nur jedes zweite Bild neu gerendert (unscharf fällt das nicht auf)
  scopeMaterial.uniforms.blurOn.value = settings.scopeBlur ? 1 : 0
  if (settings.scopeBlur && scopeBlurFrame++ % 2 === 0) {
    resizeScopeTarget()
    renderer.setRenderTarget(scopeTarget)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
  }
  renderer.render(scene, camera)
  renderer.autoClear = false
  scopeMaterial.uniforms.strength.value = scopeAmountNow
  renderer.render(scopeScene, scopeCamera)
  renderer.autoClear = true
}
function updateCrosshair() {
  // Zielfernrohr: Linsenbild statt Fadenkreuz
  const scope = player.isAlive ? weapon.scopeAmount : 0
  scopeOverlay.style.setProperty('--scope', scope.toFixed(2))
  scopeAmountNow = scope
  crosshair.style.visibility = scope > 0.5 ? 'hidden' : ''
  const melee = weapon.isMelee
  crosshair.classList.toggle('melee', melee)
  crosshair.classList.toggle('in-range', melee && player.isAlive && weapon.meleeTargetInRange())
  const pixelsPerRadian = window.innerHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  const gap = CROSSHAIR_BASE_GAP + Math.tan(weapon.currentSpread) * pixelsPerRadian
  crosshair.style.setProperty('--gap', `${gap.toFixed(1)}px`)
}

const gadgetHuds: Record<GadgetSlot, { root: HTMLDivElement; name: HTMLSpanElement; status: HTMLSpanElement; fill: HTMLDivElement; button: HTMLButtonElement }> = {
  tactic: {
    root: document.querySelector<HTMLDivElement>('#gadget-hud')!,
    name: document.querySelector<HTMLSpanElement>('#gadget-name')!,
    status: document.querySelector<HTMLSpanElement>('#gadget-status')!,
    fill: document.querySelector<HTMLDivElement>('#gadget-bar-fill')!,
    button: document.querySelector<HTMLButtonElement>('#gadget-button')!,
  },
  move: {
    root: document.querySelector<HTMLDivElement>('#gadget-hud-move')!,
    name: document.querySelector<HTMLSpanElement>('#gadget-name-move')!,
    status: document.querySelector<HTMLSpanElement>('#gadget-status-move')!,
    fill: document.querySelector<HTMLDivElement>('#gadget-bar-fill-move')!,
    button: document.querySelector<HTMLButtonElement>('#gadget-move-button')!,
  },
}
const flashOverlay = document.querySelector<HTMLDivElement>('#flash-overlay')!
const smokeOverlay = document.querySelector<HTMLDivElement>('#smoke-overlay')!
const GADGET_ICONS: Record<GadgetId, string> = {
  smoke: '<circle cx="9" cy="14" r="5" fill="currentColor"/><circle cx="15" cy="10" r="4.5" fill="currentColor" opacity="0.7"/><circle cx="16" cy="16" r="3.5" fill="currentColor" opacity="0.5"/>',
  jump: '<path d="M12 3l7 8h-4.2v5H9.2v-5H5z" fill="currentColor"/><rect x="6" y="19" width="12" height="2.4" rx="1.2" fill="currentColor"/>',
  grapple: '<circle cx="6" cy="18" r="2.4" fill="currentColor"/><path d="M7.5 16.5L17 7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M13 4h7v7z" fill="currentColor"/>',
  swing: '<circle cx="5" cy="5" r="2.2" fill="currentColor"/><path d="M6.5 6.5C9 14 14 18 20 17" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="19" cy="17" r="2.6" fill="currentColor"/>',
  flash: '<path d="M12 2l2.2 6.3L21 6.5l-4.2 5.5L22 14l-6.4 1.3L17 22l-5-4.2L7 22l1.4-6.7L2 14l5.2-2L3 6.5l6.8 1.8z" fill="currentColor"/>',
}
// Name, Taste-Symbol und Beschriftung folgen dem gewählten Gadget je Platz
function applyGadgetUi() {
  for (const slot of GADGET_SLOTS) {
    const ui = gadgetHuds[slot]
    const label = GADGETS[gadgets.selected[slot]].label
    ui.name.textContent = label
    ui.button.setAttribute('aria-label', `${label} einsetzen`)
    ui.button.querySelector('svg')!.innerHTML = GADGET_ICONS[gadgets.selected[slot]]
  }
}

function updateGadgetHud() {
  for (const slot of GADGET_SLOTS) {
    const ui = gadgetHuds[slot]
    const { remaining, total } = gadgets.cooldowns[slot]
    const ready = remaining <= 0
    ui.root.classList.toggle('ready', ready)
    ui.button.classList.toggle('cooling', !ready)
    ui.button.dataset.time = ready ? '' : String(Math.ceil(remaining))
    ui.status.textContent = ready ? 'bereit' : `${Math.ceil(remaining)} s`
    ui.fill.style.width = `${(1 - remaining / Math.max(1, total || GADGETS[gadgets.selected[slot]].cooldown)) * 100}%`
  }
}

function updateAmmoHud() {
  const ammo = weapon.getAmmoState()
  if (shownWeapon !== ammo.weapon) {
    shownWeapon = ammo.weapon
    weapon.slots.forEach((id, index) => slotElements[index].classList.toggle('active', id === ammo.weapon))
    weaponName.textContent = WEAPONS[ammo.weapon].label
    weaponCurrentIcon.replaceChildren(weaponIcon(ammo.weapon, 1.5))
  }
  const melee = ammo.max === 0
  ammoCurrent.textContent = melee ? '—' : String(ammo.current)
  ammoMax.textContent = melee ? '' : ` / ${ammo.max}`
  ammoHud.classList.toggle('reloading', ammo.reloading)
  ammoHud.classList.toggle('empty', !melee && ammo.current === 0)
  reloadBar.classList.toggle('active', ammo.reloading)
  reloadBarFill.style.width = `${ammo.reloadProgress * 100}%`
}

// Treffer lassen Leben/Schild kurz aufblitzen
const BAR_FLASH_MS = 120
let lastVitals = 0
let barFlashUntil = 0

function updateHealthHud() {
  const health = player.getHealthState()
  const shield = player.getShieldState()
  const ratio = health.current / health.max
  const now = performance.now()
  const vitals = health.current + shield.current
  // Nur Schaden (Tod und Respawn setzen die Werte auch zurück)
  if (player.isAlive && vitals < lastVitals - 0.5) barFlashUntil = now + BAR_FLASH_MS
  lastVitals = vitals
  const flash = now < barFlashUntil
  healthBarFill.classList.toggle('flash', flash && health.current < health.max)
  shieldBarFill.classList.toggle('flash', flash && shield.current > 0)
  healthBarFill.style.width = `${ratio * 100}%`
  healthBarFill.classList.toggle('low', player.isAlive && ratio <= 0.3)
  healthText.textContent = String(Math.ceil(health.current))
  shieldText.textContent = String(Math.ceil(shield.current))

  spawnProtectionHud.classList.toggle('hidden', !player.spawnProtected || !player.isAlive)
  deathOverlay.classList.toggle('hidden', player.isAlive)
  if (!player.isAlive) {
    respawnCountdown.textContent = String(Math.ceil(player.getRespawnCountdown()))
  }
}

function updateShieldAndStaminaHud() {
  const shield = player.getShieldState()
  shieldBarFill.style.width = `${(shield.current / shield.max) * 100}%`

  const stamina = player.getStaminaState()
  staminaBarFill.style.width = `${(stamina.current / stamina.max) * 100}%`
}

// Schritt-Geräusch pro zurückgelegter Strecke am Boden; geduckt lautlos
const STEP_DISTANCE = 2.2
let stepDistance = 0
const lastStepPosition = new THREE.Vector3()
function updateOwnFootsteps() {
  const moved = Math.hypot(camera.position.x - lastStepPosition.x, camera.position.z - lastStepPosition.z)
  lastStepPosition.copy(camera.position)
  if (!player.isOnGround || player.getNetworkState().crouching || moved > 1) return
  stepDistance += moved
  if (stepDistance >= STEP_DISTANCE) {
    stepDistance = 0
    sound.play(player.feetHeight >= UPPER_FLOOR_FROM ? 'stepMetal' : 'step', player.getNetworkState().sprinting ? 0.65 : 0.45)
  }
}

// --- Minimap: du und dein Team (keine Gegner), Erzeugung oben bei den Einstellungen ---
const minimapDirection = new THREE.Vector3()
const UPPER_FLOOR_FROM = 2 // Fußhöhe ab hier: obere Ebene

function updateMinimap() {
  if (!minimap.visible) return
  camera.getWorldDirection(minimapDirection)
  const mates = remotePlayers
    .positions()
    .filter((p) => p.alive && network.roster.get(p.id)?.team === player.team)
    .map((p) => ({ x: p.x, z: p.z, high: p.y > UPPER_FLOOR_FROM }))
  minimap.update(
    { x: camera.position.x, z: camera.position.z, dirX: minimapDirection.x, dirZ: minimapDirection.z, high: player.feetHeight > UPPER_FLOOR_FROM, team: player.team },
    mates
  )
}

let wasAlive = true
function animate() {
  requestAnimationFrame(animate)

  updateFps(performance.now())
  timer.update()
  const deltaSeconds = Math.min(timer.getDelta(), 0.1) // Deckel gegen Sprünge nach Tab-Wechsel

  if (isActive) {
    player.update(deltaSeconds)
    updateOwnFootsteps()
    // Skyline offline: unter die Dächer gefallen = neu an einem Spawn (online tötet der Server)
    if (isSkyline && network.status !== 'online' && !player.flying && player.isAlive && player.feetHeight < SKYLINE_FALL_Y) {
      player.spawn(arena.spawnPoints[Math.floor(Math.random() * arena.spawnPoints.length)])
      showNotice('Abgestürzt')
    }
  }
  // Respawn (online wie offline): volle Magazine, Startwaffe
  if (player.isAlive && !wasAlive) startLife()
  if (!player.isAlive) weapon.cancelFire()
  wasAlive = player.isAlive
  gadgets.update(deltaSeconds)
  // Sprungpad des eigenen Teams unter den Füßen: hochschleudern
  if (isActive && player.isAlive && gadgets.pads.length > 0) {
    const pad = gadgets.padAt(camera.position.x, camera.position.z, player.feetHeight, player.team)
    if (pad && player.launchFromPad()) {
      pad.pulse = 1
      sound.play('padLaunch', 0.7)
    }
  }
  weapon.setMotion(player.isAlive && isActive ? player.horizontalSpeed : 0, player.isOnGround)
  weapon.update(deltaSeconds)
  for (const target of targets) {
    target.update(deltaSeconds, camera)
  }
  playerAvatar.applyState(player.getNetworkState())
  remotePlayers.update(deltaSeconds, network.remotePlayers)
  updateMinimap()
  sound.updateListener(camera)
  killFeed.update()
  hitFeedback.update()
  scoreTable.render(network.roster, network.localId)
  updateAmmoHud()
  updateGadgetHud()
  flashOverlay.style.opacity = String(gadgets.blindOpacity)
  smokeOverlay.style.opacity = String(0.96 * gadgets.smokeDensity(camera.position))
  updateCrosshair()
  updateHealthHud()
  updateShieldAndStaminaHud()
  updateScoreboardHud()
  updateNetStatusHud()
  updateRoundHud()

  effects.update(deltaSeconds)
  sky.position.copy(camera.position)
  cameraShake.apply(camera, deltaSeconds)
  // Zielen: Blickfeld zoomt, Empfindlichkeit und Tempo folgen
  slideView.zoom = weapon.zoomFactor
  lookControl.setZoomScale(Math.tan((settings.fov * weapon.zoomFactor * Math.PI) / 360) / Math.tan((settings.fov * Math.PI) / 360))
  if (isTouchDevice) {
    // Umschalter: Messer beendet das Zielen, sonst zoomt es beim Zurückwechseln unerwartet
    if (weapon.isMelee && weapon.aimRequested) weapon.setAiming(false)
    aimButtonEl.classList.toggle('active', weapon.aimRequested)
  }
  player.setAiming(weapon.isAiming)
  slideView.apply(camera, player.isSliding && player.isAlive, deltaSeconds, player.lean)
  weapon.slideAmount = slideView.amount
  weapon.leanAmount = player.lean
  renderFrame()
  slideView.restore(camera)
  cameraShake.restore(camera)
}

animate()
