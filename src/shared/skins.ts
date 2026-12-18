// Figuren-Aussehen (rein kosmetisch: gleiche Trefferflächen für alle). Auch der Server kennt die IDs.

export type SkinId = 'box' | 'worker' | 'banana'

export const SKIN_IDS: SkinId[] = ['box', 'worker', 'banana']
export const DEFAULT_SKIN: SkinId = 'box'

export function isSkinId(value: unknown): value is SkinId {
  return value === 'box' || value === 'worker' || value === 'banana'
}
