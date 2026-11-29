import { RequestContextStore } from '@rap/shared';
import { HttpAiServiceClient } from '../ai/http-ai-service.client';
import { HttpClient } from './http-client';
import { IntegrationError } from './integration-error';

const originalFetch = global.fetch;

function mockFetch(): jest.Mock {
  const fn = jest.fn();
  (global as { fetch: unknown }).fetch = fn;
  return fn;
}

afterEach(() => {
  (global as { fetch: unknown }).fetch = originalFetch;
  jest.useRealTimers();
});

describe('HttpClient resilience (RAP §10/§12)', () => {
  it('throws NOT_CONFIGURED without calling fetch when no base URL is set', async () => {
    const fetchFn = mockFetch();
    const client = new HttpClient({ service: 'ai', baseUrl: '' });
    await expect(client.request({ method: 'POST', path: 'x' })).rejects.toBeInstanceOf(
      IntegrationError,
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('does NOT retry a non-retryable 4xx and surfaces a structured error', async () => {
    const fetchFn = mockFetch();
    fetchFn.mockResolvedValue({ ok: false, status: 400, text: async () => '' });
    const client = new HttpClient({ service: 'ai', baseUrl: 'http://ai.local', maxRetries: 2 });
    await expect(client.request({ method: 'POST', path: 'x' })).rejects.toMatchObject({
      kind: 'HTTP',
      upstreamStatus: 400,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('retries a network failure up to maxRetries then throws NETWORK', async () => {
    jest.useFakeTimers();
    const fetchFn = mockFetch();
    fetchFn.mockRejectedValue(new TypeError('network down'));
    const client = new HttpClient({ service: 'ai', baseUrl: 'http://ai.local', maxRetries: 2, timeoutMs: 1000 });
    const p = client.request({ method: 'POST', path: 'x' });
    p.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(10_000);
    await expect(p).rejects.toMatchObject({ kind: 'NETWORK' });
    expect(fetchFn).toHaveBeenCalledTimes(3); // initial + 2 retries
  });

  it('maps an aborted request to a retryable TIMEOUT', async () => {
    jest.useFakeTimers();
    const fetchFn = mockFetch();
    fetchFn.mockRejectedValue(new DOMException('aborted', 'AbortError'));
    const client = new HttpClient({ service: 'ai', baseUrl: 'http://ai.local', maxRetries: 1, timeoutMs: 1000 });
    const p = client.request({ method: 'POST', path: 'x' });
    p.catch(() => undefined);
    await jest.advanceTimersByTimeAsync(10_000);
    await expect(p).rejects.toMatchObject({ kind: 'TIMEOUT' });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe('HttpAiServiceClient (unconfigured boundary)', () => {
  it('throws a structured NOT_CONFIGURED error rather than faking a result', async () => {
    const config = {
      ai: { baseUrl: '', apiKey: '', timeoutMs: 1000, maxRetries: 0, configured: false },
    };
    const client = new HttpAiServiceClient(config as never);
    expect(client.configured).toBe(false);
    await expect(client.parseRequirement({ requirementId: 'req-1' } as never)).rejects.toBeInstanceOf(
      IntegrationError,
    );
  });
});

describe('HttpClient per-call options and multipart', () => {
  it('honours a per-call maxRetries of 0 even when the client retries by default', async () => {
    const fetchFn = mockFetch();
    fetchFn.mockRejectedValue(new TypeError('network down'));
    const client = new HttpClient({ service: 'ai', baseUrl: 'http://ai.local', maxRetries: 2 });
    await expect(
      client.request({ method: 'POST', path: 'x', maxRetries: 0 }),
    ).rejects.toMatchObject({
      kind: 'NETWORK',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('uses a per-call timeout instead of the client default', async () => {
    jest.useFakeTimers();
    const fetchFn = mockFetch();
    // Resolves only when aborted, so the timeout is what ends the call.
    fetchFn.mockImplementation(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          init.signal.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          ),
        ),
    );
    const client = new HttpClient({ service: 'ai', baseUrl: 'http://ai.local', timeoutMs: 1000 });
    let settled = false;
    const p = client.request({ method: 'POST', path: 'x', timeoutMs: 60_000, maxRetries: 0 });
    p.catch(() => undefined).finally(() => (settled = true));

    await jest.advanceTimersByTimeAsync(5_000);
    expect(settled).toBe(false); // the 1 s client default did not apply
    await jest.advanceTimersByTimeAsync(55_000);
    await expect(p).rejects.toMatchObject({ kind: 'TIMEOUT' });
  });

  it('sends multipart/form-data with fields and files, keeping auth and x-request-id', async () => {
    const fetchFn = mockFetch();
    fetchFn.mockResolvedValue({ ok: true, status: 200, text: async () => '{"ok":true}' });
    const client = new HttpClient({ service: 'ai', baseUrl: 'http://ai.local/', apiKey: 'k-123' });

    const result = await RequestContextStore.run({ correlationId: 'corr-42' }, () =>
      client.request({
        method: 'POST',
        path: '/v1/upload',
        multipart: {
          fields: { source: 'dice' },
          files: [
            {
              field: 'files',
              fileName: 'a.pdf',
              content: Buffer.from('%PDF'),
              contentType: 'application/pdf',
            },
            { field: 'files', fileName: 'b.txt', content: Buffer.from('hello') },
          ],
        },
      }),
    );

    expect(result).toEqual({ ok: true });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('http://ai.local/v1/upload');
    expect(init.headers).toMatchObject({
      authorization: 'Bearer k-123',
      'x-request-id': 'corr-42',
    });
    // fetch must set the multipart content-type itself, boundary included.
    expect(init.headers).not.toHaveProperty('content-type');
    const form = init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('source')).toBe('dice');
    const files = form.getAll('files') as File[];
    expect(files.map((f) => [f.name, f.type])).toEqual([
      ['a.pdf', 'application/pdf'],
      ['b.txt', 'application/octet-stream'],
    ]);
    expect(await files[0].text()).toBe('%PDF');
  });

  it('still sends JSON with a JSON content-type when no multipart body is given', async () => {
    const fetchFn = mockFetch();
    fetchFn.mockResolvedValue({ ok: true, status: 200, text: async () => '' });
    const client = new HttpClient({ service: 'ai', baseUrl: 'http://ai.local' });
    await client.request({ method: 'POST', path: 'x', body: { a: 1 } });
    const [, init] = fetchFn.mock.calls[0];
    expect(init.headers['content-type']).toBe('application/json');
    expect(init.body).toBe('{"a":1}');
  });
});

describe('HttpAiServiceClient recruiter imports', () => {
  const config = {
    ai: {
      baseUrl: 'http://ai.local',
      apiKey: 'k',
      timeoutMs: 15000,
      maxRetries: 2,
      configured: true,
    },
  };

  it('importUrls POSTs JSON to v1/import-urls with a 60 s timeout and no retries', async () => {
    const spy = jest
      .spyOn(HttpClient.prototype, 'request')
      .mockResolvedValue({ requirementId: 'r', rankedCandidates: [], skipped: [] });
    const client = new HttpAiServiceClient(config as never);
    const input = { requirementId: 'r', requirement: { title: 'Dev' }, urls: ['https://a.org/'] };

    await client.importUrls(input);

    expect(spy).toHaveBeenCalledWith({
      method: 'POST',
      path: 'v1/import-urls',
      body: input,
      timeoutMs: 60_000,
      maxRetries: 0,
    });
    spy.mockRestore();
  });

  it('importUrls is not retried when the upstream fails', async () => {
    const fetchFn = mockFetch();
    fetchFn.mockResolvedValue({ ok: false, status: 503, text: async () => '' });
    const client = new HttpAiServiceClient(config as never);
    await expect(
      client.importUrls({ requirementId: 'r', requirement: {}, urls: ['https://a.org/'] }),
    ).rejects.toMatchObject({ kind: 'HTTP', upstreamStatus: 503 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('uploadResumes forwards the source field and every file under "files"', async () => {
    const fetchFn = mockFetch();
    const body = { saved: [{ fileName: 'a.pdf', sha256: 'abc' }], duplicates: [], rejected: [] };
    fetchFn.mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify(body) });
    const client = new HttpAiServiceClient(config as never);

    const res = await client.uploadResumes({
      source: 'monster',
      files: [
        { fileName: 'a.pdf', content: Buffer.from('%PDF'), contentType: 'application/pdf' },
        { fileName: 'b.md', content: Buffer.from('# CV'), contentType: 'text/markdown' },
      ],
    });

    expect(res).toEqual(body);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('http://ai.local/v1/resume-inbox');
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toBe('Bearer k');
    const form = init.body as FormData;
    expect(form.get('source')).toBe('monster');
    expect((form.getAll('files') as File[]).map((f) => f.name)).toEqual(['a.pdf', 'b.md']);
  });

  it('uploadResumes is not retried after a network failure', async () => {
    const fetchFn = mockFetch();
    fetchFn.mockRejectedValue(new TypeError('network down'));
    const client = new HttpAiServiceClient(config as never);
    await expect(
      client.uploadResumes({
        source: 'email',
        files: [{ fileName: 'a.pdf', content: Buffer.from('x') }],
      }),
    ).rejects.toMatchObject({ kind: 'NETWORK' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
