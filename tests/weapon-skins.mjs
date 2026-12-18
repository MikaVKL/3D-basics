// Waffen-Varianten (Ego): alle 13 sind eigene Waffen mit Modell aus dem Paket, ersetzen die Kastenteile,
// Mündung bleibt, Zeichenaufrufe im Rahmen, Grundwaffen behalten das Kastenmodell, Auswahl im Menü gemerkt
//
//   node tests/weapon-skins.mjs
import { startServers, launchBrowser, openGame, play, wait, createChecks } from './lib.mjs'

const { check, finish } = createChecks()
const servers = await startServers({ gameServer: false })
const browser = await launchBrowser()
const errors = []
try {
  const { WEAPONS, PRIMARY_WEAPONS, SECONDARY_WEAPONS } = await import('../src/shared/weapons.ts')
  const variants = Object.keys(WEAPONS).filter((id) => WEAPONS[id].base !== id)
  check('13 Varianten', variants.length === 13, String(variants.length))
  check('Alle Varianten sind im Auswahlfenster', variants.every((id) => PRIMARY_WEAPONS.includes(id) || SECONDARY_WEAPONS.includes(id)))
  const page = await openGame(browser, { online: false, errors })
  await play(page)
  await wait(500)
  const state = (weaponId) => page.evaluate((w) => {
    const model = __dusk.weapon.view.models[w]
    const boxes = model.group.children.filter((c) => c.isMesh && c.geometry.type === 'BoxGeometry')
    return { skin: model.skin?.id ?? null, boxesVisible: boxes.filter((b) => b.visible).length, boxes: boxes.length, muzzleZ: model.muzzle.position.z, skinMeshes: model.skin ? model.skin.group.children.length : 0 }
  }, weaponId)
  let maxCalls = 0
  for (const id of variants) {
    const base = WEAPONS[id].base
    const before = await state(base)
    // Variante in die Hand nehmen (Ego-Ansicht lädt das Modell beim Zeigen)
    await page.evaluate((w) => { __dusk.weapon.view.setWeapon(w) }, id)
    await page.waitForFunction((w) => __dusk.weapon.view.models[w].skin?.id === w, id, { timeout: 8000 }).catch(() => {})
    const s = await state(id)
    check(`${id}: ersetzt die Kastenteile`, s.skin === id && s.boxesVisible === 0 && s.boxes > 0, JSON.stringify(s))
    check(`${id}: Mündung wie bei der Klasse (${base})`, Math.abs(s.muzzleZ - before.muzzleZ) < 1e-9, `${s.muzzleZ} / ${before.muzzleZ}`)
    check(`${id}: wenige Teile (verschmolzen)`, s.skinMeshes > 0 && s.skinMeshes <= 12, String(s.skinMeshes))
    maxCalls = Math.max(maxCalls, await page.evaluate(() => __dusk.renderer.info.render.calls))
  }
  check('Grundwaffen behalten das Kastenmodell', (await Promise.all(['pistol', 'rifle', 'smg', 'heavyPistol', 'sniper'].map(state))).every((s) => s.skin === null && s.boxesVisible === s.boxes))
  check('Zeichenaufrufe im Rahmen (<= 150)', maxCalls <= 150, String(maxCalls))
  // Auswahl im Menü: Pausenmenü -> Waffenauswahl -> Secondary: P226
  await page.evaluate(() => document.exitPointerLock())
  await wait(400)
  await page.click('#loadout-open-button')
  await page.waitForSelector('#loadout-secondary .dropdown-trigger', { state: 'visible', timeout: 3000 })
  await page.click('#loadout-secondary .dropdown-trigger')
  await page.click('#loadout-secondary [data-weapon="p226"]')
  check('Wahl gemerkt', (await page.evaluate(() => JSON.parse(localStorage.getItem('duskArena.loadout')).secondary)) === 'p226')
  check('Knopf zeigt P226', (await page.textContent('#loadout-secondary .dropdown-trigger')).includes('P226'))
  check('Keine Konsolenfehler', errors.length === 0, errors.join(';'))
} finally {
  await browser.close()
  servers.stop()
}
finish()
