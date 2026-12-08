// The API's types exist twice: server/src/types/api.ts and client/src/types/api.ts.
// (Each Vercel service builds only its own folder, so they can't share one file.)
// This check fails when the two copies differ, so they can't drift apart unnoticed.
// Runs in `npm run typecheck` and `npm run build`.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../src/types/api.ts', import.meta.url));
const client = fileURLToPath(new URL('../../client/src/types/api.ts', import.meta.url));

if (!existsSync(client)) {
  // On Vercel the server is built on its own, without the client folder: nothing to compare.
  console.log('[check-api-types] client copy not found, skipping');
  process.exit(0);
}

// Compare everything after the opening comment (which says where the other copy is).
const body = (file) =>
  readFileSync(file, 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/^(\/\/.*\n)+/, '');

if (body(server) !== body(client)) {
  console.error(
    '[check-api-types] server/src/types/api.ts and client/src/types/api.ts differ.\n' +
      'Change both the same way (only the comment at the top may differ).',
  );
  process.exit(1);
}
console.log('[check-api-types] client and server API types match');
