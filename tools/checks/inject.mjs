// Lets a page load the page-side helpers of this folder (lib.js, film.js, plans.js and the checks) as modules, whatever version of the game it runs.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
export async function inject(page) {
  await page.route('**/__checks/*', r => {
    const name = path.basename(new URL(r.request().url()).pathname);
    // The named moments of this worktree, for a page that may have others: the same times and cameras for everyone.
    if (name === 'moments.js') return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(HERE, '../../src/core/moments.js'), 'utf8').replace("'./shared.js'", "'../src/core/shared.js'") });
    return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(HERE, name)) });
  });
}
