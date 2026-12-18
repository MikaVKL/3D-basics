// Bilder der Waffen-Skins in der Ego-Ansicht (Hüfte und Zielen)
//   node tests/weapon-skins-shots.mjs <ordner> [skinId ...]
import fs from 'node:fs'
import { launchBrowser, openGame, play, startServers, wait } from './lib.mjs'

const outDir = process.argv[2] ?? '.'
const only = process.argv.slice(3)
const servers = await startServers({ gameServer: false })
const browser = await launchBrowser()
try {
  const page = await openGame(browser, { online: false })
  await page.setViewportSize({ width: 800, height: 450 })
  const { WEAPON_SKINS } = await import('../src/shared/weaponSkins.ts')
  fs.mkdirSync(outDir, { recursive: true })
  const byWeapon = {}
  for (const [id, info] of Object.entries(WEAPON_SKINS)) if (!only.length || only.includes(id)) (byWeapon[info.weapon] ??= []).push(id)
  for (const [weaponId, skins] of Object.entries(byWeapon)) {
    const slot = ['pistol', 'heavyPistol', 'smg'].includes(weaponId) ? 'secondary' : 'primary'
    const fresh = await openGame(browser, { online: false })
    await fresh.setViewportSize({ width: 800, height: 450 })
    await play(fresh, { [slot]: weaponId })
    await wait(500)
    await fresh.keyboard.press(slot === 'secondary' ? '1' : '2')
    await wait(800)
    for (const skin of skins) {
      await fresh.evaluate((a) => __dusk.weapon.setWeaponSkin(a[0], a[1]), [weaponId, skin])
      await wait(700)
      await fresh.evaluate(() => { __dusk.weapon.setAiming(false) })
      await wait(500)
      await fresh.screenshot({ path: `${outDir}/ego-${skin}-hip.png` })
      await fresh.evaluate(() => { __dusk.weapon.setAiming(true) })
      await wait(900)
      await fresh.screenshot({ path: `${outDir}/ego-${skin}-ads.png` })
      await fresh.evaluate(() => { __dusk.weapon.setAiming(false) })
      console.log(skin, 'ok')
    }
    await fresh.close()
  }
} finally {
  await browser.close()
  servers.stop()
}
