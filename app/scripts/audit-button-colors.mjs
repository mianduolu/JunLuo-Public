import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function walk(dir, out=[]) { for (const n of readdirSync(dir)) { const p=join(dir,n); if(statSync(p).isDirectory()) walk(p,out); else if(p.endsWith('.tsx')) out.push(p);} return out; }
const files = walk(join(appDir,'src/screens'));
for(const f of files){
  const s=readFileSync(f,'utf8');
  const hits=[...s.matchAll(/(\w*(?:Button|Action|Primary|Confirm|Add|Save)[A-Za-z]*):\s*\{[^}]*backgroundColor:\s*'(#[0-9A-Fa-f]{6})'/g)];
  if(!hits.length) continue;
  console.log('===',f.replace(/.*[\\/]/,''));
  for(const h of hits.slice(0,10)) console.log(' ',h[1].padEnd(28),h[2]);
}
