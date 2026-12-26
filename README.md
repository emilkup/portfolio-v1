# Portfolio v1

This is what [kupietz.dev](https://kupietz.dev/) looked like in the summer of 2026. I’m now rebuilding the site from scratch.

![My name in white ASCII lettering against a black background of colorful text](docs/portfolio.png)

The background takes inspiration from [Midjourney Medical’s ASCII intro](https://www.midjourney.com/medical). I arranged [30 short phrases](src/fullscreen-site.tsx#L15-L54) across 16 lines. As the cursor moves through the text, it pulls the letters along, leaving a trail that slowly fades.

<details>
<summary>How it works and how to run it locally</summary>

I built the site with React and TypeScript. [WebGL 2](src/swirl/renderer.ts) draws the letters, and the [Web Audio API](lib/sound.ts) generates the sound in the browser. I used figlet.js to render the [wordmark](src/wordmark.ts) in Glenn Chappell’s [Slant](https://github.com/patorjk/figlet.js/blob/master/fonts/Slant.flf) typeface.

Tested with Node.js 24 and npm.

```sh
npm ci
npm run dev
```

`npm run build` generates the static site in `dist/`. `npm run preview` serves that build locally.

</details>

[MIT License](LICENSE)
