// Ported from ARC F9 Studio's tests/ensemble.mjs: every stroke and echo stays
// inside its performer's wall slot and between floor and ceiling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cast, ensemble, maxTrail, setClips } from '../src/dance/ensemble.js';

setClips( JSON.parse( await readFile( new URL( '../addons/arcf9/assets/steps.json', import.meta.url ) ) ) );

test( 'dancers stay inside their slots', () => {

	const W = 8.129, D = 6.713, H = 2.63, stage = ensemble( W, D, H );
	const { geometry } = stage.scene.children[ 0 ], points = geometry.attributes.position;
	let lowest = Infinity, highest = 0, margin = Infinity;
	for ( let n = 2; n <= 4; n ++ ) for ( let seed = 1; seed <= 3; seed ++ ) {

		const actors = cast( W, D, H, n, seed );
		stage.render( actors, 0, maxTrail );
		assert.ok( geometry.drawRange.count <= points.count );
		for ( let t = - 1; t < 40; t += 0.53 ) for ( const a of actors ) {

			stage.render( [ a ], t, t < 1 ? maxTrail : 0 );
			assert.ok( geometry.drawRange.count > 0 );
			for ( let i = 0; i < geometry.drawRange.count; i ++ ) {

				const x = points.getX( i ) - a.x, y = points.getY( i ) - a.y;
				lowest = Math.min( lowest, y ); highest = Math.max( highest, y );
				margin = Math.min( margin, a.slot / 2 - Math.abs( x ) );

			}

		}

	}
	assert.ok( lowest > 0.012 && highest < H - 0.012 && margin > 0.012, JSON.stringify( { lowest, highest, margin } ) );

} );

test( 'the trail history reproduces the same strokes after seeking', () => {

	const stage = ensemble( 8.129, 6.713, 2.63 ), actors = cast( 8.129, 6.713, 2.63, 4, 42 );
	const { geometry } = stage.scene.children[ 0 ], points = geometry.attributes.position;
	const capture = ( t, seconds ) => { stage.render( actors, t, seconds ); return points.array.slice( 0, geometry.drawRange.count * 3 ); };
	const full = capture( 1.23, maxTrail );
	assert.ok( full.length > capture( 1.23, 5 ).length );
	capture( 33, maxTrail );
	assert.deepEqual( capture( 1.23, maxTrail ), full );

} );
