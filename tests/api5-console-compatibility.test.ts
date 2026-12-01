import { expect, it } from 'vitest';
import sharedConsole from '../src/console/client.ts';
import api5Console from '../adapters/cortico/console/client.ts';

it('preserves the API 5 console source entry on the shared panel implementation', () => {
  expect(api5Console).toBe(sharedConsole);
});
