// Waffenauswahl (Fenster nach "Starten"): je eine Primary- und Secondary-Waffe als Karten,
// das Messer ist immer dabei. Die Wahl wird im Browser gemerkt.

import {
  DEFAULT_LOADOUT,
  PRIMARY_WEAPONS,
  SECONDARY_WEAPONS,
  WEAPONS,
  isLoadout,
  type Loadout,
  type WeaponId,
} from './shared/weapons'
import { weaponIcon } from './weaponIcons'
import { WEAPON_SKINS, sanitizeWeaponSkins, skinsOfWeapon, type WeaponSkinChoice, type WeaponSkinId } from './shared/weaponSkins'
import { DEFAULT_SKIN, SKIN_IDS, isSkinId, type SkinId } from './shared/skins'
import { GADGETS, GADGET_SLOT, SLOT_DEFAULT, gadgetsOfSlot, isGadgetId, type GadgetId, type GadgetSlot } from './shared/gadgets'

const STORAGE_KEY = 'duskArena.loadout'

const DESCRIPTIONS: Record<WeaponId, string> = {
  rifle: 'Allrounder, Dauerfeuer',
  shotgun: 'Nah: 8 Schrotkörner',
  sniper: 'Fern: Kopftreffer tötet',
  pistol: 'Zuverlässig, präzise',
  heavyPistol: 'Wuchtig, langsam',
  smg: 'Schnell, streut stark',
  knife: '',
}

// Balken 0..1, relativ zu den stärksten Werten aller Waffen
function statBars(id: WeaponId): Array<[string, number]> {
  const w = WEAPONS[id]
  const clamp = (v: number) => Math.min(1, Math.max(0.05, v))
  return [
    ['Schaden', clamp((w.damage * w.pellets) / 70)],
    ['Feuerrate', clamp(1 / w.fireInterval / 14)],
    ['Reichweite', clamp((w.falloff?.end ?? w.range) / 150)],
    ['Tempo', clamp((w.moveSpeed - 0.8) / 0.3)],
  ]
}

export function loadStoredLoadout(): Loadout {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (isLoadout(parsed)) return { primary: parsed.primary, secondary: parsed.secondary }
  } catch {
    // gesperrt oder kaputt: Standard
  }
  return { ...DEFAULT_LOADOUT }
}

function saveLoadout(loadout: Loadout) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(loadout))
  } catch {
    // privater Modus: gilt nur für diese Sitzung
  }
}

// Aufklappliste: Knopf zeigt die Wahl, die Liste darunter die Optionen. Es ist höchstens eine offen.
class Dropdown {
  private static openOne: Dropdown | null = null
  readonly list: HTMLElement
  private readonly trigger: HTMLButtonElement

  constructor(root: HTMLElement) {
    root.classList.add('dropdown')
    this.trigger = document.createElement('button')
    this.trigger.type = 'button'
    this.trigger.className = 'dropdown-trigger'
    this.trigger.setAttribute('aria-haspopup', 'listbox')
    this.trigger.setAttribute('aria-expanded', 'false')
    this.list = document.createElement('div')
    this.list.className = 'dropdown-list hidden'
    this.list.setAttribute('role', 'listbox')
    root.append(this.trigger, this.list)
    // Klick bleibt im Menü (sonst würde der Overlay-Klick das Spiel starten)
    this.trigger.addEventListener('click', (event) => {
      event.stopPropagation()
      this.isOpen ? this.close() : this.open()
    })
    // Klick irgendwo sonst klappt zu
    document.addEventListener('click', () => this.close())
  }

  get isOpen(): boolean {
    return !this.list.classList.contains('hidden')
  }

  setSummary(...nodes: Node[]) {
    const arrow = document.createElement('span')
    arrow.className = 'dropdown-arrow'
    arrow.setAttribute('aria-hidden', 'true')
    this.trigger.replaceChildren(...nodes, arrow)
  }

  open() {
    if (Dropdown.openOne && Dropdown.openOne !== this) Dropdown.openOne.close()
    Dropdown.openOne = this
    this.list.classList.remove('hidden')
    this.trigger.setAttribute('aria-expanded', 'true')
  }

  close() {
    this.list.classList.add('hidden')
    this.trigger.setAttribute('aria-expanded', 'false')
    if (Dropdown.openOne === this) Dropdown.openOne = null
  }
}

function barsFor(id: WeaponId): HTMLElement {
  const bars = document.createElement('div')
  bars.className = 'card-bars'
  for (const [label, value] of statBars(id)) {
    const line = document.createElement('div')
    line.className = 'card-bar'
    line.title = label
    const fill = document.createElement('i')
    fill.style.width = `${Math.round(value * 100)}%`
    line.append(fill)
    bars.append(line)
  }
  return bars
}

function textBlock(name: string, description: string): HTMLElement[] {
  const wrapper = document.createElement('div')
  wrapper.className = 'card-text'
  const strong = document.createElement('strong')
  strong.textContent = name
  const span = document.createElement('span')
  span.className = 'card-description'
  span.textContent = description
  wrapper.append(strong, span)
  return [wrapper]
}

export class LoadoutScreen {
  loadout: Loadout
  private readonly cards = new Map<WeaponId, HTMLButtonElement>()
  private readonly dropdowns = new Map<keyof Loadout, Dropdown>()
  onChange?: (loadout: Loadout) => void

  constructor(primaryRow: HTMLElement, secondaryRow: HTMLElement) {
    this.loadout = loadStoredLoadout()
    this.fill(primaryRow, PRIMARY_WEAPONS, 'primary')
    this.fill(secondaryRow, SECONDARY_WEAPONS, 'secondary')
    this.refresh()
  }

  private fill(root: HTMLElement, ids: WeaponId[], slot: keyof Loadout) {
    const dropdown = new Dropdown(root)
    this.dropdowns.set(slot, dropdown)
    for (const id of ids) {
      const card = document.createElement('button')
      card.type = 'button'
      card.className = 'weapon-card'
      card.dataset.weapon = id
      card.setAttribute('role', 'option')
      card.append(weaponIcon(id, 1), ...textBlock(WEAPONS[id].label, DESCRIPTIONS[id]))
      card.addEventListener('click', (event) => {
        event.stopPropagation()
        this.choose(slot, id)
        dropdown.close()
      })
      this.cards.set(id, card)
      dropdown.list.append(card)
    }
  }

  choose(slot: keyof Loadout, id: WeaponId) {
    if (this.loadout[slot] === id) return
    this.loadout = { ...this.loadout, [slot]: id }
    saveLoadout(this.loadout)
    this.refresh()
    this.onChange?.(this.loadout)
  }

  private refresh() {
    for (const [id, card] of this.cards) {
      const selected = id === this.loadout.primary || id === this.loadout.secondary
      card.classList.toggle('selected', selected)
      card.setAttribute('aria-selected', String(selected))
    }
    for (const [slot, dropdown] of this.dropdowns) {
      const id = this.loadout[slot]
      dropdown.setSummary(weaponIcon(id, 1.4), ...textBlock(WEAPONS[id].label, DESCRIPTIONS[id]), barsFor(id))
    }
  }
}

const GADGET_KEY = 'duskArena.gadget' // alt: ein Gadget; gilt noch für den passenden Platz
const SLOT_KEYS: Record<GadgetSlot, string> = { tactic: 'duskArena.gadget.tactic', move: 'duskArena.gadget.move' }
// Prototyp-Gadgets (Schwinghaken) nur auf der Testkarte
const PROTOTYPES = new URLSearchParams(location.search).get('map') === 'skyline'
const GADGET_DESCRIPTIONS: Record<GadgetId, string> = {
  smoke: 'Sichtschutz für 8 s',
  flash: 'Blendet, wer hinsieht',
  jump: 'Katapult fürs Team, 20 s',
  grapple: 'Zieht dich an die Wand',
  swing: 'Schwingen, Schwung bleibt (Test)',
}

export function loadStoredGadget(slot: GadgetSlot): GadgetId {
  try {
    const stored = localStorage.getItem(SLOT_KEYS[slot])
    if (isGadgetId(stored) && GADGET_SLOT[stored] === slot && gadgetsOfSlot(slot, PROTOTYPES).includes(stored)) return stored
    const legacy = localStorage.getItem(GADGET_KEY)
    if (isGadgetId(legacy) && GADGET_SLOT[legacy] === slot) return legacy
  } catch {
    // gesperrt: Standard
  }
  return SLOT_DEFAULT[slot]
}

// Gadget-Wahl eines Platzes (Taktik: Taste G, Bewegung: Taste F): eine kleine Karte je Gadget, im Browser gemerkt
export class GadgetPicker {
  gadget: GadgetId
  onChange?: (gadget: GadgetId) => void
  private readonly slot: GadgetSlot
  private readonly cards = new Map<GadgetId, HTMLButtonElement>()
  private readonly dropdown: Dropdown

  constructor(root: HTMLElement, slot: GadgetSlot) {
    this.slot = slot
    this.gadget = loadStoredGadget(slot)
    this.dropdown = new Dropdown(root)
    for (const id of gadgetsOfSlot(slot, PROTOTYPES)) {
      const card = document.createElement('button')
      card.type = 'button'
      card.className = 'gadget-card'
      card.dataset.gadget = id
      card.setAttribute('role', 'option')
      card.append(...textBlock(GADGETS[id].label, GADGET_DESCRIPTIONS[id]))
      card.addEventListener('click', (event) => {
        event.stopPropagation()
        this.choose(id)
        this.dropdown.close()
      })
      this.cards.set(id, card)
      this.dropdown.list.append(card)
    }
    this.refresh()
  }

  choose(id: GadgetId) {
    if (this.gadget === id) return
    this.gadget = id
    try {
      localStorage.setItem(SLOT_KEYS[this.slot], id)
    } catch {
      // privater Modus: gilt nur für diese Sitzung
    }
    this.refresh()
    this.onChange?.(id)
  }

  private refresh() {
    for (const [id, card] of this.cards) {
      card.classList.toggle('selected', id === this.gadget)
      card.setAttribute('aria-selected', String(id === this.gadget))
    }
    this.dropdown.setSummary(...textBlock(GADGETS[this.gadget].label, GADGET_DESCRIPTIONS[this.gadget]))
  }
}

const SKIN_KEY = 'duskArena.skin'
const SKIN_INFO: Record<SkinId, { label: string; description: string }> = {
  box: { label: 'Kämpfer', description: 'Standard: Lasertag-Rüstung' },
  worker: { label: 'Bauarbeiter', description: 'Animierte Figur mit Warnweste' },
  banana: { label: 'Bananen-Typ', description: 'Cooler Spaß-Skin, wippt beim Laufen' },
}

export function loadStoredSkin(): SkinId {
  try {
    const stored = localStorage.getItem(SKIN_KEY)
    if (isSkinId(stored)) return stored
  } catch {
    // gesperrt: Standard
  }
  return DEFAULT_SKIN
}

// Figuren-Wahl (rein kosmetisch, gilt sofort; alle Figuren haben dieselben Trefferflächen), im Browser gemerkt
export class SkinPicker {
  skin: SkinId
  onChange?: (skin: SkinId) => void
  private readonly cards = new Map<SkinId, HTMLButtonElement>()
  private readonly dropdown: Dropdown

  constructor(root: HTMLElement) {
    this.skin = loadStoredSkin()
    this.dropdown = new Dropdown(root)
    for (const id of SKIN_IDS) {
      const card = document.createElement('button')
      card.type = 'button'
      card.className = 'gadget-card'
      card.dataset.skin = id
      card.setAttribute('role', 'option')
      card.append(...textBlock(SKIN_INFO[id].label, SKIN_INFO[id].description))
      card.addEventListener('click', (event) => {
        event.stopPropagation()
        this.choose(id)
        this.dropdown.close()
      })
      this.cards.set(id, card)
      this.dropdown.list.append(card)
    }
    this.refresh()
  }

  choose(id: SkinId) {
    if (this.skin === id) return
    this.skin = id
    try {
      localStorage.setItem(SKIN_KEY, id)
    } catch {
      // privater Modus: gilt nur für diese Sitzung
    }
    this.refresh()
    this.onChange?.(id)
  }

  private refresh() {
    for (const [id, card] of this.cards) {
      card.classList.toggle('selected', id === this.skin)
      card.setAttribute('aria-selected', String(id === this.skin))
    }
    this.dropdown.setSummary(...textBlock(SKIN_INFO[this.skin].label, SKIN_INFO[this.skin].description))
  }
}

const WEAPON_SKIN_KEY = 'duskArena.weaponSkins'

export function loadStoredWeaponSkins(): WeaponSkinChoice {
  try {
    return sanitizeWeaponSkins(JSON.parse(localStorage.getItem(WEAPON_SKIN_KEY) ?? '{}'))
  } catch {
    return {}
  }
}

// Waffen-Skin zur gerade gewählten Waffe eines Platzes (Aufklappliste unter der Waffenwahl); Wahl je Waffe gemerkt
export class WeaponSkinPicker {
  // Gemeinsam für beide Plätze (eine Wahl je Waffe), darum ein geteiltes Objekt
  readonly store: { choice: WeaponSkinChoice }
  get choice(): WeaponSkinChoice {
    return this.store.choice
  }
  onChange?: (weapon: WeaponId, skin: WeaponSkinId | null) => void
  private weapon: WeaponId
  get weaponId(): WeaponId {
    return this.weapon
  }
  private readonly root: HTMLElement
  private dropdown: Dropdown

  constructor(root: HTMLElement, store: { choice: WeaponSkinChoice }, weapon: WeaponId) {
    this.root = root
    this.store = store
    this.weapon = weapon
    this.dropdown = new Dropdown(root)
    this.build()
  }

  // Andere Waffe gewählt: Liste neu aufbauen
  setWeapon(weapon: WeaponId) {
    if (weapon === this.weapon) return
    this.weapon = weapon
    this.root.replaceChildren()
    this.dropdown = new Dropdown(this.root)
    this.build()
  }

  private options(): Array<WeaponSkinId | null> {
    return [null, ...skinsOfWeapon(this.weapon)]
  }

  private build() {
    const options = this.options()
    this.root.classList.toggle('hidden', options.length === 1)
    for (const id of options) {
      const card = document.createElement('button')
      card.type = 'button'
      card.className = 'gadget-card'
      card.dataset.weaponSkin = id ?? 'default'
      card.setAttribute('role', 'option')
      card.append(...textBlock(id ? WEAPON_SKINS[id].label : 'Standard', id ? 'Modell aus dem Waffenpaket' : 'Neon-Modell des Spiels'))
      card.addEventListener('click', (event) => {
        event.stopPropagation()
        this.choose(id)
        this.dropdown.close()
      })
      this.dropdown.list.append(card)
    }
    this.refresh()
  }

  choose(skin: WeaponSkinId | null) {
    if ((this.choice[this.weapon] ?? null) === skin) return
    if (skin) this.store.choice = { ...this.store.choice, [this.weapon]: skin }
    else {
      const { [this.weapon]: _removed, ...rest } = this.store.choice
      this.store.choice = rest
    }
    try {
      localStorage.setItem(WEAPON_SKIN_KEY, JSON.stringify(this.choice))
    } catch {
      // privater Modus: gilt nur für diese Sitzung
    }
    this.refresh()
    this.onChange?.(this.weapon, skin)
  }

  private refresh() {
    const current = this.choice[this.weapon] ?? null
    for (const card of this.dropdown.list.children) {
      const selected = (card as HTMLElement).dataset.weaponSkin === (current ?? 'default')
      card.classList.toggle('selected', selected)
      card.setAttribute('aria-selected', String(selected))
    }
    this.dropdown.setSummary(...textBlock(current ? WEAPON_SKINS[current].label : 'Standard', 'Aussehen der Waffe'))
  }
}
