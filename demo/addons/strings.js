// Strings in the Air: plucked strings stretched through the room.
//
// A threeditor add-on for the parietart demo. Every object with
// userData.string = { a: [x, y, z], b: [x, y, z], midi } becomes a string.
// In Play mode it sounds (Karplus–Strong in Web Audio), vibrates, glows, and
// sends out a ring like a sound wave. Keys A–K (or 1–8) pluck the strings
// from low to high. When nobody plays, a ghost player improvises.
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
		sustain: { type: 'number', default: 3.5, min: 0.5, max: 8, step: 0.1, label: 'Sustain (s)' }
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
		const rings = Array.from( { length: 24 }, () => {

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
		function pluck( index, { velocity = 0.9, position = 0.25 + Math.random() * 0.5, human = true } = {} ) {

			const s = strings[ ( index % strings.length + strings.length ) % strings.length ];
			if ( human ) lastPlayer = clock;
			s.energy = Math.min( 1.4, s.energy * 0.4 + velocity );
			s.position = position;
			s.phase = 0;
			sound( s, position, velocity );
			const ring = rings[ nextRing++ % rings.length ];
			ring.position.copy( s.a ).lerp( s.b, position );
			ring.quaternion.setFromUnitVectors( new THREE.Vector3( 0, 0, 1 ), s.direction );
			ring.material.color.copy( s.color );
			ring.userData.age = 0;
			ring.userData.strength = velocity;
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
				for ( const s of strings ) s.step( dt );
				for ( const ring of rings ) {

					if ( ! ring.visible ) continue;
					const age = ring.userData.age += dt;
					const life = 2.6;
					if ( age > life ) { ring.visible = false; continue; }
					const r = 0.06 + age * 1.6;
					ring.scale.setScalar( r );
					ring.material.opacity = 0.9 * ring.userData.strength * ( 1 - age / life ) ** 2;

				}

			},
			dispose() {

				removeEventListener( 'keydown', onKey );
				removeEventListener( 'pointerdown', unlock );
				for ( const ring of rings ) { ring.removeFromParent(); ring.geometry.dispose(); ring.material.dispose(); }
				for ( const s of strings ) s.restore();
				ac?.close?.();

			}
		};

	}
};

// One string: its endpoints, two directions across it, and a vibration
// made of the first three modes, slowed down so the eye can follow it.
function makeString( THREE, mesh, spec ) {

	const a = new THREE.Vector3( ...spec.a ), b = new THREE.Vector3( ...spec.b );
	const direction = b.clone().sub( a ).normalize();
	const side = new THREE.Vector3().crossVectors( direction, Math.abs( direction.y ) > 0.9 ? new THREE.Vector3( 1, 0, 0 ) : new THREE.Vector3( 0, 1, 0 ) ).normalize();
	const lift = new THREE.Vector3().crossVectors( side, direction ).normalize();
	const radius = spec.radius ?? 0.02;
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

			if ( s.energy < 0.002 && s.settled ) return;
			s.phase += dt;
			s.energy *= Math.exp( - dt / 1.4 );
			const amplitude = 0.14 * s.energy;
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
