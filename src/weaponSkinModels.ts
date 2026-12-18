import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { WeaponSkinId } from './shared/weaponSkins'

// Waffen-Modelle (glTF) für die Waffen-Skins. Einmal laden, auf Spielmaß ausrichten:
// Lauf entlang -z, Mündung bei z = 0, Oberkante bei y = 0, mittig in x; Teile je Material verschmolzen (Zeichenaufrufe).

export const WEAPON_SKIN_URL = (id: WeaponSkinId) => `${import.meta.env.BASE_URL}models/weapons/${id}.glb`

export interface WeaponSkinTemplate {
  // Ausgerichtet, Einheit = Meter des Modells (Länge in z: length)
  group: THREE.Group
  length: number
  height: number
}

const cache = new Map<WeaponSkinId, Promise<WeaponSkinTemplate>>()

// Kürzere Seite des Laufs: dünnes Ende (Lauf, Schlitten) ist die Mündung, das Ende mit Schaft/Griff ist höher
function frontIsPositiveZ(positions: THREE.Vector3[], minZ: number, maxZ: number): boolean {
  const slice = (maxZ - minZ) * 0.12
  const extent = (from: number, to: number) => {
    let lo = Infinity
    let hi = -Infinity
    for (const p of positions) {
      if (p.z >= from && p.z <= to) {
        lo = Math.min(lo, p.y)
        hi = Math.max(hi, p.y)
      }
    }
    return hi - lo
  }
  return extent(maxZ - slice, maxZ) < extent(minZ, minZ + slice)
}

function build(gltf: { scene: THREE.Group }, flipOverride?: boolean): WeaponSkinTemplate {
  const root = gltf.scene
  root.updateMatrixWorld(true)
  // Teile mit Weltlage einsammeln
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>()
  const positions: THREE.Vector3[] = []
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    const geometry = mesh.geometry.clone()
    for (const name of Object.keys(geometry.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name)
    }
    if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2))
    geometry.applyMatrix4(mesh.matrixWorld)
    const list = byMaterial.get(mesh.material as THREE.Material) ?? []
    list.push(geometry.index ? geometry.toNonIndexed() : geometry)
    byMaterial.set(mesh.material as THREE.Material, list)
  })
  const box = new THREE.Box3()
  for (const geometries of byMaterial.values()) for (const g of geometries) { g.computeBoundingBox(); box.union(g.boundingBox!) }
  const size = box.getSize(new THREE.Vector3())
  // Längste waagerechte Achse = Laufrichtung; auf z drehen
  const alongX = size.x > size.z
  const turn = alongX ? -Math.PI / 2 : 0
  const rotate = new THREE.Matrix4().makeRotationY(turn)
  const world = new THREE.Box3()
  const all: THREE.BufferGeometry[] = []
  for (const geometries of byMaterial.values()) for (const g of geometries) { g.applyMatrix4(rotate); all.push(g) }
  for (const g of all) { g.computeBoundingBox(); world.union(g.boundingBox!) }
  for (const g of all) {
    const attr = g.getAttribute('position')
    for (let i = 0; i < attr.count; i += 7) positions.push(new THREE.Vector3().fromBufferAttribute(attr, i))
  }
  const front = flipOverride ?? !frontIsPositiveZ(positions, world.min.z, world.max.z)
  // front = Mündung liegt bei -z? (true: kein Drehen nötig)
  const flip = new THREE.Matrix4().makeRotationY(front ? 0 : Math.PI)
  const finalBox = new THREE.Box3()
  const group = new THREE.Group()
  const shift = new THREE.Matrix4()
  const parts: Array<[THREE.Material, THREE.BufferGeometry]> = []
  for (const [material, geometries] of byMaterial) {
    const merged = mergeGeometries(geometries)
    if (!merged) continue
    merged.applyMatrix4(flip)
    merged.computeBoundingBox()
    finalBox.union(merged.boundingBox!)
    parts.push([material, merged])
  }
  // Mündung (kleinstes z) auf 0, Oberkante auf 0, x mittig
  const cx = (finalBox.min.x + finalBox.max.x) / 2
  shift.makeTranslation(-cx, -finalBox.max.y, -finalBox.min.z)
  for (const [material, geometry] of parts) {
    geometry.applyMatrix4(shift)
    const copy = (material as THREE.MeshStandardMaterial).clone()
    // Dunkle Texturen würden im Dämmerlicht absaufen: leichter Eigenschimmer (wie bei den Kastenwaffen)
    copy.emissive = new THREE.Color(0x1c222c)
    copy.emissiveIntensity = 1
    copy.metalness = Math.min(copy.metalness, 0.2)
    copy.roughness = Math.max(copy.roughness, 0.55)
    const mesh = new THREE.Mesh(geometry, copy)
    mesh.userData.sharedGeometry = true // gehört allen Kopien gemeinsam
    group.add(mesh)
  }
  return { group, length: finalBox.max.z - finalBox.min.z, height: finalBox.max.y - finalBox.min.y }
}

export function loadWeaponSkin(id: WeaponSkinId): Promise<WeaponSkinTemplate> {
  let promise = cache.get(id)
  if (!promise) {
    promise = new GLTFLoader().loadAsync(WEAPON_SKIN_URL(id)).then((gltf) => build(gltf))
    cache.set(id, promise)
    promise.catch(() => cache.delete(id))
  }
  return promise
}

// Eigene Kopie für ein Modell (Geometrie und Texturen geteilt, Material je Kopie)
export function instantiateWeaponSkin(template: WeaponSkinTemplate): THREE.Group {
  const copy = template.group.clone(true)
  copy.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.isMesh) mesh.material = (mesh.material as THREE.Material).clone()
  })
  return copy
}
