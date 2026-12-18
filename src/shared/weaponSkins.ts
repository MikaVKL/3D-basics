// Modelle der Waffen-Varianten (Low Poly Firearms Bundle). Jede Variante ist eine eigene Waffe (shared/weapons.ts)
// mit gleichnamigem Modell; Trefferflächen und Kastenmodell der Klasse bleiben gleich.

import { WEAPONS, type VariantWeaponId, type WeaponId } from './weapons.ts'

export type WeaponSkinId = VariantWeaponId

export const WEAPON_SKIN_IDS: WeaponSkinId[] = (Object.keys(WEAPONS) as WeaponId[]).filter((id) => WEAPONS[id].base !== id) as WeaponSkinId[]

// Modell der Waffe oder null (Grundwaffen zeigen das Kastenmodell)
export function modelOf(weapon: WeaponId): WeaponSkinId | null {
  return WEAPONS[weapon].base === weapon ? null : (weapon as WeaponSkinId)
}
