# parietart

[ARC F9 Studio](https://github.com/languel/arcf9) as a [threeditor](https://github.com/languel/threeditor) add-on. Preview immersive projection in the ARC F9 digital twin, align the fisheye projector with pins, and send the warped image to a projector, using any threeditor scene as content.

| Threeditor scene projected in the twin | Calibrating in the Studio view |
| --- | --- |
| ![A red box from the editor scene, mapped onto the front wall of the twin](docs/images/studio-view.png) | ![Calibration handles over the warped grid](docs/images/calibrate.png) |

## Install

1. Open threeditor and choose **File → Add-on Manager… → + → From URL…**.
2. Enter `https://languel.github.io/parietart/addons/arcf9.js`. Choose project scope if the scene should carry the add-on with it.
3. Press **N** and open the **ARC F9** tab. Click **Use ARC F9 here**. The room, lens, audience and pins are stored in the scene's `userData.arcf9`. Undo, save, open and publish work as they do for the rest of the scene.

The add-on loads the twin model and textures from `arcf9/assets/` next to the module. To use a mirror, set the **Twin assets URL** preference in the Add-on Manager.

## Use

- **Studio view** opens the monitor over the viewport: Orbit, Audience, Rear and Ceiling views, the projector and monitor layer bars (Twin, Edges, Grid, Content), a feed thumbnail, and the pixel-density probe. Escape closes it.
- **Scene & audience → Content** chooses Flow field, Unstill, Black, **Threeditor scene** or an image or movie. The editor scene is rendered from the audience eye into a cube map and mapped through the lens, or onto the front wall with **Wall stage**. Change the scene and the projection follows.
- **Lens**, **Grid**, **Twin display** and **Wall placement** carry the Studio's controls. Every slider is an ordinary threeditor property row, so it can be keyed on the timeline.
- **Pins → Calibrate** (or **K**) shows the warped grid with handles. Drag a handle, or use N to step through candidates, the arrow keys to nudge and P to pin. One drag is one undo step. **Fit lens** and **Compare lenses** solve the optics from your pins.
- **Output window** and **Fullscreen** send the warped projector feed to a second display. Double-click for browser fullscreen. Pins can also be dragged there.
- **Play output → Projector feed** makes Play mode and published pages show the warped feed. Choose **Scene camera** to play the scene normally.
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
