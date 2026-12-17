import { linkTitle } from '../public/link-title.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { destination, extract } from '../preview.js';

test('A suggested title decodes entities and resolves a relative social image', () => {
  const tags=extract('<title>Fallback</title><meta content="Type &amp; Colour" property="og:title"><meta property="og:image" content="../cover.jpg">','https://example.org/a/post');
  assert.deepEqual(tags,{title:'Type & Colour',image:'https://example.org/cover.jpg'});
  assert.deepEqual(extract('<title>  My   page </title>','https://example.org'),{title:'My page'});
  assert.deepEqual(extract('<p>Nothing here</p>','https://example.org'),{title:''});
});
test('Only public web destinations are eligible, including after redirects', async () => {
  const addresses=(...values)=>async()=>values.map(address=>({address}));
  const ok=addresses('93.184.216.34');
  for (const source of ['file:///tmp/file','http://localhost/','http://127.0.0.1','https://example.org:9900','https://user@example.org/']) {
    await assert.rejects(destination(source,ok));
  }
  for (const ip of ['10.1.2.3','192.168.0.5','127.0.0.1','169.254.169.254','168.63.129.16','224.0.0.1']) {
    await assert.rejects(destination('https://example.org',addresses('93.184.216.34',ip)));
  }
  assert.equal((await destination('https://example.org',ok)).address,'93.184.216.34');
});

test('Untitled references use a heading, readable path or site without query data', () => {
  const html = '<title>Untitled</title><h1>Paper <em>&amp; Ink</em></h1><h1>Details</h1>';
  assert.equal(extract(html,'https://example.org').title,'Paper & Ink');
  assert.equal(linkTitle('https://www.example.org/book/blue-poster.pdf?ref=abc#test'),'Blue poster');
  assert.equal(linkTitle('https://example.org/1234567'),'example.org');
  assert.equal(linkTitle('https://example.org/%E8%8A%B1%E6%9C%B5'),'花朵');
  assert.equal(linkTitle('https://example.org/%AA'),'example.org');
  assert.equal(linkTitle(''),'');
});
test('A page with no metadata can supply a short first paragraph, excluding scripts and forms',()=>{
  const html='<nav><p>Private navigation data</p></nav><form><p>Ignore these fields with some private information</p></form><p>A floral cover with a <b>blue</b> flower on a white background.</p><p>Other text</p>';
  assert.deepEqual(extract(html,'https://example.org'),{title:'',description:'A floral cover with a blue flower on a white background.'});
});

test('Public design covers exclude board labels, recommendations and avatars',async()=>{
  const {publicEmbed}=await import('../preview.js');
  assert.equal(publicEmbed('https://www.behance.net/gallery/123/Study?ref=foo'),'https://www.behance.net/embed/project/123');
  assert.equal(publicEmbed('https://example.org/gallery/123/Study'),undefined);
  const pin='https://ca.pinterest.com/pin/123456/';
  assert.equal(linkTitle(pin),'Pinterest pin');
  const html='<title>Pin di Board</title><link id="pin-image-preload" href="/work.jpg"><img src="/other.jpg">';
  assert.deepEqual(extract(html,pin),{image:'https://ca.pinterest.com/work.jpg',title:''});
  const embed='<title>WindFarm :: Behance</title><svg><title>Behance</title></svg><img alt="Project Cover: WindFarm" srcset="/small.jpg 100w, /big.jpg 808w"><img src="/avatar.jpg">';
  const meta=extract(embed,'https://www.behance.net/embed/project/123');
  assert.equal(meta.title,'WindFarm');
  assert.equal(meta.image,'https://www.behance.net/big.jpg');
  assert.deepEqual(meta.alternates,['https://www.behance.net/small.jpg']);
});
