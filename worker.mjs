import { createRemoteJWKSet, jwtVerify } from 'jose';
import { GitHubClient, ConflictError } from './src/github.mjs';
import { site, editorOrigin } from './src/site.mjs';

let keys;
export async function authorized(request, env, keySet) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  const issuer = env.ACCESS_ISSUER;
  if (!token || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)
      || !env.ACCESS_AUD || !env.EDITOR_EMAIL) return false;
  try {
    const jwks = keySet ?? (keys ??= createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs')));
    const { payload } = await jwtVerify(token, jwks, {
      issuer, audience: env.ACCESS_AUD, algorithms: ['RS256'], requiredClaims: ['exp', 'sub', 'email']
    });
    return payload.type === 'app' && payload.email.toLowerCase() === env.EDITOR_EMAIL.toLowerCase();
  } catch { return false; }
}

function json(status, data = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function handle(request, env, keySet, upstream = fetch) {
  const url = new URL(request.url);
  if (url.origin !== editorOrigin || !await authorized(request, env, keySet)) return json(403);
  if (url.pathname === '/' || url.pathname.startsWith('/assets/')) {
    const asset = await env.ASSETS.fetch(request);
    const response = new Response(asset.body, asset);
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; connect-src 'self' https://alumappel.github.io; style-src 'self' 'unsafe-inline'");
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  }
  if (url.pathname !== '/api/content') return json(404);
  if (!env.GITHUB_TOKEN) return json(503);
  const client = new GitHubClient(site, env.GITHUB_TOKEN, (target, options) => {
    options.headers['User-Agent'] = 'enrichment-editor';
    return upstream(target, { ...options, redirect: 'error' });
  });
  try {
    if (request.method === 'GET') return json(200, await client.read());
    if (request.method !== 'POST') return json(405);
    if (request.headers.get('Origin') !== editorOrigin ||
        request.headers.get('Content-Type') !== 'application/json') return json(403);
    if (Number(request.headers.get('Content-Length')) > 65536) return json(413);
    const body = await request.text();
    if (body.length > 65536) return json(413);
    const { change, sha } = JSON.parse(body);
    if (!/^[a-f0-9]{40}$/.test(sha) || !/^publication-[a-f0-9-]{36}$/.test(change?.operationId)
        || !['item','course','synonym'].includes(change.kind) || typeof change.value?.id !== 'string'
        || typeof change.remove !== 'boolean') return json(400);
    change.timestamp = new Date().toISOString();
    return json(200, await client.publish(change, sha));
  } catch (error) {
    if (error instanceof ConflictError) return json(409, error.latest);
    return json(error instanceof SyntaxError ? 400 : 502);
  }
}

export default { fetch: (request, env) => handle(request, env) };
