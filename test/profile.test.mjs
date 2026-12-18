import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TWIN, projector } from '../src/lens.js';
import { GRID_DEFAULTS, gridValues, validGrid } from '../src/grid.js';
import { calibrate } from '../src/pins.js';
import {
	defaultState, normalizeState, makeProfile, makeCalibration, applyProfile, lensFile, readLens, applyLens, roomOf
} from '../src/profile.js';

const sample = JSON.parse( await readFile( new URL( './fixtures/ARC-F9-profile.json', import.meta.url ) ) );

test( 'the sample profile from ARC F9 Studio loads', () => {

	const state = applyProfile( defaultState(), sample );
	assert.deepEqual( state.correction, { ...state.correction, ...sample.correction } );
	assert.deepEqual( state.audience, sample.audience );
	assert.equal( state.linked, sample.linked );
	assert.equal( state.raster, 1920 );

} );

test( 'profiles round-trip through the Studio format', () => {

	const state = defaultState();
	state.correction.pitch = 11.5;
	state.linked = false;
	state.mount.yaw = 3;
	state.grid.mode = 1;
	state.layers.monitor.edges = true;
	state.display.finish = 2;
	state.calibration.anchors = [ { p: [ - TWIN.width / 2, 0, - TWIN.depth ], q: [ 0.4, 0.2 ] } ];
	state.calibration.selected = state.calibration.anchors[ 0 ].p;
	const profile = JSON.parse( JSON.stringify( makeProfile( state ) ) );
	assert.equal( profile.format, 'arc-f9-2' );
	assert.equal( profile.calibration.selectedIndex, 0 );
	const back = applyProfile( defaultState(), profile );
	for ( const key of [ 'correction', 'mount', 'grid', 'linked', 'rearSpill', 'audience', 'raster' ] ) assert.deepEqual( back[ key ], state[ key ], key );
	assert.deepEqual( back.calibration.anchors, state.calibration.anchors );
	assert.equal( back.layers.monitor.edges, true );
	assert.equal( back.display.finish, 2 );

} );

test( 'calibrations apply only the calibration and can keep the lens', () => {

	const source = defaultState();
	source.correction.pitch = 20; source.correction.law = 2; source.correction.fov = 190;
	source.audience.level = 2;
	const cal = makeCalibration( source );
	assert.equal( cal.format, 'arc-f9-calibration-1' );
	assert.equal( cal.audience, undefined );
	const target = defaultState();
	const applied = applyProfile( target, cal, TWIN, { only: true } );
	assert.equal( applied.correction.pitch, 20 );
	assert.equal( applied.audience.level, target.audience.level );
	const kept = applyProfile( target, cal, TWIN, { only: true, keepLens: true } );
	assert.equal( kept.correction.law, 0 );
	assert.equal( kept.correction.pitch, 20 );

} );

test( 'profiles for another room or with bad values are refused', () => {

	assert.throws( () => applyProfile( defaultState(), { ...sample, room: { ...sample.room, width: 9 } } ), /different room/ );
	assert.throws( () => applyProfile( defaultState(), { ...sample, correction: { ...sample.correction, pitch: 400 } } ), /pitch/ );
	assert.throws( () => applyProfile( defaultState(), { ...sample, raster: [ 1280, 720 ] } ), /raster/ );
	assert.throws( () => applyProfile( defaultState(), { format: 'nope' } ), /Not an ARC F9/ );

} );

test( 'arc-f9-1 profiles load unlinked with the rear masked', () => {

	const old = { ...structuredClone( sample ), format: 'arc-f9-1' };
	const state = applyProfile( defaultState(), old );
	assert.equal( state.linked, false );
	assert.equal( state.rearSpill, false );
	assert.equal( state.correction.bd, TWIN.body.bd );

} );

test( 'lens files carry optics only', () => {

	const state = defaultState();
	state.correction.law = 4; state.correction.b1 = 0.1; state.correction.pitch = 30;
	const file = lensFile( state );
	assert.deepEqual( Object.keys( file.correction ).sort(), [ 'b1', 'b2', 'b3', 'cx', 'cy', 'diameter', 'fov', 'law' ] );
	const next = applyLens( defaultState(), readLens( file ) );
	assert.equal( next.correction.law, 4 );
	assert.equal( next.correction.pitch, defaultState().correction.pitch );
	assert.equal( next.mount.b1, 0.1, 'linked mount follows' );
	assert.throws( () => readLens( { format: 'arc-f9-lens-1', correction: { ...file.correction, law: 3, fov: 200 } } ), /law/ );

} );

test( 'saved states gain new defaults', () => {

	const state = normalizeState( { correction: { pitch: 5 }, source: 'bogus', layers: { projector: { grid: true } } } );
	assert.equal( state.correction.pitch, 5 );
	assert.equal( state.correction.fov, 212 );
	assert.equal( state.source, 'flow' );
	assert.equal( state.layers.projector.grid, true );
	assert.equal( state.layers.projector.content, true );

} );

test( 'grid values follow the Studio', () => {

	const room = roomOf( TWIN );
	assert.ok( validGrid( GRID_DEFAULTS ) );
	const square = gridValues( GRID_DEFAULTS, room );
	assert.deepEqual( square.pitch, [ 0.5, 0.5, 0.5 ] );
	assert.deepEqual( square.pen, [ 0.015, 0.03, 1, 1 ] );
	const fit = gridValues( { ...GRID_DEFAULTS, mode: 1 }, room );
	assert.ok( Math.abs( fit.pitch[ 0 ] * 16 - TWIN.width ) < 1e-12 );
	assert.ok( Math.abs( fit.origin[ 0 ] + room.W ) < 1e-12 );

} );

test( 'calibration handles: corners first, more with density', () => {

	const state = defaultState();
	const room = roomOf( TWIN ), grid = gridValues( state.grid, room );
	const corners = calibrate( state, room, grid, 1080 );
	assert.ok( corners.points.length > 0 && corners.points.length <= 8 );
	assert.ok( corners.points.every( r => r.n === 3 ) );
	state.calibration.density = 2;
	const all = calibrate( state, room, grid, 1080 );
	assert.ok( all.points.length > corners.points.length * 4 );
	// A pin lands where it was placed.
	const r = all.points[ 5 ];
	state.calibration.anchors = [ { p: r.p, q: [ r.q[ 0 ] + 0.01, r.q[ 1 ] ] } ];
	const pinned = calibrate( state, room, grid, 1080 );
	const back = pinned.points.find( x => x.a );
	assert.deepEqual( back.q, state.calibration.anchors[ 0 ].q );
	assert.ok( pinned.rms > 5 && pinned.rms < 20 );
	assert.ok( projector( state.correction )( r.p ).visible );

} );
