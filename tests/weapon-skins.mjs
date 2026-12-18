// Waffen-Skins (Ego): alle 13 laden, ersetzen die Kastenteile, Mündung bleibt, Zeichenaufrufe im Rahmen,
// Standard kommt zurück, schneller Wechsel endet beim zuletzt gewählten, Auswahl im Menü gemerkt
//
//   node tests/weapon-skins.mjs
import { startServers, launchBrowser, openGame, play, wait, createChecks } from './lib.mjs'

const { check, finish } = createChecks()
const servers = await startServers({ gameServer: false })
const browser = await launchBrowser()
const errors = []
try {
  const page = await openGame(browser, { online: false, errors })
  await play(page)
  await wait(500)
  const { WEAPON_SKINS } = await import('../src/shared/weaponSkins.ts')
  const baseline = await page.evaluate(() => { __dusk.renderer.info.reset?.(); return __dusk.renderer.info.render.calls })
  const state = (weaponId) => page.evaluate((w) => {
    const model = __dusk.weapon.view.models[w]
    const boxes = model.group.children.filter((c) => c.isMesh && c.geometry.type === 'BoxGeometry')
    return { skin: model.skin?.id ?? null, boxesVisible: boxes.filter((b) => b.visible).length, boxes: boxes.length, muzzleZ: model.muzzle.position.z, skinMeshes: model.skin ? model.skin.group.children.length : 0 }
  }, weaponId)
  for (const [id, info] of Object.entries(WEAPON_SKINS)) {
    const before = await state(info.weapon)
    await page.evaluate((a) => __dusk.weapon.setWeaponSkin(a[0], a[1]), [info.weapon, id])
    await page.waitForFunction((a) => __dusk.weapon.view.models[a[0]].skin?.id === a[1], [info.weapon, id], { timeout: 8000 }).catch(() => {})
    const s = await state(info.weapon)
    check(`${id}: ersetzt die Kastenteile`, s.skin === id && s.boxesVisible === 0 && s.boxes > 0, JSON.stringify(s))
    check(`${id}: Mündung bleibt am selben Ort`, Math.abs(s.muzzleZ - before.muzzleZ) < 1e-9)
    check(`${id}: wenige Teile (verschmolzen)`, s.skinMeshes > 0 && s.skinMeshes <= 12, String(s.skinMeshes))
  }
  // Zurück auf Standard
  await page.evaluate(() => __dusk.weapon.setWeaponSkin('pistol', null))
  await wait(300)
  const back = await state('pistol')
  check('Standard: Kastenteile wieder sichtbar, Skin weg', back.skin === null && back.boxesVisible === back.boxes, JSON.stringify(back))
  // Schneller Wechsel: zuletzt gewählter gewinnt
  await page.evaluate(() => { __dusk.weapon.setWeaponSkin('pistol', 'p226'); __dusk.weapon.setWeaponSkin('pistol', 'p320') })
  await page.waitForFunction(() => __dusk.weapon.view.models.pistol.skin?.id === 'p320', null, { timeout: 8000 }).catch(() => {})
  await wait(500)
  check('Schneller Wechsel endet beim letzten Skin', (await state('pistol')).skin === 'p320')
  const calls = await page.evaluate(() => __dusk.renderer.info.render.calls)
  check('Zeichenaufrufe im Rahmen (<= 150)', calls <= 150, `${calls} (vorher ${baseline})`)
  // Auswahl im Menü: Pausenmenü -> Waffenauswahl -> Skin-Liste unter Secondary
  await page.evaluate(() => document.exitPointerLock())
  await wait(400)
  await page.click('#loadout-open-button')
  await page.waitForSelector('#loadout-secondary-skin .dropdown-trigger', { state: 'visible', timeout: 3000 })
  await page.click('#loadout-secondary-skin .dropdown-trigger')
  await page.click('#loadout-secondary-skin [data-weapon-skin="p226"]')
  check('Wahl im Menü gemerkt', (await page.evaluate(() => localStorage.getItem('duskArena.weaponSkins'))) === '{"pistol":"p226"}')
  await page.waitForFunction(() => __dusk.weapon.view.models.pistol.skin?.id === 'p226', null, { timeout: 8000 }).catch(() => {})
  check('Wahl wirkt sofort', (await state('pistol')).skin === 'p226')
  await page.reload()
  await page.waitForFunction(() => typeof window.__dusk !== 'undefined')
  await page.waitForFunction(() => __dusk.weapon.view.models.pistol.skin?.id === 'p226', null, { timeout: 8000 }).catch(() => {})
  check('Nach Neuladen wieder da', (await state('pistol')).skin === 'p226')
  check('Keine Konsolenfehler', errors.length === 0, errors.join(';'))
} finally {
  await browser.close()
  servers.stop()
}
finish()
