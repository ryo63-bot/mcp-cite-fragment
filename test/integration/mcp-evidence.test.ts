import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, test, vi } from 'vitest';
import { createServer } from '../../src/server.js';

test('MCP tools keep default verification local and expose opt-in semantics', async () => {
  const client = new Client({ name: 'test', version: '1' });
  const server = createServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const url = 'https://mcp.example.org/article';
  const claim = '水力発電の利用量が大幅に伸びた';
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (target: string) =>
        new Response(
          target === url ? '<html><body><p>水力発電の利用量は急増した。</p></body></html>' : '',
        ),
    ),
  );
  try {
    await Promise.all([server.connect(a), client.connect(b)]);
    const list = await client.listTools();
    expect(list.tools.map((tool) => tool.name)).toContain('find_evidence');
    async function call(name: string, args: Record<string, unknown>) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBeFalsy();
      return JSON.parse((result.content as { text: string }[])[0].text);
    }
    const found = await call('find_evidence', { claim, url });
    expect(found.candidates[0].text).toContain('急増');
    const exact = await call('verify_claims', { claims: [{ claim, url }] });
    expect(exact.results[0]).not.toHaveProperty('assessment');
    const verify = await call('verify_claims', { mode: 'verify', claims: [{ claim, url }] });
    expect(verify.results[0].assessment).toEqual({
      status: 'not_evaluated',
      reason: 'cloud_disabled',
    });
    expect(
      vi
        .mocked(fetch)
        .mock.calls.every(([target]) => String(target).startsWith('https://mcp.example.org/')),
    ).toBe(true);
  } finally {
    vi.unstubAllGlobals();
    await client.close();
    await server.close();
  }
});
