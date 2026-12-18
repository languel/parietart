// The add-on's state, kept in the Scene's userData.arcf9 so it saves with the
// project, undoes and reaches runtime(). Profiles, calibrations and lens files
// use ARC F9 Studio's JSON formats, so files move between the two.
import { AUDIENCE_RANGES, LAW_IDS, LENS_KEYS, RANGES, TWIN, defaultLens, opticsOnly, same } from './lens.js';
import { GRID_DEFAULTS, validGrid } from './grid.js';
import { MAX_PINS } from './pins.js';

export const STATE_FORMAT = 'parietart-arcf9-1';
export const SOURCES = [ 'flow', 'unstill', 'black', 'scene', 'media' ];
export const SOURCE_LABELS = { flow: 'Flow field', unstill: 'Unstill · Collage', black: 'Black', scene: 'Threeditor scene', media: 'Image or movie' };
export const FINISHES = [ 'Clean · white', 'Clean · stone', 'Original · baked', 'Matte white' ];
export const EDGE_LOOKS = [ 'Seams only', 'Glow · warm white', 'Glow · cyan', 'Glow · amber' ];
export const PREVIEWS = [ 'Sampled', 'Ideal', 'Pixel density' ];
export const MEDIA_LAYOUTS = [ '360° panorama', 'Front wall · fit', '360° · Room fit' ];
export const WALL_MODES = [ 'Original scene', 'Wrap media around walls', 'Separate wall screens' ];
export const WALLS = [ 'Front', 'Right', 'Rear', 'Left' ];
export const LAYERS = [ 'twin', 'edges', 'grid', 'content' ];

export const roomOf = geom => ( { W: geom.width / 2, H: geom.height, D: geom.depth } );
export const wallWidth = ( i, geom ) => i % 2 ? geom.depth : geom.width;
export const fullBox = ( i, geom ) => [ 0, 0, wallWidth( i, geom ), geom.height ];

export function defaultState( geom = TWIN ) {

	const lens = defaultLens( geom );
	return {
		format: STATE_FORMAT,
		correction: { ...lens },
		mount: { ...lens },
		linked: true,
		rearSpill: true,
		audience: { lateral: 0, level: 1.55, forward: 3.15 },
		grid: { ...GRID_DEFAULTS },
		calibration: { anchors: [], reach: 16, warp: true, density: 0, selected: null },
		layers: {
			projector: { twin: false, edges: false, grid: false, content: true },
			monitor: { twin: false, edges: false, grid: true, content: true }
		},
		display: { finish: 0, send: 0, look: 1, edges: 100, bloom: 85, studioLight: true, ambient: 20, hardware: true, plain: false, led: false },
		monitor: { preview: 1, samples: 1 },
		raster: 1920,
		source: 'flow',
		media: { url: '', name: '', layout: 0, azimuth: 0, elevation: 0 },
		scene: { wallStage: false },
		unstill: { cast: 3, tempo: 1, trail: 5, seed: 1 },
		walls: { mode: 0, shift: 0, face: 0, boxes: [ 0, 1, 2, 3 ].map( i => fullBox( i, geom ) ), urls: [ '', '', '', '' ], names: [ '', '', '', '' ] },
		play: { output: 'projector', view: 'orbit', drift: false }
	};

}

// Fill in anything a saved state lacks, so older projects keep loading.
export function normalizeState( saved, geom = TWIN ) {

	const base = defaultState( geom );
	if ( ! saved || typeof saved !== 'object' ) return base;
	const merge = ( a, b ) => {

		if ( ! b || typeof b !== 'object' || Array.isArray( b ) ) return b === undefined ? a : b;
		const out = { ...a };
		for ( const [ k, v ] of Object.entries( b ) ) out[ k ] = a && typeof a[ k ] === 'object' && ! Array.isArray( a[ k ] ) && a[ k ] !== null ? merge( a[ k ], v ) : v;
		return out;

	};
	const state = merge( base, saved );
	state.format = STATE_FORMAT;
	if ( ! SOURCES.includes( state.source ) ) state.source = 'flow';
	if ( ! [ 1920, 3840 ].includes( state.raster ) ) state.raster = 1920;
	if ( ! Array.isArray( state.calibration.anchors ) ) state.calibration.anchors = [];
	return state;

}

export const rasterSize = state => [ state.raster, state.raster * 9 / 16 ];

// --- Studio profiles ("arc-f9-2") -----------------------------------------

export function makeProfile( state, geom = TWIN ) {

	const { display: d, layers, calibration: c } = state;
	return {
		format: 'arc-f9-2',
		display: {
			finish: d.finish, send: 1 + d.send, monitorEdges: layers.monitor.edges, sendEdges: layers.projector.edges,
			look: d.look, edges: d.edges, bloom: d.bloom, studioLight: d.studioLight, ambient: d.ambient, hardware: d.hardware,
			mt: layers.monitor.twin, mc: layers.monitor.content, mg: layers.monitor.grid, plain: d.plain
		},
		calibration: {
			anchors: structuredClone( c.anchors ),
			selectedIndex: c.anchors.findIndex( a => same( a.p, c.selected ) ),
			density: c.density, reach: c.reach, warp: c.warp
		},
		walls: { boxes: structuredClone( state.walls.boxes ), mode: state.walls.mode, shift: state.walls.shift, names: [ ...state.walls.names ] },
		grid: { ...state.grid },
		linked: state.linked,
		rearSpill: state.rearSpill,
		status: 'Twin estimate, unmeasured',
		units: 'meters',
		axes: 'rear floor midpoint, X right, Y up, -Z toward front',
		room: { width: geom.width, height: geom.height, depth: geom.depth, lensTip: [ ...geom.lensTip ] },
		raster: rasterSize( state ),
		correction: { ...state.correction },
		virtualMount: { ...state.mount },
		audience: { ...state.audience },
		lensLaws: LAW_IDS,
		conventions: 'Degrees, positive pitch down, yaw right, roll clockwise. Diameter in percent of height. Shift in percent of respective dimension, positive right and up. UV bottom left. EXR RGB = XYZ, A = valid. Rear hits follow rearSpill. LED preview is separate. Housing uses bx, bh, bd. Lens uses x, height, depth. Both use right, height, positive forward.'
	};

}

export function makeCalibration( state, geom = TWIN ) {

	const j = makeProfile( state, geom );
	delete j.walls; delete j.audience; delete j.display;
	j.format = 'arc-f9-calibration-1';
	return j;

}

const inRange = ( v, [ lo, hi ] ) => Number.isFinite( v ) && v >= lo && v <= hi;
const near = ( a, b ) => Math.abs( a - b ) < 1e-6;
const fail = message => { throw new Error( message ); };

function checkLens( p ) {

	if ( ! p || typeof p !== 'object' ) fail( 'Missing lens settings' );
	for ( const k of [ 'b1', 'b2', 'b3' ] ) p[ k ] ??= 0;
	for ( const [ k, range ] of Object.entries( RANGES ) ) if ( ! inRange( p[ k ], range ) ) fail( `Lens value ${ k } is out of range` );
	if ( ! [ 0, 1, 2, 3, 4 ].includes( p.law ) || p.law === 3 && p.fov > 180 ) fail( 'Unknown lens law' );

}

function checkCalibration( c, room ) {

	const valid = ( a, n ) => Array.isArray( a ) && a.length === n && a.every( Number.isFinite );
	if ( ! Array.isArray( c.anchors ) || c.anchors.length > MAX_PINS || typeof c.warp !== 'boolean' || ! inRange( c.reach, [ 3, 45 ] ) ) fail( 'Invalid calibration' );
	for ( const { p, q } of c.anchors ) {

		if ( ! valid( p, 3 ) || ! valid( q, 2 ) || Math.abs( p[ 0 ] ) > room.W + 0.001 || p[ 1 ] < 0 || p[ 1 ] > room.H + 0.001 || p[ 2 ] > 0 || p[ 2 ] < - room.D - 0.001 ||
			q[ 0 ] < 0 || q[ 0 ] > 16 / 9 || q[ 1 ] < 0 || q[ 1 ] > 1 ) fail( 'A pin lies outside the room or raster' );

	}

}

// Apply a Studio profile (arc-f9-1 or arc-f9-2) to the state. With only,
// apply just its calibration: lens, mount, raster, grid, warp and pins.
// Returns the new state; throws when the file doesn't fit this twin.
export function applyProfile( state, input, geom = TWIN, { only = false, keepLens = false } = {} ) {

	const j = structuredClone( input );
	const room = roomOf( geom );
	if ( only ) {

		if ( ! j?.calibration || ! [ 'arc-f9-calibration-1', 'arc-f9-2' ].includes( j.format ) ) fail( 'Not a calibration file' );
		j.format = 'arc-f9-2';
		j.audience = { ...state.audience };
		if ( ! [ 0, 1, 2 ].includes( j.calibration.density ?? 0 ) ) fail( 'Invalid handle density' );

	}
	if ( ! [ 'arc-f9-1', 'arc-f9-2' ].includes( j?.format ) ) fail( 'Not an ARC F9 profile' );
	if ( ! Array.isArray( j.raster ) || ! [ 1920, 3840 ].includes( j.raster[ 0 ] ) || j.raster[ 1 ] !== j.raster[ 0 ] * 9 / 16 ) fail( 'Unsupported raster' );
	if ( ! j.room || [ 'width', 'height', 'depth' ].some( k => ! near( j.room[ k ], geom[ k ] ) ) ) fail( 'This profile was made for a different room' );
	if ( j.format === 'arc-f9-1' ) {

		Object.assign( j.correction, geom.body ?? TWIN.body );
		Object.assign( j.virtualMount, geom.body ?? TWIN.body );
		j.linked = false; j.rearSpill = false;

	}
	if ( typeof j.linked !== 'boolean' || typeof j.rearSpill !== 'boolean' ) fail( 'Invalid link settings' );
	if ( keepLens ) {

		Object.assign( j.correction, opticsOnly( state.correction ) );
		Object.assign( j.virtualMount, opticsOnly( state.mount ) );

	}
	checkLens( j.correction );
	checkLens( j.virtualMount );
	const grid = j.grid === undefined ? { ...GRID_DEFAULTS } : j.grid;
	if ( ! validGrid( grid ) ) fail( 'Invalid grid' );
	if ( ! j.audience || Object.entries( AUDIENCE_RANGES ).some( ( [ k, r ] ) => ! inRange( j.audience[ k ], r ) ) ) fail( 'Invalid audience position' );
	const c = j.calibration ?? { anchors: [], reach: 16, warp: true };
	checkCalibration( c, room );
	const display = only ? null : j.display;
	if ( display && ( ! [ 0, 1, 2, 3 ].includes( display.finish ) || ! [ 0, 1, 2, 3, 4 ].includes( display.send ) || ! inRange( display.ambient, [ 0, 100 ] ) ||
		[ 'hardware', 'mt', 'mc', 'mg', 'plain' ].some( k => typeof display[ k ] !== 'boolean' ) ) ) fail( 'Invalid display settings' );
	const w = only ? null : j.walls;
	if ( w && ( ! [ 0, 1, 2 ].includes( w.mode ) || ! Number.isFinite( w.shift ) || ! Array.isArray( w.boxes ) || w.boxes.length !== 4 ||
		w.boxes.some( ( b, i ) => ! Array.isArray( b ) || b.length !== 4 || ! b.every( Number.isFinite ) || b[ 0 ] < 0 || b[ 1 ] < 0 || b[ 2 ] <= 0 || b[ 3 ] <= 0 ||
			b[ 0 ] + b[ 2 ] > wallWidth( i, geom ) + 0.001 || b[ 1 ] + b[ 3 ] > geom.height + 0.001 ) ||
		! Array.isArray( w.names ) || w.names.length !== 4 || w.names.some( n => typeof n !== 'string' ) ) ) fail( 'Invalid wall layout' );

	const next = structuredClone( state );
	next.correction = { ...next.correction, ...j.correction };
	next.mount = { ...next.mount, ...j.virtualMount };
	next.audience = { ...j.audience };
	next.grid = { ...grid };
	next.linked = j.linked;
	next.rearSpill = j.rearSpill;
	next.raster = j.raster[ 0 ];
	next.calibration = {
		anchors: structuredClone( c.anchors ), reach: c.reach, warp: c.warp, density: c.density ?? 0,
		selected: Number.isInteger( c.selectedIndex ) ? c.anchors[ c.selectedIndex ]?.p ?? null : null
	};
	if ( display ) {

		Object.assign( next.display, {
			finish: display.finish, send: Math.max( 0, display.send - 1 ), look: [ 0, 1, 2, 3 ].includes( display.look ) ? display.look : 0,
			bloom: Number.isFinite( display.bloom ) ? display.bloom : 85, edges: inRange( display.edges, [ 0, 100 ] ) ? display.edges : 100, studioLight: display.studioLight !== false,
			ambient: display.ambient, hardware: display.hardware, plain: display.plain
		} );
		Object.assign( next.layers.monitor, { twin: display.mt, content: display.mc, grid: display.mg, edges: display.monitorEdges === true } );
		next.layers.projector.edges = display.sendEdges === true;

	}
	if ( w ) {

		next.walls = { ...next.walls, mode: w.mode, shift: w.shift, boxes: structuredClone( w.boxes ),
			names: [ ...w.names ], urls: next.walls.urls.map( ( u, i ) => next.walls.names[ i ] === w.names[ i ] ? u : '' ) };

	}
	return next;

}

// --- Lens files ("arc-f9-lens-1") -------------------------------------------

export const lensFile = state => ( { format: 'arc-f9-lens-1', correction: opticsOnly( state.correction ) } );

// Read the optics from a lens file, calibration or Studio profile.
export function readLens( data ) {

	if ( ! [ 'arc-f9-lens-1', 'arc-f9-calibration-1', 'arc-f9-2', 'arc-f9-1' ].includes( data?.format ) || ! data.correction ) fail( 'Not a lens file' );
	const next = opticsOnly( data.correction );
	if ( data.format !== 'arc-f9-lens-1' && next.law !== 4 ) for ( const k of [ 'b1', 'b2', 'b3' ] ) next[ k ] ??= 0;
	if ( ! [ 0, 1, 2, 3, 4 ].includes( next.law ) || next.law === 3 && next.fov > 180 ) fail( 'Unknown lens law' );
	for ( const k of LENS_KEYS.slice( 1 ) ) if ( ! inRange( next[ k ], RANGES[ k ] ) ) fail( `Lens value ${ k } is out of range` );
	return next;

}

// Apply optics to the correction, and to the mount while linked.
export function applyLens( state, optics ) {

	const next = structuredClone( state );
	Object.assign( next.correction, optics );
	if ( next.linked ) Object.assign( next.mount, next.correction );
	return next;

}
