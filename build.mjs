import {build} from 'esbuild';
await build({entryPoints:['src/main.js'],bundle:true,minify:true,format:'iife',outfile:'www/game.js',target:'es2019',logLevel:'info'});
