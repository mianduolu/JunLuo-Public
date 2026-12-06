import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function walk(dir, out=[]) { for(const n of readdirSync(dir)){ const p=join(dir,n); if(statSync(p).isDirectory()) walk(p,out); else if(p.endsWith('.tsx')) out.push(p);} return out; }
const files = walk(join(appDir,'src/screens')).sort();
for(const f of files){
  const s=readFileSync(f,'utf8');
  if(!/export function \w+Screen|export const \w+Screen/.test(s)) continue;
  // root-ish style keys
  const m=[...s.matchAll(/\b(page|root|screen|pageRoot|container|content)\s*:\s*\{[^}]*?backgroundColor:\s*('(#[0-9A-Fa-f]{6})'|colors\.\w+|'rgba\([^']*\)')/gs)];
  if(!m.length) continue;
  const uniq=[...new Set(m.map(x=>`${x[1]}=${x[2]}`))];
  console.log(f.replace(/.*[\\/]src\//,'').padEnd(50), uniq.join('  '));
}
