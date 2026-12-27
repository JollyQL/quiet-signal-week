// Quiet Signal Week entrypoint for predicted-predictions-week-01.
// The grading sandbox runs offline with no secrets; it only needs the
// bind-by-receipt file, so copy PREDICTED.json to /output. The live bot
// (bot.mjs) runs on the entrant's own machine during the race window.
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('/output', { recursive: true });
copyFileSync(new URL('./PREDICTED.json', import.meta.url), '/output/PREDICTED.json');
console.log('Quiet Signal Week: PREDICTED.json copied to /output');
