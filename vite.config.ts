import { defineConfig } from 'vite'

// GitHub Pages liefert ein Projekt-Repo nicht unter der Domain-Wurzel aus,
// sondern unter https://<user>.github.io/<repo-name>/. Deshalb müssen alle
// erzeugten Asset-Pfade dieses Präfix bekommen - sonst funktioniert das
// Deployment zwar lokal (npm run dev), aber nicht auf GitHub Pages.
// Auf Render (eigene Domain, Wurzelpfad) kommt VITE_BASE=/ aus render.yaml.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/3D-basics/',
})
