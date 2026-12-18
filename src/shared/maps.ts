// Karten-Daten, die auch der Server braucht (Spawns, Grenzen, Absturz). Aufbau der Geometrie: arena.ts / arenaSkyline.ts

import { ARENA_BOUNDS, SPAWN_POINTS, type SpawnPoint } from './arenaLayout.ts'

export type MapId = 'nexus' | 'skyline'

export const MAP_IDS: MapId[] = ['nexus', 'skyline']

export function isMapId(value: unknown): value is MapId {
  return value === 'nexus' || value === 'skyline'
}

export interface MapLayout {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  spawnPoints: SpawnPoint[]
  // Höchste/tiefste erlaubte Augenhöhe in Zuständen (alles darüber/darunter wird verworfen)
  maxHeight: number
  // Unter dieser Fußhöhe ist man abgestürzt (null = kein Abgrund)
  fallY: number | null
}

// Skyline: Hallenboden auf 12 m, Augenhöhe 1,7 darüber; je 4 Spawns pro Haus (Haus B punktgespiegelt)
export const SKYLINE_FLOOR = 12
export const SKYLINE_FALL_Y = -20
const SKYLINE_HALL_SPAWNS: Array<[number, number]> = [
  [-27.5, -6.5],
  [-27.5, 1.5],
  [-21, -6.5],
  [-17.5, -1],
]
export const SKYLINE_SPAWNS: SpawnPoint[] = [
  ...SKYLINE_HALL_SPAWNS.map(([x, z]) => ({ x, y: SKYLINE_FLOOR + 1.7, z })),
  ...SKYLINE_HALL_SPAWNS.map(([x, z]) => ({ x: -x, y: SKYLINE_FLOOR + 1.7, z: -z })),
]

export const MAP_LAYOUTS: Record<MapId, MapLayout> = {
  nexus: { bounds: ARENA_BOUNDS, spawnPoints: SPAWN_POINTS, maxHeight: 30, fallY: null },
  // Gebäude x ±30, z ±11,7; Masten bis 28 m
  skyline: {
    bounds: { minX: -30, maxX: 30, minZ: -12, maxZ: 12 },
    spawnPoints: SKYLINE_SPAWNS,
    maxHeight: 40,
    fallY: SKYLINE_FALL_Y,
  },
}
