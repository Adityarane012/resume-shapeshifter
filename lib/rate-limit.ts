/**
 * Fixed-window rate limit for the routes that spend Groq quota.
 *
 * Counters live in memory, so each server instance counts separately: this
 * slows abuse of a public demo, it is not a substitute for authentication.
 * The per-client key comes from X-Forwarded-For, which a caller can spoof.
 * The global limit caps the rate per instance, not the total: a patient caller
 * can still use up the daily quota.
 */
const WINDOW_MS = 60_000;

const counts = new Map<string, number>();
let windowStart = 0;

function limitFrom(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Returns a 429 response when over the limit, otherwise null. 0 disables a limit. */
export function rateLimit(request: Request, now = Date.now()): Response | null {
  if (now - windowStart >= WINDOW_MS) {
    counts.clear();
    windowStart = now;
  }

  const perClient = limitFrom('RATE_LIMIT_PER_CLIENT', 12);
  const global = limitFrom('RATE_LIMIT_GLOBAL', 40);
  const client = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const clientCount = counts.get(`client:${client}`) ?? 0;
  const globalCount = counts.get('global') ?? 0;

  if ((perClient && clientCount >= perClient) || (global && globalCount >= global)) {
    const retryAfter = Math.ceil((windowStart + WINDOW_MS - now) / 1000);
    return Response.json(
      { error: `Too many requests. Please try again in ${retryAfter} seconds.` },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } }
    );
  }

  counts.set(`client:${client}`, clientCount + 1);
  counts.set('global', globalCount + 1);
  return null;
}

/** Test helper. */
export function resetRateLimit(): void {
  counts.clear();
  windowStart = 0;
}

/** Upper bound for pasted resume or job description text, in characters. */
export const MAX_INPUT_CHARS = 30_000;
/** Upper bound for an uploaded resume file. Vercel rejects bodies near 4.5 MB. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
