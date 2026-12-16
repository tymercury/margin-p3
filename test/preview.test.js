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
