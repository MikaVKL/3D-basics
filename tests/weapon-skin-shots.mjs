// Bilder der Waffen-Skins von der Seite (Mündung soll rechts liegen, roter Punkt = Mündung bei z = 0)
//   node tests/weapon-skin-shots.mjs [ausgabeordner]
import fs from 'node:fs'
import { launchBrowser, openGame, play, startServers, wait } from './lib.mjs'

const outDir = process.argv[2] ?? '.'
const servers = await startServers({ gameServer: false })
const browser = await launchBrowser()
try {
  const page = await openGame(browser, { online: false })
  await page.setViewportSize({ width: 600, height: 360 })
  await play(page)
  await wait(400)
  await page.addStyleTag({ content: 'body > *:not(#app) { display: none !important; }' })
  const ids = await page.evaluate(async () => {
    const { WEAPON_SKINS } = await import('/3D-basics/src/shared/weaponSkins.ts')
    const { loadWeaponSkin, instantiateWeaponSkin } = await import('/3D-basics/src/weaponSkinModels.ts')
    const D = __dusk
    const { PlayerAvatar } = await import('/3D-basics/src/playerAvatar.ts')
    const probe = new PlayerAvatar('red')
    const Box = probe.leftLeg.children[0].geometry.constructor
    const Mesh = probe.mesh.constructor
    const Mat = probe.teamDarkMaterial.constructor
    const scene = D.camera.parent
    D.arena.group.visible = false
    D.camera.children.forEach((c) => (c.visible = false))
    scene.fog = null
    scene.background = new (scene.background.constructor)(0x9aa3ad)
    scene.traverse((o) => { if (o.geometry?.type === 'SphereGeometry' && o.geometry.parameters.radius > 100) o.visible = false })
    D.player.update = () => {}
    window.__show = async (id) => {
      window.__m?.removeFromParent()
      const template = await loadWeaponSkin(id)
      const group = instantiateWeaponSkin(template)
      const holder = new group.constructor()
      holder.add(group)
      const dot = new Mesh(new Box(0.03, 0.03, 0.03), new Mat({ color: 0xff0000 }))
      holder.add(dot)
      const k = 1 / template.length // alle auf 1 m Länge, zum Vergleichen der Ausrichtung
      holder.scale.setScalar(k)
      holder.position.set(0, 1.5, 0)
      scene.add(holder)
      window.__m = holder
      D.player.spawn({ x: 5, y: 1.5, z: 0, clone() { return this } })
      D.camera.position.set(2.2, 1.5 - (template.height * k) / 2, 0.5)
      D.camera.lookAt(0, 1.5 - (template.height * k) / 2, 0.5)
      D.lookControl.euler.setFromQuaternion(D.camera.quaternion)
      return `${id} Länge ${template.length.toFixed(3)} Höhe ${template.height.toFixed(3)}`
    }
    return Object.keys(WEAPON_SKINS)
  })
  fs.mkdirSync(outDir, { recursive: true })
  for (const id of ids) {
    console.log(await page.evaluate((i) => window.__show(i), id))
    await wait(250)
    await page.screenshot({ path: `${outDir}/w-${id}.png` })
  }
} finally {
  await browser.close()
  servers.stop()
}
