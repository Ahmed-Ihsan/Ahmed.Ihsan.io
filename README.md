# Ahmed Ihsan — Portfolio

A research-and-engineering portfolio built with Astro and TypeScript.

## Local development

```bash
npm install
npm run dev
```

## The terrain on the home page

`src/terrain/` draws the 3D scene with Three.js. The hills are a density map of normal traffic, and each piece is one simulated network flow.

- `field.ts`: the density, the simulated flows and the alert rule. No 3D code.
- `contours.ts`: turns the density into terrace outlines.
- `model.ts`, `pieces.ts`, `scene.ts`: the terrain, the moving pieces, and the camera.

`npm test` checks the first two. Visitors who ask for reduced motion get a still scene, and browsers without WebGL get a picture (`public/media/terrain-still.webp`).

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
