import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function walk(dir, out=[]) { for(const n of readdirSync(dir)){ const p=join(dir,n); if(statSync(p).isDirectory()) walk(p,out); else if(p.endsWith('.tsx')) out.push(p);} return out; }
const files = walk(join(appDir,'src/screens'));
const freq = new Map();
const byFile = new Map();
for(const f of files){
  const s=readFileSync(f,'utf8');
  for(const m of s.matchAll(/backgroundColor:\s*'(#[0-9A-Fa-f]{6})'/g)){
    const h=m[1].toUpperCase();
    freq.set(h,(freq.get(h)||0)+1);
    if(!byFile.has(f)) byFile.set(f,new Set());
    byFile.get(f).add(h);
  }
}
console.log('distinct background hex:',freq.size,' total occurrences:',[...freq.values()].reduce((a,b)=>a+b,0));
console.log('\nBY FREQUENCY:');
for(const [h,c] of [...freq.entries()].sort((a,b)=>b[1]-a[1])) console.log(String(c).padStart(4),h);
console.log('\nFILES WITH RAW BG:',byFile.size);
