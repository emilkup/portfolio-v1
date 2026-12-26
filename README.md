# Portfolio v1

So sah [kupietz.dev](https://kupietz.dev/) im Sommer 2026 aus. Gerade baue ich mein Portfolio von Grund auf neu.

![ASCII-Schriftzug vor farbigen Textzeilen auf schwarzem Grund](docs/portfolio.png)

Die Idee für den Hintergrund kam vom [ASCII-Intro von Midjourney Medical](https://www.midjourney.com/medical). Für meine Version habe ich [30 kurze Sätze](src/fullscreen-site.tsx#L15-L54) auf 16 Zeilen verteilt. Der Mauszeiger zieht die Buchstaben mit, und für einen Moment bleibt seine Spur im Text sichtbar.

<details>
<summary>Technik und lokaler Start</summary>

Die Seite ist mit React und TypeScript gebaut. [WebGL 2](src/swirl/renderer.ts) zeichnet die Buchstaben, die [Web Audio API](lib/sound.ts) erzeugt den Klang. Für den [Schriftzug](src/wordmark.ts) habe ich Glenn Chappells [FIGlet Slant](https://github.com/patorjk/figlet.js/blob/master/fonts/Slant.flf) über figlet.js verwendet.

Getestet mit Node.js 24 und npm.

```sh
npm ci
npm run dev
```

`npm run build` erzeugt die statische Seite in `dist/`. `npm run preview` startet die lokale Vorschau.

</details>

[MIT-Lizenz](LICENSE)
