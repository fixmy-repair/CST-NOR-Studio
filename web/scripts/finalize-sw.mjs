import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, resolve } from 'node:path';

if (process.argv.includes('--research')) {
  const researchDist = resolve('dist-research');
  readFileSync(join(researchDist, 'index.html'));
  for (const file of ['sw.js', 'manifest.webmanifest']) rmSync(join(researchDist, file), { force: true });
  console.log('Prepared private Research assets without offline caching.');
  process.exit(0);
}

const dist=resolve('dist');
function files(directory){return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(join(directory,entry.name)):[join(directory,entry.name)]);}
const assets=['/',...files(dist).filter(path=>!path.endsWith('/sw.js')&&!path.endsWith('/companion/releases.json')).map(path=>'/'+relative(dist,path).replaceAll('\\','/'))];
const source=readFileSync(resolve('public/sw.js'),'utf8');
const version=createHash('sha256').update(assets.map(path=>path+'\0'+(path==='/'?'':createHash('sha256').update(readFileSync(join(dist,path.slice(1)))).digest('hex'))).join('\n')).digest('hex').slice(0,12);
writeFileSync(join(dist,'sw.js'),`const PRECACHE=${JSON.stringify(assets)};\n`+source.replace('ps5-nor-shell-v1',`ps5-nor-shell-${version}`).replace("cache.addAll(['/','/manifest.webmanifest'])","cache.addAll(PRECACHE)"));
console.log(`Precached ${assets.length} public app files; no customer data.`);
