const MAX_RESPONSE_SIZE = 5 * 1024 * 1024; // 5MB
const PDF_MAX_SIZE = 20 * 1024 * 1024; // 20MB for PDFs
const FETCH_TIMEOUT = 10_000; // 10s
const PDF_FETCH_TIMEOUT = 30_000; // 30s for PDFs
const USER_AGENT = 'MCPCiteFragment/1.0 (+https://github.com/ryo63-bot/mcp-cite-fragment)';

const ROBOTS_TIMEOUT = 5_000; // 5s
const robotsCache = new Map<string, { disallowedPaths: string[]; fetchedAt: number }>();
const ROBOTS_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Check if the given URL is disallowed by the site's robots.txt.
 * Returns true if the path is disallowed for our User-Agent (or *).
 * Never throws — returns false on any fetch/parse error.
 */
export async function isDisallowedByRobots(url: string): Promise<boolean> {
  try {
    const parsed = new URL(url);
    const origin = parsed.origin;

    // Check cache
    const cached = robotsCache.get(origin);
    if (cached && Date.now() - cached.fetchedAt < ROBOTS_CACHE_TTL) {
      return matchesDisallow(parsed.pathname, cached.disallowedPaths);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ROBOTS_TIMEOUT);

    try {
      const res = await fetch(`${origin}/robots.txt`, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT },
      });

      if (!res.ok) {
        // No robots.txt or error → assume allowed
        robotsCache.set(origin, { disallowedPaths: [], fetchedAt: Date.now() });
        return false;
      }

      const text = await res.text();
      const disallowedPaths = parseRobotsTxt(text);
      robotsCache.set(origin, { disallowedPaths, fetchedAt: Date.now() });
      return matchesDisallow(parsed.pathname, disallowedPaths);
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return false;
  }
}

function parseRobotsTxt(text: string): string[] {
  const lines = text.split('\n');
  const disallowed: string[] = [];
  let inRelevantBlock = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('#') || line === '') continue;

    const lower = line.toLowerCase();
    if (lower.startsWith('user-agent:')) {
      const agent = lower.slice('user-agent:'.length).trim();
      inRelevantBlock = agent === '*' || agent === 'textfragmentmcp';
    } else if (inRelevantBlock && lower.startsWith('disallow:')) {
      const path = line.slice('disallow:'.length).trim();
      if (path) disallowed.push(path);
    }
  }

  return disallowed;
}

function matchesDisallow(pathname: string, disallowedPaths: string[]): boolean {
  for (const pattern of disallowedPaths) {
    if (pattern === '/') return true;
    if (pathname.startsWith(pattern)) return true;
  }
  return false;
}

export function isPdfUrl(url: string): boolean {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    return pathname.endsWith('.pdf');
  } catch {
    return false;
  }
}

export async function fetchPage(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'ja,en',
        Accept: 'text/html',
      },
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    const contentLength = res.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_RESPONSE_SIZE) {
      throw new Error(`Response too large: ${contentLength} bytes`);
    }

    const html = await res.text();
    if (html.length > MAX_RESPONSE_SIZE) {
      throw new Error(`Response too large: ${html.length} chars`);
    }

    return html;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchPdf(url: string): Promise<Buffer> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PDF_FETCH_TIMEOUT);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/pdf',
      },
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    const contentLength = res.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > PDF_MAX_SIZE) {
      throw new Error(`PDF too large: ${contentLength} bytes`);
    }

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > PDF_MAX_SIZE) {
      throw new Error(`PDF too large: ${arrayBuf.byteLength} bytes`);
    }

    return Buffer.from(arrayBuf);
  } finally {
    clearTimeout(timeout);
  }
}
