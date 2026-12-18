import * as THREE from 'three'
import { EYE_HEIGHT, CROUCH_EYE_HEIGHT } from './player'
import type { PlayerNetworkState } from './shared/protocol'
import { Palette } from './palette'
import { TeamColor, type Team } from './team'
import { DEFAULT_WEAPON, type WeaponId } from './shared/weapons'
import { instantiateCharacter, loadCharacter, RIG, type CharacterTemplate } from './characterModel'
import type { SkinId } from './shared/skins'
import { instantiateWeaponSkin, loadWeaponSkin } from './weaponSkinModels'
import { WEAPON_SKINS, type WeaponSkinChoice, type WeaponSkinId } from './shared/weaponSkins'

// Spieler-Figur im Low-Poly-Stil, gesteuert nur über applyState(). Optik
// und Trefferfläche sind getrennt: "mesh" (Körper-Kapsel) und "headMesh"
// (Kopf-Box) sind unsichtbar, auf sie zielt die Waffe; "root" ist die
// sichtbare Figur. Blickrichtung ist -z (wie die Kamera bei yaw 0).

const HITBOX_RADIUS = 0.35
// Körper bis zum Hals, darüber die Kopf-Box (Oberkante 1.9 wie früher die Kapsel)
const BODY_HEIGHT = 1.45
const HEAD_HITBOX_SIZE = 0.45
const HEAD_CENTER_Y = BODY_HEIGHT + HEAD_HITBOX_SIZE / 2
const CROUCH_DROP = 0.55 // so weit sinkt der Oberkörper im Ducken
const HIT_FLASH_DURATION = 0.08
// Leichtes Eigenleuchten in Teamfarbe: auch im Schatten (von hinten) erkennbar
const TEAM_GLOW = 0.35
// Schwarze Rüstung mit schwachem Farbschimmer: sonst verschwindet sie vor dunklem Hintergrund
const ARMOR_GLOW = 0.22
const STRIDE = 1.1 // Meter pro halbem Beinschwung
const MAX_LEG_SWING = 0.6 // rad
// Rutsch-Pose: Beine nach vorn gestreckt, Oberkörper zurückgelehnt
const SLIDE_POSE_SPEED = 10 // Übergang pro Sekunde
const SLIDE_HIP_HEIGHT = 0.3
const SLIDE_LEG_ANGLE = 1.3 // rad
const SLIDE_LEAN = 0.3 // rad
// Lehnen: Oberkörper kippt um die Hüfte und rückt dazu seitlich, sodass der Kopf etwa so weit
// zur Seite kommt wie die Kamera des Spielers (LEAN_DISTANCE in player.ts)
const LEAN_TILT = 0.35 // rad bei vollem Lehnen
const LEAN_SHIFT = 0.19 // m
const LEAN_POSE_SPEED = 10 // Übergang pro Sekunde
const HIP_HEIGHT = 0.9
// Figuren-Modell: Ducken staucht es (Kopf sinkt wie die Trefferfläche), Rutschen kippt es nach hinten
const MODEL_CROUCH_SQUASH = 0.3
const MODEL_SLIDE_SQUASH = 0.25
const MODEL_SLIDE_TILT = 0.6 // rad
const MODEL_TEAM_BODY_GLOW = 0.12
// Länge von der Schulter bis zur Hand beim Bananen-Typ (m)
const BANANA_HAND_REACH = 0.6
// Punkt der Waffenkästen (Avatar-Koordinaten), der in der Hand liegt
const WEAPON_GRIP = new THREE.Vector3(0.18, 1.25, -0.45)
const BANANA_YAW = Math.PI / 2 // das Modell blickt nach +x, die Figur nach -z
// Laufanimationen nach Tempo (m/s): ab RUN_FULL_SPEED nur noch Laufen, darunter wird zum Stehen übergeblendet
const RUN_FULL_SPEED = 2.5
const RUN_REFERENCE_SPEED = 5 // m/s, bei dem die Animation in Originalgeschwindigkeit läuft
const MOVE_SMOOTHING = 10 // 1/s

function box(width: number, height: number, depth: number, material: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material)
}

// Glied, das an einem Gelenk (pivot) hängt und darum schwingt
function limb(width: number, length: number, depth: number, material: THREE.Material): THREE.Group {
  const pivot = new THREE.Group()
  const part = box(width, length, depth, material)
  part.position.y = -length / 2
  pivot.add(part)
  return pivot
}

export class PlayerAvatar {
  readonly root = new THREE.Group()
  // Unsichtbare Trefferflächen (userData: team, damageable; Kopf: headshot)
  readonly mesh: THREE.Mesh
  readonly headMesh: THREE.Mesh
  private readonly upperBody = new THREE.Group()
  private readonly leftLeg: THREE.Group
  private readonly rightLeg: THREE.Group
  private readonly teamMaterial = new THREE.MeshStandardMaterial({ roughness: 0.6 })
  private readonly teamDarkMaterial = new THREE.MeshStandardMaterial({ roughness: 0.7 })
  // Leuchtteile in Teamfarbe (Weste, Visier, Waffenkante)
  private readonly armorMaterial = new THREE.MeshStandardMaterial({ color: 0x07090c, roughness: 0.45, metalness: 0.3 })
  private readonly neonMaterial = new THREE.MeshStandardMaterial({ emissiveIntensity: 1.6 })
  private readonly materials: THREE.MeshStandardMaterial[]
  team: Team
  // Gehaltene Waffe, je eine Gruppe (nur die aktive sichtbar)
  private readonly weaponModels: Record<WeaponId, THREE.Group>
  heldWeapon: WeaponId = DEFAULT_WEAPON
  // Laufende der Waffenmodelle (Strahlen und Mündungsfeuer anderer starten hier, nicht an der Ego-Waffe des Schützen)
  private readonly muzzles = {} as Record<WeaponId, THREE.Object3D>
  private hitFlashRemaining = 0
  private walkPhase = 0
  private walkSwing = 0
  // 0..1: Ducken folgt der gesendeten Augenhöhe, Rutschen wird geglättet
  private crouchAmount = 0
  private slideAmount = 0
  private slideTarget = 0
  private leanTarget = 0
  private leanAmount = 0
  private readonly lastPosition = new THREE.Vector3()
  private hasLastPosition = false
  // Optionales Figuren-Modell (glTF): ersetzt die Boxenfigur, sobald es geladen ist
  readonly characterReady: Promise<void>
  readonly skin: SkinId
  // Starre Modelle (ohne Skelett): Wippen im Code
  private staticModel: THREE.Object3D | null = null
  private rig: { root: THREE.Bone; legL: THREE.Bone; legR: THREE.Bone; armL: THREE.Bone; armR: THREE.Bone } | null = null
  private bobPhase = 0
  private stridePhase = 0
  // Punkt der Figur, an dem die Waffe gehalten wird (Handgelenk bzw. Armspitze); null = fester Platz vor dem Körper
  private handTarget: THREE.Object3D | null = null
  private readonly handPosition = new THREE.Vector3()
  private disposed = false
  private modelPivot: THREE.Group | null = null
  private mixer: THREE.AnimationMixer | null = null
  private animations: { idle: THREE.AnimationAction; forward: THREE.AnimationAction; back: THREE.AnimationAction; left: THREE.AnimationAction; right: THREE.AnimationAction } | null = null
  private characterMaterials: { team: THREE.MeshStandardMaterial; body: THREE.MeshStandardMaterial } | null = null
  // Weg seit dem letzten update() (Welt) und geglättete Geschwindigkeit in Blickrichtung/zur Seite
  private readonly pendingMove = new THREE.Vector2()
  private speedForward = 0
  private speedRight = 0

  constructor(team: Team, options: { character?: boolean; skin?: SkinId } = {}) {
    const headMaterial = new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.8 })
    // Rüstung: fast schwarz, dunkler als Wand und Boden (sonst verschwimmt die Silhouette)
    const armorMaterial = this.armorMaterial
    const gunMaterial = new THREE.MeshStandardMaterial({ color: Palette.weaponBody, roughness: 0.5 })
    this.materials = [this.teamMaterial, this.teamDarkMaterial, headMaterial, gunMaterial, this.neonMaterial, armorMaterial]
    const glow = this.neonMaterial

    const hitboxMaterial = new THREE.MeshBasicMaterial({ visible: false })
    this.mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(HITBOX_RADIUS, BODY_HEIGHT - 2 * HITBOX_RADIUS, 4, 8),
      hitboxMaterial
    )
    this.mesh.position.y = BODY_HEIGHT / 2
    this.root.add(this.mesh)
    this.headMesh = new THREE.Mesh(
      new THREE.BoxGeometry(HEAD_HITBOX_SIZE, HEAD_HITBOX_SIZE, HEAD_HITBOX_SIZE),
      hitboxMaterial
    )
    this.headMesh.position.y = HEAD_CENTER_Y
    this.headMesh.userData.headshot = true
    this.upperBody.add(this.headMesh)

    this.leftLeg = limb(0.22, 0.8, 0.26, this.teamDarkMaterial)
    this.rightLeg = limb(0.22, 0.8, 0.26, this.teamDarkMaterial)
    this.leftLeg.position.set(-0.14, 0.8, 0)
    this.rightLeg.position.set(0.14, 0.8, 0)
    this.root.add(this.leftLeg, this.rightLeg)

    const torso = box(0.6, 0.65, 0.36, this.teamMaterial)
    torso.position.y = 1.125
    const head = box(0.42, 0.42, 0.42, headMaterial)
    head.position.y = 1.67
    const leftArm = limb(0.15, 0.55, 0.17, this.teamMaterial)
    const rightArm = limb(0.15, 0.55, 0.17, this.teamMaterial)
    leftArm.position.set(-0.38, 1.4, 0)
    rightArm.position.set(0.38, 1.4, 0)
    // Waffe rechts: rechte Hand am Griff, linke greift quer an den Lauf
    leftArm.rotation.set(1.25, 0, 0.76)
    rightArm.rotation.set(1.25, 0, -0.37)
    this.upperBody.add(torso, head, leftArm, rightArm)
    const add = (material: THREE.Material, size: [number, number, number], position: [number, number, number], parent: THREE.Object3D = this.upperBody) => {
      const mesh = box(...size, material)
      mesh.position.set(...position)
      parent.add(mesh)
      return mesh
    }
    // Lasertag-Look: dunkle Weste mit Diagonalgurt, Helm mit Visier in Teamfarbe,
    // Leuchtgürtel und Ringe an Armen/Beinen (reine Optik, Trefferflächen bleiben)
    add(armorMaterial, [0.64, 0.5, 0.4], [0, 1.15, 0])
    for (const z of [-0.21, 0.21]) {
      const strap = add(this.neonMaterial, [0.09, 0.5, 0.04], [0, 1.15, z])
      strap.rotation.z = 0.6
    }
    add(this.neonMaterial, [0.62, 0.06, 0.38], [0, 0.88, 0])
    // Schulterkante und Helmrand: Umriss vor dunklem Hintergrund
    add(this.neonMaterial, [0.68, 0.07, 0.44], [0, 1.4, 0])
    for (const x of [-0.33, 0.33]) add(this.neonMaterial, [0.05, 0.5, 0.44], [x, 1.15, 0])
    add(this.neonMaterial, [0.52, 0.06, 0.52], [0, 1.65, 0])
    for (const arm of [leftArm, rightArm]) add(this.neonMaterial, [0.17, 0.05, 0.19], [0, -0.42, 0], arm)
    for (const leg of [this.leftLeg, this.rightLeg]) add(this.neonMaterial, [0.24, 0.05, 0.28], [0, -0.6, 0], leg)
    add(armorMaterial, [0.48, 0.28, 0.48], [0, 1.78, 0])
    add(this.neonMaterial, [0.38, 0.12, 0.04], [0, 1.68, -0.245])
    add(this.neonMaterial, [0.03, 0.22, 0.03], [0.15, 2.05, 0.15])
    this.root.add(this.upperBody)

    const bladeMaterial = new THREE.MeshStandardMaterial({ color: 0xc9d2dc, roughness: 0.35, metalness: 0.2 })
    this.materials.push(bladeMaterial)
    const model = (parts: [THREE.Material, [number, number, number], [number, number, number]][]) => {
      const group = new THREE.Group()
      for (const [material, size, position] of parts) {
        const mesh = box(...size, material)
        mesh.position.set(...position)
        group.add(mesh)
      }
      this.upperBody.add(group)
      return group
    }
    this.weaponModels = {
      pistol: model([
        [gunMaterial, [0.09, 0.13, 0.3], [0.18, 1.3, -0.55]],
        [glow, [0.1, 0.03, 0.12], [0.18, 1.37, -0.52]],
      ]),
      rifle: model([
        [gunMaterial, [0.1, 0.14, 0.75], [0.18, 1.28, -0.55]],
        [gunMaterial, [0.07, 0.18, 0.09], [0.18, 1.15, -0.62]],
        [glow, [0.11, 0.03, 0.5], [0.18, 1.36, -0.6]],
      ]),
      shotgun: model([
        [gunMaterial, [0.1, 0.12, 0.85], [0.18, 1.29, -0.6]],
        [gunMaterial, [0.07, 0.07, 0.4], [0.18, 1.2, -0.7]],
        [glow, [0.11, 0.03, 0.4], [0.18, 1.37, -0.65]],
      ]),
      sniper: model([
        [gunMaterial, [0.09, 0.12, 0.95], [0.18, 1.29, -0.65]],
        [gunMaterial, [0.06, 0.06, 0.3], [0.18, 1.4, -0.55]],
        [glow, [0.1, 0.03, 0.4], [0.18, 1.35, -0.75]],
      ]),
      heavyPistol: model([
        [gunMaterial, [0.1, 0.14, 0.36], [0.18, 1.3, -0.57]],
        [glow, [0.11, 0.03, 0.14], [0.18, 1.38, -0.54]],
      ]),
      smg: model([
        [gunMaterial, [0.09, 0.12, 0.5], [0.18, 1.29, -0.55]],
        [gunMaterial, [0.05, 0.2, 0.06], [0.18, 1.14, -0.55]],
        [glow, [0.1, 0.03, 0.3], [0.18, 1.36, -0.58]],
      ]),
      knife: model([
        [gunMaterial, [0.06, 0.07, 0.14], [0.18, 1.28, -0.48]],
        [bladeMaterial, [0.03, 0.09, 0.3], [0.18, 1.28, -0.7]],
      ]),
    }
    // Vorderkante = Mitte der Hauptbox minus halbe Länge (siehe oben), Höhe der Laufachse
    const BARREL_TIPS: Record<Exclude<WeaponId, 'knife'>, [number, number]> = {
      pistol: [1.3, -0.7],
      rifle: [1.28, -0.925],
      shotgun: [1.29, -1.025],
      sniper: [1.29, -1.125],
      heavyPistol: [1.3, -0.75],
      smg: [1.29, -0.8],
    }
    for (const [id, [y, z]] of Object.entries(BARREL_TIPS) as Array<[Exclude<WeaponId, 'knife'>, [number, number]]>) {
      const muzzle = new THREE.Object3D()
      muzzle.position.set(0.18, y, z)
      this.weaponModels[id].add(muzzle)
      this.muzzles[id] = muzzle
    }
    this.setWeapon(DEFAULT_WEAPON)

    this.team = team
    this.setTeam(team)
    this.skin = options.skin ?? (options.character ? 'worker' : 'box')
    this.characterReady = this.skin !== 'box'
      ? loadCharacter(this.skin).then(
          (template) => {
            if (!this.disposed) this.useCharacter(template)
          },
          (error) => console.warn('Figuren-Modell nicht geladen, Boxenfigur bleibt:', error)
        )
      : Promise.resolve()
  }

  get hasCharacterModel(): boolean {
    return this.modelPivot !== null
  }

  // Boxenfigur ausblenden (Trefferflächen und Waffenmodelle bleiben) und das Modell einsetzen
  private useCharacter(template: CharacterTemplate) {
    for (const leg of [this.leftLeg, this.rightLeg]) leg.visible = false
    const keep = new Set<THREE.Object3D>([this.headMesh, ...Object.values(this.weaponModels)])
    for (const child of this.upperBody.children) if (!keep.has(child)) child.visible = false

    const model = instantiateCharacter(template)
    model.rotation.y = this.skin === 'banana' ? BANANA_YAW : Math.PI // Worker blickt nach +z, die Figur nach -z
    const pivot = new THREE.Group()
    pivot.add(model)
    this.root.add(pivot)
    this.modelPivot = pivot

    if (template.isStatic) {
      // Eigene Materialien (Blinken, Schutz, Teamschimmer); Teamfarbe zusätzlich als Ring am Boden
      const materials: THREE.MeshStandardMaterial[] = []
      model.traverse((object) => {
        const mesh = object as THREE.Mesh
        if (mesh.isMesh) materials.push(mesh.material as THREE.MeshStandardMaterial)
      })
      const body = materials[0]
      this.characterMaterials = { team: this.neonMaterial, body }
      for (const material of materials) this.materials.push(material)
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 20), this.neonMaterial)
      ring.position.y = 0.03
      this.root.add(ring)
      this.staticModel = model
      if (template.rigged) {
        const bone = (name: string) => model.getObjectByName(name) as THREE.Bone
        this.rig = { root: bone(RIG.root), legL: bone(RIG.legL), legR: bone(RIG.legR), armL: bone(RIG.armL), armR: bone(RIG.armR) }
        // Arme: erst um y nach vorn, dann um z anheben
        this.rig.armL.rotation.order = 'ZYX'
        this.rig.armR.rotation.order = 'ZYX'
        // Rechte Hand der Figur (+x im Avatar) = Arm bei +z im Modell; Hand = Spitze des Arms
        const hand = new THREE.Object3D()
        hand.position.set(0, 0, BANANA_HAND_REACH)
        this.rig.armL.add(hand)
        this.handTarget = hand
        this.poseRig(0, 0)
      }
      this.setTeam(this.team)
      this.applyPose()
      return
    }

    const team = new THREE.MeshStandardMaterial({ roughness: 0.6 })
    const body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })
    model.traverse((object) => {
      const mesh = object as THREE.SkinnedMesh
      if (!mesh.isSkinnedMesh) return
      mesh.material = mesh.name === 'CharacterTeam' ? team : body
    })
    this.characterMaterials = { team, body }
    this.materials.push(team, body)

    this.mixer = new THREE.AnimationMixer(model)
    const action = (name: string) => {
      const clip = template.clips.get(name)
      if (!clip) throw new Error(`Animation ${name} fehlt im Modell`)
      const a = this.mixer!.clipAction(clip)
      a.play()
      a.setEffectiveWeight(0)
      return a
    }
    this.animations = {
      idle: action('Idle_Gun_Pointing'),
      forward: action('Run_Shoot'),
      back: action('Run_Back'),
      left: action('Run_Left'),
      right: action('Run_Right'),
    }
    this.animations.idle.setEffectiveWeight(1)
    this.handTarget = model.getObjectByName('WristR') ?? model.getObjectByName('Wrist.R') ?? null
    this.setTeam(this.team)
    this.applyPose()
  }

  setTeam(team: Team) {
    this.team = team
    this.teamMaterial.color.set(TeamColor[team])
    this.teamDarkMaterial.color.set(TeamColor[team]).multiplyScalar(0.55)
    this.neonMaterial.color.set(TeamColor[team]).lerp(new THREE.Color(0xffffff), 0.35)
    this.neonMaterial.emissive.set(TeamColor[team])
    this.armorMaterial.emissive.set(TeamColor[team]).multiplyScalar(ARMOR_GLOW)
    if (this.characterMaterials) {
      this.characterMaterials.team.color.set(TeamColor[team])
      this.characterMaterials.body.emissive.set(TeamColor[team]).multiplyScalar(MODEL_TEAM_BODY_GLOW)
    }
    this.resetGlow()
    // weapon.ts liest das Team am Mesh (Friendly-Fire)
    this.mesh.userData.team = team
    this.headMesh.userData.team = team
  }

  // Waffen-Skins anderer Spieler: Kastenteile weg, Modell an derselben Stelle (Mündung bleibt)
  private appliedWeaponSkins: Partial<Record<WeaponId, WeaponSkinId>> = {}
  private skinGroups: Partial<Record<WeaponId, THREE.Group>> = {}

  setWeaponSkins(choice: WeaponSkinChoice) {
    for (const weapon of Object.keys(this.weaponModels) as WeaponId[]) {
      const skin = choice[weapon]
      if (this.appliedWeaponSkins[weapon] === skin) continue
      this.appliedWeaponSkins[weapon] = skin
      const holder = this.weaponModels[weapon]
      this.skinGroups[weapon]?.removeFromParent()
      delete this.skinGroups[weapon]
      const main = holder.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh)
      if (!skin || !main || WEAPON_SKINS[skin].weapon !== weapon) {
        for (const child of holder.children) if (child instanceof THREE.Mesh) child.visible = true
        continue
      }
      void loadWeaponSkin(skin).then((template) => {
        if (this.disposed || this.appliedWeaponSkins[weapon] !== skin) return
        const depth = (main.geometry as THREE.BoxGeometry).parameters.depth
        const height = (main.geometry as THREE.BoxGeometry).parameters.height
        const scale = depth / template.length
        const group = instantiateWeaponSkin(template)
        group.scale.setScalar(scale)
        // Oberkante der Hauptbox, Mündung = vordere Kante
        group.position.set(main.position.x, main.position.y + height / 2, main.position.z - depth / 2)
        holder.add(group)
        for (const child of holder.children) if (child instanceof THREE.Mesh) child.visible = false
        group.traverse((o) => {
          const m = o as THREE.Mesh
          if (m.isMesh) this.materials.push(m.material as THREE.MeshStandardMaterial)
        })
        this.skinGroups[weapon] = group
      }, () => {})
    }
  }

  setWeapon(weapon: WeaponId) {
    this.heldWeapon = weapon
    for (const [id, group] of Object.entries(this.weaponModels)) group.visible = id === weapon
  }

  // Laufende der gehaltenen Waffe in Weltkoordinaten (null beim Messer)
  getMuzzleWorldPosition(target: THREE.Vector3): THREE.Vector3 | null {
    const muzzle = this.muzzles[this.heldWeapon]
    if (!muzzle) return null
    this.root.updateMatrixWorld(true)
    return muzzle.getWorldPosition(target)
  }

  // Körpermitte in Weltkoordinaten (z.B. Richtung für den Schadensanzeiger)
  get centerPosition(): THREE.Vector3 {
    return this.mesh.getWorldPosition(new THREE.Vector3())
  }

  // Nur Yaw - sonst kippt die Figur beim Hoch-/Runterschauen
  applyState(state: PlayerNetworkState) {
    if (this.team !== state.team) this.setTeam(state.team)
    if (this.heldWeapon !== state.weapon) this.setWeapon(state.weapon)

    // Tatsächliche Augenhöhe statt Duck-Flag: beim Ducken sinkt die Kamera
    // über ~0,1 s ab - mit dem Flag hüpfte die Figur dabei 0,7 m hoch
    this.root.position.set(state.position.x, state.position.y - state.eyeHeight, state.position.z)
    this.root.rotation.set(0, state.yaw, 0)
    this.crouchAmount = THREE.MathUtils.clamp((EYE_HEIGHT - state.eyeHeight) / (EYE_HEIGHT - CROUCH_EYE_HEIGHT), 0, 1)
    this.slideTarget = state.sliding ? 1 : 0
    this.leanTarget = state.lean ?? 0

    const height = BODY_HEIGHT - CROUCH_DROP * this.crouchAmount
    this.mesh.scale.y = height / BODY_HEIGHT
    this.mesh.position.y = height / 2

    this.animateWalk()
    this.applyPose()

    this.root.visible = state.isAlive
    // Raycaster prüft "visible" am getroffenen Objekt selbst, nicht am Elternteil
    this.mesh.visible = state.isAlive
    this.headMesh.visible = state.isAlive
  }

  // Stehen/Ducken/Rutschen stufenlos gemischt
  private applyPose() {
    const crouch = this.crouchAmount
    const slide = this.slideAmount
    this.upperBody.position.y = -CROUCH_DROP * Math.max(crouch, slide)
    this.upperBody.rotation.x = SLIDE_LEAN * slide
    // Lehnen: um die Hüfte kippen (rechts = im Uhrzeigersinn, also negativer z-Winkel) plus seitlich rücken
    const tilt = -this.leanAmount * LEAN_TILT
    const pivotHeight = HIP_HEIGHT - CROUCH_DROP * crouch
    this.upperBody.rotation.z = tilt
    this.upperBody.position.x = pivotHeight * Math.sin(tilt) + this.leanAmount * LEAN_SHIFT
    this.upperBody.position.y += pivotHeight * (1 - Math.cos(tilt))
    const crouchLegScale = 1 - 0.65 * crouch
    const legScale = THREE.MathUtils.lerp(crouchLegScale, 1, slide)
    const hipHeight = THREE.MathUtils.lerp(0.8 * crouchLegScale, SLIDE_HIP_HEIGHT, slide)
    const swing = this.walkSwing * (1 - 0.5 * crouch)
    for (const [leg, side] of [[this.leftLeg, 1], [this.rightLeg, -1]] as const) {
      leg.scale.y = legScale
      leg.position.y = hipHeight
      leg.rotation.x = THREE.MathUtils.lerp(swing * side, SLIDE_LEG_ANGLE - 0.1 * side, slide)
    }
    this.applyModelPose(crouch, slide)
    this.root.updateMatrixWorld()
  }

  // Modell: Ducken/Rutschen stauchen und kippen, Lehnen wie beim Oberkörper um die Hüfte
  // Selbst gebautes Skelett (Bananen-Typ): Beine schwingen, Arme halten die Waffe vorn, leichtes Atmen im Stand.
  // Modell-Achsen: Blick +x, Arme entlang ±z -> Beine/Arme schwingen um die z-Achse, nach vorn drehen um y.
  private poseRig(run: number, phase: number) {
    const rig = this.rig
    if (!rig) return
    const swing = Math.sin(phase) * 0.75 * run
    rig.legL.rotation.set(0, 0, swing)
    rig.legR.rotation.set(0, 0, -swing)
    // Arme: seitlich -> nach vorn (±90° um y) und etwas hoch (Waffe auf Brusthöhe), beim Laufen leichtes Mitschwingen
    const breathe = Math.sin(this.bobPhase * 0.5) * 0.03 * (1 - run)
    const sway = Math.sin(phase) * 0.08 * run
    rig.armL.rotation.set(0, Math.PI / 2 - 0.15, 0.35 + breathe + sway)
    rig.armR.rotation.set(0, -Math.PI / 2 + 0.15, 0.35 + breathe - sway)
    rig.root.rotation.z = Math.sin(phase) * 0.03 * run
  }

  private applyModelPose(crouch: number, slide: number) {
    const pivot = this.modelPivot
    if (!pivot) return
    const squash = THREE.MathUtils.lerp(1 - MODEL_CROUCH_SQUASH * crouch, 1 - MODEL_SLIDE_SQUASH, slide)
    pivot.scale.y = squash
    const tilt = -this.leanAmount * LEAN_TILT
    const pivotHeight = HIP_HEIGHT * squash
    pivot.rotation.set(MODEL_SLIDE_TILT * slide, 0, tilt)
    pivot.position.x = pivotHeight * Math.sin(tilt) + this.leanAmount * LEAN_SHIFT
    pivot.position.y = pivotHeight * (1 - Math.cos(tilt))
  }

  // Beine schwingen passend zur zurückgelegten Strecke am Boden
  private animateWalk() {
    const position = this.root.position
    const moved = this.hasLastPosition
      ? Math.hypot(position.x - this.lastPosition.x, position.z - this.lastPosition.z)
      : 0
    if (moved <= 2 && this.hasLastPosition) {
      this.pendingMove.x += position.x - this.lastPosition.x
      this.pendingMove.y += position.z - this.lastPosition.z
    }
    this.lastPosition.copy(position)
    this.hasLastPosition = true
    if (moved > 2) return // Teleport/Respawn
    this.walkPhase += (moved / STRIDE) * Math.PI
    // Stillstand: Beine laufen langsam zurück in die Ruheposition
    this.walkSwing = moved > 0.002 ? Math.sin(this.walkPhase) * MAX_LEG_SWING : this.walkSwing * 0.8
  }

  // Spawn-Schutz: halb durchsichtig
  setProtected(isProtected: boolean) {
    for (const material of this.materials) {
      material.transparent = isProtected
      material.opacity = isProtected ? 0.4 : 1
    }
  }

  flash() {
    this.hitFlashRemaining = HIT_FLASH_DURATION
    this.teamMaterial.emissive.set(0xffffff)
    this.teamDarkMaterial.emissive.set(0xffffff)
    if (this.characterMaterials) {
      this.characterMaterials.team.emissive.set(0xffffff)
      this.characterMaterials.body.emissive.set(0xffffff)
    }
  }

  update(deltaSeconds: number) {
    this.updateAnimation(deltaSeconds)
    if (this.slideAmount !== this.slideTarget || this.leanAmount !== this.leanTarget) {
      const step = SLIDE_POSE_SPEED * deltaSeconds
      this.slideAmount += THREE.MathUtils.clamp(this.slideTarget - this.slideAmount, -step, step)
      const leanStep = LEAN_POSE_SPEED * deltaSeconds
      this.leanAmount += THREE.MathUtils.clamp(this.leanTarget - this.leanAmount, -leanStep, leanStep)
      this.applyPose()
    }
    this.followHand()
    if (this.hitFlashRemaining <= 0) return
    this.hitFlashRemaining -= deltaSeconds
    if (this.hitFlashRemaining <= 0) this.resetGlow()
  }

  // Waffe in die Hand: Kasten-Waffen folgen dem Handgelenk (Lage bleibt waagerecht nach vorn, nur der Ort folgt)
  private followHand() {
    if (!this.handTarget) return
    this.root.updateMatrixWorld(true)
    this.handTarget.getWorldPosition(this.handPosition)
    this.upperBody.worldToLocal(this.handPosition)
    this.handPosition.sub(WEAPON_GRIP)
    for (const holder of Object.values(this.weaponModels)) holder.position.copy(this.handPosition)
  }

  // Stehen/Laufen vorwärts, rückwärts und seitlich nach der Bewegung relativ zur Blickrichtung
  private updateAnimation(deltaSeconds: number) {
    const move = this.pendingMove
    const sample = move.clone()
    move.set(0, 0)
    if (this.staticModel && deltaSeconds > 0 && this.root.visible) {
      const speed = Math.hypot(sample.x, sample.y) / deltaSeconds
      this.speedForward += (speed - this.speedForward) * Math.min(1, MOVE_SMOOTHING * deltaSeconds)
      const run = THREE.MathUtils.clamp(this.speedForward / RUN_FULL_SPEED, 0, 1)
      this.bobPhase += deltaSeconds * (4 + 6 * run)
      if (this.rig) {
        // Schrittphase folgt dem Weg (nicht der Zeit), Stand = Atmen
        this.stridePhase += Math.min(speed, 12) * deltaSeconds * 1.6
        this.poseRig(run, this.stridePhase)
        this.staticModel.position.y = Math.abs(Math.sin(this.stridePhase)) * 0.06 * run
        return
      }
      this.staticModel.position.y = Math.abs(Math.sin(this.bobPhase)) * 0.12 * run
      this.staticModel.rotation.z = Math.sin(this.bobPhase) * 0.1 * run
      return
    }
    if (!this.mixer || !this.animations || deltaSeconds <= 0 || !this.root.visible) return
    const yaw = this.root.rotation.y
    const forward = (-Math.sin(yaw) * sample.x - Math.cos(yaw) * sample.y) / deltaSeconds
    const right = (Math.cos(yaw) * sample.x - Math.sin(yaw) * sample.y) / deltaSeconds
    const follow = Math.min(1, MOVE_SMOOTHING * deltaSeconds)
    this.speedForward += (forward - this.speedForward) * follow
    this.speedRight += (right - this.speedRight) * follow
    const speed = Math.hypot(this.speedForward, this.speedRight)
    const run = THREE.MathUtils.clamp(speed / RUN_FULL_SPEED, 0, 1)
    const weights = {
      forward: Math.max(this.speedForward, 0),
      back: Math.max(-this.speedForward, 0),
      right: Math.max(this.speedRight, 0),
      left: Math.max(-this.speedRight, 0),
    }
    const sum = weights.forward + weights.back + weights.right + weights.left
    const timeScale = THREE.MathUtils.clamp(speed / RUN_REFERENCE_SPEED, 0.6, 1.8)
    this.animations.idle.setEffectiveWeight(1 - run)
    for (const key of ['forward', 'back', 'left', 'right'] as const) {
      const action = this.animations[key]
      action.setEffectiveWeight(sum > 0 ? (weights[key] / sum) * run : 0)
      action.setEffectiveTimeScale(timeScale)
    }
    this.mixer.update(deltaSeconds)
  }

  private resetGlow() {
    this.teamMaterial.emissive.set(TeamColor[this.team]).multiplyScalar(TEAM_GLOW)
    this.teamDarkMaterial.emissive.set(TeamColor[this.team]).multiplyScalar(TEAM_GLOW * 0.55)
    if (this.characterMaterials) {
      this.characterMaterials.team.emissive.set(TeamColor[this.team]).multiplyScalar(TEAM_GLOW)
      this.characterMaterials.body.emissive.set(TeamColor[this.team]).multiplyScalar(MODEL_TEAM_BODY_GLOW)
    }
  }

  dispose() {
    this.disposed = true
    this.mixer?.stopAllAction()
    this.root.traverse((object) => {
      // Geometrie des Modells gehört allen Kopien gemeinsam
      if (object instanceof THREE.Mesh && !(object as THREE.SkinnedMesh).isSkinnedMesh && !object.userData.sharedGeometry) object.geometry.dispose()
    })
    for (const material of this.materials) material.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}
