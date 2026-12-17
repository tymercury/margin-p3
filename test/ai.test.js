import { test } from 'node:test';
import assert from 'node:assert/strict';
import {cloudflare} from '../ai.js';
import { matches } from '../public/search.js';
import { samples } from '../public/samples.js';
import {extract} from '../preview.js';
const config={CLOUDFLARE_ACCOUNT_ID:'0'.repeat(32),CLOUDFLARE_AI_TOKEN:'placeholder'};
test('An optional provider suggests one discipline from a public preview only',async()=>{
  assert.equal(cloudflare({}),null);
  const page=extract('<meta name="description" content="Pale blue petals">','https://example.org/');
  assert.equal(page.description,'Pale blue petals');
  const suggestion={title:'Flora Magazine Cover',category:'Editorial',description:'Blue petals cropped at the edge.'};
  const ai=cloudflare(config, async(url, options)=>{
    const request=JSON.parse(options.body);
    assert.ok(!options.body.includes('private'));
    assert.equal(request.messages[1].content[1].image_url.url,'data:image/webp;base64,AA==');
    return Response.json({success:true,result:{choices:[{message:{content:JSON.stringify(suggestion)}}]}});
  });
  const input={...page,preview:'data:image/webp;base64,AA==',project:'private',note:'private'};
  assert.deepEqual(await ai.suggest(input,['Editorial']),suggestion);
  assert.equal(await ai.suggest(input,['Motion']),null);
  assert.equal(await ai.suggest({},['Motion']),null);
});
test('Unavailable inference returns a safe error',async()=>{
  const down=cloudflare(config,async()=>new Response('private details',{status:429}));
  await assert.rejects(down.suggest({title:'Blue'},['Editorial']),/AI unavailable/);
});

test('Keyword search is case insensitive across the four card fields',()=>{
  const row={title:'Mosby’s Files',note:'Colourful folders',project:'Exhibition',category:'Editorial'};
  for (const q of ['mosby',' FoLDer ', 'exhib','EDITORIAL','', '   ']) assert.ok(matches(row,q),q);
  assert.equal(matches({title:'Study'},'folder'),false);
});
test('A detail becomes searchable when the designer names it',()=>{
  const item={title:'Infographic',aiDescription:'Colourful folders',url:'https://example.org/folder'};
  assert.equal(matches(item,'folder'),false);
  assert.equal(matches({...item,note:'Colourful folder tabs'},'folder'),true);
  assert.equal(matches({...item,note:'彩色文件夹'},'文件夹'),true);
});
test('Exact phrases stay in one field without synonyms or relevance ranking',()=>{
  assert.equal(matches({title:'Big',note:'letter'},'big letter'),false);
  assert.equal(matches({title:'Large type'},'big letter'),false);
  assert.equal(matches({note:'Red folder'},'folder red'),false);
});
test('The public library matches the actual wording of sample notes',()=>{
  for (const [q,name] of [['orange','Forma'],['big letter','Serif'],['blue flower','Flora']])
    assert.deepEqual(samples.filter(item=>matches(item,q)).map(item=>item.title),[name]);
  assert.equal(samples.some(item=>matches(item,'folder')),false);
});
