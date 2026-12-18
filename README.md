# parietart

[ARC F9 Studio](https://github.com/languel/arcf9) as a [threeditor](https://github.com/languel/threeditor) add-on. Preview immersive projection in the ARC F9 digital twin, align the fisheye projector with pins, and send the warped image to a projector, using any threeditor scene as content.

| Threeditor scene projected in the twin | Calibrating in the Studio view |
| --- | --- |
| ![A red box from the editor scene, mapped onto the front wall of the twin](docs/images/studio-view.png) | ![Calibration handles over the warped grid](docs/images/calibrate.png) |

## Demo

[**Strings in the Air · inside the instrument**](https://languel.github.io/parietart/) puts plucked strings through the ARC F9 room and projects them from inside. [Play it](https://languel.github.io/parietart/demo/), [present it in Threeditor](https://languel.github.io/threeditor/#play=https://languel.github.io/parietart/demo/app.json) or [open it in the Threeditor Studio view](https://languel.github.io/threeditor/#edit=https://languel.github.io/parietart/demo/app.json).

The two Threeditor links open the project without asking to replace anything: the browser's own saved project and settings are left alone, and nothing is autosaved. `#play=` starts in presentation; the corner button (or Escape) goes to the editor, where **Present** goes back. `#edit=` starts in the editor. The add-ons' editor halves ask for permission once the editor shows. The standalone page has a **Studio** link to the same view.

- You start inside, where the audience stands; the view drifts until you drag. **Room** shows the whole twin.
- On a phone, hold anywhere to open a circle of strings under your finger and slide around it to strum. A tap plucks the next note. Keys A–K (or 1–8) pluck from low to high.
- Simulated visitors, posed from Unstill's motion library, show the interaction on a 30-second loop: two hold out a hand and a string of light appears between them; a third plucks it by dancing, whenever a hand passes through. A fourth walks around. They are marked `userData.physical`, so the twin draws them as bodies and the projector never sees them.
- [demo/](demo/) is a Threeditor project folder: `app.json` with the ARC F9 add-on and [demo/addons/strings.js](demo/addons/strings.js), which adds Karplus–Strong sound, vibration and sound-wave rings in Play mode.
- `npm run demo` regenerates `app.json` from [tools/make-demo.mjs](tools/make-demo.mjs).
- **Play output → Twin room** shows the projection mapped onto the twin, for viewers without a projector, with an Inside/Room switch and optional **Drift**. The demo uses it.

| Inside, from the audience position | The circle controller on a phone |
| --- | --- |
| ![Two visitors hold a string while a dancer plucks it, seen from the audience](docs/images/strings-performers.png) | ![The circle of strings open under a finger](docs/images/strings-phone.png) |

## Install

1. Open threeditor and choose **File → Add-on Manager… → + → From URL…**.
2. Enter `https://languel.github.io/parietart/addons/arcf9.js`. Choose project scope if the scene should carry the add-on with it.
3. Press **N** and open the **ARC F9** tab. Click **Use ARC F9 here**. The room, lens, audience and pins are stored in the scene's `userData.arcf9`. Undo, save, open and publish work as they do for the rest of the scene.

The add-on loads the twin model and textures from `arcf9/assets/` next to the module. To use a mirror, set the **Twin assets URL** preference in the Add-on Manager.

## Use

- **Studio view** opens the monitor over the viewport: Orbit, Audience, Rear and Ceiling views, the projector and monitor layer bars (Twin, Edges, Grid, Content), a feed thumbnail, and the pixel-density probe. **Fly** (or backtick over the view) flies through the twin: mouse look, WASD, Q and E for down and up, Shift faster, the wheel for speed, Enter to keep the view and Escape to restore it. It opens by itself when a project with ARC F9 settings loads. Escape closes it.
- **Present** in the Studio view plays the project full window, as visitors see it. Escape, or the corner button on a touch screen, returns to the Studio view.
- **Scene & audience → Content** chooses Flow field, Unstill, Black, **Threeditor scene** or an image or movie. The editor scene is rendered from the audience eye into a cube map and mapped through the lens, or onto the front wall with **Wall stage**. Change the scene and the projection follows.
- **Lens**, **Grid**, **Twin display** and **Wall placement** carry the Studio's controls. Every slider is an ordinary threeditor property row, so it can be keyed on the timeline.
- **Pins → Calibrate** (or **K**) shows the warped grid with handles. Drag a handle, or use N to step through candidates, the arrow keys to nudge and P to pin. One drag is one undo step. **Fit lens** and **Compare lenses** solve the optics from your pins.
- **Output window** and **Fullscreen** send the warped projector feed to a second display. Double-click for browser fullscreen. Pins can also be dragged there.
- **Play output → Projector feed** makes Play mode and published pages show the warped feed. Choose **Twin room** to show the projection in the twin, or **Scene camera** to play the scene normally.
- **Output** saves and loads ARC F9 Studio JSON (`arc-f9-2` profiles, calibrations and lens files), the XYZ EXR map for the TouchDesigner shader, and Projector PNG.

Commands appear in the command palette (F3): ARC F9: Studio View, Output Window, Fullscreen Output and Calibrate. Agents can read and change the settings through the add-on's `state`, `set` and `profile` tools.

[docs/porting.md](docs/porting.md) maps each Studio feature to the add-on and lists what threeditor now provides.

## Develop

With Node.js 22:

```sh
npm ci
npm run build   # src/ → addons/arcf9.js
npm test
```

`addons/arcf9.js` is committed, so the repository serves the add-on as is. Rebuild after changing `src/`. The build keeps `three` and `three/addons/*` external so they resolve through threeditor's import map. Everything else, including the GLSL, is bundled into one module with no relative imports. That is required because a project stores the add-on's source and runs it from a blob URL.

To try it locally, clone threeditor next to this repository and serve their parent folder:

```sh
node ../threeditor/tools/serve.mjs .. --port 8123
```

Open `http://127.0.0.1:8123/threeditor/` and install `http://127.0.0.1:8123/parietart/addons/arcf9.js`. With the threeditor checkout present, `npm test` also loads the bundle through threeditor's own runtime loader. Set `THREEDITOR` to a checkout elsewhere.

- [src/lens.js](src/lens.js), [src/grid.js](src/grid.js), [src/pins.js](src/pins.js) and [src/profile.js](src/profile.js) hold the optics, calibration and file formats as plain functions, without three.js.
- [src/studio.js](src/studio.js) is the Studio renderer. [src/shaders](src/shaders/) are the Studio's GLSL, unchanged.
- [src/editor.js](src/editor.js) is the editor half: panels, the Studio view, outputs and commands. [src/runtime.js](src/runtime.js) is the Play-mode half.
- [src/dance](src/dance/) is the Unstill choreography.

## Credits

The twin, its textures and the Unstill motion come from ARC F9 Studio. The motion in `steps.json` is sampled from Quaternius and Gonzalo Furnier's [Universal Animation Library](https://quaternius.itch.io/universal-animation-library), CC0. [licenses](licenses/) contains the notices for three.js and threeditor.
