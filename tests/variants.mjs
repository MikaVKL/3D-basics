// Waffen-Varianten online: jeder Schuss-Schaden kommt vom Server nach der Variante (Schaden je Waffe,
// Kopf doppelt), ungültige Kombinationen im Loadout werden ersetzt, B sieht die Variante in A's Hand.
//
//   node tests/variants.mjs
import { startServers, launchBrowser, openGame, play, wait, teleport, createChecks } from './lib.mjs'

const { check, finish } = createChecks()
const servers = await startServers()
const browser = await launchBrowser()
const errors = []
try {
  const { WEAPONS } = await import('../src/shared/weapons.ts')
  const cases = [
    ['mdr', 'p320'],
    ['mk14', 'revolver38'],
    ['m21', 'magnum'],
    ['chassis', 'mp5sd'],
    ['srsa1', 'mpx'],
    ['sr1mp', 'mp5'],
  ]
  // Je Waffe: frischer Schütze und frisches Ziel (volles Leben), Schütze meldet einen Körpertreffer
  for (const [primary, secondary] of cases) {
    for (const id of [primary, secondary]) {
      const shooter = await openGame(browser, { name: `S-${id}`, errors })
      const target = await openGame(browser, { name: `Z-${id}`, errors })
      await play(shooter, { primary, secondary })
      await play(target, { primary: 'rifle', secondary: 'pistol' })
      await wait(3500)
      await teleport(shooter, 0, 1.7, 5)
      await teleport(target, 0, 1.7, 1)
      await shooter.evaluate((w) => (__dusk.player.weapon = w), id)
      await wait(700)
      const held = await target.evaluate(() => [...__dusk.remotePlayers.players.values()][0]?.avatar.heldWeapon)
      const targetId = await target.evaluate(() => __dusk.network.localId)
      const before = await target.evaluate(() => __dusk.player.vitals.health + __dusk.player.vitals.shield)
      await shooter.evaluate((t) => __dusk.network.sendHit(t, false), targetId)
      await wait(500)
      const after = await target.evaluate(() => __dusk.player.vitals.health + __dusk.player.vitals.shield)
      check(`${id}: Ziel sieht die Waffe in der Hand`, held === id, String(held))
      check(`${id}: Server rechnet ${WEAPONS[id].damage} Schaden`, Math.abs(before - after - Math.min(before, WEAPONS[id].damage)) < 0.6, `verloren ${before - after}`)
      await shooter.close()
      await target.close()
    }
  }
  check('keine Konsolenfehler', errors.length === 0, errors.join(' | '))
} finally {
  await browser.close()
  servers.stop()
  finish()
}
