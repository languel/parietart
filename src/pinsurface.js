// Calibration handles drawn over a projector image, as ARC F9 Studio's board
// and output overlay. White handles are candidates, mint marks confirmed pins
// and orange the selection. Drag a handle while watching the real room; the
// image is letterboxed at 16:9 in the middle of the container.
import { ASPECT } from './lens.js';
import { DENSITY } from './pins.js';
import { nearest } from './pins.js';

const BUTTON = 'font:13px system-ui;padding:5px;border:1px solid #50555c;border-radius:4px;box-sizing:border-box;height:30px;background:#24292f;color:white';

export class PinSurface {

	// host: the editor's pins API. container: element the overlay covers.
	// ownCanvas: draw into this canvas instead of adding one (the board).
	// withFeed: paint the projector image under the handles.
	constructor( { host, container, ownCanvas = null, withFeed = false, doc = document } ) {

		this.host = host;
		this.doc = doc;
		this.withFeed = withFeed;
		this.canvas = ownCanvas ?? doc.createElement( 'canvas' );
		if ( ! ownCanvas ) {

			this.canvas.style.cssText = 'position:fixed;inset:0;z-index:20;width:100vw;height:100vh;touch-action:none;cursor:crosshair;display:none';
			container.append( this.canvas );
			this.bar = this.toolbar( container );

		}
		this.feed = withFeed ? doc.createElement( 'canvas' ) : null;
		// A sink for Studio.frame(): keeps a copy of the projector image.
		this.sink = {
			draw: ( src, x, y, w, h ) => {

				if ( ! this.feed ) return;
				if ( this.feed.width !== w || this.feed.height !== h ) { this.feed.width = w; this.feed.height = h; }
				this.feed.getContext( '2d' ).drawImage( src, x, y, w, h, 0, 0, w, h );

			}
		};
		this.bind();

	}

	// The image rectangle in CSS pixels: { x, y, h } with width h * 16/9.
	frame() {

		const r = this.canvas.getBoundingClientRect();
		const h = Math.min( r.width / ASPECT, r.height );
		return { x: ( r.width - h * ASPECT ) / 2, y: ( r.height - h ) / 2, h, left: r.left, top: r.top, width: r.width, height: r.height };

	}

	toRaster( e ) {

		const f = this.frame();
		return { q: [ ( e.clientX - f.left - f.x ) / f.h, 1 - ( e.clientY - f.top - f.y ) / f.h ], h: f.h };

	}

	hitTest( e ) {

		const { q, h } = this.toRaster( e );
		return !! nearest( this.host.points(), q, h );

	}

	bind() {

		const c = this.canvas;
		c.addEventListener( 'pointerdown', e => {

			if ( ! this.host.editing || e.button !== 0 ) return;
			const { q, h } = this.toRaster( e );
			const r = nearest( this.host.points(), q, h );
			if ( ! r ) return;
			this.host.select( r.p );
			this.drag = { x: e.clientX, y: e.clientY, q: r.q, h };
			c.setPointerCapture( e.pointerId );
			e.preventDefault();

		} );
		c.addEventListener( 'pointermove', e => {

			const d = this.drag;
			if ( ! d || ! this.host.editing ) return;
			this.host.move( [ d.q[ 0 ] + ( e.clientX - d.x ) / d.h, d.q[ 1 ] - ( e.clientY - d.y ) / d.h ], true );

		} );
		const end = () => { if ( this.drag ) { this.drag = null; this.host.pins.end(); } };
		c.addEventListener( 'pointerup', end );
		c.addEventListener( 'lostpointercapture', end );

	}

	// The output toolbar: handles, next, pin, unpin, undo, warp, save, restore, hide, done.
	toolbar( container ) {

		const doc = this.doc;
		const bar = doc.createElement( 'div' );
		bar.style.cssText = 'position:fixed;top:8px;left:8px;z-index:21;max-width:calc(100vw - 16px);color:white;font:13px system-ui;cursor:auto;display:none';
		const row = doc.createElement( 'div' );
		row.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;padding:6px;background:#12171fee;border-radius:7px;align-items:center';
		const el = ( tag, text, style = '' ) => { const e = doc.createElement( tag ); if ( text ) e.textContent = text; e.style.cssText = BUTTON + ';' + style; return e; };
		const density = el( 'select' );
		for ( const d of [ 'Corners', 'Seams', 'Grid' ] ) density.append( new Option( d ) );
		density.onchange = () => { this.host.pins.setDensity( density.selectedIndex ); density.blur(); };
		const pins = this.host.pins;
		const action = ( text, run, style ) => { const b = el( 'button', text, style ); b.onclick = () => { b.blur(); run(); }; return b; };
		this.warpButton = action( 'Warp', () => pins.toggleWarp() );
		const name = el( 'input', '', 'width:90px' ); name.placeholder = 'Name'; name.maxLength = 48;
		this.menu = el( 'select', '', 'max-width:146px' );
		row.append( density,
			action( 'Next', () => pins.next() ), action( 'Pin', () => pins.keep() ), action( 'Unpin', () => pins.unpin() ), action( 'Undo', () => pins.undo() ), this.warpButton,
			name, action( 'Save', () => { this.host.save( name.value ); name.value = ''; this.update(); } ), this.menu,
			action( 'Restore', () => this.host.restore( this.menu.value ) ), action( 'Hide · H', () => this.host.hide() ),
			action( 'Done · K', () => pins.toggle(), 'background:#adedd8;color:black' ) );
		this.noteEl = doc.createElement( 'span' );
		this.noteEl.style.cssText = 'background:#151a1f';
		bar.append( row, this.noteEl );
		bar.ondblclick = e => e.stopPropagation();
		this.densitySelect = density;
		container.append( bar );
		return bar;

	}

	note( text ) {

		if ( ! this.noteEl ) return;
		this.noteEl.textContent = text;
		clearTimeout( this.noteTimer );
		this.noteTimer = setTimeout( () => { this.noteEl.textContent = ''; }, 3500 );

	}

	// Show or hide the overlay and refresh its toolbar.
	update() {

		const show = this.host.editing;
		if ( ! this.bar ) return show;
		this.canvas.style.display = show ? 'block' : 'none';
		this.bar.style.display = show && ! this.host.hideBar ? 'block' : 'none';
		if ( show ) {

			const warp = this.host.warp;
			this.warpButton.textContent = warp ? 'Warp on' : 'Warp off';
			this.warpButton.style.color = warp ? '#adedd8' : '#ffa975';
			this.densitySelect.selectedIndex = this.host.density;
			const list = this.host.calibrations();
			const value = this.menu.value;
			this.menu.replaceChildren( ...( list.length ? list.map( x => new Option( x.name, x.id ) ) : [ new Option( 'No saved calibrations', '' ) ] ) );
			this.menu.disabled = ! list.length;
			if ( list.some( x => x.id === value ) ) this.menu.value = value;

		}
		return show;

	}

	draw() {

		if ( ! this.update() ) return;
		const c = this.canvas, ratio = Math.min( this.doc.defaultView?.devicePixelRatio || 1, 2 );
		const f = this.frame();
		const w = Math.round( f.width * ratio ), hgt = Math.round( f.height * ratio );
		if ( c.width !== w || c.height !== hgt ) { c.width = w; c.height = hgt; }
		const ctx = c.getContext( '2d' );
		ctx.setTransform( 1, 0, 0, 1, 0, 0 );
		ctx.clearRect( 0, 0, w, hgt );
		ctx.setTransform( ratio, 0, 0, ratio, f.x * ratio, f.y * ratio );
		if ( this.feed?.width ) ctx.drawImage( this.feed, 0, 0, ASPECT * f.h, f.h );
		const selected = this.host.selected();
		for ( const { p, q, n, a } of this.host.points() ) {

			const x = q[ 0 ] * f.h, y = ( 1 - q[ 1 ] ) * f.h;
			const sel = !! selected && p.every( ( v, i ) => Math.abs( v - selected[ i ] ) < 1e-5 );
			const r = sel ? 8 : n === 3 ? 6 : a ? 5 : n === 2 ? 3.5 : 2;
			ctx.beginPath();
			if ( n === 3 ) ctx.rect( x - r, y - r, r * 2, r * 2 ); else ctx.arc( x, y, r, 0, Math.PI * 2 );
			ctx.fillStyle = sel ? '#ff9144' : a ? '#48ffca' : '#f2f6fa'; ctx.fill();
			ctx.strokeStyle = '#13191d'; ctx.lineWidth = 1.4; ctx.stroke();

		}

	}

	dispose() {

		clearTimeout( this.noteTimer );
		if ( this.bar ) { this.canvas.remove(); this.bar.remove(); }

	}

}

export { DENSITY };
