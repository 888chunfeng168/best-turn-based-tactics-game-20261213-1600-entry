// Tidewatch: Lantern Shoal — make.fun entry point (Node 22, standard library only).
//
// The game is the game/ folder beside this file: plain static files a desktop
// browser loads offline (game/index.html plus its ES modules, no library and no
// network request). This program hands it in: it copies game/ and screenshots/
// to the output directory (/output in the grader, MAKEFUN_OUTPUT_DIR locally)
// and writes dossier.json there with the vendored make.fun library, which is
// the summary the judge reads.
//
// Serve the game locally with `node serve.ts`, then open http://localhost:8080.
// Produce a dossier locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The competition's caps: 160 KiB of source text in the dossier, at most four
// screenshots of at most 256 KiB each, and generous bounds on the game folder.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`dossier.json written to ${join(out, 'dossier.json')}`);
  console.log('Handed in: game/ (Tidewatch: Lantern Shoal), screenshots/, dossier.json');
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
