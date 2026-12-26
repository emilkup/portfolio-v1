# Portfolio v1

Das ist mein altes Portfolio. Ich baue die Seite gerade von Grund auf neu und wollte den alten ASCII-Hintergrund hier behalten.

![Mein Schriftzug in einem Feld aus farbigen ASCII-Zeichen](docs/portfolio.png)

Hinter meinem Namen bewegen sich [30 kurze Sätze](src/fullscreen-site.tsx#L15-L54). Einer davon passt ganz gut zum Umbau.

> what survives the rewrite was probably the real idea

Zieh die Maus oder den Finger durchs Bild, um die Buchstaben zu verschieben. Ein Klick oder Tipp löst eine Welle aus. Unten rechts kannst du den Ton einschalten.

## Lokal starten

Du brauchst Node.js, npm und einen Browser mit WebGL 2. Getestet mit Node.js 24.

```sh
npm ci
npm run dev
```

Mit `npm run build` erstellst du die statische Seite in `dist/`. Mit `npm run preview` kannst du sie lokal ansehen.

## Wie der Effekt entsteht

Die Idee für die Animation kam vom [ASCII-Intro von Midjourney Medical](https://www.midjourney.com/medical). Für meine Version habe ich [die Bewegung der Zeichen](src/swirl/vortex-field.ts) mit [WebGL 2](src/swirl/renderer.ts) umgesetzt. Der [Klang](lib/sound.ts) entsteht direkt im Browser über die Web Audio API.

Der [Schriftzug](src/wordmark.ts) wurde mit [FIGlet Slant](https://github.com/patorjk/figlet.js/blob/master/fonts/Slant.flf) von Glenn Chappell über figlet.js erzeugt. Das Repo enthält nur den fertigen Schriftzug.

Mein Code steht unter der [MIT-Lizenz](LICENSE).
