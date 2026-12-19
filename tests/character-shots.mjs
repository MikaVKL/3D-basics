// Bilder der Figur (glTF-Modell) in verschiedenen Posen und Teams, Draufsicht von vorn/seitlich/hinten
//   [SKIN=worker|banana] [WEAPON=<Waffen-ID>] node tests/character-shots.mjs [ausgabeordner]
import { launchBrowser, openGame, play, startServers, wait } from './lib.mjs'

const outDir = process.argv[2] ?? '.'
const servers = await startServers({ gameServer: false })
const browser = await launchBrowser()
try {
  const page = await openGame(browser, { online: false })
  await page.setViewportSize({ width: 800, height: 600 })
  await play(page)
  await wait(400)
  await page.addStyleTag({ content: 'body > *:not(#app) { display: none !important; }' })
  await page.evaluate(([skin, w]) => { window.__skin = skin; window.__wskins = !!w; window.__weapon = w || 'rifle' }, [process.env.SKIN ?? 'worker', process.env.WEAPON ?? ''])
  await page.evaluate(async () => {
    const { PlayerAvatar } = await import('/3D-basics/src/playerAvatar.ts')
    const D = __dusk
    for (const o of D.arena.shootables) if (o.userData.damageable) o.visible = false
    D.camera.children.forEach((c) => (c.visible = false))
    D.weapon.view.group.visible = false
    // Neutrales Studio: Arena aus, grauer Hintergrund, Boden und Licht
    const scene = D.camera.parent
    D.arena.group.visible = false
    scene.fog = null
    scene.background = new (scene.background.constructor)(0x9aa3ad)
    scene.traverse((o) => { if (o.isMesh && o.userData.sky) o.visible = false })
    scene.traverse((o) => { if (o.geometry?.type === 'SphereGeometry' && o.geometry.parameters.radius > 100) o.visible = false })
    // Boden aus einer Box (Klassen über eine Probe-Figur geholt)
    const probe = new PlayerAvatar('red')
    const Box = probe.leftLeg.children[0].geometry.constructor
    const Mesh = probe.mesh.constructor
    const Mat = probe.teamDarkMaterial.constructor
    const floor = new Mesh(new Box(40, 0.2, 40), new Mat({ color: 0x59606a, roughness: 1 }))
    floor.position.set(-18, -0.1, 0)
    scene.add(floor)
    window.__make = async (team, weapon) => {
      window.__a?.root.removeFromParent()
      const a = new PlayerAvatar(team, { skin: window.__skin })
      await a.characterReady
      window.__a = a
      if (window.__wskins) await new Promise((r) => setTimeout(r, 1500)) // Waffe (Variante) kommt über state.weapon
      window.__state = { ...D.player.getNetworkState(), team, isAlive: true, crouching: false, sliding: false, eyeHeight: 1.7, weapon, yaw: 0, position: { x: -18, y: 1.7, z: 0 } }
      a.applyState(window.__state)
      D.camera.parent.add(a.root)
      return a.hasCharacterModel
    }
    // Kamera um die Figur: angle 0 = vor der Figur (sie blickt nach -z, Kamera bei -z)
    window.__view = (angle, dist = 3.6, height = 1.2) => {
      D.player.spawn({ x: -18, y: 5, z: 0, clone() { return this } })
      D.player.update = () => {}
      D.camera.position.set(-18 + Math.sin(angle) * dist, height, 0 - Math.cos(angle) * dist)
      D.camera.lookAt(-18, 1.0, 0)
      D.lookControl.euler.setFromQuaternion(D.camera.quaternion)
    }
  })
  const poses = {
    stehen: (s) => s,
    ducken: (s) => ({ ...s, eyeHeight: 1.15 }),
    rutschen: (s) => ({ ...s, eyeHeight: 1.15, sliding: true }),
    lehnen: (s) => ({ ...s, lean: 1 }),
    laufen: (s) => s,
  }
  for (const team of ['red', 'blue']) {
    const loaded = await page.evaluate(([team]) => window.__make(team, window.__weapon), [team])
    console.log(team, 'Modell geladen:', loaded)
    for (const [pose, mod] of Object.entries(poses)) {
      for (const [viewName, angle] of [['vorn', 0], ['seite', Math.PI / 2], ['hinten', Math.PI]]) {
        if (team === 'blue' && viewName !== 'vorn') continue
        await page.evaluate(([mod, angle, pose]) => {
          const D = __dusk
          const state = { stehen: (s) => s, ducken: (s) => ({ ...s, eyeHeight: 1.15 }), rutschen: (s) => ({ ...s, eyeHeight: 1.15, sliding: true }), lehnen: (s) => ({ ...s, lean: 1 }), laufen: (s) => s }[pose](window.__state)
          window.__a.applyState(state)
          if (pose === 'laufen') {
            const st = { ...state, position: { ...state.position, z: state.position.z + 5.4 } }
            window.__a.applyState(st)
            for (let i = 0; i < 27; i++) { st.position.z -= 0.2; window.__a.applyState(st); window.__a.update(1 / 30) }
            window.__a.root.position.z += 0 // Figur bleibt beim Bild an dieser Stelle
          } else for (let i = 0; i < 30; i++) window.__a.update(1 / 30)
          window.__view(angle)
        }, [null, angle, pose])
        await wait(350)
        await page.screenshot({ path: `${outDir}/fig-${team}-${pose}-${viewName}.png` })
      }
    }
  }
} finally { await browser.close(); servers.stop() }
