import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'

// Figuren-Modell (glTF) für die Spielerfigur. Wird einmal geladen und je Spieler kopiert.
// Vorerst nur mit Adresszusatz ?figur=worker aktiv, sonst bleibt die Boxenfigur.

export const CHARACTER_URL = `${import.meta.env.BASE_URL}models/worker.glb`

function enabledByAddress(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('figur') === 'worker'
  } catch {
    return false
  }
}

export const characterEnabled = enabledByAddress()

// Materialien dieser Namen bekommen die Teamfarbe (Weste, Helm), der Rest wird zu Vertexfarben
const TEAM_MATERIALS = new Set(['Worker_Vest', 'Worker_Yellow'])

export interface CharacterTemplate {
  scene: THREE.Group
  clips: Map<string, THREE.AnimationClip>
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

let loading: Promise<CharacterTemplate> | null = null

export function loadCharacter(url: string = CHARACTER_URL): Promise<CharacterTemplate> {
  if (!loading) {
    loading = new GLTFLoader().loadAsync(url).then((gltf) => {
      mergeSkinnedParts(gltf.scene)
      const clips = new Map<string, THREE.AnimationClip>()
      for (const clip of gltf.animations) clips.set(clip.name.split('|').pop()!, clip)
      return { scene: gltf.scene, clips }
    })
    loading.catch(() => {
      loading = null // später noch einmal versuchen
    })
  }
  return loading
}

// Kopie mit eigenem Skelett
export function instantiateCharacter(template: CharacterTemplate): THREE.Group {
  return cloneSkinned(template.scene) as THREE.Group
}
