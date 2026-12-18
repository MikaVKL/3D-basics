// Skin-Changer: Wahl gemerkt, andere sehen den Skin, Wechsel mitten im Spiel tauscht die Figur,
// Trefferflächen bleiben (je Figur genau Körper + Kopf in der Trefferliste), Server nimmt nur gültige IDs
//
//   node tests/skin.mjs
import WebSocket from 'ws'
import { startServers, launchBrowser, GAME_URL, SERVER_URL, play, wait, createChecks } from './lib.mjs'

const { check, finish } = createChecks()
const servers = await startServers()
const { PROTOCOL_VERSION } = await import('../src/shared/protocol.ts')
const browser = await launchBrowser()
const errors = []
async function open(name, skin, weaponSkins) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(([n, s, w]) => {
    try {
      localStorage.setItem('duskArena.name', n)
      if (s) localStorage.setItem('duskArena.skin', s)
      if (w) localStorage.setItem('duskArena.weaponSkins', w)
    } catch {}
  }, [name, skin, weaponSkins])
  await page.goto(`${GAME_URL}?server=${encodeURIComponent(SERVER_URL)}`)
  await page.waitForFunction(() => typeof window.__dusk !== 'undefined')
  return page
}
const remoteSkins = (page) => page.evaluate(() => [...__dusk.remotePlayers.players.values()].map((p) => p.avatar.skin))
const remoteReady = (page) => page.evaluate(async () => { for (const p of __dusk.remotePlayers.players.values()) await p.avatar.characterReady; return [...__dusk.remotePlayers.players.values()].map((p) => p.avatar.skin === 'box' || p.avatar.hasCharacterModel) })
try {
  const A = await open('Anna', 'banana', '{"pistol":"p320","smg":"mp5"}')
  const B = await open('Ben', null)
  await play(A)
  await play(B)
  await wait(3000)
  check('B sieht Anna als Banane', (await remoteSkins(B)).join() === 'banana', (await remoteSkins(B)).join())
  check('Anna sieht Ben als Standardfigur', (await remoteSkins(A)).join() === 'box')
  check('Modell der Banane geladen', (await remoteReady(B)).every(Boolean))

  // Wechsel mitten im Spiel über das Menü (Pausenmenü -> Waffenauswahl -> Figur)
  await A.evaluate(() => document.exitPointerLock?.())
  await A.evaluate(() => { __dusk; document.querySelector('#loadout-open-button')?.click() })
  await A.waitForSelector('#loadout-skin .dropdown-trigger', { state: 'visible', timeout: 3000 }).catch(() => {})
  await A.click('#loadout-skin .dropdown-trigger')
  await A.click('#loadout-skin .gadget-card[data-skin="worker"]')
  await wait(1500)
  check('Wahl gemerkt', (await A.evaluate(() => localStorage.getItem('duskArena.skin'))) === 'worker')
  check('B sieht Anna jetzt als Bauarbeiter', (await remoteSkins(B)).join() === 'worker', (await remoteSkins(B)).join())
  check('Bauarbeiter-Modell geladen', (await remoteReady(B)).every(Boolean))
  const hit = await B.evaluate(() => {
    const list = __dusk.arena.shootables
    return [...__dusk.remotePlayers.players.values()].map((p) => [p.avatar.mesh, p.avatar.headMesh].map((m) => list.filter((x) => x === m).length))
  })
  check('Trefferflächen nach dem Tausch genau einmal vorhanden', JSON.stringify(hit) === '[[1,1]]', JSON.stringify(hit))

  // Waffen-Skins: B sieht Annas Pistole als P320 (Kastenteile weg, Mündung unverändert)
  await B.waitForFunction(() => [...__dusk.remotePlayers.players.values()].some((p) => p.avatar.skinGroups?.pistol), null, { timeout: 8000 }).catch(() => {})
  const ws = await B.evaluate(() => {
    const a = [...__dusk.remotePlayers.players.values()][0].avatar
    const holder = a.weaponModels.pistol
    const boxes = holder.children.filter((c) => c.isMesh)
    return { skin: !!a.skinGroups.pistol, boxesHidden: boxes.every((b) => !b.visible), smg: !!a.skinGroups.smg, rifle: !!a.skinGroups.rifle, muzzleZ: a.muzzles.pistol.position.z }
  })
  check('B sieht Annas Pistole als Waffen-Skin, Kastenteile aus', ws.skin && ws.boxesHidden, JSON.stringify(ws))
  check('... und die MP, aber Gewehr ohne Skin', ws.smg && !ws.rifle)
  check('Mündung der Pistole unverändert (-0,7)', Math.abs(ws.muzzleZ + 0.7) < 1e-9, String(ws.muzzleZ))
  // Rohe Clients: ungültige ID wird zur Standardfigur
  const roster = await new Promise((resolve) => {
    const socket = new WebSocket(SERVER_URL)
    socket.on('open', () => socket.send(JSON.stringify({ t: 'hello', version: PROTOCOL_VERSION, name: 'Raw', skin: '../../evil' })))
    socket.on('message', (data) => {
      const m = JSON.parse(String(data))
      if (m.t === 'roster' && m.players.some((p) => p.name === 'Raw')) { resolve(m.players.find((p) => p.name === 'Raw').skin); socket.close() }
    })
  })
  check('Server ersetzt ungültigen Skin durch box', roster === 'box', String(roster))
  check('Keine Konsolenfehler', errors.length === 0, errors.join(';'))
  check('Keine Serverfehler', servers.serverErrors() === '', servers.serverErrors())
} finally {
  await browser.close()
  servers.stop()
}
finish()
