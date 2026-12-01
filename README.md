# 3D Portfolio

A drivable isometric world built with [three.js](https://threejs.org). Drive a little low-poly car around a cherry blossom field, drift through the dirt, and find the billboard at the far corner.

![Driving through the cherry blossom field](docs/screenshots/driving.png)

## Features

- **Arcade car physics** with a handbrake drift: grip, sideways slip and a gradual recovery when you let go.
- **Skid marks and tyre smoke** while drifting; the marks darken whatever ground they cross and fade over time.
- **Working lights**: brake lights while slowing, reverse lights while backing up.
- **Cherry blossom trees** that block the car and shed falling petals when you hit them.
- **A grass and dirt plain** with grass tufts and pebbles, in a faceted low-poly style.
- **A billboard** at the edge of the world that you can drive under.
- **Zoom** with the mouse wheel, `+`/`-` keys or a pinch, with shadows that cover the whole view.
- **First-person driver's seat view**, switchable at any time, with distance fog to the horizon.
- **Touch controls** on phones and tablets: a drag joystick that steers the way your thumb points on screen, plus a DRIFT button.

| Drifting | The billboard |
| --- | --- |
| ![Drifting with skid marks and tyre smoke](docs/screenshots/drift.png) | ![The billboard at the far corner](docs/screenshots/billboard.png) |

![Zoomed out over the grass and dirt plain](docs/screenshots/zoomed-out.png)

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Drive | `W` `S` or `↑` `↓` to accelerate and reverse, `A` `D` or `←` `→` to steer | Drag anywhere: the car heads the way your thumb points, faster the further you drag |
| Boost | `Shift` | Push the joystick to its edge |
| Handbrake / drift | `Space` | Hold DRIFT |
| Zoom | Mouse wheel or `+` `-` | Pinch with two fingers |
| Switch view (overhead / driver's seat) | `C` | Tap VIEW; in the driver's seat, drag up to drive and sideways to steer |

## Running locally

Requires [Node.js](https://nodejs.org) 20.19+ or 22.12+ (Vite's minimum).

```sh
npm install
npm run dev      # start the dev server at http://localhost:5173
npm test         # run the unit tests
npm run build    # production build into dist/
```

## Project layout

| File | What it does |
| --- | --- |
| `src/main.js` | Scene, camera, lighting, input and the game loop |
| `src/car.js` | Car physics (driving, drifting, collisions) and the car model |
| `src/trees.js` | Cherry blossom tree placement and models |
| `src/ground.js` | The grass and dirt plain, grass tufts and pebbles |
| `src/billboard.js` | The billboard model and its colliders |
| `src/leaves.js` | Petals that fall when the car hits a tree |
| `src/tyre-effects.js` | Skid marks and tyre smoke |
| `src/resolution.js` | Lowers render resolution on slow GPUs to keep the frame rate up |
| `src/touch-drive.js` | Turns the touch joystick's direction into throttle and steering |

Each module with game logic has a matching `*.test.js` file, run with Node's built-in test runner.

## Performance

Everything draws with few draw calls: trees, grass, pebbles, petals and smoke are instanced meshes, and the ground is a single textured quad. On high-DPI screens the pixel ratio is capped at 1.5, and if the frame rate stays below about 45 FPS the game steps its resolution down until it runs smoothly.
