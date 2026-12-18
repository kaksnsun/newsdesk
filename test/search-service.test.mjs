import {test} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {ManagedSearch,resolveSearchInput} from '../search-service.mjs';
async function fixture(){const directory=await mkdtemp(path.join(os.tmpdir(),'newsroom-search-'));await mkdir(path.join(directory,'venv','bin'),{recursive:true});await writeFile(path.join(directory,'venv','bin','python'),'fixture');await writeFile(path.join(directory,'settings.yml'),'fixture');let starts=0;const service=new ManagedSearch({directory,spawnProcess:(command,args,options)=>{starts++;const port=args[args.indexOf('--port')+1];return spawn(process.execPath,['--input-type=module','-e',`import http from 'node:http';http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end('{"engines":[]}')}).listen(${port},'127.0.0.1');`],options)}});return {service,starts:()=>starts,cleanup:async()=>{await service.stop();await rm(directory,{recursive:true,force:true});}};}
const until=async predicate=>{const deadline=Date.now()+7000;while(!predicate()){if(Date.now()>deadline)throw Error('Timed out');await new Promise(r=>setTimeout(r,50));}};
test('managed search starts once for concurrent requests and stops its owned child',async()=>{const f=await fixture();try{const urls=await Promise.all([f.service.ensure(),f.service.ensure()]);assert.equal(urls[0],urls[1]);assert.equal(f.starts(),1);assert.equal(f.service.status().state,'ready');const child=f.service.child;await f.service.stop();assert.equal(f.service.state,'stopped');assert.equal(f.service.child,null);assert.ok(child.exitCode!==null||child.signalCode!==null);}finally{await f.cleanup();}});
test('managed search restarts after an unexpected worker exit and supports manual restart',async()=>{const f=await fixture();try{await f.service.ensure();const first=f.service.child;first.kill('SIGKILL');await until(()=>f.starts()===2&&f.service.state==='ready');assert.notEqual(f.service.child,first);await f.service.restart();assert.equal(f.starts(),3);assert.equal(f.service.status().state,'ready');}finally{await f.cleanup();}});
test('missing native runtime reports installation guidance without invoking a child',async()=>{const service=new ManagedSearch({directory:'/nonexistent/newsroom-search-runtime',spawnProcess:()=>{throw Error('Should not spawn')}});await assert.rejects(service.ensure(),/setup:search/);assert.equal(service.status().state,'not_installed');await service.stop();});
test('explicit external search override does not require native runtime',async()=>{const input=await resolveSearchInput({searchURL:'https://search.example.com',query:'test'});assert.equal(input.searchURL,'https://search.example.com');assert.match(input.sourceFocus,/current query language/);});

test('existing search workers cannot re-enable retired Chinese providers',async()=>{
 const f=await fixture();
 const engines=['baidu','sogou','sogou wechat','bilibili','reuters','custom'].map(name=>({
  name,enabled:true,categories:['news']
 }));
 f.service.fetcher=async()=>Response.json({engines});
 try{
  await f.service.ensure();
  assert.deepEqual(f.service.engineGroups.default,['reuters','custom']);
  assert.deepEqual(f.service.engineGroups.topic,[]);
 }finally{
  await f.cleanup();
 }
});

test('managed search offers verified editions only through installed engines',async()=>{
 const f=await fixture();
 f.service.fetcher=async()=>Response.json({engines:[
  {name:'reuters',enabled:true,categories:['news']},{name:'bing news',enabled:false},{name:'pubmed',enabled:false}
 ]});
 try{
  await f.service.ensure();
  const groups=f.service.engineGroups;
  assert.deepEqual(groups.default,['reuters']);
  assert.deepEqual(groups.newsEngines,['bing news']);
  assert.ok(['pubmed','AP','BBC News','WHO'].every(name=>groups.topic.includes(name)));
  assert.ok(!groups.topic.includes('Bloomberg'));
 }finally{await f.cleanup();}
});
