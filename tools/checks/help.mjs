// Help for the tools that have no text of their own: prints the comment at the head of the tool when it is asked with --help or -h, and ends.
// The head of each tool says what it is for and how it is called, so the help cannot go stale beside it.
//   import { help } from './checks/help.mjs'; help(import.meta.url);      before the tool reads its arguments
import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
export function head(url) { const out = []; for (const l of fs.readFileSync(fileURLToPath(url), 'utf8').split('\n')) { if (l.startsWith('#!')) continue; if (!l.startsWith('//')) break; out.push(l.replace(/^\/\/ ?/, '')); } return out.join('\n'); }
export function help(url, more = '') { if (!process.argv.slice(2).some(a => a === '--help' || a === '-h')) return; console.log(head(url) + (more ? '\n' + more : '')); process.exit(0); }
