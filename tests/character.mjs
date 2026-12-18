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
