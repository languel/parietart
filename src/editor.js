// The editor half of the ARC F9 add-on: the ARC F9 tab in the viewport
// sidebar (N), the Studio view over the viewport, the projector outputs and
// the calibration handles. Settings live in the Scene's userData.arcf9 and
// change through SetValueCommand, so they undo, save and reach runtime().
import { Studio } from './studio.js';
import { CSS, h, segmented, download, readJSONFile } from './dom.js';
import { PinSurface } from './pinsurface.js';
import { installFly } from './fly.js';
import {
	ASPECT, LAWS, PRESETS, RANGES, AUDIENCE_RANGES, CARRY, TWIN, defaultLens, presetIndex, setLensValue,
	checkFit, fitLens, fitKeepsPins, compareLenses, same, dist, clamp
} from './lens.js';
import { GRID_DEFAULTS, GRID_RANGES, gridLabel } from './grid.js';
import { DENSITY, MAX_PINS } from './pins.js';
import {
	SOURCES, SOURCE_LABELS, FINISHES, EDGE_LOOKS, PREVIEWS, MEDIA_LAYOUTS, WALL_MODES, WALLS, LAYERS,
	defaultState, normalizeState, makeProfile, makeCalibration, applyProfile, lensFile, readLens, applyLens, fullBox, wallWidth
} from './profile.js';

const CAL_STORE = 'arc-f9.calibrations.v1', LENS_STORE = 'arc-f9.lenses.v1';
const LAYER_KEYS = { t: 'twin', e: 'edges', g: 'grid', c: 'content' };
const LAYER_LABELS = { twin: 'Twin', edges: 'Edges', grid: 'Grid', content: 'Content' };
const VIEWS = [ [ 'orbit', 'Orbit' ], [ 'inside', 'Audience' ], [ 'back', 'Rear' ], [ 'under', 'Ceiling' ] ];

const loadList = key => { try { const v = JSON.parse( localStorage.getItem( key ) || '[]' ); return Array.isArray( v ) ? v : []; } catch { return []; } };
const saveList = ( key, list ) => { localStorage.setItem( key, JSON.stringify( list ) ); };
const uniqueName = ( base, list ) => { let name = base, n = 2; while ( list.some( x => x.name === name ) ) name = base + ' (' + ( n ++ ) + ')'; return name; };

export function editorHalf( ctx, { GLTFLoader, OrbitControls, EXRExporter, assets } ) {

	const { editor, THREE, commands, execute, notify, addPanel, addCommand, addTool, addToolbarButton, on, onCleanup, refresh } = ctx;
	const scene = () => editor.scene;
	let geom = { ...TWIN };
	let studio = null, studioError = null;
	const style = h( 'style', { textContent: CSS } );
	document.head.append( style );
	onCleanup( () => style.remove() );

	// --- State ------------------------------------------------------------------

	const read = () => normalizeState( scene().userData.arcf9, geom );
	const write = ( next, label = 'ARC F9', updatable = false ) => {

		const command = new commands.SetValueCommand( editor, scene(), 'userData', { ...scene().userData, arcf9: next } );
		command.updatable = updatable;
		execute( command, label );
		return command;

	};
	const change = ( fn, label, updatable = false ) => {

		const next = structuredClone( read() );
		fn( next );
		return write( next, label, updatable );

	};

	// --- Session (not saved): views, outputs, calibration ----------------------

	const session = {
		layer: null, // the Studio view
		outputs: new Set(), // { kind, sink, surface, close() }
		editing: false, selected: null, drag: null,
		hideBar: false, keepLens: false, view: 'orbit', pinnedProbe: null, pointer: null, probe: 'Hover over a surface',
		last: '', time: performance.now(), frame: 0, dirty: true, mediaKey: '', wallKeys: [ '', '', '', '' ]
	};

	async function ensureStudio() {

		if ( studio ) return studio.ready;
		studio = new Studio( { THREE, GLTFLoader, OrbitControls, EXRExporter, assets, notify } );
		try {

			await studio.ready;
			geom = studio.geom;
			studioError = null;

		} catch ( error ) {

			studioError = error;
			notify( 'ARC F9 · ' + error.message );
			studio.dispose(); studio = null;
			throw error;

		}
		session.last = '';
		refresh();
		return studio;

	}
	onCleanup( () => { closeAll(); studio?.dispose(); studio = null; } );

	// While Calibrate is on, the projector shows the grid alone.
	const effective = state => session.editing
		? { ...state, layers: { ...state.layers, projector: { twin: false, edges: false, grid: true, content: false } } }
		: state;

	function syncStudio() {

		if ( ! studio ) return;
		const state = read();
		const key = JSON.stringify( state ) + session.editing + session.selected;
		if ( key !== session.last ) {

			session.last = key;
			studio.editing = session.editing;
			studio.apply( { ...effective( state ), calibration: { ...state.calibration, selected: session.selected } } );
			session.selected = studio.calibration.selected ?? session.selected;
			syncMedia( state );
			session.dirty = true;
			updateGuide( state );

		}

	}

	// Reload media and wall files whose URL changed in the state.
	function syncMedia( state ) {

		const url = state.media.url;
		if ( url && url !== session.mediaKey && ! url.startsWith( 'blob:' ) ) {

			session.mediaKey = url;
			studio.loadMedia( url ).then( () => { session.dirty = true; } ).catch( error => notify( 'Media · ' + error.message ) );

		}
		state.walls.urls.forEach( ( u, i ) => {

			if ( u && u !== session.wallKeys[ i ] && ! u.startsWith( 'blob:' ) ) {

				session.wallKeys[ i ] = u;
				studio.loadWall( i, u ).then( () => { session.dirty = true; } ).catch( () => notify( 'Unable to open wall media' ) );

			}

		} );
		studio.playMedia();

	}

	// --- The frame loop ---------------------------------------------------------

	function running() { return !! session.layer || session.outputs.size > 0; }

	function tick() {

		session.frame = 0;
		if ( ! studio || ! running() ) return;
		const now = performance.now(), dt = Math.min( ( now - session.time ) / 1000, 0.08 );
		session.time = now;
		// Presenting: Play draws the piece, so the hidden Studio view rests.
		if ( document.body.classList.contains( 'presenting' ) && ! session.outputs.size ) {

			session.dirty = true;
			session.frame = requestAnimationFrame( tick );
			return;

		}
		syncStudio();
		studio.content = scene();
		studio.advance( dt );
		if ( session.layer?.fly?.step( dt ) ) session.dirty = true;
		if ( session.dirty || studio.animating || session.layer?.controlsMoving ) draw();
		session.frame = requestAnimationFrame( tick );

	}

	function start() {

		if ( session.frame || ! studio ) return;
		session.time = performance.now();
		session.frame = requestAnimationFrame( tick );

	}

	function draw() {

		const layer = session.layer;
		const sinks = [];
		if ( layer ) sinks.push( layer.thumb );
		if ( layer && session.editing ) sinks.push( layer.board.sink );
		for ( const output of session.outputs ) sinks.push( output.sink );
		const view = layer ? layer.viewSize() : null;
		studio.frame( { view, sinks } );
		if ( layer ) layer.present();
		for ( const output of session.outputs ) output.surface?.draw();
		session.dirty = false;

	}

	// --- Calibration ------------------------------------------------------------

	const pins = {
		points: () => studio?.calibration.points ?? [],
		selected: () => pins.points().find( r => same( r.p, session.selected ) ),
		select( p ) { session.selected = p; session.last = ''; session.dirty = true; },
		next() {

			const list = pins.points();
			if ( ! list.length ) return;
			const i = list.findIndex( r => same( r.p, session.selected ) );
			pins.select( list[ ( i + 1 ) % list.length ].p );

		},
		// Place the selected handle at q (raster units). gesture merges a drag into one undo step.
		move( q, gesture = false ) {

			const p = session.selected;
			if ( ! p ) return;
			const state = read();
			if ( ! state.calibration.warp ) return say( 'Enable Warp to edit points' );
			const anchors = state.calibration.anchors;
			const a = anchors.find( x => same( x.p, p ) );
			if ( ! a && anchors.length >= MAX_PINS ) return say( MAX_PINS + ' pins reached' );
			q = [ clamp( q[ 0 ], 0, ASPECT ), clamp( q[ 1 ], 0, 1 ) ];
			if ( anchors.some( b => b !== a && dist( q, b.q ) < 0.012 ) ) return say( 'Too close to another pin' );
			const command = change( s => {

				const list = s.calibration.anchors, found = list.find( x => same( x.p, p ) );
				if ( found ) found.q = q; else list.push( { p, q } );

			}, 'Move pin', gesture );
			if ( gesture ) session.gesture = command;

		},
		// Seal a drag so the next edit starts a new undo step.
		end() { if ( session.gesture ) session.gesture.updatable = false; session.gesture = null; },
		keep() { const r = pins.selected(); if ( r ) pins.move( r.q ); },
		unpin() { change( s => { s.calibration.anchors = s.calibration.anchors.filter( a => ! same( a.p, session.selected ) ); }, 'Unpin' ); },
		clear() { change( s => { s.calibration.anchors = []; }, 'Clear pins' ); },
		undo() { editor.undo(); },
		nudge( dx, dy, big ) {

			const r = pins.selected();
			if ( ! r || ! studio ) return;
			const step = ( big ? 10 : 1 ) / studio.rt.height;
			pins.move( [ r.q[ 0 ] + dx * step, r.q[ 1 ] + dy * step ] );

		},
		toggle() {

			session.editing = ! session.editing;
			session.drag = null;
			// Pin keys go to the Studio view, so give it the keyboard.
			if ( session.editing && document.hasFocus() && ! document.activeElement?.closest( '.arcf9-fullscreen' ) ) openStudio().root.focus( { preventScroll: true } );
			else if ( session.editing ) openStudio();
			session.last = ''; session.dirty = true;
			refresh(); refreshPanels();

		},
		setDensity( i ) { change( s => { s.calibration.density = i; }, 'Handle density' ); },
		toggleWarp() { change( s => { s.calibration.warp = ! s.calibration.warp; }, 'Warp' ); }
	};

	// Calibration keys, shared by the Studio view and every output.
	function pinKey( event ) {

		if ( event.target.closest?.( 'input,select,textarea' ) || event.metaKey || event.altKey || event.ctrlKey ) return false;
		if ( event.code === 'KeyK' && ! event.repeat ) { pins.toggle(); return true; }
		if ( ! session.editing ) return false;
		const arrows = { ArrowLeft: [ - 1, 0 ], ArrowRight: [ 1, 0 ], ArrowDown: [ 0, - 1 ], ArrowUp: [ 0, 1 ] }[ event.key ];
		if ( arrows ) { pins.nudge( ...arrows, event.shiftKey ); return true; }
		if ( event.repeat ) return false;
		const act = { KeyN: pins.next, KeyP: pins.keep, KeyZ: pins.undo, Delete: pins.unpin, Backspace: pins.unpin, KeyS: () => saveCalibration( '' ) }[ event.code ];
		if ( act ) { act(); return true; }
		if ( event.code === 'KeyH' ) { session.hideBar = ! session.hideBar; session.dirty = true; for ( const o of session.outputs ) o.surface?.update(); return true; }
		if ( [ 'Digit1', 'Digit2', 'Digit3' ].includes( event.code ) ) { pins.setDensity( Number( event.key ) - 1 ); return true; }
		return false;

	}

	// Layer keys: T, E, G, C for the projector, with Shift for the monitor; Space pauses.
	function layerKey( event ) {

		if ( event.altKey || event.metaKey || event.ctrlKey || event.repeat || event.target.closest?.( 'input,select,textarea' ) ) return false;
		const layer = LAYER_KEYS[ event.key.toLowerCase() ];
		if ( layer ) { toggleLayer( event.shiftKey ? 'monitor' : 'projector', layer ); return true; }
		if ( event.code === 'Space' ) { togglePause(); return true; }
		return false;

	}

	function toggleLayer( feed, layer ) {

		change( s => {

			s.layers[ feed ][ layer ] = ! s.layers[ feed ][ layer ];
			if ( feed === 'monitor' ) s.display.plain = false;

		}, `${ feed === 'monitor' ? 'Monitor' : 'Projector' } ${ LAYER_LABELS[ layer ] }` );

	}

	function togglePause() {

		if ( ! studio ) return;
		studio.setPaused( ! studio.paused );
		session.dirty = true;
		refresh(); refreshPanels();

	}

	function say( text ) {

		notify( text );
		for ( const o of session.outputs ) o.surface?.note( text );

	}

	// --- Libraries --------------------------------------------------------------

	function saveCalibration( name ) {

		const list = loadList( CAL_STORE );
		const label = uniqueName( name.trim() || new Date().toLocaleString(), list );
		try { saveList( CAL_STORE, [ { id: Date.now().toString(), name: label, data: makeCalibration( read(), geom ) }, ...list ] ); } catch { return say( 'Storage unavailable. Use Export JSON.' ); }
		say( 'Saved · ' + label );
		refreshPanels();

	}

	function recall( data ) {

		try {

			const next = applyProfile( read(), data, geom, { only: true, keepLens: session.keepLens } );
			write( next, 'Restore calibration' );
			say( 'Calibration restored · ' + next.calibration.anchors.length + ( next.calibration.anchors.length === 1 ? ' pin' : ' pins' ) + ( session.keepLens ? ' · Lens retained' : '' ) );

		} catch ( error ) { say( 'Invalid calibration file · ' + error.message ); }

	}

	function loadProfile( data ) {

		if ( data?.format === 'arc-f9-calibration-1' ) return recall( data );
		write( applyProfile( read(), data, geom ), 'Load ARC F9 profile' );
		notify( 'Loaded room profile' );

	}

	function restoreLens( data ) {

		const optics = readLens( data );
		write( applyLens( read(), optics ), 'Apply lens' );
		say( 'Lens applied · ' + LAWS[ optics.law ] + ( read().calibration.anchors.length ? ' · Check pin alignment' : '' ) );

	}

	// --- Studio view: the monitor of the twin over the viewport --------------

	function openStudio() {

		if ( session.layer ) return session.layer;
		const viewport = document.getElementById( 'viewport' ) ?? document.body;
		const layer = new StudioLayer( viewport );
		session.layer = layer;
		ensureStudio().then( () => { layer.attach(); start(); } ).catch( error => layer.fail( error ) );
		refresh(); refreshPanels();
		return layer;

	}

	// Presentation and the Studio view are the two ways to show a project:
	// the piece as visitors meet it, and the room it is made for.
	function present() {

		if ( editor.player?.present ) editor.player.present();
		else notify( 'Use Play to present' );

	}

	function closeStudio() {

		session.layer?.dispose();
		session.layer = null;
		if ( session.editing ) { session.editing = false; session.last = ''; }
		refresh(); refreshPanels();

	}

	class StudioLayer {

		constructor( parent ) {

			this.root = h( 'div', { className: 'arcf9-layer', tabIndex: - 1, role: 'region', ariaLabel: 'ARC F9 Studio view' } );
			this.view = h( 'div', { className: 'arcf9-view' } );
			this.status = h( 'p', { className: 'arcf9-note', textContent: 'Loading the white twin…' } );
			this.hint = h( 'p', { className: 'arcf9-hint' } );
			this.views = segmented( [ ...VIEWS.map( ( [ id, label ] ) => ( { id, label, title: VIEW_TIPS[ id ], run: () => this.setView( id ) } ) ),
				{ id: 'fly', label: 'Fly', title: VIEW_TIPS.fly, run: () => this.fly?.active ? this.fly.cancel() : this.fly?.enter() } ] );
			this.flyStatus = h( 'p', { className: 'arcf9-note arcf9-fly', hidden: true, role: 'status' } );
			this.projector = layerBar( 'Projector', 'projector' );
			this.monitor = layerBar( 'Monitor', 'monitor' );
			this.pause = h( 'button', { className: 'Button', textContent: 'Pause', title: 'Pause or resume the content. Space.', onclick: togglePause } );
			this.presentButton = h( 'button', { className: 'Button arcf9-present', textContent: 'Present', title: 'Play the project as visitors see it. Escape, or the corner button, comes back here.', onclick: present } );
			const close = h( 'button', { className: 'Button arcf9-close', textContent: '×', title: 'Close the Studio view', ariaLabel: 'Close the Studio view', onclick: closeStudio } );
			this.thumbCanvas = h( 'canvas', { className: 'arcf9-thumb', width: 640, height: 360, title: 'Projector feed · click for fullscreen output', onclick: () => openFullscreen() } );
			this.boardCanvas = h( 'canvas', { className: 'arcf9-board', hidden: true } );
			this.legend = h( 'div', { className: 'arcf9-legend', hidden: true }, h( 'div', { className: 'arcf9-ramp' } ),
				h( 'div', { className: 'arcf9-ticks' }, ...[ '4', '16', '64', '256', '1024+' ].map( t => h( 'span', { textContent: t } ) ) ),
				h( 'small', { textContent: 'mm / pixel · longest axis' } ), this.probe = h( 'div', { textContent: 'Hover over a surface' } ) );
			this.pinMark = h( 'div', { className: 'arcf9-pin', hidden: true } );
			this.root.append(
				this.view, this.boardCanvas, this.pinMark,
				h( 'div', { className: 'arcf9-bar' }, this.views, this.projector.dom, this.monitor.dom, this.pause, this.presentButton, close ),
				h( 'div', { className: 'arcf9-foot' }, this.flyStatus, this.status, this.hint ),
				this.thumbCanvas, this.legend
			);
			parent.append( this.root );
			this.thumb = {
				full: false,
				draw: ( src, x, y, w, hgt ) => { const g = this.thumbCanvas.getContext( '2d' ); g.imageSmoothingQuality = 'high'; g.drawImage( src, x, y, w, hgt, 0, 0, 640, 360 ); }
			};
			this.board = new PinSurface( { host: pinsHost, container: this.boardCanvas, ownCanvas: this.boardCanvas, withFeed: true } );
			this.root.addEventListener( 'keydown', e => { if ( pinKey( e ) || layerKey( e ) ) { e.preventDefault(); e.stopPropagation(); } else if ( e.key === 'Escape' ) { e.stopPropagation(); closeStudio(); } } );
			this.root.addEventListener( 'pointerdown', () => this.root.focus( { preventScroll: true } ) );
			this.resizer = new ResizeObserver( () => { session.dirty = true; } );
			this.resizer.observe( this.root );
			this.update();

		}

		attach() {

			const canvas = studio.canvas;
			canvas.className = 'arcf9-canvas';
			this.view.append( canvas );
			const controls = this.controls = new OrbitControls( studio.camera, this.view );
			controls.addEventListener( 'start', () => { this.controlsMoving = true; } );
			controls.addEventListener( 'end', () => { this.controlsMoving = false; session.dirty = true; } );
			controls.addEventListener( 'change', () => { session.dirty = true; if ( session.pinnedProbe ) this.measure(); } );
			this.setView( session.view );
			this.view.addEventListener( 'pointerenter', () => { this.hover = true; } );
			this.view.addEventListener( 'pointerleave', () => { this.hover = false; } );
			this.fly = installFly( {
				THREE, camera: studio.camera, controls, viewport: this.view, status: this.flyStatus,
				// Backtick flies the Studio camera when the pointer or the keyboard is in the Studio view.
				owns: e => this.hover || this.root.contains( e.target ),
				canStart: () => ! session.editing && ! this.controlsMoving && ! document.body.classList.contains( 'presenting' ),
				onChange: flying => { session.dirty = true; this.views.press( { fly: flying } ); },
				accept: () => {

					session.view = 'custom';
					controls.enablePan = controls.enableZoom = true; controls.rotateSpeed = 0.64;
					this.update();
					this.hint.textContent = 'Custom view · Drag to orbit · ` to fly · T / E / G / C projector · Shift for monitor';

				}
			} );
			let down = null;
			this.view.addEventListener( 'pointerdown', e => { down = [ e.x, e.y ]; } );
			this.view.addEventListener( 'pointerup', e => {

				if ( ! down || Math.hypot( e.x - down[ 0 ], e.y - down[ 1 ] ) > 4 || this.legend.hidden ) return;
				session.pointer = e;
				if ( session.pinnedProbe ) { session.pinnedProbe = null; this.pinMark.hidden = true; } else session.pinnedProbe = this.measure()?.hit ?? null;
				this.measure();

			} );
			this.view.addEventListener( 'pointermove', e => { session.pointer = e; this.measure(); } );
			this.view.addEventListener( 'pointerleave', () => { if ( ! session.pinnedProbe ) { session.pointer = null; this.probe.textContent = 'Hover over a surface'; } } );
			this.update();
			session.dirty = true;

		}

		fail( error ) { this.status.textContent = 'Unable to start · ' + error.message; }

		viewSize() {

			const dpr = Math.min( 1.7, devicePixelRatio );
			const r = this.view.getBoundingClientRect();
			this.dpr = dpr;
			return { width: Math.max( 1, Math.round( r.width * dpr ) ), height: Math.max( 1, Math.round( r.height * dpr ) ) };

		}

		// Show the bottom-left of the drawing buffer, which holds the monitor.
		present() {

			const c = studio.canvas;
			c.style.width = c.width / this.dpr + 'px';
			c.style.height = c.height / this.dpr + 'px';
			if ( session.editing ) this.board.draw();

		}

		setView( id ) {

			this.fly?.cancel();
			session.view = id;
			if ( this.controls ) studio.setView( id, this.controls );
			this.hint.textContent = ( id === 'inside' ? 'Drag to look around' : 'Drag to orbit · Scroll to zoom' ) + ' · ` to fly · T / E / G / C projector · Shift for monitor';
			this.update();
			session.dirty = true;

		}

		measure() {

			if ( ! studio || this.legend.hidden ) return null;
			const e = session.pointer, r = this.view.getBoundingClientRect();
			if ( ! e && ! session.pinnedProbe ) return null;
			const ndc = e ? [ ( e.clientX - r.left ) / r.width * 2 - 1, 1 - ( e.clientY - r.top ) / r.height * 2 ] : [ 0, 0 ];
			const result = studio.measure( ndc, session.pinnedProbe );
			this.probe.textContent = result.text;
			if ( session.pinnedProbe ) {

				const loc = session.pinnedProbe.point.clone().project( studio.camera );
				this.pinMark.hidden = loc.z > 1 || loc.z < - 1 || Math.abs( loc.x ) > 1 || Math.abs( loc.y ) > 1;
				this.pinMark.style.left = ( loc.x + 1 ) * 50 + '%'; this.pinMark.style.top = ( 1 - loc.y ) * 50 + '%';

			}
			return result;

		}

		update() {

			const state = read();
			this.projector.update( state.layers.projector );
			this.monitor.update( state.display.plain ? { twin: true } : state.layers.monitor );
			this.views.select( session.view ); this.views.press( { fly: !! this.fly?.active } );
			this.pause.textContent = studio?.paused ? 'Play' : 'Pause';
			this.boardCanvas.hidden = ! session.editing;
			this.legend.hidden = state.display.plain || state.monitor.preview !== 2;
			if ( this.legend.hidden ) this.pinMark.hidden = true;
			const g = studio?.geom ?? geom;
			if ( studio ) {

				const active = LAYERS.filter( k => state.layers.projector[ k ] ).map( k => LAYER_LABELS[ k ] ).join( ' + ' ) || 'Black';
				this.status.textContent = [ g.width, g.depth, g.height ].map( v => v.toFixed( 3 ) ).join( ' × ' ) + ' m · ' + FINISHES[ state.display.finish ] +
					' · Projector ' + active + ' · ' + ( state.linked ? 'SETUP' : 'FIXED MOUNT' ) + ( session.editing ? ' · Calibrating' : '' );

			}

		}

		dispose() {

			this.resizer.disconnect();
			this.fly?.dispose();
			this.controls?.dispose();
			studio?.canvas.remove();
			this.root.remove();

		}

	}

	const VIEW_TIPS = {
		orbit: 'Orbit the twin without moving the audience or projector.',
		inside: 'Look around from the configured audience eye.',
		back: 'Inspect coverage toward the rear corners from outside the front wall.',
		under: 'Inspect the ceiling from below.',
		fly: 'Fly through the twin (`). Mouse look, WASD move, Q down, E up, Shift faster, wheel speed. Enter or click keeps the view, Escape restores it.'
	};

	function layerBar( title, feed ) {

		const bar = segmented( LAYERS.map( k => ( {
			id: k, label: LAYER_LABELS[ k ],
			title: `${ LAYER_LABELS[ k ] } on the ${ feed }. ${ feed === 'monitor' ? 'Shift + ' : '' }${ k[ 0 ].toUpperCase() }.`,
			run: () => toggleLayer( feed, k )
		} ) ), { toggles: true } );
		const dom = h( 'div', { className: 'arcf9-layers' }, h( 'small', { textContent: title } ), bar );
		return { dom, update: layers => bar.press( Object.fromEntries( LAYERS.map( k => [ k, !! layers[ k ] ] ) ) ) };

	}

	// --- Outputs: a separate window for the projector, or fullscreen here ----

	const pinsHost = {
		get editing() { return session.editing; },
		get hideBar() { return session.hideBar; },
		get warp() { return read().calibration.warp; },
		get density() { return read().calibration.density; },
		get feed() { return studio; },
		points: () => pins.points(),
		selected: () => session.selected,
		select: p => pins.select( p ),
		move: ( q, gesture ) => pins.move( q, gesture ),
		key: e => pinKey( e ) || layerKey( e ),
		pins,
		calibrations: () => loadList( CAL_STORE ),
		save: name => saveCalibration( name ),
		restore: id => { const entry = loadList( CAL_STORE ).find( x => x.id === id ); if ( entry ) recall( entry.data ); },
		hide: () => { session.hideBar = true; for ( const o of session.outputs ) o.surface?.update(); }
	};

	async function openWindow() {

		const existing = [ ...session.outputs ].find( o => o.kind === 'window' );
		if ( existing ) { existing.win.focus(); return; }
		const win = window.open( '', '_blank', 'popup,width=960,height=540' );
		if ( ! win ) return notify( 'Allow pop-ups to open the projector output' );
		try { await ensureStudio(); } catch { win.close(); return; }
		win.document.title = 'ARC F9 · Output';
		win.document.body.style.cssText = 'background:black;margin:0;display:grid;place-items:center;height:100vh;overflow:hidden;cursor:none';
		const canvas = win.document.createElement( 'canvas' );
		canvas.style.cssText = 'width:min(100vw,177.7777778vh);height:auto';
		win.document.body.append( canvas );
		const output = makeOutput( 'window', win, win.document.body, canvas );
		output.win = win;
		win.addEventListener( 'pagehide', () => output.close() );
		win.ondblclick = e => {

			if ( session.editing && output.surface.hitTest( e ) ) return;
			win.document.fullscreenElement ? win.document.exitFullscreen() : win.document.documentElement.requestFullscreen();

		};
		win.addEventListener( 'keydown', e => { if ( pinKey( e ) || layerKey( e ) ) e.preventDefault(); } );
		addEventListener( 'pagehide', () => win.close(), { once: true } );

	}

	async function openFullscreen() {

		const existing = [ ...session.outputs ].find( o => o.kind === 'fullscreen' );
		if ( existing ) return existing.close();
		try { await ensureStudio(); } catch { return; }
		const layer = h( 'div', { className: 'arcf9-fullscreen', tabIndex: - 1, title: 'Double-click for fullscreen · Escape to close' } );
		const canvas = h( 'canvas' );
		layer.append( canvas );
		document.body.append( layer );
		const output = makeOutput( 'fullscreen', window, layer, canvas );
		layer.addEventListener( 'dblclick', e => {

			if ( session.editing && output.surface.hitTest( e ) ) return;
			document.fullscreenElement ? document.exitFullscreen() : layer.requestFullscreen?.().catch( () => {} );

		} );
		layer.addEventListener( 'keydown', e => {

			if ( pinKey( e ) || layerKey( e ) ) { e.preventDefault(); e.stopPropagation(); return; }
			if ( e.key === 'Escape' ) { e.preventDefault(); e.stopPropagation(); document.fullscreenElement === layer ? document.exitFullscreen() : output.close(); }

		} );
		layer.focus();
		layer.requestFullscreen?.().catch( () => {} );

	}

	function makeOutput( kind, win, container, canvas ) {

		const surface = new PinSurface( { host: pinsHost, container, doc: win.document } );
		const output = {
			kind, surface,
			sink: {
				draw: ( src, x, y, w, hgt ) => {

					if ( canvas.width !== w || canvas.height !== hgt ) { canvas.width = w; canvas.height = hgt; }
					canvas.getContext( '2d' ).drawImage( src, x, y, w, hgt, 0, 0, w, hgt );

				}
			},
			close() {

				if ( ! session.outputs.delete( output ) ) return;
				surface.dispose();
				if ( kind === 'window' ) { if ( ! win.closed ) win.close(); } else container.remove();
				refreshPanels();

			}
		};
		session.outputs.add( output );
		session.dirty = true;
		start();
		refreshPanels();
		return output;

	}

	function closeAll() {

		for ( const output of [ ...session.outputs ] ) output.close();
		closeStudio();

	}

	// --- Viewport guide: the room outline, lens and audience eye -------------

	const guide = new THREE.Group();
	guide.name = 'ARC F9 room guide';
	const guideMaterial = new THREE.LineBasicMaterial( { color: 0x6fe3c1, transparent: true, opacity: 0.8 } );
	const roomLines = new THREE.LineSegments( new THREE.EdgesGeometry( new THREE.BoxGeometry( 1, 1, 1 ) ), guideMaterial );
	const lensMark = new THREE.Mesh( new THREE.ConeGeometry( 0.08, 0.2, 16 ), new THREE.MeshBasicMaterial( { color: 0xff9144 } ) );
	const eyeMark = new THREE.Mesh( new THREE.SphereGeometry( 0.06, 16, 8 ), new THREE.MeshBasicMaterial( { color: 0x48ffca } ) );
	guide.add( roomLines, lensMark, eyeMark );
	let guideOn = true;
	const showGuide = () => {

		const want = guideOn && !! scene().userData.arcf9;
		if ( want && ! guide.parent ) editor.sceneHelpers.add( guide );
		if ( ! want && guide.parent ) guide.parent.remove( guide );
		updateGuide( read() );
		editor.signals.sceneGraphChanged.dispatch();

	};
	function updateGuide( state ) {

		const g = studio?.geom ?? geom;
		roomLines.scale.set( g.width, g.height, g.depth );
		roomLines.position.set( 0, g.height / 2, - g.depth / 2 );
		const lens = state.linked ? state.correction : state.mount;
		lensMark.position.set( lens.x, lens.height, - lens.depth );
		const axis = new THREE.Vector3( 0, 0, - 1 ).applyEuler( new THREE.Euler( - lens.pitch * Math.PI / 180, - lens.yaw * Math.PI / 180, - lens.roll * Math.PI / 180, 'YXZ' ) );
		lensMark.quaternion.setFromUnitVectors( new THREE.Vector3( 0, - 1, 0 ), axis );
		eyeMark.position.set( state.audience.lateral, state.audience.level, - state.audience.forward );

	}
	on( 'objectChanged', ( object, attribute ) => {

		if ( object !== scene() || attribute !== 'userData' ) return;
		if ( ! guide.parent && guideOn && scene().userData.arcf9 ) showGuide(); else if ( guide.parent ) updateGuide( read() );
		session.layer?.update();
		session.dirty = true;

	} );
	on( 'sceneGraphChanged', () => { session.dirty = true; } );
	on( 'editorCleared', () => { closeAll(); showGuide(); } );
	on( 'projectLoaded', () => showGuide() );
	onCleanup( () => { guide.parent?.remove( guide ); guide.traverse( o => { o.geometry?.dispose(); o.material?.dispose(); } ); } );
	showGuide();

	// --- Panels -----------------------------------------------------------------

	const panelRefreshers = new Set();
	function refreshPanels() { for ( const fn of panelRefreshers ) fn(); session.layer?.update(); }
	on( 'objectChanged', ( object ) => { if ( object === scene() ) refreshPanels(); } );
	on( 'historyChanged', () => refreshPanels() );

	const P = 'arcf9.';
	const D = () => defaultState( geom );
	const numberField = ( path, label, [ min, max, step ], extra = {} ) => {

		const parts = path.split( '.' );
		return {
			path: P + path, label, min, max, step, slider: true,
			precision: step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : step >= 0.001 ? 3 : 4,
			default: parts.reduce( ( o, k ) => o?.[ k ], D() ), ...extra
		};

	};
	const choiceField = ( path, label, list, extra = {} ) => ( {
		path: P + path, label, options: Object.fromEntries( list.map( ( v, i ) => [ i, v ] ) ),
		default: path.split( '.' ).reduce( ( o, k ) => o?.[ k ], D() ), keyable: false, ...extra
	} );
	const switchField = ( path, label, extra = {} ) => ( { path: P + path, label, default: path.split( '.' ).reduce( ( o, k ) => o?.[ k ], D() ), keyable: false, ...extra } );

	// Housing moves carry the lens, and the orthographic law caps the field.
	const lensField = ( key, label, extra = {} ) => {

		const range = RANGES[ key ];
		const unit = { pitch: '°', yaw: '°', roll: '°', fov: '°', diameter: '%', cx: '%', cy: '%', b1: '', b2: '', b3: '' }[ key ] ?? 'm';
		const field = numberField( 'correction.' + key, label, range, { unit, ...extra } );
		if ( CARRY[ key ] || key === 'fov' ) {

			field.get = () => read().correction[ key ];
			field.set = ( _, value ) => change( s => { s.correction = setLensValue( s.correction, key, value ); }, 'Set ' + label, true );

		}
		return field;

	};

	const fill = ( element, ...children ) => { element.append( ...children.filter( Boolean ) ); return element; };
	const status = () => h( 'p', { className: 'addon-status' } );
	const buttons = list => segmented( list );
	const fields = () => h( 'div', { className: 'addon-fields' } );
	const panel = ( id, title, render, open = true ) => addPanel( {
		id, title, tab: 'ARC F9', open,
		render( element, ui ) {

			element.classList.add( 'arcf9-panel' );
			const updates = [];
			const field = ( spec, parent = element ) => ui.field( spec, () => scene(), parent );
			const result = render( element, field, fn => updates.push( fn ) );
			const update = () => updates.forEach( fn => fn( read() ) );
			panelRefreshers.add( update );
			update();
			return () => { panelRefreshers.delete( update ); typeof result === 'function' && result(); };

		}
	} );

	panel( 'studio', 'Studio', ( element, field, onUpdate ) => {

		const info = status();
		const open = buttons( [
			{ id: 'view', label: 'Studio view', title: 'Show the twin over the viewport with the monitor layers, views and pixel density probe.', run: () => session.layer ? closeStudio() : openStudio() },
			{ id: 'window', label: 'Output window ↗', title: 'Open a separate feed for the projector. Double-click that window to fill its screen.', run: openWindow },
			{ id: 'full', label: 'Fullscreen', title: 'Show the warped feed over the editor. Escape returns.', run: openFullscreen }
		], { toggles: true } );
		const play = buttons( [
			{ id: 'pause', label: 'Pause', title: 'Pause or resume the content. Space in the Studio view.', run: togglePause },
			{ id: 'guide', label: 'Room guide', title: 'Show the room outline, lens and audience eye in the viewport.', run: () => { guideOn = ! guideOn; showGuide(); refreshPanels(); } },
			{ id: 'begin', label: 'Use ARC F9 here', title: 'Store ARC F9 settings in this scene with the defaults.', run: () => write( read(), 'Use ARC F9' ) }
		], { toggles: true } );
		const layers = h( 'div', {} );
		const pBar = layerBar( 'Projector', 'projector' ), mBar = layerBar( 'Monitor', 'monitor' );
		layers.append( pBar.dom, mBar.dom );
		const flags = buttons( [
			{ id: 'led', label: 'LED preview', title: 'Preview a separate rear LED wall. This overrides spill in the preview only.', run: () => change( s => { s.display.led = ! s.display.led; }, 'LED preview' ) },
			{ id: 'plain', label: 'Inspect', title: 'Hide projected light in the operator view only.', run: () => change( s => { s.display.plain = ! s.display.plain; }, 'Inspect twin' ) }
		], { toggles: true } );
		fill( element, info, open, play, layers, flags );
		field( { path: P + 'play.output', label: 'Play output', options: { projector: 'Projector feed', twin: 'Twin room', scene: 'Scene camera' }, default: 'projector', keyable: false,
			title: 'What Play mode and published pages show. Projector feed sends the warped frame, as an installation needs. Twin room shows the projection in the digital twin, for viewers without a projector.' } );
		field( { path: P + 'play.view', label: 'Twin view', options: Object.fromEntries( VIEWS ), default: 'orbit', keyable: false,
			visible: () => read().play.output === 'twin', title: 'The first view of the twin in Play mode. Viewers can drag to look around.' } );
		field( switchField( 'play.drift', 'Drift', { keyable: false, visible: () => read().play.output === 'twin', title: 'Turn the twin view slowly until a viewer drags, and again after 12 s.' } ) );
		onUpdate( state => {

			const g = studio?.geom ?? geom;
			info.textContent = studioError ? 'Unable to load the twin · ' + studioError.message
				: [ g.width, g.depth, g.height ].map( v => v.toFixed( 3 ) ).join( ' × ' ) + ' m · ' +
				( state.linked ? 'SETUP' : 'FIXED MOUNT' ) + ' · ' + ( JSON.stringify( state.correction ) === JSON.stringify( state.mount ) || state.linked ? 'Matched' : 'Offset' );
			open.press( { view: !! session.layer, window: [ ...session.outputs ].some( o => o.kind === 'window' ), full: [ ...session.outputs ].some( o => o.kind === 'fullscreen' ) } );
			play.press( { pause: !! studio?.paused, guide: guideOn, begin: !! scene().userData.arcf9 } );
			play.label( 'pause', studio?.paused ? 'Play' : 'Pause' );
			pBar.update( state.layers.projector ); mBar.update( state.layers.monitor );
			flags.press( { led: state.display.led, plain: state.display.plain } );

		} );

	} );

	panel( 'scene', 'Scene & audience', ( element, field, onUpdate ) => {

		field( { path: P + 'source', label: 'Content', options: Object.fromEntries( SOURCES.map( s => [ s, SOURCE_LABELS[ s ] ] ) ), default: 'flow', keyable: false,
			title: 'Flow field and Unstill are generated. Threeditor scene renders this scene from the audience eye. Image or movie maps a still or film.' } );
		const sceneBox = fields();
		field( switchField( 'scene.wallStage', 'Wall stage', { title: 'Render the scene orthographically onto the front wall instead of from the audience eye.' } ), sceneBox );
		const unstill = fields();
		const improvise = buttons( [ { id: 'go', label: 'Improvise', title: 'Generate another combination of performers, scores and colors.', run: () => change( s => { s.unstill.seed = Math.floor( Math.random() * 10000 ); }, 'Improvise' ) } ] );
		const take = status();
		unstill.append( improvise, take );
		field( { path: P + 'unstill.cast', label: 'Performers', options: { 2: 'Duet', 3: 'Trio', 4: 'Quartet' }, default: 3, keyable: false, title: 'Performers on the front wall. Side walls use one fewer.' }, unstill );
		field( numberField( 'unstill.tempo', 'Tempo', [ 0.3, 2, 0.05 ], { unit: '×' } ), unstill );
		field( numberField( 'unstill.trail', 'Trails', [ 0, 10, 0.5 ], { unit: 's' } ), unstill );
		const media = fields();
		const mediaName = status();
		const fileInput = h( 'input', { type: 'file', accept: 'image/*,video/*', hidden: true } );
		const mediaButtons = buttons( [
			{ id: 'open', label: 'Open file…', title: 'Open a local panoramic image or 360° movie for this session.', run: () => fileInput.click() },
			{ id: 'mute', label: 'Muted', title: 'Movies start muted. Click to hear the soundtrack if present.', run: () => { const v = studio?.media?.video; if ( v ) v.muted = ! v.muted; refreshPanels(); } }
		] );
		fileInput.onchange = async () => {

			const file = fileInput.files[ 0 ]; fileInput.value = '';
			if ( ! file ) return;
			try {

				await ensureStudio();
				const m = await studio.loadMedia( file );
				session.mediaKey = m.url;
				change( s => { s.source = 'media'; s.media.name = file.name; s.media.url = ''; s.media.layout = Math.abs( m.ratio - 2 ) < 0.08 ? 0 : 1; }, 'Open media' );

			} catch ( error ) { notify( 'Media error · ' + error.message ); }

		};
		media.append( fileInput, mediaButtons, mediaName );
		field( { path: P + 'media.url', label: 'Media URL', default: '', title: 'Address of an image or movie. It saves with the project; local files do not.' }, media );
		field( choiceField( 'media.layout', 'Mapping', MEDIA_LAYOUTS, { title: 'Room fit keeps the horizon below the ceiling. Choose 360° panorama for free pan and tilt.' } ), media );
		field( numberField( 'media.azimuth', 'Pan', [ - 180, 180, 0.1 ], { unit: '°', visible: () => read().media.layout === 0 } ), media );
		field( numberField( 'media.elevation', 'Tilt', [ - 90, 90, 0.1 ], { unit: '°', visible: () => read().media.layout === 0 } ), media );
		const eye = fields();
		const eyeTitle = h( 'p', { className: 'addon-status', textContent: 'Audience eye · metres from the rear floor midpoint' } );
		field( numberField( 'audience.lateral', 'Right', AUDIENCE_RANGES.lateral, { unit: 'm' } ), eye );
		field( numberField( 'audience.level', 'Height', AUDIENCE_RANGES.level, { unit: 'm' } ), eye );
		field( numberField( 'audience.forward', 'Forward', AUDIENCE_RANGES.forward, { unit: 'm' } ), eye );
		fill( element, sceneBox, unstill, media, eyeTitle, eye );
		onUpdate( state => {

			sceneBox.hidden = state.source !== 'scene';
			unstill.hidden = state.source !== 'unstill';
			media.hidden = state.source !== 'media' && state.walls.mode !== 1;
			take.textContent = 'Take #' + String( state.unstill.seed ).padStart( 4, '0' );
			mediaName.textContent = studio?.media ? studio.media.name : state.media.name ? 'Reopen ' + state.media.name : 'No media loaded';
			mediaButtons.label( 'mute', studio?.media?.video?.muted === false ? 'Sound on' : 'Muted' );

		} );

	} );

	panel( 'walls', 'Wall placement', ( element, field, onUpdate ) => {

		field( choiceField( 'walls.mode', 'Placement', WALL_MODES, { title: 'Wrap the main still or movie, or give each wall a separate file and rectangle.' } ) );
		const wrap = fields();
		field( numberField( 'walls.shift', 'Start', [ 0, 360, 1 ], { unit: '°' } ), wrap );
		const screens = fields();
		field( choiceField( 'walls.face', 'Wall', WALLS, { title: 'Coordinates start at the lower left as you face this wall from inside the room.' } ), screens );
		const wallName = status();
		const wallInput = h( 'input', { type: 'file', accept: 'image/*,video/*', hidden: true } );
		const face = () => read().walls.face;
		const wallButtons = buttons( [
			{ id: 'open', label: 'Open…', title: 'Load a local still or muted looping video on the selected wall.', run: () => wallInput.click() },
			{ id: 'remove', label: 'Remove', run: () => { studio?.releaseWall( face() ); change( s => { s.walls.urls[ face() ] = ''; s.walls.names[ face() ] = ''; }, 'Remove wall media' ); } },
			{ id: 'fit', label: 'Fit aspect', run: () => change( s => {

				const i = s.walls.face, r = studio?.films[ i ]?.ratio || 16 / 9, hh = Math.min( geom.height, wallWidth( i, geom ) / r );
				s.walls.boxes[ i ] = [ ( wallWidth( i, geom ) - hh * r ) / 2, ( geom.height - hh ) / 2, hh * r, hh ];

			}, 'Fit wall' ) },
			{ id: 'fill', label: 'Fill wall', run: () => change( s => { s.walls.boxes[ s.walls.face ] = fullBox( s.walls.face, geom ); }, 'Fill wall' ) }
		] );
		wallInput.onchange = async () => {

			const file = wallInput.files[ 0 ]; wallInput.value = '';
			if ( ! file ) return;
			try {

				await ensureStudio();
				const i = face();
				await studio.loadWall( i, file );
				session.wallKeys[ i ] = '';
				change( s => { s.walls.names[ i ] = file.name; s.walls.urls[ i ] = ''; }, 'Open wall media' );

			} catch { notify( 'Unable to open wall media' ); }

		};
		screens.append( wallInput, wallButtons, wallName );
		const urlRow = fields();
		screens.append( urlRow );
		field( { label: 'URL', default: '', get: () => read().walls.urls[ face() ], set: ( _, v ) => change( s => { s.walls.urls[ s.walls.face ] = v; s.walls.names[ s.walls.face ] = v.split( '/' ).pop(); }, 'Wall media URL' ) }, urlRow );
		[ 'Left', 'Base', 'Width', 'Height' ].forEach( ( label, j ) => field( {
			label: label + ' m', default: 0, type: 'number', min: 0, max: 10, step: 0.01, precision: 2,
			get: () => read().walls.boxes[ face() ][ j ],
			set: ( _, v ) => change( s => {

				const b = s.walls.boxes[ s.walls.face ];
				if ( Number.isFinite( v ) ) b[ j ] = v;
				for ( let i = 0; i < 2; i ++ ) {

					const max = i ? geom.height : wallWidth( s.walls.face, geom );
					b[ i + 2 ] = clamp( b[ i + 2 ], 0.01, max );
					b[ i ] = clamp( b[ i ], 0, max - b[ i + 2 ] );

				}

			}, 'Wall rectangle', true )
		}, screens ) );
		fill( element, wrap, screens );
		onUpdate( state => {

			wrap.hidden = state.walls.mode !== 1;
			screens.hidden = state.walls.mode !== 2;
			const i = state.walls.face, f = studio?.films[ i ];
			wallName.textContent = f?.name || ( state.walls.names[ i ] ? 'Relink · ' + state.walls.names[ i ] : 'Empty' );

		} );

	}, false );

	panel( 'twin', 'Twin display', ( element, field, onUpdate ) => {

		field( choiceField( 'monitor.preview', 'Monitor', PREVIEWS, { title: 'Sampled reconstructs the projector raster. Ideal draws directly on the covered surfaces. Pixel density measures the virtual mount with the current raster.' } ) );
		field( choiceField( 'display.finish', 'Finish', FINISHES, { title: 'The monitor surface finish. Original uses the room atlas baked in the Blender project.' } ) );
		field( { path: P + 'display.studioLight', label: 'Lighting', options: { true: 'Studio', false: 'Unlit' }, default: true, keyable: false, type: 'choice',
			get: () => String( read().display.studioLight ), set: ( _, v ) => change( s => { s.display.studioLight = v === 'true' || v === true; s.layers.monitor.twin = true; }, 'Twin lighting' ) } );
		field( numberField( 'display.ambient', 'Ambient', [ 0, 100, 1 ], { unit: '%', title: 'Room illumination independent of projected content.' } ) );
		field( choiceField( 'display.look', 'Edges', EDGE_LOOKS, { title: 'Clean room seams or illuminated architectural outlines. Shared by both Edges layers.' } ) );
		field( numberField( 'display.edges', 'Edge opacity', [ 0, 100, 1 ], { unit: '%', title: 'How strongly the Edges layers draw. 0% turns them off.' } ) );
		field( numberField( 'display.bloom', 'Glow', [ 0, 150, 1 ], { unit: '%', visible: () => read().display.look > 0 && read().display.edges > 0 } ) );
		field( choiceField( 'display.send', 'Projector', FINISHES, { title: 'What the projector Twin layer sends. Turn on Twin in the projector layers to project it.' } ) );
		field( switchField( 'display.hardware', 'Projector model', { title: 'Include the physical projector model in the view and still render.' } ) );
		const still = buttons( [ 1920, 3840 ].map( w => ( {
			id: 'w' + w, label: 'Scene PNG · ' + w, title: 'Save the Studio view and layers without interface elements.',
			run: async () => {

				if ( ! studio || ! session.layer ) return notify( 'Open the Studio view first' );
				if ( session.editing ) return notify( 'Finish calibration to render the room view' );
				try { download( 'scene-' + session.view + '-' + w + '.png', await studio.scenePNG( w ) ); } catch ( error ) { notify( error.message ); }
				session.dirty = true;

			}
		} ) ) );
		const full = buttons( [ { id: 'inspect', label: 'Inspect full texture', title: 'Inspect the full-color texture without projection or coverage masking.',
			run: () => change( s => { s.display.plain = false; s.layers.monitor = { twin: true, edges: s.layers.monitor.edges, grid: false, content: false }; s.display.ambient = 100; s.monitor.preview = 1; }, 'Inspect full texture' ) } ] );
		fill( element, full, still );
		onUpdate( () => {} );

	}, false );

	panel( 'grid', 'Grid', ( element, field, onUpdate ) => {

		const label = status();
		element.append( label );
		field( choiceField( 'grid.mode', 'Spacing', [ 'Square cells', 'Fit room' ], { title: 'Use equal physical spacing or fit a chosen number of cells between opposite room boundaries.' } ) );
		field( choiceField( 'grid.ink', 'Palette', [ 'By surface', 'White', 'Cyan' ] ) );
		field( numberField( 'grid.spacing', 'Spacing', GRID_RANGES.spacing, { unit: 'cm', visible: () => ! read().grid.mode } ) );
		for ( const [ key, l ] of [ [ 'nx', 'Width' ], [ 'ny', 'Height' ], [ 'nz', 'Depth' ] ] ) field( numberField( 'grid.' + key, l, GRID_RANGES[ key ], { visible: () => !! read().grid.mode } ) );
		field( numberField( 'grid.weight', 'Line width', GRID_RANGES.weight, { unit: 'mm' } ) );
		field( numberField( 'grid.dotSize', 'Dot size', GRID_RANGES.dotSize, { unit: 'mm' } ) );
		for ( const [ key, l ] of [ [ 'ox', 'Right' ], [ 'oy', 'Up' ], [ 'oz', 'Forward' ] ] ) field( numberField( 'grid.' + key, l, GRID_RANGES[ key ], { unit: 'cm' } ) );
		field( numberField( 'grid.levelGrid', 'Intensity', GRID_RANGES.levelGrid, { unit: '%' } ) );
		for ( const [ key, l ] of [ [ 'lines', 'Lines' ], [ 'dots', 'Dots' ], [ 'edges', 'Seam highlights' ], [ 'tint', 'Background tint' ] ] ) field( switchField( 'grid.' + key, l ) );
		element.append( buttons( [ { id: 'reset', label: 'Reset grid', title: 'Reset only the grid to its original half-meter setting.', run: () => change( s => { s.grid = { ...GRID_DEFAULTS }; }, 'Reset grid' ) } ] ) );
		onUpdate( state => { label.textContent = gridLabel( state.grid ); } );

	}, false );

	panel( 'lens', 'Lens', ( element, field, onUpdate ) => {

		field( { path: P + 'correction.law', label: 'Law', options: Object.fromEntries( LAWS.map( ( l, i ) => [ i, l ] ) ), default: 0, keyable: false,
			title: 'How angle maps to distance from the image center. Use the same law as the physical projector when known.',
			get: () => read().correction.law, set: ( _, v ) => change( s => { s.correction.law = Number( v ); if ( s.correction.law === 3 ) s.correction.fov = Math.min( 180, s.correction.fov ); }, 'Lens law' ) } );
		field( { label: 'Preset', options: { ...Object.fromEntries( PRESETS.map( ( p, i ) => [ i, p.name ] ) ), 4: 'Custom' }, default: 0, type: 'choice', keyable: false,
			title: 'Compare 212° and 180° at the same circle size. Legacy recalls the earlier cropped 180° approximation. These are estimates.',
			get: () => { const i = presetIndex( read().correction ); return i < 0 ? 4 : i; },
			set: ( _, v ) => { const p = PRESETS[ Number( v ) ]; if ( p ) change( s => { Object.assign( s.correction, { fov: p.fov, diameter: p.diameter, pitch: p.pitch, law: 0 } ); }, 'Lens preset' ); } } );
		for ( const [ k, l ] of [ [ 'pitch', 'Pitch' ], [ 'yaw', 'Yaw' ], [ 'roll', 'Roll' ], [ 'fov', 'Field' ], [ 'diameter', 'Ø / height' ], [ 'cx', 'Shift X' ], [ 'cy', 'Shift Y' ] ] ) field( lensField( k, l ) );
		const poly = fields();
		for ( const k of [ 'b1', 'b2', 'b3' ] ) field( lensField( k, 'Curve ' + k, { visible: () => read().correction.law === 4 } ), poly );
		const place = h( 'p', { className: 'addon-status', textContent: 'Projector and lens · metres, right / height / forward' } );
		const pos = fields();
		for ( const [ k, l ] of [ [ 'bx', 'Housing R' ], [ 'bh', 'Housing H' ], [ 'bd', 'Housing F' ], [ 'x', 'Lens R' ], [ 'height', 'Lens H' ], [ 'depth', 'Lens F' ] ] ) field( lensField( k, l ), pos );
		const mount = fields();
		field( switchField( 'linked', 'Link to mount', { title: 'Link the correction and virtual optics to explore coverage. Unlink to simulate a fixed installation.' } ), mount );
		field( switchField( 'rearSpill', 'Rear spill', { title: 'Let rays land on the rear wall. Turn off to mask that wall when using a separate LED.' } ), mount );
		const actions = buttons( [
			{ id: 'mount', label: 'Use current pose', title: 'Copy all current lens and housing settings to the virtual projector once.', run: () => change( s => { s.mount = { ...s.correction }; }, 'Use current pose' ) },
			{ id: 'restore', label: 'Restore wide mount', title: 'Return the simulated installation to the wide preset and keep the correction separate.', run: () => change( s => { s.linked = false; s.mount = defaultLens( geom ); }, 'Restore wide mount' ) },
			{ id: 'reset', label: 'Reset', title: 'Restore wide-angle estimates and the original twin coordinates for the correction.', run: () => change( s => { s.correction = defaultLens( geom ); }, 'Reset lens' ) }
		] );
		// Saved lenses: optics only, in this browser.
		const lensName = h( 'input', { className: 'Input', placeholder: 'Lens name', maxLength: 48 } );
		const lensMenu = h( 'select', { className: 'Select', ariaLabel: 'Saved lenses' } );
		const lensFileInput = h( 'input', { type: 'file', accept: '.json,application/json', hidden: true } );
		const lensButtons = buttons( [
			{ id: 'save', label: 'Save lens', run: () => {

				const s = read(), list = loadList( LENS_STORE );
				const name = uniqueName( lensName.value.trim() || LAWS[ s.correction.law ] + ' · ' + s.correction.fov + '°', list );
				try { saveList( LENS_STORE, [ { name, data: lensFile( s ) }, ...list ] ); } catch { return say( 'Storage unavailable. Use Export lens JSON.' ); }
				lensName.value = ''; say( 'Saved lens · ' + name ); refreshPanels();

			} },
			{ id: 'apply', label: 'Apply', run: () => { const r = loadList( LENS_STORE )[ lensMenu.selectedIndex ]; try { restoreLens( r?.data ); } catch { say( 'Invalid lens preset' ); } } },
			{ id: 'export', label: 'Export', run: () => download( 'lens.json', new Blob( [ JSON.stringify( lensFile( read() ), null, 2 ) ], { type: 'application/json' } ) ) },
			{ id: 'import', label: 'Import', run: () => lensFileInput.click() }
		] );
		lensFileInput.onchange = async () => { try { restoreLens( await readJSONFile( lensFileInput ) ); } catch { say( 'Invalid lens file · settings unchanged' ); } };
		fill( element, poly, place, pos, mount, actions, h( 'p', { className: 'addon-status', textContent: 'Saved lenses' } ), lensName, lensMenu, lensButtons, lensFileInput );
		onUpdate( state => {

			const list = loadList( LENS_STORE );
			lensMenu.replaceChildren( ...( list.length ? list.map( ( r, i ) => h( 'option', { value: i, textContent: r.name } ) ) : [ h( 'option', { value: '', textContent: 'No saved lenses' } ) ] ) );
			lensMenu.disabled = ! list.length;
			lensButtons.disable( { apply: ! list.length } );
			poly.hidden = state.correction.law !== 4;

		} );

	}, false );

	panel( 'pins', 'Pins', ( element, field, onUpdate ) => {

		const calibrate = buttons( [ { id: 'edit', label: 'Calibrate', title: 'Edit pins in the Studio view, or press K in an output. Done restores your projector layers.', run: pins.toggle } ], { toggles: true } );
		const editRow = buttons( [
			{ id: 'next', label: 'Next →', title: 'Select the next landmark and highlight it on the projector. N.', run: pins.next },
			{ id: 'keep', label: 'Pin', title: 'Record a point that already lands correctly. P.', run: pins.keep },
			{ id: 'unpin', label: 'Unpin', title: 'Remove the selected pin. Delete.', run: pins.unpin },
			{ id: 'clear', label: 'Clear', run: pins.clear }
		] );
		const readout = status(), fold = h( 'p', { className: 'addon-status arcf9-warn', textContent: 'Fold risk near a pin · broaden influence or remove a bad observation', hidden: true } );
		field( choiceField( 'calibration.density', 'Handles', DENSITY, { title: 'Reveal seam points and grid intersections inside the estimated footprint. 1, 2, 3.' } ) );
		field( switchField( 'calibration.warp', 'Warp', { title: 'Toggle the local warp. Leave it off to inspect the lens fit alone.' } ) );
		field( numberField( 'calibration.reach', 'Influence', [ 3, 45, 1 ], { unit: '%', keyable: false, title: 'Radius of the local correction as a percentage of the image height.' } ) );
		const fit = buttons( [
			{ id: 'fit', label: 'Fit lens', title: 'Fit orientation and image diameter at the current position and field. Polynomial also fits three curve controls.', run: () => {

				const s = read();
				try { checkFit( s.correction, s.calibration.anchors ); } catch ( error ) { return say( error.message ); }
				applyFit( fitLens( s.correction, s.calibration.anchors, studio?.rt.height ?? 1080 ) );

			} },
			{ id: 'compare', label: 'Compare lenses', title: 'Use at least nine measured points. Each point is predicted from the others. Click a result to apply it.', run: () => {

				const s = read();
				try {

					const results = compareLenses( s.correction, s.calibration.anchors, studio?.rt.height ?? 1080 );
					scores.replaceChildren( ...results.map( r => h( 'button', {
						className: 'Button', disabled: ! isFinite( r.score ), onclick: () => applyFit( r.fit ),
						textContent: r.name + ' · ' + ( isFinite( r.score ) ? r.score.toFixed( 2 ) + ' px' : 'Clipped' )
					} ) ) );

				} catch ( error ) { say( error.message ); }

			} }
		] );
		const scores = h( 'div', { className: 'arcf9-scores' } );
		function applyFit( { s, error } ) {

			if ( ! fitKeepsPins( s, read().calibration.anchors ) ) return say( 'Fit loses a target. Check the field or lens center.' );
			change( next => { next.correction = s; }, 'Fit lens' );
			say( 'Lens fit · ' + error.toFixed( 2 ) + ' px RMS before local warp' );

		}
		// Saved calibrations in this browser, and portable JSON.
		const calName = h( 'input', { className: 'Input', placeholder: 'Calibration name', maxLength: 48 } );
		const calMenu = h( 'select', { className: 'Select', ariaLabel: 'Saved calibrations' } );
		const calFile = h( 'input', { type: 'file', accept: '.json,application/json', hidden: true } );
		const keep = buttons( [ { id: 'keep', label: 'Keep current lens on restore', run: () => { session.keepLens = ! session.keepLens; refreshPanels(); } } ], { toggles: true } );
		const library = buttons( [
			{ id: 'save', label: 'Save', title: 'Save a new snapshot in this browser. S while calibrating.', run: () => { saveCalibration( calName.value ); calName.value = ''; } },
			{ id: 'restore', label: 'Restore', title: 'Restore calibration, grid and raster while keeping the current scene and wall media.', run: () => pinsHost.restore( calMenu.value ) },
			{ id: 'export', label: 'Export', run: () => download( 'calibration.json', new Blob( [ JSON.stringify( makeCalibration( read(), geom ), null, 2 ) ], { type: 'application/json' } ) ) },
			{ id: 'import', label: 'Import', run: () => calFile.click() }
		] );
		calFile.onchange = async () => { try { recall( await readJSONFile( calFile ) ); } catch { say( 'Invalid calibration file' ); } };
		fill( element, calibrate, editRow, readout, fold, fit, scores, h( 'p', { className: 'addon-status', textContent: 'Saved calibrations' } ), calName, calMenu, library, keep, calFile );
		onUpdate( state => {

			calibrate.press( { edit: session.editing } );
			calibrate.label( 'edit', session.editing ? 'Done' : 'Calibrate' );
			editRow.disable( { next: ! session.editing, keep: ! session.editing, unpin: ! session.editing } );
			const c = studio?.calibration;
			const sel = session.selected;
			readout.textContent = state.calibration.anchors.length + ' / ' + MAX_PINS + ' pins' +
				( c ? ' · Lens RMS ' + c.rms.toFixed( 1 ) + ' px' + ( c.outside ? ' · Outside lens' : '' ) : '' ) +
				( session.editing && sel ? ' · XYZ m ' + [ sel[ 0 ], sel[ 1 ], - sel[ 2 ] ].map( x => x.toFixed( 2 ) ).join( ' · ' ) : '' );
			fold.hidden = ! c?.fold;
			const list = loadList( CAL_STORE );
			calMenu.replaceChildren( ...( list.length ? list.map( r => h( 'option', { value: r.id, textContent: r.name } ) ) : [ h( 'option', { value: '', textContent: 'No saved calibrations' } ) ] ) );
			calMenu.disabled = ! list.length;
			library.disable( { restore: ! list.length } );
			keep.press( { keep: session.keepLens } );

		} );

	}, false );

	panel( 'output', 'Output', ( element, field, onUpdate ) => {

		field( { path: P + 'raster', label: 'Raster', options: { 1920: '1920 × 1080', 3840: '3840 × 2160' }, default: 1920, keyable: false, title: 'Raster size for projector output, EXR and PNG.' } );
		field( { path: P + 'monitor.samples', label: 'Sampling', options: { 1: '1× filtered', 4: '4× supersample' }, default: 1, keyable: false, title: 'Four subpixel evaluations per projector pixel reduce aliasing at extra GPU cost.' } );
		const profileFile = h( 'input', { type: 'file', accept: '.json,application/json', hidden: true } );
		profileFile.onchange = async () => { try { loadProfile( await readJSONFile( profileFile ) ); } catch ( error ) { notify( 'Invalid ARC F9 profile · keeping current settings' + ( error?.message ? ' · ' + error.message : '' ) ); } };
		const files = buttons( [
			{ id: 'save', label: 'Save JSON', title: 'Download the correction, mount, audience, grid, pins and display as an ARC F9 Studio profile.', run: () => download( 'profile.json', new Blob( [ JSON.stringify( makeProfile( read(), geom ), null, 2 ) ], { type: 'application/json' } ) ) },
			{ id: 'load', label: 'Load JSON', title: 'Load an ARC F9 Studio profile or calibration.', run: () => profileFile.click() }
		] );
		const exports = buttons( [
			{ id: 'exr', label: 'XYZ map · EXR', title: 'Download a float EXR containing room XYZ in metres and a coverage mask.', run: async () => {

				try { await ensureStudio(); syncStudio(); download( 'XYZ-' + studio.rt.width + '.exr', await studio.xyzEXR() ); } catch ( error ) { notify( 'Export failed · ' + error.message ); }
				session.dirty = true;

			} },
			{ id: 'png', label: 'Projector PNG', title: 'Save the projector layers as a warped PNG. Monitor layers are excluded.', run: async () => {

				try {

					await ensureStudio(); syncStudio(); studio.content = scene();
					const s = read();
					const active = LAYERS.filter( k => s.layers.projector[ k ] ).map( k => LAYER_LABELS[ k ] ).join( '-' ) || 'Black';
					download( 'projector-' + active + '-' + studio.rt.width + '.png', await studio.projectorPNG() );

				} catch ( error ) { notify( error.message ); }
				session.dirty = true;

			} }
		] );
		const note = h( 'p', { className: 'addon-status arcf9-warn', textContent: 'Model estimate · No physical calibration' } );
		fill( element, files, exports, note, profileFile );
		onUpdate( state => { note.hidden = state.calibration.anchors.length > 0; } );

	}, false );

	// --- Commands, toolbar and agent tools -----------------------------------

	// A project made for the room opens on the room.
	const openForProject = () => { if ( scene().userData.arcf9 && ! session.layer ) openStudio(); };
	openForProject();
	on( 'projectLoaded', () => setTimeout( openForProject ) );

	addCommand( { id: 'studio', label: 'ARC F9: Studio View', run: () => session.layer ? closeStudio() : openStudio() } );
	addCommand( { id: 'present', label: 'ARC F9: Present', run: present } );
	addCommand( { id: 'output', label: 'ARC F9: Output Window', run: openWindow } );
	addCommand( { id: 'fullscreen', label: 'ARC F9: Fullscreen Output', run: openFullscreen } );
	addCommand( { id: 'calibrate', label: 'ARC F9: Calibrate', run: pins.toggle } );
	addToolbarButton( {
		id: 'studio', title: 'ARC F9 Studio view',
		glyph: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
		run: () => session.layer ? closeStudio() : openStudio(),
		pressed: () => !! session.layer
	} );

	addTool( {
		name: 'state', readOnly: true,
		description: 'Read the ARC F9 settings stored in the scene: lens correction, mount, audience, grid, pins, layers and content source.',
		run: () => read()
	} );
	addTool( {
		name: 'set',
		description: 'Change ARC F9 settings (undoable). values is a partial state merged into scene.userData.arcf9, for example { source: "scene", correction: { pitch: 10 } }.',
		inputSchema: { type: 'object', properties: { values: { type: 'object' } }, required: [ 'values' ] },
		run: ( { values } ) => { write( normalizeState( { ...read(), ...values, correction: { ...read().correction, ...values.correction } }, geom ), 'ARC F9 via agent' ); return read(); }
	} );
	addTool( {
		name: 'profile', readOnly: true,
		description: 'The current settings as an ARC F9 Studio profile (arc-f9-2 JSON).',
		run: () => makeProfile( read(), geom )
	} );

}
