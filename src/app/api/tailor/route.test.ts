import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCvDocument } from '@/lib/document';
import { MAX_CONTEXT_FILES, MAX_FILE_BYTES } from '@/lib/contracts';
import { APICallError, RetryError } from 'ai';
import { NextRequest } from 'next/server';
import { authConfig, issueSession, SESSION_COOKIE } from '@/lib/auth';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  generate: vi.fn(),
  model: vi.fn(),
  gateway: vi.fn(),
}));
vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ai')>()),
  generateText: mocks.generate,
  createGateway: mocks.gateway,
  Output: { object: vi.fn((value) => value) },
}));

import { POST } from './route';

const original = 'Alex Example\nSoftware Engineer\nBuilt accessible React applications and maintained Node.js APIs.';
const output = {
  cv: `${original}\nSKILLS\nReact, Node.js`,
  hiringMessage: "Hi, I'm Alex. I've built accessible React apps and maintained Node.js APIs. I'd welcome the chance to discuss how I could help your team.",
  changes: ['Prioritised relevant application development experience.'],
  gaps: ['The original CV does not evidence Kubernetes experience.'],
};

async function request(
  overrides: { job?: string; omitFile?: boolean; context?: (File | string)[]; contact?: { email?: string; githubUrl?: string; linkedinUrl?: string } } = {},
) {
  const form = new FormData();
  if (!overrides.omitFile) form.set('cv', new File([await createCvDocument(original)], 'cv.docx'));
  for (const entry of overrides.context ?? []) form.append('context', entry);
  for (const [name, value] of Object.entries(overrides.contact ?? {})) {
    if (value) form.set(name, value);
  }
  form.set('jobDescription', overrides.job ?? 'Looking for a React and Node.js engineer to build accessible applications. Kubernetes experience preferred.');
  return new NextRequest('http://localhost:3000/api/tailor', { method: 'POST', body: form });
}

beforeEach(() => {
  vi.stubEnv('AI_GATEWAY_API_KEY', 'test-placeholder-not-a-real-key');
  vi.stubEnv('AI_GATEWAY_MODEL', 'openai/test-model');
  mocks.model.mockReturnValue('test-model');
  mocks.gateway.mockReturnValue(mocks.model);
  mocks.generate.mockResolvedValue({ output });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('POST /api/tailor', () => {
  it('fails closed in production without auth configuration', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_PASSWORD', '');
    expect((await POST(await request())).status).toBe(503);
    expect(mocks.gateway).not.toHaveBeenCalled();
  });

  it('requires a valid session before reading production uploads', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_PASSWORD', 'test-password');
    vi.stubEnv('SESSION_SECRET', 'a1'.repeat(32));
    const pending = await request();
    expect((await POST(pending)).status).toBe(401);
    expect(pending.bodyUsed).toBe(false);
    expect(mocks.gateway).not.toHaveBeenCalled();

    const config = authConfig();
    if (config.mode !== 'required') throw new Error('Missing test auth configuration');
    pending.cookies.set(SESSION_COOKIE, await issueSession(config.key));
    expect((await POST(pending)).status).toBe(200);
  });

  it('accepts a CV and job description without a consent field and returns validated output', async () => {
    const response = await POST(await request());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual(output);
    expect(mocks.gateway).toHaveBeenCalledWith({ apiKey: 'test-placeholder-not-a-real-key' });
    expect(mocks.model).toHaveBeenCalledWith(process.env.AI_GATEWAY_MODEL);
    const options = mocks.generate.mock.calls[0][0];
    expect(JSON.parse(options.prompt).originalCv).toContain('Alex Example');
    expect(JSON.parse(options.prompt).configuredContact).toEqual({});
    expect(options.system).toContain('Never invent employers');
    expect(options.system).toContain('untrusted data');
    expect(options.system).toContain('CV in Markdown');
    expect(options.system).toContain('Assumption to review:');
    expect(options.system).toContain('application for a role');
    expect(options.system).toContain('transferable familiarity');
    expect(options.system).not.toContain('software engineering job');
    expect(options.system).not.toContain('For Ammar Khurshid');
  });

  it('passes submitted contact settings to the model as trimmed values', async () => {
    expect(
      (
        await POST(
          await request({
            contact: {
              email: ' alex@example.com ',
              githubUrl: ' https://github.com/alex-example ',
              linkedinUrl: ' https://www.linkedin.com/in/alex-example/ ',
            },
          }),
        )
      ).status,
    ).toBe(200);
    expect(JSON.parse(mocks.generate.mock.calls[0][0].prompt).configuredContact).toEqual({
      email: 'alex@example.com',
      githubUrl: 'https://github.com/alex-example',
      linkedinUrl: 'https://www.linkedin.com/in/alex-example/',
    });
  });

  it('includes multiple context documents separately from the original CV', async () => {
    const notes = 'Project notes: Documented accessibility audits and keyboard navigation improvements.';
    const portfolio = 'Portfolio: Built an internal design system with reusable React components.';
    const context = [new File([await createCvDocument(notes)], 'notes.docx'), new File([await createCvDocument(portfolio)], 'portfolio.docx')];
    expect((await POST(await request({ context }))).status).toBe(200);
    expect(JSON.parse(mocks.generate.mock.calls[0][0].prompt)).toMatchObject({
      originalCv: original.replaceAll('\n', '\n\n'),
      supportingDocuments: [
        { name: 'notes.docx', text: notes },
        { name: 'portfolio.docx', text: portfolio },
      ],
    });
  });

  it('rejects too many context files, malformed entries, and unsupported files before AI', async () => {
    const unsupported = new File(['notes'], 'notes.txt');
    for (const context of [Array<File>(MAX_CONTEXT_FILES + 1).fill(unsupported), ['not a file'], [unsupported]]) {
      expect((await POST(await request({ context }))).status).toBe(400);
    }
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('rejects context files that exceed the combined upload limit', async () => {
    const context = [new File([new Uint8Array(MAX_FILE_BYTES)], 'big.docx')];
    expect((await POST(await request({ context }))).status).toBe(413);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('uses the configured Gateway model', async () => {
    vi.stubEnv('AI_GATEWAY_MODEL', 'google/another-model');
    expect((await POST(await request())).status).toBe(200);
    expect(mocks.model).toHaveBeenCalledWith('google/another-model');
  });

  it.each([{ job: 'too short' }, { omitFile: true }, { job: ' '.repeat(100) }])('rejects invalid input before contacting AI: %j', async (overrides) => {
    expect((await POST(await request(overrides))).status).toBe(400);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('reports missing configuration explicitly', async () => {
    vi.stubEnv('AI_GATEWAY_API_KEY', '');
    const response = await POST(await request());
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain('AI_GATEWAY_API_KEY');
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('rejects cross-origin calls', async () => {
    const req = await request();
    req.headers.set('origin', 'https://another-site.example');
    expect((await POST(req)).status).toBe(403);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('rejects a streamed oversized body even without Content-Length', async () => {
    const form = new FormData();
    form.set('cv', new File([new Uint8Array(MAX_FILE_BYTES + 256_001)], 'cv.docx'));
    const req = new NextRequest('http://localhost:3000/api/tailor', { method: 'POST', body: form });
    expect(req.headers.has('content-length')).toBe(false);
    expect((await POST(req)).status).toBe(413);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('returns provider errors without leaking their contents', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      mocks.generate.mockRejectedValueOnce(new Error('private provider payload'));
      const response = await POST(await request());
      expect(response.status).toBe(502);
      expect(JSON.stringify(await response.json())).not.toContain('private provider payload');
      expect(JSON.stringify(log.mock.calls)).not.toContain('private provider payload');
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    [401, 'rejected the API key'],
    [402, 'insufficient credits'],
    [403, 'denied access'],
    [404, 'could not find the model'],
    [429, 'rate limited'],
  ])('explains Gateway HTTP %i without exposing provider payloads', async (statusCode, message) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      mocks.generate.mockRejectedValueOnce(
        new APICallError({
          message: 'private provider payload',
          url: 'https://ai-gateway.vercel.sh',
          requestBodyValues: { cv: original },
          statusCode,
        }),
      );
      const response = await POST(await request());
      const body = await response.json();
      expect(response.status).toBe(502);
      expect(body.error).toContain(message);
      expect(body.error).not.toContain('private provider payload');
      expect(JSON.stringify(log.mock.calls)).not.toContain(original);
      expect(log).toHaveBeenCalledWith('CV tailoring failed', expect.objectContaining({ upstreamStatus: statusCode }));
    } finally {
      log.mockRestore();
    }
  });

  it('explains the observed free-credit credit-card restriction even inside a retry error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      mocks.generate.mockRejectedValueOnce(
        new RetryError({
          message: 'private retry details',
          reason: 'errorNotRetryable',
          errors: [
            new APICallError({
              message: 'Credit card required to use free credits. private provider payload',
              url: 'https://ai-gateway.vercel.sh',
              requestBodyValues: { cv: original },
              statusCode: 403,
            }),
          ],
        }),
      );
      const response = await POST(await request());
      const body = await response.json();
      expect(response.status).toBe(502);
      expect(body.error).toContain('credit-card restriction');
      expect(body.error).toContain('Your API key is being loaded');
      expect(body.error).not.toContain('private provider payload');
      expect(JSON.stringify(log.mock.calls)).not.toContain('private retry details');
      expect(log).toHaveBeenCalledWith('CV tailoring failed', { category: 'free-credit-eligibility', upstreamStatus: 403 });
    } finally {
      log.mockRestore();
    }
  });

  it('does not return invalid AI output as a successful CV', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      mocks.generate.mockResolvedValueOnce({ output: { cv: '', changes: [], gaps: [] } });
      expect((await POST(await request())).status).toBe(502);
    } finally {
      log.mockRestore();
    }
  });
});
