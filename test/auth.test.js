import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { Reference, createApp } from '../app.js';
import { authConfig } from '../auth.js';

// Exercise the installed SDK, replacing only the remote provider and database.
const issuer = 'https://margin-test.invalid/';
const client = 'margin-test';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

async function fixture(t, configured = true, collection = null, ai = null, readPage) {
  let nonce;
  const config = configured ? authConfig({
    AUTH0_BASE_URL: 'http://127.0.0.1:5051', AUTH0_DOMAIN: new URL(issuer).host,
    AUTH0_CLIENT_ID: client, AUTH0_CLIENT_SECRET: 'test-only', AUTH0_SECRET: randomBytes(32).toString('hex'),
  }) : null;
  if (config) config.customFetch = async (url, options) => {
    const path = new URL(url).pathname;
    if (path === '/.well-known/openid-configuration') return Response.json({
      issuer, authorization_endpoint: issuer + 'authorize', token_endpoint: issuer + 'oauth/token',
      jwks_uri: issuer + 'keys', id_token_signing_alg_values_supported: ['RS256'],
      response_types_supported: ['code'], subject_types_supported: ['public'],
    });
    if (path === '/keys') return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'demo', alg: 'RS256' }] });
    assert.equal(path, '/oauth/token');
    const code = new URLSearchParams(options.body).get('code');
    const iat = Math.floor(Date.now() / 1000);
    const claims = { iss: issuer, sub: 'test|' + code, aud: client, iat, exp: iat + 600,
      nickname: code, email: code + '@example.com', nonce };
    const content = encode({ alg: 'RS256', kid: 'demo' }) + '.' + encode(claims);
    const id_token = content + '.' + sign('sha256', Buffer.from(content), privateKey).toString('base64url');
    return Response.json({ id_token, access_token: 'test-only', token_type: 'Bearer', expires_in: 600 });
  };
  const calls = [];
  const model = {
    find(query) { calls.push(query); return { sort: () => ({ lean: () => [] }) }; },
    create(record) { calls.push(record); return record; },
    findOneAndUpdate(query) { calls.push(query); return null; },
    updateOne(query) { calls.push(query); },
  };
  const server = createApp({ config, ai, readPage, database: async () => {}, model: collection || model }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const cookies = new Map();
  let key;
  async function request(path, method = 'GET', body, override = {}) {
    const headers = { origin: config?.baseURL || origin, cookie: [...cookies].map(([k,v]) => k+'='+v).join('; ') };
    if (key) headers['X-Margin-Library'] = key;
    Object.assign(headers, override);
    if (body) headers['content-type'] = 'application/json';
    const r = await fetch(origin + '/api/' + path, { method, headers, redirect:'manual', body: JSON.stringify(body) });
    for (const cookie of r.headers.getSetCookie()) {
      const [k,v] = cookie.split(';')[0].split('=');
      if (v) cookies.set(k,v); else cookies.delete(k);
    }
    return r;
  }
  async function authorize(route, name) {
    const r = await request('auth/' + route);
    assert.equal(r.status, 302);
    const url = new URL(r.headers.get('location'));
    assert.equal(url.origin + url.pathname, issuer + 'authorize');
    const p = url.searchParams;
    assert.equal(p.get('screen_hint'), route === 'signup' ? 'signup' : null);
    assert.equal(p.get('redirect_uri'), config.baseURL + '/api/auth/callback');
    assert.equal(p.get('response_type'), 'code');
    nonce = p.get('nonce') || undefined;
    const cb = await request('auth/callback?' + new URLSearchParams({ code: name, state: p.get('state') }));
    assert.equal(cb.status, 302);
    assert.ok(cb.headers.getSetCookie().some(c => c.startsWith('marginP3=') && c.includes('HttpOnly')));
    const session = await request('auth/session');
    assert.equal(session.headers.get('cache-control'), 'no-store');
    const { libraryKey, ...account } = await session.json();
    assert.ok(libraryKey);
    key = libraryKey;
    assert.deepEqual(account, { configured:true, ...(ai && {aiEnabled:true}), user:{ name, email:name+'@example.com' } });
  }
  return {request, authorize, calls};
}
test('Unconfigured preview never opens the private library', async t => {
  const { request } = await fixture(t,false);
  assert.deepEqual(await (await request('auth/session')).json(), {configured:false, user:null});
  assert.equal((await request('auth/login')).status,503);
  assert.equal((await request('references')).status,401);
});
test('Guests cannot read or change references', async t => {
  const { request, calls } = await fixture(t);
  for (const method of ['GET','POST','PUT','DELETE']) assert.equal((await request('references',method)).status,401);
  assert.equal(calls.length,0);
});
test('Signup requests the signup screen and a callback opens a session', async t => {
  const {authorize} = await fixture(t);
  await authorize('signup','alex');
});
test('Login, sign out through Auth0, and return to guest access', async t => {
  const {authorize,request} = await fixture(t);
  await authorize('login','cam');
  const logout = await request('auth/logout','POST');
  assert.equal(logout.status,302);
  const url = new URL(logout.headers.get('location'));
  assert.equal(url.origin + url.pathname, issuer+'v2/logout');
  assert.equal(url.searchParams.get('returnTo'),'http://127.0.0.1:5051/');
  assert.equal((await (await request('auth/session')).json()).user,null);
  assert.equal((await request('references')).status,401);
});
test('An incomplete callback returns to a readable error without signing in', async t => {
  const { request } = await fixture(t);
  const r = await request('auth/callback?error=access_denied');
  assert.equal(r.headers.get('location'),'/?authError=login');
  assert.equal((await (await request('auth/session')).json()).user,null);
});
test('The session supplies ownership for reads, saves, edits, removal and undo', async t => {
  const {authorize,request,calls} = await fixture(t);
  await authorize('login','sam');
  const ref = 'references/1234567890abcdef12345678';
  const data = { title:'Test', url:'https://example.com', category:'Typography', note:'A note', ownerId:'other', __v:0 };
  await request('references');
  await request('references','POST',data);
  await request(ref,'PUT',data);
  await request(ref,'DELETE');
  await request(ref+'/restore','POST');
  assert.deepEqual(calls.map(row=>row.ownerId),Array(5).fill('test|sam'));
});
test('A stale tab or a different origin cannot write to the current library', async t => {
  const { authorize, request, calls } = await fixture(t);
  await authorize('login','jo');
  assert.equal((await request('references','POST',{}, {'X-Margin-Library':'stale'})).status,412);
  assert.equal((await request('references','POST',{}, {origin:'https://other.invalid'})).status,403);
  assert.equal(calls.length,0);
});
test('Two simulated identities keep separate notes in MongoDB across sessions', { skip: !process.env.MONGODB_URI }, async t => {
  const db = await mongoose.createConnection(process.env.MONGODB_URI, {
    dbName:'margin_p3', serverSelectionTimeoutMS:8000
  }).asPromise();
  const name = 'test_' + randomBytes(12).toString('hex');
  // Only the collection created by this test is eligible for cleanup.
  let records;
  t.after(async () => {
    try {
      if (!records) return;
      await records.drop();
      assert.equal(await db.db.listCollections({ name }, { nameOnly:true }).hasNext(), false);
      t.diagnostic('Temporary test collection removed.');
    } finally { await db.close(); }
  });
  records = await db.db.createCollection(name);
  const model = db.model('TestReference', Reference.schema, name);
  assert.equal(model.collection.name,name);
  const a = await fixture(t,true,model);
  const b = await fixture(t,true,model);
  const list = async client => (await client.request('references')).json();
  await a.authorize('login','alex');
  await b.authorize('login','sam');
  const data = { title:'Type study', url:'https://fonts.google.com/knowledge', category:'Typography',
    project:'Catalogue', note:'Keep the narrow title.', ownerId:'test|sam' };
  const post = (client, body) => client.request('references','POST',body);
  assert.equal((await post(a,{...data,url:'invalid'})).status,400);
  assert.equal((await post(a,{...data,note:{}})).status,400);
  assert.equal((await post(a,{...data,note:'x'.repeat(1201)})).status,400);
  const sharp=(await import('sharp')).default;
  const thumb=await sharp({create:{width:32,height:24,channels:3,background:'coral'}}).webp().toBuffer();
  assert.equal((await post(a,{...data,preview:'invalid'})).status,400);
  assert.equal(await records.countDocuments(), 0);
  const saved = await post(a,{...data,preview:'data:image/webp;base64,'+thumb.toString('base64')});
  assert.equal(saved.status,201);
  const row = await saved.json();
  assert.ok(!('ownerId' in row));
  const path = 'references/' + row._id;
  assert.equal(row.hasPreview,true);
  assert.equal('preview' in (await list(a))[0],false);
  assert.equal((await b.request(path+'/preview')).status,404);
  assert.match((await (await a.request(path+'/preview')).json()).preview,/^data:image\/webp;base64,/);
  assert.deepEqual(await list(b),[]);
  assert.equal((await post(b,{...data,note:'Check the small captions.'})).status,201);
  // Read the stored documents directly, independent of Express responses and
  // Mongoose's JSON transform (which deliberately hides ownerId and preview).
  const readPair = () => records.find({}).sort({ownerId:1}).toArray();
  const [alex,sam] = await readPair();
  assert.deepEqual([alex.ownerId,sam.ownerId],['test|alex','test|sam']);
  assert.equal(alex._id.toHexString(),row._id);
  assert.notEqual(alex._id.toHexString(),sam._id.toHexString());
  assert.equal(alex.url,data.url);
  assert.equal(sam.url,data.url);
  assert.equal(sam.note,'Check the small captions.');
  assert.equal(sam.deletedAt,null);
  assert.equal(sam.__v,0);
  assert.match(alex.preview,/^data:image\/webp;base64,/);
  async function checkpoint(action,note,version,removed) {
    const docs = await readPair();
    assert.equal(docs.length,2);
    const [current,other] = docs;
    assert.deepEqual(other,sam);
    assert.ok(current._id.equals(alex._id));
    assert.equal(current.ownerId,alex.ownerId);
    assert.equal(current.note,note);
    assert.equal(current.preview,alex.preview);
    assert.equal(current.__v,version);
    if (removed) assert.ok(current.deletedAt instanceof Date);
    else assert.equal(current.deletedAt,null);
    const active = await records.countDocuments({deletedAt:null});
    assert.equal(active,removed ? 1 : 2);
    const evidence = docs.map(({ownerId,note,__v,deletedAt}) => ({ownerId,note,__v,deletedAt}));
    t.diagnostic('MongoDB ' + JSON.stringify({action,active,rows:evidence}));
    return docs;
  }
  await checkpoint('Save both',data.note,0,false);
  const edit = {...data,note:'Try a narrower title.',__v:row.__v};
  assert.equal((await b.request(path,'PUT',edit)).status,409);
  assert.equal((await b.request(path,'DELETE')).status,204);
  assert.deepEqual(await checkpoint('Sam tries to edit and remove Alex’s copy',data.note,0,false),[alex,sam]);
  assert.equal((await list(a))[0].note,data.note);
  assert.equal((await a.request(path,'PUT',edit)).status,200);
  assert.equal((await a.request(path,'PUT',edit)).status,409);
  await checkpoint('Alex edits',edit.note,1,false);
  assert.equal((await a.request(path,'DELETE')).status,204);
  const removed = await checkpoint('Alex removes',edit.note,2,true);
  assert.deepEqual(await list(a),[]);
  assert.equal((await a.request(path+'/preview')).status,404);
  assert.equal((await b.request(path+'/restore','POST')).status,404);
  assert.deepEqual(await checkpoint('Sam tries Undo',edit.note,2,true),removed);
  assert.equal((await a.request(path+'/restore','POST')).status,200);
  const restored = await checkpoint('Alex uses Undo',edit.note,3,false);
  await a.request('auth/logout','POST');
  assert.equal((await a.request('references')).status,401);
  const returning = await fixture(t,true,model);
  await returning.authorize('login','alex');
  assert.equal((await returning.request(path+'/preview')).status,200);
  assert.deepEqual((await list(returning)).map(x=>x.note),[edit.note]);
  assert.deepEqual((await list(b)).map(x=>x.note),['Check the small captions.']);
  assert.deepEqual(await checkpoint('Alex signs back in',edit.note,3,false),restored);

  const minimal = { url:'https://example.org/colour-study', category:'Editorial' };
  const quick = await post(returning, minimal);
  assert.equal(quick.status,201);
  const entry = await quick.json();
  assert.deepEqual([entry.title,entry.note,entry.project],['Colour study','','']);
  const target = 'references/' + entry._id;
  const change = async fields => {
    const response = await returning.request(target,'PUT',{...minimal,title:entry.title,...fields});
    assert.equal(response.status,200);
    return response.json();
  };
  assert.equal((await change({__v:0,note:'Try this palette'})).note,'Try this palette');
  assert.equal((await change({__v:1})).note,'Try this palette');
  assert.equal((await change({__v:2,note:'  '})).note,'');
  await returning.request('auth/logout','POST');
  const again = await fixture(t,true,model);
  await again.authorize('login','alex');
  assert.equal((await list(again)).find(x=>x._id===entry._id).note,'');
  assert.equal((await list(b)).length,1);
  t.diagnostic('Quick save, add, preserve, clear and sign back in passed.');
});
test('Registration configuration returns only public identifiers and Google opens via the issuer', async t=>{
  const {request} = await fixture(t);
  const registration = await request('auth/registration');
  assert.deepEqual(await registration.json(),{issuer:issuer.slice(0,-1),clientId:client});
  const google = new URL((await request('auth/google')).headers.get('location'));
  assert.equal(google.origin, new URL(issuer).origin);
  assert.equal(google.searchParams.get('connection'),'google-oauth2');
  assert.equal((await request('preview','POST',{url:'https://example.org/'})).status,401);
  assert.equal((await request('references/1234567890abcdef12345678/preview')).status,401);
});

test('Semantic search scopes candidates to this session and rejects guest AI calls', async t=>{
  const model={find(filter){
    assert.deepEqual(filter,{ownerId:'test|alex',deletedAt:null});
    return {select:()=>({lean:async()=>[{_id:'owned',title:'Flora'}]})};
  }};
  const ai={embed:async texts=>texts.map(()=>[1,0])};
  const {authorize,request}=await fixture(t,true,model,ai);
  for (const path of ['suggest','references/semantic']) assert.equal((await request(path,'POST',{})).status,401);
  await authorize('login','alex');
  const response=await request('references/semantic','POST',{query:'blue',ownerId:'test|sam'});
  assert.deepEqual(await response.json(),{ids:['owned']});
});

test('Suggestions are opt-in, never send a designer note, and tolerate unavailable AI',async t=>{
  const page={title:'Flora',description:'Blue flowers'};
  const input={url:'https://example.org/',note:'private'};
  let calls=0;
  const ai={suggest(data){assert.deepEqual(data,page);calls++;
    if(calls===1) return {title:'Flora',category:'Editorial',description:'Blue petals'};
    throw Error('private provider error');
  }};
  const {authorize,request}=await fixture(t,true,null,ai,async()=>page);
  await authorize('login','alex');
  await request('preview','POST',input);
  assert.equal(calls,0);
  const result=await request('suggest','POST',input);
  assert.equal(result.status,200);
  assert.equal((await result.json()).category,'Editorial');
  const failure=await request('suggest','POST',input);
  assert.equal(failure.status,503);
  assert.doesNotMatch(await failure.text(),/private/);
});

test('AI reads the selected screenshot without fetching the link or sending other fields',async t=>{
  const sharp=(await import('sharp')).default;
  const jpg=await sharp({create:{width:40,height:60,channels:3,background:'orange'}}).jpeg().toBuffer();
  const preview='data:image/jpeg;base64,'+jpg.toString('base64');
  let seen;
  const ai={suggest(data){seen=data;return {title:'Orange Type Poster',category:'Typography',description:'Orange background'};}};
  const {authorize,request}=await fixture(t,true,null,ai,async()=>{throw Error('unexpected fetch');});
  await authorize('login','alex');
  const input={url:'https://example.org/',preview,note:'private',project:'private'};
  assert.equal((await request('suggest','POST',input)).status,200);
  assert.deepEqual(Object.keys(seen),['preview']);
  assert.match(seen.preview,/^data:image\/webp;base64,/);
  assert.equal((await request('suggest','POST',{...input,preview:'not an image'})).status,400);
});
