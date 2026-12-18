// Strings in the Air: plucked strings stretched through the room.
//
// A threeditor add-on for the parietart demo. Every object with
// userData.string = { a: [x, y, z], b: [x, y, z], midi } becomes a string.
// In Play mode it sounds (Karplus–Strong in Web Audio), vibrates, glows, and
// sends out rings like sound waves. Keys A–K (or 1–8) pluck the strings
// from low to high. On a phone, hold anywhere: a circle of strings opens
// under your finger, and sliding around it strums. A tap plucks the next
// note. When nobody plays, a ghost player improvises. With Performers on,
// visitors walk the room and two of them hold a string that a third plays.
//
// Hand tracking and the full instrument are in Strings in the Air:
// https://languel.github.io/threejslessons/airstrings.html

const KEYS = [ 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK' ];
const DIGITS = [ 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8' ];
const SEGMENTS = 64;

export default {
	id: 'parietart.strings',
	name: 'Strings in the Air',
	version: '0.1.0',
	description: 'Plucked strings stretched through the room: Karplus–Strong sound, vibration and sound-wave rings in Play mode. Keys A–K pluck.',
	options: {
		ghost: { type: 'boolean', default: true, label: 'Ghost player' },
		volume: { type: 'number', default: 0.8, min: 0, max: 1, step: 0.05, label: 'Volume' },
		sustain: { type: 'number', default: 3.5, min: 0.5, max: 8, step: 0.1, label: 'Sustain (s)' },
		performers: { type: 'boolean', default: false, label: 'Performers' },
		motion: { type: 'string', default: '', label: 'Motion data URL' }
	},

	runtime( { scene, THREE, options } ) {

		const strings = [];
		scene.traverse( object => {

			const spec = object.userData?.string;
			if ( object.isMesh && spec?.a && spec?.b ) strings.push( makeString( THREE, object, spec ) );

		} );
		if ( ! strings.length ) return;
		strings.sort( ( x, y ) => x.midi - y.midi );

		// Sound-wave rings, reused.
		const rings = Array.from( { length: 48 }, () => {

			const mesh = new THREE.Mesh( new THREE.RingGeometry( 0.94, 1, 96 ), new THREE.MeshBasicMaterial( {
				transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
			} ) );
			mesh.name = 'Sound wave';
			mesh.visible = false;
			mesh.userData.age = Infinity;
			scene.add( mesh );
			return mesh;

		} );
		let nextRing = 0;
		const Z = new THREE.Vector3( 0, 0, 1 );

		// --- Sound ---------------------------------------------------------------

		let ac = null, master = null, wet = null;
		const audio = () => {

			if ( ac ) return ac;
			const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
			if ( ! Context ) return null;
			ac = new Context( { latencyHint: 'interactive' } );
			const limiter = ac.createDynamicsCompressor();
			limiter.threshold.value = - 10; limiter.ratio.value = 8;
			master = ac.createGain();
			master.gain.value = options.volume;
			const reverb = ac.createConvolver();
			reverb.buffer = room( ac, 2.6 );
			wet = ac.createGain();
			wet.gain.value = 0.35;
			master.connect( limiter );
			wet.connect( reverb ).connect( limiter );
			limiter.connect( ac.destination );
			return ac;

		};
		const unlock = () => { audio()?.resume?.(); };

		function sound( s, position, velocity ) {

			const ctx = audio();
			if ( ! ctx || ctx.state !== 'running' ) return;
			const frequency = 440 * 2 ** ( ( s.midi - 69 ) / 12 );
			const source = ctx.createBufferSource();
			source.buffer = karplusStrong( ctx, frequency, position, options.sustain );
			const gain = ctx.createGain();
			gain.gain.value = 0.5 * velocity;
			const pan = ctx.createStereoPanner?.();
			if ( pan ) { pan.pan.value = s.pan; source.connect( gain ).connect( pan ); pan.connect( master ); pan.connect( wet ); } else { source.connect( gain ).connect( master ); gain.connect( wet ); }
			source.start();

		}

		// --- Plucking -------------------------------------------------------------

		let clock = 0, lastPlayer = - Infinity, ghostAt = 1.5, walk = 0;
		function pluck( index, options ) {

			pluckString( strings[ ( index % strings.length + strings.length ) % strings.length ], options );

		}
		function pluckString( s, { velocity = 0.9, position = 0.25 + Math.random() * 0.5, human = true } = {} ) {

			if ( human ) lastPlayer = clock;
			s.energy = Math.min( 1.4, s.energy * 0.4 + velocity );
			s.position = position;
			s.phase = 0;
			sound( s, position, velocity );
			wave( s, velocity );
			s.nextWave = 0.2;
			flash( s );

		}

		// A ring leaves the string where it was plucked, like a sound wave.
		function wave( s, strength ) {

			const ring = rings[ nextRing++ % rings.length ];
			ring.position.copy( s.a ).lerp( s.b, s.position );
			ring.quaternion.setFromUnitVectors( Z, s.direction );
			ring.material.color.copy( s.color );
			ring.userData.age = 0;
			ring.userData.strength = strength;
			ring.visible = true;

		}

		const onKey = event => {

			if ( event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.target?.closest?.( 'input,textarea,select' ) ) return;
			const index = Math.max( KEYS.indexOf( event.code ), DIGITS.indexOf( event.code ) );
			unlock();
			if ( index < 0 || index >= strings.length ) return;
			pluck( index, { velocity: event.shiftKey ? 1.2 : 0.9 } );

		};
		addEventListener( 'keydown', onKey );
		addEventListener( 'pointerdown', unlock );

		// --- Hold anywhere: a circle of strings under your finger --------------

		const pad = touchPad( strings, {
			pluck: ( i, velocity ) => { unlock(); pluck( i, { velocity } ); },
			tap: () => { unlock(); walk = ( walk + 1 + Math.floor( Math.random() * 2 ) ) % strings.length; pluck( walk, { velocity: 0.8 } ); }
		} );
		const flash = s => pad.flash( strings.indexOf( s ) );

		// Visitors in the room, and a string made and played by bodies.
		const troupe = options.performers ? performers( THREE, scene, { makeString, pluck: pluckString, motion: motionURL( options.motion ) } ) : null;

		// The ghost player walks a pentatonic line and sometimes adds a fifth.
		function ghost() {

			walk += [ - 2, - 1, 1, 1, 2, 3 ][ Math.floor( Math.random() * 6 ) ];
			walk = Math.max( 0, Math.min( strings.length - 1, walk ) );
			pluck( walk, { velocity: 0.45 + Math.random() * 0.4, human: false } );
			if ( Math.random() < 0.18 ) pluck( walk + 3, { velocity: 0.35, human: false } );
			ghostAt = clock + 0.35 + Math.random() * ( Math.random() < 0.2 ? 1.6 : 0.7 );

		}

		// --- Each frame -----------------------------------------------------------

		return {
			start() { unlock(); },
			update( _engine, _time, delta ) {

				const dt = Math.min( delta, 0.1 );
				clock += dt;
				if ( master ) master.gain.value = options.volume;
				if ( options.ghost && clock - lastPlayer > 6 && clock >= ghostAt ) ghost();
				troupe?.update( dt );
				for ( const s of troupe ? [ ...strings, ...troupe.strings ] : strings ) {

					s.step( dt );
					// Keep sounding, keep radiating: weaker rings while the string rings.
					if ( s.energy > 0.15 && ( s.nextWave -= dt ) <= 0 ) { wave( s, s.energy * 0.55 ); s.nextWave = 0.28; }

				}
				for ( const ring of rings ) {

					if ( ! ring.visible ) continue;
					const age = ring.userData.age += dt;
					const life = 2.6;
					if ( age > life ) { ring.visible = false; continue; }
					const r = 0.06 + age * 1.9;
					ring.scale.setScalar( r );
					ring.material.opacity = 0.9 * ring.userData.strength * ( 1 - age / life ) ** 2;

				}

			},
			dispose() {

				removeEventListener( 'keydown', onKey );
				removeEventListener( 'pointerdown', unlock );
				pad.dispose();
				troupe?.dispose();
				for ( const ring of rings ) { ring.removeFromParent(); ring.geometry.dispose(); ring.material.dispose(); }
				for ( const s of strings ) s.restore();
				ac?.close?.();

			}
		};

	}
};

// The circle controller. Press and hold (about a third of a second) anywhere
// that isn't a button: a ring of wedges opens around the finger, one per
// string, low to high clockwise from the top. Slide into a wedge to pluck it;
// faster slides pluck harder. Release to close. A quick tap plucks the next
// note. While the ring is open the view does not turn.
function touchPad( strings, { pluck, tap } ) {

	if ( typeof document === 'undefined' ) return { flash() {}, dispose() {} };
	const HOLD = 320, SLOP = 12, OUTER = 118, INNER = 38;
	const n = strings.length;
	const svgNS = 'http://www.w3.org/2000/svg';

	const root = document.createElement( 'div' );
	root.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:20;pointer-events:none;opacity:0;transition:opacity .12s';
	const svg = document.createElementNS( svgNS, 'svg' );
	svg.setAttribute( 'width', 2 * OUTER + 8 ); svg.setAttribute( 'height', 2 * OUTER + 8 );
	svg.setAttribute( 'viewBox', `${ - OUTER - 4 } ${ - OUTER - 4 } ${ 2 * OUTER + 8 } ${ 2 * OUTER + 8 }` );
	svg.style.cssText = `position:absolute;left:${ - OUTER - 4 }px;top:${ - OUTER - 4 }px;overflow:visible;filter:drop-shadow(0 0 10px rgba(0,0,0,.6))`;
	const wedges = strings.map( ( s, i ) => {

		const a0 = ( i / n ) * 2 * Math.PI - Math.PI / 2 + 0.03, a1 = ( ( i + 1 ) / n ) * 2 * Math.PI - Math.PI / 2 - 0.03;
		const pt = ( r, a ) => `${ ( r * Math.cos( a ) ).toFixed( 1 ) } ${ ( r * Math.sin( a ) ).toFixed( 1 ) }`;
		const path = document.createElementNS( svgNS, 'path' );
		path.setAttribute( 'd', `M${ pt( INNER, a0 ) } L${ pt( OUTER, a0 ) } A${ OUTER } ${ OUTER } 0 0 1 ${ pt( OUTER, a1 ) } L${ pt( INNER, a1 ) } A${ INNER } ${ INNER } 0 0 0 ${ pt( INNER, a0 ) }Z` );
		path.setAttribute( 'fill', '#' + s.color.getHexString() );
		path.setAttribute( 'fill-opacity', '0.38' );
		path.setAttribute( 'stroke', 'rgba(255,255,255,.55)' );
		path.setAttribute( 'stroke-width', '1' );
		path.style.transition = 'fill-opacity .25s';
		svg.append( path );
		return path;

	} );
	const centre = document.createElementNS( svgNS, 'circle' );
	centre.setAttribute( 'r', INNER - 8 ); centre.setAttribute( 'fill', 'rgba(255,255,255,.12)' ); centre.setAttribute( 'stroke', 'rgba(255,255,255,.5)' );
	svg.append( centre );
	root.append( svg );

	const hint = document.createElement( 'div' );
	const coarse = matchMedia?.( '(pointer: coarse)' ).matches;
	hint.textContent = coarse ? 'Hold anywhere to play the strings · tap to pluck · drag to look around' : 'Keys A–K pluck · hold the mouse to open the ring · drag to look around';
	hint.style.cssText = 'position:fixed;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:19;max-width:86vw;text-align:center;padding:8px 14px;border-radius:999px;background:rgba(0,0,0,.55);color:#eee;font:500 13px/1.35 system-ui,sans-serif;pointer-events:none;transition:opacity .6s;backdrop-filter:blur(6px)';
	document.body.append( root, hint );
	const style = document.createElement( 'style' );
	style.textContent = 'body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}';
	document.head.append( style );
	let hintTimer = setTimeout( () => { hint.style.opacity = '0'; }, 14000 );

	let hold = null;
	const close = () => {

		if ( hold?.timer ) clearTimeout( hold.timer );
		root.style.opacity = '0';
		hold = null;

	};
	const open = () => {

		hold.open = true;
		root.style.left = hold.x + 'px'; root.style.top = hold.y + 'px';
		root.style.opacity = '1';
		hint.style.opacity = '0';
		navigator.vibrate?.( 12 );

	};
	const ignore = e => e.target?.closest?.( 'button,a,input,select,textarea,[role="button"]' );

	const down = e => {

		if ( hold || ignore( e ) || ( e.pointerType === 'mouse' && e.button !== 0 ) ) return;
		// Keep the ring on screen.
		const x = Math.min( innerWidth - OUTER - 6, Math.max( OUTER + 6, e.clientX ) ), y = Math.min( innerHeight - OUTER - 6, Math.max( OUTER + 6, e.clientY ) );
		hold = { id: e.pointerId, x, y, sx: e.clientX, sy: e.clientY, t: performance.now(), open: false, moved: false, last: - 1, lt: performance.now(), la: 0 };
		hold.timer = setTimeout( () => { if ( hold && ! hold.moved ) open(); }, HOLD );

	};
	const move = e => {

		if ( ! hold || e.pointerId !== hold.id ) return;
		if ( ! hold.open ) {

			if ( Math.hypot( e.clientX - hold.sx, e.clientY - hold.sy ) > SLOP ) { hold.moved = true; clearTimeout( hold.timer ); }
			return;

		}
		// The ring is open: this finger plays, the view stays still.
		e.stopImmediatePropagation(); e.preventDefault();
		const dx = e.clientX - hold.x, dy = e.clientY - hold.y, r = Math.hypot( dx, dy );
		if ( r < INNER * 0.7 ) { hold.last = - 1; return; }
		const angle = ( Math.atan2( dy, dx ) + Math.PI / 2 + 2 * Math.PI ) % ( 2 * Math.PI );
		const i = Math.min( n - 1, Math.floor( angle / ( 2 * Math.PI ) * n ) );
		if ( i === hold.last ) return;
		const now = performance.now();
		const speed = Math.abs( angle - hold.la ) / Math.max( 0.016, ( now - hold.lt ) / 1000 );
		pluck( i, Math.max( 0.45, Math.min( 1.25, 0.5 + speed * 0.08 ) ) );
		hold.last = i; hold.lt = now; hold.la = angle;

	};
	const up = e => {

		if ( ! hold || e.pointerId !== hold.id ) return;
		const quick = ! hold.open && ! hold.moved && performance.now() - hold.t < HOLD;
		close();
		if ( quick ) { tap(); hint.style.opacity = '0'; }

	};
	const menu = e => { if ( hold ) e.preventDefault(); };
	addEventListener( 'pointerdown', down, true );
	addEventListener( 'pointermove', move, true );
	addEventListener( 'pointerup', up, true );
	addEventListener( 'pointercancel', up, true );
	addEventListener( 'contextmenu', menu, true );

	return {
		flash( i ) {

			const w = wedges[ i ];
			if ( ! w ) return;
			w.style.transition = 'none'; w.setAttribute( 'fill-opacity', '0.95' );
			requestAnimationFrame( () => { w.style.transition = 'fill-opacity .35s'; w.setAttribute( 'fill-opacity', '0.38' ); } );

		},
		dispose() {

			clearTimeout( hintTimer ); close();
			removeEventListener( 'pointerdown', down, true );
			removeEventListener( 'pointermove', move, true );
			removeEventListener( 'pointerup', up, true );
			removeEventListener( 'pointercancel', up, true );
			removeEventListener( 'contextmenu', menu, true );
			root.remove(); hint.remove(); style.remove();

		}
	};

}

// --- Performers ---------------------------------------------------------------
//
// Figures from Unstill's motion library (Quaternius and Gonzalo Furnier's
// Universal Animation Library, CC0) walk the room as visitors. They are
// marked userData.physical, so the ARC F9 twin draws them as bodies and the
// projector never sees them. Every 30 seconds two of them meet, hold out
// a hand and a string of light appears between them; a third dances
// behind it and plucks it whenever a hand passes through.

const BONES = [ [ 0, 1, 0.12 ], [ 1, 2, 0.07 ], [ 4, 7, 0.07 ], [ 10, 14, 0.09 ], [ 10, 4, 0.085 ], [ 14, 7, 0.085 ],
	[ 4, 5, 0.045 ], [ 5, 6, 0.038 ], [ 7, 8, 0.045 ], [ 8, 9, 0.038 ], [ 10, 11, 0.065 ], [ 11, 12, 0.05 ], [ 12, 13, 0.04 ],
	[ 14, 15, 0.065 ], [ 15, 16, 0.05 ], [ 16, 17, 0.04 ] ];
const LOOP = 30;

function motionURL( given ) {

	if ( given ) return given;
	const here = import.meta.url;
	return /^https?:/.test( here ) ? new URL( '../../addons/arcf9/assets/steps.json', here ).href : 'https://languel.github.io/parietart/addons/arcf9/assets/steps.json';

}

function performers( THREE, scene, { makeString, pluck, motion } ) {

	const group = new THREE.Group();
	group.name = 'Performers';
	group.userData.physical = true;
	group.add( new THREE.HemisphereLight( 0xfff4e8, 0x2a2d36, 2.2 ) );
	const key = new THREE.DirectionalLight( 0xffffff, 1.4 );
	key.position.set( 1, 3, 2 );
	group.add( key );
	scene.add( group );

	// The string they hold is light, so it lives in the scene, not in the group.
	const material = new THREE.MeshBasicMaterial( { color: 0xffe2a8, transparent: true, opacity: 0 } );
	const held = new THREE.Mesh( new THREE.BufferGeometry(), material );
	held.name = 'Held string';
	scene.add( held );
	const string = makeString( THREE, held, { a: [ - 1, 1.2, - 5 ], b: [ 1, 1.2, - 5 ], midi: 57, radius: 0.028 } );
	const strings = [ string ];

	let clips = null, time = 0;
	fetch( motion ).then( r => r.json() ).then( json => { clips = json; } ).catch( error => console.warn( 'Strings in the Air: no motion data', error.message ) );

	// Who goes where, in seconds of the loop: [ time, x, z, clip, facing ].
	// facing (radians) applies while standing; walking faces the way it goes.
	const R = Math.PI / 2;
	const cast = [
		{ color: 0xd8d0c2, scale: 1.05, track: [ [ 0, - 3.4, - 1.4, 'Walk_Loop' ], [ 4.6, - 1.9, - 5.35, 'Idle_Talking_Loop', R ], [ 6, - 1.9, - 5.35, 'Spell_Simple_Idle_Loop', R ], [ 24, - 1.9, - 5.35, 'Idle_Talking_Loop', R ], [ 25.5, - 1.9, - 5.35, 'Walk_Loop' ], [ 30, - 3.4, - 1.4, 'Walk_Loop' ] ] },
		{ color: 0xb8c6d4, scale: 1.0, track: [ [ 0, 3.4, - 1.0, 'Walk_Loop' ], [ 4.8, 1.9, - 5.35, 'Idle_Talking_Loop', - R ], [ 6, 1.9, - 5.35, 'Spell_Simple_Idle_Loop', - R ], [ 24, 1.9, - 5.35, 'Idle_Talking_Loop', - R ], [ 25.5, 1.9, - 5.35, 'Walk_Loop' ], [ 30, 3.4, - 1.0, 'Walk_Loop' ] ] },
		{ color: 0xffb07a, scale: 1.08, dancer: true, track: [ [ 0, 3.2, - 6.1, 'Idle_Talking_Loop', 0 ], [ 7, 3.2, - 6.1, 'Walk_Loop' ], [ 9.5, 0.6, - 6.0, 'Sprint_Loop', 0 ], [ 22.5, 0.6, - 6.0, 'Walk_Loop' ], [ 26, 3.2, - 6.1, 'Idle_Talking_Loop', 0 ], [ 30, 3.2, - 6.1, 'Idle_Talking_Loop', 0 ] ] },
		{ color: 0x9aa4ae, scale: 0.98, wander: [ [ - 3.4, - 0.6 ], [ - 3.5, - 3.4 ], [ - 2.6, - 6.3 ], [ 0.2, - 6.35 ], [ 3.0, - 6.3 ], [ 3.6, - 3.2 ], [ 3.0, - 0.6 ], [ 0, - 0.55 ] ] }
	].map( spec => ( { ...spec, figure: figure( THREE, spec.color, group ), heading: 0, clip: null, previous: null, blend: 1, phase: Math.random() * 10, joints: Array.from( { length: 18 }, () => new THREE.Vector3() ), scratch: Array.from( { length: 18 }, () => new THREE.Vector3() ) } ) );
	const [ left, right, dancer ] = cast;
	const wanderLength = ( () => { const w = cast[ 3 ].wander; let l = 0; for ( let i = 0; i < w.length; i ++ ) l += Math.hypot( w[ ( i + 1 ) % w.length ][ 0 ] - w[ i ][ 0 ], w[ ( i + 1 ) % w.length ][ 1 ] - w[ i ][ 1 ] ); return l; } )();

	function place( p, t ) {

		if ( p.wander ) {

			// Walk the loop at 0.8 m/s.
			let d = ( t * 0.8 ) % wanderLength;
			const w = p.wander;
			for ( let i = 0; ; i = ( i + 1 ) % w.length ) {

				const [ x0, z0 ] = w[ i ], [ x1, z1 ] = w[ ( i + 1 ) % w.length ], l = Math.hypot( x1 - x0, z1 - z0 );
				if ( d <= l ) return { x: x0 + ( x1 - x0 ) * d / l, z: z0 + ( z1 - z0 ) * d / l, clip: 'Walk_Loop', heading: Math.atan2( x1 - x0, z1 - z0 ) };
				d -= l;

			}

		}
		const k = p.track, u = t % LOOP;
		let i = k.findLastIndex( key => key[ 0 ] <= u );
		const [ t0, x0, z0, clip, facing ] = k[ i ], [ t1, x1, z1 ] = k[ Math.min( i + 1, k.length - 1 ) ];
		const f = t1 > t0 ? Math.min( 1, ( u - t0 ) / ( t1 - t0 ) ) : 0;
		const moving = Math.hypot( x1 - x0, z1 - z0 ) > 0.01 && t1 > t0;
		const out = { x: x0 + ( x1 - x0 ) * f, z: z0 + ( z1 - z0 ) * f, clip, heading: moving ? Math.atan2( x1 - x0, z1 - z0 ) : facing ?? p.heading };
		// The dancer sways along the string and toward it, so the hands cross it in new places.
		if ( p.dancer && clip !== 'Walk_Loop' && u > 9.5 && u < 22.5 ) {

			const v = u - 9.5;
			out.x += 1.1 * Math.sin( v * 0.55 ) - 0.6;
			out.z += 0.12 * Math.sin( v * 1.7 );
			out.clip = [ 'Sprint_Loop', 'Sprint_Loop', 'Spell_Simple_Idle_Loop', 'Sprint_Loop', 'Push_Loop' ][ Math.floor( v / 2.6 ) % 5 ];

		}
		return out;

	}

	function pose( p, t, dt ) {

		const at = place( p, t );
		if ( at.clip !== p.clip ) { p.previous = p.clip; p.clip = at.clip; p.blend = 0; }
		p.blend = Math.min( 1, p.blend + dt / 0.45 );
		let turn = ( ( at.heading - p.heading + Math.PI ) % ( 2 * Math.PI ) + 2 * Math.PI ) % ( 2 * Math.PI ) - Math.PI;
		p.heading += turn * Math.min( 1, dt * 5 );
		p.phase += dt;
		sample( clips[ p.clip ], p.phase, p.joints );
		if ( p.previous && p.blend < 1 ) {

			sample( clips[ p.previous ], p.phase, p.scratch );
			const w = p.blend * p.blend * ( 3 - 2 * p.blend );
			for ( let j = 0; j < 18; j ++ ) p.joints[ j ].lerpVectors( p.scratch[ j ], p.joints[ j ], w );

		}
		const c = Math.cos( p.heading ), s = Math.sin( p.heading );
		let low = Infinity;
		for ( const v of p.joints ) low = Math.min( low, v.y );
		for ( const v of p.joints ) v.set( at.x + ( v.x * c + v.z * s ) * p.scale, ( v.y - low ) * p.scale + 0.01, at.z + ( - v.x * s + v.z * c ) * p.scale );
		p.figure.set( p.joints );

	}

	// The held string: grows from one hand to the other, then fades.
	const lastSide = [ 0, 0 ], lastPluck = [ - 9, - 9 ], hand = new THREE.Vector3(), along = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3();
	let lastAny = 0;
	function play( t ) {

		const u = t % LOOP;
		const grow = Math.min( 1, Math.max( 0, ( u - 6.4 ) / 1.2 ) ), fade = Math.min( 1, Math.max( 0, ( 24.6 - u ) / 0.8 ) );
		const shown = grow * fade;
		material.opacity = Math.min( 1, shown * 1.4 );
		held.visible = shown > 0.01;
		if ( ! held.visible ) return;
		from.copy( left.joints[ 6 ] ); to.copy( right.joints[ 6 ] );
		to.lerpVectors( from, to, grow );
		string.setEnds( from, to );
		// Lower notes for longer strings.
		const length = from.distanceTo( to );
		string.midi = Math.round( 57 + 12 * Math.log2( 2.1 / Math.max( 0.6, length ) ) );
		if ( grow < 1 || fade < 1 ) return;
		// A hand passing through the string plucks it where it crossed.
		along.subVectors( to, from );
		const normal = new THREE.Vector3( - along.z, 0, along.x ).normalize();
		[ 6, 9 ].forEach( ( j, n ) => {

			hand.copy( dancer.joints[ j ] );
			const side = Math.sign( hand.clone().sub( from ).dot( normal ) );
			const k = hand.clone().sub( from ).dot( along ) / along.lengthSq();
			const height = from.y + ( to.y - from.y ) * k;
			if ( lastSide[ n ] && side !== lastSide[ n ] && k > 0.06 && k < 0.94 && Math.abs( hand.y - height ) < 0.35 && t - lastPluck[ n ] > 0.3 ) {

				pluck( string, { velocity: 0.75 + Math.random() * 0.35, position: k, human: false } );
				lastPluck[ n ] = t; lastAny = t;

			}
			lastSide[ n ] = side;

		} );
		// If the dance misses for a while, the nearest hand reaches in.
		if ( u > 10 && u < 22.5 && t - lastAny > 2.4 ) {

			const k = Math.min( 0.9, Math.max( 0.1, dancer.joints[ 6 ].clone().sub( from ).dot( along ) / along.lengthSq() ) );
			pluck( string, { velocity: 0.6, position: k, human: false } );
			lastAny = t;

		}

	}

	return {
		strings,
		update( dt ) {

			if ( ! clips ) return;
			time += dt;
			for ( const p of cast ) pose( p, time, dt );
			play( time );

		},
		dispose() {

			group.removeFromParent();
			group.traverse( o => { o.geometry?.dispose(); o.material?.dispose?.(); } );
			string.restore(); held.removeFromParent(); held.geometry.dispose(); material.dispose();

		}
	};

}

// A clip frame at a time in seconds (30 per second), in place.
function sample( clip, time, out ) {

	const f = ( ( time * 30 ) % clip.length + clip.length ) % clip.length, i = Math.floor( f ), k = f - i;
	const A = clip[ i ], B = clip[ ( i + 1 ) % clip.length ];
	const hx = A[ 0 ] + ( B[ 0 ] - A[ 0 ] ) * k, hz = A[ 2 ] + ( B[ 2 ] - A[ 2 ] ) * k;
	for ( let j = 0; j < 18; j ++ ) out[ j ].set( A[ j * 3 ] + ( B[ j * 3 ] - A[ j * 3 ] ) * k - hx, A[ j * 3 + 1 ] + ( B[ j * 3 + 1 ] - A[ j * 3 + 1 ] ) * k, A[ j * 3 + 2 ] + ( B[ j * 3 + 2 ] - A[ j * 3 + 2 ] ) * k - hz );

}

// A body of rounded limbs.
function figure( THREE, color, parent ) {

	const group = new THREE.Group();
	group.name = 'Visitor';
	parent.add( group );
	const material = new THREE.MeshStandardMaterial( { color, roughness: 0.8 } );
	const limb = new THREE.CylinderGeometry( 1, 1, 1, 12 ), ball = new THREE.SphereGeometry( 1, 18, 12 );
	const limbs = BONES.map( ( [ i, j, r ] ) => { const m = new THREE.Mesh( limb, material ); group.add( m ); return { i, j, r, m }; } );
	const balls = [ [ 3, 0.105 ], [ 6, 0.045 ], [ 9, 0.045 ], [ 5, 0.045 ], [ 8, 0.045 ], [ 11, 0.06 ], [ 15, 0.06 ], [ 12, 0.05 ], [ 16, 0.05 ], [ 4, 0.075 ], [ 7, 0.075 ], [ 10, 0.09 ], [ 14, 0.09 ] ]
		.map( ( [ j, r ] ) => { const m = new THREE.Mesh( ball, material ); m.scale.setScalar( r ); group.add( m ); return { j, m }; } );
	const Y = new THREE.Vector3( 0, 1, 0 ), d = new THREE.Vector3();
	return {
		set( p ) {

			for ( const { i, j, r, m } of limbs ) {

				d.subVectors( p[ j ], p[ i ] );
				const length = d.length();
				m.position.copy( p[ i ] ).addScaledVector( d, 0.5 );
				if ( length > 1e-6 ) m.quaternion.setFromUnitVectors( Y, d.divideScalar( length ) );
				m.scale.set( r, length, r );

			}
			for ( const { j, m } of balls ) m.position.copy( p[ j ] );
			balls[ 0 ].m.position.y += 0.07;

		}
	};

}

// One string: its endpoints, two directions across it, and a vibration
// made of the first three modes, slowed down so the eye can follow it.
function makeString( THREE, mesh, spec ) {

	const a = new THREE.Vector3( ...spec.a ), b = new THREE.Vector3( ...spec.b );
	const direction = new THREE.Vector3(), side = new THREE.Vector3(), lift = new THREE.Vector3();
	const X = new THREE.Vector3( 1, 0, 0 ), Y = new THREE.Vector3( 0, 1, 0 );
	const orient = () => {

		direction.subVectors( b, a ).normalize();
		side.crossVectors( direction, Math.abs( direction.y ) > 0.9 ? X : Y ).normalize();
		lift.crossVectors( side, direction ).normalize();

	};
	orient();
	const radius = spec.radius ?? 0.03;
	const original = { geometry: mesh.geometry, position: mesh.position.clone(), quaternion: mesh.quaternion.clone(), scale: mesh.scale.clone(), color: mesh.material.color?.clone() };
	const color = mesh.material.color?.clone() ?? new THREE.Color( 1, 1, 1 );
	const white = new THREE.Color( 1, 1, 1 );

	// The string is drawn in world space, so its object sits at the origin.
	mesh.position.set( 0, 0, 0 ); mesh.quaternion.identity(); mesh.scale.set( 1, 1, 1 );
	mesh.updateMatrix();
	const parent = mesh.parent;
	const toLocal = parent ? parent.matrixWorld.clone().invert() : new THREE.Matrix4();

	const points = Array.from( { length: SEGMENTS + 1 }, () => new THREE.Vector3() );
	const curve = new THREE.CatmullRomCurve3( points );
	const offset = new THREE.Vector3();
	const s = {
		a, b, direction, color, midi: spec.midi ?? 60,
		pan: Math.max( - 1, Math.min( 1, ( a.x + b.x ) / 8 ) ),
		energy: 0, position: 0.5, phase: 0,
		step( dt ) {

			if ( s.energy < 0.002 && s.settled && ! s.moved ) return;
			s.moved = false;
			s.phase += dt;
			s.energy *= Math.exp( - dt / 1.4 );
			const amplitude = 0.22 * s.energy;
			for ( let i = 0; i <= SEGMENTS; i ++ ) {

				const u = i / SEGMENTS;
				let across = 0, up = 0;
				for ( let k = 1; k <= 3; k ++ ) {

					const shape = Math.sin( k * Math.PI * s.position ) * Math.sin( k * Math.PI * u ) / ( k * k );
					const w = 2 * Math.PI * ( 4.5 + 2.2 * k + ( s.midi % 12 ) * 0.15 ) * s.phase;
					across += shape * Math.cos( w );
					up += shape * Math.sin( w * 0.97 ) * 0.45;

				}
				offset.copy( side ).multiplyScalar( across * amplitude ).addScaledVector( lift, up * amplitude );
				points[ i ].copy( a ).lerp( b, u ).add( offset ).applyMatrix4( toLocal );

			}
			mesh.geometry.dispose();
			mesh.geometry = new THREE.TubeGeometry( curve, SEGMENTS, radius * ( 1 + s.energy * 0.6 ), 8, false );
			mesh.material.color?.copy( color ).lerp( white, Math.min( 0.75, s.energy * 0.6 ) );
			s.settled = s.energy < 0.002;

		},
		// Held strings follow the hands that hold them.
		setEnds( from, to ) { a.copy( from ); b.copy( to ); orient(); s.pan = Math.max( - 1, Math.min( 1, ( a.x + b.x ) / 8 ) ); s.moved = true; },
		mesh,
		restore() {

			if ( mesh.geometry !== original.geometry ) mesh.geometry.dispose();
			Object.assign( mesh, { geometry: original.geometry } );
			mesh.position.copy( original.position ); mesh.quaternion.copy( original.quaternion ); mesh.scale.copy( original.scale );
			if ( original.color ) mesh.material.color.copy( original.color );

		}
	};
	s.step( 0 );
	return s;

}

// Karplus–Strong: a burst of noise, shaped by where the string is plucked,
// circulating through a delay line that loses a little each pass.
function karplusStrong( ac, frequency, position, sustain ) {

	const rate = ac.sampleRate;
	const length = Math.floor( rate * ( sustain + 0.5 ) );
	const buffer = ac.createBuffer( 1, length, rate );
	const out = buffer.getChannelData( 0 );
	const period = rate / frequency;
	const n = Math.max( 2, Math.floor( period ) );
	const fraction = period - n;
	const line = new Float32Array( n + 1 );
	for ( let i = 0; i <= n; i ++ ) line[ i ] = Math.random() * 2 - 1;
	// Plucking near the end leaves more high harmonics: a comb on the burst.
	const comb = Math.max( 1, Math.round( n * position ) );
	for ( let i = n; i >= comb; i -- ) line[ i ] -= line[ i - comb ] * 0.9;
	const loss = Math.pow( 0.001, 1 / ( frequency * sustain ) );
	let index = 0, previous = 0;
	for ( let i = 0; i < length; i ++ ) {

		const next = ( index + 1 ) % ( n + 1 );
		const sample = line[ index ] * ( 1 - fraction ) + line[ next ] * fraction;
		out[ i ] = sample;
		line[ index ] = loss * 0.5 * ( sample + previous );
		previous = sample;
		index = next;

	}
	const fade = Math.floor( rate * 0.4 );
	for ( let i = 0; i < fade; i ++ ) out[ length - 1 - i ] *= i / fade;
	return buffer;

}

// A room: two channels of noise dying away.
function room( ac, seconds ) {

	const length = Math.floor( ac.sampleRate * seconds );
	const buffer = ac.createBuffer( 2, length, ac.sampleRate );
	for ( let c = 0; c < 2; c ++ ) {

		const data = buffer.getChannelData( c );
		for ( let i = 0; i < length; i ++ ) data[ i ] = ( Math.random() * 2 - 1 ) * ( 1 - i / length ) ** 3;

	}
	return buffer;

}
