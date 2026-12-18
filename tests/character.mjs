// glTF-Figur (?figur=worker): lädt, 2 verschmolzene Teile, Hitboxen unverändert, Teamfarbe, Entsorgen
import { launchBrowser, openGame, play, startServers, wait } from './lib.mjs'

const servers = await startServers({ gameServer: false })
const browser = await launchBrowser()
let fails = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) fails++ }
try {
  const page = await openGame(browser, { online: false })
  await play(page)
  await wait(300)
  const r = await page.evaluate(async () => {
    const { PlayerAvatar } = await import('/3D-basics/src/playerAvatar.ts')
    const out = {}
    const plain = new PlayerAvatar('red')
    out.plainModel = plain.hasCharacterModel
    const a = new PlayerAvatar('red', { character: true })
    await a.characterReady
    out.model = a.hasCharacterModel
    let skinned = 0
    a.root.traverse((o) => { if (o.isSkinnedMesh) skinned++ })
    out.skinned = skinned
    out.legsHidden = !a.leftLeg.visible
    const box = new (a.mesh.geometry.boundingBox?.constructor ?? Object)()
    out.hitHead = a.headMesh.userData.headshot === true
    const state = { ...__dusk.player.getNetworkState(), team: 'red', isAlive: true, crouching: false, sliding: false, eyeHeight: 1.7, weapon: 'pistol', yaw: 0, position: { x: 0, y: 1.7, z: 0 } }
    a.applyState(state)
    for (let i = 0; i < 30; i++) { state.position.z -= 0.1; a.applyState(state); a.update(1 / 30) }
    out.updateOk = true
    a.setTeam('blue')
    let blueVest = false
    a.root.traverse((o) => { if (o.isSkinnedMesh && o.name === 'CharacterTeam') blueVest = o.material.color.getHex() !== 0xffffff })
    out.teamPart = blueVest
    a.dispose()
    const b = new PlayerAvatar('blue', { character: true })
    await b.characterReady
    out.second = b.hasCharacterModel
    b.update(1 / 30)
    return out
  })
  // Banane: selbst gebautes Skelett, Beine schwingen beim Laufen, im Stand ruhig, Arme halten vorn
  const b = await page.evaluate(async () => {
    const { PlayerAvatar } = await import('/3D-basics/src/playerAvatar.ts')
    const a = new PlayerAvatar('red', { skin: 'banana' })
    await a.characterReady
    const state = { ...__dusk.player.getNetworkState(), team: 'red', isAlive: true, crouching: false, sliding: false, eyeHeight: 1.7, weapon: 'pistol', yaw: 0, position: { x: 0, y: 1.7, z: 0 } }
    a.applyState(state)
    for (let i = 0; i < 30; i++) a.update(1 / 30)
    const idle = Math.abs(a.rig.legL.rotation.z)
    let maxSwing = 0
    for (let i = 0; i < 60; i++) { state.position.z -= 0.2; a.applyState(state); a.update(1 / 30); maxSwing = Math.max(maxSwing, Math.abs(a.rig.legL.rotation.z)) }
    let skinned = 0
    a.root.traverse((o) => { if (o.isSkinnedMesh) skinned++ })
    const out = { rig: !!a.rig, skinned, idle, maxSwing, arm: a.rig.armL.rotation.y }
    a.dispose()
    return out
  })
  check(b.rig && b.skinned === 1, `Banane hat Skelett (${b.skinned} Skinned Mesh)`)
  check(b.idle < 0.05, `Banane steht ruhig (Beinwinkel ${b.idle.toFixed(3)})`)
  check(b.maxSwing > 0.5, `Beine schwingen beim Laufen (max ${b.maxSwing.toFixed(2)} rad)`)
  check(Math.abs(b.arm) > 1.2, `Arme zeigen nach vorn (${b.arm.toFixed(2)} rad)`)
  // Waffe in der Hand: Kastenwaffe folgt dem Handgelenk (Worker) bzw. der Armspitze (Banane); Kastenfigur bleibt am festen Platz
  const hand = await page.evaluate(async () => {
    const { PlayerAvatar } = await import('/3D-basics/src/playerAvatar.ts')
    const out = {}
    for (const skin of ['box', 'worker', 'banana']) {
      const a = new PlayerAvatar('red', { skin })
      await a.characterReady
      const state = { ...__dusk.player.getNetworkState(), team: 'red', isAlive: true, crouching: false, sliding: false, eyeHeight: 1.7, weapon: 'rifle', yaw: 0, position: { x: 0, y: 1.7, z: 0 } }
      a.applyState(state)
      for (let i = 0; i < 10; i++) a.update(1 / 30)
      const rest = a.weaponModels.rifle.position.clone()
      const ys = []
      for (let i = 0; i < 40; i++) { state.position.z -= 0.2; a.applyState(state); a.update(1 / 30); ys.push(a.weaponModels.rifle.position.y) }
      out[skin] = { rest: [rest.x, rest.y, rest.z].map((v) => +v.toFixed(2)), spread: +(Math.max(...ys) - Math.min(...ys)).toFixed(3) }
      a.dispose()
    }
    return out
  })
  check(hand.box.rest.every((v) => v === 0) && hand.box.spread === 0, 'Kastenfigur: Waffe am festen Platz', JSON.stringify(hand.box))
  check(hand.worker.rest.some((v) => v !== 0) && hand.worker.spread > 0.005, 'Bauarbeiter: Waffe folgt der Hand', JSON.stringify(hand.worker))
  check(hand.banana.rest.some((v) => v !== 0) && hand.banana.spread > 0.005, 'Banane: Waffe folgt der Hand', JSON.stringify(hand.banana))
  check(!r.plainModel, 'ohne Flag: Kastenfigur')
  check(r.model, 'Modell geladen')
  check(r.skinned === 2, `2 Skinned-Meshes (${r.skinned})`)
  check(r.legsHidden, 'Kasten-Beine ausgeblendet')
  check(r.hitHead, 'Kopf-Trefferfläche bleibt')
  check(r.updateOk, 'Animation läuft ohne Fehler')
  check(r.teamPart, 'Teamteile färbbar')
  check(r.second, 'zweite Figur nach dispose funktioniert')
} finally {
  await browser.close()
  await servers.stop?.()
}
process.exit(fails ? 1 : 0)
