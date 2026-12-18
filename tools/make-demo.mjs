// Write demo/app.json: Strings in the Air inside the ARC F9 room, a threeditor
// project with the ARC F9 and strings add-ons. Run: node tools/make-demo.mjs
//
// Room coordinates are ARC F9's: origin at the rear floor midpoint, metres,
// X right, Y up, −Z toward the front wall.

import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { TWIN } from '../src/lens.js';
import { defaultState } from '../src/profile.js';

const W = TWIN.width / 2 - 0.04, H = TWIN.height - 0.04, D = - TWIN.depth + 0.04, R = - 0.04;
const eye = new THREE.Vector3( 0, 1.55, - 3.15 );

// Eight strings from wall to wall, standing around the audience like a harp
// they are inside: each passes the eye at a set distance, tilted, and runs on
// to the walls, floor or ceiling. Low to high: D minor pentatonic, D3 to G4.
const MIDI = [ 50, 53, 55, 57, 60, 62, 65, 67 ];
const AROUND = [ - 150, - 100, - 55, - 18, 18, 55, 100, 150 ]; // degrees, 0 is the front wall
const DISTANCE = [ 2.0, 1.7, 1.5, 1.3, 1.3, 1.5, 1.7, 2.0 ];
const TILT = [ 62, 28, 70, 40, - 40, - 70, - 28, - 62 ]; // degrees from level
const STRINGS = MIDI.map( ( midi, i ) => {

	const around = THREE.MathUtils.degToRad( AROUND[ i ] ), tilt = THREE.MathUtils.degToRad( TILT[ i ] );
	const out = new THREE.Vector3( Math.sin( around ), 0, - Math.cos( around ) );
	const across = new THREE.Vector3( Math.cos( around ), 0, Math.sin( around ) );
	const through = eye.clone().addScaledVector( out, DISTANCE[ i ] );
	const direction = across.multiplyScalar( Math.cos( tilt ) ).add( new THREE.Vector3( 0, Math.sin( tilt ), 0 ) );
	const [ a, b ] = clip( through, direction );
	return { midi, a: a.toArray().map( round ), b: b.toArray().map( round ) };

} );

// Where the line through p along d meets the room box.
function clip( p, d ) {

	const lo = [ - W, 0.04, D ], hi = [ W, H, R ];
	let t0 = - Infinity, t1 = Infinity;
	for ( let k = 0; k < 3; k ++ ) {

		const pk = p.getComponent( k ), dk = d.getComponent( k );
		if ( Math.abs( dk ) < 1e-9 ) continue;
		const ta = ( lo[ k ] - pk ) / dk, tb = ( hi[ k ] - pk ) / dk;
		t0 = Math.max( t0, Math.min( ta, tb ) ); t1 = Math.min( t1, Math.max( ta, tb ) );

	}
	return [ p.clone().addScaledVector( d, t0 ), p.clone().addScaledVector( d, t1 ) ];

}

function round( x ) { return Math.round( x * 1000 ) / 1000; }

const scene = new THREE.Scene();
scene.name = 'Strings in the Air';
scene.background = new THREE.Color( 0x000000 );
const group = new THREE.Group();
group.name = 'Strings';
scene.add( group );
const line = new THREE.Line3(), closest = new THREE.Vector3();
for ( const [ i, spec ] of STRINGS.entries() ) {

	const a = new THREE.Vector3( ...spec.a ), b = new THREE.Vector3( ...spec.b );
	line.set( a, b ).closestPointToPoint( eye, true, closest );
	const clearance = closest.distanceTo( eye );
	if ( clearance < 0.6 ) throw new Error( `String ${ i + 1 } passes ${ clearance.toFixed( 2 ) } m from the audience` );
	const color = new THREE.Color().setHSL( ( spec.midi % 12 ) / 12, 0.85, 0.6 );
	const mesh = new THREE.Mesh( new THREE.TubeGeometry( new THREE.LineCurve3( a, b ), 1, 0.03, 8, false ), new THREE.MeshBasicMaterial( { color } ) );
	mesh.name = `String ${ i + 1 } · ${ noteName( spec.midi ) }`;
	mesh.userData.string = { a: spec.a, b: spec.b, midi: spec.midi };
	group.add( mesh );

}
scene.traverse( object => object.updateMatrix() );

// Fixed ids, so the file only changes when the scene does.
let serial = 0;
const id = () => `00000000-0000-4000-8000-${ ( ++ serial ).toString( 16 ).padStart( 12, '0' ) }`;
scene.traverse( object => {

	object.uuid = id();
	if ( object.geometry ) object.geometry.uuid = id();
	if ( object.material ) object.material.uuid = id();

} );

const camera = new THREE.PerspectiveCamera( 50, 1, 0.01, 1000 );
camera.name = 'Camera';
camera.position.set( 9, 6, 6 );
camera.lookAt( 0, 1.3, - 3.35 );
camera.updateMatrix();
camera.uuid = id();

const arcf9 = defaultState();
arcf9.source = 'scene';
arcf9.layers.monitor = { twin: true, edges: true, grid: true, content: true }; // the room as ARC F9 Studio shows it
arcf9.play = { output: 'twin', view: 'inside', drift: true };
arcf9.display.look = 0; // seams only: the strings carry the light

scene.userData.arcf9 = arcf9;

const app = {
	metadata: {},
	project: {
		title: 'Strings in the Air · inside the instrument',
		renderer: 'WebGLRenderer', shadows: false, toneMapping: 0, toneMappingExposure: 1,
		cameraController: 'orbit',
		presentation: { mode: 'experience', startLabel: 'Enter the instrument' }
	},
	addons: [
		{ id: 'parietart.arcf9', name: 'ARC F9', url: '../addons/arcf9.js', enabled: true, options: {} },
		{ id: 'parietart.strings', name: 'Strings in the Air', url: 'addons/strings.js', enabled: true, options: { performers: true, ghost: false } }
	],
	camera: camera.toJSON(),
	controls: { center: [ 0, 1.3, - 3.35 ] },
	viewportTarget: [ 0, 1.3, - 3.35 ],
	scene: scene.toJSON(),
	scripts: {},
	environmentType: 'Default'
};

writeFileSync( new URL( '../demo/app.json', import.meta.url ), JSON.stringify( app, null, '\t' ) + '\n' );
console.log( 'Wrote demo/app.json with', STRINGS.length, 'strings' );

function noteName( midi ) {

	return [ 'C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B' ][ midi % 12 ] + ( Math.floor( midi / 12 ) - 1 );

}
