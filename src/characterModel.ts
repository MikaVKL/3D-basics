import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { isSkinId, type SkinId } from './shared/skins'

// Figuren-Modell (glTF) für die Spielerfigur. Wird einmal geladen und je Spieler kopiert.
// Vorerst nur mit Adresszusatz ?figur=worker aktiv, sonst bleibt die Boxenfigur.

const BASE = import.meta.env.BASE_URL
export const SKIN_URLS: Record<Exclude<SkinId, 'box'>, string> = {
  worker: `${BASE}models/worker.glb`,
  banana: `${BASE}models/banana.glb`,
}

// Adresszusatz ?skin=worker|banana (Tests, Vorschau); sonst gilt die gemerkte Wahl (skinChoice.ts)
export function skinFromAddress(): SkinId | null {
  try {
    const value = new URLSearchParams(window.location.search).get('skin') ?? new URLSearchParams(window.location.search).get('figur')
    return isSkinId(value) ? value : null
  } catch {
    return null
  }
}

// Materialien dieser Namen bekommen die Teamfarbe (Weste, Helm), der Rest wird zu Vertexfarben
const TEAM_MATERIALS = new Set(['Worker_Vest', 'Worker_Yellow'])

export interface CharacterTemplate {
  scene: THREE.Group
  clips: Map<string, THREE.AnimationClip>
  // true = starres Modell ohne Skelett (nur Wippen/Kippen im Code)
  isStatic: boolean
  // Starres Modell mit selbst gebautem Skelett (Bananen-Typ): Knochen Hüfte, Beine, Arme
  rigged?: boolean
}

// Aus allen Teil-Meshes (je Material eines) werden zwei: Körper mit Vertexfarben und Teamteile.
// Das spart Zeichenaufrufe (vorher 13 je Figur). Alle Teile teilen Skelett und Bindung.
function mergeSkinnedParts(scene: THREE.Group) {
  const parts: THREE.SkinnedMesh[] = []
  scene.traverse((object) => {
    if ((object as THREE.SkinnedMesh).isSkinnedMesh) parts.push(object as THREE.SkinnedMesh)
  })
  if (parts.length === 0) throw new Error('Figur ohne Skinned Mesh')
  scene.updateMatrixWorld(true)
  const first = parts[0]
  const buckets: Record<'body' | 'team', THREE.BufferGeometry[]> = { body: [], team: [] }
  for (const part of parts) {
    const material = part.material as THREE.MeshStandardMaterial
    const geometry = part.geometry.clone()
    for (const name of Object.keys(geometry.attributes)) {
      if (!['position', 'normal', 'skinIndex', 'skinWeight'].includes(name)) geometry.deleteAttribute(name)
    }
    const count = geometry.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      colors[i * 3] = material.color.r
      colors[i * 3 + 1] = material.color.g
      colors[i * 3 + 2] = material.color.b
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    buckets[TEAM_MATERIALS.has(material.name) ? 'team' : 'body'].push(geometry)
  }
  const merged: THREE.SkinnedMesh[] = []
  for (const [key, geometries] of Object.entries(buckets)) {
    if (geometries.length === 0) continue
    const geometry = mergeGeometries(geometries)
    if (!geometry) throw new Error('Figur: Teile ließen sich nicht verschmelzen')
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: key === 'body' }))
    mesh.name = key === 'body' ? 'CharacterBody' : 'CharacterTeam'
    mesh.frustumCulled = false // Haut verformt über die Begrenzung hinaus
    // Gleiche Lage und Bindung wie das erste Original
    first.parent!.add(mesh)
    mesh.position.copy(first.position)
    mesh.quaternion.copy(first.quaternion)
    mesh.scale.copy(first.scale)
    mesh.updateMatrixWorld(true)
    mesh.bind(first.skeleton, first.bindMatrix)
    merged.push(mesh)
  }
  for (const part of parts) part.removeFromParent()
  return merged
}

const loading = new Map<SkinId, Promise<CharacterTemplate>>()

// Starres Modell: auf Spielerhöhe skalieren, Füße auf y = 0, Mitte auf x/z = 0
const STATIC_MODEL_HEIGHT = 1.8

function prepareStaticModel(gltf: { scene: THREE.Group }): CharacterTemplate {
  const inner = gltf.scene
  const box = new THREE.Box3().setFromObject(inner)
  const size = box.getSize(new THREE.Vector3())
  const scale = STATIC_MODEL_HEIGHT / Math.max(size.y, 1e-6)
  const center = box.getCenter(new THREE.Vector3())
  const wrapper = new THREE.Group()
  inner.position.set(-center.x, -box.min.y, -center.z)
  const scaler = new THREE.Group()
  scaler.add(inner)
  scaler.scale.setScalar(scale)
  wrapper.add(scaler)
  inner.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.isMesh) mesh.userData.sharedGeometry = true
  })
  return { scene: wrapper, clips: new Map(), isStatic: true }
}

// Knochennamen des selbst gebauten Skeletts (Bananen-Typ)
export const RIG = { root: 'RigRoot', legL: 'RigLegL', legR: 'RigLegR', armL: 'RigArmL', armR: 'RigArmR' } as const

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// Das Modell hat kein Skelett: Knochen für Beine und Arme selbst bauen und die Punkte nach Lage zuordnen.
// Lokale Achsen des Modells: Blick +x, Arme entlang ±z, hoch +y (Füße y = 0, Höhe 1,8 m nach prepareStaticModel).
const HIP_Y = 0.5
const SHOULDER_Y = 1.0
const SHOULDER_Z = 0.2
const LEG_Z = 0.09

function rigBanana(template: CharacterTemplate): CharacterTemplate {
  const wrapper = template.scene
  wrapper.updateMatrixWorld(true)
  const geometries: THREE.BufferGeometry[] = []
  let material: THREE.Material | null = null
  wrapper.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    const geometry = mesh.geometry.clone()
    for (const name of Object.keys(geometry.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name)
    }
    geometry.applyMatrix4(mesh.matrixWorld)
    geometries.push(geometry.index ? geometry.toNonIndexed() : geometry)
    material ??= mesh.material as THREE.Material
  })
  const merged = mergeGeometries(geometries)
  if (!merged || !material) throw new Error('Banane: Teile ließen sich nicht verschmelzen')

  const root = new THREE.Bone()
  root.name = RIG.root
  const makeBone = (name: string, x: number, y: number, z: number) => {
    const bone = new THREE.Bone()
    bone.name = name
    bone.position.set(x, y, z)
    root.add(bone)
    return bone
  }
  const legL = makeBone(RIG.legL, 0, HIP_Y, LEG_Z)
  const legR = makeBone(RIG.legR, 0, HIP_Y, -LEG_Z)
  const armL = makeBone(RIG.armL, 0, SHOULDER_Y, SHOULDER_Z)
  const armR = makeBone(RIG.armR, 0, SHOULDER_Y, -SHOULDER_Z)
  const bones = [root, legL, legR, armL, armR]

  const position = merged.getAttribute('position')
  const skinIndex = new Uint16Array(position.count * 4)
  const skinWeight = new Float32Array(position.count * 4)
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i)
    const z = position.getZ(i)
    // Arme: außerhalb des Körpers (|z| > 0,2) auf Schulterhöhe, weich ab 0,17
    const armAmount = smooth(0.17, 0.28, Math.abs(z)) * smooth(0.55, 0.85, y) * (1 - smooth(1.25, 1.5, y))
    // Beine: unterhalb der Hüfte, weich ab 0,55
    const legAmount = 1 - smooth(HIP_Y - 0.08, HIP_Y + 0.05, y)
    const arm = Math.min(1, armAmount)
    const leg = Math.min(1 - arm, legAmount)
    const rest = 1 - arm - leg
    const side = z >= 0 ? 0 : 1
    const set = (slot: number, bone: number, weight: number) => {
      skinIndex[i * 4 + slot] = bone
      skinWeight[i * 4 + slot] = weight
    }
    set(0, 0, rest)
    set(1, 1 + side, leg) // Bein links/rechts
    set(2, 3 + side, arm) // Arm links/rechts
  }
  merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4))
  merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4))
  merged.userData.shared = true

  const mesh = new THREE.SkinnedMesh(merged, material)
  mesh.userData.sharedGeometry = true
  mesh.frustumCulled = false
  const group = new THREE.Group()
  group.add(mesh)
  group.add(root)
  group.updateMatrixWorld(true)
  mesh.bind(new THREE.Skeleton(bones))
  return { scene: group, clips: new Map(), isStatic: true, rigged: true }
}

export function loadCharacter(skin: Exclude<SkinId, 'box'>): Promise<CharacterTemplate> {
  let promise = loading.get(skin)
  if (!promise) {
    const url = SKIN_URLS[skin]
    promise = new GLTFLoader().loadAsync(url).then((gltf) => {
      if (skin === 'banana') return rigBanana(prepareStaticModel(gltf))
      mergeSkinnedParts(gltf.scene)
      const clips = new Map<string, THREE.AnimationClip>()
      for (const clip of gltf.animations) clips.set(clip.name.split('|').pop()!, clip)
      return { scene: gltf.scene, clips, isStatic: false }
    })
    loading.set(skin, promise)
    promise.catch(() => loading.delete(skin)) // später noch einmal versuchen
  }
  return promise
}

// Kopie mit eigenem Skelett (starr: eigene Materialien, Geometrie bleibt geteilt)
export function instantiateCharacter(template: CharacterTemplate): THREE.Group {
  const copy = (template.isStatic && !template.rigged ? template.scene.clone(true) : cloneSkinned(template.scene)) as THREE.Group
  if (!template.isStatic) return copy
  copy.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.isMesh) mesh.material = (mesh.material as THREE.Material).clone()
  })
  return copy
}
