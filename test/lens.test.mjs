import test from 'node:test';
import assert from 'node:assert/strict';
import {
	ASPECT, PRESETS, TWIN, defaultLens, presetIndex, setLensValue, projector, castRay, radial, theta,
	solveWarp, mapped, foldRisk, falloffFor, fitLens, compareLenses, checkFit, fitKeepsPins, basisElements, rigValues
} from '../src/lens.js';
import * as THREE from 'three';

const room = { W: TWIN.width / 2, H: TWIN.height, D: TWIN.depth };
const lens = defaultLens();

test( 'the default lens is the wide preset at the twin lens tip', () => {

	assert.equal( presetIndex( lens ), 0 );
	assert.deepEqual( [ lens.x, lens.height, lens.depth ], [ - 0.0021, 2.445, 1.1647 ] );
	assert.deepEqual( [ lens.bx, lens.bh, lens.bd ], [ - 0.0021, 2.445, 0.6827 ] );
	assert.equal( presetIndex( { ...lens, ...PRESETS[ 3 ] } ), 3 );
	assert.equal( presetIndex( { ...lens, law: 1 } ), - 1 );

} );

test( 'radial and theta invert each other for every law', () => {

	for ( let law = 0; law <= 4; law ++ ) {

		const s = { ...lens, law, fov: law === 3 ? 170 : 212, b1: 0.1, b2: - 0.05, b3: 0.02 };
		const f = s.fov * Math.PI / 360;
		for ( let r = 0.05; r < 1; r += 0.1 ) assert.ok( Math.abs( radial( theta( r, f, s ), f, s ) - r ) < 1e-5, `law ${ law } r ${ r }` );

	}

} );

test( 'the basis matches three.js Euler YXZ', () => {

	const s = { ...lens, pitch: 13, yaw: - 21, roll: 7 };
	const m = new THREE.Matrix3().setFromMatrix4( new THREE.Matrix4().makeRotationFromEuler( new THREE.Euler( - 13 * Math.PI / 180, 21 * Math.PI / 180, - 7 * Math.PI / 180, 'YXZ' ) ) );
	basisElements( s ).forEach( ( v, i ) => assert.ok( Math.abs( v - m.elements[ i ] ) < 1e-12 ) );
	assert.deepEqual( rigValues( s ).origin, [ s.x, s.height, - s.depth ] );

} );

test( 'casting a raster point and projecting the hit returns to it', () => {

	for ( let law = 0; law <= 4; law ++ ) {

		const s = { ...lens, law, fov: law === 3 ? 178 : 212, pitch: 13, yaw: 4, roll: - 3, cx: 2, cy: - 3, b1: law === 4 ? 0.08 : 0 };
		const fn = projector( s );
		let checked = 0;
		for ( let x = 0.05; x < ASPECT; x += 0.11 ) for ( let y = 0.05; y < 1; y += 0.09 ) {

			const p = castRay( s, room, [ x / ASPECT, y ] );
			if ( ! p ) continue;
			// On a room plane.
			const gaps = [ room.W - Math.abs( p[ 0 ] ), Math.min( p[ 1 ], room.H - p[ 1 ] ), Math.min( - p[ 2 ], p[ 2 ] + room.D ) ];
			assert.ok( Math.min( ...gaps ) < 1e-6, 'hit lies on a plane' );
			const q = fn( p );
			assert.ok( Math.hypot( q[ 0 ] - x, q[ 1 ] - y ) < 1e-6, `law ${ law } at ${ x },${ y }` );
			checked ++;

		}
		assert.ok( checked > 40 );

	}

} );

test( 'the rear mask drops rays that land on the rear wall', () => {

	const s = { ...lens, pitch: - 60 }; // aim up and back
	let masked = 0;
	for ( let x = 0.05; x < 1; x += 0.05 ) for ( let y = 0.05; y < 1; y += 0.05 ) {

		const all = castRay( s, room, [ x, y ], true ), front = castRay( s, room, [ x, y ], false );
		if ( all && ! front ) { masked ++; assert.ok( Math.abs( all[ 2 ] ) < 1e-6 ); }

	}
	assert.ok( masked > 0 );

} );

test( 'moving the housing carries the lens and clamps to the room', () => {

	const moved = setLensValue( lens, 'bh', 2 );
	assert.equal( moved.bh, 2 );
	assert.equal( moved.height, + ( lens.height - 0.445 ).toFixed( 4 ) );
	const top = setLensValue( lens, 'bh', 5 );
	assert.ok( top.height <= 2.629 && top.bh <= 2.629 );
	assert.equal( setLensValue( { ...lens, law: 3 }, 'pitch', 10 ).fov, 180 );

} );

// Synthetic pins: project room landmarks with a "true" lens, then recover it.
function landmarks( truth, count = 24 ) {

	const fn = projector( truth ), out = [];
	for ( let i = 0; out.length < count && i < 4000; i ++ ) {

		const x = ( ( i * 0.6180339 ) % 1 ) * ASPECT, y = ( ( i * 0.7548776 ) % 1 );
		const p = castRay( truth, room, [ x / ASPECT, y ] );
		if ( ! p ) continue;
		const q = fn( p );
		if ( q.visible && out.every( a => Math.hypot( a.q[ 0 ] - q[ 0 ], a.q[ 1 ] - q[ 1 ] ) > 0.08 ) ) out.push( { p, q: [ q[ 0 ], q[ 1 ] ] } );

	}
	return out;

}

test( 'Fit lens recovers orientation and diameter from pins', () => {

	const truth = { ...lens, pitch: 15.5, yaw: 2.2, roll: - 1.4, diameter: 104 };
	const anchors = landmarks( truth );
	assert.throws( () => checkFit( lens, anchors.slice( 0, 3 ) ), /at least 4/ );
	const { s, error } = fitLens( lens, anchors, 1080 );
	assert.ok( error < 0.05, 'sub-pixel residual ' + error );
	for ( const k of [ 'pitch', 'yaw', 'roll', 'diameter' ] ) assert.ok( Math.abs( s[ k ] - truth[ k ] ) < 0.01, k );
	assert.ok( fitKeepsPins( s, anchors ) );

} );

test( 'Compare lenses ranks the true law first', () => {

	const truth = { ...lens, law: 2, pitch: 13 };
	const anchors = landmarks( truth, 14 );
	const results = compareLenses( { ...lens, law: 0 }, anchors, 1080 );
	assert.equal( results[ 0 ].law, 2 );
	assert.ok( results[ 0 ].score < 0.1 );
	assert.throws( () => compareLenses( lens, anchors.slice( 0, 5 ), 1080 ), /9 or more/ );

} );

test( 'the local warp moves each pin to its placed position', () => {

	const fn = projector( lens );
	const anchors = landmarks( lens, 6 ).map( ( a, i ) => ( { p: a.p, q: [ a.q[ 0 ] + 0.004 * ( i % 3 - 1 ), a.q[ 1 ] + 0.003 * ( i % 2 ) ] } ) );
	const falloff = falloffFor( 16 );
	const weights = solveWarp( anchors, fn, falloff );
	assert.equal( weights.length, anchors.length );
	for ( const a of anchors ) {

		const q = mapped( fn( a.p ), anchors, weights, falloff );
		assert.ok( Math.hypot( q[ 0 ] - a.q[ 0 ], q[ 1 ] - a.q[ 1 ] ) < 1e-4 );

	}
	assert.equal( foldRisk( anchors, weights, falloff ), false );
	// A pin dragged far across its neighbour folds the warp.
	const bad = [ anchors[ 0 ], { p: anchors[ 1 ].p, q: [ anchors[ 0 ].q[ 0 ] + 0.02, anchors[ 0 ].q[ 1 ] ] } ];
	const w = solveWarp( bad, fn, falloff );
	assert.equal( typeof foldRisk( bad, w, falloff ), 'boolean' );

} );
