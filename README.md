# Ahmed Ihsan — Portfolio

A research-and-engineering portfolio built with Astro and TypeScript.

## Local development

```bash
npm install
npm run dev
```

## The 3D journey on the home page

A ziggurat stands in still water before dawn. Lights cross the water like network flows, and the ones that look like attacks turn red and stop. Scrolling leads inside, where each main project is an object from ancient Mesopotamia, and out again at first light.

`src/scene/` draws it with Three.js:

- `journey.ts`: which moment of the journey a scroll position means. No 3D code.
- `landscape.ts`, `hall.ts`: the outside and the inside. `air.ts` holds the sky, mist and light they share.
- `finish.ts`: bloom, lens rush, tone and grain.
- `quality.ts`: lowers detail on slow devices. The slowest only move with the scroll.
- `mesh.ts`: unpacks the `.mesh` files.

All light is computed beforehand in Blender and stored in `public/scene/`, so visitors' devices do very little work. To rebuild those files:

```bash
python3 art/terrain.py                            # sculpt the ground (needs PyTorch)
blender -b --python art/landscape.py              # build the ziggurat, bake its light
node art/engravings.mjs                           # draw the carvings (needs playwright-core and Chrome)
blender -b --python art/artefacts.py              # carve and bake the six pieces
python3 art/pack.py                               # write public/scene/
node art/stills.mjs http://localhost:4321/Ahmed.Ihsan.io/   # retake the pictures from a running build
```

`npm test` checks the journey, the quality steps and the mesh files. Visitors who ask for reduced motion, and browsers without WebGL 2, get the same words beside still pictures.

## Production build

```bash
npm run build
npm run preview
```

## Deployment

The site is configured for GitHub Pages at:

https://ahmed-ihsan.github.io/Ahmed.Ihsan.io/

The GitHub Actions workflow builds the static site and deploys the `dist/` directory on pushes to `main`. Pull requests run the same build without deploying.

## Content policy

- Project maturity and repository visibility are labelled explicitly.
- Experimental work is not presented as production-ready.
- Metrics are included only when the evaluation protocol and supporting evidence can be published.
- Research notes distinguish questions, findings and limitations.
