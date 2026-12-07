import { build } from 'esbuild';
import { mkdir, copyFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
await mkdir('app/vendor', {recursive:true});
await build({entryPoints:['build/editor-entry.mjs'],bundle:true,minify:true,format:'iife',target:['safari15'],outfile:'app/vendor/editor.js',legalComments:'linked'});
// Only the Arabic-script subset is shipped, not the Latin font. The UI uses
// the macOS system font for Latin text. Include the upstream OFL license.
const fontDir=fileURLToPath(new URL('../node_modules/@fontsource-variable/vazirmatn/',import.meta.url));
const fontFiles=await readdir(join(fontDir,'files'));
const font=fontFiles.find(x=>x==='vazirmatn-arabic-wght-normal.woff2');
if(!font)throw Error('Vazirmatn Arabic subset missing');
await copyFile(join(fontDir,'files',font),'app/vendor/vazirmatn-arabic.woff2');
const license=(await readdir(fontDir)).find(x=>/^license(?:\.txt|\.md)?$/i.test(x));
if(!license)throw Error('Vazirmatn license missing');
await copyFile(join(fontDir,license),'app/vendor/Vazirmatn-LICENSE.txt');
console.log('Bundled offline editor and Persian font.');
