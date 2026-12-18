// ARC F9 for threeditor: ARC F9 Studio ported to a threeditor add-on.
//
// Preview immersive projection in the white twin of the ARC F9 room, align a
// fisheye projector with pins, and send the warped image to a projector, with
// the threeditor scene as content. See README.md and docs/porting.md.
//
// Install: threeditor → File → Add-on Manager… → + → From URL…, and enter
// https://languel.github.io/parietart/addons/arcf9.js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EXRExporter } from 'three/addons/exporters/EXRExporter.js';
import { editorHalf } from './editor.js';
import { runtimeHalf } from './runtime.js';

export const HOSTED = 'https://languel.github.io/parietart/addons/';
export const VERSION = '0.1.0';

// The twin's files sit in arcf9/assets/ next to the add-on. A project keeps
// the add-on's source and runs it from a blob URL, so resolve them from the
// address it was installed from, or from the hosted copy.
export function assetsBase( addon, options = {} ) {

	if ( options.assets ) return new URL( options.assets.replace( /\/?$/, '/' ), typeof document !== 'undefined' ? document.baseURI : HOSTED ).href;
	// Loaded by URL, the module knows where it is. Loaded from project source
	// (a blob), fall back to an absolute addon.url, then to the hosted copy.
	const fetched = url => typeof url === 'string' && /^https?:/.test( url );
	const from = fetched( import.meta.url ) ? import.meta.url : fetched( addon?.url ) ? addon.url : HOSTED + 'arcf9.js';
	return new URL( 'arcf9/assets/', from ).href;

}

const libs = { GLTFLoader, OrbitControls, EXRExporter };

export default {
	id: 'parietart.arcf9',
	name: 'ARC F9',
	version: VERSION,
	description: 'ARC F9 Studio in threeditor: the white twin of the ARC F9 room, a fisheye projector with lens fitting and pin calibration, and the warped projector output, with the scene as content.',
	options: {
		assets: { type: 'string', default: '', label: 'Twin assets URL', preference: true }
	},
	editor( ctx ) {

		return editorHalf( ctx, { ...libs, assets: assetsBase( ctx.addon, ctx.options ) } );

	},
	runtime( ctx ) {

		return runtimeHalf( ctx, { ...libs, assets: assetsBase( ctx.addon, ctx.options ) } );

	}
};
