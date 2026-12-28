import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { resetRateLimit } from '../lib/rate-limit';

const DELAY = 100;
const events: string[] = [];

function fake<T>(name: string, value: T) {
  return vi.fn(async () => {
    events.push(`start:${name}`);
    await new Promise((resolve) => setTimeout(resolve, DELAY));
    events.push(`end:${name}`);
    return value;
  });
}

const llm = {
  parseResumeText: fake('resume', { name: 'resume' }),
  extractJobDescription: fake('jd', { name: 'jd' }),
  calculateMatchScore: fake('score', { overallScore: 50 }),
  analyzeResumeGaps: fake('gaps', [{ name: 'gap' }]),
};
vi.mock('../lib/llm', () => llm);

const { POST } = await import('../app/api/tailor/analyze/route');

function request(body: unknown, client = '1.1.1.1') {
  return new NextRequest('http://localhost/api/tailor/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': client },
    body: JSON.stringify(body),
  });
}

const valid = { resumeText: 'resume', jobDescription: 'job' };

describe('POST /api/tailor/analyze', () => {
  beforeEach(() => {
    events.length = 0;
    resetRateLimit();
    vi.clearAllMocks();
  });

  it('runs each independent pair concurrently and passes results through', async () => {
    const started = performance.now();
    const response = await POST(request(valid));
    const elapsed = performance.now() - started;

    expect(await response.json()).toEqual({
      originalResume: { name: 'resume' },
      targetJobDescription: { name: 'jd' },
      originalScore: { overallScore: 50 },
      identifiedGaps: [{ name: 'gap' }],
    });
    expect(events.slice(0, 2)).toEqual(['start:resume', 'start:jd']);
    expect(events.slice(4, 6)).toEqual(['start:score', 'start:gaps']);
    expect(llm.calculateMatchScore).toHaveBeenCalledWith({ name: 'resume' }, { name: 'jd' });
    expect(llm.analyzeResumeGaps).toHaveBeenCalledWith({ name: 'resume' }, { name: 'jd' });
    // Two waits of DELAY rather than four.
    expect(elapsed).toBeLessThan(DELAY * 3);
    console.log(`analyze route with ${DELAY}ms simulated LLM calls: ${elapsed.toFixed(0)}ms`);
  });

  it('returns 500 with the message when one call fails', async () => {
    llm.extractJobDescription.mockRejectedValueOnce(new Error('groq down'));
    const response = await POST(request(valid));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'groq down' });
    expect(llm.calculateMatchScore).not.toHaveBeenCalled();
  });

  it('rejects oversized input without calling the LLM', async () => {
    const response = await POST(request({ ...valid, resumeText: 'a'.repeat(30_001) }));
    expect(response.status).toBe(413);
    expect(llm.parseResumeText).not.toHaveBeenCalled();
  });

  it('limits each client and tells it when to retry', async () => {
    for (let i = 0; i < 12; i++) expect((await POST(request(valid))).status).toBe(200);
    const limited = await POST(request(valid));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect((await POST(request(valid, '2.2.2.2'))).status).toBe(200);
  }, 10_000);

  it('limits total requests even when the client address changes', async () => {
    await Promise.all(Array.from({ length: 40 }, (_, i) => POST(request(valid, `10.0.0.${i}`))));
    expect((await POST(request(valid, '10.0.1.1'))).status).toBe(429);
  });

  it('does not count rejected requests', async () => {
    for (let i = 0; i < 50; i++) await POST(request({ resumeText: '', jobDescription: '' }));
    expect((await POST(request(valid))).status).toBe(200);
  });
});
