import { SignJWT, jwtVerify } from 'jose';
import { editorOrigin } from './src/site.mjs';

const bytes = value => new TextEncoder().encode(value);
const name = '__Host-editor';
export async function digest(password, salt) {
  const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, ['deriveBits']);
  const hash = await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', iterations:100000, salt:bytes(salt)},key,256);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
}

export async function session(request, env) {
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-editor=([^;]+)/)?.[1];
  if (!token || !env.SESSION_KEY || !env.EDITOR_EMAIL) return false;
  try {
    await jwtVerify(token, bytes(env.SESSION_KEY), {algorithms:['HS256'], audience:editorOrigin,
      subject:'editor', requiredClaims:['exp','iat'], maxTokenAge:'8h'});
    return true;
  } catch { return false; }
}

export async function authenticate(request, env, logout) {
  const reply = status => new Response(null,{status,headers:{'Cache-Control':'no-store'}});
  if (request.method !== 'POST' || request.headers.get('origin') !== editorOrigin ||
      request.headers.get('content-type') !== 'application/json') return reply(403);
  const response = reply(204);
  let token = '';
  if (!logout) {
    if (!env.SESSION_KEY || !env.PASSWORD_HASH || !env.EDITOR_EMAIL || !env.LOGIN_LIMIT) return reply(503);
    const limit = await env.LOGIN_LIMIT.limit({key: request.headers.get('CF-Connecting-IP') || 'local'});
    if (!limit.success) return reply(429);
    if (Number(request.headers.get('content-length')) > 2048) return reply(400);
    const body = await request.json().catch(()=>null);
    if (typeof body?.password !== 'string' || body.password.length > 256) return reply(400);
    const [salt, hash] = env.PASSWORD_HASH.split('.');
    const actual = await digest(body.password, salt);
    let diff = actual.length ^ hash.length;
    for (let i=0; i<actual.length; i++) diff |= actual.charCodeAt(i) ^ hash.charCodeAt(i);
    if (diff || body.email?.toLowerCase?.() !== env.EDITOR_EMAIL.toLowerCase()) return reply(401);
    token = await new SignJWT({}).setProtectedHeader({alg:'HS256'}).setSubject('editor')
      .setAudience(editorOrigin).setIssuedAt().setExpirationTime('8h').sign(bytes(env.SESSION_KEY));
  }
  response.headers.set('Set-Cookie',name+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+(logout?0:28800));
  return response;
}
