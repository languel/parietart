// Fly navigation for the Studio view, ported from ARC F9 Studio's fly.js
// (itself adapted from threeditor's FlyControls). Backtick or the Fly button
// starts it; mouse look, WASD move, Q down, E up, Shift faster, wheel speed.
// Enter or a click keeps the view, Escape restores it. While flying, every
// key goes to the flight, so editor shortcuts (W, E, …) stay quiet.

export function installFly( { THREE, camera, controls, viewport, owns, status, canStart, onChange, accept } ) {

	const angles = new THREE.Euler( 0, 0, 0, 'YXZ' ), axis = new THREE.Vector3(), held = new Set();
	let start = null, speed = 4, locked = false;
	const listeners = [];
	const listen = ( target, type, fn, options ) => { target.addEventListener( type, fn, options ); listeners.push( () => target.removeEventListener( type, fn, options ) ); };

	function notice() {

		status.textContent = 'Fly · ' + Number( speed.toFixed( 2 ) ) + ' m/s' + ( locked ? '' : ' · pointer unlocked' ) +
			'  ·  WASD move, Q down, E up, Shift faster, wheel speed. Enter or click to keep, Esc to cancel.';

	}

	function enter() {

		if ( start || ! canStart() ) return;
		start = { position: camera.position.clone(), rotation: camera.quaternion.clone(), target: controls.target.clone() };
		angles.setFromQuaternion( camera.quaternion, 'YXZ' );
		controls.enabled = false;
		status.hidden = false; notice();
		onChange( true );
		try { viewport.requestPointerLock?.()?.catch?.( () => { if ( start ) notice(); } ); } catch { notice(); }

	}

	function finish( keep ) {

		if ( ! start ) return;
		if ( keep ) {

			controls.target.copy( camera.position ).addScaledVector( camera.getWorldDirection( axis ), 4 );
			accept();

		} else {

			camera.position.copy( start.position ); camera.quaternion.copy( start.rotation );
			controls.target.copy( start.target );

		}
		start = null; locked = false; held.clear();
		status.hidden = true;
		if ( document.pointerLockElement === viewport ) document.exitPointerLock();
		controls.enabled = true;
		camera.updateMatrixWorld();
		onChange( false );

	}

	listen( window, 'keydown', e => {

		if ( ! start ) {

			if ( e.code !== 'Backquote' || e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.isComposing ||
				e.target.closest?.( 'input,select,textarea,[contenteditable]' ) || ! owns( e ) || ! canStart() ) return;
			e.preventDefault(); e.stopImmediatePropagation(); enter(); return;

		}
		if ( e.metaKey || e.ctrlKey || e.altKey ) return;
		e.preventDefault(); e.stopImmediatePropagation();
		if ( e.code === 'Escape' ) finish( false );
		else if ( e.code === 'Enter' || e.code === 'NumpadEnter' ) finish( true );
		else held.add( e.code );

	}, true );
	listen( window, 'keyup', e => { held.delete( e.code ); if ( start ) e.stopImmediatePropagation(); }, true );
	listen( window, 'blur', () => finish( false ) );
	listen( document, 'pointerlockchange', () => {

		if ( document.pointerLockElement === viewport ) {

			if ( ! start ) { document.exitPointerLock(); return; }
			locked = true; notice();

		} else if ( locked ) finish( false );

	} );
	listen( document, 'mousemove', e => {

		if ( ! start ) return;
		// Locking the pointer can report the whole jump to the window centre as
		// one movement; no hand moves that far in one event.
		if ( Math.abs( e.movementX ) > 200 || Math.abs( e.movementY ) > 200 ) return;
		angles.y -= e.movementX * 0.002;
		angles.x = THREE.MathUtils.clamp( angles.x - e.movementY * 0.002, - Math.PI / 2 + 0.01, Math.PI / 2 - 0.01 );
		camera.quaternion.setFromEuler( angles ); onChange( true );

	} );
	listen( document, 'wheel', e => {

		if ( ! start ) return;
		e.preventDefault(); e.stopImmediatePropagation();
		speed = THREE.MathUtils.clamp( speed * Math.exp( - e.deltaY * 0.001 ), 0.05, 100 ); notice();

	}, { capture: true, passive: false } );
	listen( document, 'pointerdown', e => {

		if ( ! start || e.button !== 0 ) return;
		if ( ! locked && ! viewport.contains( e.target ) ) { finish( true ); return; }
		e.preventDefault(); e.stopImmediatePropagation(); finish( true );

	}, true );

	return {
		get active() { return !! start; },
		enter,
		cancel: () => finish( false ),
		// Advance by dt seconds; true when the camera moved.
		step( dt ) {

			if ( ! start ) return false;
			const forward = held.has( 'KeyW' ) - held.has( 'KeyS' ), side = held.has( 'KeyD' ) - held.has( 'KeyA' ), up = held.has( 'KeyE' ) - held.has( 'KeyQ' );
			if ( ! forward && ! side && ! up ) return false;
			const distance = Math.min( dt, 0.05 ) * speed * ( held.has( 'ShiftLeft' ) || held.has( 'ShiftRight' ) ? 3 : 1 );
			camera.translateZ( - distance * forward ); camera.translateX( distance * side ); camera.position.y += distance * up;
			return true;

		},
		dispose() { finish( false ); for ( const off of listeners.splice( 0 ) ) off(); }
	};

}
