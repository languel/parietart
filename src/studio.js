// The ARC F9 renderer: the white twin, the fisheye projector raster and the
// monitor view, ported from ARC F9 Studio's src/app.js. The editor half drives
// it from a Studio layer over threeditor; the runtime half uses it to send the
// warped projector frame in Play mode and published pages.
//
// It owns a WebGL 2 renderer of its own, so it works whichever backend the
// editor uses. The Threeditor scene is content: it is rendered into a cube map
// from the audience eye (or orthographically onto the front wall) and then
// cast through the lens onto the room, exactly as the Studio does for GLB files.
import optics from './shaders/optics.glsl';
import output from './shaders/output.glsl';
import surface from './shaders/surface.glsl';
import rasterShader from './shaders/raster.glsl';
import { radial, rigValues, falloffFor, TWIN } from './lens.js';
import { gridValues } from './grid.js';
import { calibrate } from './pins.js';
import { SOURCES, roomOf, rasterSize } from './profile.js';
import { cast, ensemble, setClips, hasClips } from './dance/ensemble.js';

const TWIN_VERTEX = 'varying vec3 world;varying vec2 tex;void main(){tex=uv;world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}';
const QUAD_VERTEX = 'varying vec2 st; void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}';
const COPY_FRAGMENT = 'varying vec2 st; uniform sampler2D img;void main(){gl_FragColor=texture2D(img,st);\n#include <colorspace_fragment>\n}';

const gamma = new Uint8ClampedArray( 256 );
for ( let i = 0; i < 256; i ++ ) gamma[ i ] = 255 * ( i / 255 <= 0.0031308 ? 12.92 * i / 255 : 1.055 * ( i / 255 ) ** ( 1 / 2.4 ) - 0.055 );

export class Studio {

	// THREE and the loaders come from the host so the add-on shares its
	// three.js. assets: base URL of twin.glb, atlas.png, stone.jpg, steps.json.
	constructor( { THREE, GLTFLoader, OrbitControls, EXRExporter, assets, notify = () => {} } ) {

		Object.assign( this, { THREE, GLTFLoader, OrbitControls, EXRExporter, assets, notify } );
		this.geom = { ...TWIN };
		this.state = null;
		this.paused = false;
		this.elapsed = 0;
		this.scoreTime = 0;
		this.content = null; // the Threeditor scene
		this.excluded = new Set(); // objects hidden from the content render
		this.media = null; // { texture, video, ratio, url }
		this.films = [ null, null, null, null ];
		this.calibration = { points: [], weights: [], fold: false, rms: 0, outside: false };
		this.editing = false;
		this.ready = this.init();

	}

	asset( name ) {

		return new URL( name, this.assets ).href;

	}

	async init() {

		const { THREE: T } = this;
		const V = T.Vector3, val = value => ( { value } );
		const canvas = this.canvas = document.createElement( 'canvas' );
		const renderer = this.renderer = new T.WebGLRenderer( { canvas, antialias: true, preserveDrawingBuffer: true } );
		renderer.setPixelRatio( 1 );
		if ( ! renderer.capabilities.isWebGL2 ) throw new Error( 'ARC F9 needs WebGL 2' );

		const twinBytes = await fetch( this.asset( 'twin.glb' ) ).then( r => {

			if ( ! r.ok ) throw new Error( `Twin download failed (${ r.status })` );
			return r.arrayBuffer();

		} );
		const root = ( await new this.GLTFLoader().parseAsync( twinBytes, '' ) ).scene;
		const meshes = root.children.filter( o => o.isMesh && ! o.name.startsWith( 'Skirting' ) );
		const part = n => meshes.find( o => o.name.startsWith( n ) ), bounds = o => new T.Box3().setFromObject( o, true );
		if ( meshes.length !== 6 ) throw new Error( 'Unexpected twin surface layout' );
		const floor = bounds( part( 'Floor' ) ), H = bounds( part( 'Ceiling' ) ).max.y - floor.min.y;
		const D = floor.max.x - floor.min.x, W = ( floor.max.z - floor.min.z ) / 2;
		root.rotation.y = Math.PI / 2;
		root.position.set( - ( floor.min.z + W ), - floor.min.y, floor.min.x );
		root.updateMatrixWorld( true );
		const lens = root.children.flatMap( x => x.children ).find( o => o.name.includes( 'convex' ) );
		const glass = bounds( lens ), tip = glass.getCenter( new V() ); tip.z = glass.min.z;
		const assembly = lens.parent, body = assembly.getWorldPosition( new V() );
		const body0 = { bx: + body.x.toFixed( 4 ), bh: + body.y.toFixed( 4 ), bd: + ( - body.z ).toFixed( 4 ) };
		this.geom = { width: 2 * W, height: H, depth: D, lensTip: tip.toArray(), body: body0 };
		const opticsParts = assembly.children.filter( o => o.name.startsWith( 'Lens' ) ).map( o => [ o, o.position.clone() ] );
		this.positionRig = p => {

			assembly.position.copy( root.worldToLocal( new V( p.bx, p.bh, - p.bd ) ) );
			assembly.updateMatrixWorld( true );
			const delta = new V( p.x - tip.x - ( p.bx - body.x ), p.height - tip.y - ( p.bh - body.y ), - p.depth - tip.z - ( - p.bd - body.z ) )
				.applyQuaternion( root.quaternion.clone().invert() );
			for ( const [ o, start ] of opticsParts ) o.position.copy( start ).add( delta );

		};
		Object.assign( this, { root, meshes, assembly, W, H, D } );

		// The monitor scene: the twin under studio lights.
		const scene = this.scene = new T.Scene();
		scene.add( root, new T.HemisphereLight( 0xffffff, 0xabb8d9, 2.2 ) );
		const key = new T.DirectionalLight( 0xffffff, 2 ); key.position.set( 3, 6, - 4 ); scene.add( key );

		const cubeTarget = new T.WebGLCubeRenderTarget( 1024, { minFilter: T.LinearFilter } );
		this.cube = new T.CubeCamera( 0.02, 100, cubeTarget );

		// Store the dark architectural strokes in alpha. Mip levels supply broader halos.
		for ( const name of [ 'Door', 'Side', 'Front', 'Rear', 'Ceiling' ] ) {

			const mat = part( name ).material, src = mat.map, im = src.image;
			const c = document.createElement( 'canvas' ); c.width = im.width; c.height = im.height;
			const g = c.getContext( '2d' ); g.drawImage( im, 0, 0 );
			const bytes = g.getImageData( 0, 0, c.width, c.height ).data;
			const threshold = name === 'Ceiling' ? 214 : 224;
			for ( let i = 0; i < bytes.length; i += 4 ) bytes[ i + 3 ] = Math.max( 0, threshold - bytes[ i ] ) * ( name === 'Ceiling' ? 6 : 11 );
			const t = new T.DataTexture( new Uint8Array( bytes.buffer ), c.width, c.height );
			t.colorSpace = src.colorSpace; t.flipY = false; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.needsUpdate = true;
			mat.map = t; src.dispose();

		}
		const tex = n => val( part( n ).material.map );
		const anisotropy = Math.min( 8, renderer.capabilities.getMaxAnisotropy() );
		const finish = async name => {

			const t = await new T.TextureLoader().loadAsync( this.asset( name ) );
			t.flipY = false; t.colorSpace = T.SRGBColorSpace; t.anisotropy = anisotropy;
			return t;

		};
		const [ atlas, stone ] = await Promise.all( [ finish( 'atlas.png' ), finish( 'stone.jpg' ) ] );

		const room = val( new V( W, H, D ) ), viewer = this.viewer = val( new V() );
		const rig = () => ( { room, curve: val( new V() ), spill: val( true ), origin: val( new V() ), basis: val( new T.Matrix3() ), center: val( new T.Vector2() ), diameter: val( 0 ), halfFov: val( 0 ), law: val( 0 ) } );
		const U = this.U = {
			roomFit: val( false ), staged: val( false ), exhibit: val( 0 ), subject: val( new V() ), ...rig(),
			edgeLook: val( 1 ), glowPower: val( 0.85 ), edgeOpacity: val( 1 ), sendEdges: val( false ), twinStyle: val( 0 ),
			atlasTex: val( atlas ), stoneTex: val( stone ), floorTex: tex( 'Floor' ),
			pinCount: val( 0 ), pins: val( Array.from( { length: 32 }, () => new T.Vector4() ) ), falloff: val( 1 ), targetPin: val( new T.Vector2( - 1, - 1 ) ),
			wallMode: val( 0 ), wrapShift: val( 0 ), boxes: val( Array.from( { length: 4 }, () => new T.Vector4() ) ),
			film0: val( null ), film1: val( null ), film2: val( null ), film3: val( null ),
			pitchGrid: val( new V() ), originGrid: val( new V() ), pen: val( new T.Vector4() ), gridColor: val( 0 ), gridLevel: val( 1 ),
			resolution: val( new T.Vector2( 1920, 1080 ) ), samples: val( 1 ), eye: viewer,
			wallL: tex( 'Door' ), wallR: tex( 'Side' ), wallF: tex( 'Front' ), wallB: tex( 'Rear' ), ceilingTex: tex( 'Ceiling' ),
			architecture: val( false ), content: val( true ), sceneCube: val( cubeTarget.texture ), xyz: val( false ), led: val( false ),
			guides: val( true ), clock: val( 0 ), panBasis: val( new T.Matrix3() ), isMovie: val( false ), flatMedia: val( false ),
			mediaRatio: val( 2 ), pano: val( null ), source: val( 0 )
		};
		const rt = this.rt = new T.WebGLRenderTarget( 1920, 1080 );
		this.rear = new T.WebGLRenderTarget( 1536, Math.round( 1536 * H / ( 2 * W ) ) );
		this.setupRT = new T.WebGLRenderTarget( 1920, 1080 );
		const M = this.M = {
			...U, sendEdges: val( false ), monitorEdges: val( false ), studioLight: val( true ), finishMode: val( 0 ), ambientLevel: val( 0.2 ), ...rig(),
			preview: val( 1 ), architecture: val( false ), guides: val( true ), content: val( true ), eye: viewer,
			feed: val( rt.texture ), rear: val( this.rear.texture ), projectedTwin: val( false ), plain: val( false ), showLED: val( false )
		};
		for ( const o of meshes ) {

			const paint = o.material.map; if ( paint ) paint.anisotropy = anisotropy;
			o.material = new T.ShaderMaterial( {
				uniforms: { ...M, paint: val( paint ), hasPaint: val( !! paint ), isRear: val( o.name.startsWith( 'Rear' ) ) },
				vertexShader: TWIN_VERTEX, fragmentShader: optics + output + surface
			} );

		}
		for ( const o of root.children ) if ( o.name.startsWith( 'Skirting' ) ) o.visible = false;

		this.quadScene = new T.Scene();
		this.quadCam = new T.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 );
		this.project = new T.ShaderMaterial( { vertexShader: QUAD_VERTEX, fragmentShader: optics + output + rasterShader, uniforms: U } );
		this.copy = new T.ShaderMaterial( { vertexShader: QUAD_VERTEX, fragmentShader: COPY_FRAGMENT, uniforms: { img: val( rt.texture ) } } );
		this.quad = new T.Mesh( new T.PlaneGeometry( 2, 2 ), this.project );
		this.quad.frustumCulled = false;
		this.quadScene.add( this.quad );

		this.stageTarget = new T.WebGLRenderTarget( 3072, Math.round( 3072 * 2 * H / ( 2 * W + D ) ) );
		this.objectTarget = new T.WebGLRenderTarget( 2048, Math.round( 2048 * H / ( 2 * W ) ) );
		this.front = new T.OrthographicCamera( - W, W, H, 0, 0.01, 100 );
		this.front.position.z = 20;
		this.dance = ensemble( 2 * W, D, H );
		this.camera = new T.PerspectiveCamera( 42, 1, 0.025, 150 );
		this.probeRay = new T.Raycaster();
		return this;

	}

	get room() { return { W: this.W, H: this.H, D: this.D }; }

	// --- State → uniforms (the Studio's update()) ------------------------------

	apply( state ) {

		const { THREE: T, U, M } = this;
		const previous = this.state;
		this.state = state;
		const mount = state.linked ? state.correction : state.mount;
		const { display: d, layers: { projector: P, monitor: Mon } } = state;
		const grid = gridValues( state.grid, roomOf( this.geom ) );
		U.pitchGrid.value.fromArray( grid.pitch );
		U.originGrid.value.fromArray( grid.origin );
		U.pen.value.fromArray( grid.pen );
		U.gridColor.value = grid.color; U.gridLevel.value = grid.level;
		M.finishMode.value = d.finish;
		M.ambientLevel.value = d.ambient / 100;
		M.monitorEdges.value = Mon.edges;
		M.studioLight.value = d.studioLight;
		U.sendEdges.value = P.edges;
		U.edgeLook.value = d.look; U.glowPower.value = d.bloom / 100; U.edgeOpacity.value = ( d.edges ?? 100 ) / 100;
		U.twinStyle.value = 1 + d.send;
		this.assembly.visible = d.hardware;
		U.roomFit.value = state.media.layout === 2; U.flatMedia.value = state.media.layout === 1;
		U.panBasis.value.setFromMatrix4( new T.Matrix4().makeRotationFromEuler( new T.Euler( - state.media.elevation * Math.PI / 180, state.media.azimuth * Math.PI / 180, 0, 'XYZ' ) ) );
		this.positionRig( mount );
		U.spill.value = M.spill.value = state.rearSpill;
		this.sync( U, state.correction ); this.sync( M, mount );
		this.viewer.value.set( state.audience.lateral, state.audience.level, - state.audience.forward );
		this.cube.position.copy( this.viewer.value );
		const source = SOURCES.indexOf( state.source );
		U.source.value = source;
		U.staged.value = state.source === 'scene' && state.scene.wallStage;
		U.architecture.value = P.twin; U.content.value = P.content; U.guides.value = P.grid;
		M.architecture.value = false; M.guides.value = Mon.grid; M.content.value = Mon.content; M.projectedTwin.value = Mon.twin;
		M.plain.value = d.plain; M.showLED.value = d.led;
		M.preview.value = state.monitor.preview;
		U.samples.value = state.monitor.samples === 4 ? 4 : 1;
		const [ w, h ] = rasterSize( state );
		if ( this.rt.width !== w ) {

			U.resolution.value.set( w, h );
			this.rt.setSize( w, h ); this.setupRT.setSize( w, h );

		}
		U.wallMode.value = state.walls.mode;
		U.wrapShift.value = state.walls.shift / 360;
		state.walls.boxes.forEach( ( b, j ) => U.boxes.value[ j ].set( ...b ) );
		this.refreshPins();
		if ( state.source === 'unstill' && ( ! this.actors || previous?.unstill.seed !== state.unstill.seed || previous?.unstill.cast !== state.unstill.cast ) ) this.remix();
		return this;

	}

	sync( u, s ) {

		const v = rigValues( s );
		u.curve.value.fromArray( v.curve );
		u.origin.value.fromArray( v.origin );
		u.center.value.fromArray( v.center );
		u.halfFov.value = v.halfFov;
		u.diameter.value = v.diameter; u.law.value = v.law;
		u.basis.value.fromArray( v.basis );

	}

	refreshPins() {

		const { U, state } = this;
		const result = this.calibration = calibrate( state, this.room, gridValues( state.grid, this.room ), this.rt.height );
		U.falloff.value = falloffFor( state.calibration.reach );
		U.pinCount.value = result.weights.length;
		result.weights.forEach( ( v, i ) => U.pins.value[ i ].set( ...state.calibration.anchors[ i ].q, ...v ) );
		U.targetPin.value.set( - 1, - 1 );
		if ( this.editing ) {

			const selected = result.points.find( r => r.p.every( ( x, i ) => Math.abs( x - ( state.calibration.selected?.[ i ] ?? NaN ) ) < 1e-5 ) ) || result.points[ 0 ];
			result.selected = selected?.p ?? null;
			if ( selected ) U.targetPin.value.set( ...selected.q );

		}
		return result;

	}

	// --- Content ---------------------------------------------------------------

	async remix() {

		const { unstill } = this.state;
		if ( ! hasClips() ) {

			this.loadingClips ??= fetch( this.asset( 'steps.json' ) ).then( r => r.json() ).then( setClips );
			await this.loadingClips;

		}
		this.actors = cast( 2 * this.W, this.D, this.H, unstill.cast, unstill.seed );
		this.scoreTime = 0;

	}

	// Open an image or movie for the media source. source is a URL or File.
	async loadMedia( source ) {

		const { THREE: T, U } = this;
		const url = typeof source === 'string' ? source : URL.createObjectURL( source );
		const name = typeof source === 'string' ? decodeURIComponent( source.split( /[?#]/ )[ 0 ].split( '/' ).pop() ) : source.name;
		const isMovie = typeof source === 'string' ? /\.(mp4|m4v|mov|webm)$/i.test( name ) : source.type.startsWith( 'video' ) || /\.(mp4|m4v|mov|webm)$/i.test( name );
		let texture, video = null;
		if ( isMovie ) {

			video = document.createElement( 'video' );
			video.loop = true; video.muted = true; video.playsInline = true; video.crossOrigin = 'anonymous';
			await new Promise( ( res, rej ) => { video.onloadeddata = res; video.onerror = () => rej( new Error( 'Unsupported movie' ) ); video.src = url; } );
			texture = new T.VideoTexture( video );

		} else texture = await new T.TextureLoader().loadAsync( url );
		texture.colorSpace = T.SRGBColorSpace; texture.wrapS = T.RepeatWrapping;
		this.releaseMedia();
		const ratio = video ? video.videoWidth / video.videoHeight : texture.image.width / texture.image.height;
		this.media = { texture, video, ratio, url, name, blob: url.startsWith( 'blob:' ) };
		U.pano.value = texture; U.isMovie.value = !! video; U.mediaRatio.value = ratio;
		this.playMedia();
		return this.media;

	}

	releaseMedia() {

		const m = this.media;
		if ( ! m ) return;
		m.video?.pause(); m.texture.dispose();
		if ( m.blob ) URL.revokeObjectURL( m.url );
		this.media = null; this.U.pano.value = null; this.U.isMovie.value = false;

	}

	playMedia() {

		const video = this.media?.video;
		if ( ! video ) return;
		if ( this.paused || this.state?.source !== 'media' && this.state?.walls.mode !== 1 ) video.pause();
		else video.play().catch( () => this.notify( 'Press Play to start the movie' ) );

	}

	async loadWall( i, source ) {

		const { THREE: T, U } = this;
		const url = typeof source === 'string' ? source : URL.createObjectURL( source );
		const name = typeof source === 'string' ? decodeURIComponent( source.split( /[?#]/ )[ 0 ].split( '/' ).pop() ) : source.name;
		const isMovie = typeof source === 'string' ? /\.(mp4|m4v|mov|webm)$/i.test( name ) : source.type.startsWith( 'video' );
		let tex, video, ratio;
		if ( isMovie ) {

			video = document.createElement( 'video' ); video.muted = video.loop = video.playsInline = true; video.crossOrigin = 'anonymous';
			await new Promise( ( ok, bad ) => { video.onloadeddata = ok; video.onerror = bad; video.src = url; } );
			tex = new T.VideoTexture( video ); ratio = video.videoWidth / video.videoHeight;

		} else { tex = await new T.TextureLoader().loadAsync( url ); ratio = tex.image.width / tex.image.height; }
		tex.colorSpace = T.SRGBColorSpace;
		this.releaseWall( i );
		this.films[ i ] = { url, tex, video, ratio, name, blob: url.startsWith( 'blob:' ) };
		U[ 'film' + i ].value = tex;
		if ( video && ! this.paused ) video.play().catch( () => {} );
		return this.films[ i ];

	}

	releaseWall( i ) {

		const f = this.films[ i ];
		if ( f ) { f.video?.pause(); f.tex.dispose(); if ( f.blob ) URL.revokeObjectURL( f.url ); }
		this.films[ i ] = null; this.U[ 'film' + i ].value = null;

	}

	setPaused( paused ) {

		this.paused = paused;
		this.playMedia();
		for ( const f of this.films ) if ( f?.video ) paused || this.state?.walls.mode !== 2 ? f.video.pause() : f.video.play().catch( () => {} );

	}

	// Advance content time. dt in seconds.
	advance( dt ) {

		if ( this.paused ) return;
		this.elapsed += dt;
		if ( this.state?.source === 'unstill' ) this.scoreTime += dt * this.state.unstill.tempo;

	}

	// Does the feed change over time?
	get animating() {

		const s = this.state;
		if ( ! s || this.paused ) return false;
		return s.source === 'flow' || s.source === 'unstill' || s.source === 'scene' || s.source === 'media' && !! this.media?.video ||
			s.walls.mode === 2 && this.films.some( f => f?.video );

	}

	// Hide these objects (helpers the add-on put in the scene) from the content.
	renderContent( draw ) {

		const hidden = [];
		for ( const o of [ ...this.excluded, ...this.bodies() ] ) if ( o.visible ) { o.visible = false; hidden.push( o ); }
		try { draw(); } finally { for ( const o of hidden ) o.visible = true; }

	}

	// Objects marked userData.physical stand in the room, like visitors: the
	// twin draws them as solid things and the projector never sees them.
	bodies() {

		const list = [];
		this.content?.traverse( o => { if ( o.userData?.physical ) list.push( o ); } );
		return list;

	}

	renderBodies( camera ) {

		const content = this.content, bodies = this.bodies();
		if ( ! bodies.length ) return;
		const keep = new Set();
		for ( const b of bodies ) { b.traverse( o => keep.add( o ) ); b.traverseAncestors( o => keep.add( o ) ); }
		const hidden = [];
		content.traverse( o => { if ( ! keep.has( o ) && o.visible && ( o.isMesh || o.isLine || o.isPoints || o.isSprite ) ) { o.visible = false; hidden.push( o ); } } );
		const { background } = content, autoClear = this.renderer.autoClear;
		content.background = null; this.renderer.autoClear = false;
		try { this.renderer.render( content, camera ); } finally {

			content.background = background; this.renderer.autoClear = autoClear;
			for ( const o of hidden ) o.visible = true;

		}

	}

	// --- Rendering (the Studio's makeFeed and draw) ---------------------------

	makeFeed( { monitor = true } = {} ) {

		const { renderer, U, M, state } = this;
		const { projector: P, monitor: Mon } = state.layers;
		U.film0.value = this.films[ 0 ]?.tex ?? null;
		if ( state.source === 'unstill' && U.wallMode.value === 0 && this.actors ) {

			this.dance.render( this.actors, this.scoreTime, state.unstill.trail );
			renderer.setClearColor( 0, 0 ); renderer.setRenderTarget( this.stageTarget );
			renderer.render( this.dance.scene, this.dance.camera );
			U.film0.value = this.stageTarget.texture;

		}
		if ( state.source === 'scene' && U.wallMode.value === 0 && this.content ) {

			renderer.setClearColor( 0, 0 );
			const content = this.content;
			this.renderContent( () => {

				if ( U.staged.value ) {

					renderer.setRenderTarget( this.objectTarget ); renderer.clear(); renderer.render( content, this.front );
					U.film0.value = this.objectTarget.texture;

				} else this.cube.update( renderer, content );

			} );

		}
		if ( this.media?.video && ! this.paused && this.media.video.readyState >= 2 ) U.pano.value.needsUpdate = true;
		if ( U.wallMode.value === 2 && ! this.paused ) for ( const f of this.films ) if ( f?.video ) f.tex.needsUpdate = true;
		this.quad.material = this.project; U.clock.value = this.elapsed;
		renderer.setRenderTarget( this.rt ); renderer.render( this.quadScene, this.quadCam );
		if ( monitor ) {

			const differs = P.edges || P.twin || P.content !== Mon.content || P.grid !== Mon.grid;
			M.feed.value = differs ? this.setupRT.texture : this.rt.texture;
			U.sendEdges.value = false; U.architecture.value = false; U.content.value = Mon.content; U.guides.value = Mon.grid;
			if ( differs && ! state.display.plain && M.preview.value === 0 ) { renderer.setRenderTarget( this.setupRT ); renderer.render( this.quadScene, this.quadCam ); }
			if ( state.display.led ) { U.led.value = true; renderer.setRenderTarget( this.rear ); renderer.render( this.quadScene, this.quadCam ); U.led.value = false; }
			U.sendEdges.value = P.edges; U.architecture.value = P.twin; U.content.value = P.content; U.guides.value = P.grid;

		}
		renderer.setRenderTarget( null );

	}

	// Size the drawing buffer in device pixels.
	ensureSize( width, height ) {

		const size = this.renderer.getSize( new this.THREE.Vector2() );
		if ( size.x !== width || size.y !== height ) this.renderer.setSize( width, height, false );

	}

	// Draw the finished feed into the bottom-left w × h of the canvas and
	// return the canvas rectangle in drawImage coordinates.
	drawFeed( w = this.rt.width, h = this.rt.height ) {

		const { renderer } = this;
		this.quad.material = this.copy;
		renderer.setScissorTest( false );
		renderer.setViewport( 0, 0, w, h );
		renderer.render( this.quadScene, this.quadCam );
		return [ 0, this.canvas.height - h, w, h ];

	}

	// One editor frame: the feed, copies into each sink (2D canvases), then
	// the monitor view in the bottom-left view.w × view.h pixels.
	frame( { view = null, sinks = [], monitor = true } = {} ) {

		const { renderer, rt } = this;
		const full = sinks.some( s => s.full !== false );
		const fw = full ? rt.width : 640, fh = full ? rt.height : 360;
		this.ensureSize( Math.max( fw, view?.width ?? 0 ), Math.max( fh, view?.height ?? 0 ) );
		renderer.setScissorTest( false );
		this.makeFeed( { monitor } );
		renderer.setClearColor( 0 ); renderer.clear();
		if ( sinks.length ) {

			const rect = this.drawFeed( fw, fh );
			for ( const sink of sinks ) sink.draw( this.canvas, ...rect );

		}
		if ( view ) {

			const cam = this.camera;
			if ( cam.aspect !== view.width / view.height ) { cam.aspect = view.width / view.height; cam.updateProjectionMatrix(); }
			renderer.setViewport( 0, 0, view.width, view.height );
			renderer.setClearColor( 0x101215 ); renderer.clear();
			renderer.render( this.scene, cam );
			if ( this.state?.source === 'scene' ) this.renderBodies( cam );

		}

	}

	// The feed alone, letterboxed into a width × height canvas: runtime output.
	present( width, height ) {

		const { renderer } = this;
		this.ensureSize( width, height );
		this.makeFeed( { monitor: false } );
		renderer.setClearColor( 0 ); renderer.clear();
		const w = Math.min( width, height * 16 / 9 ), h = w * 9 / 16;
		this.quad.material = this.copy;
		renderer.setViewport( ( width - w ) / 2, ( height - h ) / 2, w, h );
		renderer.render( this.quadScene, this.quadCam );

	}

	// --- Views -----------------------------------------------------------------

	// The Studio's camera presets: orbit, inside (audience), under (ceiling), back (rear).
	setView( id, controls ) {

		const { camera: cam, THREE: T } = this;
		const { H, D } = this;
		controls.enabled = true; controls.reset();
		controls.enablePan = id !== 'inside'; controls.enableZoom = id !== 'inside';
		cam.fov = id === 'inside' ? 77 : 24;
		if ( id === 'inside' ) {

			const v = this.viewer.value;
			controls.target.copy( v ).add( new T.Vector3( 0, 0, - 0.001 ) ); cam.position.copy( v );
			controls.rotateSpeed = - 0.45;

		} else {

			controls.rotateSpeed = 0.64; controls.target.set( 0, H / 2, - D / 2 );
			cam.position.copy( controls.target ).add( new T.Vector3( id === 'back' ? - 0.53 : 0.61, id === 'under' ? - 0.75 : 0.52, id === 'back' ? - 0.85 : 0.85 )
				.normalize().multiplyScalar( 18.5 / Math.min( 1, cam.aspect / 1.57 ) ) );

		}
		controls.update(); cam.updateProjectionMatrix();

	}

	// --- Exports ---------------------------------------------------------------

	toBlob( canvas, type = 'image/png' ) {

		return new Promise( ( resolve, reject ) => canvas.toBlob( b => b ? resolve( b ) : reject( new Error( 'Could not encode PNG' ) ), type ) );

	}

	// The warped projector layers at the selected raster.
	async projectorPNG() {

		const { renderer, rt } = this;
		this.makeFeed( { monitor: false } );
		const w = rt.width, h = rt.height, bytes = new Uint8Array( w * h * 4 );
		renderer.readRenderTargetPixels( rt, 0, 0, w, h, bytes );
		const canvas = document.createElement( 'canvas' ); canvas.width = w; canvas.height = h;
		const ctx = canvas.getContext( '2d' ), img = ctx.createImageData( w, h );
		for ( let y = 0; y < h; y ++ ) for ( let x = 0; x < w * 4; x ++ ) img.data[ ( h - 1 - y ) * w * 4 + x ] = gamma[ bytes[ y * w * 4 + x ] ];
		ctx.putImageData( img, 0, 0 );
		return this.toBlob( canvas );

	}

	// The monitor view without the interface, width 1920 or 3840.
	async scenePNG( width ) {

		const { renderer, THREE: T, camera: cam } = this;
		const w = width, h = Math.round( w / cam.aspect );
		if ( h > renderer.capabilities.maxTextureSize || w * h > 33554432 ) throw new Error( 'Choose a smaller width or widen the view' );
		const target = new T.WebGLRenderTarget( w, h, { samples: Math.min( 4, renderer.capabilities.maxSamples ), colorSpace: T.SRGBColorSpace } );
		try {

			renderer.setScissorTest( false ); this.makeFeed();
			renderer.setRenderTarget( target ); renderer.setClearColor( 0x101215 ); renderer.render( this.scene, cam );
			const bytes = new Uint8Array( w * h * 4 );
			renderer.readRenderTargetPixels( target, 0, 0, w, h, bytes );
			const c = document.createElement( 'canvas' ); c.width = w; c.height = h;
			const g = c.getContext( '2d' ), frame = g.createImageData( w, h );
			for ( let y = 0; y < h; y ++ ) frame.data.set( bytes.subarray( y * w * 4, ( y + 1 ) * w * 4 ), ( h - 1 - y ) * w * 4 );
			g.putImageData( frame, 0, 0 );
			return await this.toBlob( c );

		} finally { renderer.setRenderTarget( null ); target.dispose(); }

	}

	// A float EXR: RGB = room XYZ in metres, A = validity, row zero at the top.
	async xyzEXR() {

		const { renderer, THREE: T, rt, U } = this;
		if ( ! renderer.extensions.has( 'EXT_color_buffer_float' ) ) throw new Error( 'Float render targets unavailable on this device' );
		const target = new T.WebGLRenderTarget( rt.width, rt.height, { type: T.FloatType, depthBuffer: false } );
		try {

			U.xyz.value = true; this.quad.material = this.project;
			renderer.setRenderTarget( target ); renderer.render( this.quadScene, this.quadCam );
			U.xyz.value = false; renderer.setRenderTarget( null );
			const bytes = await new this.EXRExporter().parse( renderer, target, { type: T.FloatType, compression: 3 } );
			return new Blob( [ bytes ] );

		} finally { U.xyz.value = false; renderer.setRenderTarget( null ); target.dispose(); }

	}

	// --- Pixel density probe (the Studio's measure()) --------------------------

	// ndc: pointer in normalised device coordinates of the monitor view, or a
	// pinned intersection. Returns { text, hit }.
	measure( ndc, pinned = null ) {

		const { THREE: T, M, U, rt, camera: cam } = this;
		const V = T.Vector3;
		cam.updateMatrixWorld();
		let h = pinned;
		if ( ! h ) {

			this.probeRay.setFromCamera( new T.Vector2( ...ndc ), cam );
			h = this.probeRay.intersectObjects( this.meshes, false )[ 0 ];

		}
		if ( ! h ) return { text: 'Hover over a surface', hit: null };
		const inv = M.basis.value.clone().transpose(), f = M.halfFov.value;
		const mount = this.state.linked ? this.state.correction : this.state.mount;
		const uv = p => {

			const d = p.clone().sub( M.origin.value ).normalize().applyMatrix3( inv );
			const l = Math.hypot( d.x, d.y ), a = Math.atan2( l, - d.z );
			return new T.Vector2( d.x, d.y ).multiplyScalar( radial( a, f, mount ) * rt.height * M.diameter.value * 0.5 / Math.max( l, 1e-9 ) ).add( M.center.value.clone().multiply( U.resolution.value ) );

		};
		const p = h.point, q = uv( p ), name = h.object.name.split( /[_ |]/ )[ 0 ];
		const n = h.face.normal.clone().transformDirection( h.object.matrixWorld );
		const slope = axis => uv( p.clone().addScaledVector( axis, 0.002 ) ).sub( uv( p.clone().addScaledVector( axis, - 0.002 ) ) );
		const a = slope( Math.abs( n.x ) > 0.5 ? new V( 0, 0, 1 ) : new V( 1, 0, 0 ) ), b = slope( Math.abs( n.y ) > 0.5 ? new V( 0, 0, 1 ) : new V( 0, 1, 0 ) );
		const mx = Math.sqrt( ( a.lengthSq() + b.lengthSq() + Math.hypot( a.lengthSq() - b.lengthSq(), 2 * a.dot( b ) ) ) / 2 );
		const mm = 4 * mx / Math.max( 1e-14, Math.abs( a.cross( b ) ) );
		const covered = q.x >= 0 && q.y >= 0 && q.x < rt.width && q.y < rt.height &&
			q.distanceTo( M.center.value.clone().multiply( U.resolution.value ) ) <= rt.height * M.diameter.value / 2 && ( ! name.startsWith( 'Rear' ) || M.spill.value );
		return { text: name + ' · ' + ( covered ? ( 4 / mx ).toFixed( 1 ) + ' × ' + mm.toFixed( 1 ) + ' mm' : 'outside footprint' ), hit: h };

	}

	dispose() {

		this.releaseMedia();
		for ( let i = 0; i < 4; i ++ ) this.releaseWall( i );
		for ( const t of [ this.rt, this.setupRT, this.rear, this.stageTarget, this.objectTarget, this.cube?.renderTarget ] ) t?.dispose();
		this.scene?.traverse( o => {

			o.geometry?.dispose();
			for ( const m of [ o.material ].flat() ) if ( m ) { for ( const v of Object.values( m.uniforms ?? {} ) ) if ( v.value?.isTexture && v.value !== this.rt.texture ) v.value.dispose(); m.dispose(); }

		} );
		this.project?.dispose(); this.copy?.dispose(); this.quad?.geometry.dispose();
		this.renderer?.dispose();
		this.renderer?.forceContextLoss?.();

	}

}
