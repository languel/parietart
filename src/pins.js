// Calibration handles: the room's corners, seam points and grid intersections
// that fall inside the projector's footprint, as ARC F9 Studio's refreshPins.
import { falloffFor, foldRisk, lensRMS, mapped, projector, same, solveWarp } from './lens.js';

export const DENSITY = [ 'Corners', 'Seams', 'All grid points' ];
export const MAX_PINS = 32;

// state: the add-on state (correction, calibration, rearSpill).
// room: { W, H, D }; grid: gridValues(); rasterHeight: pixels.
export function calibrate( state, room, grid, rasterHeight ) {

	const { anchors, reach, warp, density } = state.calibration;
	const projectPoint = projector( state.correction );
	const falloff = falloffFor( reach );
	const weights = warp ? solveWarp( anchors, projectPoint, falloff ) : [];
	const lookup = p => anchors.find( a => same( a.p, p ) );
	const points = [];
	const axis = ( lo, hi, step, org ) => {

		const arr = [ lo, hi ];
		if ( density ) for ( let v = org + Math.ceil( ( lo - org ) / step ) * step; v < hi - 0.0001; v += step ) if ( v > lo + 0.0001 ) arr.push( v );
		return arr;

	};
	const xs = axis( - room.W, room.W, grid.pitch[ 0 ], grid.origin[ 0 ] );
	const ys = axis( 0, room.H, grid.pitch[ 1 ], grid.origin[ 1 ] );
	const zs = axis( 0, room.D, grid.pitch[ 2 ], grid.origin[ 2 ] );
	const add = ( p, n ) => {

		const b = projectPoint( p ), a = lookup( p );
		if ( ( ! b.visible || ( ! state.rearSpill && p[ 2 ] === 0 && n === 1 ) ) && ! a ) return;
		const q = a && weights.length ? a.q : mapped( b, anchors, weights, falloff );
		points.push( { p, q, n, a } );

	};
	for ( let i = 0; i < xs.length; i ++ ) for ( let j = 0; j < ys.length; j ++ ) for ( let k = 0; k < zs.length; k ++ ) {

		const n = + ( i < 2 ) + ( j < 2 ) + ( k < 2 );
		if ( n >= 3 - density ) add( [ xs[ i ], ys[ j ], - zs[ k ] ], n );

	}
	for ( const a of anchors ) if ( ! points.some( r => same( r.p, a.p ) ) ) add( a.p, 0 );
	const { rms, outside } = lensRMS( anchors, projectPoint, rasterHeight );
	return { points, weights, falloff, fold: foldRisk( anchors, weights, falloff ), rms, outside };

}

// Find the handle nearest a raster point within 14 screen pixels.
// h is the drawn image height in screen pixels.
export function nearest( points, q, h ) {

	let best = null;
	for ( const r of points ) if ( ! best || Math.hypot( q[ 0 ] - r.q[ 0 ], q[ 1 ] - r.q[ 1 ] ) < Math.hypot( q[ 0 ] - best.q[ 0 ], q[ 1 ] - best.q[ 1 ] ) ) best = r;
	if ( ! best || Math.hypot( q[ 0 ] - best.q[ 0 ], q[ 1 ] - best.q[ 1 ] ) * h > 14 ) return null;
	return best;

}
