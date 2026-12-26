# Portfolio v1

The summer 2026 version of [kupietz.dev](https://kupietz.dev/). I’m rebuilding the site from scratch and keeping the original here.

![White ASCII lettering surrounded by lines of colorful text on a black background](docs/portfolio.png)

I arranged [30 short phrases](src/fullscreen-site.tsx#L15-L54) across 16 lines behind my name. Moving the cursor pulls the letters out of place. They drift back as the trail fades.

With sound on, the same movement changes the tone and volume of the background noise. [WebGL 2](src/swirl/renderer.ts) draws the text and the [Web Audio API](lib/sound.ts) generates the sound in the browser.

<details>
<summary><strong>Run locally</strong></summary>

Tested with Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Select **[ sound off ]** to enable audio. For a production build, run `npm run build` and then `npm run preview`.

</details>

The background was inspired by [Midjourney Medical’s ASCII intro](https://www.midjourney.com/medical). The [wordmark](src/wordmark.ts) uses Glenn Chappell’s [Slant](https://github.com/patorjk/figlet.js/blob/master/fonts/Slant.flf) typeface, rendered with figlet.js.

[MIT license](LICENSE)
