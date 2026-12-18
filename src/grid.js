// The parametric grid of ARC F9 Studio. Square cells share one pitch from the
// rear floor midpoint; Fit room divides each dimension into whole cells from
// the rear left floor corner.

export const GRID_DEFAULTS = {
	mode: 0, ink: 0, spacing: 50, nx: 16, ny: 5, nz: 13, weight: 15, dotSize: 60,
	ox: 0, oy: 0, oz: 0, levelGrid: 100, lines: true, dots: true, edges: true, tint: true
};

export const GRID_RANGES = {
	spacing: [ 10, 200, 0.5 ], nx: [ 1, 32, 1 ], ny: [ 1, 32, 1 ], nz: [ 1, 32, 1 ],
	weight: [ 1, 50, 1 ], dotSize: [ 2, 80, 1 ],
	ox: [ - 200, 200, 0.5 ], oy: [ - 200, 200, 0.5 ], oz: [ - 200, 200, 0.5 ], levelGrid: [ 1, 150, 1 ]
};

export const GRID_PARTS = [ 'lines', 'dots', 'edges', 'tint' ];

// room is { W, H, D } with W the half width.
export function gridValues( grid, room ) {

	const { W, H, D } = room;
	return {
		pitch: grid.mode ? [ 2 * W / grid.nx, H / grid.ny, D / grid.nz ] : [ grid.spacing / 100, grid.spacing / 100, grid.spacing / 100 ],
		origin: [ grid.ox / 100 - ( grid.mode ? W : 0 ), grid.oy / 100, grid.oz / 100 ],
		pen: [ grid.lines ? grid.weight / 1000 : 0, grid.dots ? grid.dotSize / 2000 : 0, + grid.edges, + grid.tint ],
		color: grid.ink,
		level: grid.levelGrid / 100
	};

}

export function gridLabel( grid ) {

	return grid.mode ? [ grid.nx, grid.ny, grid.nz ].join( ' × ' ) + ' cells' : grid.spacing + ' cm';

}

export function validGrid( g ) {

	return !! g && [ 0, 1 ].includes( g.mode ) && [ 0, 1, 2 ].includes( g.ink ) &&
		GRID_PARTS.every( k => typeof g[ k ] === 'boolean' ) &&
		Object.entries( GRID_RANGES ).every( ( [ k, [ lo, hi ] ] ) => Number.isFinite( g[ k ] ) && g[ k ] >= lo && g[ k ] <= hi );

}
