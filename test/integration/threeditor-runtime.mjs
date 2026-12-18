// Run with threeditor's import map: node --import <threeditor>/tools/node/import-map.mjs
// Loads the built add-on through threeditor's own runtime loader, from source
// text as a saved project stores it, and checks it plays and disposes cleanly.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = process.argv[ 2 ];
const { Engine, loadRuntimeAddons, parseProject } = await import( pathToFileURL( path.join( root, 'engine/index.js' ) ) );
const source = await readFile( new URL( '../../addons/arcf9.js', import.meta.url ), 'utf8' );
const entry = { id: 'parietart.arcf9', name: 'ARC F9', source, url: 'https://languel.github.io/parietart/addons/arcf9.js' };

const engine = new Engine( { input: false } );
engine.scene.userData.arcf9 = { source: 'scene', play: { output: 'projector' } };
const result = await loadRuntimeAddons( engine, [ entry ], { onError: () => {} } );
assert.deepEqual( result.errors, [] );
assert.deepEqual( result.loaded, [ 'parietart.arcf9' ] );
engine.play?.();
engine.update?.( 1 / 60 );
engine.stop?.();
result.dispose();
engine.dispose();
console.log( 'threeditor runtime: ok' );
