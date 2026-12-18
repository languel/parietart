// Bundle the add-on into one ES module, addons/arcf9.js. three and
// three/addons stay external: threeditor's import map supplies them, and a
// published page packages them. The shaders are inlined as text, so the
// bundle also runs when a project stores it as source text.
import { build } from 'esbuild';
import fs from 'node:fs';

const { version } = JSON.parse( fs.readFileSync( 'package.json', 'utf8' ) );
await build( {
	entryPoints: [ 'src/addon.js' ],
	outfile: 'addons/arcf9.js',
	bundle: true,
	format: 'esm',
	target: 'es2022',
	minify: process.argv.includes( '--minify' ),
	legalComments: 'inline',
	external: [ 'three', 'three/addons/*' ],
	loader: { '.glsl': 'text' },
	banner: { js: `// ARC F9 for threeditor ${ version } · built from https://github.com/languel/parietart · do not edit; run npm run build` },
	logLevel: 'info'
} );
