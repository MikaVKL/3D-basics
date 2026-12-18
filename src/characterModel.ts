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

export function loadCharacter(skin: Exclude<SkinId, 'box'>): Promise<CharacterTemplate> {
  let promise = loading.get(skin)
  if (!promise) {
    const url = SKIN_URLS[skin]
    promise = new GLTFLoader().loadAsync(url).then((gltf) => {
      if (skin === 'banana') return prepareStaticModel(gltf)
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
  if (!template.isStatic) return cloneSkinned(template.scene) as THREE.Group
  const copy = template.scene.clone(true)
  copy.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.isMesh) mesh.material = (mesh.material as THREE.Material).clone()
  })
  return copy
}
