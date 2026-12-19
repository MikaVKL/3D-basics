// Waffenwerte für Client und Server (Server rechnet den Schaden selbst)

export type CoreWeaponId = 'pistol' | 'rifle' | 'knife' | 'shotgun' | 'sniper' | 'heavyPistol' | 'smg'
// Varianten: eigene Waffen mit eigenem Modell (Low Poly Firearms Bundle) und eigenen Werten; Töne, Animation und Kastenmodell der Figur kommen von der Klasse (`base`)
export type VariantWeaponId =
  | 'p226' | 'p320'
  | 'revolver38' | 'magnum'
  | 'mpx' | 'mp5' | 'mp5sd'
  | 'mk14' | 'mdr' | 'm21'
  | 'srsa1' | 'chassis' | 'sr1mp'
export type WeaponId = CoreWeaponId | VariantWeaponId

export interface WeaponStats {
  label: string
  base: CoreWeaponId // Klasse (Töne, Animation, Kastenmodell); bei Grundwaffen die Waffe selbst
  blurb?: string // Kurzbeschreibung im Auswahlfenster (Varianten)
  damage: number // Körpertreffer; Kopf x HEADSHOT_MULTIPLIER
  fireInterval: number // Sekunden zwischen zwei Schüssen
  automatic: boolean // Dauerfeuer bei gehaltener Taste
  magazine: number // 0 = Nahkampf, keine Munition
  reloadTime: number // Sekunden
  range: number // Meter
  moveSpeed: number // Faktor auf die Laufgeschwindigkeit
  // Streuung (rad) wächst mit der "Hitze" des Dauerfeuers
  spreadPerHeat: number
  maxSpread: number
  // Zielen (rechte Maustaste): Faktor auf das Blickfeld, 1 = kein Zielen (Messer)
  aimZoom: number
  // Zielen: Tempo des Ein-/Ausblendens (1/s; 9 = ~0,11 s, kleiner = träger)
  aimSpeed: number
  // Waffe ziehen (Wechsel): Dauer des Hochkommens in s, nach dem Absenken der alten Waffe (LOWER_TIME)
  drawTime: number
  // Schrot: Anzahl Körner je Schuss (damage gilt je Korn) und Kegelradius (rad)
  pellets: number
  pelletSpread: number
  // Schaden fällt zwischen start und end (Meter) linear auf den Faktor min
  falloff?: { start: number; end: number; min: number }
  // Zielfernrohr: beim Zielen Linsenbild statt Waffenmodell; hipSpread = Streuung (rad) ohne Zielen (auch Pistolen),
  // sie schwindet mit dem Zielen auf 0
  scoped?: boolean
  hipSpread?: number
}

const CORE: Record<CoreWeaponId, Omit<WeaponStats, 'base'>> = {
  pistol: {
    label: 'Pistole',
    damage: 20,
    fireInterval: 0.2,
    automatic: false,
    magazine: 12,
    reloadTime: 1.2,
    range: 100,
    moveSpeed: 1,
    spreadPerHeat: 0,
    maxSpread: 0,
    aimZoom: 0.8,
    aimSpeed: 9,
    drawTime: 0.15,
    pellets: 1,
    pelletSpread: 0,
    hipSpread: 0.012, // Hüftfeuer streut leicht, Zielen macht genau (sonst brächte Zielen nur Zoom)
  },
  rifle: {
    label: 'Sturmgewehr',
    damage: 12,
    fireInterval: 0.1,
    automatic: true,
    magazine: 30,
    reloadTime: 2,
    range: 100,
    moveSpeed: 0.92,
    spreadPerHeat: 0.01, // Nutzerwunsch: man soll teilweise wirklich zielen müssen; Salven bleiben genau, Dauerfeuer streut ab ~15 m
    maxSpread: 0.06,
    aimZoom: 0.65,
    aimSpeed: 8,
    drawTime: 0.2,
    pellets: 1,
    pelletSpread: 0,
  },
  knife: {
    label: 'Messer',
    damage: 50,
    fireInterval: 0.5,
    automatic: true,
    magazine: 0,
    reloadTime: 0,
    range: 2.5,
    moveSpeed: 1.15,
    spreadPerHeat: 0,
    maxSpread: 0,
    aimZoom: 1,
    aimSpeed: 9,
    drawTime: 0.2,
    pellets: 1,
    pelletSpread: 0,
  },
  shotgun: {
    label: 'Shotgun',
    damage: 10, // je Korn, 8 Körner = 80 aus nächster Nähe (Zwei-Schuss-Kill auch mit ein paar Fehlkörnern)
    fireInterval: 0.83,
    automatic: false,
    magazine: 6,
    reloadTime: 2.4,
    range: 30,
    moveSpeed: 0.95,
    spreadPerHeat: 0,
    maxSpread: 0,
    aimZoom: 0.85,
    aimSpeed: 8,
    drawTime: 0.3,
    pellets: 8,
    pelletSpread: 0.055,
    falloff: { start: 7, end: 20, min: 0.2 },
  },
  sniper: {
    label: 'Sniper',
    damage: 70, // Kopf x2 = 140 = Ein-Schuss-Kill
    fireInterval: 1.25,
    automatic: false,
    magazine: 5,
    reloadTime: 3,
    range: 150,
    moveSpeed: 0.85,
    spreadPerHeat: 0,
    maxSpread: 0,
    aimZoom: 0.25,
    aimSpeed: 3,
    drawTime: 0.4,
    pellets: 1,
    pelletSpread: 0,
    scoped: true,
    hipSpread: 0.05,
  },
  heavyPistol: {
    label: 'Schwere Pistole',
    damage: 45, // zwei Treffer + Schild, Kopf x2 = 90
    fireInterval: 0.5,
    automatic: false,
    magazine: 7,
    reloadTime: 1.8,
    range: 100,
    moveSpeed: 0.97,
    spreadPerHeat: 0,
    maxSpread: 0,
    aimZoom: 0.78,
    aimSpeed: 7,
    drawTime: 0.25,
    pellets: 1,
    pelletSpread: 0,
    hipSpread: 0.02,
  },
  smg: {
    label: 'Maschinenpistole',
    damage: 7,
    fireInterval: 1 / 12,
    automatic: true,
    magazine: 25,
    reloadTime: 2,
    range: 50,
    moveSpeed: 1.03,
    spreadPerHeat: 0.018, // streut schneller und stärker als das Sturmgewehr (Nutzerwunsch: mehr Bloom)
    maxSpread: 0.1,
    falloff: { start: 8, end: 30, min: 0.45 }, // nur auf kurze Distanz stark
    aimZoom: 0.85,
    aimSpeed: 10,
    drawTime: 0.15,
    pellets: 1,
    pelletSpread: 0,
  },
}

function variant(base: CoreWeaponId, label: string, blurb: string, overrides: Partial<WeaponStats>): WeaponStats {
  return { ...CORE[base], base, label, blurb, ...overrides }
}

export const WEAPONS: Record<WeaponId, WeaponStats> = {
  pistol: { ...CORE.pistol, base: 'pistol' },
  rifle: { ...CORE.rifle, base: 'rifle' },
  knife: { ...CORE.knife, base: 'knife' },
  shotgun: { ...CORE.shotgun, base: 'shotgun' },
  sniper: { ...CORE.sniper, base: 'sniper' },
  heavyPistol: { ...CORE.heavyPistol, base: 'heavyPistol' },
  smg: { ...CORE.smg, base: 'smg' },
  // Pistolen
  p226: variant('pistol', 'P226', 'Präzise: mehr Schaden, ruhigere Feuerrate', {
    damage: 24, fireInterval: 0.25, reloadTime: 1.3, hipSpread: 0.01,
  }),
  p320: variant('pistol', 'P320', 'Schnell: viele Schuss, wenig Schaden', {
    damage: 16, fireInterval: 0.16, magazine: 17, reloadTime: 1.3, hipSpread: 0.016,
  }),
  // Schwere Pistolen
  revolver38: variant('heavyPistol', 'Revolver .38', 'Handlich: drei Treffer, genau und beweglich', {
    damage: 42, fireInterval: 0.48, magazine: 6, reloadTime: 2.3, moveSpeed: 1, hipSpread: 0.008,
  }),
  magnum: variant('heavyPistol', 'Magnum', 'Zwei Treffer oder ein Kopfschuss, träge', {
    damage: 63, fireInterval: 0.85, magazine: 5, reloadTime: 2.6, moveSpeed: 0.92, hipSpread: 0.035, drawTime: 0.3,
  }),
  // Maschinenpistolen
  mpx: variant('smg', 'MPX', 'Hohe Feuerrate, streut stark', {
    damage: 6, fireInterval: 1 / 15, magazine: 30, reloadTime: 2.1, spreadPerHeat: 0.02, maxSpread: 0.11, moveSpeed: 1.02,
  }),
  mp5: variant('smg', 'MP5', 'Mehr Schaden je Schuss, größeres Magazin', {
    damage: 8, fireInterval: 1 / 11, magazine: 30, spreadPerHeat: 0.016, maxSpread: 0.09,
  }),
  mp5sd: variant('smg', 'MP5SD', 'Schalldämpfer: kaum Streuung, schwache Spur', {
    fireInterval: 0.1, magazine: 30, reloadTime: 2.2, spreadPerHeat: 0.011, maxSpread: 0.06, moveSpeed: 1, falloff: { start: 6, end: 28, min: 0.4 },
  }),
  // Sturmgewehre und Selbstlader
  mdr: variant('rifle', 'MDR', 'Stabil: weniger Streuung, etwas langsamer', {
    damage: 13, fireInterval: 0.11, spreadPerHeat: 0.008, maxSpread: 0.05, moveSpeed: 0.9,
  }),
  mk14: variant('rifle', 'MK14', 'Selbstlader: vier Treffer, weit', {
    damage: 36, fireInterval: 0.38, automatic: false, magazine: 12, reloadTime: 2.4, range: 120, moveSpeed: 0.9,
    spreadPerHeat: 0, maxSpread: 0, hipSpread: 0.03, aimZoom: 0.5, aimSpeed: 6, drawTime: 0.3,
  }),
  m21: variant('rifle', 'M21 EBR', 'Selbstlader: schnell nacheinander, mittlere Reichweite', {
    damage: 28, fireInterval: 0.24, automatic: false, magazine: 20, reloadTime: 2.4, range: 120, moveSpeed: 0.92,
    spreadPerHeat: 0, maxSpread: 0, hipSpread: 0.022, aimZoom: 0.55, aimSpeed: 6, drawTime: 0.3,
  }),
  // Scharfschützengewehre
  srsa1: variant('sniper', 'SRSA1', 'Schnell repetiert, nur vier Schuss, schwer', {
    damage: 75, fireInterval: 1.1, magazine: 4, reloadTime: 3.3, moveSpeed: 0.8, hipSpread: 0.07, aimZoom: 0.22, aimSpeed: 2.6, drawTime: 0.5,
  }),
  chassis: variant('sniper', 'Precision Rifle', 'Selbstlader: kein Ein-Schuss-Kill, großes Magazin', {
    damage: 55, fireInterval: 0.8, magazine: 8, reloadTime: 3, moveSpeed: 0.86, aimZoom: 0.3, aimSpeed: 3.2,
  }),
  sr1mp: variant('sniper', 'SR1MP', 'Ein Schuss, ein Kill: auch am Körper', {
    damage: 125, fireInterval: 2, magazine: 4, reloadTime: 3.5, range: 180, moveSpeed: 0.78, hipSpread: 0.07, aimZoom: 0.2, aimSpeed: 2.4, drawTime: 0.5,
  }),
}

// Reihenfolge = Tasten 1, 2, ...
// Auswahl vor dem Beitritt: eine Primary- und eine Secondary-Waffe, das Messer ist immer dabei.
// Tasten wie bisher: 1 = Secondary (Pistole), 2 = Primary (Sturmgewehr), 3 = Messer.
export interface Loadout {
  primary: WeaponId
  secondary: WeaponId
}
export const PRIMARY_WEAPONS: WeaponId[] = ['rifle', 'mdr', 'mk14', 'm21', 'shotgun', 'sniper', 'srsa1', 'chassis', 'sr1mp']
export const SECONDARY_WEAPONS: WeaponId[] = ['pistol', 'p226', 'p320', 'heavyPistol', 'revolver38', 'magnum', 'smg', 'mpx', 'mp5', 'mp5sd']
export const DEFAULT_LOADOUT: Loadout = { primary: 'rifle', secondary: 'pistol' }
// Waffe nach dem Spawn: die Secondary (bisher immer die Pistole)
export const DEFAULT_WEAPON: WeaponId = DEFAULT_LOADOUT.secondary

export function isLoadout(value: unknown): value is Loadout {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return PRIMARY_WEAPONS.includes(v.primary as WeaponId) && SECONDARY_WEAPONS.includes(v.secondary as WeaponId)
}

export function loadoutSlots(loadout: Loadout): WeaponId[] {
  return [loadout.secondary, loadout.primary, 'knife']
}

export const ALL_WEAPONS = Object.keys(WEAPONS) as WeaponId[]
export const LOWER_TIME = 0.15 // Sekunden: alte Waffe sinkt
// Gesamtdauer eines Wechsels auf diese Waffe
export function switchTime(id: WeaponId): number {
  return LOWER_TIME + WEAPONS[id].drawTime
}

export function isMelee(id: WeaponId): boolean {
  return WEAPONS[id].magazine === 0
}

export function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === 'string' && Object.hasOwn(WEAPONS, value)
}

// Schadensfaktor nach Entfernung (Schrot verliert auf Distanz stark)
export function damageFactor(weapon: WeaponStats, distance: number): number {
  const falloff = weapon.falloff
  if (!falloff || distance <= falloff.start) return 1
  if (distance >= falloff.end) return falloff.min
  const t = (distance - falloff.start) / (falloff.end - falloff.start)
  return 1 - t * (1 - falloff.min)
}
