/** The Figma helpers: locators, tokens, member digests, and the REST client against a fake API. */

import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  designSourceDigest,
  FigmaClient,
  type FigmaNode,
  FigmaUnavailableError,
  figmaApiUrl,
  normalizeNodeId,
  parseFigmaLocator,
  readFigmaToken,
} from '../src/figma.ts';

function frame(x: number, y: number, label: string): FigmaNode {
return {
  id: '1:2',
  name: 'Frame',
  type: 'FRAME',
  absoluteBoundingBox: { x, y, width: 100, height: 50 },
  children: [
    {
      id: '1:3',
      name: 'Label',
      type: 'TEXT',
      characters: label,
      absoluteBoundingBox: { x: x + 10, y: y + 10, width: 40, height: 16 },
    },
  ],
};
}

// @verifies scn.uifigma.3b0a9cd56f28.unit
test('keep a frame moved on its page and change when its content changes', () => {
  const original = designSourceDigest([frame(0, 0, 'Label')]);
  assert.equal(designSourceDigest([frame(900, -40, 'Label')]), original);
  assert.notEqual(designSourceDigest([frame(0, 0, 'Continue')]), original);
  const resized = frame(0, 0, 'Label');
  resized.absoluteBoundingBox = { x: 0, y: 0, width: 120, height: 50 };
  assert.notEqual(designSourceDigest([resized]), original);
  assert.match(original, /^sha256:[0-9a-f]{64}$/);
});

test('reads the file key and the pinned version of a design URL', () => {
  assert.deepEqual(
    parseFigmaLocator('https://www.figma.com/design/SteleExampleDesignKey1/Name?version-id=24'),
    {
      fileKey: 'SteleExampleDesignKey1',
      version: '24',
    },
  );
  assert.deepEqual(
    parseFigmaLocator('https://www.figma.com/design/SteleExampleDesignKey1/Name'),
    {
      fileKey: 'SteleExampleDesignKey1',
    },
  );
  assert.throws(
    () => parseFigmaLocator('https://example.com/design/SteleExampleDesignKey1/'),
    /not a Figma design URL/,
  );
  assert.equal(normalizeNodeId('12-34'), '12:34');
});

test('reads the token from the environment first, then from the env file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'figma-env-'));
  const file = join(directory, 'figma.env');
  writeFileSync(file, '# comment\nFIGMA_TOKEN="from-file"\n');
  assert.equal(readFigmaToken({ FIGMA_TOKEN: 'from-env', FIGMA_ENV_FILE: file }), 'from-env');
  assert.equal(readFigmaToken({ FIGMA_ENV_FILE: file }), 'from-file');
  assert.equal(readFigmaToken({ FIGMA_ENV_FILE: join(directory, 'missing.env') }), undefined);
});

test('fetches nodes and renders of a pinned version once, and reports a refused token as unavailable', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'figma-cache-'));
  const requests: string[] = [];
  const fakeFetch = (async (url: string | URL) => {
    const address = String(url);
    requests.push(address);
    if (address.includes('/nodes?')) {
      return Response.json({ nodes: { '1:2': { document: { id: '1:2', name: 'Button', type: 'COMPONENT' } } } });
    }
    if (address.includes('/images/')) {
      return Response.json({ err: null, images: { '1:2': 'https://render.test/1-2.png', '1:3': null } });
    }
    return new Response(new Uint8Array([137, 80, 78, 71]));
  }) as typeof fetch;
  const client = new FigmaClient('token', directory, fakeFetch, 'https://api.test/v1');
  const locator = { fileKey: 'SteleExampleDesignKey1', version: '24' };
  assert.equal((await client.nodes(locator, ['1-2'])).get('1:2')?.name, 'Button');
  assert.equal((await client.nodes(locator, ['1:2'])).get('1:2')?.name, 'Button');
  const renders = await client.renders(locator, ['1:2', '1:3']);
  assert.equal(renders.has('1:3'), false);
  assert.ok(renders.get('1:2')?.endsWith('1-2@1x.png'));
  assert.equal(requests.filter((request) => request.includes('/nodes?')).length, 1);
  assert.ok(requests[0]?.startsWith('https://api.test/v1/files/SteleExampleDesignKey1/nodes?'));
  const refused = new FigmaClient('bad', directory, (async () => new Response('', { status: 403 })) as typeof fetch, 'https://api.test/v1');
  await assert.rejects(refused.nodes({ fileKey: 'SteleExampleDesignKey1', version: '25' }, ['9:9']), FigmaUnavailableError);
  assert.equal(figmaApiUrl({ FIGMA_API_URL: 'http://127.0.0.1:9/v1/' }), 'http://127.0.0.1:9/v1');
});
