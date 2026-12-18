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
	let controls = null, viewSet = false;
	studio.ready.then( () => {

		if ( twin ) {

			controls = new OrbitControls( studio.camera, canvas );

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
			if ( ! viewSet ) { viewSet = true; studio.setView( [ 'orbit', 'inside', 'back', 'under' ].includes( initial.play.view ) ? initial.play.view : 'orbit', controls ); }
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
			canvas.remove();
			studio.dispose();

		}
	};

}
