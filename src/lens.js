// ARC F9 optics, ported from ARC F9 Studio (src/app.js) without three.js so it
// runs and tests in Node. Every function here matches the Studio's maths, and
// shaders/optics.glsl evaluates the same mapping on the GPU.
//
// Room space: origin at the rear wall's floor midpoint, X right, Y up and
// -Z toward the front wall, in metres. Raster space ("q"): image heights from
// the bottom-left corner, so x runs 0…16/9 and y 0…1.

export const ASPECT = 16 / 9;

export const LAWS = [ 'Equidistant', 'Equisolid', 'Stereographic', 'Orthographic ≤180°', 'Polynomial · 4th' ];
export const LAW_IDS = [ 'equidistant', 'equisolid', 'stereographic', 'orthographic', 'normalized quartic' ];

export const PRESETS = [
	{ name: 'Wide · 212°', fov: 212, diameter: 110, pitch: 13 },
	{ name: 'Half · 180°', fov: 180, diameter: 110, pitch: 13 },
	{ name: 'Legacy', fov: 180, diameter: 145, pitch: 15 },
	{ name: 'Test · 191.9°', fov: 191.9, diameter: 104.2, pitch: 13 }
];

// The twin as ARC F9 Studio measures it from twin.glb (metres). Used until the
// twin has loaded, and to validate profiles from the Studio.
export const TWIN = {
	width: 8.129464626312256,
	height: 2.6297844648361206,
	depth: 6.713135004043579,
	lensTip: [ - 0.0021215919405226935, 2.4449999928474426, - 1.1646815538406372 ],
	body: { bx: - 0.0021, bh: 2.445, bd: 0.6827 }
};

// [ min, max, step ] for every lens setting, as the Studio's sliders.
export const RANGES = {
	pitch: [ - 90, 90, 0.1 ], yaw: [ - 180, 180, 0.1 ], roll: [ - 180, 180, 0.1 ],
	b1: [ - 0.3, 0.3, 0.001 ], b2: [ - 0.3, 0.3, 0.001 ], b3: [ - 0.3, 0.3, 0.001 ],
	fov: [ 120, 250, 0.1 ], diameter: [ 65, 230, 0.1 ],
	bx: [ - 4.06, 4.06, 0.0001 ], bh: [ 0.001, 2.629, 0.0001 ], bd: [ 0.001, 6.712, 0.0001 ],
	x: [ - 4.06, 4.06, 0.0001 ], height: [ 0.001, 2.629, 0.0001 ], depth: [ 0.001, 6.712, 0.0001 ],
	cx: [ - 48, 48, 0.1 ], cy: [ - 48, 48, 0.1 ]
};

export const AUDIENCE_RANGES = { lateral: [ - 3.8, 3.8, 0.01 ], level: [ 0.1, 2.55, 0.01 ], forward: [ 0.1, 6.6, 0.01 ] };

// Moving the housing carries the lens with it.
export const CARRY = { bx: 'x', bh: 'height', bd: 'depth' };

export const LENS_KEYS = [ 'law', 'fov', 'diameter', 'cx', 'cy', 'b1', 'b2', 'b3' ];
export const opticsOnly = s => Object.fromEntries( LENS_KEYS.map( k => [ k, s[ k ] ] ) );

const round4 = v => + v.toFixed( 4 );
export const clamp = ( v, lo, hi ) => Math.max( lo, Math.min( hi, v ) );

export function defaultLens( geom = TWIN ) {

	const [ x, height, z ] = geom.lensTip;
	return {
		...( geom.body ?? TWIN.body ),
		fov: PRESETS[ 0 ].fov, diameter: PRESETS[ 0 ].diameter, pitch: PRESETS[ 0 ].pitch,
		yaw: 0, roll: 0,
		x: round4( x ), height: round4( height ), depth: round4( - z ),
		cx: 0, cy: 0, law: 0, b1: 0, b2: 0, b3: 0
	};

}

// The preset a lens matches, or -1 for Custom.
export function presetIndex( s ) {

	return PRESETS.findIndex( p => [ 'fov', 'diameter', 'pitch' ].every( k => s[ k ] === p[ k ] ) && s.law === 0 );

}

// Set one lens value as the Studio's slider does: clamp, round, and carry
// the lens when the housing moves. Returns a new object.
export function setLensValue( s, key, value ) {

	const next = { ...s };
	const [ min, max, step ] = RANGES[ key ];
	if ( ! Number.isFinite( value ) ) return next;
	value = clamp( step === 1 ? Math.round( value ) : value, min, max );
	const link = CARRY[ key ];
	if ( link ) {

		const [ lo, hi ] = RANGES[ link ];
		const delta = clamp( value - s[ key ], lo - s[ link ], hi - s[ link ] );
		next[ link ] = round4( s[ link ] + delta );
		value = s[ key ] + delta;

	}
	next[ key ] = round4( value );
	if ( next.law === 3 ) next.fov = Math.min( 180, next.fov );
	return next;

}

// Rotation of the optical axis: Euler( -pitch, -yaw, -roll, 'YXZ' ) as three.js
// builds it. Rows of the 3×3 matrix.
export function basis( s ) {

	const rad = Math.PI / 180;
	const x = - s.pitch * rad, y = - s.yaw * rad, z = - s.roll * rad;
	const a = Math.cos( x ), b = Math.sin( x ), c = Math.cos( y ), d = Math.sin( y ), e = Math.cos( z ), f = Math.sin( z );
	const ce = c * e, cf = c * f, de = d * e, df = d * f;
	return [
		[ ce + df * b, de * b - cf, a * d ],
		[ a * f, a * e, - b ],
		[ cf * b - de, df + ce * b, a * c ]
	];

}

// Column-major elements for THREE.Matrix3.fromArray.
export function basisElements( s ) {

	const m = basis( s );
	return [ m[ 0 ][ 0 ], m[ 1 ][ 0 ], m[ 2 ][ 0 ], m[ 0 ][ 1 ], m[ 1 ][ 1 ], m[ 2 ][ 1 ], m[ 0 ][ 2 ], m[ 1 ][ 2 ], m[ 2 ][ 2 ] ];

}

// Uniform values for one rig (correction or mount), as the Studio's sync().
export function rigValues( s ) {

	return {
		curve: [ s.b1, s.b2, s.b3 ],
		origin: [ s.x, s.height, - s.depth ],
		center: [ 0.5 + s.cx / 100, 0.5 + s.cy / 100 ],
		halfFov: s.fov * Math.PI / 360,
		diameter: s.diameter / 100,
		law: s.law,
		basis: basisElements( s )
	};

}

// Normalised image radius for an angle off the axis.
export function radial( a, f, s ) {

	if ( s.law === 1 ) return Math.sin( a / 2 ) / Math.sin( f / 2 );
	if ( s.law === 2 ) return Math.tan( a / 2 ) / Math.tan( f / 2 );
	if ( s.law === 3 ) return Math.sin( a ) / Math.sin( f );
	if ( s.law === 4 ) {

		let l = 0, h = 1;
		for ( let i = 0; i < 25; i ++ ) {

			const r = ( l + h ) / 2;
			if ( r + r * ( 1 - r ) * ( s.b1 + r * ( s.b2 + r * s.b3 ) ) < a / f ) l = r; else h = r;

		}
		return a > f ? 1 + ( a / f - 1 ) / ( 1 - s.b1 - s.b2 - s.b3 ) : ( l + h ) / 2;

	}
	return a / f;

}

// Angle off the axis for a normalised image radius (the inverse of radial).
export function theta( r, f, s ) {

	if ( s.law === 1 ) return 2 * Math.asin( Math.min( 1, r * Math.sin( f / 2 ) ) );
	if ( s.law === 2 ) return 2 * Math.atan( r * Math.tan( f / 2 ) );
	if ( s.law === 3 ) return Math.asin( Math.min( 1, r * Math.sin( f ) ) );
	if ( s.law === 4 ) return ( r + r * ( 1 - r ) * ( s.b1 + r * ( s.b2 + r * s.b3 ) ) ) * f;
	return r * f;

}

// Room point → raster point for a lens. q.visible says whether it lands
// inside both the field and the raster.
export function projector( s ) {

	const m = basis( s ), f = s.fov * Math.PI / 360;
	const ox = s.x, oy = s.height, oz = - s.depth;
	const cx = 0.5 + s.cx / 100, cy = 0.5 + s.cy / 100;
	return p => {

		let dx = p[ 0 ] - ox, dy = p[ 1 ] - oy, dz = p[ 2 ] - oz;
		const n = Math.hypot( dx, dy, dz ) || 1;
		dx /= n; dy /= n; dz /= n;
		// Transpose of the basis: world → lens.
		const lx = m[ 0 ][ 0 ] * dx + m[ 1 ][ 0 ] * dy + m[ 2 ][ 0 ] * dz;
		const ly = m[ 0 ][ 1 ] * dx + m[ 1 ][ 1 ] * dy + m[ 2 ][ 1 ] * dz;
		const lz = m[ 0 ][ 2 ] * dx + m[ 1 ][ 2 ] * dy + m[ 2 ][ 2 ] * dz;
		const len = Math.hypot( lx, ly ), angle = Math.atan2( len, - lz );
		const scale = radial( angle, f, s ) * s.diameter / 200 / Math.max( len, 1e-10 );
		const q = [ ASPECT * cx + lx * scale, cy + ly * scale ];
		q.visible = angle <= f && q[ 0 ] >= 0 && q[ 0 ] <= ASPECT && q[ 1 ] >= 0 && q[ 1 ] <= 1;
		return q;

	};

}

// Raster point → room point, as hit() in optics.glsl (without the warp).
// room is { W, H, D } with W the half width. Returns null outside the circle.
export function castRay( s, room, st, spill = true ) {

	const m = basis( s ), f = s.fov * Math.PI / 360;
	const cx = 0.5 + s.cx / 100, cy = 0.5 + s.cy / 100;
	const px = ( st[ 0 ] - cx ) * ASPECT * 2 / ( s.diameter / 100 ), py = ( st[ 1 ] - cy ) * 2 / ( s.diameter / 100 );
	const r = Math.hypot( px, py );
	if ( r > 1 ) return null;
	const a = theta( r, f, s ), k = Math.sin( a ) / Math.max( r, 1e-7 );
	const local = [ px * k, py * k, - Math.cos( a ) ];
	const d = [ 0, 1, 2 ].map( i => m[ i ][ 0 ] * local[ 0 ] + m[ i ][ 1 ] * local[ 1 ] + m[ i ][ 2 ] * local[ 2 ] );
	const origin = [ s.x, s.height, - s.depth ];
	const lo = [ - room.W, 0, - room.D ], hi = [ room.W, room.H, 0 ];
	const t = d.map( ( v, i ) => Math.abs( ( v >= 0 ? hi[ i ] : lo[ i ] ) - origin[ i ] ) / Math.max( Math.abs( v ), 1e-8 ) );
	if ( ! spill && d[ 2 ] > 0 && t[ 2 ] <= Math.min( t[ 0 ], t[ 1 ] ) ) return null;
	const best = Math.min( ...t );
	return origin.map( ( o, i ) => o + d[ i ] * best );

}

// --- Local warp: compactly supported radial basis functions ----------------

export const dist = ( a, b ) => Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] );
export const same = ( a, b ) => !! a && !! b && a.every( ( x, i ) => Math.abs( x - b[ i ] ) < 1e-5 );

export function kernel( a, b, falloff ) {

	const r = dist( a, b ) * falloff;
	return Math.max( 0, 1 - r ) ** 4 * ( 1 + 4 * r );

}

// Gauss–Jordan elimination with partial pivoting. rows are augmented; returns
// the solution columns.
export function linear( rows ) {

	const n = rows.length;
	for ( let i = 0; i < n; i ++ ) {

		let m = i;
		for ( let j = i + 1; j < n; j ++ ) if ( Math.abs( rows[ j ][ i ] ) > Math.abs( rows[ m ][ i ] ) ) m = j;
		[ rows[ i ], rows[ m ] ] = [ rows[ m ], rows[ i ] ];
		const div = rows[ i ][ i ];
		for ( let k = i; k < rows[ i ].length; k ++ ) rows[ i ][ k ] /= div;
		for ( let j = 0; j < n; j ++ ) if ( j !== i ) {

			const t = rows[ j ][ i ];
			for ( let k = i; k < rows[ i ].length; k ++ ) rows[ j ][ k ] -= t * rows[ i ][ k ];

		}

	}
	return rows.map( r => r.slice( n ) );

}

// Reach is the support radius in percent of the image height.
export const falloffFor = reach => 100 / reach;

// Weights that move each pin from where the lens puts it to where it was
// placed. The shader adds them to the raster before casting.
export function solveWarp( anchors, projectPoint, falloff ) {

	if ( ! anchors.length ) return [];
	const bases = anchors.map( a => projectPoint( a.p ) );
	return linear( anchors.map( ( { q }, i ) => [
		...anchors.map( ( a, j ) => kernel( q, a.q, falloff ) + ( i === j ? 0.00001 : 0 ) ),
		bases[ i ][ 0 ] - q[ 0 ], bases[ i ][ 1 ] - q[ 1 ]
	] ) );

}

// Where a lens point appears once the warp applies (fixed-point inverse).
export function mapped( base, anchors, weights, falloff ) {

	let q = base;
	for ( let j = 0; j < 12 && weights.length; j ++ ) {

		let x = base[ 0 ], y = base[ 1 ];
		weights.forEach( ( [ dx, dy ], i ) => {

			const w = kernel( anchors[ i ].q, q, falloff );
			x -= dx * w; y -= dy * w;

		} );
		if ( dist( q, [ x, y ] ) < 1e-6 ) break;
		q = [ x, y ];

	}
	return q;

}

// True when the warp's Jacobian folds near a pin.
export function foldRisk( anchors, weights, falloff ) {

	for ( const a of anchors ) {

		for ( const [ dx, dy ] of [ [ 0, 0 ], [ 0.02, 0 ], [ - 0.02, 0 ], [ 0, 0.02 ], [ 0, - 0.02 ] ] ) {

			let xx = 1, xy = 0, yx = 0, yy = 1;
			weights.forEach( ( [ wx, wy ], i ) => {

				const x = a.q[ 0 ] + dx - anchors[ i ].q[ 0 ], y = a.q[ 1 ] + dy - anchors[ i ].q[ 1 ], k = falloff;
				const m = - 20 * k * k * Math.max( 0, 1 - k * Math.hypot( x, y ) ) ** 3;
				xx += wx * m * x; xy += wx * m * y; yx += wy * m * x; yy += wy * m * y;

			} );
			if ( xx * yy - xy * yx <= 0 ) return true;

		}

	}
	return false;

}

// Lens error in raster pixels before the local warp.
export function lensRMS( anchors, projectPoint, rasterHeight ) {

	const bases = anchors.map( a => projectPoint( a.p ) );
	const rms = Math.sqrt( bases.reduce( ( v, b, i ) => v + dist( b, anchors[ i ].q ) ** 2, 0 ) / Math.max( 1, bases.length ) ) * rasterHeight;
	return { rms, outside: bases.some( b => ! b.visible ) };

}

// --- Fitting ---------------------------------------------------------------

// Levenberg–Marquardt over pitch, yaw, roll and diameter (and the curve for
// the polynomial law), as the Studio's Fit lens.
export function fitLens( seed, training, rasterHeight ) {

	const keys = [ 'pitch', 'yaw', 'roll', 'diameter', ...( seed.law === 4 ? [ 'b1', 'b2', 'b3' ] : [] ) ];
	const residual = s => {

		const fn = projector( s );
		return training.flatMap( a => fn( a.p ).map( ( x, i ) => ( x - a.q[ i ] ) * rasterHeight ) );

	};
	const sum = v => v.reduce( ( a, x ) => a + x * x, 0 );
	const dot = ( a, b ) => a.reduce( ( t, x, i ) => t + x * b[ i ], 0 );
	let s = { ...seed }, v = residual( s ), lambda = 0.01;
	for ( let iter = 0; iter < 40; iter ++ ) {

		const cols = keys.map( k => residual( { ...s, [ k ]: s[ k ] + 0.0001 } ).map( ( x, i ) => ( x - v[ i ] ) * 10000 ) );
		const delta = linear( cols.map( ( a, i ) => [ ...cols.map( ( b, j ) => dot( a, b ) + ( i === j ? lambda * ( 1 + dot( a, a ) ) : 0 ) ), - dot( a, v ) ] ) );
		const trial = { ...s };
		keys.forEach( ( k, i ) => { trial[ k ] = clamp( s[ k ] + delta[ i ][ 0 ], RANGES[ k ][ 0 ], RANGES[ k ][ 1 ] ); } );
		const w = residual( trial );
		if ( sum( w ) < sum( v ) ) { v = w; s = trial; lambda *= 0.5; } else lambda *= 4;

	}
	return { s, error: Math.sqrt( sum( v ) / training.length ) };

}

// Throws with the Studio's guidance when the pins cannot support a fit.
export function checkFit( settings, anchors ) {

	const poly = settings.law === 4;
	if ( anchors.length < ( poly ? 8 : 4 ) ) throw new Error( poly ? 'Pin at least 8 points at varied radii' : 'Pin at least 4 distributed points' );

}

// Leave-one-out comparison of the five laws. Sorted, best first.
export function compareLenses( settings, anchors, rasterHeight ) {

	if ( anchors.length < 9 ) throw new Error( 'Pin 9 or more landmarks across the image, including the rim and center' );
	const span = k => Math.max( ...anchors.map( a => a.q[ k ] ) ) - Math.min( ...anchors.map( a => a.q[ k ] ) );
	if ( span( 0 ) < 0.3 || span( 1 ) < 0.15 ) throw new Error( 'Distribute pins across both sides and at different heights' );
	const results = [];
	for ( let law = 0; law <= 4; law ++ ) {

		if ( law === 3 && settings.fov > 180 ) continue;
		const seed = { ...settings, law, b1: 0, b2: 0, b3: 0 };
		let total = 0;
		for ( let i = 0; i < anchors.length; i ++ ) {

			const fit = fitLens( seed, anchors.filter( ( _, j ) => i !== j ), rasterHeight );
			const q = projector( fit.s )( anchors[ i ].p );
			if ( ! q.visible ) { total = Infinity; break; }
			total += dist( q, anchors[ i ].q ) ** 2;

		}
		results.push( { law, name: LAWS[ law ], score: Math.sqrt( total / anchors.length ) * rasterHeight, fit: fitLens( seed, anchors, rasterHeight ) } );

	}
	return results.sort( ( a, b ) => a.score - b.score );

}

// A fit may only apply when every pin stays inside the image.
export function fitKeepsPins( s, anchors ) {

	const predict = projector( s );
	return anchors.every( a => predict( a.p ).visible );

}
