import type { WeaponSkinId } from './shared/weaponSkins'
import * as THREE from 'three'
import { Palette } from './palette'
import { WeaponView } from './weaponView'
import type { Damageable } from './damageable'
import { TeamColor, type Team } from './team'
import { HEADSHOT_MULTIPLIER } from './shared/gameRules'
import { WEAPONS, ALL_WEAPONS, DEFAULT_LOADOUT, LOWER_TIME, switchTime, isMelee, damageFactor, loadoutSlots, type Loadout, type WeaponId } from './shared/weapons'
import { SLIDE_ROLL, LEAN_ROLL } from './effects'

// Hitscan aus der Bildschirmmitte, mehrere Waffen mit eigener Munition,
// Nachladen, Wechsel, Dauerfeuer. Treffer laufen generisch über Damageable
// (Dummy oder fremder Spieler).

const IMPACT_MARKER_LIFETIME = 2 // Sekunden
// Strahl je Waffe: Pistole = kräftiger Einzelschuss, Sturmgewehr = dünne,
// kurze Salvenspur (sonst wird Dauerfeuer zum Strahlenteppich)
const TRACER_STYLES: Record<WeaponId, { lifetime: number; width: number; glow: number }> = {
  pistol: { lifetime: 0.2, width: 1.7, glow: 0.75 },
  rifle: { lifetime: 0.12, width: 0.6, glow: 0.35 },
  smg: { lifetime: 0.1, width: 0.5, glow: 0.3 },
  heavyPistol: { lifetime: 0.25, width: 1.9, glow: 0.8 },
  sniper: { lifetime: 0.35, width: 1.3, glow: 0.7 },
  shotgun: { lifetime: 0.1, width: 0.45, glow: 0.3 }, // je Korn
  knife: { lifetime: 0.2, width: 1, glow: 0.5 }, // ungenutzt, Messer hat keinen Strahl
}
const TRACER_MAX_DISTANCE = 60 // bei Schuss ins Leere

// "Hitze" des Dauerfeuers: +1 pro Schuss, klingt so schnell ab (pro Sekunde).
// Die ersten Schüsse einer Salve treffen genau.
const HEAT_DECAY = 4
const PRECISE_SHOTS = 2
function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t)
}
const AIM_SPREAD_REDUCTION = 0.5 // beim Zielen halbe Streuung
// Dauerfeuer holt verpasste Schüsse nach (sonst hinge die Feuerrate an den
// FPS), aber höchstens so viel Rückstand
const MAX_FIRE_CATCHUP = 0.1 // Sekunden

export interface AmmoState {
  weapon: WeaponId
  current: number
  max: number
  reloading: boolean
  reloadProgress: number // 0..1 während des Nachladens
}

function fullMagazines(): Record<WeaponId, number> {
  const ammo = {} as Record<WeaponId, number>
  for (const id of ALL_WEAPONS) ammo[id] = WEAPONS[id].magazine
  return ammo
}

interface ImpactMarker {
  mesh: THREE.Mesh
  remainingLifetime: number
}

interface Tracer {
  meshes: THREE.Mesh[]
  materials: THREE.MeshBasicMaterial[]
  peakOpacity: number[]
  remainingLifetime: number
  lifetime: number
}

// Messer-Zielhilfe: Ringe (rad, ~6° und ~14°) mit je 8 Strahlen um das Fadenkreuz
const MELEE_ASSIST_RINGS = [0.1, 0.25]
const MELEE_ASSIST_RAYS = 8
// So lange nach dem Klick (s) trifft der Stich noch, wenn ein Gegner in Reichweite kommt
const MELEE_HIT_WINDOW = 0.2

export class Weapon {
  private raycaster = new THREE.Raycaster()
  private cooldownRemaining = 0
  private meleeWindowRemaining = 0
  private impactMarkers: ImpactMarker[] = []

  private markerGeometry = new THREE.SphereGeometry(0.04, 8, 8)
  private markerMaterial = new THREE.MeshBasicMaterial({
    color: Palette.accentNeon,
  })

  // Laserstrahl: heller Kern + Schein in Teamfarbe, 1 Einheit lange Zylinder,
  // pro Schuss per scale.y gestreckt
  private tracers: Tracer[] = []
  private tracerCoreGeometry = new THREE.CylinderGeometry(0.012, 0.012, 1, 6)
  private tracerGlowGeometry = new THREE.CylinderGeometry(0.035, 0.035, 1, 8)

  private camera: THREE.Camera
  private scene: THREE.Scene
  private shootables: THREE.Object3D[]
  private view: WeaponView
  // Online vom Server zugeteilt
  private team!: Team
  private onKill?: (killerTeam: Team) => void
  // Jeder Schuss (Mündung -> Einschlag), für die Leuchtspur bei anderen
  onShot?: (from: THREE.Vector3, to: THREE.Vector3, hit: boolean) => void
  // Für Hitmarker und Schadenszahl; kill nur lokal erkannt (Dummies), online meldet der Server
  onEnemyHit?: (kill: boolean, point: THREE.Vector3, damage: number, headshot: boolean) => void
  onReload?: () => void
  onReloadDone?: () => void
  onSwitch?: (weapon: WeaponId) => void
  // Neue Waffe ist in der Hand (Tiefpunkt des Wechsels): Ton fürs Ziehen
  onDraw?: (weapon: WeaponId) => void
  // Mitten im Ziehen (60 %): Pumpen/Repetieren bei Shotgun und Sniper
  onDrawAccent?: (weapon: WeaponId) => void
  private drawAccentPending = false
  // Abdrücken, obwohl nicht geschossen werden kann (Nachladen)
  onDryFire?: () => void
  // Waffe, deren Modell gerade gezeigt wird; wechselt erst beim Tiefpunkt
  private pendingModel: WeaponId | null = null
  // 0..1, Waffe neigt sich beim Rutschen (setzt main.ts)
  slideAmount = 0
  // -1..1, gesetzt von main.ts: beim Zeichnen kippt die Kamera (und die Waffe mit), der Strahl muss am gekippten Lauf starten
  leanAmount = 0
  // Messerstich (getroffen oder nicht), für den Ton
  onSwing?: () => void

  // Waffen auf den Tasten 1-3: Secondary, Primary, Messer
  slots: WeaponId[] = loadoutSlots(DEFAULT_LOADOUT)
  private weaponId: WeaponId = this.slots[0]
  private ammoByWeapon = fullMagazines()
  private reloadRemaining = 0
  private switchRemaining = 0
  private triggerHeld = false
  // Klick während der Feuerpause: Schuss folgt, sobald sie vorbei ist
  private shotQueued = false
  private heat = 0
  // Zielen: gewünscht (Taste gehalten) und tatsächlich (0..1, blendet weich ein)
  private aimWanted = false
  aimAmount = 0

  // Server hat Friendly Fire an: Teamkameraden sind trefferbar (offline aus)
  friendlyFire = false

  get shooterTeam(): Team {
    return this.team
  }

  // Eigene Waffe leuchtet immer in der eigenen Teamfarbe (gegen Verwechslung)
  set shooterTeam(team: Team) {
    this.team = team
    this.view.setTeamColor(TeamColor[team])
  }

  constructor(
    camera: THREE.Camera,
    scene: THREE.Scene,
    shootables: THREE.Object3D[],
    shooterTeam: Team,
    onKill?: (killerTeam: Team) => void
  ) {
    this.camera = camera
    this.scene = scene
    this.shootables = shootables
    this.view = new WeaponView(camera)
    this.view.setWeapon(this.weaponId)
    this.shooterTeam = shooterTeam
    this.onKill = onKill
  }

  get current(): WeaponId {
    return this.weaponId
  }

  private get stats() {
    return WEAPONS[this.weaponId]
  }

  get ammo(): number {
    return this.ammoByWeapon[this.weaponId]
  }

  set ammo(value: number) {
    this.ammoByWeapon[this.weaponId] = value
  }

  switchTo(id: WeaponId) {
    if (id === this.weaponId || !this.slots.includes(id)) return
    this.weaponId = id
    // Nachladen bricht ab (Munition bleibt wie sie war)
    this.reloadRemaining = 0
    this.switchRemaining = switchTime(id)
    this.drawAccentPending = true
    this.heat = 0
    this.shotQueued = false
    // Zweiphasig: altes Modell sinkt, beim Tiefpunkt (update) kommt das neue
    this.pendingModel = id
    this.onSwitch?.(id)
  }

  // Mausrad: +1 = nächste Waffe
  cycle(direction: 1 | -1) {
    const index = this.slots.indexOf(this.weaponId)
    this.switchTo(this.slots[(index + direction + this.slots.length) % this.slots.length])
  }

  // Nach dem Respawn: alles voll, Startwaffe in der Hand
  // loadout: gewählte Waffen, wirken ab diesem Leben (Beitritt/Respawn)
  // Waffen-Skin (nur Aussehen) für die eigene Waffe
  setWeaponSkin(weapon: WeaponId, skin: WeaponSkinId | null) {
    void this.view.setSkin(weapon, skin)
  }

  resetLoadout(loadout?: Loadout) {
    if (loadout) this.slots = loadoutSlots(loadout)
    this.ammoByWeapon = fullMagazines()
    this.switchTo(this.slots[0])
    this.reloadRemaining = 0
    this.switchRemaining = 0
    // Kein Wechsel-Ablauf beim Respawn: Modell sofort, ohne Ton
    this.view.setWeapon(this.weaponId)
    this.pendingModel = null
    this.cancelFire()
  }

  // Tod, Menü: kein Weiterfeuern, kein vorgemerkter Schuss, kein Zielen
  cancelFire() {
    this.triggerHeld = false
    this.shotQueued = false
    this.aimWanted = false
    this.meleeWindowRemaining = 0
  }

  setAiming(aiming: boolean) {
    this.aimWanted = aiming
  }

  // Zielen ist gewünscht (auch während Nachladen/Wechsel, wo es noch pausiert)
  get aimRequested(): boolean {
    return this.aimWanted
  }

  // Zielt gerade (gehalten, und weder Messer noch Wechsel/Nachladen)
  get isAiming(): boolean {
    return this.aimWanted && !this.isMelee && this.switchRemaining === 0 && this.reloadRemaining === 0
  }

  // Blickfeld-Faktor des aktuellen Zielens (1 = nicht gezoomt)
  // Für das Wippen beim Gehen
  setMotion(horizontalSpeed: number, onGround: boolean) {
    this.view.walkSpeed = horizontalSpeed
    this.view.onGround = onGround
  }

  // 0..1: wie weit das Zielfernrohr-Bild eingeblendet ist (nur Waffen mit scoped)
  get scopeAmount(): number {
    return this.stats.scoped ? Math.min(1, Math.max(0, (this.aimAmount - 0.6) / 0.4)) : 0
  }

  get zoomFactor(): number {
    return 1 + (this.stats.aimZoom - 1) * this.aimAmount
  }

  // Gedrückt halten: Dauerfeuer nur bei automatischen Waffen
  setTrigger(pressed: boolean) {
    this.triggerHeld = pressed
    if (pressed && this.reloadRemaining > 0 && !this.isMelee) this.onDryFire?.()
    if (pressed && !this.tryShoot() && this.cooldownRemaining > 0) this.shotQueued = true
  }

  update(deltaSeconds: number) {
    this.updateMeleeWindow(deltaSeconds)
    const autoFire = this.triggerHeld && this.stats.automatic
    this.cooldownRemaining -= deltaSeconds
    if (!autoFire) this.cooldownRemaining = Math.max(0, this.cooldownRemaining)
    this.switchRemaining = Math.max(0, this.switchRemaining - deltaSeconds)
    this.heat = Math.max(0, this.heat - HEAT_DECAY * deltaSeconds)
    // Wechsel: oben -> unten (Tiefpunkt: Modell tauscht, Zieh-Ton) -> oben
    const drawTime = WEAPONS[this.weaponId].drawTime
    if (this.pendingModel !== null && this.switchRemaining <= drawTime) {
      this.view.setWeapon(this.pendingModel)
      this.onDraw?.(this.pendingModel)
      this.pendingModel = null
    }
    if (this.switchRemaining > drawTime) {
      // Absenken der alten Waffe
      this.view.lowered = Math.min(1, Math.max(0, 1 - (this.switchRemaining - drawTime) / LOWER_TIME))
      this.view.draw = 1
    } else {
      // Ziehen der neuen: draw 0 -> 1, die Waffe kommt hoch
      this.view.draw = this.switchRemaining > 0 ? 1 - this.switchRemaining / drawTime : 1
      this.view.lowered = 1 - easeOut(this.view.draw)
      // Waffenspezifischer Ton mitten im Ziehen (Pumpgriff, Repetiergriff)
      if (this.drawAccentPending && this.view.draw >= 0.6) {
        this.drawAccentPending = false
        this.onDrawAccent?.(this.weaponId)
      }
    }
    if (this.switchRemaining === 0) this.view.lowered = 0
    this.view.reload = this.reloadRemaining > 0 ? 1 - this.reloadRemaining / this.stats.reloadTime : 0
    this.view.slide = this.slideAmount
    // Ein schnell, aus noch schneller (Waffe weg = sofort wieder Hüftsicht)
    const aimStep = this.stats.aimSpeed * (this.isAiming ? 1 : 1.6) * deltaSeconds
    this.aimAmount += Math.min(aimStep, Math.max(-aimStep, (this.isAiming ? 1 : 0) - this.aimAmount))
    this.view.aim = this.aimAmount
    // Im Zielfernrohr zeigt das Linsenbild statt der Waffe (Overlay in main.ts)
    this.view.group.visible = this.scopeAmount < 0.5
    this.view.update(deltaSeconds)

    if (this.reloadRemaining > 0) {
      this.reloadRemaining = Math.max(0, this.reloadRemaining - deltaSeconds)
      if (this.reloadRemaining === 0) {
        this.ammo = this.stats.magazine
        this.onReloadDone?.()
      }
    }
    if (this.shotQueued && this.cooldownRemaining <= 0) {
      this.shotQueued = false
      this.tryShoot()
    }
    while (autoFire && this.triggerHeld && this.cooldownRemaining <= 0 && this.tryShoot()) {
      // mehrere Schüsse in einem Bild bei niedriger Bildrate
    }

    for (let i = this.impactMarkers.length - 1; i >= 0; i--) {
      const marker = this.impactMarkers[i]
      marker.remainingLifetime -= deltaSeconds
      if (marker.remainingLifetime <= 0) {
        this.scene.remove(marker.mesh)
        this.impactMarkers.splice(i, 1)
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tracer = this.tracers[i]
      tracer.remainingLifetime -= deltaSeconds
      if (tracer.remainingLifetime <= 0) {
        for (const mesh of tracer.meshes) this.scene.remove(mesh)
        for (const material of tracer.materials) material.dispose()
        this.tracers.splice(i, 1)
        continue
      }
      // Schnell hell, dann weich aus (quadratisch)
      const fade = (tracer.remainingLifetime / tracer.lifetime) ** 2
      tracer.materials.forEach((material, index) => (material.opacity = tracer.peakOpacity[index] * fade))
    }
  }

  // true = Schuss abgegeben
  tryShoot(): boolean {
    if (this.reloadRemaining > 0 || this.switchRemaining > 0) return false
    const melee = isMelee(this.weaponId)
    if (!melee && this.ammo <= 0) {
      this.reload()
      return false
    }
    if (this.cooldownRemaining > 0) return false

    this.cooldownRemaining = Math.max(this.cooldownRemaining, -MAX_FIRE_CATCHUP) + this.stats.fireInterval
    if (!melee) this.ammo -= 1
    this.view.playShootEffect()

    // matrixWorld wird sonst erst beim Rendern aktualisiert - ein Schuss
    // direkt nach einer Mausbewegung zielte noch in die alte Richtung
    this.camera.updateMatrixWorld()

    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera)
    this.raycaster.far = this.stats.range
    this.applySpread()
    this.heat += 1

    // Raycaster ignoriert "visible" nicht - tote Spieler fingen sonst Kugeln ab
    const hits = this.raycaster
      .intersectObjects(this.shootables, false)
      .filter((hit) => hit.object.visible)

    if (melee) {
      // Keine Leuchtspur, keine Einschlag-Markierung. Der Stich trifft auch
      // knapp neben dem Fadenkreuz (Zielhilfe), sonst braucht er perfektes Zielen.
      const target = this.isMeleeTarget(hits[0]) ? hits[0] : this.findMeleeAssistHit()
      if (target) this.applyHit(target, false)
      // Kein Ziel im Moment des Klicks: der Stich bleibt kurz "aktiv" (update)
      else this.meleeWindowRemaining = MELEE_HIT_WINDOW
      this.onSwing?.()
      return true
    }

    const muzzlePosition = this.renderedMuzzle(this.view.getMuzzleWorldPosition(new THREE.Vector3()))
    // Steckt die Mündung in einer Wand/Kiste (man steht dicht davor), schlägt der Schuss dort ein,
    // statt vom Fadenkreuz aus an der Waffe vorbei durch die Wand zu gehen
    const blocker = this.muzzleBlocker(muzzlePosition)
    if (blocker) {
      this.spawnImpactMarker(blocker)
      const start = this.camera.getWorldPosition(new THREE.Vector3())
      this.spawnTracer(start, blocker.point, this.shooterTeam, this.weaponId)
      this.onShot?.(start, blocker.point, true)
      if (this.ammo === 0) this.reload()
      return true
    }
    if (this.stats.pellets > 1) {
      this.firePellets(muzzlePosition)
      if (this.ammo === 0) this.reload()
      return true
    }
    if (hits.length > 0) {
      this.applyHit(hits[0], true)
      this.spawnTracer(muzzlePosition, hits[0].point, this.shooterTeam, this.weaponId)
      this.onShot?.(muzzlePosition, hits[0].point, true)
    } else {
      const missEnd = this.raycaster.ray.origin
        .clone()
        .addScaledVector(this.raycaster.ray.direction, TRACER_MAX_DISTANCE)
      this.spawnTracer(muzzlePosition, missEnd, this.shooterTeam, this.weaponId)
      this.onShot?.(muzzlePosition, missEnd, false)
    }

    if (this.ammo === 0) {
      this.reload()
    }
    return true
  }

  // Die Kamera wird nur beim Zeichnen gekippt (Rutschen, Lehnen), die Waffe kippt mit: der Lauf liegt dann
  // woanders als in der Logik. Strahl und Spur starten dort, wo der Lauf gezeichnet wird.
  private renderedMuzzle(muzzle: THREE.Vector3): THREE.Vector3 {
    const roll = SLIDE_ROLL * this.slideAmount - this.leanAmount * LEAN_ROLL
    if (Math.abs(roll) < 1e-4) return muzzle
    const origin = this.camera.getWorldPosition(new THREE.Vector3())
    const back = this.camera.getWorldDirection(new THREE.Vector3()).negate()
    return muzzle.sub(origin).applyAxisAngle(back, roll).add(origin)
  }

  // Erste Wand/Kiste zwischen Kamera und Mündung (nur Hindernisse, keine Spieler)
  private muzzleBlocker(muzzle: THREE.Vector3): THREE.Intersection | null {
    const origin = this.camera.getWorldPosition(new THREE.Vector3())
    const toMuzzle = muzzle.clone().sub(origin)
    const distance = toMuzzle.length()
    if (distance < 0.05) return null
    const ray = new THREE.Raycaster(origin, toMuzzle.divideScalar(distance), 0, distance)
    const hit = ray.intersectObjects(this.shootables, false).find((h) => h.object.visible && !h.object.userData.damageable)
    return hit ?? null
  }

  // Schrot: jedes Korn ein eigener Strahl im Kegel; Treffer je Gegner werden zu einem
  // Schaden zusammengefasst (eine Meldung je Gegner und Schuss)
  private firePellets(muzzle: THREE.Vector3) {
    const stats = this.stats
    const quaternion = this.camera.getWorldQuaternion(new THREE.Quaternion())
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion)
    const origin = this.raycaster.ray.origin.clone()
    const forward = this.raycaster.ray.direction.clone()
    const cone = stats.pelletSpread * (1 - AIM_SPREAD_REDUCTION * this.aimAmount)
    const targets = new Map<Damageable, { damage: number; hit: number; head: number; point: THREE.Vector3 }>()
    const direction = new THREE.Vector3()
    let anyHit = false
    let firstEnd: THREE.Vector3 | null = null

    for (let i = 0; i < stats.pellets; i++) {
      const angle = Math.random() * Math.PI * 2
      const radius = Math.sqrt(Math.random()) * cone
      direction
        .copy(forward)
        .addScaledVector(right, Math.cos(angle) * radius)
        .addScaledVector(up, Math.sin(angle) * radius)
        .normalize()
      this.raycaster.set(origin, direction)
      this.raycaster.far = stats.range
      const hit = this.raycaster.intersectObjects(this.shootables, false).find((h) => h.object.visible)
      const end = hit ? hit.point.clone() : origin.clone().addScaledVector(direction, TRACER_MAX_DISTANCE)
      firstEnd ??= end
      this.spawnTracer(muzzle, end, this.shooterTeam, this.weaponId)
      if (!hit) continue
      anyHit = true

      const damageable = hit.object.userData.damageable as Damageable | undefined
      const targetTeam = hit.object.userData.team as Team | undefined
      if (damageable && (this.friendlyFire || targetTeam !== this.shooterTeam) && !damageable.invulnerable) {
        const head = hit.object.userData.headshot === true
        const entry = targets.get(damageable) ?? { damage: 0, hit: 0, head: 0, point: hit.point.clone() }
        entry.damage += stats.damage * damageFactor(stats, hit.distance) * (head ? HEADSHOT_MULTIPLIER : 1)
        entry.hit += 1
        if (head) entry.head += 1
        targets.set(damageable, entry)
      } else {
        this.spawnImpactMarker(hit)
      }
    }

    for (const [damageable, entry] of targets) {
      const wasAlive = damageable.isAlive
      damageable.takeDamage(entry.damage, entry.head > 0, { hit: entry.hit, head: entry.head })
      const killed = wasAlive && !damageable.isAlive
      if (killed) this.onKill?.(this.shooterTeam)
      this.onEnemyHit?.(killed, entry.point, entry.damage, entry.head > 0)
    }
    this.onShot?.(muzzle, firstEnd!, anyHit)
  }

  private applyHit(hit: THREE.Intersection, markImpact: boolean) {
    const damageable = hit.object.userData.damageable as Damageable | undefined
    const targetTeam = hit.object.userData.team as Team | undefined

    if (damageable && ((!this.friendlyFire && targetTeam === this.shooterTeam) || damageable.invulnerable)) {
      // Teamkamerad oder Spawn-Schutz: wie ein Wand-Treffer
      if (markImpact) this.spawnImpactMarker(hit)
    } else if (damageable) {
      const headshot = hit.object.userData.headshot === true
      // Schadensabfall nach Entfernung wie beim Server (MP), sonst zeigt die Schadenszahl mehr, als abgezogen wird
      const damage = this.stats.damage * damageFactor(this.stats, hit.distance) * (headshot ? HEADSHOT_MULTIPLIER : 1)
      const wasAlive = damageable.isAlive
      damageable.takeDamage(damage, headshot)
      const killed = wasAlive && !damageable.isAlive
      if (killed) {
        this.onKill?.(this.shooterTeam)
      }
      this.onEnemyHit?.(killed, hit.point, damage, headshot)
    } else if (markImpact) {
      this.spawnImpactMarker(hit)
    }
  }

  reload() {
    if (isMelee(this.weaponId)) return
    if (this.reloadRemaining > 0 || this.switchRemaining > 0 || this.ammo === this.stats.magazine) return
    this.reloadRemaining = this.stats.reloadTime
    this.onReload?.()
  }

  getAmmoState(): AmmoState {
    return {
      weapon: this.weaponId,
      current: this.ammo,
      max: this.stats.magazine,
      reloading: this.reloadRemaining > 0,
      reloadProgress: this.stats.reloadTime > 0 ? 1 - this.reloadRemaining / this.stats.reloadTime : 1,
    }
  }

  // Streuung (rad), die der nächste Schuss hätte - auch fürs Fadenkreuz
  get currentSpread(): number {
    const spread = Math.min(this.stats.maxSpread, Math.max(0, this.heat - PRECISE_SHOTS) * this.stats.spreadPerHeat)
    const hip = (this.stats.hipSpread ?? 0) * (1 - this.aimAmount)
    return spread * (1 - AIM_SPREAD_REDUCTION * this.aimAmount) + hip
  }

  get isMelee(): boolean {
    return isMelee(this.weaponId)
  }

  private updateMeleeWindow(deltaSeconds: number) {
    if (this.meleeWindowRemaining <= 0) return
    this.meleeWindowRemaining -= deltaSeconds
    if (!this.isMelee) {
      this.meleeWindowRemaining = 0
      return
    }
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera)
    this.raycaster.far = this.stats.range
    const center = this.raycaster.intersectObjects(this.shootables, false).find((h) => h.object.visible)
    const target = this.isMeleeTarget(center) ? center : this.findMeleeAssistHit()
    if (target) {
      this.meleeWindowRemaining = 0
      this.applyHit(target, false)
    }
  }

  // Fürs Fadenkreuz: träfe ein Stich jetzt einen Gegner?
  meleeTargetInRange(): boolean {
    if (!this.isMelee) return false
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera)
    this.raycaster.far = this.stats.range
    const hit = this.raycaster.intersectObjects(this.shootables, false).find((h) => h.object.visible)
    return this.isMeleeTarget(hit) || this.findMeleeAssistHit() !== null
  }

  private isMeleeTarget(hit: THREE.Intersection | undefined): hit is THREE.Intersection {
    if (!hit) return false
    const damageable = hit.object.userData.damageable as Damageable | undefined
    return !!damageable && damageable.isAlive && !damageable.invulnerable && (this.friendlyFire || hit.object.userData.team !== this.shooterTeam)
  }

  // Zielhilfe fürs Messer: Strahlen in Ringen um die Blickrichtung, der
  // Gegner mit dem kleinsten Winkel zum Fadenkreuz zählt. Wände dazwischen
  // blocken wie sonst (jeder Strahl nimmt seinen ersten Treffer).
  private findMeleeAssistHit(): THREE.Intersection | null {
    const quaternion = this.camera.getWorldQuaternion(new THREE.Quaternion())
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion)
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quaternion)
    this.raycaster.far = this.stats.range
    for (const radius of MELEE_ASSIST_RINGS) {
      for (let i = 0; i < MELEE_ASSIST_RAYS; i++) {
        const angle = (i / MELEE_ASSIST_RAYS) * Math.PI * 2
        this.raycaster.ray.direction
          .copy(forward)
          .addScaledVector(right, Math.cos(angle) * radius)
          .addScaledVector(up, Math.sin(angle) * radius)
          .normalize()
        const hit = this.raycaster.intersectObjects(this.shootables, false).find((h) => h.object.visible)
        if (this.isMeleeTarget(hit)) return hit
      }
    }
    return null
  }

  // Zufällige Abweichung im Kegel, abhängig von der Hitze
  private applySpread() {
    const spread = this.currentSpread
    if (spread <= 0) return
    const quaternion = this.camera.getWorldQuaternion(new THREE.Quaternion())
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion)
    const angle = Math.random() * Math.PI * 2
    const radius = Math.sqrt(Math.random()) * spread
    this.raycaster.ray.direction
      .addScaledVector(right, Math.cos(angle) * radius)
      .addScaledVector(up, Math.sin(angle) * radius)
      .normalize()
  }

  private spawnImpactMarker(hit: THREE.Intersection) {
    const marker = new THREE.Mesh(this.markerGeometry, this.markerMaterial)
    marker.position.copy(hit.point)

    // Minimal entlang der (Welt-)Normale versetzen, gegen Z-Fighting
    if (hit.face) {
      const worldNormal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
      marker.position.addScaledVector(worldNormal, 0.01)
    }

    this.scene.add(marker)
    this.impactMarkers.push({ mesh: marker, remainingLifetime: IMPACT_MARKER_LIFETIME })
  }

  showRemoteTracer(start: THREE.Vector3, end: THREE.Vector3, team: Team, weapon: WeaponId = 'pistol') {
    this.spawnTracer(start, end, team, weapon)
  }

  private spawnTracer(start: THREE.Vector3, end: THREE.Vector3, team: Team, weapon: WeaponId) {
    const style = TRACER_STYLES[weapon]
    const direction = end.clone().sub(start)
    const length = direction.length()
    if (length < 0.001) return
    direction.normalize()

    // Additiv und ohne Nebel: der Strahl bleibt auch weit weg sichtbar
    const beamMaterial = (color: THREE.ColorRepresentation, opacity: number) =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    const parts: Array<[THREE.CylinderGeometry, THREE.MeshBasicMaterial, number]> = [
      [this.tracerGlowGeometry, beamMaterial(TeamColor[team], style.glow), style.glow],
      [this.tracerCoreGeometry, beamMaterial(0xffffff, 1), 1],
    ]
    const tracer: Tracer = { meshes: [], materials: [], peakOpacity: [], remainingLifetime: style.lifetime, lifetime: style.lifetime }
    for (const [geometry, material, peak] of parts) {
      const mesh = new THREE.Mesh(geometry, material)
      mesh.scale.set(style.width, length, style.width)
      mesh.position.copy(start).addScaledVector(direction, length / 2)
      // Zylinder zeigt entlang +Y -> in Schussrichtung drehen
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction)
      this.scene.add(mesh)
      tracer.meshes.push(mesh)
      tracer.materials.push(material)
      tracer.peakOpacity.push(peak)
    }
    this.tracers.push(tracer)
  }
}
