# Porting notes

[Back to README](../README.md)

ARC F9 Studio is a standalone page with its own scene, interface and file handling. In threeditor the editor already owns the scene, files, undo, timeline and Play mode, so the add-on keeps the Studio's optics, calibration and renderer and lets threeditor supply the rest.

## Where each Studio feature lives

| ARC F9 Studio | parietart |
| --- | --- |
| Monitor camera row: Orbit, Audience, Rear, Ceiling | Studio view top bar |
| Projector and Monitor rows: Twin, Edges, Grid, Content | Studio view bars and the Studio panel. Keys T, E, G, C, with Shift for the monitor |
| Thumbnail, pixel density, Inspect | Studio view thumbnail, legend and probe. Studio panel → Inspect |
| Output window, fullscreen playback | Studio panel → Output window, Fullscreen. Commands in F3 |
| Scene & audience: sources, Unstill, panoramas and movies, Wall stage, audience eye | Scene & audience panel. **Threeditor scene** replaces imported models |
| Wall media, Twin display, Architectural glow, LED preview | Wall placement and Twin display panels |
| Lens: laws, presets, polynomial, housing and lens carry, link, rear spill, saved lenses | Lens panel. Saved lenses use the Studio's localStorage key |
| Parametric grid | Grid panel |
| Pins: Calibrate, density, local warp, influence, Fit lens, Compare lenses, saved calibrations | Pins panel, Studio view board and output overlays |
| Output: raster, sampling, JSON, XYZ EXR, Projector PNG, Scene PNG | Output panel. Scene PNG is in Twin display |
| Settings in the page | `scene.userData.arcf9`, saved with the project and undoable |
| Sliders | threeditor property rows, which can be keyed on the timeline |

Profiles (`arc-f9-2` and legacy `arc-f9-1`), calibrations (`arc-f9-calibration-1`) and lens files (`arc-f9-lens-1`) are exchanged with the Studio unchanged. `test/fixtures/ARC-F9-profile.json` is the Studio's sample profile.

## Replaced by threeditor

- **Demo library, GLB and Gaussian PLY drop.** Import models with threeditor and choose **Content → Threeditor scene**. The demos (Perseverance, Zavelstein, Nile, Meridian) and their exhibit backgrounds are not bundled.
- **Fly camera.** Use threeditor's own cameras to compose the scene. Audience stays in the Studio view.
- **Scene file handling, autosave and undo.** These come from the editor.

## Limits

- The Studio renders with its own WebGL 2 renderer, whichever backend the editor uses. Content that only threeditor's WebGPU renderer draws, such as node materials and threeditor splats, does not appear in the projected feed.
- The scene is rendered from the audience eye into a cube map each frame. Heavy scenes cost six renders per frame. The warped feed is rendered once and copied to every output.
- Play output replaces the player's frame with the warped feed, or with the twin room. Use **Play output → Scene camera** to play the scene normally.

## Behaviour that changed

- One pin drag is one undo step, as is each arrow-key nudge.
- Calibrate shows the grid on the projector. Your projector layers return when you choose Done.
- The Studio view covers the viewport and leaves the sidebar (N) on top, so panels stay usable while it is open.
- Objects marked `userData.physical` in the scene, such as people, are drawn in the twin as bodies and left out of the projected feed.
