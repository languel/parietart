// The runtime half: in Play mode, published pages and engine hosts the player
// shows the warped projector frame, as ARC F9 Studio's output window does.
// The live Threeditor scene (scripts, timeline, physics) is the content when
// the source is Threeditor scene.
import { Studio } from './studio.js';
import { normalizeState } from './profile.js';

export function runtimeHalf( ctx, { GLTFLoader, OrbitControls, EXRExporter, assets } ) {

	const { engine, THREE, scene, renderer } = ctx;
	const initial = normalizeState( scene?.userData?.arcf9 );
	if ( ! scene?.userData?.arcf9 || ! [ 'projector', 'twin' ].includes( initial.play.output ) ) return;
	const twin = initial.play.output === 'twin';
	const host = renderer?.domElement?.parentElement;
	if ( ! host || typeof document === 'undefined' ) return;

	const studio = new Studio( { THREE, GLTFLoader, OrbitControls, EXRExporter, assets, notify: message => console.warn( 'ARC F9:', message ) } );
	const canvas = studio.canvas;
	canvas.className = 'arcf9-output';
	canvas.style.cssText = `position:absolute;inset:0;width:100%;height:100%;background:#000;z-index:1;pointer-events:${ twin ? 'auto' : 'none' };touch-action:none`;
	if ( getComputedStyle( host ).position === 'static' ) host.style.position = 'relative';
	host.append( canvas );

	let ready = false, last = '', mediaKey = '';
	const wallKeys = [ '', '', '', '' ];
	// Twin room: the Studio's monitor, which viewers can orbit or look around in.
	let controls = null, view = null, idleSince = 0, toggle = null;
	const VIEW_IDS = [ 'orbit', 'inside', 'back', 'under' ];
	const showView = id => {

		view = id;
		studio.setView( id, controls );
		controls.autoRotate = !! initial.play.drift;
		controls.autoRotateSpeed = id === 'inside' ? 0.35 : 0.5;
		toggle?.querySelectorAll( 'button' ).forEach( b => b.setAttribute( 'aria-pressed', String( b.dataset.view === id ) ) );

	};
	studio.ready.then( () => {

		if ( twin ) {

			controls = new OrbitControls( studio.camera, canvas );
			// Drift slowly until someone looks around, and again after a while.
			controls.addEventListener( 'start', () => { controls.autoRotate = false; idleSince = Infinity; } );
			controls.addEventListener( 'end', () => { idleSince = performance.now(); } );
			toggle = viewToggle( host, id => showView( id ) );

		}
		ready = true;

	} ).catch( error => { console.error( 'ARC F9:', error ); canvas.remove(); } );

	// Keyed and driven values change userData while playing, so read it each frame.
	const sync = () => {

		const state = normalizeState( scene.userData.arcf9, studio.geom );
		const key = JSON.stringify( state );
		if ( key === last ) return;
		last = key;
		studio.apply( state );
		if ( state.media.url && state.media.url !== mediaKey && ! state.media.url.startsWith( 'blob:' ) ) {

			mediaKey = state.media.url;
			studio.loadMedia( state.media.url ).catch( error => console.warn( 'ARC F9 media:', error.message ) );

		}
		state.walls.urls.forEach( ( u, i ) => {

			if ( u && u !== wallKeys[ i ] && ! u.startsWith( 'blob:' ) ) {

				wallKeys[ i ] = u;
				studio.loadWall( i, u ).catch( () => {} );

			}

		} );
		studio.playMedia();

	};

	const draw = () => {

		if ( ! ready ) return;
		sync();
		studio.content = scene;
		const dpr = Math.min( 2, devicePixelRatio || 1 );
		const w = Math.max( 1, Math.round( canvas.clientWidth * dpr ) ), h = Math.max( 1, Math.round( canvas.clientHeight * dpr ) );
		if ( twin ) {

			// The first view waits for the room and audience from the first sync.
			if ( ! view ) showView( VIEW_IDS.includes( initial.play.view ) ? initial.play.view : 'orbit' );
			if ( initial.play.drift && ! controls.autoRotate && performance.now() - idleSince > 12000 ) controls.autoRotate = true;
			// Inside on a portrait screen: keep about 100° across, so the room still surrounds you.
			const cam = studio.camera;
			const fov = view === 'inside' ? ( w < h ? Math.min( 115, 2 * Math.atan( Math.tan( Math.PI * 50 / 180 ) * h / w ) * 180 / Math.PI ) : 77 ) : cam.fov;
			if ( cam.fov !== fov ) { cam.fov = fov; cam.updateProjectionMatrix(); }
			controls.update();
			studio.frame( { view: { width: w, height: h } } );

		} else studio.present( w, h );

	};

	// The player still calls engine.render each frame: run the engine's
	// wrappers (armatures, shader graphs) around our drawing instead of its own.
	const original = engine.render;
	engine.render = function ( drawScene ) {

		if ( ! ready ) return original.call( this, drawScene );
		return original.call( this, draw );

	};

	return {
		start() { studio.setPaused( false ); },
		update( _engine, _time, delta ) { studio.advance( Math.min( delta, 0.08 ) ); },
		stop() { studio.setPaused( true ); },
		dispose() {

			engine.render = original;
			controls?.dispose();
			toggle?.remove();
			canvas.remove();
			studio.dispose();

		}
	};

}

// Inside or Room: a small switch over the twin.
function viewToggle( host, choose ) {

	const bar = document.createElement( 'div' );
	bar.className = 'arcf9-viewtoggle';
	bar.style.cssText = 'position:absolute;top:max(12px,env(safe-area-inset-top));left:max(12px,env(safe-area-inset-left));z-index:3;display:flex;border:1px solid rgba(255,255,255,.35);border-radius:999px;overflow:hidden;font:600 13px system-ui,sans-serif;backdrop-filter:blur(6px)';
	for ( const [ id, label ] of [ [ 'inside', 'Inside' ], [ 'orbit', 'Room' ] ] ) {

		const b = document.createElement( 'button' );
		b.type = 'button'; b.textContent = label; b.dataset.view = id;
		b.style.cssText = 'appearance:none;border:0;padding:8px 14px;color:#eee;background:rgba(0,0,0,.45);cursor:pointer';
		b.addEventListener( 'click', () => choose( id ) );
		bar.append( b );

	}
	const style = document.createElement( 'style' );
	style.textContent = '.arcf9-viewtoggle button[aria-pressed="true"]{background:rgba(255,255,255,.88)!important;color:#111!important}';
	bar.append( style );
	host.append( bar );
	return bar;

}
