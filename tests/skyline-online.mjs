// Skyline online: Server mit MAP=skyline, Client folgt der Karte (Neuladen), Spawns in den Hallen,
// beide sehen sich, Absturz tötet ohne Punkt, Respawn in der Halle
//   node tests/skyline-online.mjs
import { startServers, launchBrowser, openGame, play, wait, createChecks } from './lib.mjs'

const { check, finish } = createChecks()
const servers = await startServers({ serverEnv: { MAP: 'skyline' } })
const browser = await launchBrowser()
const errors = []
try {
  const A = await openGame(browser, { name: 'Anna', errors })
  // Startabfrage meldet die Serverkarte -> Neuladen mit Skyline
  await A.waitForFunction(() => __dusk.arena.spawnPoints[0].y > 10, null, { timeout: 15000 }).catch(() => {})
  await A.waitForFunction(() => typeof window.__dusk !== 'undefined')
  const spawnY = () => A.evaluate(() => __dusk.arena.spawnPoints[0].y)
  check('Client baut Skyline (Spawn-Höhe 13,7)', Math.abs((await spawnY()) - 13.7) < 0.01, await spawnY())
  await play(A)
  const B = await openGame(browser, { name: 'Ben', errors })
  await B.waitForFunction(() => __dusk.arena.spawnPoints[0].y > 10, null, { timeout: 15000 }).catch(() => {})
  await B.waitForFunction(() => typeof window.__dusk !== 'undefined')
  await play(B)
  await wait(3000)
  const pos = (p) => p.evaluate(() => { const c = __dusk.camera.position; return { x: c.x, y: c.y, z: c.z } })
  const pa = await pos(A)
  check('A steht in einer Halle (Höhe ~13,7)', Math.abs(pa.y - 13.7) < 0.6, JSON.stringify(pa))
  check('A sieht B', (await A.evaluate(() => __dusk.network.remotePlayers.size)) === 1)
  check('B sieht A', (await B.evaluate(() => __dusk.network.remotePlayers.size)) === 1)

  // Absturz: A teleportiert tief unter die Karte
  await A.evaluate(() => { __dusk.player.moveTo({ x: -20, y: -30, z: 0 }) })
  await A.waitForFunction(() => !__dusk.player.isAlive, null, { timeout: 5000 }).catch(() => {})
  check('Absturz = tot', !(await A.evaluate(() => __dusk.player.isAlive)))
  await wait(4500)
  check('nach 3 s wieder lebendig', await A.evaluate(() => __dusk.player.isAlive))
  const pa2 = await pos(A)
  check('Respawn wieder in der Halle', pa2.y > 10, JSON.stringify(pa2))
  const scores = await B.evaluate(() => [...document.querySelectorAll('[id*=score]')].map((e) => e.textContent).join('|'))
  check('Absturz gibt keinen Punkt (Stand 0:0)', /^00/.test(scores.replace(/\D/g, '')), scores.replace(/\s+/g, ' '))
  check('keine Fehler', errors.length === 0, errors.join(';'))
  check('Serverfehler leer', servers.serverErrors() === '', servers.serverErrors())
} finally {
  await browser.close()
  servers.stop()
}
finish()
