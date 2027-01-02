// Zero-Dependency HTTP, CORS, Origin-CSRF, Loopback Auth & Outbound SSRF Guardrails
// Shared by `server/agentServer.mjs` and `server/anchor/anchorAgent.mjs`.

import crypto from 'node:crypto';
import dns from 'node:dns';
import net from 'node:net';

export function isLoopbackAddress(rawAddr) {
  const addr = String(rawAddr || '').trim().toLowerCase();
  if (!addr) return false;
  if (addr === '127.0.0.1' || addr === '::1' || addr === 'localhost' || addr === '::ffff:127.0.0.1') return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(addr)) return true;
  if (/^::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(addr)) return true;
  return false;
}

export function isAllowedCorsOrigin(origin, reqHost = '', { extraOrigins = process.env.ARENA_ALLOWED_ORIGINS || '' } = {}) {
  const orig = String(origin || '').trim();
  if (!orig) return true; // Non-browser / same-origin non-CORS request
  if (orig === 'null') return false; // Sandboxed iframe / file:// origin blocked for write/CORS
  let parsed;
  try {
    parsed = new URL(orig);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  // Same host as request's Host header
  const cleanReqHost = String(reqHost || '').trim().toLowerCase();
  if (cleanReqHost && parsed.host.toLowerCase() === cleanReqHost) return true;

  // Loopback browser dev/OBS origins (localhost / 127.0.0.1 / [::1])
  const hostNoBracket = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (isLoopbackAddress(hostNoBracket)) return true;

  // Explicit operator allowlist (comma-separated origins)
  const extras = String(extraOrigins || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  if (extras.includes(orig.toLowerCase()) || extras.includes(parsed.origin.toLowerCase())) return true;

  return false;
}

export function buildCorsHeaders(req, { extraOrigins } = {}) {
  const origin = String(req?.headers?.origin || '').trim();
  const base = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Bridge-Token, Mcp-Session-Id, Accept',
  };
  if (origin && isAllowedCorsOrigin(origin, req?.headers?.host, { extraOrigins })) {
    base['Access-Control-Allow-Origin'] = origin;
  }
  return base;
}

export function extractAuthToken(req, urlObj = null) {
  const hdr = String(req?.headers?.['x-bridge-token'] || '').trim();
  if (hdr) return hdr;
  const auth = String(req?.headers?.authorization || '').trim();
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const qTok = urlObj?.searchParams?.get?.('token');
  if (qTok) return String(qTok).trim();
  return '';
}

const PROXY_FORWARD_HEADERS = ['x-forwarded-for', 'forwarded', 'x-real-ip', 'cf-connecting-ip'];

export function hasProxyForwardHeaders(req) {
  const hdrs = req?.headers;
  if (!hdrs) return false;
  return PROXY_FORWARD_HEADERS.some(h => Boolean(hdrs[h]));
}

function constantTimeTokenEqual(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Two-tier write authorization:
//   - admin=true  (/channel, /anchor/config, /anchor/memory, /bridge/*):
//       if bridgeToken configured -> ALWAYS require valid token (even from loopback)
//       if bridgeToken unset      -> ONLY allow direct non-proxied loopback remoteAddress
//   - admin=false (match creation/control/delete, /anchor/trigger, /viewers, /mcp, WS writes):
//       if valid bridgeToken supplied -> allow (constant-time compare)
//       if requireToken=true or reverse-proxy headers present -> NEVER trust loopback remoteAddress
//       else allow ONLY direct non-proxied loopback remoteAddress (non-loopback -> 401!)
export function isRequestWriteAuthorized(req, { bridgeToken = null, admin = false, urlObj = null, requireToken = false } = {}) {
  const supplied = extractAuthToken(req, urlObj);
  if (bridgeToken && constantTimeTokenEqual(supplied, bridgeToken)) return true;
  if ((admin && bridgeToken) || requireToken) return false;
  if (hasProxyForwardHeaders(req)) return false;
  return isLoopbackAddress(req?.socket?.remoteAddress);
}

function extractEmbeddedIpv4FromIpv6(host) {
  if (!net.isIPv6(host)) return null;
  const mPrefix = host.match(/^(?:::ffff:0:|::ffff:|64:ff9b::|64:ff9b:1::|::)(.+)$/i);
  if (!mPrefix) return null;
  const tail = mPrefix[1];
  if (net.isIPv4(tail)) return tail;
  const mHex = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (!mHex) return null;
  const hi = parseInt(mHex[1], 16);
  const lo = parseInt(mHex[2], 16);
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

function isBlockedSsrfHost(rawHostname, allowedHostsSet) {
  const host = String(rawHostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return 'Empty hostname';
  if (allowedHostsSet.has(host)) return null;

  // Block cloud metadata FQDNs explicitly
  if (
    host === 'metadata.google.internal'
    || host === 'metadata.goog'
    || host === 'metadata.azure.internal'
    || host === 'instance-data'
  ) {
    return `Blocked cloud metadata host "${host}"`;
  }

  // Block decimal / hex / octal single-integer IP obfuscation (e.g., http://2852039166/ -> 169.254.169.254)
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) {
    return `Blocked obfuscated numeric IP host "${host}"`;
  }

  // Normalize IPv4 & IPv6-embedded IPv4 (::ffff:*, ::ffff:0:*, ::*, 64:ff9b::*)
  const ipv4 = net.isIPv4(host) ? host : extractEmbeddedIpv4FromIpv6(host);

  if (ipv4) {
    const [a, b] = ipv4.split('.').map(Number);
    // Block unspecified 0.0.0.0/8 & cloud metadata / link-local 169.254.0.0/16 & CGNAT metadata 100.100.100.200 (Alibaba)
    if (a === 0) return `Blocked unspecified IP "${ipv4}"`;
    if (a === 169 && b === 254) return `Blocked link-local / cloud metadata IP "${ipv4}"`;
    if (ipv4 === '100.100.100.200') return `Blocked cloud metadata IP "${ipv4}"`;
    return null;
  }

  if (net.isIPv6(host)) {
    if (host === '::' || host === '0:0:0:0:0:0:0:0') return `Blocked unspecified IPv6 "${host}"`;
    if (/^fe[89ab][0-9a-f]:/i.test(host)) return `Blocked link-local IPv6 "${host}"`;
    if (/^f[cd][0-9a-f]{2}:/i.test(host)) return `Blocked unique-local / IMDS IPv6 "${host}"`;
    return null;
  }

  return null;
}

// Validates outbound LLM baseUrl against SSRF metadata/link-local/IMDS targets while preserving public APIs & LAN Ollama/vLLM.
export function validateOutboundLlmUrl(rawUrl, { allowedHosts = process.env.ANCHOR_ALLOWED_HOSTS || '' } = {}) {
  const str = String(rawUrl || '').trim();
  if (!str) return { ok: true, url: '' };
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    return { ok: false, error: 'Invalid LLM baseUrl format' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: `Unsupported LLM URL protocol: ${parsed.protocol}` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'LLM baseUrl must not embed credentials' };
  }
  const allowSet = new Set(
    String(allowedHosts || '')
      .split(/[,，\s]+/)
      .map(s => s.trim().toLowerCase().replace(/\.+$/, ''))
      .filter(Boolean),
  );
  const blockReason = isBlockedSsrfHost(parsed.hostname, allowSet);
  if (blockReason) return { ok: false, error: blockReason };
  return { ok: true, url: str };
}

// Async DNS-resolving SSRF check (blocks DNS records pointing to cloud metadata / link-local / IMDS IPv6).
export async function validateOutboundLlmUrlWithDns(
  rawUrl,
  { allowedHosts = process.env.ANCHOR_ALLOWED_HOSTS || '', lookupFn = null } = {},
) {
  const syncCheck = validateOutboundLlmUrl(rawUrl, { allowedHosts });
  if (!syncCheck.ok || !syncCheck.url) return syncCheck;
  let parsed;
  try {
    parsed = new URL(syncCheck.url);
  } catch {
    return { ok: false, error: 'Invalid LLM baseUrl format' };
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.+$/, '');
  const allowSet = new Set(
    String(allowedHosts || '')
      .split(/[,，\s]+/)
      .map(s => s.trim().toLowerCase().replace(/\.+$/, ''))
      .filter(Boolean),
  );
  if (allowSet.has(host) || net.isIP(host) || host === 'localhost') return syncCheck;

  const resolver = lookupFn || ((h) => dns.promises.lookup(h, { all: true, verbatim: true }));
  let records;
  try {
    records = await resolver(host);
  } catch {
    return { ok: false, error: `DNS lookup failed for "${host}"` };
  }
  for (const rec of Array.isArray(records) ? records : []) {
    const addr = typeof rec === 'string' ? rec : rec?.address;
    if (!addr) continue;
    const reason = isBlockedSsrfHost(addr, allowSet);
    if (reason) return { ok: false, error: `Resolved IP rejected (${reason})` };
  }
  return syncCheck;
}

export const STATIC_MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ico': 'image/x-icon',
});

export const PUBLIC_STATIC_PREFIXES = Object.freeze([
  '/src/', '/assets/', '/css/', '/vendor/', '/dist/', '/packages/', '/games/', '/apps/', '/examples/',
]);

export const PUBLIC_STATIC_FILES = new Set([
  '/index.html', '/manifest.webmanifest', '/favicon.ico', '/favicon.svg', '/sw.js',
]);

const BLOCKED_STATIC_BASENAMES = new Set(['kernel.yaml', 'KERNEL.md', 'CREDITS.md']);

export function isAllowedPublicStaticPath(normWebPath) {
  if (typeof normWebPath !== 'string' || !normWebPath.startsWith('/')) return false;
  const segments = normWebPath.split('/').filter(Boolean);
  if (!segments.length) return false;
  if (segments.some(seg => seg === '.' || seg === '..' || seg.startsWith('.') || seg === 'tests')) return false;
  if (BLOCKED_STATIC_BASENAMES.has(segments[segments.length - 1])) return false;
  return PUBLIC_STATIC_FILES.has(normWebPath) || PUBLIC_STATIC_PREFIXES.some(p => normWebPath.startsWith(p));
}
