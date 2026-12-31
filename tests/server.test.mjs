import test from 'node:test';
import assert from 'node:assert/strict';
import {createService,createDispatcher,tools} from '../src/server.mjs';
import {spawnSync} from 'node:child_process';
const known='WDRwLAoBj9ku1WwhA',rid='abc1234567890',ds='dataset1234567',kv='storage1234567';
const response=d=>new Response(JSON.stringify(d),{status:200});
const run={id:rid,actId:known,status:'SUCCEEDED',defaultDatasetId:ds,defaultKeyValueStoreId:kv};
test('stdio initialization and catalog discovery',()=>{
 const requests=[{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}},{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:2,method:'tools/list'},{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'migo_catalog',arguments:{}}}];
 const p=spawnSync(process.execPath,['src/server.mjs'],{input:requests.map(x=>JSON.stringify(x)).join('\n')+'\n',encoding:'utf8'});
 assert.equal(p.status,0);const result=p.stdout.trim().split('\n').map(JSON.parse);
 assert.equal(result.length,3);assert.equal(result[1].result.tools.length,5);assert.equal(result[2].result.structuredContent.actors.length,5);
});
test('no token or paid authority means no API request',async()=>{
 let cnt=0;const svc=createService({fetchImpl:()=>{cnt++;throw Error('unexpected')},getToken:()=>''});
 await assert.rejects(()=>svc('migo_start_run',{actor:'migo-data-gate',input:{policy:{},snapshot:{}},authorized:false,maxChargeUsd:.02}));
 await assert.rejects(()=>svc('migo_read_run',{runId:rid}));assert.equal(cnt,0);
});
test('cap, actor and website authority are checked before call',async()=>{
 let cnt=0;const svc=createService({fetchImpl:()=>{cnt++;throw Error('unexpected')},getToken:()=> 'test-token'});
 for(const args of [{actor:'unknown',authorized:true,maxChargeUsd:.02,input:{}},{actor:'migo-data-gate',authorized:true,maxChargeUsd:1,input:{}},{actor:'migo-web-evidence',authorized:true,maxChargeUsd:.02,input:{urls:[{url:'https://example.com'}]}},{actor:'migo-web-evidence',authorized:true,maxChargeUsd:.02,input:{authorizedContent:true,urls:[{url:'https://example.com',headers:{Authorization:'secret'}}]}}])await assert.rejects(()=>svc('migo_start_run',args));
 assert.equal(cnt,0);
});
test('single start forwards capped configuration and token in header only',async()=>{
 let cnt=0;const svc=createService({getToken:()=> 'test-token',fetchImpl:(url,opts)=>{cnt++;const u=new URL(url);assert.equal(u.host,'api.apify.com');assert.equal(u.searchParams.get('maxTotalChargeUsd'),'0.02');assert.equal(u.searchParams.get('memory'),'256');assert.equal(u.searchParams.get('timeout'),'60');assert.equal(opts.headers.Authorization,'Bearer test-token');assert.ok(!url.includes('test-token'));assert.equal(opts.redirect,'error');assert.equal(opts.method,'POST');return response({data:{...run,status:'READY'}})}});
 const r=await svc('migo_start_run',{actor:'migo-data-gate',authorized:true,maxChargeUsd:.02,input:{policy:{},snapshot:{}}});assert.equal(r.status,'READY');assert.equal(cnt,1);
});
test('read verified run results, refuse unknown Actor and incomplete runs',async()=>{
 const svc=createService({getToken:()=> 'test-token',fetchImpl:(url)=>url.includes('/actor-runs/')?response({data:run}):response([{verdict:'HOLD'}])});
 assert.equal((await svc('migo_read_results',{runId:rid})).items[0].verdict,'HOLD');
 await assert.rejects(()=>svc('migo_read_record',{runId:rid,key:'INPUT'}));
 for(const data of [{...run,actId:'other'},{...run,status:'RUNNING'}]){
  const blocked=createService({getToken:()=> 'test-token',fetchImpl:()=>response({data})});await assert.rejects(()=>blocked('migo_read_results',{runId:rid}));
 }
});
test('paid start error is surfaced without retry',async()=>{
 let cnt=0;const svc=createService({getToken:()=> 'test-token',fetchImpl:()=>{cnt++;return new Response('secret provider error',{status:429})}});
 const d=createDispatcher(svc);const r=await d({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'migo_start_run',arguments:{actor:'migo-data-gate',input:{policy:{},snapshot:{}},authorized:true,maxChargeUsd:.02}}});
 assert.equal(r.result.isError,true);assert.ok(!JSON.stringify(r).includes('secret provider error'));assert.equal(cnt,1);
});

