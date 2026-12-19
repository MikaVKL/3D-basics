# Nexus Arena – Hinweise für Claude (vorher "Dusk Arena"; Dateinamen, localStorage-Schlüssel `duskArena.*` und der Render-Dienst `dusk-arena-server` heißen noch so)

Browserbasierter Low-Poly-Multiplayer-FPS im Krunker.io-Stil: Three.js + Vite +
TypeScript (Client), Node.js + `ws` (Server). Architektur, Hosting und
Steuerung stehen in der [README](README.md) – hier nur, was man zum
Weiterarbeiten wissen muss.

## Arbeitsweise (vom Nutzer so gewünscht – bitte einhalten)

- **Kleine, einzeln testbare Schritte** statt vieler Änderungen auf einmal.
  Architektur- oder Design-Fragen erst kurz vorschlagen und abstimmen.
- **Im laufenden Spiel testen**, nicht nur kompilieren: Browser-Tests (siehe
  unten), Screenshots, bei Netzwerk-Änderungen mit mehreren Clients und
  simuliertem Ping. Fehler, die dabei auffallen, zuerst reproduzieren, dann
  an der Ursache beheben (keine Sonderregel obendrauf).
- **Nach jedem abgeschlossenen Schritt committen und pushen** – die Sitzung
  kann jederzeit enden, das Projekt darf nie kaputt liegen bleiben.
- **Branch:** `claude/modest-keller-5dphta` (nicht `main`). Nur von diesem
  Branch (und `main`) wird deployt.
- **Code-Kommentare auf Deutsch**, sparsam, nur wenn das WARUM nicht
  offensichtlich ist. Bestehenden Stil beibehalten (keine TS-Parameter-
  Properties: `erasableSyntaxOnly` ist an).
- **Commit-Messages auf Deutsch:** Titelzeile, dann Ursache/Fix bzw. was und
  warum, dann ein Abschnitt `Getestet:` mit den konkreten Testschritten und
  Messwerten (z.B. "vorher 66 Probleme, nachher 0").
- Antworten an den Nutzer auf Deutsch.

## Deployment (läuft automatisch bei jedem Push)

- **Client:** GitHub Pages über `.github/workflows/deploy.yml` →
  https://mikavkl.github.io/3D-basics/. Die Server-Adresse kommt aus der
  Repository-Variable `SERVER_URL` (`wss://dusk-arena-server.onrender.com`).
- **Server:** Render.com, kostenloser Tarif, Region Frankfurt, Blueprint
  `render.yaml`, baut bei jedem Push auf den Branch neu (Spieler fliegen dabei
  1–3 Min. raus und verbinden sich neu). Schläft nach ~15 Min. ohne Spieler.
  Umgebungsvariablen: `ALLOWED_ORIGINS`, optional `KILLS_TO_WIN`.
- Nach einem Update müssen Spieler die Seite neu laden. Bei inkompatiblen
  Protokolländerungen **`PROTOCOL_VERSION`** in `src/shared/protocol.ts`
  erhöhen – alte Clients sehen dann "Veraltete Version".
- Diese Arbeitsumgebung (Claude-Container) kann `*.onrender.com` und
  `mikavkl.github.io` nicht erreichen (Netzwerk-Policy); Deploy-Status über die
  GitHub-Actions-Logs prüfen.

## Code-Landkarte

- `src/shared/` – von Client UND Server importiert (kein Three.js/DOM):
  `protocol.ts` (Nachrichten, Version), `gameRules.ts` (Schild, Respawn,
  Spawn-Schutz, Rundenziel), `weapons.ts` (Waffenwerte: Schaden, Feuerrate,
  Magazin, Tempo, Streuung), `arenaLayout.ts` (Maße, Spawn-Punkte).
- `server/index.ts` – autoritativ für Leben/Schild/Tod/Respawn/Punkte/Teams,
  Treffer-Prüfung (Schütze meldet, Server rechnet Schaden nach der Waffe im
  letzten Zustand, Feuerrate per Token-Bucket), Runden, Team-Ausgleich,
  AFK/Geister-Entfernung. Läuft direkt als TypeScript (Node ≥ 22.18).
- `src/sound.ts` – synthetisierte Sounds (Web Audio, keine Dateien); Schritte/Landung
  mit Variation und Untergrund (Boden/Steg ab Fußhöhe 2 m), Nachladen je Waffe
- `src/music.ts` – Hintergrundmusik: synthetisierter, treibender Loop (140 BPM, a-Moll,
  16 Takte: Sechzehntel-Bass + Sub, scharfe Synkopen-Melodie, Kick auf jedem Schlag, Snare
  auf 2/4, 16tel-Hats, Snare-Wirbel vor dem Phrasenende, leiser Pad), `scheduleBar()` auch
  offline testbar; Einstellung "Musik" (Standard 50 %, wirkt zusätzlich ×0,5). Vorher
  ruhiger Synthwave bei 96 BPM (Nutzer: schneller/aggressiver)
- `src/effects.ts` – kurzlebige Effekte (Mündung, Funken, Zerfall), Kamera-Ruck
  und `SlideView` (Rutschen: Neigung + FOV, nur fürs Rendern)
- `src/weaponIcons.ts` – Waffen-Umrisse (SVG) für Kill-Feed und Waffenfeld
- **Zwei Gadget-Plätze** (Nutzerwunsch, weil die Karte Bewegung voraussetzt): **Taktik** (Taste G; Rauch- oder Blendgranate) und **Bewegung** (Taste F; Enterhaken oder Sprungpad), je eigene Wahl (`duskArena.gadget.tactic`/`.move`, altes `duskArena.gadget` wird für den passenden Platz übernommen), Abklingzeit (`GadgetSystem.cooldowns`), HUD-Zeile (`#gadget-hud`, `#gadget-hud-move`) und Touch-Button (`#gadget-button`, `#gadget-move-button` darüber). Vorgabe Rauch + Haken (Bewegung ist nie leer). `GADGET_SLOT`/`gadgetsOfSlot` in shared; `tryThrow(camera, team, slot)`; Server merkt `gadgetReadyAt` je Platz. Test-Kurzformen: `gadgets.gadget`/`cooldownRemaining`/`ready` folgen dem zuletzt per `setGadget` gewählten, `__dusk.throwGadget()` wirft dessen Platz, `__dusk.throwSlot('move')` den Platz ausdrücklich (Respawn setzt `gadget` zurück auf Taktik). `tests/gadget-slots.mjs`.
- `src/gadgets.ts` + `src/shared/gadgets.ts` – Gadgets (Taste G Taktik / F Bewegung, Touch-Buttons): Rauchgranate und
  Blendgranate (Auswahl im Waffenauswahl-Fenster als vier Aufklapplisten Primary/Secondary/Taktik/Bewegung, `Dropdown` in
  `loadoutScreen.ts`, Nutzerwunsch: ein Gadget je Platz, nicht alle; `GadgetPicker(root, slot)`,
  gilt ab dem nächsten Spawn; Abklingzeit je Platz, Rauch 25 s / Blend 30 s). Blendgranate:
  gleicher Wurf wie Rauch (prallt an Wänden ab), liegt nach der Landung 1 s und piept 4x (schneller werdend, blinkt; `armFuse`, `fuse` in shared; Nutzerwunsch: um Ecken werfen, Gegner können reagieren), dann Knall; jeder Client rechnet für SICH selbst
  (`blindDuration()`/`blindStrength()` in shared: Abstand ≤ 22 m, volle Wirkung bis 15° neben dem Knall, dann quadratisch
  abfallend bis 0 bei 70° (= Bildrand: außerhalb des Bildes fast nichts), max. 3 s, Schleier-Deckkraft 0,2+Faktor, freie
  Sichtlinie), weißer Schleier `#flash-overlay` (Verlauf x Stärke, `blindOpacity`). Trifft auch Werfer
  und Team (so gewollt). Server relayt nur (kein Zustand nötig). Neue Gadgets: ID + Werte in
  `shared/gadgets.ts`, Karte kommt von selbst, Icon in `GADGET_ICONS` (main.ts).
  Rauchgranate:
  Flug wird beim Werfer gegen die feste Welt gerechnet (`worldMeshes`, Wand/Decke prallen ab,
  fällt auf den Boden), Wolke = 640 Würfel (InstancedMesh, Retro-Pixel-Rauch, Radius 5 m, bis ~6 m hoch, 8 s; Nutzer: vorher 3,2 m/240 Würfel "man sieht noch zu viel"; Strahltest auf Augenhöhe 99,3 % -> 100 % geblockt, Auf-/Abschwellen; Kamera mitten drin = grauer Schleier `#smoke-overlay` nach `smokeDensity()`), Sichtsperre
  (Schüsse gehen durch), Abklingzeit 25 s, am Anfang jedes Lebens bereit. Anzeige im Waffenfeld
  (Touch: Restzeit auf dem Button). Online: Werfer schickt `gadget` (Start, Ziel, Flugzeit), Server
  (`handleGadget`) prüft Abklingzeit (±1 s), Startpunkt ≤ 3 m am Spieler, Weite, Flugzeit, lebt,
  keine Rundenpause, und gibt es an die anderen weiter; die lassen den Bogen + die Wolke am
  selben Ort nachspielen. Weitere Gadgets später (Schildwand).
  **Sprungpad** (`jump`, 30 s, Pad steht 20 s): gleicher Wurf, am Boden entsteht ein flaches Neon-Pad in Teamfarbe (`GadgetSystem.spawnPad`); **unsichtbare Mauern**: volle Wände (6 m) haben in der Kollision `WALL_COLLISION_TOP` 100 m (arena.ts),
  damit man per Pad nie über eine Wand kommt/auf einer Wandkrone landet; **Ausnahme:** Turmwände (5,5 m) und das Dach (6 m) des Zentralturms liegen darunter bzw. sind Struktur - auf dem Dach steht man;
  nur das EIGENE Team schleudert es hoch (`padAt` in der Hauptschleife -> `Player.launchFromPad`: Startgeschwindigkeit so, dass die
  Steighöhe `PAD_RISE` 4,4 m über dem Pad, überall gleich, KEINE unsichtbare Decke (Nutzerwunsch); Landen auf dem Pad
  schleudert wieder hoch, 0,5 s Pause). Platz: jede ebene Fläche (Boden, Stege, Kisten) mit 4 m freiem Raum über der
  Mitte UND rund um das Pad (`padSpotOk`), sonst abgelehnt mit Hinweis ohne Abklingzeit (alle Clients rechnen gleich). Server
  relayt nur; die Bewegungsprüfung braucht keine Anpassung (Guthaben 14 m hoch deckt 4,4 m ab, `tests/pad.mjs` simuliert 20 s Dauerhüpfen).
- **Enterhaken** (`grapple`, 4. Gadget, G, Abklingzeit 8 s + 1 s je Meter Zug (`grappleCooldown`, 11-28 s; Nutzer: war mit 10 s fester Zeit stärker als das Sprungpad); Nutzerwahl "Titanfall, die einfachste/sicherste Variante"): der Haken trifft sofort die erste Fläche im Fadenkreuz
  (Reichweite `GRAPPLE_REACH` 18 m, sonst "Kein Ziel in Reichweite" ohne Abklingzeit), dann zieht `Player.updateGrapple` die Körpermitte geradlinig mit
  `GRAPPLE_SPEED` 15 m/s zur Zielposition (Wand: 0,7 m davor, Füße ~1,3 m über dem Haken, damit man Kanten/Geländer überwindet, plus Stoß in die Wand;
  Boden: darüber; Decke: darunter). Normale Kollision bleibt, Ende bei Ankunft (< 0,7 m), 1,8 s, oder wenn man 0,25 s nicht vorankommt (Hindernis).
  Sprung, Tod und Spawn beenden den Zug; Schwung danach begrenzt (4 m/s waagerecht, 4 m/s steigend). Schießen/Wechseln während des Zugs erlaubt; **ein Treffer über 20 Schaden (`GRAPPLE_INTERRUPT_DAMAGE`; auch Server-Stand mit > 20 Verlust) unterbricht den Zug** (Gegenspiel, Nutzer-Balance). Seil =
  gestreckter Quader in Teamfarbe (`spawnRope`), beim Werfer solange der Zug läuft; die anderen bekommen die normale `gadget`-Nachricht (from = Auge, to = Haken,
  flight = Zugzeit; `velocity` 0) und zeigen das Seil von der Figur zum Haken. Server prüft wie bei allen Gadgets Abklingzeit (nach Strecke), Startpunkt, Reichweite
  (20 m), Zugzeit (<= 2,1 s). Die Bewegungsprüfung braucht keine Anpassung (`tests/grapple.mjs` simuliert Züge gegen `checkMovement`: 0 Fehlalarme).
  Nicht gebaut: Pendeln/Schwingen (zu fehleranfällig), Haken an Spielern.
- `src/sky.ts` – Abendhimmel-Kuppel (Farbverlauf), folgt der Kamera
- `src/surfaceTextures.ts` – Kisten-/Plattenmuster (Canvas, Graustufen x
  Palettenfarbe); `worldBox()` statt BoxGeometry, damit Muster nicht verzerren
- `src/decorations.ts` – Wandlampen, Rampen-Schilder A/B (reine Optik: nicht
  in solids/shootables, Schüsse gehen durch)
- **Skin-Changer** (`src/shared/skins.ts`: `SkinId` box/worker/banana; `characterModel.ts`, `public/models/*.glb`, Credits in `public/models/CREDITS.md`): Wahl im Waffenauswahl-Fenster (Spalte "Figur", `SkinPicker` in `loadoutScreen.ts`, gemerkt in `duskArena.skin`, gilt sofort, rein kosmetisch: alle Figuren haben dieselben Trefferflächen). Netz: `hello.skin`/Nachricht `skin` (optional, kein Protokollbruch), Server prüft die ID und schickt sie in `RosterEntry.skin`; `RemotePlayers.getSkin(id)` liest sie, bei Wechsel wird die Figur getauscht (`swapSkin`). `?skin=worker|banana` (alt: `?figur=`) überschreibt die Wahl für Tests. Worker = Skelett-Modell (2 verschmolzene Skinned Meshes, Laufanimationen nach Bewegungsrichtung), Banane = starres Modell ohne Skelett, dem `rigBanana` ein eigenes Skelett baut (Hüfte, 2 Beine, 2 Arme, Gewichte nach Lage der Punkte; `poseRig`: Beine schwingen nach zurückgelegtem Weg, Arme halten vorn/leicht angehoben, Atmen im Stand); auf 1,8 m skaliert (`prepareStaticModel`), Teamring am Boden + Schimmer, blickt nach +x -> `BANANA_YAW`. Hocke/Rutschen/Lehnen per Code (Stauchen/Kippen), Waffe: die Kastenmodelle folgen der Hand (`followHand`: Worker = Handgelenk `WristR`, Banane = Armspitze, `WEAPON_GRIP` = Punkt des Kastens in der Hand; nur der Ort folgt, die Lage bleibt waagerecht nach vorn; Kastenfigur unverändert am festen Platz). Neue Figur: ID in `skins.ts`, URL in `SKIN_URLS`, Karte in `SKIN_INFO` (loadoutScreen.ts). Offen: weitere Figuren. Lizenzen: laut Nutzer alles Free-Use (Credits-Datei). `tests/skin.mjs`, `tests/character.mjs`, Bilder `SKIN=banana node tests/character-shots.mjs <ordner>`.
- `src/playerAvatar.ts` – Spielerfigur: `root` sichtbar, `mesh` (Körper-Kapsel)
  und `headMesh` (Kopf-Box, `userData.headshot`) unsichtbare Trefferflächen.
  Look: fast schwarze Rüstung (Weste, Helm) mit Leuchtteilen in Teamfarbe
- `src/minimap.ts` – Minimap rechts oben (Norden oben): Grenzen und Zeichnung aus
  `arena.solids` + `arena.ramps`, Pfeil für dich, Punkte für dein Team
- **Lehnen** (`player.ts`, `updateLean`): Q links, E rechts, **Umschalter** auch am Rechner (Nutzerwunsch: Taste lehnt, nochmal Taste richtet auf, andere Seite wechselt direkt; Tastenwiederholung zählt nicht; Zustand = `player.leanTarget`; neues Leben/Menü richten auf). Die Kamera liegt seitlich versetzt
  (`leanApplied`, 0,45 m), Körper/Kollision/Netz-Position bleiben am Körper: `update()` zieht den Versatz
  zuerst ab und setzt ihn am Ende neu; `getNetworkState()` zieht ihn ab. Kippen ~12° über
  `SlideView.apply(..., lean)` (nur beim Zeichnen). Wand: Kamera hält 0,12 m Abstand (`leanClearance`).
  Lehnen verhindert Sprinten (man läuft gelehnt mit 75 % Tempo weiter, Nutzerwunsch), nur Rutschen beendet es. Wer `camera.position` direkt setzt: `spawn()`/`moveTo()`.
  Touch: Tasten `#lean-left-button`/`#lean-right-button` links in der Mitte, **Umschalter** (Nutzerwunsch: Tippen lehnt,
  nochmal Tippen richtet auf, andere Seite wechselt direkt; neues Leben/Menü setzen zurück über `resetTouchLean`).
- `src/network.ts` (Verbindung, join/leave), `src/remotePlayers.ts`
  (Interpolation auf der Uhr des Absenders), `src/player.ts` (Bewegung und
  Kollision: Boden über die ganze Standfläche, Deckenkollision, "nur tiefer
  hinein blockiert"), `src/arena.ts` (Level-Geometrie).
- Nur im Dev-Build: `window.__dusk` (player, network, remotePlayers, camera,
  weapon, arena, lookControl, hitFeedback, renderer, ...) für Browser-Tests;
  `renderer.info.render.calls` = Draw Calls (Leistung).

## Tests

Einmalig: `npm run test:setup` (installiert Playwright + ws in `tests/`,
getrennt vom Hauptprojekt, damit das Hosting keine Browser-Pakete lädt).
Die Tests starten Vite und Spielserver selbst auf eigenen Ports (5199/8099).

- `npm run test:movement` – Kisten (1,4 m ja, 2,4 m nein), Rutschen, Bunny-Hop (+5 %), Schwung, kein Nachgleiten (auf der freien Bahn z = 10)
- `tests/nexus.mjs` (in `npm test`) – Karte Nexus: 8 freie Spawns, beide Rampen auf den Ring, Ring und Brücke begehbar, Turmtüren, Dach nur mit Pad/Haken, Bunker-Dach per Haken, 150 Läufe mit Pad/Haken/Sprint nie hinaus
- `npm run test:stuck -- [spieler] [sekunden] [seed] [duckanteil]` –
  Fuzz-Test gegen Steckenbleiben (deterministisch pro Seed). Nach jeder
  Änderung an Kollision oder Level-Geometrie laufen lassen, mehrere Seeds.
- `npm run test:mp` – zwei Browser: Beitritt, Sync, Treffer, Kill, Respawn,
  Leuchtspuren, Tabelle. `node tests/multiplayer.mjs --long` zusätzlich
  Menü-Austritt, eingefrorener Tab, AFK (~2,5 Min.).
  Mit Ping: `SIMULATED_LATENCY_MS=150 SIMULATED_JITTER_MS=30 npm run test:mp`.
- `npm run test:sound` – jeder Sound hörbar (Offline-Rendering) und an
  den richtigen Ereignissen (Schuss, Treffer, Kill, Sprung, Schritte, ...)
- `npm run test:avatar` – Spielerfigur: Laufanimation, Duck-Pose (weich, bleibt
  am Boden), Rutsch-Pose, eigene Rutsch-Sicht (FOV/Neigung), Tod
- `npm run test:effects` – Mündungsleuchten, Funken, Todeseffekt, Kamera-Ruck
- `npm run test:tracer` – Laserstrahl: Kern + Schein in Teamfarbe, 0,2 s mit
  weichem Ausblenden, aufgeräumt, fremde Strahlen rot/blau
- `npm run test:aim` – Zielen (rechte Maustaste halten): Zoom je Waffe, Empfind-
  lichkeit folgt dem Zoom, halbe Streuung, 75 % Tempo, kein Sprint, Waffe
  mittig, Abbruch bei Nachladen/Messer/Tod, Einstellungs-Blickfeld als Basis
- `npm run test:reload` – Nachladen/Wechsel: Töne (Magazin raus am Start, rein
  am Ende der Nachladezeit, Zieh-Ton am Tiefpunkt, Klick beim Abdrücken im
  Nachladen), Animation (Kippen, zweiphasiger Wechsel mit Modelltausch)
- `npm run test:headshot` – Kopftreffer 2× (auch geduckt), Schadenszahlen,
  Ton, Kill-Feed-Markierung und -Dauer
- `npm run test:balance` – Waffen-Balance (reine Rechnung): DPS und Zeit bis zum Tod je Waffe
  auf 5/20 m, prüft u. a. MP nah nicht schneller als Pistole, Falloff, Kopftreffer-Verhältnis
- `tests/damage-numbers.mjs` (in `npm test`) – Schadenszahlen auf Distanz: Einzelschuss rechnet den Schadensabfall wie der Server
  (`damageFactor` in `Weapon.applyHit`, MP auf 14 m zeigt 6 statt 7), Anzeige als ganze Zahl (Shotgun zeigte z. B. 12.878882419472053)
- `npm run test:gadget` – Rauchgranate: Wurf per G, Abklingzeit 25 s und Anzeige, Flug, Wolke und
  Landeton, Sichtsperre (Strahl durch die Wolke), 8 s Dauer, Wandwurf fällt auf den Boden,
  tot = kein Wurf, Respawn = bereit. `tests/gadget-net.mjs` (läuft mit): andere sehen Wurf/Wolke am
  selben Ort, Server lehnt Abklingzeit, zu weites Ziel, falschen Startpunkt, Flugzeit, Tote ab
- `tests/flash.mjs` (in `test:gadget`) – Blendgranate: Gadget-Karten im Menü (passt in 5 Bildschirmgrößen),
  Dauer nach Winkel/Abstand, Rücken/zu weit/Wand = keine Wirkung, Ausblenden, Wurf per G, online geblendet
- `tests/flight.mjs` (in `test:gadget`, `npm test`) – Flugbahnen: je Gadget eigene Wurfwerte (`throwSpeed`/`throwLift` in shared: Rauch Lob 13/0,5, Blend schnell+flach 19/0,1, Pad 15/0,22), gleicher Wurf = gleiche Bahn, Abprall an Wänden (`BOUNCE` 0,45), B spielt dieselbe Bahn wie A. Der Wurf schickt `velocity` mit (optional im Protokoll, Server prüft Betrag); jeder Client rechnet den Weg selbst (`simulateFlight`, `spawnRemoteFlight`), weicht der Landepunkt > 1,5 m vom gemeldeten ab, gilt der gemeldete mit einfachem Bogen
- `tests/grapple.mjs` + `tests/grapple-net.mjs` (in `npm test`) – Enterhaken: kein Ziel = kein Zug, Zugzeit = Entfernung/15, Abklingzeit, Sprung/Tod beenden, Steg erklimmen (Fuß 2,8 m), Fuzz 200 Würfe (nie außerhalb, nie > 1,9 s), Server-Bewegungsprüfung, Seilform, online sieht B das Seil am selben Haken, Server lehnt Abklingzeit ab
- `tests/pad.mjs` (in `test:gadget`) – Sprungpad: Wurf, Pad am Boden, Start ~4,4 m (nie über 4,8), Gegnerteam nutzt es nicht, Platzregeln (Steg, Stegrand, Kiste), abgelehnter Wurf kostet nichts, Fuzz 60 Starts nie außerhalb der Karte, online sichtbar, Bewegungsprüfung ohne Fehlalarm
- `tests/lean.mjs` (in `npm test`) – Lehnen (Q links / E rechts, Umschalter): 0,45 m seitlich + ~12° Kippen, weich, Wand stoppt die Kamera, 75 % Tempo, Sprint/Rutschen/Tod beenden es, Netzwerk-Position ohne Versatz
- `tests/lean-net.mjs` (in `npm test`) – Lehnen online: B sieht A's Lehnwert, Kopf-Kasten ±0,45 m, Treffer nur auf den neuen Kopfort, Server begrenzt gefälschte Werte
- `tests/lean-muzzle.mjs` (in `npm test`) – Strahl-Start am gezeichneten Lauf beim Lehnen (Kamera kippt nur beim Zeichnen, `Weapon.renderedMuzzle` dreht den Lauf um dasselbe Kippen: vorher 8,3-8,8 cm daneben)
- `tests/wall-close.mjs` (in `npm test`) – dicht vor Wand/Kiste: steckt die Mündung im Hindernis (Mündung liegt 0,9-1,15 m vor, 0,3 m rechts der Kamera), schlägt der Schuss dort ein statt vorbeizugehen (Pistole/Gewehr/Shotgun); im Freien unverändert
- `tests/remote-muzzle.mjs` (in `npm test`) – Schüsse anderer: Strahl/Mündungsfeuer starten am Lauf der Figur (`PlayerAvatar.getMuzzleWorldPosition`, `BARREL_TIPS` je Modell = Vorderkante der Waffenteile), nicht an der Ego-Mündung des Schützen; Laufende bei allen 6 Modellen < 3 cm von der Kante
- `npm run test:loadout` – Waffenauswahl online: Server kennt das Loadout (hello), ersetzt nicht
  gewählte Waffen, Schaden nach der gültigen Waffe, neue Wahl erst ab dem nächsten Spawn
- `tests/respawn-alive.mjs` (in `npm test`) – Respawn ohne Tod (Rundenstart, Team-Ausgleich, Wiederbeitritt): Client beginnt wie der
  Server ein neues Leben (neue Waffenwahl, volle Magazine, Gadgets bereit; `wasAlive = false` in `onRespawn`/`onWelcome`),
  B sieht A's echte Waffe, Schaden passt dazu
- `npm run test:smg` – Maschinenpistole: Taste 7, 14 Schuss/s, Streuung wächst schneller als
  beim Sturmgewehr, Tempo 105 %, Töne, Server 8 je Treffer + Ratenlimit
- `npm run test:heavy` – Schwere Pistole: Taste 6, 45 Schaden, 0,5 s Feuerpause, Töne, Server 45/90
- `npm run test:sniper` – Sniper: Zoom 18,75°, Linsenbild statt Waffe/Fadenkreuz, Streuung
  hüfte 0,05 / gezielt 0, 70 Körper, Server 70/140 auf 60 m, Knall- und Repetierton
- `npm run test:shotgun` – Shotgun: 8 Strahlen, 64 Schaden nah in einer Meldung, Schadens-
  abfall nach Entfernung, Server rechnet Körner/Entfernung nach, begrenzt gefälschte Körnerzahl
- `npm run test:weapons` – Wechsel (1/2/3, Mausrad), Munition je Waffe,
  Nachladen, Dauerfeuer, Streuung, Tempo, Messer-Reichweite, Respawn,
  Server-Schaden/Ratenlimit/Reichweite, Waffe/Töne bei anderen, Kill-Feed-Symbol
- `npm run test:bots -- [bots=4] [sekunden=180]` – Bot-Dauertest zur
  Fehlersuche (nicht in `npm test`): Bots spielen gegeneinander, dazu
  Störungen (Menü, Neuladen, Hintergrund, eingefroren) und ein Fuzz-Bot mit
  kaputten Nachrichten; prüft Invarianten (Leben/Munition/Tempo, Punkte und
  Tabelle bei allen gleich, Positionen, Sichtbarkeit, Steckenbleiben,
  Speicher, Server-Fehler). Auch mit Ping laufen lassen. Gibt je Spawn-Punkt
  aus, wie oft man kurz nach dem Spawn getroffen wird/stirbt.
- `npm run test:touch` – Touch-Steuerung (Handy-Emulation): Ducken-Button
  halten = ducken/rutschen, loslassen = aufstehen; Schießen halten + wischen =
  zielen; Sprung halten = weiterhüpfen; Zielen-Button antippen = zielen an/aus
- `tests/fps.mjs` (in `npm test`) – FPS-Anzeige im Statusfeld (neben dem Ping, grün/gelb/rot ab 45/25), Wert = echte Frames. Zeigt Testern, ob Lag = Bildrate oder Verbindung
- `npm run test:ping` – Ping-Anzeige: Messwert (auch mit 200 ms simuliert),
  Farbe, ausgeblendet ohne Verbindung, Ping-Spalte in der Tab-Tabelle,
  Spielerliste bei stabilem Ping selten verschickt
- `npm run test:background` – Hintergrund-Tab: Zustand versteckt ~1/s statt
  20/s, danach wieder volle Rate, Spieler bleibt für andere sichtbar
- `tests/afk.mjs` (in `npm test`) – AFK-Erkennung mit rohen WebSocket-Clients (`AFK_TIMEOUT_MS` per Umgebung verkürzt): Stillstand und
  Rundungsrauschen = raus, langsames Umschauen (9°/s) und Schleichen = bleibt (Vergleich gegen `activityState`, den Zustand der
  letzten erkannten Aktivität, nicht gegen den vorigen Tick)
- `tests/payload.mjs` (in `npm test`) – kaputte Verbindungen: ungültiger WebSocket-Frame und 1-MB-Nachricht beenden nur die eigene
  Verbindung (`socket.on('error')` im Server ist Pflicht: ohne ihn beendet jeder Protokollfehler eines Clients den Serverprozess;
  `maxPayload` 4096 Bytes, echte Nachrichten haben ~300)
- `npm run test:movement-check` – Prüf-Logik der Server-Bewegungsprüfung mit
  24000 echten Zuständen (0 Fehlalarme bei Ping/Bündelung/Hintergrund-Tab)
  und simulierten Cheats (Teleport, Speedhack, Fliegen)
- `npm run test:movement-enforce` – im Spiel: normales Laufen/Rutschen/Springen
  ohne Korrektur, Teleport wird zurückgesetzt (andere sehen ihn nie an der
  Fake-Stelle), wiederholt = Rauswurf ins Menü
- `npm run test:connection` – Verbindungswarnung: nie im normalen Spiel (auch
  mit Ping), erscheint bei eingefrorenem Server (SIGSTOP), verschwindet danach,
  Spiel läuft weiter; Server erst später erreichbar bzw. Neustart: Abblenden +
  Hinweis beim Beitritt, Hinweis bei Verbindungsverlust, keiner beim Menü
- `npm run test:hud` – HUD: Lebensanzeige (Werte, Aufblitzen bei Schaden,
  Pulsieren ab 30 Leben, nicht bei Tod/Respawn), Waffenfeld (Nachlade-Balken,
  leeres Magazin), Fadenkreuz (Lücke = echte Streuung, Messer-Ring)
- `npm run test:menu` – Pausenmenü: Weiter/Einstellungen, Zurück, Klick daneben,
  Wiederkehr nach ESC
- `npm run test:minimap` – Karte: Ausschnitt aus den Arena-Daten, Wand/Kiste/Steg
  gezeichnet, neues Objekt außerhalb weitet den Ausschnitt, eigener Pfeil,
  OBEN/UNTEN, nur Teamkameraden (Gegner nie), andere Etage gedimmt
- `npm run test:roundstats` – Rundenende: Statistik-Liste (Stern, Teamfarben,
  Kills/Tode/Kopftreffer, eigene Zeile), Nachzügler sehen sie, nächste Runde
  startet bei 0
- `npm run test:settings` – Einstellungen: Regler (Empfindlichkeit 0,3-8×,
  Blickfeld 60-110°, Lautstärke 0-100 %) wirken sofort, Rutschen +7° auf das
  gewählte Blickfeld, Minimap an/aus (Haken, Taste N), gemerkt im Browser,
  kaputte Speicherwerte, Zurücksetzen
- `npm run test:layout` – keine HUD-Überlappungen in 6 Bildschirmgrößen
  (Rechner bis kleines Handy quer, online mit langem Status/Kill-Feed),
  Handy hochkant zeigt "Gerät drehen". Nach jeder HUD-Änderung laufen lassen.
- `npm run test:contrast` – Erkennbarkeit: rote/blaue Figur vor Kiste, Wand,
  Boden, Weite; Farbabstand ΔE (Median >= 28, schwächstes Fünftel >= 20).
  Nach jeder Änderung an Farben, Licht, Materialien oder Deko laufen lassen.
- `node tests/topdown.mjs [ordner]` – Draufsicht der Arena (Norden oben,
  Meterraster, Spawns S0..S7) als `topdown.png` und `topdown-unten.png` (ohne
  obere Ebene). Für Abstimmungen über Kartenänderungen mitschicken.
- `node tests/sightlines.mjs [raster=1.5]` – Sichtlinien-Messung (Werkzeug, nicht in `npm test`): Standpunkte im Raster auf
  allen begehbaren Flächen, freie Sicht Auge -> Auge je Paar, Verteilung der Sichtweiten Nexus gegen Skyline (Sniper-Frage).
  Nach Kartenumbauten neu laufen lassen.
- `npm test` – alles Schnelle hintereinander.

Stolperfallen bei Headless-Tests:
- Headless-Chromium rendert mit Software-WebGL nur ~5–20 FPS – Glätte nie
  über Frame-Abstände messen, sondern Physik direkt über `player.update(dt)`
  oder Interpolation mit Zeitstempeln.
- Unter Pointer Lock schickt jeder Klick ein synthetisches Mausereignis, das
  `LookControl` die Kamera zurückdrehen lässt – zum Zielen `lookControl.euler`
  mitsetzen und im selben `evaluate` schießen (siehe `shootAt` in `tests/lib.mjs`).
- `Escape` gibt den Pointer Lock headless nicht frei → `document.exitPointerLock()`.
- Frisch beigetretene Spieler haben 2 s Spawn-Schutz – vor Treffer-Tests warten.
- Bei mehr als ~4 Browsern sinkt die Bildrate auf 4–10 FPS; fremde Spieler
  erscheinen dann entsprechend später (bei 33 FPS ~150 ms, bei 5 FPS ~600 ms).
  Der Bot-Test rechnet das ein (Weg mit Zeitstempeln) – kein Spielfehler.
- Läuft auf 5199/8099 schon etwas, bricht `startServers` mit Meldung ab
  (früher testete man unbemerkt gegen einen verwaisten Vite). Aufräumen mit
  `pkill -f "[v]ite.js --port 5199"` (das `[v]` verhindert, dass pkill die
  eigene Shell trifft).
- Der Container wird gelegentlich neu gestartet; manuell gestartete
  Dev-Server laufen dann nicht mehr.

## Getroffene Entscheidungen (nicht wieder "reparieren")

- **Karte "Nexus"** (`src/arena.ts`, Maße/Spawns in `shared/arenaLayout.ts`; ersetzt auf Nutzerwunsch die alte Karte komplett, "für die Gadgets
  gebaut"; die alte Karte steht nur noch in der Git-Historie): quadratisch 56 m, Außenwände 6 m (`kind: 'wall'` über 5,9 m bekommt die unsichtbare
  Kollisionshöhe `WALL_COLLISION_TOP`, damit man per Pad nie hinausfliegt). Punktsymmetrisch (180° um die Mitte).
  **Zentralturm** (12 x 12 m, Wände 5,5 m, hohl, vier 3-m-Türen, Mittelblock 2,4 m) mit **flachem Dach auf 6 m** (Struktur, nicht Wand: man steht darauf; Deckungskisten
  1,2 m darauf): zu Fuß unerreichbar, nur per Enterhaken (Dachkante anvisieren) oder Sprungpad vom **Sims** (3 m breiter Ring um den Turm auf 2,8 m).
  **Laufsteg-Ring** auf 2,8 m an allen vier Außenwänden (3 m breit, Geländer innen, Stützen alle 8-16 m), **vier Brücken** (2,5 m breit, auf den Achsen) vom Ring
  zum Sims, **zwei Rampen** (Nordwest und Südost, 10 m, Seitenwände beidseitig) als Zugang ohne Fähigkeit. **Vier Eck-Bunker** (7,5 m, Mitte (±16, ±16), hohl, je
  zwei Türen zur Mitte, Dach auf 4 m, Deckung innen). Dazu Kisten (1,4 und 2,4 m) in Paaren und vier 6-m-Neon-Säulen (Haken-Anker). 8 Spawns (je zwei
  an jeder Seite zwischen Rampen und Bunkern, noch keine Bot-Messung der Einsehbarkeit). Pad-tauglich sind alle Flächen mit 4 m freiem Raum darüber (nicht
  unter Ring, Brücken, Sims, Bunkerdach). Freie Gassen für Tests: Bahn z = 10 (x -18..21) und Bahn x = -14 (z 8..-12); Dummies stehen bei (-14, 0,8, -6) und (14, 0,8, 6).
  Nach Änderungen an der Karte: `node tests/nexus.mjs`, `stuck-fuzz` (mehrere Seeds), `topdown.mjs`.
  Bekannt: stuck-fuzz meldet bei 2000 Läufen vereinzelt (~3) "ohne Sprung hochgezogen" an den Rampen (Hochspringen auf die Rampenfläche, Engine-Verhalten ohne Folgen).
- **Schwinghaken (Prototyp, Nutzeridee)** (`swing`, Bewegungs-Platz, Taste F; Ersatz für den Zughaken, nicht zusätzlich): nur auf der Testkarte `?map=skyline` wählbar (`PROTOTYPE_GADGETS`, `gadgetsOfSlot(slot, prototypes)`), der Server lehnt ihn ab. F hängt ein (`GadgetSystem.trySwing`: erste Fläche im Fadenkreuz, `SWING_REACH` 24 m, sonst "Kein Ziel in Reichweite"), nochmal F löst das Seil; **keine Abklingzeit**. Physik in `Player` (`startSwing`/`applySwingRope`): Seillänge = Abstand beim Einhaken, die Körpermitte bleibt höchstens so weit vom Anker, die Geschwindigkeit nach außen entfällt (Pendel), in der Luft keine Reibung und leichtes Lenken (`SWING_STEER`), Ducken holt das Seil ein (`SWING_REEL_SPEED`, min. 3 m), Sprung in der Luft oder Landung lösen das Seil (Sprung vom Boden bleibt eingehängt), Tempo gedeckelt (`SWING_MAX_SPEED` 14 m/s waagerecht, 9 m/s steigend; die Bewegungsprüfung erlaubt 16,25). Seil wie beim Zughaken (`spawnRope`, bleibt solange `isSwinging`). Noch offen: Anzeige für andere Spieler/Server, Seil durch Wände, Gefühl an Wänden. `tests/swing.mjs`.
- **Friendly Fire** (Nutzerwunsch "momentan", Score egal): Server-Schalter `FRIENDLY_FIRE` (Standard **an**, `FRIENDLY_FIRE=off` bei Render schaltet es aus); `handleHit` lässt Teamkameraden treffen, ein Teamkill zählt nicht für den Team-Punktestand (kein Rundenende durch Teamkills, `shooter.kills`/`deaths` zählen). Der Server meldet es im `welcome` (`friendlyFire?`, optional, kein Protokollbruch), der Client setzt `Weapon.friendlyFire` (Schuss, Schrot, Messer; offline aus, bei Verbindungsverlust zurück auf aus). `tests/friendly-fire.mjs`.
- **Testkarte "Skyline"** (`src/arenaSkyline.ts`, nur über Adresse `?map=skyline`, nur offline, normale Spieler sehen sie nie; Entwurf als Skizze v2 mit Nutzer besprochen): drei Hochhäuser (A/B 18 m, Mitte C 20 m) ohne Boden dazwischen, Hallen darunter (Boden 12 m, Spawns innen), Rampe Halle -> Dach, Skybridge (mittig, gerade, innen) plus je eine offene Außenterrasse mit Reling (A -> C Nordseite, C -> B Südseite: aus der Nordwand der Halle hinaus, an der Außenseite entlang, durch die Nordwand der Mitte hinein; auf der Rampenseite der Halle ist die Wand frei; der Flankengang mit Z-Knick wurde auf Nutzerwunsch wieder durch die Terrasse ersetzt), Stege (Rampe 18 -> 20 m), Atrium in der Mitte, hängende Container (Oberseite 16 m) an Kränen, Funkmasten, Werbetafeln; punktsymmetrisch (`box(..., {sym})`). **Fenster** (14 + je 3 Scheibenöffnungen an den Skybridges; `windowedWall`, 2 m breit, Brüstung 1 m, Öffnung nur 1,2 m hoch: geduckt auf der Brüstung ist der Kopf 1,3 m hoch, man kriecht nicht hindurch; Fenster versetzt, damit kein Durchschuss von Halle zu Halle; Skybridge-Scheiben selbst folgen). Absturz unter `SKYLINE_FALL_Y` (-20 m) = neu am Spawn (`Player.groundLevel = -Infinity`), **Flugmodus mit H** (`Player.flying`, Leertaste hoch, Ducken runter, Shift schneller). **Look: Tageslicht, helle Texturen, kein Lasertag-Neon** (Nutzerwunsch, `SKYLINE_LOOK`; ob Nexus auch so werden soll, ist offen). **Politur (Nutzer: Punkte 1-4 dann Texturen):** Spawns in den Hallen weit auseinander, Kisten in Halle (Westhälfte), Mitte, Skybridge, je drei Pflanzkübel (1,1 m) auf den Terrassen (keine gerade Bahn mehr: `tests/skyline.mjs` läuft Wegpunkte ab, `__route`). **Texturen** (`surfaceTextures.ts`, eigener Satz nur für Skyline, Nexus unverändert): Beton (Körnung, Fugen, Schrauben), Bodenfliesen als Auflage ohne Kollision (`floorOverlay`/`floor()`), Holzkiste mit Maserung, Stahl (Reling/Masten/Kran, `look: 'metal'`), rostrotes Wellblech (Container); Draw Calls 25. `node tests/skyline-shots.mjs [ordner]` macht Bilder von 8 Standpunkten, `node tests/topdown-skyline.mjs` die Draufsicht (Schnittebene statt Ausblenden, weil verschmolzen gezeichnet wird). **Look** (`SKYLINE_LOOKS`, Wahl über `?look=`, Standard **hafen** = Nutzerwahl: dunkler Stahl-Anthrazit, helle Böden, gelbe Kisten, orange Container; Vorlagen `beton`/`weiss`/`sand`/`pastell` bleiben zum Vergleichen; Vorlagen mit `clean` nutzen lackierte Paneele/Fliesen ohne Schrauben und Schlieren, weil der alte Beton nach Baustelle aussah). **Stützen und Auflager** (reine Optik, keine Kollision, `box(..., { visual: true })` und `strut()`): Träger + V-Streben unter Skybridge, Terrassen (Randträger, Konsolen, Gitterträger über der Lücke) und Steg A -> C, Kran mit Fußplatte/Knotenblech/zweitem Seil, Mastfüße, Ausleger der Werbetafel. Noch offen: Farbstreifen/Sockel, Lampen, Schilder. Noch nicht: Glasscheiben, Online/Server (Bewegungsprüfung und Grenzen kennen die Höhen nicht), Minimap, Kartenwahl beim Serverstart. `tests/skyline.mjs`.
- **Teamauswahl** (erster Schritt nach "Starten", `#menu-team`, `src/main.ts`): Karten Rot / Blau / Automatisch mit Spielerzahl je Team (Server-Endpunkt `GET /teams` -> `{red, blue, max}`, alle 3 s neu geholt, `NetworkClient.fetchTeamCounts`). Wunsch geht in `hello.team` (optional, kein Protokollbruch); `pickTeam(preferred)` erfüllt ihn nur, wenn der Abstand danach höchstens `MAX_TEAM_GAP` (2) beträgt (1 gegen 3 geht, 0 gegen 3 nicht; sonst kleineres Team); der Team-Ausgleich (`balanceTeams`) greift erst ab Abstand 3, Automatisch nimmt immer das kleinere Team. Gemerkt in `duskArena.team`. Teams stehen in `src/team.ts` (`TEAMS`, `TeamColor`); eine dritte Farbe/andere Farben bräuchten neue `Team`-Werte, Server-Zähler (`teamSizes`/`Scores`), Kontrast-Test und Figur/Waffe. Team-Wechsel mitten im Spiel gibt es nicht. `tests/team-select.mjs`; `play(page, { team })` wählt in Tests.
- **Draw Calls** (`bakeStaticParts` am Ende von `buildArena`): alle festen Meshes werden je Material zu einem Mesh, alle Kantenlinien zu einem LineSegments verschmolzen (Nexus: 163 -> 29 Aufrufe, Budget <= 60 Arena, gesamt <= 150 / 100 k Dreiecke). Die Einzelteile bleiben für Kollision/Schüsse/Minimap/Gadget-Welt, werden aber über `material.visible = false` nicht mehr gezeichnet (NICHT `object.visible`: `weapon.ts` filtert Treffer danach). Neue statische Teile in `buildArena` werden von selbst verschmolzen; bewegliche Teile gehören nicht in `arena.group` vor dem Bake. `node tests/drawcalls.mjs` misst an vier Blickpunkten.
- **Menü-Button (Touch)**: Zahnrad oben links (`#menu-button`, in
  `#touch-controls`), öffnet das Pausenmenü (Touch hat kein ESC); sitzt rechts neben dem Waffenfeld
  (oben links, fest 160 px breit). Am Rechner nicht sichtbar.
- **Schuss dicht an der Wand** (Nutzerbug: "man schießt durch Wände"): Der Schuss geht von der Kamera aus, die Mündung liegt aber
  0,9-1,15 m davor; steht man dicht an einer Kante, steckt sie im Hindernis. `Weapon.muzzleBlocker()` prüft den Weg
  Kamera -> Mündung; trifft er eine Wand/Kiste (keine Spieler), schlägt der Schuss dort ein (Marker, kurze Leuchtspur ab
  Kamera, an andere gemeldet). Nebenwirkung gewollt: dicht an einer Ecke kann man nicht an ihr vorbei schießen, solange die
  Waffe in der Wand stünde. Waffe zurückziehen (Viewmodel) wäre eine mögliche Verfeinerung, nicht gebaut.
- **Eigene Waffe in Teamfarbe**: Leuchtteile der Ego-Waffe (`WeaponView.setTeamColor`) folgen `weapon.shooterTeam` (Rot/Blau, auch bei Teamwechsel) - gegen Verwechslung mit dem Gegner.
- Ducken wird überall gehalten, auch auf Touch (Nutzerwunsch, kein Umschalter):
  Rutschen nur, solange gehalten.
- Punktetabelle per Tab gedrückt halten bzw. Tippen auf den Punktestand –
  so lassen.
- Zeiten: Menü/Hintergrund → nach 20 s raus, eingefrorener Tab → 15 s,
  AFK → 90 s. Runde: erstes Team mit 20 Kills, 10 s Pause (Rundenstatistik).
- Treffer: "was der Schütze sah, zählt" (keine Server-Sichtlinienprüfung).
- Fadenkreuz zeigt nur echte Streuung (Sturmgewehr-Dauerfeuer), nicht Laufen/
  Springen - die beeinflussen die Treffsicherheit nicht.
- Handy hochkant: nur Hinweis "Gerät drehen" (Buttons + HUD passen nicht).
- Kisten sandbraun statt orange (zu nah an Team Rot, messbar schlechter
  erkennbar). Farben in `src/palette.ts`.
- Beitritt zur Online-Runde (auch automatisch, wenn der Server erst aufwacht
  oder neu startet) setzt einen an einen Spawn - mit kurzem Abblenden und
  Hinweis, sonst wirkt es wie ein zufälliger Teleport (Nutzer-Bugmeldung).
- Kopftreffer = 2× Schaden; Schadenszahlen bei jedem Treffer (Kopf rot),
  Kill-Feed markiert Kopftreffer-Kills und zeigt Einträge 6 s.
- Waffen (abgestimmt): 1 Pistole (20, 5/s, 12er, Tempo 100 %),
  2 Sturmgewehr (12, 10/s auto, 30er, 92 %, Streuung ab dem 4. Schuss, **mehr Bloom auf Nutzerwunsch** "man soll teilweise wirklich zielen müssen": +1,0 cm/m je Schuss bis 6,0 cm/m (vorher 0,6 bis 3,5); Salven bleiben genau, Dauerfeuer trifft auf 15 m ~71 %, 25 m ~46 %),
  3 Messer (50, 2/s, 2,5 m, 115 %, Kopf auch 2x; Zielhilfe: Strahlen-Ringe bis
  ~14° um das Fadenkreuz + 0,2 s Trefferfenster nach dem Klick, damit der Stich
  auch ohne perfektes Zielen/Timing trifft - wichtig für Touch). Wechsel 0,3 s, Respawn mit
  Pistole. Server prüft Reichweite je Waffe (+2 m Zuschlag für Verzögerung).
  **Geplant (abgestimmt, in dieser Reihenfolge):** Shotgun (fertig, **nach Nutzerrückmeldung "nicht so gut" gebufft**: 8 Körner x 10 = 80, Kegel 0,055, Faktor
  1 bis 7 m, linear auf 0,2 bei 20 m (vorher 8 x 8, 0,07, 5..16 m, 0,15), 6er-Magazin, 0,83 s; Zwei-Schuss-Kill bis ~9 m auch mit ein paar Fehlkörnern; `hit`-Nachricht mit
  `pellets`/`headPellets`, Server begrenzt auf die Waffe und mindert nach Entfernung;
  andere sehen nur einen Strahl je Schuss), Sniper (fertig, Taste 5: 70, Kopf 140,
  1,25 s, 5er, Zoom 0,25 mit Linsenbild-Overlay `#scope` (nur der Kreis scharf; Rand,
  Fadenkreuz per CSS, der unscharfe/abgedunkelte Außenbereich in WebGL: `renderFrame()` in
  main.ts rendert die Szene klein (1/6) in ein Render-Target und zeichnet es per Vollbild-
  Shader außerhalb des Kreises; Einstellung "Scope-Unschärfe" schaltet auf nur abgedunkelt.
  Vorher `backdrop-filter` und Canvas-Kopie - beides kostete Bildrate), Waffe blendet beim Zielen aus, Hüftfeuer streut 0,05 rad (`hipSpread`, schwindet mit dem Zielen), Tempo 85 %,
  Reichweite 150 m), schwere Pistole
  (fertig, Taste 6: 45, Kopf 90, 0,5 s, 7er, 1,8 s Nachladen, Tempo 97 %), Maschinenpistole
  (fertig, nach Nutzerrückmeldung "zu stark, Pistole sinnlos" abgeschwächt: 7, 12/s auto,
  25er, 2 s Nachladen, Reichweite 50 m, Tempo 103 %, Streuung 0,018/Hitze bis 0,1 (vorher 0,012/0,07, Nutzerwunsch mehr Bloom),
  Schadensabfall 8..30 m auf 45 %; nah langsamer als die Pistole (TTK 1,42 s gegen 1,20 s),
  dafür automatisch und mobil; `npm run test:balance` hält die Verhältnisse fest). Zielgeschwindigkeit je Waffe `aimSpeed` (1/s): Sniper 3
  (~0,33 s bis zum Linsenbild), Schwere Pistole 7, Sturmgewehr/Shotgun 8, Pistole/Messer 9,
  MP 10; Abzielen 1,6x schneller;
  **Waffenauswahl** (`src/loadoutScreen.ts`, Nutzerwunsch): Hauptmenü "Starten" -> Fenster
  mit Karten Primary (Sturmgewehr/Shotgun/Sniper) und Secondary (Pistole/Schwere
  Pistole/MP), Messer fest; "Zurück" ins Hauptmenü, "Spielen" startet. Ohne Wahl gilt
  Sturmgewehr + Pistole. Tasten wie bisher: 1 = Secondary, 2 = Primary, 3 = Messer, Mausrad wechselt reihum (Nutzerwunsch: im Spiel nur unter den gewählten Waffen; Q-Schnellwechsel entfernt, Q/E sind fürs Lehnen frei); nach
  dem Spawn hält man die Secondary (Pistole). Wahl im Browser gemerkt (`duskArena.loadout`),
  im Pausenmenü über "Waffenauswahl" änderbar, gilt ab dem nächsten Spawn
  (`startLife()` in main.ts). Tests wählen per `play(page, { primary, secondary })`.
  Neue Modelle mindestens auf dem Niveau von Pistole/Sturmgewehr (`gunMaterial`).
- Bewegung (`player.ts`): horizontale Geschwindigkeit mit Schwung. Bis zum
  normalen Tempo der Haltung folgt man der Eingabe sofort (wie früher),
  nur der Überschuss wird gelenkt/abgebremst. Rutschen = Ducken im Sprint
  (1,25x, max. 13 m/s, läuft mit 10 m/s² aus, 0,6 s Abklingzeit).
  Bunny-Hop: Sprung bis 0,12 s nach der Landung (oder 0,15 s vorher
  gedrückt) +5 % (Nutzerwunsch, vorher 8 %), Deckel 12 m/s; mit Ducken
  landen = weiterrutschen. Als Schwung zählt nur Tempo über dem Sprint-
  (geduckt: Duck-)Tempo; darunter folgt man der Eingabe sofort.
  Leertaste halten hüpft per Tasten-Wiederholung automatisch weiter.

- **Keine Requisiten** wie Autowracks, Fässer, Paletten (Nutzer: passen nicht
  zum Lasertag-Look; das Vorlagenfoto galt nur dem Aufbau der Arena). Es
  bleiben drei 6-m-Neon-Säulen (dunkler Kern `Palette.pillar`, drei
  leuchtende Ringe wie die Wandstreifen, Ringe nur Optik) und die Kisten.
  Neue Objekte nur in Neon/Low-Poly-Optik, nie realistisch.
- **Minimap** (rechts oben, `src/minimap.ts`): wird NICHT von Hand gezeichnet,
  sondern aus `arena.solids`/`arena.ramps` erzeugt - neue Kisten, Wände, Hallen
  erscheinen von selbst, Ausschnitt = alle Objekte + 1,5 m. `Solid.kind`
  (`wall`/`cover`, sonst Struktur) färbt; Teile < 0,5 m (Stützen) bleiben weg,
  Teile ab 2 m Unterkante (Stege, Brücken) halbtransparent obendrauf. Nur
  Teamkameraden und du (Pfeil), **keine Gegner** (wäre ein Radar durch Wände),
  andere Etage gedimmt, Anzeige OBEN/UNTEN. Nach Änderungen an der Arena zur
  Laufzeit `minimap.rebuild()`. Ein/Aus: Einstellung "Minimap" oder Taste N
  (`settings.minimap`, gemerkt, Standard an; aus = kein Zeichnen mehr). Der
  Platz neben der Karte bleibt auf Touch absichtlich reserviert (dort sitzen
  rechts die Buttons, der Kill-Feed würde sie sonst überdecken). Kill-Feed sitzt unter der Karte (Touch: links
  daneben, unter "Erstes Team mit 20 Kills"); Rundenstatistik und Hinweis-Banner
  blenden ihn aus (`test:layout` prüft den Normalfall und beide Banner). Bei
  einer viel größeren Arena (> ~150 m) auf Ausschnitt um den Spieler umstellen.
- **Rundenstatistik** (`roundEnd.stats`, `src/roundStats.ts`): Liste unter dem
  Siegertext, nach Kills sortiert, Stern beim Besten, Namen in Teamfarbe,
  eigene Zeile markiert; Spalten K, T, Kopf (Kopftreffer = Treffer am Kopf,
  zählt der Server je Spieler). Angezeigt werden die besten 6 + die eigene
  Zeile; auf niedrigen Bildschirmen (< 560 px) die besten 4 + eigene, weil
  sonst Waffenfeld/Buttons überlappen (`test:layout` prüft das mit 8 Spielern).
  Alte Server schicken keine Liste (Client zeigt dann nichts).
- **Einstellungen** (`src/settings.ts`, Menü "Einstellungen"): Empfindlichkeit,
  Blickfeld, Lautstärke, Musik, **Bildschärfe** (`renderScale` 50-100 %; Pixeldichte =
  min(Geräte-Pixeldichte, 2) x Faktor, gegen Ruckeln auf Retina-Geräten/3x-Handys), Minimap,
  Scope-Unschärfe; unter 480 px Höhe zweispaltig, das Menü (`#overlay`) scrollt, wenn es nicht passt; `localStorage` `duskArena.settings`, jeder Wert
  einzeln begrenzt/auf Standard, wenn kaputt. Wirkt über
  `LookControl.setSensitivityScale`, `SlideView.setBaseFov` (Rutschen addiert
  weiter +7°) und `SoundFx.setVolume` (M = Stumm bleibt getrennt). Neue
  Einstellungen: Bereich in `SETTING_RANGES`, Zeile in `index.html`, Format
  in `main.ts`.
- **Zielen (ADS)**: rechte Maustaste halten (`DesktopInput`, `Weapon.setAiming`).
  Blickfeld x `aimZoom` (Pistole 0,8, Sturmgewehr 0,65, Messer 1 = kein Zielen;
  `shared/weapons.ts`), Basis ist das Blickfeld aus den Einstellungen; die
  Empfindlichkeit wird mit tan(FOV/2) skaliert (`LookControl.setZoomScale`),
  Streuung halbiert, Tempo 75 % und kein Sprint (`Player.setAiming`), Waffe wandert
  in die Bildmitte (`WeaponView.aim`). Nachladen/Wechsel/Messer unterbrechen es,
  die gehaltene Taste zielt danach weiter; Tod/Menü beenden es (`cancelFire`).
  Visier: Kimme (2 Pfosten) und helles Korn am Modell, `aimX/aimY` je Modell
  richtet die Visierlinie unter die Bildmitte aus. Gegner sehen das Zielen nicht
  (kein Protokoll). Touch: Zielen-Button (`#aim-button`, links neben dem Schießen-Button,
  nur auf Touch ein **Umschalter**: Tippen an/aus, Nutzerwunsch; Nachladen/Wechsel
  pausieren es und es geht danach weiter, Messer/Tod/Menü beenden es; Button-
  Zustand folgt `weapon.aimRequested` in `main.ts`; `test:touch`/`test:layout`
  prüfen ihn). Am Rechner ist es standardmäßig Halten; die Einstellung "Zielen umschalten" (`settings.aimToggle`, `DesktopInput.aimToggle`, Nutzerwunsch fürs Touchpad: zwei Tasten gleichzeitig gehen nicht) macht den Rechtsklick zum Umschalter (`tests/aim-toggle.mjs`).
- **Ziehen und Wippen** (`weaponView.ts`): Wechsel = Absenken der alten Waffe (`LOWER_TIME`
  0,15 s) + Ziehen der neuen (`drawTime` je Waffe: Pistole/MP 0,15, Sturmgewehr/Messer 0,2,
  Schwere Pistole 0,25, Shotgun 0,3, Sniper 0,4 s). `drawPose()` gibt jeder Waffe eine
  eigene Bewegung (Messer wirbelt, Shotgun pumpt mit Ton bei 60 %, Sniper wiegt nach mit
  Repetierton ...). Beim Gehen wippt die Waffe (`walkSpeed`/`onGround` über
  `weapon.setMotion`), Sprinten stärker, Luft aus, Zielen fast aus.
- **Nachladen/Wechsel** (Ton + Animation): Nachladen hat zwei Töne (`reloadOut`
  am Start, `reloadIn` bei Ende, daher passend zur Dauer jeder Waffe) und kippt
  die Waffe zur Mitte (`WeaponView.reload`). Der Wechsel ist zweiphasig: altes
  Modell sinkt, beim Tiefpunkt (`switchRemaining` = 50 %) tauscht das Modell und
  `onDraw` spielt `drawGun`/`drawKnife`, dann steigt die neue (`lowered` =
  Dreieck statt Rampe). Abdrücken im Nachladen: `dryFire`-Klick (nur beim
  Drücken). Respawn setzt das Modell sofort ohne Ton. Andere Spieler hören
  das nicht (kein Protokoll).
- **Hüftstreuung** (Nutzer: "ohne Bloom ist Scopen nutzlos"): jede Waffe soll beim Zielen genauer werden, nicht nur näher: Pistole `hipSpread` 0,012, Schwere Pistole 0,02 (wie Sniper 0,05: schwindet beim Zielen auf 0; Fadenkreuz zeigt sie), Sturmgewehr/MP Bloom, Shotgun Kegel halbiert. `tests/balance.mjs` prüft, dass jede Waffe so etwas hat.
- **Stamina**: 5 s Dauersprint (Abfluss 20/s, Regeneration 15/s), auf Nutzerwunsch.
- **Laserstrahl (Leuchtspur) bleibt** (Nutzer mag ihn): heller weißer Kern +
  additiver Schein in der Teamfarbe des Schützen, 0,2 s, quadratisch
  ausgeblendet, ohne Nebel (`weapon.ts`). Je Waffe andere Stärke
  (`TRACER_STYLES`): Pistole dick/hell/0,2 s, Sturmgewehr dünn/schwächer/0,12 s. Vorher nur 0,06 s und 3 cm dünn -
  wirkte wie ein direkter Einschlag. Nicht wieder verkürzen/entfernen.
- **Bewegungsprüfung** (`src/shared/movementRules.ts`, Server): Strecken-
  Guthaben aus Serverzeit (13 m/s x 1,25 waagerecht, 9,5 m/s hoch, 30 m/s
  runter, max. 1,5 s Vorrat - Ping-Bündelung und Hintergrund-Tab bleiben
  legal). Basis ist der Spawn, den der Server wählt (Beitritt/Respawn), nie
  eine Clientposition. Verstoß: Zustand verwerfen, alle 500 ms `correct`
  (Client `player.moveTo`, Leben bleibt), 5 Korrekturen in 10 s = Rauswurf
  (`kicked: movement`). Aus dem Stand ist einmal ~24 m erlaubt (Vorrat).
  `MOVEMENT_CHECK=off|log|enforce` (Standard enforce); die Tests starten den
  Server mit `off`, weil sie absichtlich teleportieren (Bot-Test und
  movement-enforce mit enforce). Neue Bewegungsmechaniken (schneller als
  13 m/s, größere Sprünge) müssen die Konstanten dort mit anheben,
  sonst gibt es Rubber-Band. PROTOCOL_VERSION 24.

- **Spielerfigur** (Lasertag-Look, abgestimmt): Weste mit Diagonalgurt vorn und
  hinten, Leuchtgürtel, Ringe an Armen/Beinen, Helm mit Visier und Antenne,
  Waffenkante in Teamfarbe. Rüstung ist bewusst *fast* schwarz (Nutzerwunsch),
  bekommt aber einen Farbschimmer (`ARMOR_GLOW` 0,22) und Leuchtkanten:
  echtes Schwarz fällt in `test:contrast` durch (schwächstes Fünftel 12-15 ΔE),
  bei 0,12/0,18 scheitert Blau vor Wand/Boden. Blau ist der knappste Fall
  (Boden 21,8 bei Schwelle 20). Wer die Rüstung schwärzer will, muss zuerst
  Kontrast klären.
- **Keine Kollision zwischen Spielern** (Empfehlung angenommen: Lasertag-
  üblich, keine Blockade-Streits an Engstellen, Server prüft nicht mehr).

- **Karte online** (`src/shared/maps.ts`: `MapId`, `MAP_LAYOUTS` mit Spawns/Grenzen/Absturzhöhe; Server-Variable `MAP=nexus|skyline`, Standard nexus, `render.yaml` setzt skyline): Server meldet die Karte in `welcome.map` und `GET /teams`; der Client merkt sie (`duskArena.map`) und lädt bei Abweichung neu (`followServerMap`, die Arena wird beim Start gebaut; `?map=` hat Vorrang und lädt nie neu). Skyline online: Absturz unter `fallY` tötet der Server (`fallOut`, Kill mit killer = victim, kein Punkt), Flugmodus nur offline, Minimap auf Skyline aus (kennt keine Höhen). Noch offen: Bewegungsprüfung mit Hausdächern ungeprüft (nur Beitritt/Absturz getestet), Kartenrotation. `tests/skyline-online.mjs`.

- **Waffen-Varianten** (Nutzerwunsch "jeweils Waffen bauen": aus den 13 Skins wurden eigene Waffen; vorher kosmetische Skins mit Aufklappliste und Netzfeld `weaponSkins`, beides entfernt, PROTOCOL_VERSION 24): `WeaponId = CoreWeaponId | VariantWeaponId` in `src/shared/weapons.ts`; jede Variante hat `base` (Klasse: Töne, Animation, Kastenmodell der Figur, Mündung, Icon, Strahl-Stil), eigene Werte und `blurb` (Zeile im Auswahlfenster). `variant(base, label, blurb, overrides)` baut sie aus den Werten der Klasse. Primary: Sturmgewehr, MDR, MK14 (Selbstlader 36), M21 EBR (Selbstlader 28), Shotgun, Sniper, SRSA1 (75, 1,1 s, nur 4 Schuss, schwer), Precision Rifle (55, 0,8 s, 8 Schuss, Selbstlader, kein Ein-Schuss-Kill, kein Repetierton), SR1MP (125 = Ein-Schuss-Kill am Körper, 2 s, 4 Schuss, 180 m). Secondary: Pistole, P226 (24, 4/s), P320 (16, 6,3/s, 17 Schuss), Schwere Pistole, Revolver .38 (42, 0,48 s, genauer und beweglicher als die Schwere Pistole), Magnum (63, 0,85 s, 5 Schuss), MP, MPX (6, 15/s), MP5 (8, 11/s), MP5SD (kaum Streuung, schwache Spur, leiser). Modell je Variante = GLB gleichen Namens (`src/shared/weaponSkins.ts`: `modelOf(id)`, `WeaponSkinId = VariantWeaponId`; `weaponSkinModels.ts` lädt/richtet aus wie zuvor, `public/models/weapons/*.glb`, laut Nutzer CC0 laut Paketbeschreibung, Urheber unbekannt, siehe `public/models/CREDITS.md`). Ego: `WeaponView.setWeapon` lädt das Modell beim ersten Zeigen (`setSkin`: Kastenteile aus, Länge des Kastenmodells, Mündung bleibt); andere sehen es über `PlayerAvatar.applyWeaponModel`. Die Aufklappliste im Menü scrollt, wenn die Liste länger als der Bildschirm ist (`Dropdown.open`). Server rechnet Schaden/Feuerrate/Reichweite aus `WEAPONS[id]` wie bisher. Neue Variante: ID in `VariantWeaponId`, `variant(...)` in `WEAPONS`, Eintrag in `PRIMARY_WEAPONS`/`SECONDARY_WEAPONS`, GLB `public/models/weapons/<id>.glb`, Test `tests/variants.mjs` (Server-Schaden je Variante), `tests/weapon-skins.mjs` (Modelle), `tests/balance.mjs`. Bilder: `node tests/weapon-skins-shots.mjs <ordner> [id ...]`.

## Offene Ideen / nächste Schritte

- Reihenfolge (mit Nutzer abgestimmt): Sound, Spielermodell, Effekte,
  Kopftreffer, Waffen, Rutschen/Bunny-Hop (erledigt) -> Ping ->
  Arena/Optik/HUD -> Hintergrund-Tab -> Server-Prüfung -> ganz am Ende
  (Nutzer, nur zurückgestellt): Raum-Codes für private Runden.
- **Leitlinie (Nutzer):** Das Spiel hat keine Bots und bekommt keine. Die Bots
  in `tests/bots.mjs` sind nur ein Testwerkzeug (Browser-Clients, die wie
  Spieler agieren) und werden nicht weiterentwickelt. Ab jetzt nur noch
  Dinge, die die Spielerfahrung verbessern.
- Erledigt: Hintergrund-Tab sendet nur ~1×/s (`network.ts`; Austritt nach
  20 s bleibt), Bewegungsprüfung auf dem Server (Stufe 1+2, s. unten).
  Stufe 3 (Wand-/Flug-Prüfung mit Arena-Geometrie im Server) bewusst nicht
  gebaut: `arena.ts` bräuchte eine Box-Liste in `src/shared/`, Nutzen gering
  (Nutzer rechnet nicht mit Cheatern).
- Idee (Nutzer, nicht wichtig, nur vermerkt): **Waffe inspizieren** (Taste, z. B.
  F): kurze Animation, die Waffe dreht sich im Blick - rein kosmetisch, wie in
  Valorant/CS. Nicht gebaut.
- Idee (Nutzer, nur für später vermerkt, nicht gebaut): **Loadout-Auswahl**
  wie in The Finals - Bildschirm im Titelmenü vor dem Beitritt und nach jedem
  Tod: Skin, Primärwaffe, Sekundärwaffe, Gadget (evtl. zweites Gadget).
  Gadgets gibt es noch nicht; Waffen/Respawn-Pistole müssten dafür im
  Protokoll und in der Server-Prüfung (Schaden/Rate je Waffe) mitwachsen.
- Ganz am Ende, nicht vorher anfangen: Raum-Codes (eigene Räume). Der Server
  hält Spieler, Punkte und Runde global (`clients`, `scores`, `nextRoundAt`
  in `server/index.ts`) - dafür müsste das in eine Raum-Klasse.
