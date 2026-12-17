import { test } from 'node:test';
import assert from 'node:assert/strict';
import {cloudflare, semanticRanker} from '../ai.js';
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
test('Semantic ordering uses normalized vectors, ignores notes and caches per owner',async()=>{
  const calls=[];
  const rank=semanticRanker(cloudflare(config,async(url,options)=>{
    const {text}=JSON.parse(options.body);
    calls.push(text);
    assert.ok(!options.body.includes('private'));
    const data=text.map(s=>/蓝色|petals/.test(s)?[0,1]:[10,2]);
    return Response.json({success:true,result:{data}});
  }));
  const rows=[{_id:'1',title:'Type',note:'private'},{_id:'2',title:'Flora',category:'Editorial',aiDescription:'Blue petals',project:'private'}];
  assert.deepEqual(await rank(rows,'蓝色花朵','one'),['2','1']);
  await rank(rows,'蓝色','one');
  await rank(rows,'蓝色','two');
  assert.deepEqual(calls.map(c=>c.length),[3,1,3]);
});
test('Unavailable inference and malformed vectors fail closed',async()=>{
  const down=cloudflare(config,async()=>new Response('private details',{status:429}));
  await assert.rejects(down.suggest({title:'Blue'},['Editorial']),/AI unavailable/);
  const bad=cloudflare(config,async()=>Response.json({success:true,result:{data:[[0,0]]}}));
  await assert.rejects(bad.embed(['Blue']),/Empty vector/);
});

test('Sample search understands multiple visual details, variants and Chinese',async()=>{
  const {matches}=await import('../public/search.js');
  const {samples}=await import('../public/samples.js');
  for (const [query,title] of Object.entries({'blue flower':'Flora','orange':'Forma','big letter':'Serif','large letters':'Serif','大字母':'Serif','橙色海报':'Forma','蓝色花朵':'Flora','green boat':null})) {
    assert.deepEqual(samples.filter(row=>matches([row.title,row.note,row.project,row.category,row.aiDescription].join(' '),query)).map(row=>row.title),title?[title]:[]);
  }
});
test('A visual match can break a semantic tie',async()=>{
  const rank=semanticRanker({embed: async list=>list.map(()=>[1,0])});
  const rows=[{_id:1,title:'Blue'},{_id:2,title:'Oversized serif letters'}];
  assert.deepEqual(await rank(rows,'big letter','owner'),['2','1']);
});
