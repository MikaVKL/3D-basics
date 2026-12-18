// Waffen-Skins (rein kosmetisch: Werte, Trefferflächen und Streuung bleiben die der Waffe). Auch der Server kennt die IDs.

import type { WeaponId } from './weapons.ts'

export type WeaponSkinId =
  | 'p226' | 'p320'
  | 'revolver38' | 'magnum'
  | 'mpx' | 'mp5' | 'mp5sd'
  | 'mk14' | 'mdr' | 'm21'
  | 'srsa1' | 'chassis' | 'sr1mp'

export interface WeaponSkinInfo {
  weapon: WeaponId
  label: string
}

export const WEAPON_SKINS: Record<WeaponSkinId, WeaponSkinInfo> = {
  p226: { weapon: 'pistol', label: 'P226' },
  p320: { weapon: 'pistol', label: 'P320' },
  revolver38: { weapon: 'heavyPistol', label: 'Revolver .38' },
  magnum: { weapon: 'heavyPistol', label: 'Magnum' },
  mpx: { weapon: 'smg', label: 'MPX' },
  mp5: { weapon: 'smg', label: 'MP5' },
  mp5sd: { weapon: 'smg', label: 'MP5SD' },
  mk14: { weapon: 'rifle', label: 'MK14' },
  mdr: { weapon: 'rifle', label: 'MDR' },
  m21: { weapon: 'rifle', label: 'M21 EBR' },
  srsa1: { weapon: 'sniper', label: 'SRSA1' },
  chassis: { weapon: 'sniper', label: 'Precision Rifle' },
  sr1mp: { weapon: 'sniper', label: 'SR1MP' },
}

export function isWeaponSkinId(value: unknown): value is WeaponSkinId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WEAPON_SKINS, value)
}

export function skinsOfWeapon(weapon: WeaponId): WeaponSkinId[] {
  return (Object.keys(WEAPON_SKINS) as WeaponSkinId[]).filter((id) => WEAPON_SKINS[id].weapon === weapon)
}

// Gewählte Skins je Waffe (fehlt = Standardmodell)
export type WeaponSkinChoice = Partial<Record<WeaponId, WeaponSkinId>>

// Nur gültige Paare Waffe -> Skin übernehmen
export function sanitizeWeaponSkins(raw: unknown): WeaponSkinChoice {
  const result: WeaponSkinChoice = {}
  if (typeof raw !== 'object' || raw === null) return result
  for (const [weapon, skin] of Object.entries(raw as Record<string, unknown>)) {
    if (isWeaponSkinId(skin) && WEAPON_SKINS[skin].weapon === weapon) result[weapon as WeaponId] = skin
  }
  return result
}
