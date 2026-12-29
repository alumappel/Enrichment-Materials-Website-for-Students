import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { generateKeyPair, SignJWT } from 'jose';
import { chromium } from 'playwright-core';
import { handle } from '../worker.mjs';
import { site, editorOrigin } from '../src/site.mjs';

const { privateKey, publicKey } = await generateKeyPair('RS256');
const env = {
  ACCESS_ISSUER: 'https://test.cloudflareaccess.com', ACCESS_AUD: 'test',
  EDITOR_EMAIL: 'teacher@example.org', GITHUB_TOKEN: crypto.randomUUID()
};
const sign = (extra = {}) => new SignJWT({ type: 'app', email: env.EDITOR_EMAIL,
  sub: 'teacher', iss: env.ACCESS_ISSUER, aud: 'test', exp: Math.floor(Date.now()/1000)+300, ...extra })
  .setProtectedHeader({ alg: 'RS256' }).sign(privateKey);
const jwt = await sign();
const api = editorOrigin + '/api/content';
const sha = 'a'.repeat(40);
const original = JSON.parse(await readFile('data/content.json'));
let saved;
function github(url, options) {
  assert.equal(new URL(url).pathname, '/repos/' + site.owner + '/' + site.repo + '/contents/data/content.json');
  assert.equal(options.headers.Authorization, 'Bearer ' + env.GITHUB_TOKEN);
  if (options.method === 'PUT') {
    const body = JSON.parse(options.body);
    assert.equal(body.sha, sha);
    assert.equal(body.branch, 'main');
    saved = JSON.parse(Buffer.from(body.content,'base64'));
    return Response.json({ content: { sha: 'b'.repeat(40) }, commit: { sha: 'c'.repeat(40) } });
  }
  return Response.json({ type:'file', sha, encoding:'base64', content:Buffer.from(JSON.stringify(original)).toString('base64') });
}
const request = (token, body, origin = editorOrigin, mock = github) => handle(new Request(api, {
  headers: { 'Cf-Access-Jwt-Assertion': token, origin, 'Content-Type': 'application/json' },
  method: body ? 'POST' : 'GET', body: JSON.stringify(body)
}), env, publicKey, mock);

test('reject missing, forged, expired, wrong account, audience, issuer and cross-origin writes', async () => {
  for (const token of ['', 'forged', await sign({exp:1}), await sign({email:'other@example.org'}),
    await sign({aud:'other'}), await sign({iss:'other'})]) {
    assert.equal((await request(token)).status,403);
  }
  assert.equal((await request(jwt, {}, 'https://other.example')).status,403);
  assert.equal((await request(jwt, {})).status,400);
});
test('stale version, read failure and lost acknowledgement', async () => {
  const change = { kind:'item', value:original.items[0], remove:false, operationId:'publication-'+crypto.randomUUID() };
  assert.equal((await request(jwt,{change,sha:'f'.repeat(40)})).status,409);
  const failure = await request(jwt, undefined, editorOrigin, () => new Response(env.GITHUB_TOKEN,{status:403}));
  assert.equal(failure.status,502);
  assert.equal(await failure.text(),'{}');
  let written = false;
  const result = await request(jwt,{change,sha},editorOrigin,(url,opts) => {
    if (opts.method === 'PUT') { written = true; throw new Error('lost'); }
    if (!written) return github(url,opts);
    return Response.json({type:'file',sha,encoding:'base64',content:Buffer.from(JSON.stringify({...original,revision:change.operationId})).toString('base64')});
  });
  assert.equal((await result.json()).recovered,true);
});
test('Chrome enters from Pages and publishes one edit using isolated responses', async () => {
  const browser = await chromium.launch({ channel:'chrome' });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => console.error(e.message));
    await page.route('**/*',async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.href === api) {
        const response = await request(jwt,req.postDataJSON() ?? undefined,req.headers().origin);
        return route.fulfill({status:response.status,json:await response.json()});
      }
      if (url.href === site.pagesUrl+'editor.html') return route.fulfill({path:'editor.html'});
      if (url.href.startsWith(site.pagesUrl+site.path)) return route.fulfill({json:saved || original, headers:{'Access-Control-Allow-Origin':'*'}});
      if (url.pathname === '/cdn-cgi/access/logout') return route.fulfill({body:'Logged out'}); if (url.origin !== editorOrigin) return route.abort();
      return route.fulfill({path:'.local/editor'+(url.pathname==='/'?'/index.html':url.pathname)});
    });
    await page.goto(site.pagesUrl+'editor.html');
    await page.waitForURL(editorOrigin+'/');
    await page.locator('button[aria-label^="עריכת "]').first().click();
    await page.locator('#item-title').fill('בדיקת שמירה מקומית');
    await page.locator('#publish-item').click();
    await page.locator('#publication-box').waitFor();
    assert.equal(saved.items.length,original.items.length);
    assert.equal(saved.items.filter((x,i)=>JSON.stringify(x)!==JSON.stringify(original.items[i])).length,1);
    assert.deepEqual(saved.courses,original.courses);
    assert.deepEqual(saved.synonymGroups,original.synonymGroups);
    await page.locator('#logout').click();
    await page.waitForURL('**/cdn-cgi/access/logout');
  } finally { await browser.close(); }
});
