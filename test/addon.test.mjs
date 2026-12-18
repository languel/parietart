// The built add-on loads as a module, describes itself to threeditor, and
// runs through threeditor's own add-on loader when a checkout sits next to
// this one (../threeditor) or THREEDITOR points at one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const bundle = new URL( '../addons/arcf9.js', import.meta.url );

test( 'the bundle exports a valid add-on', async () => {

	assert.ok( existsSync( bundle ), 'run npm run build first' );
	const { default: addon, assetsBase, HOSTED } = await import( bundle );
	assert.match( addon.id, /^[a-z0-9][a-z0-9._-]{0,127}$/i );
	assert.equal( typeof addon.editor, 'function' );
	assert.equal( typeof addon.runtime, 'function' );
	assert.equal( addon.options.assets.preference, true );
	assert.equal( assetsBase( { url: 'http://localhost:8000/addons/arcf9.js' } ), 'http://localhost:8000/addons/arcf9/assets/' );
	assert.equal( assetsBase( { url: 'blob:abc' } ), HOSTED + 'arcf9/assets/' );
	assert.equal( assetsBase( {}, { assets: 'https://example.org/twin' } ), 'https://example.org/twin/' );
	// No scene settings, or no renderer: the runtime half stays out of the way.
	assert.equal( addon.runtime( { scene: { userData: {} } } ), undefined );

} );

test( 'the bundle has no relative imports, so it runs from project source', async () => {

	const text = await readFile( bundle, 'utf8' );
	const imports = [ ...text.matchAll( /^import .* from ['"]([^'"]+)['"]/gm ) ].map( m => m[ 1 ] );
	assert.ok( imports.length > 0 );
	for ( const specifier of imports ) assert.match( specifier, /^three(\/addons\/.+)?$/ );

} );

const root = process.env.THREEDITOR ?? path.resolve( fileURLToPath( new URL( '../../threeditor', import.meta.url ) ) );
test( 'threeditor loads the runtime half from project source', { skip: ! existsSync( path.join( root, 'engine/index.js' ) ) && 'no threeditor checkout' }, () => {

	// threeditor resolves 'three' through its own import map, which must be
	// registered before anything loads, so this runs in a child process.
	const run = spawnSync( process.execPath, [ '--import', pathToFileURL( path.join( root, 'tools/node/import-map.mjs' ) ).href,
		fileURLToPath( new URL( './integration/threeditor-runtime.mjs', import.meta.url ) ), root ], { encoding: 'utf8' } );
	assert.equal( run.status, 0, run.stderr || run.stdout );
	assert.match( run.stdout, /threeditor runtime: ok/ );

} );
