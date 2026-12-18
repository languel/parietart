// Small DOM helpers and the add-on's styles. Controls reuse threeditor's
// classes (Button, Select, Input, addon-segmented, addon-status) so the ARC F9
// tab reads like the rest of the editor.

export function h( tag, props = {}, ...children ) {

	const el = document.createElement( tag );
	for ( const [ key, value ] of Object.entries( props ) ) {

		if ( value === undefined ) continue;
		if ( key === 'ariaLabel' ) el.setAttribute( 'aria-label', value );
		else if ( key === 'role' ) el.setAttribute( 'role', value );
		else el[ key ] = value;

	}
	el.append( ...children.filter( c => c !== null && c !== undefined && c !== false ) );
	return el;

}

// A row of buttons that read as one control. items: { id, label, title?, run }.
// With toggles, press( { id: bool } ) sets aria-pressed.
export function segmented( items, { toggles = false } = {} ) {

	const row = h( 'div', { className: 'addon-segmented', role: 'group' } );
	const byId = {};
	for ( const item of items ) {

		const button = h( 'button', { type: 'button', className: 'Button', textContent: item.label, title: item.title ?? '', onclick: () => item.run() } );
		if ( toggles ) button.setAttribute( 'aria-pressed', 'false' );
		byId[ item.id ] = button;
		row.append( button );

	}
	row.press = map => { for ( const [ id, on ] of Object.entries( map ) ) byId[ id ]?.setAttribute( 'aria-pressed', String( !! on ) ); };
	row.select = id => row.press( Object.fromEntries( Object.keys( byId ).map( k => [ k, k === id ] ) ) );
	row.label = ( id, text ) => { if ( byId[ id ] ) byId[ id ].textContent = text; };
	row.disable = map => { for ( const [ id, off ] of Object.entries( map ) ) if ( byId[ id ] ) byId[ id ].disabled = !! off; };
	row.buttons = byId;
	return row;

}

export function download( name, blob ) {

	const link = document.createElement( 'a' );
	link.download = 'ARC-F9-' + name;
	link.href = URL.createObjectURL( blob );
	link.click();
	setTimeout( () => URL.revokeObjectURL( link.href ), 15000 );

}

export async function readJSONFile( input ) {

	const file = input.files[ 0 ];
	input.value = '';
	if ( ! file ) throw new Error( 'No file' );
	return JSON.parse( await file.text() );

}

export const CSS = `
.arcf9-layer { position: absolute; inset: 0; z-index: 3; background: #101215; color: #e6eaee; overflow: hidden; outline: none; font: 12px system-ui, sans-serif; }
.arcf9-view { position: absolute; inset: 0; overflow: hidden; touch-action: none; }
.arcf9-canvas { position: absolute; left: 0; bottom: 0; }
.arcf9-bar { position: absolute; top: 52px; left: 56px; right: 8px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; pointer-events: none; }
.arcf9-bar > * { pointer-events: auto; }
.arcf9-bar .addon-segmented { margin: 0; }
.arcf9-bar .Button { background: #1c2026d9; }
.arcf9-layers { display: flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 6px; background: #0d0f12cc; }
.arcf9-layers small { font: 10px ui-monospace, monospace; letter-spacing: .06em; text-transform: uppercase; opacity: .75; }
.arcf9-layers .addon-segmented { margin: 0; }
.arcf9-layer .arcf9-bar .arcf9-present { margin-left: auto; }
.arcf9-layer .arcf9-bar .arcf9-present, .arcf9-layer .arcf9-bar .arcf9-present:hover { background: #9fe5c9 !important; color: #111 !important; font-weight: 600; }
.arcf9-close { font-size: 16px; line-height: 1; }
.arcf9-foot { position: absolute; left: 56px; bottom: 10px; pointer-events: none; max-width: 60%; }
.arcf9-note { margin: 0; font: 11px ui-monospace, monospace; letter-spacing: .04em; color: #a6b0b9; }
.arcf9-hint { margin: 4px 0 0; color: #8d959c; }
.arcf9-thumb { position: absolute; left: 56px; top: 92px; width: 256px; height: 144px; background: #000; border-radius: 4px; box-shadow: 0 0 0 1px #2a2f36; cursor: zoom-in; }
.arcf9-board { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; touch-action: none; cursor: crosshair; background: #000; }
.arcf9-legend { position: absolute; left: 56px; bottom: 56px; width: 230px; padding: 8px; border-radius: 6px; background: #0d0f12e0; }
.arcf9-ramp { height: 8px; border-radius: 2px; background: linear-gradient(90deg, #0b1bcc, #06cfba, #facf17, #ff260f, #d10eba); }
.arcf9-ticks { display: flex; justify-content: space-between; font-size: 10px; margin: 3px 0; opacity: .75; }
.arcf9-pin { position: absolute; transform: translate(-50%, -50%); width: 13px; height: 13px; pointer-events: none; border-radius: 50%; border: 2px solid white; box-shadow: 0 0 0 1px black, inset 0 0 0 1px black; }
.arcf9-warn { color: #efc98a; opacity: 1; }
.arcf9-scores { display: grid; gap: 2px; margin-bottom: 6px; }
.arcf9-scores .Button { justify-content: space-between; text-align: left; }
.arcf9-fullscreen { position: fixed; inset: 0; z-index: 1000; background: black; display: grid; place-items: center; outline: none; cursor: none; }
.arcf9-fullscreen > canvas { width: min(100vw, 177.7777778vh); height: auto; }
.viewport-item-panel .addon-segmented .Button { padding: 4px 4px; font-size: 11px; }
/* Buttons size to their labels in the Studio bar, and wrap whole in the narrow sidebar. */
.arcf9-bar div.addon-segmented > button.Button { flex: 0 0 auto; min-width: auto; white-space: nowrap; padding: 4px 10px; }
.arcf9-panel div.addon-segmented { flex-wrap: wrap; gap: 3px; }
.arcf9-panel div.addon-segmented > button.Button { flex: 1 1 auto; min-width: max-content; white-space: nowrap; margin: 0; border-radius: 4px; }
.arcf9-panel .arcf9-layers div.addon-segmented { flex-wrap: nowrap; gap: 0; }
.arcf9-panel .arcf9-layers div.addon-segmented > button.Button { flex: 1 1 0; min-width: 0; border-radius: 0; }
.arcf9-panel .arcf9-layers div.addon-segmented > button.Button + button.Button { margin-left: -1px; }
.arcf9-panel .arcf9-layers div.addon-segmented > button.Button:first-child { border-radius: 4px 0 0 4px; }
.arcf9-panel .arcf9-layers div.addon-segmented > button.Button:last-child { border-radius: 0 4px 4px 0; }
/* A quieter pressed state than the theme accent: ARC F9 mint, tinted. */
.arcf9-layer div.addon-segmented > button.Button[aria-pressed="true"],
.arcf9-panel div.addon-segmented > button.Button[aria-pressed="true"] { color: #9fe5c9; background: rgba(159, 229, 201, .16); border-color: rgba(159, 229, 201, .5); z-index: 1; }
.arcf9-layer div.addon-segmented > button.Button[aria-pressed="true"]:hover,
.arcf9-panel div.addon-segmented > button.Button[aria-pressed="true"]:hover { background: rgba(159, 229, 201, .26); }
.viewport-item-panel .arcf9-layers { display: grid; gap: 0; padding: 0; background: none; }
.viewport-item-panel .arcf9-layers .addon-segmented { margin: 2px 0 6px; }
.viewport-item-panel input.Input, .viewport-item-panel select.Select { width: 100%; box-sizing: border-box; margin: 0 0 4px; }
`;
