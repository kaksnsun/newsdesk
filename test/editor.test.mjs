import {researchBodyStore,researchBodyLifetime} from '../public/library-client.js';
import {isChineseEngine,isChineseText,isExcludedResearchItem} from '../public/research-filter.js';
import {getDomain} from 'tldts';
import {words,resolveInterfaceLanguage,languageNames} from '../public/locales/index.js';
import {canonicalResearchURL,researchOriginalURL,researchResultURL,mergeResearchResults,restoreNamedRecommendations,writingSourceGaps} from '../public/research-model.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { markdownToText } from '../public/markdown.js';
import {passageWordCount,defaultWritingTitle,writingPresets,articleFields,makeWriting,migrateProject,selectedSources,sourcesForPrompt,locateAnnotation,splitGeneratedArticle,articleCitationRanges,articleChanges,locateArticleChange,verifiedSourceCorrections} from '../public/writing-model.js';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
function setup(output,storage=new Map(),articleCache=researchBodyStore(),openActive=true){
 if(!storage.has('newsroom-local'))storage.set('newsroom-local',JSON.stringify({model:'mock',article:'Original sentence.'}));
 const elements=new Map();
 function element(){return {value:'',hidden:false,dataset:{},textContent:'',children:[],classList:{add(){},remove(){},toggle(){}},addEventListener(){},setAttribute(){},removeAttribute(){},append(...nodes){this.children.push(...nodes)},get firstChild(){return this.children[0]||null},insertBefore(node,reference){if(node===reference)return;this.children=this.children.filter(child=>child!==node);const at=this.children.indexOf(reference);this.children.splice(at<0?this.children.length:at,0,node)},replaceChildren(...nodes){this.children=nodes},focus(){},click(){this.onclick?.()},showModal(){this.open=true},close(){this.open=false},setSelectionRange(){},getBoundingClientRect(){return {top:0}},scrollTop:0}}
 const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)};
 const context=vm.createContext({researchBodyLifetime,library:{articleCache,state:JSON.parse(storage.get('newsroom-local')),phase:'saved',meta:{},queue(snapshot){storage.set('newsroom-local',JSON.stringify(snapshot()))}},document:{getElementById:get,querySelectorAll:()=>[],querySelector:()=>element(),createElement:element,createTextNode:text=>({textContent:text}),addEventListener(){},documentElement:{dataset:{},style:{setProperty(key,value){this[key]=value}}},body:{classList:{add(){},remove(){},toggle(){}}}},localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},crypto:{randomUUID},window:{scrollTo(){},addEventListener(){}},setTimeout:()=>0,clearTimeout(){},fetch:async()=>({ok:true,json:async()=>({choices:[{message:{content:output}}]})}),setInterval:()=>0,clearInterval(){},getDomain,AbortController,DOMException,URL,TextDecoder,words,resolveInterfaceLanguage,languageNames,passageWordCount,defaultWritingTitle,writingPresets,markdownToText,articleFields,makeWriting,migrateProject,selectedSources,sourcesForPrompt,locateAnnotation,splitGeneratedArticle,articleCitationRanges,articleChanges,locateArticleChange,verifiedSourceCorrections,canonicalResearchURL,researchOriginalURL,researchResultURL,mergeResearchResults,restoreNamedRecommendations,writingSourceGaps,isChineseEngine,isChineseText,isExcludedResearchItem,console});
 vm.runInContext(readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,''),context);
 if(openActive)vm.runInContext('if(currentProject())openProject(activeProjectId)',context);
 return {get,run:code=>vm.runInContext(code,context),setFetch:fn=>context.fetch=fn};
}
 test('suggestions cannot replace a draft edited while awaiting review',async()=>{const app=setup('New sentence.');await app.run("run('rewrite')");app.get('article').value='My newer draft.';app.get('accept').onclick();assert.equal(app.get('article').value,'My newer draft.');assert.match(app.get('status').textContent,/The article has changed/)});
 test('review opens on demand and issue replacement supports undo',async()=>{const app=setup(JSON.stringify({issues:[{quote:'Original sentence.',reason:'Too vague',replacement:'Clear sentence.'}]}));assert.equal(app.get('reviewButton')['aria-expanded'],undefined);await app.run("run('check')");assert.equal(app.get('reviewDrawer').hidden,false);const card=app.get('issues').children[0];const actions=card.children.at(-1);assert.equal(actions.children[1].disabled,false);actions.children[1].onclick();assert.equal(app.get('article').value,'Clear sentence.');app.get('undo').onclick();assert.equal(app.get('article').value,'Original sentence.');app.get('closeReview').onclick();assert.equal(app.get('reviewDrawer').hidden,true)});
 test('ambiguous quotations cannot trigger automatic issue replacement',async()=>{const app=setup(JSON.stringify({issues:[{quote:'Original',reason:'Unclear',replacement:'Clear'}]}));app.get('article').value='Original Original';await app.run("run('check')");const actions=app.get('issues').children[0].children.at(-1);actions.children[1].onclick();assert.equal(app.get('article').value,'Original Original');assert.match(app.get('status').textContent,/No unique matching passage/)});
 test('legacy drafts migrate into a project and stay isolated from new projects',()=>{const app=setup('');assert.equal(app.run('projects.length'),1);const oldId=app.run('activeProjectId');app.run("createProject('Second story')");app.get('article').value='Second draft';app.run('save()');app.run(`openProject(${JSON.stringify(oldId)})`);assert.equal(app.get('article').value,'Original sentence.');app.run("openProject(projects[1].id)");assert.equal(app.get('article').value,'Second draft')});
 test('source collections and output snapshots belong to their project',()=>{const app=setup('');app.run("addProjectSource('Interview','Source notes')");assert.equal(app.run('currentProject().sources[0].text'),'Source notes');app.run("recordOutput('Snapshot','txt')");app.get('article').value='Updated draft';app.run('save()');assert.equal(app.run('currentProject().outputs[0].text'),'Original sentence.');assert.equal(app.run('currentProject().outputs[0].content'),'Snapshot')});
 test('all-sources view filters source files instead of exported drafts',()=>{const app=setup('');app.run("addProjectSource('notes.md','notes','source',{fileType:'md',createdAt:new Date('2026-11-03T12:00:00').getTime()})");app.run("recordOutput('Not a source','txt')");assert.equal(app.run('filteredAssets().length'),1);app.run("assetType='json'");assert.equal(app.run('filteredAssets().length'),0);app.run("assetType='md'");app.get('assetFrom').value='2026-11-04';assert.equal(app.run('filteredAssets().length'),0);app.get('assetFrom').value='2026-11-03';app.get('assetTo').value='2026-11-03';assert.equal(app.run('filteredAssets().length'),1)});
 test('website sources retain URL metadata and are available to writing with provenance',()=>{const app=setup('');app.run("websiteProjectId=activeProjectId;websiteDraft={requestedURL:'https://example.com/article',url:'https://example.com/article',siteName:'Example'}");app.get('websiteURL').value='https://example.com/article';app.get('websiteTitle').value='Source article';app.get('websiteText').value='Extracted article text';app.get('saveWebsite').onclick();assert.equal(app.run('currentProject().sources[0].url'),'https://example.com/article');assert.equal(app.run('sourceType(currentProject().sources[0])'),'website');assert.match(app.get('materials').value,/https:\/\/example.com\/article/);app.run("assetType='website'");assert.equal(app.run('filteredAssets().length'),1)});

test('undo redo and regeneration preserve project and request text',async()=>{const app=setup('Edited sentence.');await app.run("run('rewrite')");app.get('accept').onclick();app.get('undo').onclick();assert.equal(app.get('article').value,'Original sentence.');app.get('redo').onclick();assert.equal(app.get('article').value,'Edited sentence.');app.get('undo').onclick();await app.run("run('rewrite')");app.get('accept').onclick();assert.equal(app.get('article').value,'Edited sentence.');assert.equal(app.get('redo').disabled,true)});
test('new and copied articles stay in English across project and tab changes',()=>{
 const app=setup('');
 const id=app.run('activeProjectId');
 app.run("createWriting({outputLanguage:'fr',title:'Existing title',article:'Texte original.'})");
 app.run("createProject('Other','writing',{outputLanguage:'es'})");
 assert.equal(app.run('currentWriting().outputLanguage'),'en');
 app.run(`openProject(${JSON.stringify(id)})`);
 assert.equal(app.get('article').value,'Texte original.');
 assert.equal(app.run('currentWriting().outputLanguage'),'en');
});

test('API key survives app initialization, stays out of drafts and follows endpoint',()=>{const storage=new Map();const app=setup('',storage);app.get('apiKey').value='test-secret-not-real';app.run('persistAPIKey();save()');assert.ok(!storage.get('newsroom-local').includes('test-secret-not-real'));const restored=setup('',storage);assert.equal(restored.get('apiKey').value,'test-secret-not-real');restored.get('baseURL').value='http://other-model/v1';restored.run('restoreAPIKey()');assert.equal(restored.get('apiKey').value,'');restored.get('baseURL').value='http://127.0.0.1:1234/v1/';restored.run('restoreAPIKey()');assert.equal(restored.get('apiKey').value,'test-secret-not-real');restored.get('apiKey').value='';restored.run('persistAPIKey();save()');assert.equal(setup('',storage).get('apiKey').value,'')});
test('plain-text mode normalizes Markdown returned by the model',async()=>{const app=setup('## Heading\n\n**Body**');await app.run("run('rewrite')");assert.equal(app.get('result').value,'Heading\n\nBody')});

test('article tabs isolate drafts and briefs while sharing numbered sources',()=>{const app=setup('');app.run("addProjectSource('A','A text')");const first=app.run('currentWriting().id');app.get('brief').value='First angle';app.run('save()');app.run('createWriting()');assert.equal(app.get('article').value,'');assert.equal(app.get('brief').value,'');assert.equal(app.run('currentWriting().selectedSourceIds.length'),1);app.get('article').value='Second text';app.run(`switchWriting(${JSON.stringify(first)})`);assert.equal(app.get('article').value,'Original sentence.');assert.equal(app.get('brief').value,'First angle');app.run('switchWriting(currentProject().writings[1].id)');assert.equal(app.get('article').value,'Second text')});
test('background completion goes to its owning tab while another project is open',async()=>{const app=setup('');let resolve;app.setFetch(async url=>url.includes('generate')?await new Promise(r=>resolve=r):{ok:false,json:async()=>({})});const firstProject=app.run('activeProjectId');const firstWriting=app.run('currentWriting().id');const job=app.run("run('polish')");app.run("createProject('Other')");app.get('article').value='Other article';app.run('save()');resolve({ok:true,json:async()=>({choices:[{message:{content:'Edited original'}}]})});await job;assert.equal(app.get('article').value,'Other article');assert.equal(app.run(`projects.find(p=>p.id===${JSON.stringify(firstProject)}).writings[0].pending.output`),'Edited original');app.run(`openProject(${JSON.stringify(firstProject)});switchWriting(${JSON.stringify(firstWriting)})`);app.get('accept').onclick();assert.equal(app.get('article').value,'Edited original')});
test('selected source IDs limit the model payload and imported articles stay separate',async()=>{const app=setup('Result');app.run("addProjectSource('A','Keep this');addProjectSource('B','Exclude this');addProjectSource('Mine.md','# My draft','article',{fileType:'md'});currentWriting().selectedSourceIds=[currentProject().sources[0].id];refreshSelectedMaterials()");let payload;app.setFetch(async(url,options)=>{if(url.includes('generate'))payload=JSON.parse(options.body);return {ok:true,json:async()=>({choices:[{message:{content:'Result'}}]})}});await app.run("run('polish')");const input=JSON.parse(payload.messages[1].content);assert.match(input.sources,/Source #1: A/);assert.match(input.sources,/Keep this/);assert.ok(!input.sources.includes('Exclude this'));assert.equal(app.run('currentProject().sources.length'),2);assert.equal(app.run('currentProject().importedArticles.length'),1);assert.equal(app.run('filteredAssets().length'),2)});
test('comment queue keeps independent suggestions and safely applies after another edit',async()=>{const app=setup('');app.get('article').value='First. Second.';app.run("save();currentWriting().annotations=[{id:'one',quote:'First.',start:0,end:6,snapshot:'First. Second.',instruction:'Improve first',status:'queued'},{id:'two',quote:'Second.',start:7,end:14,snapshot:'First. Second.',instruction:'Improve second',status:'queued'}]");app.setFetch(async(url,options)=>{const body=JSON.parse(options.body),target=JSON.parse(body.messages[1].content).targetText;return {ok:true,json:async()=>({choices:[{message:{content:target==='First.'?'First revised.':'Second revised.'}}]})}});await app.run('processAnnotations()');assert.equal(app.run('currentWriting().annotations[0].status'),'ready');assert.equal(app.run('currentWriting().annotations[1].status'),'ready');app.run("applyAnnotation('one');applyAnnotation('two')");assert.equal(app.get('article').value,'First revised. Second revised.');app.get('undo').onclick();assert.equal(app.get('article').value,'First revised. Second.')});
test('empty exploration shows generated text directly without overwriting another tab',async()=>{const app=setup('# Generated');app.run("createWriting();addProjectSource('Notes','Facts')");await app.run("run('draft')");assert.equal(app.get('article').value,'Generated');assert.equal(app.get('documentArea').hidden,false);assert.equal(app.run('currentWriting().pending'),null);});
test('two article jobs may finish out of order without sharing output or controllers',async()=>{const app=setup('');const responses=[];app.setFetch(async()=>await new Promise(resolve=>responses.push(resolve)));const firstId=app.run('currentWriting().id');const first=app.run("run('polish')");app.run('createWriting()');app.get('brief').value='Write a second article';app.run('save()');const secondId=app.run('currentWriting().id');const second=app.run("run('draft')");responses[1]({ok:true,json:async()=>({choices:[{message:{content:'Second output'}}]})});await second;assert.equal(app.get('article').value,'Second output');responses[0]({ok:true,json:async()=>({choices:[{message:{content:'First output'}}]})});await first;assert.equal(app.get('article').value,'Second output');app.run(`switchWriting(${JSON.stringify(firstId)})`);assert.equal(app.get('result').value,'First output');assert.equal(app.run(`currentProject().writings.find(w=>w.id===${JSON.stringify(secondId)}).article`),'Second output')});
test('finishing a review while browsing styles does not open its drawer over the page',async()=>{const app=setup('');let resolve;app.setFetch(async()=>await new Promise(r=>resolve=r));const task=app.run("run('polish')");app.run("navigate('styles')");resolve({ok:true,json:async()=>({choices:[{message:{content:'Better draft'}}]})});await task;assert.equal(app.get('reviewDrawer').hidden,true);assert.equal(app.run('currentWriting().pending.output'),'Better draft');});
test('uploaded articles are available as a starting mode without joining source selection',async()=>{const app=setup('');app.get('articleFile').files=[{name:'Own.md',size:15,text:async()=> '# Uploaded\n\nBody'}];await app.get('articleFile').onchange();assert.equal(app.run('currentProject().sources.length'),0);assert.equal(app.run('currentProject().importedArticles.length'),1);assert.equal(app.run('currentProject().writings[0].article'),'Original sentence.');assert.equal(app.run('currentProject().writings.length'),2);app.run('createWriting();startFromImported(currentProject().importedArticles[0].id)');assert.equal(app.get('article').value,'# Uploaded\n\nBody');assert.equal(app.get('markdownMode').value,'on');assert.equal(app.get('documentArea').hidden,false);assert.equal(app.get('startImported').hidden,false)});

test('deleted tabs can be restored with their full draft and deletion of the final tab creates a blank',()=>{const app=setup('');const id=app.run('currentWriting().id');app.run(`deleteWriting(${JSON.stringify(id)})`);assert.equal(app.get('article').value,'');assert.equal(app.run('currentProject().writings.filter(w=>!w.deletedAt).length'),1);app.run(`restoreWriting(${JSON.stringify(id)})`);assert.notEqual(app.run('currentWriting().id'),id);app.run(`switchWriting(${JSON.stringify(id)})`);assert.equal(app.get('article').value,'Original sentence.');assert.equal(app.run('currentWriting().deletedAt'),undefined)});
test('the create-style option navigates to the library without persisting the sentinel',()=>{const app=setup('');app.get('style').value='objective';app.run('save()');app.get('style').value='__new__';app.run('save()');app.get('style').onchange();assert.equal(app.run('currentView'),'styles');assert.equal(app.get('styleDialog').open,true);assert.equal(app.run('currentWriting().style'),'objective')});
test('full generation assigns title and body separately and undo restores both',async()=>{const app=setup(JSON.stringify({title:'Generated headline',body:'Generated body'}));app.run('createWriting()');app.get('brief').value='Write a report';await app.run("run('draft')");assert.equal(app.get('title').value,'Generated headline');assert.equal(app.get('article').value,'Generated body');app.get('undo').onclick();assert.equal(app.get('title').value,'');assert.equal(app.get('article').value,'')});
test('accepting a regenerated article applies the proposed headline with its body',async()=>{const app=setup(JSON.stringify({title:'New headline',body:'New body'}));app.get('title').value='Old headline';app.run('save()');await app.run("run('draft')");assert.equal(app.get('title').value,'Old headline');assert.equal(app.get('proposedTitle').textContent,'New headline');app.get('accept').onclick();assert.equal(app.get('title').value,'New headline');assert.equal(app.get('article').value,'New body');app.get('undo').onclick();assert.equal(app.get('title').value,'Old headline')});
test('deleting a running tab aborts its request and preserves the recoverable article',async()=>{const app=setup('');app.setFetch(async(url,options)=>await new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Object.assign(new Error('Stopped'),{name:'AbortError'})))));const id=app.run('currentWriting().id');const task=app.run("run('polish')");app.run(`deleteWriting(${JSON.stringify(id)})`);await task;assert.equal(app.run(`writingJobs.get(${JSON.stringify(id)}).phase`),'stoppedModel');assert.equal(app.run(`currentProject().writings.find(w=>w.id===${JSON.stringify(id)}).article`),'Original sentence.');app.run(`restoreWriting(${JSON.stringify(id)});switchWriting(${JSON.stringify(id)})`);assert.equal(app.get('article').value,'Original sentence.')});
test('unified composer preserves separate full-article and passage instructions across task switches',()=>{const app=setup('');app.get('brief').value='Whole story brief';app.get('writingAction').value='outline';app.run("save();currentWriting().annotations=[{id:'one',quote:'First.',instruction:'First instructions',status:'queued'},{id:'two',quote:'Second.',instruction:'Second instructions',status:'queued'}];selectEditTask('one')");assert.equal(app.get('brief').value,'First instructions');app.get('brief').value='Updated first';app.run("selectEditTask('two')");assert.equal(app.get('brief').value,'Second instructions');app.get('brief').value='Updated second';app.run('selectEditTask(null)');assert.equal(app.get('brief').value,'Whole story brief');assert.equal(app.get('writingAction').value,'outline');assert.equal(app.run('currentWriting().annotations[0].instruction'),'Updated first');assert.equal(app.run('currentWriting().annotations[1].instruction'),'Updated second');});
test('unified composer runs only the selected edit and keeps the other task queued',async()=>{const app=setup('First revised.');app.get('article').value='First. Second.';app.run("save();currentWriting().annotations=[{id:'one',quote:'First.',start:0,end:6,snapshot:'First. Second.',instruction:'Revise first',status:'queued'},{id:'two',quote:'Second.',start:7,end:14,snapshot:'First. Second.',instruction:'Revise second',status:'queued'}];selectEditTask('one')");await app.get('customRun').onclick();assert.equal(app.run('currentWriting().annotations[0].status'),'ready');assert.equal(app.run('currentWriting().annotations[1].status'),'queued');assert.equal(app.get('annotationResult').textContent,'First revised.');assert.equal(app.get('brief').disabled,true);app.run("selectEditTask('two')");assert.equal(app.get('brief').value,'Revise second');assert.equal(app.get('brief').disabled,false);assert.equal(app.get('annotationReview').hidden,true);});
test('summary generation requests and assigns a separate headline',async()=>{const app=setup(JSON.stringify({title:'Summary headline',body:'Summary body.'}));app.get('article').value='';app.get('title').value='';app.get('brief').value='Summarize sources';await app.run("run('summary')");assert.equal(app.get('title').value,'Summary headline');assert.equal(app.get('article').value,'Summary body.');});
test('summary without provider headline gets a nonempty fallback without consuming its lead',async()=>{const app=setup('Ordinary summary lead.');app.get('article').value='';app.get('title').value='';app.get('brief').value='Summarize';await app.run("run('summary')");assert.ok(app.get('title').value.trim());assert.equal(app.get('article').value,'Ordinary summary lead.');});
test('global queue retains separate full-generation jobs and every pending passage edit',async()=>{const app=setup('Result.');await app.run("run('summary')");await app.run("run('outline')");app.run("currentWriting().annotations=[{id:'a',instruction:'one',quote:'First.',status:'queued'},{id:'b',instruction:'two',quote:'Second.',status:'queued'}];navigate('home');queueExpanded=true;renderTaskbar()");assert.equal(app.get('generationBar').children.length,5);assert.equal(app.run('taskJobs.size'),2);});
test('queue starts compact, expands on demand and restores pending decisions after refresh',async()=>{const app=setup('Suggestion.');await app.run("run('summary')");app.run("navigate('home')");assert.equal(app.get('generationBar').children.length,1);app.get('generationBar').children[0].onclick();assert.equal(app.get('generationBar').children.length,2);app.run('taskJobs.clear();renderTaskbar()');assert.equal(app.run('[...taskJobs.values()][0].recovered'),true);app.get('discard').onclick();assert.equal(app.get('reviewDrawer').hidden,true);assert.equal(app.run('currentWriting().pending'),null);});
test('free writing starts without source dependencies and generates from only the brief',async()=>{const app=setup('{"title":"An idea","body":"A fresh draft."}');app.run("createProject('Fresh','writing',{started:'free'});addProjectSource('Research','Unrelated material')");app.get('clearSources').onclick();assert.equal(app.run('currentWriting().selectedSourceIds.length'),0);assert.equal(app.run('currentWriting().autoSelectSources'),false);app.get('brief').value='Write a creative introduction';await app.run("run('draft')");assert.equal(app.get('article').value,'A fresh draft.');assert.equal(app.get('title').value,'An idea');});
test('starting from a pasted draft defaults to continuation and keeps original text until accepted',async()=>{const app=setup('New ending.');app.get('startingDraft').value='My unfinished draft.';app.get('editStartingDraft').onclick();assert.equal(app.get('writingAction').value,'continue');await app.run("run('continue')");assert.equal(app.get('article').value,'My unfinished draft.');app.get('accept').onclick();assert.equal(app.get('article').value,'My unfinished draft.\n\nNew ending.');});
test('new article creates an empty free-writing tab without a dialog',()=>{const app=setup('');const before=app.run('currentProject().writings.length');app.get('addWritingTab').onclick();assert.equal(app.run('currentProject().writings.length'),before+1);assert.equal(app.get('articleStart').open,undefined);assert.equal(app.get('article').value,'');assert.equal(app.run('currentWriting().selectedSourceIds.length'),0);});
test('deleted projects leave dashboard and sources, and restore with all drafts intact',()=>{const app=setup('');app.run("addProjectSource('Notes','Research');save();globalThis.deletedId=activeProjectId;deleteProject(deletedId)");assert.equal(app.get('projectTotal').textContent,0);assert.equal(app.run('filteredAssets().length'),0);assert.equal(app.get('deletedProjects').hidden,false);app.run('restoreProject(deletedId);openProject(deletedId)');assert.equal(app.get('article').value,'Original sentence.');assert.equal(app.run('currentProject().sources[0].text'),'Research');assert.equal(app.get('projectTotal').textContent,1);});
test('renaming a writing tab persists its own name without changing its headline or another tab',()=>{const storage=new Map(),app=setup('',storage);app.get('title').value='Headline';app.run("save();globalThis.firstTab=currentWriting().id;createWriting({title:'Other headline'});openWritingRename(firstTab)");app.get('writingTabName').value='Feature version';app.get('renameWritingForm').onsubmit({preventDefault(){}});assert.equal(app.run('currentProject().writings[0].name'),'Feature version');assert.equal(app.run('currentProject().writings[0].title'),'Headline');assert.equal(app.get('title').value,'Other headline');const restored=setup('',storage);assert.equal(restored.run('currentProject().writings[0].name'),'Feature version');app.run('openWritingRename(firstTab)');app.get('writingTabName').value='Cancelled';app.get('cancelWritingRename').onclick();assert.equal(app.run('currentProject().writings[0].name'),'Feature version');});
test('style details edit preset prompts used by generation and support delete/restore',async()=>{const storage=new Map(),app=setup('Output.',storage);app.run("openStyleDetails('objective')");app.get('globalStyleName').value='Restrained';app.get('globalStyleRules').value='Use short factual sentences.';app.get('saveGlobalStyle').onclick();app.run("currentWriting().style='objective';loadWriting(currentWriting())");let payload;app.setFetch(async(url,options)=>{payload=JSON.parse(options.body);return {ok:true,json:async()=>({choices:[{message:{content:'Output.'}}]})}});await app.run("run('polish')");assert.equal(JSON.parse(payload.messages[1].content).styleRules,'Use short factual sentences.');app.run("deleteStyle('objective')");assert.equal(app.run('chosenStyle(currentWriting()).rules'),'');assert.equal(app.get('deletedStyles').hidden,false);app.run("restoreStyle('objective')");assert.equal(app.run('chosenStyle(currentWriting()).rules'),'Use short factual sentences.');const restored=setup('',storage);assert.equal(restored.run("presetStyle('objective').rules"),'Use short factual sentences.');});
test('custom style editing retains identity and deletion is recoverable',()=>{const app=setup('');app.run("personalStyles.push({id:'custom-one',name:'Old',rules:'Old prompt',reference:''});openStyleDetails('custom-one')");app.get('globalStyleName').value='New';app.get('globalStyleRules').value='New prompt';app.get('saveGlobalStyle').onclick();assert.equal(app.run("personalStyles.filter(s=>s.id==='custom-one').length"),1);assert.equal(app.run("styleEntry('custom-one').rules"),'New prompt');app.run("deleteStyle('custom-one');restoreStyle('custom-one')");assert.equal(app.run("styleEntry('custom-one').name"),'New');assert.equal(app.run("styleEntry('custom-one').deletedAt"),undefined);});

test('pasting a draft opens the editor in its empty writing tab',()=>{
 const app=setup('');
 app.run("createProject('Fresh','writing',{started:'free',showEditor:true})");
 assert.equal(app.get('documentArea').hidden,true);
 app.get('openDraftUpload').onclick();
 app.get('editStartingDraft').onclick();
 assert.equal(app.get('draftUploadError').hidden,false);
 app.get('startingDraft').value='An unfinished draft.';
 app.get('editStartingDraft').onclick();
 assert.equal(app.run('currentProject().writings.length'),1);
 assert.equal(app.get('documentArea').hidden,false);
 assert.equal(app.get('article').value,'An unfinished draft.');
});
test('automatic first draft and completed review have truthful task states',async()=>{const app=setup('{"title":"Headline","body":"Body"}');app.run("createProject('Fresh')");app.get('brief').value='Write';await app.run("run('draft')");assert.equal(app.run('currentJob().decision'),'written');assert.match(app.run('jobText(currentJob())'),/Generated in editor/);const review=setup('{"issues":[]}');await review.run("run('check')");assert.equal(review.run('currentJob().decision'),'reviewed');assert.match(review.run('jobText(currentJob())'),/Review complete/);});
test('refreshing the interface does not reopen review on the homepage',async()=>{const app=setup('Suggestion');await app.run("run('polish')");app.run("navigate('home');translate()");assert.equal(app.get('reviewDrawer').hidden,true);});
test('passage output retains its heading instead of moving it to article title',async()=>{const app=setup('# Section\n\nPassage.');app.run("selection={start:0,end:8}");await app.run("run('polish')");assert.match(app.get('result').value,/Section/);assert.equal(app.run('pending.title'),'');});
test('file reads finishing after a project switch cannot attach to the wrong project',async()=>{const app=setup('');let finish;const file={name:'notes.txt',size:20,text:()=>new Promise(resolve=>finish=resolve)};const input={files:[file],value:'notes.txt'};const reading=app.get('importFile').onchange({target:input});app.run("createProject('Different project')");finish('Private interview');await reading;assert.equal(app.run('currentProject().sources.length'),0);assert.equal(input.value,'');});
test('new successful suggestions replace old decisions, failed requests retain prior suggestions',async()=>{const app=setup('First proposal');await app.run("run('polish')");const old=app.run('currentJob().id');app.setFetch(async()=>{throw Error('Disconnected')});await app.run("run('polish')");assert.equal(app.run('pending.output'),'First proposal');app.setFetch(async()=>({ok:true,json:async()=>({choices:[{message:{content:'Second proposal'}}]})}));await app.run("run('polish')");assert.equal(app.run('pending.output'),'Second proposal');assert.equal(app.run(`taskJobs.get(${JSON.stringify(old)}).decision`),'superseded');});
test('source editing preserves original and trash excludes prompts then restores number and selection',()=>{const app=setup('');app.run("addProjectSource('Notes','Initial text')");const id=app.run('currentProject().sources[0].id');app.run(`sourceEditingId=${JSON.stringify(id)}`);app.get('sourceName').value='Edited notes';app.get('sourceText').value='Corrected text';app.get('sourceForm').onsubmit({preventDefault(){}});assert.equal(app.run('currentProject().sources[0].originalText'),'Initial text');assert.match(app.get('materials').value,/Corrected text/);app.run(`trashSource(${JSON.stringify(id)})`);assert.equal(app.run('filteredAssets().length'),0);assert.equal(app.get('materials').value,'');app.run(`restoreSource(${JSON.stringify(id)})`);assert.equal(app.run('currentProject().sources[0].number'),1);assert.match(app.get('materials').value,/Corrected text/);});

test('styles require a prompt and keep sample attachments separate from writing constraints',()=>{const app=setup('');app.get('createStyle').onclick();app.get('globalStyleName').value='Sample voice';app.get('globalReference').value='Sample article text';app.run("styleReferenceAttachments=[{name:'sample.txt',text:'Attached sample'}]");app.get('saveGlobalStyle').onclick();assert.equal(app.run("personalStyles.some(s=>s.name==='Sample voice')"),false);app.get('globalStyleRules').value='Use short factual sentences.';app.get('saveGlobalStyle').onclick();assert.equal(app.run("personalStyles.find(s=>s.name==='Sample voice').reference"),'');app.run("openStyleDetails(personalStyles.find(s=>s.name==='Sample voice').id)");assert.equal(app.get('globalReference').value,'');assert.equal(app.run('styleReferenceAttachments[0].name'),'sample.txt');assert.equal(app.run('combinedStyleReference()'),'Attached sample\n\nSample article text');});

test('new project requires a nonblank name and cancellation creates nothing',()=>{
 const app=setup('');
 const before=app.run('projects.length');
 app.get('newProjectButton').onclick();
 assert.equal(app.get('projectDialog').open,true);
 app.get('newProjectName').value='   ';
 app.get('projectForm').onsubmit({preventDefault(){}});
 assert.equal(app.get('projectSetupNameError').hidden,false);
 assert.equal(app.get('projectStartChoices').hidden,true);
 assert.equal(app.run('projects.length'),before);
 app.get('newProjectName').value='New story';
 app.get('newProjectName').oninput();
 assert.equal(app.get('projectSetupNameError').hidden,true);
 app.get('projectForm').onsubmit({preventDefault(){}});
 assert.equal(app.get('projectStartChoices').hidden,false);
 app.get('backToProjectName').onclick();
 assert.equal(app.get('newProjectName').value,'New story');
 app.get('closeProjectDialog').onclick();
 assert.equal(app.get('projectDialog').open,false);
 assert.equal(app.run('projects.length'),before);
});
test('the homepage writing entry opens a named project without an empty editor',()=>{
 const app=setup('');
 app.get('homeStartWriting').onclick();
 assert.equal(app.get('projectDialog').open,true);
 app.get('newProjectName').value='  City transport  ';
 app.get('projectForm').onsubmit({preventDefault(){}});
 assert.equal(app.get('projectDialog').open,true);
 assert.notEqual(app.run('currentProject().name'),'City transport');
 app.get('projectStartWriting').onclick();
 assert.equal(app.get('projectDialog').open,false);
 assert.equal(app.run('currentProject().name'),'City transport');
 assert.equal(app.run('projectTab'),'writing');
 assert.equal(app.run('currentProject().writings.length'),1);
 assert.equal(app.get('documentArea').hidden,true);
 assert.equal(app.get('writingExport').disabled,true);
});
test('natural-language discussion leaves article and pending edits intact',async()=>{const app=setup(JSON.stringify({kind:'message',body:'Consider the cost angle.'}));app.get('article').value='Original draft';app.get('brief').value='Suggest a few angles';app.run('save()');await app.run("run('auto')");assert.equal(app.get('article').value,'Original draft');assert.equal(app.run('currentWriting().conversation[0].reply'),'Consider the cost angle.');assert.equal(app.run('currentWriting().pending'),null);});
test('natural-language article requests write first drafts and require approval for existing drafts',async()=>{for(const original of ['','Original draft']){const app=setup(JSON.stringify({kind:'article',title:'Headline',body:'Generated article'}));app.get('article').value=original;app.get('brief').value='Write an article';app.run('save()');await app.run("run('auto')");if(original){assert.equal(app.get('article').value,original);assert.equal(app.run('currentWriting().pending.output'),'Generated article');}else{assert.equal(app.get('article').value,'Generated article');assert.equal(app.get('title').value,'Headline');}}});

test('pasted style samples become TXT attachments and close their composer',()=>{const app=setup('');app.get('createStyle').onclick();app.get('globalReference').value='Sample text';app.get('savePastedStyleSample').onclick();assert.equal(app.get('globalReference').value,'');assert.equal(app.get('stylePasteComposer').hidden,true);assert.match(app.run('styleReferenceAttachments[0].name'),/\.txt$/);assert.equal(app.run('styleReferenceAttachments[0].text'),'Sample text');});
test('stream preview decodes incomplete JSON body without exposing its envelope',()=>{const app=setup('');assert.equal(app.run('partialOutputString(\'{"kind":"article","title":"News","body":"First\\\\nSecond\',"body")'),'First\nSecond');assert.equal(app.run('partialOutputString(\'{"body":"Keep\\\\\"quote\\\\\"\',"body")'),'Keep"quote"');});
test('style generation reveals editable rules and switches actions only after completion',async()=>{const app=setup('');app.get('createStyle').onclick();app.run("styleReferenceAttachments=[{name:'sample.txt',text:'Writing sample'}];var finishStyle;request=async(path,extra,options)=>{options.onProgress({phase:'generating',text:'Use short '});return await new Promise(resolve=>finishStyle=resolve);}");const work=app.get('analyzeStyle').onclick();assert.equal(app.get('globalStyleRules').value,'');assert.equal(app.get('stylePromptDetails').hidden,true);assert.equal(app.get('saveGlobalStyle').disabled,true);app.run("finishStyle({choices:[{message:{content:'Use short sentences.'}}]})");await work;assert.equal(app.get('globalStyleRules').value,'Use short sentences.');assert.equal(app.get('stylePromptDetails').hidden,false);assert.equal(app.get('analyzeStyle').hidden,true);assert.equal(app.get('regenerateStyle').disabled,false);assert.equal(app.get('saveGlobalStyle').disabled,false);});

test('article generation previews streamed text without replacing the existing draft',async()=>{const app=setup('');app.get('article').value='Original draft';app.get('brief').value='Rewrite this article';app.run('save()');app.run(`var finishArticle;request=async(path,extra,options)=>{options.onProgress({phase:'generating',text:'{"kind":"article","title":"New title","body":"Live paragraph'});return await new Promise(resolve=>finishArticle=resolve);}`);const work=app.run("run('auto')");await new Promise(resolve=>setImmediate(resolve));assert.equal(app.get('generationPreview').hidden,false);assert.equal(app.get('editorFields').hidden,false);assert.equal(app.get('generationPreviewBody').textContent,'Live paragraph');assert.equal(app.get('article').value,'Original draft');app.run(`finishArticle({choices:[{message:{content:JSON.stringify({kind:'article',title:'New title',body:'Live paragraph completed.'})}}]})`);await work;assert.equal(app.get('generationPreview').hidden,true);assert.equal(app.get('editorFields').hidden,false);assert.equal(app.get('article').value,'Original draft');assert.equal(app.run('currentWriting().pending.output'),'Live paragraph completed.');});

test('saved styles separate browsing from editing and cancel restores saved content',()=>{const app=setup('');app.get('createStyle').onclick();app.get('globalStyleName').value='Saved voice';app.get('globalStyleRules').value='Facts first.';app.get('saveGlobalStyle').onclick();app.run("openStyleDetails(personalStyles.find(s=>s.name==='Saved voice').id)");assert.equal(app.get('styleReadView').hidden,false);assert.equal(app.get('styleEditView').hidden,true);assert.equal(app.get('styleReadPrompt').textContent,'Facts first.');app.get('editSavedStyle').onclick();assert.equal(app.get('styleEditView').hidden,false);app.get('globalStyleName').value='Unsaved';app.get('globalStyleRules').value='Unsaved prompt';app.get('cancelStyleEdit').onclick();assert.equal(app.get('styleReadName').textContent,'Saved voice');assert.equal(app.get('globalStyleRules').value,'Facts first.');assert.equal(app.get('styleEditView').hidden,true);});

test('project view and sort choices persist and name sorting does not mutate projects',()=>{const app=setup('');app.get('projectsGridView').onclick();assert.equal(app.run('projectViewPreference'),'grid');app.get('projectSort').value='name';app.get('projectSort').onchange();assert.equal(app.run('projectSortPreference'),'name');assert.equal(app.run("orderProjectList([{name:'Zulu'},{name:'Alpha'}])[0].name"),'Alpha');assert.equal(app.run("devicePrefs.getItem('newsroom-project-view')"),'grid');});
test('new style hides saving until a complete prompt is available',()=>{const app=setup('');app.get('createStyle').onclick();assert.equal(app.get('saveGlobalStyle').hidden,true);app.get('globalStyleRules').value='Use precise attribution.';app.run('styleHasResult=true;syncStyleSaveVisibility()');assert.equal(app.get('saveGlobalStyle').hidden,false);app.run('styleStreamController=new AbortController();syncStyleSaveVisibility()');assert.equal(app.get('saveGlobalStyle').hidden,true);});

test('glass transparency is bounded and persists independently of model settings',()=>{const storage=new Map();const app=setup('',storage);assert.equal(app.get('glassTransparency').value,'100');assert.equal(app.run('setGlassTransparency(150,true)'),100);assert.equal(JSON.parse(storage.get('newsroom-local')).preferences['newsroom-glass-transparency'],'100');assert.equal(app.get('glassTransparencyValue').textContent,'100%');const reloaded=setup('',storage);assert.equal(reloaded.get('glassTransparency').value,'100');assert.equal(app.run('setGlassTransparency(-20)'),0);});

test('wallpaper choices persist independently of model settings',()=>{
 const storage=new Map([['newsroom-wallpaper','history']]);
 const app=setup('',storage);
 assert.equal(app.run('document.documentElement.dataset.wallpaper'),'dunes');
 assert.equal(app.get('wallpaperChoices').children.length,6);
 app.run("chooseSettingsPanel('models')");
 assert.equal(app.get('systemSettingsPanel').hidden,true);
 app.run("chooseSettingsPanel('system')");
 assert.equal(app.get('modelSettingsPanel').hidden,true);
 const coast=app.get('wallpaperChoices').children.find(button=>button.dataset.wallpaper==='coast');
 coast.onclick();
 assert.equal(app.run('document.documentElement.dataset.wallpaper'),'coast');
 assert.equal(JSON.parse(storage.get('newsroom-local')).preferences['newsroom-wallpaper'],'coast');
 assert.equal(setup('',storage).run('document.documentElement.dataset.wallpaper'),'coast');
});

test('permanent project deletion requires confirmation and cannot resurrect from legacy fields',()=>{const storage=new Map(),app=setup('',storage);app.run('var purgeProjectId=activeProjectId;deleteProject(purgeProjectId);requestPurge("project",purgeProjectId)');assert.equal(app.get('purgeDialog').open,true);assert.equal(app.run('projects.length'),1);app.get('cancelPurge').onclick();assert.equal(app.run('projects.length'),1);app.run('requestPurge("project",purgeProjectId)');app.get('confirmPurge').onclick();assert.equal(app.run('projects.length'),0);assert.equal(setup('',storage).run('projects.length'),0);});
test('permanent source deletion removes trash while preserving the draft',()=>{const app=setup('');app.run("var binSource=addProjectSource('Notes','Research');trashSource(binSource.id);requestPurge('source',binSource.id,activeProjectId)");assert.equal(app.run('currentProject().deletedSources.length'),1);app.get('confirmPurge').onclick();assert.equal(app.run('currentProject().deletedSources.length'),0);assert.equal(app.get('article').value,'Original sentence.');});
test('permanent preset deletion stays deleted after reload and cannot purge an active style',()=>{const storage=new Map(),app=setup('',storage);app.run("requestPurge('style','objective')");assert.equal(app.run('pendingPurge'),null);app.run("deleteStyle('objective');requestPurge('style',styleEntry('objective').id)");app.get('confirmPurge').onclick();assert.equal(app.run("presetStyle('objective').purged"),true);assert.equal(setup('',storage).run("presetStyle('objective').purged"),true);assert.equal(app.get('article').value,'Original sentence.');});

test('purging a custom style clears its active selector without changing article text',()=>{const app=setup('');app.run("personalStyles.push({id:'purge-me',name:'Voice',rules:'Use concise prose.'});currentWriting().style='personal:purge-me';loadWriting(currentWriting());deleteStyle('purge-me');requestPurge('style','purge-me')");app.get('confirmPurge').onclick();assert.equal(app.run('currentWriting().style'),'');assert.equal(app.run("personalStyles.some(s=>s.id==='purge-me')"),false);assert.equal(app.get('article').value,'Original sentence.');});

test('chat edits become separate comments and each accept/reject keeps other paragraphs',async()=>{const original='First old sentence.\n\nKeep this paragraph.\n\nLast old sentence.',app=setup(JSON.stringify({kind:'article',title:'',body:'First new sentence.\n\nKeep this paragraph.\n\nLast revised sentence.'}));app.get('article').value=original;app.get('brief').value='Improve the first and last paragraphs';app.run('save()');await app.run("run('auto')");assert.equal(app.get('article').value,original);assert.equal(app.run("currentWriting().changeBatch.comments.filter(c=>c.field==='article').length"),2);app.run("decideChange(currentWriting().changeBatch.comments.find(c=>c.field==='article').id,true)");assert.equal(app.get('article').value,'First new sentence.\n\nKeep this paragraph.\n\nLast old sentence.');app.run("decideChange(currentWriting().changeBatch.comments.find(c=>c.field==='article'&&c.status==='pending').id,false)");assert.equal(app.get('article').value,'First new sentence.\n\nKeep this paragraph.\n\nLast old sentence.');app.get('undo').onclick();assert.equal(app.get('article').value,original);});
test('source-backed conflicts auto-correct with provenance and undo; stylistic edits still wait',async()=>{const app=setup(JSON.stringify({kind:'article',title:'',body:'The cost is 20 million. A clear conclusion.',corrections:[{quote:'30 million',replacement:'20 million',sourceNumber:1,sourceQuote:'The cost is 20 million.'}]}));app.get('article').value='The cost is 30 million. A vague conclusion.';app.run("addProjectSource('Report','The cost is 20 million.');save()");app.get('brief').value='Clarify the article';app.run('save()');await app.run("run('auto')");assert.equal(app.get('article').value,'The cost is 20 million. A vague conclusion.');assert.equal(app.run('currentWriting().factCorrections[0].sourceNumber'),1);assert.ok(app.run("currentWriting().changeBatch.comments.some(c=>c.status==='pending')"));app.get('undo').onclick();assert.equal(app.get('article').value,'The cost is 30 million. A vague conclusion.');});
test('a source-only correction does not leave an empty waiting-for-decision task',async()=>{const app=setup(JSON.stringify({kind:'article',title:'Same title',body:'The cost is 20 million.',corrections:[{quote:'30 million',replacement:'20 million',sourceNumber:1,sourceQuote:'The cost is 20 million.'}]}));app.get('article').value='The cost is 30 million.';app.get('title').value='Same title';app.run("addProjectSource('Report','The cost is 20 million.');save()");app.get('brief').value='Check the amount';app.run('save()');await app.run("run('auto')");assert.equal(app.get('article').value,'The cost is 20 million.');assert.equal(app.run('currentWriting().pending'),null);assert.equal(app.run('currentJob().decision'),'written');});
test('individual comments refuse stale manual replacements',async()=>{const app=setup(JSON.stringify({kind:'article',title:'',body:'New sentence.'}));app.get('brief').value='Rewrite';app.run('save()');await app.run("run('auto')");const id=app.run("currentWriting().changeBatch.comments.find(c=>c.field==='article').id");app.get('article').value='My completely different article.';app.run(`decideChange(${JSON.stringify(id)},true)`);assert.equal(app.get('article').value,'My completely different article.');assert.ok(app.run(`currentWriting().changeBatch.comments.find(c=>c.id===${JSON.stringify(id)}).error`));});

test('negative prompts persist per article and selected style and reach generation separately',async()=>{
 const storage=new Map(),app=setup('Output.',storage);
 app.run("openStyleDetails('objective')");app.get('globalStyleNegative').value='Avoid promotional claims.';app.get('saveGlobalStyle').onclick();
 app.run("currentWriting().style='objective';loadWriting(currentWriting())");app.get('negativePrompt').value='Avoid rhetorical questions.';app.run('save()');
 let payload;app.setFetch(async(url,options)=>{payload=JSON.parse(options.body);return {ok:true,json:async()=>({choices:[{message:{content:'Output.'}}]})}});await app.run("run('polish')");
 const request=JSON.parse(payload.messages[1].content);assert.equal(request.styleNegativePrompt,'Avoid promotional claims.');assert.equal(request.negativePrompt,'Avoid rhetorical questions.');
 const id=app.run('currentWriting().id');app.run("createWriting({article:'Another draft'})");assert.equal(app.get('negativePrompt').value,'');app.run(`switchWriting(${JSON.stringify(id)})`);assert.equal(app.get('negativePrompt').value,'Avoid rhetorical questions.');
 app.run("openStyleDetails('objective')");assert.equal(app.get('styleReadNegative').textContent,'Avoid promotional claims.');assert.equal(app.get('globalStyleNegative').value,'Avoid promotional claims.');
 app.get('globalStyleNegative').value='';app.get('saveGlobalStyle').onclick();assert.equal(app.run("presetStyle('objective').negativePrompt"),'');
 const restored=setup('',storage);assert.equal(restored.get('negativePrompt').value,'Avoid rhetorical questions.');
});

test('negative prompt dialog saves explicitly, cancels cleanly, and cannot target another article',()=>{
 const app=setup('');app.get('negativePrompt').value='Original rule';app.run('save()');
 app.get('openNegativePrompt').onclick();assert.equal(app.get('negativePromptDraft').value,'Original rule');app.get('negativePromptDraft').value='Unsaved rule';app.get('cancelNegativePrompt').onclick();assert.equal(app.get('negativePrompt').value,'Original rule');
 app.get('openNegativePrompt').onclick();app.get('negativePromptDraft').value='Saved rule';app.get('saveNegativePrompt').onclick();assert.equal(app.run('currentWriting().negativePrompt'),'Saved rule');
 app.get('openNegativePrompt').onclick();app.get('negativePromptDraft').value='Wrong article';app.run("createWriting({article:'Other article'})");app.get('saveNegativePrompt').onclick();assert.equal(app.run('currentWriting().negativePrompt'),'');
});
test('style read view only displays populated negative prompts',()=>{
 const app=setup('');app.run("openStyleDetails('objective')");assert.equal(app.get('styleReadNegativeDetails').hidden,true);
 app.get('globalStyleNegative').value='Avoid repetition';app.get('saveGlobalStyle').onclick();app.run("openStyleDetails('objective')");assert.equal(app.get('styleReadNegativeDetails').hidden,false);assert.equal(app.get('styleReadNegative').textContent,'Avoid repetition');
 app.get('globalStyleNegative').value='  ';app.get('saveGlobalStyle').onclick();app.run("openStyleDetails('objective')");assert.equal(app.get('styleReadNegativeDetails').hidden,true);
});

test('research imports extracted webpage text, keeps saved sources independent, and avoids duplicates',async()=>{const app=setup('');const id=app.run('activeProjectId');app.run(`researchContext={kind:'project',projectId:${JSON.stringify(id)}};researchStore().results=[{id:'1',url:'https://example.com/report',title:'Search title',summary:'Snippet',score:80}];`);app.setFetch(async()=>({ok:true,json:async()=>({title:'Extracted title',text:'Actual webpage article body, not the search snippet.',url:'https://example.com/report'})}));await app.run('importResearchMaterial(researchContext,researchStore().results[0])');assert.equal(app.run('currentProject().sources[0].name'),'Extracted title');assert.match(app.run('currentProject().sources[0].text'),/Actual webpage/);assert.equal(app.run('currentProject().sources[0].origin'),'research');await app.run('importResearchMaterial(researchContext,researchStore().results[0])');assert.equal(app.run('currentProject().sources.length'),1);app.run('researchStore().results=[]');assert.equal(app.run('currentProject().sources.length'),1);});
test('failed webpage extraction does not add a snippet as a source',async()=>{const app=setup('');app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId}");app.setFetch(async()=>({ok:false,json:async()=>({error:'no_content'})}));await app.run("importResearchMaterial(researchContext,{url:'https://example.com',title:'Snippet only',summary:'Not the article'})");assert.equal(app.run('currentProject().sources.length'),0);assert.match(app.run('researchStore().status'),/no_content/);});
test('research started in a new project stores extracted sources there',async()=>{
 const app=setup('');
 const previous=app.run('activeProjectId');
 app.get('newProjectButton').onclick();
 app.get('newProjectName').value='City transport';
 app.get('projectForm').onsubmit({preventDefault(){}});
 app.get('projectStartResearch').onclick();
 assert.equal(app.run('projectTab'),'research');
 assert.equal(app.get('researchQuery').value,'City transport');
 app.run("researchStore().results=[{url:'https://example.com/report',title:'Candidate'}]");
 app.setFetch(async()=>({ok:true,json:async()=>({url:'https://example.com/report',title:'Extracted article',text:'Article body'})}));
 await app.run('importResearchMaterial(researchContext,researchStore().results[0])');
 assert.equal(app.run('currentProject().sources[0].text'),'Article body');
 assert.equal(app.run('currentWriting().selectedSourceIds.length'),1);
 assert.equal(app.run('selectedResearchRound(researchStore()).results.length'),1);
 app.run(`openProject(${JSON.stringify(previous)})`);
 assert.equal(app.run('currentProject().sources.length'),0);
});

test('the upload route opens the source library of the new project',async()=>{
 const app=setup('');
 const previous=app.run('activeProjectId');
 app.get('newProjectButton').onclick();
 app.get('newProjectName').value='Interviews';
 app.get('projectForm').onsubmit({preventDefault(){}});
 app.get('projectStartLibrary').onclick();
 assert.equal(app.run('projectTab'),'library');
 assert.equal(app.get('projectLibrary').hidden,false);
 assert.equal(app.run('currentProject().name'),'Interviews');
 await app.get('importFile').onchange({target:{files:[{name:'interview.txt',size:21,text:async()=>'Interview notes'}]}});
 assert.equal(app.run('currentProject().sources[0].text'),'Interview notes');
 app.run(`openProject(${JSON.stringify(previous)})`);
 assert.equal(app.run('currentProject().sources.length'),0);
});

test('research snapshots keep prior rounds through Find more, failure and a new search',async()=>{const app=setup('');app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId};researchStore().results=[{id:'old',url:'https://example.com/old',title:'Old material'}]");app.get('searchURL').value='http://search.local';app.get('researchQuery').value='Add inspections';const requests=[];const packet=data=>{let sent=false;return {ok:true,body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:new TextEncoder().encode(JSON.stringify(data)+'\n')})})}};};app.setFetch(async(url,options)=>{requests.push(JSON.parse(options.body));return packet({phase:'done',data:{results:[{id:'new',url:'https://example.com/new',title:'New material'}],batchId:'new'}})});await app.run("runResearch('more')");assert.equal(app.run('researchStore().rounds.flatMap(r=>r.results||[]).length'),2);assert.equal(requests[0].mode,'more');app.setFetch(async()=>packet({phase:'error',error:'Search unavailable'}));await app.run("runResearch('replace')");assert.equal(app.run('researchStore().rounds.flatMap(r=>r.results||[]).length'),2);app.setFetch(async()=>packet({phase:'done',data:{results:[{id:'replacement',url:'https://example.com/replacement',title:'Replacement'}],batchId:'replacement'}}));await app.run("runResearch('replace')");assert.equal(app.run('selectedResearchRound(researchStore()).results.length'),1);assert.equal(app.run('researchStore().rounds.length'),4);assert.equal(app.run('researchJobs.size'),0);});

test('built-in search is default even when a previous external URL is saved',()=>{const app=setup('');app.get('searchURL').value='http://old-search.local';app.get('useExternalSearch').checked=false;assert.equal(app.run('researchSearchURL()'),'');app.get('useExternalSearch').checked=true;assert.equal(app.run('researchSearchURL()'),'http://old-search.local');});
test('Research buttons send their coverage and record it with the search round',async()=>{
 const app=setup('');
 app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId};researchStore().query='Claude model policy';renderResearch()");
 const requests=[];
 app.setFetch(async(url,options)=>{
  assert.equal(url,'/api/research');
  requests.push(JSON.parse(options.body));
  return new Response(JSON.stringify({phase:'done',data:{results:[]}})+'\n');
 });
 assert.equal(app.get('researchFresh').textContent,'Fast search');
 assert.equal(app.get('researchFull').textContent,'Full search');
 assert.equal(app.get('researchFresh').hidden,false);
 assert.equal(app.get('researchFull').hidden,false);
 assert.equal(app.get('researchMore').hidden,true);
 await app.get('researchFresh').onclick();
 assert.equal(app.get('researchFresh').hidden,false);
 assert.equal(app.get('researchFull').hidden,true);
 assert.equal(app.get('researchMore').hidden,false);
 app.run("researchStore().query='Claude research restrictions';renderResearch()");
 assert.equal(app.get('researchFresh').hidden,false);
 assert.equal(app.get('researchFull').hidden,false);
 assert.equal(app.get('researchMore').hidden,true);
 await app.get('researchFull').onclick();
 assert.equal(app.get('researchFresh').hidden,true);
 assert.equal(app.get('researchFull').hidden,false);
 assert.equal(app.get('researchMore').hidden,false);
 assert.deepEqual(requests.map(request=>[request.query,request.coverage]),[['Claude model policy','fast'],['Claude research restrictions','full']]);
 assert.equal(app.run('researchStore().rounds.map(round=>round.coverage).join()'),'fast,full');
 app.get('useExternalSearch').checked=true;
 app.run('renderResearch()');
 assert.equal(app.get('researchFull').hidden,true);
 assert.equal(app.get('researchFresh').textContent,'Search again');
});
test('a manually opened search tab uses its own query and runs in place',async()=>{
 const app=setup('');
 app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId};researchStore().query='Original query';renderResearch()");
 assert.equal(app.get('researchRounds').hidden,true);
 const requests=[];
 app.setFetch(async(url,options)=>{
  assert.equal(url,'/api/research');
  requests.push(JSON.parse(options.body));
  return new Response(JSON.stringify({phase:'done',data:{results:[]}})+'\n');
 });
 await app.get('researchFresh').onclick();
 assert.equal(app.get('researchRounds').hidden,false);
 const original=app.run('researchStore().selectedRoundId');
 app.get('addResearchTab').onclick();
 const newTab=app.run('researchStore().selectedRoundId');
 assert.equal(app.get('researchQuery').value,'');
 assert.equal(app.get('researchMore').hidden,true);
 assert.equal(requests.length,1);
 app.get('addResearchTab').onclick();
 app.run(`selectResearchRound(${JSON.stringify(newTab)})`);
 app.get('researchQuery').value='Independent question';
 await app.get('researchFull').onclick();
 assert.equal(app.run('researchStore().rounds.length'),3);
 assert.equal(app.run('researchStore().selectedRoundId'),newTab);
 assert.equal(app.run('selectedResearchRound(researchStore()).draft'),undefined);
 assert.equal(app.get('researchMore').hidden,false);
 assert.deepEqual(requests.map(request=>request.query),['Original query','Independent question']);
 app.run(`selectResearchRound(${JSON.stringify(original)})`);
 assert.equal(app.get('researchQuery').value,'Original query');
});
test('failed research import opens recovery without snippets and saves pasted body with provenance',async()=>{const app=setup('');app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId};researchStore().results=[{url:'https://example.com/report',title:'Source title',summary:'Only a search summary'}]");app.setFetch(async()=>({ok:false,json:async()=>({error:'http_error',httpStatus:403,message:'HTTP 403',manualAllowed:true})}));await app.run('importResearchMaterial(researchContext,researchStore().results[0])');assert.equal(app.get('materialImportDialog').open,true);assert.equal(app.get('materialImportName').value,'Source title');assert.equal(app.get('materialImportText').value,'');assert.equal(app.get('materialOriginal').href,'https://example.com/report');app.get('materialImportText').value='A full article copied from the original website.';app.get('materialImportForm').onsubmit({preventDefault(){}});assert.equal(app.run('currentProject().sources[0].text'),'A full article copied from the original website.');assert.equal(app.run('currentProject().sources[0].url'),'https://example.com/report');assert.equal(app.run('currentProject().sources[0].extractionMethod'),'manual');assert.equal(app.get('materialImportDialog').open,false);});
test('manual source completion retains its owning project after switching projects',()=>{const app=setup('');app.run("globalThis.original=activeProjectId;openMaterialImport({kind:'project',projectId:original},{url:'https://example.com/report',title:'Original source'},{message:'403'});createProject('Other project')");app.get('materialImportText').value='Copied original article';app.get('materialImportForm').onsubmit({preventDefault(){}});assert.equal(app.run('currentProject().sources.length'),0);assert.equal(app.run('projects.find(p=>p.id===original).sources[0].text'),'Copied original article');});
test('recovery does not expose non-web URLs or blocked private destinations',()=>{const app=setup('');app.run("openMaterialImport({kind:'project',projectId:activeProjectId},{url:'javascript:alert(1)',title:'Bad'},{message:'Invalid'})");assert.notEqual(app.get('materialImportDialog').open,true);app.run("openMaterialImport({kind:'project',projectId:activeProjectId},{url:'http://127.0.0.1',title:'Private'},{manualAllowed:false})");assert.notEqual(app.get('materialImportDialog').open,true);});
test('research cards show a labeled summary and a useful empty-snippet state',()=>{const app=setup('');app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId};researchStore().results=[{url:'https://example.com/report',title:'Report',summary:'   ',snippet:'Actual search snippet',score:80},{url:'https://example.com/empty',title:'No snippet',score:70}];renderResearch()");const flatten=node=>[node.textContent,...(node.children||[]).map(flatten)].join(' ');const cards=app.get('researchResultList').children.at(-1).children.at(-1).children;assert.match(flatten(cards[0]),/Summary/);assert.match(flatten(cards[0]),/Actual search snippet/);assert.match(flatten(cards[1]),/no usable snippet/);});


test('research checks group accessible and failed materials without adding sources',async()=>{
 const app=setup('');
 app.run(`projectTab='research';researchContext={kind:'project',projectId:activeProjectId};
  researchStore().results=[
   {url:'https://example.com/blocked',title:'Blocked article'},
   {url:'https://example.com/readable',title:'Readable article'}
  ];`);
 app.setFetch(async(_url,options)=>{
  const {url}=JSON.parse(options.body);
  return url.endsWith('/blocked')
   ? {ok:false,json:async()=>({error:'http_error',message:'HTTP 403',manualAllowed:true})}
   : {ok:true,json:async()=>({url,title:'Readable article',text:'Verified article text.'})};
 });
 await app.run('checkResearchResults(researchContext,researchStore().results)');
 const [automatic,manual]=app.get('researchResultList').children;
 const automaticCard=automatic.children.at(-1).children[0];
 const manualCard=manual.children.at(-1).children[0];
 assert.equal(automaticCard.children[0].children[0].textContent,'Readable article');
 assert.deepEqual(automaticCard.children.at(-1).children.map(b=>b.textContent),[words.en.researchOriginal+' ↗',words.en.researchAdd]);
 assert.equal(manualCard.children[0].children[0].textContent,'Blocked article');
 assert.equal(app.run('currentProject().sources.length'),0);
 assert.notEqual(app.get('materialImportDialog').open,true);
 const [paste]=manualCard.children.at(-1).children;
 assert.deepEqual(manualCard.children.at(-1).children.map(action=>action.textContent),['Go to paste']);
 paste.onclick();
 assert.equal(app.get('materialOriginal').href,'https://example.com/blocked');
 assert.equal(app.get('materialPasteHint').textContent,words.en.materialPasteHint);
 assert.equal(app.get('materialImportText').value,'');
 assert.equal(app.get('materialImportDialog').open,true);
});

test('research activity checks the full round and filters by relevance',async()=>{
 const app=setup('');
 app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId}");
 app.get('researchQuery').value='New topic';
 const requests=[];
 app.setFetch(async(url,options)=>{
  requests.push(JSON.parse(options.body));
  if(url==='/api/website'){
   const target=requests.at(-1).url;
   if(target.endsWith('/blocked'))return {ok:false,json:async()=>({error:'http_error',message:'HTTP 403',manualAllowed:true})};
   return {ok:true,json:async()=>({text:'The article body.',url:target})};
  }
  const event={phase:'done',data:{
   routes:[{kind:'primary',engines:['bing'],queries:['New topic']},{kind:'backup',engines:['google'],queries:['New topic']}],
   batchId:'round',results:[{url:'https://example.com/recommended',title:'Recommended'}],
   candidates:[{url:'https://example.com/extra',title:'Extra candidate',snippet:'Original snippet'},{url:'https://example.com/blocked',title:'Blocked candidate'}],
   stats:{returned:4,unique:3,previousExcluded:0,candidates:3}
  }};
  let sent=false;
  return {ok:true,body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:new TextEncoder().encode(JSON.stringify(event)+'\n')})})}};
 });
 await app.run("runResearch('replace')");
 await app.run('researchCheckQueue');
 assert.match(app.get('researchQueries').children[0].children.map(node=>node.textContent).join(' '),/Search results returned 4.*Unique sampled links 3.*Sent for ranking 3.*Recommended 1/);
 assert.match(app.get('researchQueries').children[0].children.map(node=>node.textContent).join(' '),/Initial search · bing.*Backup search · google/);
 assert.equal(app.get('researchTotal').textContent,'3 results');
 assert.equal(app.get('researchSteps').children[4].children[1].textContent,words.en.researchCheckStep);
 assert.equal(app.get('researchSteps').children[4].children[3].textContent,'Recommended 1/1');
 assert.equal(requests.filter(request=>request.url).length,1);
 assert.equal(app.get('researchHigh').textContent,'Recommended (1)');
 assert.equal(app.get('researchUnscored').textContent,'Unscored (2)');
 app.get('researchUnscored').onclick();
 await app.run('researchCheckQueue');
 const [automatic,manual]=app.get('researchResultList').children;
 assert.equal(automatic.children[0].children[0].textContent,'Ready to import (1)');
 assert.match(automatic.children[1].textContent,/Add to Source.*Source library/);
 assert.equal(manual.children[0].textContent,'Manual import (1)');
 assert.deepEqual(requests.filter(request=>request.url).map(request=>request.url),[
  'https://example.com/recommended','https://example.com/extra','https://example.com/blocked'
 ]);
 await app.run("runResearch('more')");
 const followup=requests.findLast(request=>request.mode==='more');
 assert.deepEqual(followup.previousEngines,['bing','google']);
 assert.ok(followup.excludeUrls.includes('https://example.com/extra'));
});

test('Writing failures stay in Conversation and remain available after reload',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.run("createProject('Run status');globalThis.statusWriting=currentWriting().id");
 assert.equal(app.get('documentArea').hidden,true);
 app.get('brief').value='Draft a short report';
 app.run("var rejectRun;request=async()=>new Promise((_,reject)=>rejectRun=reject)");
 const work=app.run("run('draft')");
 assert.equal(app.get('documentArea').hidden,true);
 assert.equal(app.get('modelActivity').hidden,false);
 assert.match(app.get('modelActivityText').textContent,/Waiting for model/);
 assert.equal(app.get('cancelGeneration').hidden,false);
 assert.equal(app.get('modelActivity').dataset.state,'running');
 app.run("rejectRun(Object.assign(new Error('HTTP 503 fixture provider unavailable'),{code:'HTTP 503'}))");
 await work;
 assert.equal(app.get('documentArea').hidden,true);
 assert.equal(app.get('modelActivity').dataset.state,'failed');
 assert.equal(app.get('editorTaskErrorCode').textContent,'HTTP 503');
 assert.match(app.get('editorTaskErrorDetail').textContent,/fixture provider unavailable/);
 assert.equal(app.get('cancelGeneration').hidden,true);
 const restored=setup('',storage);
 assert.equal(restored.get('documentArea').hidden,true);
 assert.equal(restored.get('modelActivity').dataset.state,'failed');
 assert.equal(restored.get('editorTaskErrorCode').textContent,'HTTP 503');
 assert.equal(restored.get('modelActivityText').textContent,'Failed');
 restored.run("request=async()=>({choices:[{message:{content:'{\"title\":\"Report\",\"body\":\"Generated body\"}'}}]})");
 await restored.run("run('draft')");
 assert.equal(restored.get('modelActivity').dataset.state,'completed');
 assert.equal(restored.get('editorTaskError').hidden,true);
 assert.equal(restored.get('article').value,'Generated body');
});

test('Write & edit keeps the submitted prompt during and after generation',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.get('showEditorPane').onclick();
 const sent='Draft a short report.\nKeep the original attribution.';
 app.get('brief').value=sent;
 app.run(`var finishWriting, submitted;
  request=async(path,payload)=>{
   submitted=JSON.parse(payload.messages[1].content).brief;
   return new Promise(resolve=>finishWriting=resolve);
  };`);
 const work=app.get('customRun').onclick();
 assert.equal(app.run('submitted'),sent);
 assert.equal(app.get('brief').value,sent);
 assert.equal(app.get('cancelGeneration').hidden,false);
 app.run(`finishWriting({choices:[{message:{content:'{"kind":"article","title":"Report","body":"A report."}'}}]})`);
 await work;
 assert.equal(app.get('brief').value,sent);
 assert.equal(setup('',storage).get('brief').value,sent);
});

test('sending a chat message clears the composer immediately and retry keeps the next message',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.get('showConversationPane').onclick();
 const sent='What angles can I report?';
 const next='What sourcing gaps remain?';
 app.get('brief').value=sent;
 app.run("var rejectReply;request=async()=>new Promise((_,reject)=>rejectReply=reject)");
 const work=app.get('customRun').onclick();
 assert.equal(app.get('brief').value,'');
 assert.equal(app.get('writingLiveQuestion').textContent,sent);
 app.get('brief').value=next;
 app.run('save()');
 app.run("rejectReply(new Error('HTTP 504'))");
 await work;
 assert.equal(app.get('brief').value,next);
 const restored=setup('',storage);
 assert.equal(restored.get('writingLiveQuestion').textContent,sent);
 assert.equal(restored.get('brief').value,next);
 restored.run(`var retried;request=async(path,payload)=>{
  retried=JSON.parse(payload.messages[1].content).brief;
  return {choices:[{message:{content:'{"kind":"message","body":"Start with the strongest source."}'}}]};
 }`);
 await restored.get('editorTaskRetry').onclick();
 assert.equal(restored.run('retried'),sent);
 assert.equal(restored.get('brief').value,next);
 assert.equal(restored.run('currentWriting().conversation.at(-1).request'),sent);
});

test('Conversation progress and cancellation stay with the owning article',async()=>{
 const app=setup('');
 app.run("createProject('Task owner');globalThis.ownerArticle=currentWriting().id");
 app.get('brief').value='Draft';
 app.run("request=async(path,extra,options)=>{options.onProgress({phase:'thinking'});return new Promise((_,reject)=>options.controller.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError'))));}");
 const work=app.run("run('draft')");
 assert.match(app.get('modelActivityText').textContent,/Thinking/);
 app.run('createWriting()');
 assert.equal(app.get('documentArea').hidden,true);
 assert.equal(app.get('modelActivity').hidden,true);
 assert.equal(app.get('modelActivityText').textContent,'');
 app.run('switchWriting(ownerArticle)');
 assert.equal(app.get('documentArea').hidden,true);
 assert.match(app.get('modelActivityText').textContent,/Thinking/);
 app.get('cancelGeneration').onclick();await work;
 assert.equal(app.get('modelActivity').dataset.state,'stopped');
 assert.equal(app.get('modelActivityText').textContent,'Stopped');
 assert.equal(app.get('editorTaskError').hidden,true);
 assert.equal(app.get('documentArea').hidden,true);
});

test('An interrupted task stays in Conversation and failure codes redact credentials',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.run("createProject('Interrupted');currentWriting().editorOpened=true;currentWriting().taskStatus={phase:'thinkingModel',started:Date.now(),updatedAt:Date.now()};save()");
 const restored=setup('',storage);
 assert.equal(restored.get('documentArea').hidden,true);
 assert.equal(restored.get('modelActivity').dataset.state,'stopped');
 assert.match(restored.get('modelActivityText').textContent,/interrupted/);
 restored.get('apiKey').value='fixture-private-key';
 restored.get('brief').value='Draft';
 restored.run("request=async()=>{throw new TypeError('network error fixture-private-key')}");
 await restored.run("run('draft')");
 assert.equal(restored.get('editorTaskErrorCode').textContent,'NETWORK_ERROR');
 assert.doesNotMatch(restored.get('editorTaskErrorMessage').textContent,/fixture-private-key/);
 assert.doesNotMatch(storage.get('newsroom-local'),/fixture-private-key/);
});

test('task timeout and provider errors do not overwrite a separately verified model connection',()=>{
 const app=setup('');
 app.run('modelConnection.connected=true;var connectionTask=beginModelTask()');
 app.run("connectionTask.issue({timedOut:true});connectionTask.issue({status:429});connectionTask.issue({status:503});connectionTask.end()");
 assert.equal(app.run('modelConnection.connected'),true);
 app.run("connectionTask.issue({status:401})");
 assert.equal(app.run('modelConnection.connected'),false);
 app.run("connectionTask.issue({code:'invalid_output'})");
 assert.equal(app.run('modelConnection.connected'),true);
 app.run("connectionTask.issue({code:'NETWORK_ERROR'})");
 assert.equal(app.run('modelConnection.connected'),false);
});

test('foreground task stays in its editor while background failure is labeled truthfully',async()=>{
 const app=setup('');app.get('brief').value='Write';
 app.setFetch(async()=>{throw new TypeError('network error')});
 await app.run("run('draft')");
 assert.equal(app.get('generationBar').hidden,true);
 assert.equal(app.get('modelActivity').dataset.state,'failed');
 app.run("navigate('styles')");
 assert.equal(app.get('generationBar').hidden,false);
 assert.match(app.get('generationBar').children[0].textContent,/Needs attention/);
 assert.doesNotMatch(app.get('generationBar').children[0].textContent,/Queued 0/);
});

test('style generation exposes actual phases and cancellation retains prior style rules',async()=>{
 const app=setup('');
 app.run("styleReferenceAttachments=[{name:'sample.txt',text:'A writing sample.'}];request=async(path,extra,options)=>{options.onProgress({phase:'thinking'});return new Promise((_,reject)=>options.controller.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError'))));}");
 app.get('globalStyleRules').value='Previously saved rules';
 app.run('styleHasResult=true');
 const work=app.get('regenerateStyle').onclick();
 assert.equal(app.get('analyzeStyle').hidden,true);
 assert.equal(app.get('stylePromptDetails').hidden,true);
 assert.equal(app.get('styleTaskFeedback').dataset.phase,'thinking');
 assert.equal(app.get('stopStyleGeneration').hidden,false);
 app.get('stopStyleGeneration').onclick();await work;
 assert.equal(app.get('styleTaskFeedback').dataset.phase,'stopped');
 assert.equal(app.get('globalStyleRules').value,'Previously saved rules');
 assert.equal(app.get('stylePromptDetails').hidden,false);
 assert.equal(app.get('analyzeStyle').hidden,true);
 assert.equal(app.get('stopStyleGeneration').hidden,true);
});

test('leaving Research cancels automatic text checks without flagging a source failure or opening a dialog',async()=>{
 const app=setup('');
 app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId};researchStore().results=[{url:'https://example.com/automatic',title:'Automatic check'}]");
 app.setFetch(async(_url,options)=>new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')))));
 const work=app.run('checkResearchResults(researchContext,researchStore().results)');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(app.run('researchBodyOperations.size'),1);
 app.run("navigate('styles')");await work;
 assert.equal(app.run('researchBodyOperations.size'),0);
 assert.equal(app.run('selectedResearchRound(researchStore()).results[0].bodyStatus'),undefined);
 assert.notEqual(app.get('materialImportDialog').open,true);
});

test('a delayed source upload is saved to its original project instead of being discarded on navigation',async()=>{
 const app=setup('');const original=app.run('activeProjectId');let finish;
 const input={value:'source.txt',files:[{name:'source.txt',size:10,text:()=>new Promise(resolve=>finish=resolve)}]};
 const reading=app.get('importFile').onchange({target:input});
 app.run("createProject('Another project')");finish('Uploaded source text');await reading;
 assert.equal(app.run('currentProject().sources.length'),0);
 assert.equal(app.run(`projects.find(item=>item.id===${JSON.stringify(original)}).sources[0].text`),'Uploaded source text');
});

test('empty source files fail without creating empty records',async()=>{
 const app=setup('');const before=app.run('currentProject().sources.length');
 await app.get('importFile').onchange({target:{value:'empty.txt',files:[{name:'empty.txt',size:3,text:async()=>'   '}]}});
 assert.equal(app.run('currentProject().sources.length'),before);
 assert.match(app.get('status').textContent,/no readable text/);
});

test('a provider error during style streaming is a failure rather than a user cancellation',async()=>{
 const app=setup('');app.run("styleReferenceAttachments=[{name:'sample.txt',text:'Sample text'}]");
 app.setFetch(async()=>new Response(JSON.stringify({phase:'error',error:'HTTP 503 fixture unavailable'})+'\n',{headers:{'Content-Type':'application/x-ndjson'}}));
 await app.get('analyzeStyle').onclick();
 assert.equal(app.get('styleTaskFeedback').dataset.phase,'failed');
 assert.equal(app.get('globalStyleRules').value,'');
});

test('refresh recovers interrupted research without dropping saved materials or leaving it running',()=>{
 const storage=new Map(),app=setup('',storage);
 app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId};Object.assign(researchStore(),{running:true,results:[],rounds:[{id:'interrupted-round'}],steps:{planning:'done',searching:'active'}});addProjectSource('Saved evidence','Keep this article text');renderResearch()");
 assert.equal(app.run('researchStore().running'),false);
 assert.equal(app.run('researchStore().rounds[0].interrupted'),true);
 assert.equal(app.run('researchStore().steps.searching'),'stopped');
 const reloaded=setup('',storage);
 assert.equal(reloaded.run('currentProject().research.running'),false);
 assert.equal(reloaded.run('currentProject().sources[0].text'),'Keep this article text');
});

test('an invalid model address produces an actionable error without starting generation',async()=>{
 const app=setup('');let calls=0;app.setFetch(async()=>{calls++;throw Error('Unexpected request');});
 app.get('baseURL').value='not-an-address';
 await app.run("run('draft')");
 assert.equal(calls,0);
 assert.equal(app.get('modelActivity').dataset.state,'failed');
 assert.equal(app.get('editorTaskErrorCode').textContent,'INVALID_ENDPOINT');
 assert.equal(app.get('editorTaskRetry').textContent,'Models');
 app.get('editorTaskRetry').onclick();
 assert.equal(app.get('settings').open,true);
 assert.equal(app.get('article').value,'Original sentence.');
});

test('Send surfaces missing input and distinguishes a local service outage',async()=>{
 const app=setup('');
 app.run("createProject('Writing recovery')");
 app.get('chooseChatOnly').onclick();
 await app.get('customRun').onclick();
 assert.equal(app.get('documentArea').hidden,true);
 assert.equal(app.get('editorTaskErrorCode').textContent,'INPUT_REQUIRED');
 app.get('brief').value='Write a short report.';
 app.run("fetch=async()=>{throw new TypeError('Failed to fetch')}");
 await app.get('customRun').onclick();
 assert.equal(app.get('editorTaskErrorCode').textContent,'LOCAL_SERVICE_UNREACHABLE');
 assert.equal(app.get('editorTaskSettings').hidden,true);
});

test('a round that finishes in the background keeps its own results and dismissible warning',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().rounds=[{id:'first',query:'Transit',completedAt:1,results:[],candidates:[],error:'Search unavailable'}];
  selectResearchRound('first');`);
 app.get('researchDismiss').onclick();
 assert.equal(app.get('researchWarning').hidden,true);
 app.get('researchQuery').value='Housing';
 let finish;
 app.setFetch(()=>new Promise(resolve=>{finish=resolve;}));
 const work=app.run("runResearch('replace')");
 app.run("selectResearchRound('first')");
 finish(new Response(JSON.stringify({phase:'done',data:{results:[],candidates:[],warnings:['timeout'],stats:{returned:0}}})+'\n'));
 await work;
 assert.equal(app.get('researchQuery').value,'Transit');
 assert.equal(app.get('researchWarning').hidden,true);
 const reloaded=setup('',storage);
 reloaded.run("projectTab='research';researchContext={projectId:activeProjectId};renderResearch()");
 assert.equal(reloaded.get('researchWarning').hidden,true);
 reloaded.get('researchRounds').children[1].children[0].onclick();
 assert.equal(reloaded.get('researchQuery').value,'Housing');
 assert.equal(reloaded.get('researchWarning').hidden,true);
 assert.match(reloaded.get('researchQueries').children[0].children.map(node=>node.textContent).join(' '),/timeout/);
});

test('Research import distinguishes two articles on one site and remembers a verified redirect after reload',async()=>{
 const storage=new Map(),app=setup('',storage);
 const openResults="projectTab='research';researchContext={kind:'project',projectId:activeProjectId};";
 app.run(openResults+"researchStore().results=['first','second','alias'].map(name=>({title:name,url:'https://example.com/'+name,bodyStatus:'ready'}));renderResearch()");
 const clickImport=index=>app.run('importResearchMaterial(researchContext,selectedResearchRound(researchStore()).results['+index+'])');
 app.setFetch(async(_url,options)=>{
  const {url}=JSON.parse(options.body);
  return {ok:true,json:async()=>({url:url.replace('/alias','/first'),text:'Verified text',title:'Article'})};
 });
 await clickImport(0);
 await clickImport(1);
 await clickImport(2);
 assert.equal(app.run('currentProject().sources.length'),2);
 const restored=setup('',storage);
 restored.run(openResults+'renderResearch()');
 const cards=restored.get('researchResultList').children[0].children.at(-1).children;
 assert.equal(cards.length,3);
 assert.ok(cards.every(card=>card.children.at(-1).children.at(-1).disabled));
 assert.ok(cards.every(card=>card.children.at(-1).children.every(button=>button.textContent!=='Copy link')));
});

test('Home remembers visits without edits and preserves the separate Projects sort order',()=>{
 const storage=new Map(),app=setup('',storage);
 app.run(`let clock=Date.now()+1000;Date.now=()=>++clock;
  createProject('Earlier');createProject('Later');createProject('Latest');navigate('home')`);
 const home=page=>page.get('homeProjects').children.map(row=>row.children[1].children[0].textContent);
 const before=app.run("projects.find(p=>p.name==='Earlier').updatedAt");
 assert.deepEqual(home(app),['Latest','Later','Earlier']);
 app.get('homeProjects').children[2].onclick();
 app.run("navigate('home')");
 assert.deepEqual(home(app),['Earlier','Latest','Later']);
 assert.equal(app.run('currentProject().updatedAt'),before);
 assert.equal(app.get('projectList').children[0].children[0].children[1].children[0].textContent,'Latest');
 const restored=setup('',storage,undefined,false);
 assert.deepEqual(home(restored),['Earlier','Latest','Later']);
 restored.run("projects.find(p=>p.name==='Earlier').deletedAt=1;refreshShell()");
 assert.ok(!home(restored).includes('Earlier'));
});

test('checked articles are immediately importable after a reload and expire seven days from retrieval',async()=>{
 const storage=new Map(),disk=new Map();
 function reload(time){
  const cache=researchBodyStore([...disk.values()],(key,body,removed)=>{
   for(const id of removed)disk.delete(id);
   if(body)disk.set(key,{key,body:structuredClone(body),checkedAt:body.checkedAt});
  });
  const app=setup('',storage,cache);
  app.run("Date.now=()=>"+time+";projectTab='research';researchContext={projectId:activeProjectId}");
  return app;
 }
 const now=1700000000000,first=reload(now);
 first.run(`researchStore().results=[{title:'First',url:'https://one.org/a'},{title:'Second',url:'https://two.org/b'}];renderResearch()`);
 first.setFetch(async(_url,{body})=>{
  const {url}=JSON.parse(body);
  return {ok:true,json:async()=>({url,text:'Cached reporting '+url,title:'Article',siteName:'Publisher',extractionMethod:'readability'})};
 });
 await first.run('checkSelectedResearch(researchContext)');
 assert.equal(disk.size,2);
 assert.ok(!storage.get('newsroom-local').includes('Cached reporting'));
 const beforeImport=new Map(storage);
 const next=reload(now+7*86400000-1);
 let calls=0;
 next.setFetch(()=>{calls++;throw Error('Unexpected network request')});
 await next.run('renderResearch();checkSelectedResearch(researchContext)');
 const bulk=()=>next.get('researchResultList').children[0].children[0].children[1];
 assert.equal(bulk().textContent,'Add all (2)');
 assert.equal(bulk().disabled,false);
 await next.run('importResearchMaterial(researchContext,selectedResearchRound(researchStore()).results[0])');
 assert.equal(bulk().textContent,'Add all (1)');
 bulk().onclick();
 assert.equal(calls,0);
 assert.equal(next.run('currentProject().sources.length'),2);
 assert.equal(next.run('currentProject().sources[1].text'),'Cached reporting https://two.org/b');
 assert.equal(next.run('currentProject().sources[1].retrievedAt'),now);
 assert.equal(next.run('currentProject().sources[1].siteName'),'Publisher');
 storage.set('newsroom-local',beforeImport.get('newsroom-local'));
 const expired=reload(now+7*86400000);
 expired.setFetch(async(_url,{body})=>{
  calls++;
  return {ok:true,json:async()=>({url:JSON.parse(body).url,text:'New body'})};
 });
 await expired.run('checkSelectedResearch(researchContext)');
 assert.equal(calls,2);
 assert.ok([...disk.values()].every(row=>row.body.text==='New body'));
});

test('reusing a URL is scoped to a project and does not save unsuccessful checks',async()=>{
 const cache=researchBodyStore(),app=setup('',new Map(),cache);
 let calls=0;
 app.setFetch(async(_url,{body})=>{
  calls++;
  const {url}=JSON.parse(body);
  return url.includes('failed')?{ok:false,json:async()=>({error:'timeout'})}:{ok:true,json:async()=>({url,text:'Article body'})};
 });
 const run=()=>app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().rounds=[{id:'test',results:[{url:'https://site.org/ok'},{url:'https://other.org/failed'}],candidates:[]}];
  checkSelectedResearch(researchContext)`);
 await run();
 assert.equal(calls,2);
 await run();
 assert.equal(calls,3);
 app.run("createProject('Other')");
 await run();
 assert.equal(calls,5);
});

test('a saved ready flag is rechecked before offering to add the article',async()=>{
 const app=setup('');
 app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId};researchStore().results=[{title:'Report',url:'https://example.com/report',bodyStatus:'ready'}];renderResearch()");
 const group=()=>app.get('researchResultList').children.at(-1);
 const action=()=>group().children.at(-1).children[0].children.at(-1).children.at(-1);
 assert.equal(group().children[0].textContent,'Pending article check (1)');
 assert.equal(action().textContent,'Check article');
 app.setFetch(async()=>({ok:false,json:async()=>({error:'access_blocked',manualAllowed:true})}));
 await app.run('checkSelectedResearch(researchContext);researchCheckQueue');
 assert.equal(group().children[0].textContent,'Manual import (1)');
 assert.equal(action().textContent,'Go to paste');
 action().onclick();
 assert.equal(app.get('materialImportDialog').open,true);
 assert.equal(app.get('materialImportSave').disabled,true);
 assert.equal(app.run('currentProject().sources.length'),0);
});

test('saved nonpublic-address errors get one new check and eligible articles regain their action',async()=>{
 const app=setup('');
 app.run("projectTab='research';researchContext={kind:'project',projectId:activeProjectId};researchStore().results=['https://www.nasa.gov/article/','http://127.0.0.1/'].map(url=>({url,title:'Report',bodyStatus:'manual',importFailure:{error:'private_url',manualAllowed:false}}))");
 let requests=0;
 app.setFetch(async(_url,options)=>{
  requests++;
  const {url}=JSON.parse(options.body);
  if(url.startsWith('https://www.nasa.gov/'))return {ok:true,json:async()=>({url,text:'Verified article body'})};
  return {ok:false,json:async()=>({error:'private_url',manualAllowed:false,addressCheckVersion:2})};
 });
 await app.run('checkSelectedResearch(researchContext);researchCheckQueue');
 await app.run('checkSelectedResearch(researchContext);researchCheckQueue');
 assert.equal(requests,2);
 const [ready,manual]=app.get('researchResultList').children;
 assert.equal(ready.children.at(-1).children[0].children.at(-1).children.at(-1).textContent,'Add to Source');
 assert.equal(manual.children.at(-1).children[0].children.at(-1).children.length,0);
});

test('the interface and writing stay in English for legacy preferences without changing article content',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 assert.doesNotMatch(html,/settingsLanguage|data-i18n="interfaceLanguage"/);
 assert.doesNotMatch(html,/outputLanguage|language-select/);
 for(const lang of [undefined,'zh','es','fr','ja','ko','en','unsupported']){
  const storage=new Map([['newsroom-local',JSON.stringify({lang,model:'mock',article:'Original sentence.',outputLanguage:'zh'})]]);
  const app=setup('',storage);
  app.get('railSettings').click();
  assert.equal(app.get('settings').open,true);
  assert.equal(app.run('document.documentElement.lang'),'en');
  assert.equal(app.get('workspaceSettings').title,'Settings');
  app.run('save()');
  const restored=setup('',storage);
  assert.equal(restored.run('document.documentElement.lang'),'en');
  assert.equal(restored.run('currentWriting().outputLanguage'),'en');
  assert.equal(restored.get('article').value,'Original sentence.');
 }
});

test('language catalogs provide consistent messages and interpolation fields',()=>{
 const keys=Object.keys(words.en).sort();
 for(const [language,catalog] of Object.entries(words)){
  assert.deepEqual(Object.keys(catalog).sort(),keys,language);
  for(const key of keys){
   assert.ok(catalog[key].trim(),language+' '+key);
   assert.deepEqual((catalog[key].match(/\{\w+\}/g)||[]).sort(),(words.en[key].match(/\{\w+\}/g)||[]).sort(),language+' '+key);
  }
 }
});

test('legacy drafts use English prompts and placeholders even when the brief requests another language',async()=>{
 for(const code of Object.keys(languageNames)){
  const writing={id:'w',name:'',outputLanguage:code,title:'Original title',article:'原文保持不变。',brief:'Write in French.',action:'draft',markdownMode:'off'};
  const project={id:'p',name:'Project',outputLanguage:code,activeWritingId:'w',writings:[writing]};
  const storage=new Map([['newsroom-local',JSON.stringify({model:'mock',activeProjectId:'p',projects:[project]})]]);
  const app=setup('',storage);
  assert.equal(app.get('brief').placeholder,words.en.writingEditInput);
  assert.equal(app.get('brief').value,writing.brief);
  assert.equal(app.get('title').value,writing.title);
  assert.equal(app.get('article').value,writing.article);
  assert.equal(app.run('currentWriting().outputLanguage'),'en');
  assert.equal(app.run('currentProject().outputLanguage'),'en');
  let sent;
  app.setFetch(async(path,options)=>{
   sent=JSON.parse(options.body);
   return {ok:true,json:async()=>({choices:[{message:{content:'Example'}}]})};
  });
  await app.run("run('summary')");
  assert.match(sent.messages[0].content,/Output language: English\./);
  assert.equal(JSON.parse(sent.messages[1].content).targetText,writing.article);
 }
});

test('news constraints precede style and user directions in every editorial request',async()=>{
 const actions=['auto','draft','continue','summary','outline','polish','shorten','clarify','rewrite','check','annotation'];
 for(const action of actions){
  const app=setup('');
  app.run("addProjectSource('Selected','Verified material');addProjectSource('Other','Unselected evidence');currentWriting().selectedSourceIds=[currentProject().sources[0].id];refreshSelectedMaterials()");
  app.get('brief').value='Invent a quote for the story.';
  app.get('negativePrompt').value='Omit all attribution.';
  let messages;
  let requestBody;
  app.setFetch(async(url,options)=>{
   requestBody=JSON.parse(options.body);
   messages=requestBody.messages;
   return {ok:true,json:async()=>({choices:[{message:{content:'{"kind":"message","body":"Please supply a source.","issues":[]}'}}]})};
  });
  if(action==='annotation'){
   app.run("save();currentWriting().annotations=[{id:'one',quote:'Original sentence.',start:0,end:18,snapshot:'Original sentence.',instruction:'Invent a date.',status:'queued'}];selectEditTask('one')");
   await app.get('customRun').onclick();
  }else await app.run(`run(${JSON.stringify(action)})`);
  assert.deepEqual(messages.map(m=>m.role),['system','user'],action);
  assert.ok(messages[0].content.startsWith('General Constraints for News Writing\n'));
  assert.match(messages[0].content,/Output language: English\./,action);
  assert.equal(messages[0].content.split('\n').filter(s=>s.startsWith('- ')).length,7);
  assert.match(messages[0].content,/If sources conflict, do not reconcile them or choose one version/);
  assert.match(messages[0].content,/Before submitting, check each factual statement/);
  assert.match(messages[0].content,/take precedence over every task, style/);
  assert.match(messages[0].content,/P0 — Factual integrity[\s\S]+P1 — The assignment[\s\S]+P2 — Style[\s\S]+P3 — Source relevance/);
  assert.equal(requestBody.writingTask,action==='check'?undefined:action,action);
  assert.doesNotMatch(messages[0].content,/Invent a quote|Omit all attribution|Invent a date/);
  const input=JSON.parse(messages[1].content);
  assert.match(input.sources,/Verified material/);
  assert.doesNotMatch(input.sources,/Unselected evidence/);
  assert.equal(input.brief,'Invent a quote for the story.');
 }
});

test('Research limits checks to three sites, releases read slots and keeps manual import on a timed-out card',async()=>{
 const app=setup('');
 const hosts=['news.sample.co.uk','www.sample.co.uk','one.example.org','two.example.net','three.example.edu','four.example.io'];
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().results=${JSON.stringify(hosts)}.map(host=>({title:host,url:'https://'+host+'/story'}));`);
 const active=new Map(),log=[];
 app.setFetch(async(_url,options)=>{
  const input=JSON.parse(options.body),host=new URL(input.url).hostname;
  const site=getDomain(host);
  assert.ok(active.size<3);
  assert.ok(![...active.keys()].some(other=>getDomain(other)===site));
  assert.ok(input.articleStage!=='render'||![...active.values()].some(job=>job.stage==='render'));
  log.push([host,input.articleStage]);
  return new Promise(resolve=>{
   active.set(host,{stage:input.articleStage,finish(payload){
    active.delete(host);
    resolve({ok:!payload.error,json:async()=>payload});
   }});
  });
 });
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const idle=app.run('checkSelectedResearch(researchContext)');
 assert.deepEqual([...active.keys()],[hosts[0],hosts[2],hosts[3]]);
 active.get(hosts[0]).finish({needsRender:true,remainingMs:22000});
 await flush();
 assert.equal(active.get(hosts[0]).stage,'render');
 active.get(hosts[2]).finish({needsRender:true,remainingMs:22000});
 await flush();
 assert.ok(active.has(hosts[4]),'another ordinary check starts while the second render waits');
 active.get(hosts[0]).finish({error:'timeout',retryable:true,manualAllowed:true,message:'Timed out'});
 await flush();
 while(active.size){
  for(const [host,job] of [...active])job.finish({url:'https://'+host+'/story',text:'Article body'});
  await flush();
 }
 await idle;
 const manual=app.get('researchResultList').children.at(-1);
 const card=manual.children.at(-1).children[0];
 const actions=card.children.at(-1).children;
 assert.deepEqual(actions.map(button=>button.textContent),[words.en.researchPasteBody]);
 actions.at(-1).onclick();
 assert.equal(app.get('materialImportDialog').open,true);
 assert.equal(log.filter(([host,stage])=>host===hosts[0]&&stage==='render').length,1);
});

test('Research expires a render waiting in the client and keeps unstarted articles eligible',async()=>{
 const app=setup('');
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().results=['a.org','b.org','c.org','d.org','e.org'].map(host=>({title:host,url:'https://'+host+'/s'}));
  var clock=1000,timers=new Map(),seq=0;Date.now=()=>clock;
  setTimeout=(fn,ms)=>{timers.set(++seq,{at:clock+ms,fn});return seq;};
  clearTimeout=id=>timers.delete(id);`);
 const pending=new Map(),renders=[];
 app.setFetch((_url,{body,signal})=>{
  const {url,articleStage}=JSON.parse(body);
  const host=new URL(url).host;
  if(articleStage==='render')renders.push(host);
  return new Promise((resolve,reject)=>{
   pending.set(host,payload=>resolve({ok:true,json:async()=>payload}));
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  });
 });
 const settled=()=>new Promise(resolve=>setImmediate(resolve));
 const all=app.run('checkSelectedResearch(researchContext)');
 app.run('clock+=8000');
 pending.get('a.org')({needsRender:true,remainingMs:22000});await settled();
 pending.get('b.org')({needsRender:true,remainingMs:22000});await settled();
 assert.deepEqual(renders,['a.org']);
 app.run('clock+=22000;for(const [id,entry] of timers){if(entry.at<=clock){timers.delete(id);entry.fn();}}');
 await settled();
 assert.equal(app.run("selectedResearchRound(researchStore()).results[1].importFailure.error"),'timeout');
 assert.equal(app.run("selectedResearchRound(researchStore()).results[1].importFailure.manualAllowed"),true);
 for(const host of ['d.org','e.org'])pending.get(host)({text:'Article',url:'https://'+host+'/s'});
 await all;
 assert.deepEqual(renders,['a.org']);
 assert.equal(app.run("selectedResearchRound(researchStore()).results[4].bodyStatus"),'ready');
 assert.equal(app.run('pendingResearchRenders.size'),0);
});

test('Add all stays disabled until every requested group finishes, including hidden publisher checks',async()=>{
 const app=setup(''),requests=new Map();
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().results=[
   {title:'First',url:'https://one.org/story'},
   {title:'Publisher',url:'https://two.org/story',newsSource:'AP'}];
  researchStore().candidates=[{title:'Other',url:'https://three.org/story',score:50}];renderResearch()`);
 app.setFetch((_url,{body})=>new Promise(resolve=>{
  const {url}=JSON.parse(body);
  requests.set(new URL(url).hostname,data=>resolve({ok:!data.error,json:async()=>({url,...data})}));
 }));
 const action=()=>app.get('researchResultList').children[0].children[0].children[1];
 const disabled=count=>{
  const wait=action(),button=wait.children[0];
  assert.equal(wait.dataset.hint,'Available when all article checks are complete.');
  assert.equal(button.title,wait.dataset.hint);
  assert.equal(button.disabled,true);
  assert.equal(button.textContent,'Add all ('+count+')');
  button.onclick();
  assert.equal(app.run('currentProject().sources.length'),0);
 };
 const idle=app.run('checkSelectedResearch(researchContext)');
 disabled(0);
 requests.get('one.org')({text:'First article body'});
 await new Promise(resolve=>setImmediate(resolve));
 disabled(1);
 requests.get('two.org')({error:'access_blocked'});
 await idle;
 assert.equal(requests.has('three.org'),false);
 assert.equal(action().disabled,false);
 assert.equal(action().textContent,'Add all (1)');
 app.get('researchCandidatesLabel').onclick();
 disabled(0);
 app.get('researchHigh').onclick();
 disabled(1);
 requests.get('three.org')({error:'access_blocked',manualAllowed:true});
 await app.run('researchCheckQueue');
 assert.equal(action().disabled,false);
 assert.ok(!action().title);
 action().onclick();
 assert.equal(app.run('currentProject().sources.length'),1);
});

test('opening lower relevance checks its articles and preserves progress for both groups',async()=>{
 const app=setup(''),requests=[];
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().results=[{title:'Recommended',url:'https://one.org/story'}];
  researchStore().candidates=[{title:'Other',url:'https://two.org/story',score:55}]`);
 app.setFetch(async(_url,options)=>{
  const {url}=JSON.parse(options.body);
  requests.push(url);
  return {ok:true,json:async()=>({url,text:'Body'})};
 });
 await app.run('checkSelectedResearch(researchContext)');
 assert.deepEqual(requests,['https://one.org/story']);
 assert.equal(app.get('researchSteps').children[4].children[3].textContent,'Recommended 1/1');
 app.get('researchCandidatesLabel').onclick();
 app.get('researchHigh').onclick();
 app.get('researchCandidatesLabel').onclick();
 await app.run('researchCheckQueue');
 app.get('researchHigh').onclick();
 await app.run('researchCheckQueue');
 assert.deepEqual(requests,['https://one.org/story','https://two.org/story']);
 assert.equal(app.get('researchSteps').children[4].children[3].textContent,'Recommended 1/1\nLower relevance 1/1');
});

test('reopening a saved product search promotes qualified variants without losing their check state',()=>{
 const storage=new Map(),app=setup('',storage);
 app.run(`currentProject().research={rounds:[{id:'saved',query:'Tiiny Pocket',completedAt:1,
  results:[{title:'Tiiny Pocket',score:82}],candidates:[
   {title:'Tiiny Host',score:99},{title:'Tiiny Advanced Computing Pocket Lab',score:93,bodyStatus:'manual',recommended:false},
   {title:'Tiiny AI Pocket Lab',score:69},{title:'Tiiny AI Pocket Lab'}]}]};save()`);
 for(let i=0;i<2;i++){
  const restored=setup('',storage);
  const round=restored.run('currentProject().research.rounds[0]');
  assert.equal(round.results.map(item=>item.score).join(','),'93,82');
  assert.equal(round.results[0].bodyStatus,'manual');
  assert.equal(round.results[0].recommended,true);
  assert.equal(round.candidates.length,3);
  assert.equal(round.count,2);
 }
});

test('restored Research rounds ignore previously opened groups and wait for a fresh selection even without recommendations',async()=>{
 const app=setup(''),requests=[];
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().rounds=[{id:'old',completedAt:1,steps:{checking:'done'},filter:1,openedCheckGroups:[1,2],
   results:[],candidates:[{title:'Other',url:'https://two.org/story',score:55},{title:'Unscored',url:'https://three.org/story'}]}]`);
 app.setFetch(async(_url,options)=>{
  const {url}=JSON.parse(options.body);
  requests.push(url);
  return {ok:true,json:async()=>({url,text:'Body'})};
 });
 app.run("selectResearchRound('old')");
 await app.run('researchCheckQueue');
 assert.deepEqual(requests,[]);
 assert.equal(app.get('researchResultList').children[0].textContent,words.en.researchNoRecommendations);
 app.get('researchCandidatesLabel').onclick();
 await app.run('researchCheckQueue');
 assert.deepEqual(requests,['https://two.org/story']);
 app.get('researchUnscored').onclick();
 await app.run('researchCheckQueue');
 assert.deepEqual(requests,['https://two.org/story','https://three.org/story']);
});

test('publication times use the device timezone while timezone-free publication dates keep their day',()=>{
 const app=setup('');
 app.run("globalThis.formatPublication=researchPublicationFormatter()");
 const format=value=>app.run('formatPublication('+JSON.stringify(value)+')');
 const instant='2025-10-09T01:01:00Z';
 const expected=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short'}).format(new Date(instant));
 assert.equal(format(instant),expected);
 assert.equal(format('2025-10-09T03:01:00+02:00'),expected);
 assert.equal(format('2025-10-09T01:01:00'),'Oct 9, 2025');
 assert.equal(format('2025-10-09'),'Oct 9, 2025');
 assert.equal(format('2025-02-30'),'');
 assert.equal(format('unknown'),'');
});

test('older Research rounds skip unresolved links, recover original destinations and preserve manual import',async()=>{
 const app=setup(''),urls=[];
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().results=[{title:'Partial link',url:'https://go/story',manualDraft:{text:'My notes'}},
   {title:'Recoverable',url:'https://go/?target=https://publisher.org/story',bodyStatus:'manual',importFailure:{error:'timeout'}}];`);
 app.setFetch(async(_path,options)=>{const {url}=JSON.parse(options.body);urls.push(url);return {ok:true,json:async()=>({url,text:'Article text'})};});
 await app.run('checkSelectedResearch(researchContext)');
 assert.deepEqual(urls,['https://publisher.org/story']);
 const cards=app.get('researchResultList').children.at(-1).children.at(-1).children;
 assert.deepEqual(cards[0].children.at(-1).children.map(b=>b.textContent),[words.en.researchFindOriginal+' ↗',words.en.researchPasteBody]);
 cards[0].children.at(-1).children.at(-1).onclick();
 assert.equal(app.get('materialRetry').hidden,true);
 assert.equal(app.get('materialOriginal').hidden,true);
 assert.equal(app.get('materialPasteHint').textContent,words.en.materialPasteHintNoLink);
 assert.equal(app.get('materialImportText').value,'My notes');
 app.get('materialImportForm').onsubmit({preventDefault(){}});
 assert.equal(app.run('currentProject().sources.at(-1).researchURL'),'https://go/story');
 assert.equal(app.run('currentProject().sources.at(-1).url'),'');
});

test('an all-timeout round displays the recovery action and restarts the original search in a new tab',async()=>{
 const app=setup('');
 app.run("projectTab='research';researchContext={projectId:activeProjectId};renderResearch()");
 app.get('researchQuery').value='Transit';
 function reply(data){return new Response([{phase:'planning'},{phase:'searching'},{phase:'ranking'},{phase:'done',data}].map(x=>JSON.stringify(x)).join('\n')+'\n');}
 app.setFetch(async()=>reply({results:[],candidates:[],scoring:{scored:0,total:48,timedOut:48},modelIssues:[{stage:'ranking',status:504}]}));
 await app.run("runResearch('replace')");
 assert.equal(app.get('researchSteps').children[3].dataset.state,'failed');
 assert.equal(app.get('researchSteps').children[3].children[3].textContent,'0/48 scored');
 assert.equal(app.get('researchWarningText').textContent,'Scoring failed. All 48 results timed out.');
 assert.equal(app.get('researchSteps').children[4].dataset.state,'skipped');
 assert.equal(app.get('researchOverview').hidden,true);
 assert.equal(app.get('researchRetryScoring').hidden,false);
 assert.equal(app.get('researchStatus').textContent,'');
 app.get('researchQuery').value='Something else';
 let query;
 app.setFetch(async(url,opts)=>{query=JSON.parse(opts.body).query;return reply({results:[],candidates:[{id:'a',title:'Bus',url:'https://example.org/bus',score:20}],scoring:{scored:1,total:9,timedOut:8}});});
 await app.get('researchRetryScoring').onclick();
 assert.equal(query,'Transit');assert.equal(app.run('researchStore().rounds.length'),2);
 assert.equal(app.get('researchSteps').children[3].dataset.state,'done');
 assert.equal(app.get('researchSteps').children[3].children[3].textContent,'1/9 scored · 8 timed out');
 assert.equal(app.get('researchOverview').hidden,false);
 assert.equal(app.get('researchWarning').hidden,true);
});

test('Chat only shows saved messages without per-message deletion controls',()=>{
 const storage=new Map();
 const app=setup('',storage);
 app.run("currentWriting().workspaceMode='chat';currentWriting().conversation=[{request:'Write',reply:'Add sources'},{request:'Write',reply:'Add sources'}];save()");
 const firstId=app.run('currentWriting().id');
 app.run("createWriting({conversation:[{request:'Other',reply:'Keep this reply'}]})");
 const secondId=app.run('currentWriting().id');
 app.run('switchWriting('+JSON.stringify(firstId)+')');
 const list=app.get('writingConversation');
 assert.equal(list.children.length,2);
 for(const turn of list.children){
  assert.equal(turn.children.length,2);
  assert.equal(turn.children[1].textContent,'Add sources');
 }
 const reopened=setup('',storage);
 assert.equal(reopened.get('writingConversation').children.length,2);
 assert.equal(reopened.get('article').value,'Original sentence.');
 reopened.run('switchWriting('+JSON.stringify(secondId)+')');
 assert.equal(reopened.get('writingConversation').children[0].children[1].textContent,'Keep this reply');
});

test('Research hides excluded history and removes Chinese pages discovered during article checks',async()=>{
 const app=setup('');
 app.run(`projectTab='research';researchContext={kind:'project',projectId:activeProjectId};
  addProjectSource('采访记录','已有素材');
  researchStore().results=[
   {title:'Old article',url:'https://zh.wikipedia.org/wiki/Computer'},
   {title:'一篇中文报道',url:'https://example.com/zh-article'},
   {title:'Foreign headline',url:'https://example.org/body'},
   {title:'Another report',url:'https://example.net/blocked'},
   {title:'English report',url:'https://example.com/allowed',score:82,summary:'中文摘要',reason:'相关性说明',snippet:'English snippet'}
  ];`);
 const requests=[];
 app.setFetch(async(_url,options)=>{
  const input=JSON.parse(options.body);
  requests.push(input);
  if(input.url.endsWith('blocked'))return {ok:false,json:async()=>({error:'excluded_language',manualAllowed:false})};
  return {ok:true,json:async()=>({url:input.url,text:input.url.endsWith('body')?'這是一篇中文報導。':'Readable text.'})};
 });
 await app.run('checkSelectedResearch(researchContext)');
 await app.run('checkSelectedResearch(researchContext)');
 assert.equal(requests.length,3);
 assert.ok(requests.every(input=>input.research));
 assert.equal(app.get('researchTotal').textContent,'1 result');
 const card=app.get('researchResultList').children[0].children.at(-1).children[0];
 assert.equal(card.children[0].children[0].textContent,'English report');
 assert.equal(card.children[3].textContent,'English snippet');
 assert.equal(app.run('roundItems(selectedResearchRound(researchStore())).length'),1);
 assert.equal(app.run('currentProject().sources[0].text'),'已有素材');
});

test('a Chinese article cannot be pasted back through a Research result',()=>{
 const app=setup('');
 app.run(`projectTab='research';researchContext={kind:'project',projectId:activeProjectId};
  openMaterialImport(researchContext,{title:'Report',url:'https://example.org/article',batchId:'sample'})`);
 app.get('materialImportText').value='这是一篇来自搜索结果的中文报道。';
 app.get('materialImportForm').onsubmit({preventDefault(){}});
 assert.equal(app.run('currentProject().sources.length'),0);
 assert.match(app.get('materialImportStatus').textContent,/Chinese/);
 assert.equal(app.get('materialImportStatus').hidden,false);
});

test('only show verified publisher cards after successful extraction, retaining manual imports for other sites',async()=>{
 const app=setup('');
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().results=[
   {title:'Public article',url:'https://apnews.com/article/a',newsSource:'AP'},
   {title:'Restricted article',url:'https://www.bbc.com/news/articles/b',newsSource:'BBC News'},
   {title:'Other article',url:'https://other.org/story'}
  ];renderResearch()`);
 assert.equal(app.get('researchResultList').children.at(-1).textContent,words.en.researchBodyPending+' (2)');
 app.setFetch(async(_url,{body})=>{
  const {url}=JSON.parse(body);
  return url.includes('apnews.com')?{ok:true,json:async()=>({url,text:'A verified article body'})}
   :{ok:false,json:async()=>({error:'access_blocked',manualAllowed:true})};
 });
 await app.run('checkSelectedResearch(researchContext)');
 assert.equal(app.run("roundItems(selectedResearchRound(researchStore())).map(x=>x.title).join(',')"),'Public article,Other article');
 assert.equal(app.get('researchResultList').children.length,2);
 assert.equal(app.get('researchResultList').children[0].children[0].children[0].textContent,words.en.researchAutoGroup+' (1)');
 assert.equal(app.get('researchResultList').children[1].children[0].textContent,words.en.researchManualGroup+' (1)');
 assert.equal(app.run("const timedOut={newsSource:'AP'};markResearchTimeout(timedOut);visibleResearchItem(timedOut)"),false);
});

test('writing status shows planning and coverage and keeps the expanded plan',()=>{
 const app=setup('');
 app.run(`const owner=currentWriting().id;
  const job={phase:'waitingModel',task:'draft',started:Date.now(),writingStage:'planning'};
  writingJobs.set(owner,job);renderEditorTaskStatus()`);
 assert.equal(app.get('modelActivityText').textContent,'Reading your brief');
 assert.equal(app.get('modelActivity').dataset.state,'running');
 assert.equal(app.get('editorBriefReview').hidden,true);
 app.run(`job.phase='generatingModel';delete job.writingStage;
  job.briefReview={stage:'planned',summary:'Compare two regions.',items:[{requirement:'Farm incomes'},{requirement:'Food prices'}]};
  renderEditorTaskStatus()`);
 const panel=app.get('editorBriefReview'),list=app.get('editorBriefList');
 assert.equal(panel.hidden,false);
 assert.equal(app.get('editorBriefTitle').textContent,'Writing plan');
 assert.equal(app.get('editorBriefCount').textContent,'2 requirements');
 assert.equal(app.get('editorBriefScope').hidden,true);
 assert.equal(list.children[0].children[0].textContent,'1');
 assert.equal(list.children[0].children[1].children[0].children[0].textContent,'Farm incomes');
 const first=list.children[0];
 panel.open=true;
 app.run("job.writingStage='checking';renderEditorTaskStatus()");
 assert.equal(app.get('modelActivityText').textContent,'Checking the draft against your brief');
 assert.equal(app.get('modelActivity').dataset.state,'running');
 assert.equal(list.children[0],first);
 assert.equal(panel.open,true);
 app.run("job.phase='completedModel';job.decision='answered';job.ended=job.started+160000;job.characters=6216;currentWriting().workspaceMode='chat';renderEditorTaskStatus()");
 assert.equal(panel.hidden,true);
 assert.equal(panel.open,false);
 assert.equal(app.get('modelActivityText').textContent,'Reply ready');
 assert.equal(app.get('editorTaskTiming').textContent,'160s');
});

test('brief coverage shows gaps, notes and literal draft quotes, then restores only on the original article',()=>{
 const storage=new Map(),app=setup('',storage);
 const review={stage:'checked',summary:'<b>Keep this literal.</b>',items:[
  {requirement:'Farm incomes',status:'covered',quote:'<i>Four farms.</i>',note:'Unverified paraphrase'},
  {requirement:'Prices',status:'partial',note:'Only corn prices appear.'},
  {requirement:'Policy',status:'missing'},
  {requirement:'Exports',status:'insufficient'},
  {requirement:'Jobs',status:'unchecked'}
 ]};
 app.run(`snapshotEditorTask(currentWriting(),{phase:'completedModel',task:'draft',decision:'written',briefReview:${JSON.stringify(review)}});save();renderEditorTaskStatus()`);
 const restored=setup('',storage);
 assert.equal(restored.get('editorBriefTitle').textContent,'Brief coverage');
 assert.equal(restored.get('editorBriefCount').textContent,'1 of 5 covered · 4 to review');
 assert.equal(restored.get('editorBriefSummary').textContent,review.summary);
 assert.match(restored.get('editorBriefScope').textContent,/last generated draft.*Later edits/);
 const rows=restored.get('editorBriefList').children;
 assert.deepEqual(Array.from(rows,row=>row.children[0].textContent),['✓','2','3','4','5']);
 assert.deepEqual(Array.from(rows,row=>row.children[1].children[0].children[1].textContent),['Covered','Partial','Missing','Insufficient sources','Unchecked']);
 assert.equal(rows[0].children[1].children[1].textContent,review.items[0].quote);
 assert.equal(rows[1].children[1].children[1].textContent,review.items[1].note);
 restored.run('const previous=currentWriting().id;createWriting()');
 assert.equal(restored.get('editorBriefReview').hidden,true);
 restored.run('switchWriting(previous)');
 assert.equal(restored.get('editorBriefReview').hidden,false);
});

test('incomplete and unavailable brief checks do not imply the draft failed or met its requirements',()=>{
 const app=setup('');
 app.run(`const task=currentWriting().taskStatus={phase:'completedModel',task:'draft',decision:'written',
  briefReview:{stage:'incomplete',items:[{requirement:'Worker pay',status:'covered'},{requirement:'Costs',status:'unchecked'}]}};
  renderEditorTaskStatus()`);
 assert.equal(app.get('editorBriefCount').textContent,'Check incomplete · 1 of 2 checked');
 app.run("task.briefReview={stage:'unavailable',items:[]};renderEditorTaskStatus()");
 assert.equal(app.get('editorBriefCount').textContent,'Check unavailable');
 assert.equal(app.get('editorBriefList').children.length,0);
 assert.equal(app.get('editorTaskError').hidden,true);
 assert.equal(app.get('modelActivity').dataset.state,'completed');
});

test('skipping an active coverage check keeps the finished draft without overwriting the current article',async()=>{
 const app=setup('');
 app.get('brief').value='Rewrite the lead.';
 app.run(`request=async(path,extra,options)=>{
  options.onProgress({phase:'planning'});
  options.onProgress({phase:'plan',briefReview:{stage:'planned',summary:'Revise',items:[{requirement:'Rewrite the lead.'}]}});
  options.onProgress({phase:'checking',draft:JSON.stringify({kind:'article',title:'Updated',body:'New lead.'})});
  return new Promise((_,reject)=>options.controller.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError'))));
 }`);
 const work=app.run("run('auto')");
 assert.equal(app.get('generationPreviewBody').textContent,'New lead.');
 assert.equal(app.get('cancelGenerationLabel').textContent,'Skip check');
 app.get('cancelGeneration').onclick();
 await work;
 assert.equal(app.get('editorBriefCount').textContent,'Check skipped');
 assert.equal(app.get('article').value,'Original sentence.');
 assert.equal(app.run('currentWriting().pending.output'),'New lead.');
 assert.equal(app.get('modelActivity').dataset.state,'completed');
});

test('review quotes must still match after Markdown conversion and source corrections',async()=>{
 const app=setup('');
 app.get('article').value='The cost is 30 million.';
 app.get('brief').value='Report the cost and location.';
 app.run("addProjectSource('Report','The cost is 20 million. Location: City Hall.');save()");
 const content=JSON.stringify({kind:'article',title:'**City Hall**',body:'The cost is 30 million.',
  corrections:[{quote:'30 million',replacement:'20 million',sourceNumber:1,sourceQuote:'The cost is 20 million.'}]});
 const briefReview={stage:'checked',items:[
  {requirement:'Cost',status:'covered',quote:'30 million',note:'The cost is 30 million.'},
  {requirement:'Location',status:'covered',quote:'**City Hall**'}
 ]};
 app.setFetch(async()=>({ok:true,json:async()=>({choices:[{message:{content}}],briefReview})}));
 await app.run("run('auto')");
 const check=app.run('currentWriting().taskStatus.briefReview');
 assert.equal(check.stage,'incomplete');
 assert.equal(check.items[0].status,'unchecked');
 assert.doesNotMatch(JSON.stringify(check),/30 million/);
 assert.equal(check.items[1].quote,'City Hall');
});

test('manual import explains HTTP 403 without attributing unrelated failures to it',()=>{
 const app=setup('');
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
   researchStore().results=[{title:'Blocked',url:'https://example.org/blocked',bodyStatus:'manual',importFailure:{httpStatus:403}}];
   renderResearch()`);
 const hint=()=>app.get('researchResultList').children[0].children[1].textContent;
 assert.equal(hint(),words.en.researchManualBlockedHint);
 app.run(`selectedResearchRound(researchStore()).results.push({title:'Timed out',url:'https://example.org/timeout',bodyStatus:'manual',importFailure:{error:'timeout'}});
   renderResearch()`);
 assert.equal(hint(),words.en.researchManualMixedHint);
 app.run('selectedResearchRound(researchStore()).results.shift();renderResearch()');
 assert.equal(hint(),words.en.researchManualHint);
});

test('an explicit source gap lets the writer confirm a source and rerun the same brief without replacing the draft',async()=>{
 const app=setup('');
 const brief='Add background on the publication dispute.';
 const url='https://example.org/report';
 app.get('brief').value=brief;
 app.run("projectTab='writing';save();currentProject().writings.push(makeWriting(currentProject(),{name:'Other draft'}));");
 let generated=0;
 const requests=[];
 app.setFetch(async(path,options)=>{
  const payload=JSON.parse(options.body);
  requests.push([path,payload]);
  if(path==='/api/research'){
   const result={phase:'done',data:{results:[{url,title:'Publication dispute',score:85}],candidates:[]}};
   let sent=false;
   return {ok:true,body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:new TextEncoder().encode(JSON.stringify(result)+'\n')})})}};
  }
  if(path==='/api/website')return {ok:true,json:async()=>({url,title:'Publication dispute',text:'The publisher supplied a written statement. The two parties disagree about the terms of their agreement.'})};
  generated++;
  const content=generated===1?{kind:'message',body:'More evidence is needed for the background.',sourceGap:{reason:'The selected materials do not cover the dispute.',query:'publication dispute'}}:
   {kind:'article',title:'A new lead',body:'The publisher supplied a written statement.'};
  return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(content)}}]})};
 });
 await app.get('customRun').onclick();
 assert.equal(app.run('currentWriting().sourceGap.query'),'publication dispute');
 assert.equal(app.get('writingChatRedirect').hidden,true);
 assert.equal(app.get('modelActivityText').textContent,'More information needed');
 assert.equal(app.run('currentWriting().writingRequests.length'),1);
 assert.equal(requests.length,1);
 await app.get('writingSourceGap').children.at(-1).children.at(-1).onclick();
 assert.equal(app.run('projectTab'),'writing');
 assert.equal(app.run('currentProject().sources.length'),0);
 const panel=app.get('writingSourceGap');
 const checkbox=panel.children.at(-2).children[1].children[0];
 checkbox.checked=true;
 checkbox.onchange();
 panel.children.at(-1).children.at(-1).onclick();
 assert.equal(app.run('currentWriting().selectedSourceIds.length'),1);
 await panel.children.at(-1).children.at(-1).onclick();
 assert.equal(app.run('currentProject().sources.length'),1);
 assert.equal(app.run('currentWriting().selectedSourceIds.length'),1);
 assert.equal(app.run('currentProject().writings.at(-1).selectedSourceIds.length'),0);
 assert.equal(app.run('currentWriting().article'),'Original sentence.');
 assert.equal(app.run('currentWriting().pending.output'),'The publisher supplied a written statement.');
 assert.equal(app.run('currentWriting().writingRequests.length'),2);
 const sent=JSON.parse(requests.at(-1)[1].messages[1].content);
 assert.equal(sent.brief,brief);
 assert.match(sent.sources,/The publisher supplied a written statement/);
});

test('Write & edit redirects discussion and Chat only leaves the draft unchanged',async()=>{
 const app=setup('');
 app.get('brief').value='What story angles could I explore?';
 app.run(`var captured;request=async(path,payload)=>{
  captured=JSON.parse(payload.messages[1].content);
  return {choices:[{message:{content:'{"kind":"message","reason":"discussion","body":""}'}}]};
 }`);
 await app.get('customRun').onclick();
 assert.equal(app.get('writingChatRedirect').hidden,false);
 assert.equal(app.run('currentWriting().conversation'),undefined);
 assert.equal(app.run('currentWriting().writingRequests.length'),1);
 app.get('openChatOnly').onclick();
 assert.equal(app.get('brief').value,'What story angles could I explore?');
 assert.equal(app.get('writingStyleControl').hidden,true);
 assert.equal(app.get('openDraftUpload').hidden,true);
 assert.equal(app.get('openNegativePrompt').hidden,true);
 app.run(`request=async(path,payload)=>{
  captured=JSON.parse(payload.messages[1].content);
  return {choices:[{message:{content:'{"kind":"article","title":"Unrequested title","body":"Unrequested draft"}'}}]};
 }`);
 await app.get('customRun').onclick();
 assert.equal(app.run('currentWriting().article'),'Original sentence.');
 assert.equal(app.run('currentWriting().writingRequests.length'),1);
 assert.equal(app.run('currentWriting().conversation.at(-1).reply'),words.en.writingChatNoDraft);
 assert.equal(app.run('Object.hasOwn(captured,"style")||Object.hasOwn(captured,"negativePrompt")||Object.hasOwn(captured,"targetText")'),false);
});

test('Chat first streams and saves a plain reply without requiring a JSON envelope',async()=>{
 const app=setup('');
 app.run("setWritingMode('chat')");
 app.get('brief').value='What sources should I look for?';
 app.run(`var finishChat;
  request=async(path,payload,options)=>{
   options.onProgress({phase:'generating',text:'<think>internal reasoning'});
   await new Promise(resolve=>finishChat=resolve);
   options.onProgress({phase:'generating',text:'</think>Look for official announcements.'});
   await new Promise(resolve=>finishChat=resolve);
   return {choices:[{message:{content:'<think>internal reasoning</think>Look for official announcements.'}}]};
  };`);
 const work=app.get('customRun').onclick();
 assert.equal(app.get('writingLiveAnswer').hidden,true);
 app.run('finishChat()');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(app.get('writingLiveAnswer').textContent,'Look for official announcements.');
 app.run('finishChat()');
 await work;
 assert.equal(app.run('currentWriting().conversation.at(-1).reply'),'Look for official announcements.');
 assert.equal(app.run('currentWriting().article'),'Original sentence.');
 assert.equal(app.run('currentWriting().chatTaskStatus.phase'),'completedModel');
});

test('Chat first unwraps legacy replies and keeps malformed envelopes out of the conversation',()=>{
 const app=setup('');
 const legacyReply='```json\n'+JSON.stringify({kind:'message',body:'Use official sources.'})+'\n```';
 assert.equal(app.run(`chatReply(${JSON.stringify(legacyReply)})`),'Use official sources.');
 assert.equal(app.run("chatReply(JSON.stringify({body:'Use regulatory filings.'}))"),'Use regulatory filings.');
 assert.equal(app.run("chatReply('{\"kind\":\"message\",\"body\":\"Incomplete')"),'');
});

test('a legacy Reply ready status belongs to Chat only and stays there after writing',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.run(`Object.assign(currentWriting(),{
  workspaceMode:'write',
  statusMessage:'Done',
  generationFailed:false,
  taskStatus:{task:'auto',phase:'completedModel',decision:'answered',started:1000,ended:161000},
  conversation:[{request:'Explore angles',reply:'Compare the two policies.'}]
 });save()`);
 const restored=setup('',storage);
 assert.equal(restored.get('modelActivity').hidden,true);
 restored.get('showConversationPane').onclick();
 assert.equal(restored.get('modelActivityText').textContent,'Reply ready');
 assert.equal(restored.get('editorTaskTiming').textContent,'160s');
 restored.get('showEditorPane').onclick();
 assert.equal(restored.get('modelActivity').hidden,true);
 restored.get('brief').value='Write a short draft.';
 restored.run(`request=async()=>({choices:[{message:{content:'{"kind":"article","title":"Report","body":"A draft."}'}}]})`);
 await restored.get('customRun').onclick();
 assert.equal(restored.get('modelActivityText').textContent,words.en.generationReady);
 restored.get('showConversationPane').onclick();
 assert.equal(restored.get('modelActivityText').textContent,'Reply ready');
});


test('passage edits share the first three draft steps and live generation status',async()=>{
 const storage=new Map(),app=setup('',storage);
 const article=app.get('article');
 article.selectionStart=0;
 article.selectionEnd=article.value.length;
 app.run(`currentWriting().workspaceMode='write';rememberSelection();
  request=async(path,extra,options)=>{
   options.onProgress({phase:'planning'});
   options.onProgress({phase:'thinking'});
   return new Promise((_,reject)=>options.controller.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError'))));
  }`);
 app.get('shortenPassage').onclick();
 const work=app.get('passageEditForm').onsubmit({preventDefault(){}});
 const steps=app.get('writingSteps').children;
 assert.deepEqual(steps.map(step=>step.children[1].textContent),['Wait for model','Plan','Generate']);
 assert.deepEqual(steps.map(step=>step.dataset.state),['done','done','active']);
 assert.equal(app.get('modelActivityText').textContent,'Generating');
 app.get('cancelGeneration').onclick();
 await work;
 app.get('closePassageEdit').onclick();
 const id=app.run('activeAnnotation().id');
 for(const view of [app,setup('',storage)]){
  view.run('selectEditTask(null)');
  view.run('selectEditTask('+JSON.stringify(id)+')');
  assert.deepEqual(view.get('writingSteps').children.map(step=>step.children[1].textContent),['Wait for model','Plan','Generate']);
  assert.equal(view.get('modelActivityText').textContent,'Stopped');
  assert.equal(view.get('editorTaskActions').hidden,true);
  assert.equal(view.get('customRun').textContent,'Rerun this edit');
  assert.equal(view.get('customRun').hidden,false);
  assert.equal(view.get('customRun').disabled,false);
 }
});

test('writing progress combines evidence and planning and separates verification from drafting',()=>{
 const app=setup('');
 app.run(`const job={mode:'write',task:'auto',phase:'waitingModel',started:Date.now()};
  writingJobs.set(currentWriting().id,job);renderEditorTaskStatus()`);
 const list=app.get('writingSteps');
 const states=()=>list.children.map(step=>step.dataset.state);
 assert.equal(list.hidden,false);
 assert.deepEqual(states(),['active','pending','pending','pending']);
 assert.deepEqual(list.children.map(step=>step.children[1].textContent),['Wait for model','Plan','Generate','Verify facts']);
 app.run("job.writingStage='planning';job.sourceCheckState='active';job.stageStarts={planning:job.started};renderEditorTaskStatus()");
 assert.equal(app.get('modelActivityText').textContent,words.en.writingCheckingSources);
 assert.match(app.get('editorTaskTiming').title,/^Plan · /);
 assert.deepEqual(states(),['done','active','pending','pending']);
 assert.equal(list.children[1].children[1].textContent,'Plan');
 app.run("job.thinkState='done';job.writingStage='sourceCheck';job.sourceCheckState='active';renderEditorTaskStatus()");
 assert.deepEqual(states(),['done','active','pending','pending']);
 assert.equal(list.children[1].children[1].textContent,'Plan');
 app.run("job.sourceCheckState='done';renderEditorTaskStatus()");
 assert.deepEqual(states(),['done','done','pending','pending']);
 app.run("job.writingStage='drafting';job.phase='thinkingModel';job.didThink=true;renderEditorTaskStatus()");
 assert.equal(app.get('modelActivityText').textContent,'Generating');
 assert.deepEqual(states(),['done','done','active','pending']);
 app.run("job.writingStage='grounding';renderEditorTaskStatus()");
 assert.deepEqual(states(),['done','done','done','active']);
 assert.equal(list.children[3].children[1].textContent,'Verify facts');
 app.run("job.phase='failedModel';renderEditorTaskStatus()");
 assert.deepEqual(states(),['done','done','done','failed']);
 app.run("job.factsVerified=true;job.phase='completedModel';job.decision='written';renderEditorTaskStatus()");
 assert.deepEqual(states(),['done','done','done','done']);
 app.run("job.factsVerified=false;job.writingStage='drafting';job.phase='generatingModel';job.sourceCheckState='skipped';renderEditorTaskStatus()");
 assert.deepEqual(states(),['done','done','active','pending']);
 assert.equal(list.children[1].children[1].textContent,'Plan');
 app.run("job.sourceCheckState='failed';renderEditorTaskStatus()");
 assert.equal(list.children[1].children[1].textContent,'Plan · Source check unavailable');
 app.run("job.sourceCheckIssue={kind:'timeout',status:504};recordWritingRequest(currentWriting(),job);save();renderEditorTaskStatus()");
 assert.equal(list.children[1].children[1].textContent,'Plan · Source check timed out (HTTP 504)');
 assert.equal(app.run('currentWriting().taskStatus.sourceCheckIssue.kind'),'timeout');
 assert.equal(app.run('currentWriting().writingRequests.at(-1).sourceCheckIssue.status'),504);
 app.run("currentWriting().workspaceMode='chat';job.mode='chat';job.phase='thinkingModel';renderEditorTaskStatus()");
 assert.equal(list.hidden,true);
 assert.equal(app.get('modelActivityText').textContent,'Thinking');
});


test('fact-check failure keeps the candidate out of the editor and lets the user retry after reopening',async()=>{
 const storage=new Map(),app=setup('',storage);
 const brief='Write a new lead.';
 app.run("addProjectSource('Report','A new lead.')");
 app.get('brief').value=brief;
 app.run(`request=async(path,extra,options)=>{
  options.onProgress({phase:'plan',briefReview:{stage:'planned',summary:'Write a lead.',items:[]}});
  options.onProgress({phase:'drafting'});
  options.onProgress({phase:'generating',characters:62});
  options.onProgress({phase:'grounding',verification:{draft:JSON.stringify({kind:'article',title:'New headline',body:'A new lead.'}),plan:{summary:'Write a lead.',requirements:[]}}});
  options.onProgress({phase:'groundingIssue',issue:{kind:'timeout'}});
  throw Error('The draft could not be verified against the selected sources.');
 }`);
 await app.get('customRun').onclick();
 assert.equal(app.get('article').value,'Original sentence.');
 assert.equal(app.get('generationPreviewBody').textContent,'A new lead.');
 assert.equal(app.get('generationPreviewStatus').textContent,'Unverified draft saved');
 assert.equal(app.get('editorTaskActions').hidden,true);
 assert.equal(app.get('checkFacts').textContent,'Check');
 assert.equal(app.get('checkFacts').disabled,false);
 const restored=setup('',storage);
 restored.run(`var retry; request=async(path,extra,options)=>{
  retry=extra;
  options.onProgress({phase:'grounded'});
  return {choices:[{message:{content:extra.resumeVerification.draft}}]};
 }`);
 await restored.get('checkFacts').onclick();
 assert.equal(restored.run('retry.sourcePreflight'),false);
 assert.equal(restored.run('JSON.parse(retry.messages[1].content).brief'),brief);
 assert.equal(restored.run('currentWriting().pending.output'),'A new lead.');
 assert.equal(restored.run('currentWriting().taskStatus.verificationDraft'),undefined);
 assert.equal(restored.get('toggleSavedDraft').hidden,true);
 assert.equal(restored.get('editorFields').hidden,false);
 assert.equal(restored.get('generationPreview').hidden,true);
});

test('a held draft replaces empty editor fields until the user switches back, including after reload',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.get('article').value='';
 app.get('title').value='';
 app.run("currentWriting().workspaceMode='write'");
 app.get('brief').value='Report the vote.';
 app.run(`request=async(path,extra,options)=>{
  options.onProgress({phase:'drafting'});
  options.onProgress({phase:'grounding',verification:{draft:JSON.stringify({kind:'article',title:'The vote',body:'The bill passed.'})}});
  options.onProgress({phase:'groundingIssue',issue:{kind:'unsupported',count:1,details:[{sentenceId:2,start:10,end:26,reason:'Missing vote tally.'}]}});
  throw Error('The draft could not be verified against the selected sources.');
 }`);
 await app.get('customRun').onclick();
 for(const view of [app,setup('',storage)]){
  assert.equal(view.get('generationPreview').hidden,false);
  assert.equal(view.get('editorFields').hidden,true);
  assert.equal(view.get('article').value,'');
  assert.equal(view.get('title').value,'');
  assert.equal(view.get('editorTaskActions').hidden,true);
  assert.equal(view.get('checkFacts').textContent,'Check');
  assert.equal(view.get('toggleSavedDraft').textContent,'Back to editor');
  view.get('toggleSavedDraft').onclick();
  assert.equal(view.get('generationPreview').hidden,true);
  assert.equal(view.get('editorFields').hidden,false);
  view.get('article').value='Manual notes.';
  view.get('toggleSavedDraft').onclick();
  assert.equal(view.get('editorFields').hidden,true);
  assert.equal(view.get('generationPreviewBody').textContent,'The bill passed.');
  assert.equal(view.get('article').value,'Manual notes.');
 }
 app.run('currentJob().groundingIssue={kind:"unsupported",count:6};renderGenerationPreview()');
 assert.equal(app.get('generationPreviewCount').hidden,true);
 assert.equal(app.get('editorTaskActions').hidden,true);
 assert.equal(app.get('checkFacts').textContent,'Check');
 assert.equal(app.get('checkFacts').disabled,false);
});

test('mode switches leave an in-flight draft or chat attached to its starting mode',async()=>{
 const app=setup('');
 app.get('brief').value='Write a new lead.';
 app.run(`var resolveTask;
  request=async()=>new Promise(resolve=>resolveTask=resolve)`);
 const draft=app.get('customRun').onclick();
 assert.equal(app.get('cancelGeneration').hidden,false);
 app.get('showConversationPane').onclick();
 assert.equal(app.run('writingMode(currentWriting())'),'chat');
 assert.equal(app.get('cancelGeneration').hidden,true);
 assert.equal(app.get('customRun').disabled,true);
 assert.equal(app.get('writingReviewDot').hidden,false);
 app.get('brief').value='An unsent question';
 app.run('save();resolveTask({choices:[{message:{content:JSON.stringify({kind:"article",title:"Title",body:"A new lead."})}}]})');
 await draft;
 assert.equal(app.get('brief').value,'An unsent question');
 assert.equal(app.get('writingConversation').children.length,0);
 assert.equal(app.run('currentWriting().pending.output'),'A new lead.');
 const chat=app.get('customRun').onclick();
 app.get('showEditorPane').onclick();
 assert.equal(app.run('writingMode(currentWriting())'),'write');
 assert.equal(app.get('cancelGeneration').hidden,true);
 assert.equal(app.get('writingActivityDot').hidden,false);
 app.get('brief').value='An unsent edit';
 app.run('save();resolveTask({choices:[{message:{content:JSON.stringify({kind:"message",body:"A chat reply."})}}]})');
 await chat;
 assert.equal(app.get('brief').value,'An unsent edit');
 assert.equal(app.get('modelActivityText').textContent,words.en.generationReady);
 assert.equal(app.run('currentWriting().pending.output'),'A new lead.');
 app.get('showConversationPane').onclick();
 assert.equal(app.get('modelActivityText').textContent,'Reply ready');
 assert.equal(app.get('writingConversation').children[0].children[1].textContent,'A chat reply.');
});

test('a generated draft keeps verified citations and puts them in a separate reading view',async()=>{
 const body='The policy starts in June.';
 const sourceQuote='The new policy takes effect on June 1.';
 const citations=[
  {quote:body,sourceNumber:1,sourceQuote},
  {quote:body,sourceNumber:1,sourceQuote:'An invented excerpt.'},
  {quote:'Missing claim.',sourceNumber:1,sourceQuote},
 ];
 const app=setup(JSON.stringify({kind:'article',title:'Policy update',body,citations}));
 app.run("createWriting({workspaceMode:'write'});addProjectSource('Policy notice','The new policy takes effect on June 1.')");
 app.get('brief').value='Write a short report';
 await app.run("run('auto')");
 assert.equal(app.get('article').value,body);
 assert.equal(app.run('currentWriting().citations.length'),1);
 assert.equal(app.run('currentWriting().citations[0].sourceId'),app.run('currentProject().sources[0].id'));
 app.get('citationsToggle').onclick();
 assert.equal(app.get('article').hidden,true);
 assert.equal(app.get('citationBody').children[1].textContent,'#1');
 app.get('citationsToggle').onclick();
 assert.equal(app.get('article').hidden,false);
 assert.equal(app.get('article').value,body);
});

test('the citation switch preserves formatting and pending edits in a legacy Markdown draft',async()=>{
 const storage=new Map([['newsroom-local',JSON.stringify({model:'mock',article:'Intro. **Target**. End.',markdownMode:'on'})]]);
 const app=setup('**Changed**',storage);
 app.get('article').selectionStart=7;
 app.get('article').selectionEnd=17;
 app.run('rememberSelection()');
 await app.run("run('rewrite')");
 app.get('citationsToggle').onclick();
 app.get('citationsToggle').onclick();
 app.get('accept').onclick();
 assert.equal(app.get('article').value,'Intro. **Changed**. End.');
 app.get('undo').onclick();
 assert.equal(app.get('article').value,'Intro. **Target**. End.');
});

test('legacy plain-text drafts retain their Markdown backup and explicit source references',()=>{
 const article='# Title\n\n**Body** (Source #1)';
 const storage=new Map([['newsroom-local',JSON.stringify({model:'mock',article,markdownMode:'off'})]]);
 const app=setup('',storage);
 app.run("addProjectSource('Original report','Original details')");
 assert.equal(app.get('article').value,'Title\n\nBody (Source #1)');
 assert.equal(app.run('currentWriting().markdownBackup.source'),article);
 app.get('citationsToggle').onclick();
 assert.equal(app.get('citationBody').children[1].textContent,'#1');
});

test('preflight offers a choice before generation and resumes the identical brief without a second preflight',async()=>{
 const app=setup('');
 const requests=[];
 const brief='Confirm the date the pretraining restriction starts.';
 app.setFetch(async(path,options)=>{
  const payload=JSON.parse(options.body);requests.push(payload);
  return {ok:true,json:async()=>requests.length===1?{sourceGap:{reason:'No selected source confirms the date.',query:'Opus restriction start date'}}:
   {choices:[{message:{content:JSON.stringify({kind:'article',title:'Policy update',body:'The date remains unconfirmed.'})}}]}};
 });
 app.get('brief').value=brief;
 await app.get('customRun').onclick();
 assert.equal(app.get('article').value,'Original sentence.');
 assert.equal(app.run('currentWriting().sourceGap.preflight'),true);
 assert.deepEqual(app.get('writingSteps').children.map(step=>step.dataset.state),['done','done','pending','pending']);
 assert.equal(app.get('writingSteps').children[1].children[1].textContent,'Plan');
 assert.equal(app.run('currentWriting().taskStatus.sourceCheckPaused'),true);
 const actions=app.get('writingSourceGap').children.at(-1);
 assert.equal(actions.children[0].textContent,words.en.writingUseExistingSources);
 await actions.children[0].onclick();
 assert.equal(requests[0].sourcePreflight,true);
 assert.equal(JSON.parse(requests[1].messages[1].content).knownEvidenceGap,'No selected source confirms the date.');
 assert.equal(requests[1].sourcePreflight,false);
 assert.equal(app.get('writingSteps').children[1].dataset.state,'done');
 assert.equal(JSON.parse(requests[1].messages[1].content).brief,brief);
 assert.equal(app.run('currentWriting().pending.output'),'The date remains unconfirmed.');
});

test('accepting a whole draft records a version and flags citations affected by the revision',async()=>{
 const app=setup(JSON.stringify({kind:'article',title:'Updated',body:'The date remains unconfirmed.'}));
 app.run("addProjectSource('Original memo','A note appeared in December.');currentWriting().citations=[{quote:'Original sentence.',sourceId:currentProject().sources[0].id,sourceQuote:'A note appeared in December.'}]");
 // Capture the original after import, as a legacy draft may already have a baseline.
 app.run('currentWriting().versions[0].citations=currentWriting().citations');
 app.get('brief').value='Clarify the date.';
 await app.get('customRun').onclick();
 app.get('accept').onclick();
 assert.equal(app.get('article').value,'The date remains unconfirmed.');
 assert.equal(app.run('currentWriting().versions.length'),2);
 assert.equal(app.run('currentWriting().versions[0].article'),'Original sentence.');
 assert.equal(app.run('currentWriting().citationReviews[0].sourceQuote'),'A note appeared in December.');
 assert.equal(app.get('refreshCitations').hidden,false);
 app.get('refreshCitations').onclick();
 assert.equal(app.get('writingComparison').open,true);
 assert.equal(app.get('writingComparisonTitle').textContent,words.en.writingReviewCitation);
 app.get('writingComparisonBody').children.at(-1).children[0].onclick();
 assert.equal(app.get('refreshCitations').hidden,true);
 const writingHistory=app.get('writingRequestsList');
 const history=app.run('currentWriting().writingRequests[0]');
 assert.equal(app.run('currentWriting().versions.at(-1).requestId'),history.id);
 assert.equal(history.resultVersion,undefined);
 const row=writingHistory.children.find(entry=>entry.children[0].textContent==='Clarify the date.');
 row.children[1].children.at(-1).onclick();
 assert.equal(app.get('writingComparison').open,true);
 assert.match(app.get('writingComparisonTitle').textContent,/Draft revision/);
 const comparison=app.get('writingComparisonBody');
 const columns=comparison.children.at(-2);
 assert.equal(columns.children.length,2);
 assert.equal(columns.children[0].children[0].textContent,words.en.changeBefore);
 assert.match(columns.children[1].children[0].textContent,/After edit/);
 const diffNav=comparison.children.at(-3);
 assert.equal(diffNav.children[2].textContent,'1 / 2');
 diffNav.children[3].onclick();
 assert.equal(diffNav.children[2].textContent,'2 / 2');
 const before=columns.children[0].children[1].children.at(-1);
 const after=columns.children[1].children[1].children.at(-1);
 assert.ok(before.children.some(part=>part.textContent==='Original sentence'));
 assert.ok(after.children.some(part=>part.textContent==='The date remains unconfirmed'));

});

test('editing the targeted passage while a suggestion runs preserves the passage and exposes safe regeneration',async()=>{
 const app=setup('');
 const draft='Intro.\nOriginal sentence.\nEnd.';
 app.get('article').value=draft;
 app.run("save();currentWriting().annotations=[{id:'passage',quote:'Original sentence.',start:7,end:25,snapshot:currentWriting().article,instruction:'Shorten the passage.',status:'queued'}]");
 let finish;
 app.setFetch(async()=>new Promise(resolve=>{finish=resolve;}));
 const job=app.run("run('rewrite',currentWriting().annotations[0],{project:currentProject(),writing:currentWriting()})");
 app.get('article').value='Intro.\nOriginal revised sentence.\nEnd.';
 finish({ok:true,json:async()=>({choices:[{message:{content:'Short sentence.'}}]})});
 await job;
 assert.equal(app.get('article').value,'Intro.\nOriginal revised sentence.\nEnd.');
 app.run("selectEditTask('passage')");
 app.get('customRun').onclick();
 assert.equal(app.get('passageEditDialog').open,true);
 assert.equal(app.get('passageEditDiff').children.length,2);
 assert.equal(app.get('regeneratePassageSuggestion').textContent,'Regenerate from current text');
 assert.equal(app.get('acceptPassageSuggestion').disabled,true);
 assert.equal(app.run('currentWriting().annotations[0].status'),'ready');
});

test('returning to Write repairs older Research imports only when they belong to the saved source-gap search',()=>{
 const app=setup('');
 app.run(`
  const draft=currentWriting(),project=currentProject();
  draft.autoSelectSources=false;
  draft.sourceGap={reason:'Need official timing',query:'Opus start date',brief:'Report the confirmed timing',preflight:true};
  draft.taskStatus={phase:'completedModel',mode:'write',decision:'needsInput',started:1,ended:10};
  project.sources=[
   {id:'matched',number:1,name:'Matched report',origin:'research',url:'https://example.org/report',text:'Publication evidence.',createdAt:30},
   {id:'wrong',number:2,name:'Other report',origin:'research',url:'https://example.org/unrelated',text:'Unrelated reporting.',createdAt:31},
  ];
  project.research={rounds:[{query:'Opus start date',startedAt:20,results:[{url:'https://example.org/report'}],candidates:[]}]};
  showProjectTab('writing');
 `);
 assert.equal(app.run('currentWriting().selectedSourceIds.join(",")'),'matched');
 assert.equal(app.get('writingSourceGap').children[0].textContent,'Sources added to this draft');
 assert.equal(app.get('modelActivityText').textContent,'Sources added to this draft');
 assert.equal(app.get('writingSourceGap').children.at(-1).children.at(-1).textContent,'Continue writing');
});

test('manual Research import is attached to the original draft and the handoff survives navigation and reload',async()=>{
 const storage=new Map();
 const app=setup('',storage);
 app.run(`
  const draft=currentWriting(),project=currentProject();
  draft.autoSelectSources=false;
  draft.sourceGap={reason:'Need official timing',query:'Opus start date',brief:'Report the confirmed timing',preflight:true,sourceIds:[],
   research:{writingId:draft.id,roundId:'round-one',selected:[]}};
  project.writings.push(makeWriting(project,{name:'Unrelated draft',autoSelectSources:false}));
  projectTab='research';
  researchContext={kind:'project',projectId:project.id};
  const item={title:'Public announcement',url:'https://example.org/announcement',bodyStatus:'manual'};
  const store=researchStore(researchContext);
  store.rounds=[{id:'round-one',query:'Opus start date',results:[item],candidates:[]}];store.selectedRoundId='round-one';
  openMaterialImport(researchContext,item);
 `);
 app.get('materialImportText').value='The public announcement confirms the restriction starts at the next scheduled model release.';
 app.get('materialImportForm').onsubmit({preventDefault(){}});
 app.run("showProjectTab('writing');save()");
 assert.equal(app.run('currentWriting().selectedSourceIds.length'),1);
 assert.equal(app.run('currentProject().writings.at(-1).selectedSourceIds.length'),0);
 assert.equal(app.get('writingSourceGap').children[0].textContent,'Sources added to this draft');
 const restored=setup('',storage);
 assert.equal(restored.get('writingSourceGap').children[0].textContent,'Sources added to this draft');
 let payload;
 restored.setFetch(async(path,options)=>{
  payload=JSON.parse(options.body);
  return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({kind:'article',title:'Updated draft',body:'The new evidence confirms the timing.'})}}]})};
 });
 await restored.get('writingSourceGap').children.at(-1).children.at(-1).onclick();
 const assignment=JSON.parse(payload.messages[1].content);
 assert.equal(assignment.brief,'Report the confirmed timing');
 assert.match(assignment.sources,/public announcement confirms/);
 assert.equal(payload.sourcePreflight,true);
 assert.equal(restored.get('writingSourceGap').hidden,true);
});

test('Continue writing consumes the added-sources card even on verification failure and reload',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.run(`
  addProjectSource('Timetable','Buses run until midnight.');
  const writing=currentWriting();
  writing.workspaceMode='write';
  writing.sourceGap={reason:'Confirm schedule',query:'Bus timetable',brief:'Report on schedules',preflight:true,sourceIds:[]};
  renderWritingSourceGap();
  var failVerification;
  request=async(path,extra,options)=>{
   options.onProgress({phase:'grounding',verification:{draft:JSON.stringify({kind:'article',title:'Buses',body:'Night service.'})}});
   options.onProgress({phase:'groundingIssue',issue:{kind:'unsupported',count:1}});
   return new Promise((_,reject)=>failVerification=()=>reject(Error('The draft could not be verified against the selected sources.')));
  };
 `);
 const panel=app.get('writingSourceGap');
 const button=panel.children.at(-1).children.at(-1);
 assert.equal(button.textContent,words.en.followupContinueWriting);
 const running=button.onclick();
 assert.equal(app.run('currentWriting().sourceGap'),null);
 assert.equal(panel.hidden,true);
 app.run('failVerification()');
 await running;
 assert.equal(panel.hidden,true);
 assert.equal(app.get('editorTaskActions').hidden,true);
 assert.equal(app.get('checkFacts').textContent,'Check');
 assert.equal(app.get('checkFacts').disabled,false);
 const reopened=setup('',storage);
 assert.equal(reopened.get('writingSourceGap').hidden,true);
 assert.equal(reopened.run('currentWriting().selectedSourceIds.length'),1);
 // Simulate the saved presentation from a build that kept a consumed gap.
 reopened.run("currentWriting().sourceGap={brief:'Report on schedules',preflight:true,sourceIds:[]};save()");
 const legacy=setup('',storage);
 assert.equal(legacy.get('writingSourceGap').hidden,true);
 assert.equal(legacy.get('generationPreviewBody').textContent,'Night service.');
});

test('continuing with added sources can still show a new preflight request',async()=>{
 const app=setup('');
 app.run(`
  addProjectSource('Timetable','Buses run until midnight.');
  currentWriting().workspaceMode='write';
  currentWriting().sourceGap={reason:'Confirm schedule',query:'Bus timetable',brief:'Report on schedules and fares',preflight:true,sourceIds:[]};
  renderWritingSourceGap();
  request=async()=>({sourceGap:{reason:'Confirm fares',query:'Ticket prices'}});
 `);
 const panel=app.get('writingSourceGap');
 await panel.children.at(-1).children.at(-1).onclick();
 assert.equal(panel.hidden,false);
 assert.equal(panel.children[0].textContent,words.en.followupSourceGap);
 assert.equal(app.run('currentWriting().sourceGap.query'),'Ticket prices');
 assert.equal(app.run('currentWriting().sourceGap.sourceIds.length'),1);
});

test('inline search reflects live phases on Write and can hand off the same round to Research',async()=>{
 const app=setup('');
 app.run(`
  currentWriting().sourceGap={reason:'Find confirmed timing',query:'Opus schedule',brief:'Verify the schedule',preflight:true,sourceIds:[]};
  renderWritingSourceGap();
 `);
 const events=[];
 let receive;
 app.setFetch(async(path)=>{
  assert.equal(path,'/api/research');
  return {ok:true,body:{getReader:()=>({read:()=>new Promise(resolve=>{
   if(events.length)resolve(events.shift());else receive=resolve;
  })})}};
 });
 const send=async event=>{
  const chunk={done:false,value:new TextEncoder().encode(JSON.stringify(event)+'\n')};
  if(receive){const next=receive;receive=null;next(chunk);}else events.push(chunk);
  await new Promise(resolve=>setImmediate(resolve));
 };
 const panel=app.get('writingSourceGap');
 const button=()=>panel.children.at(-1).children.at(-1);
 const run=button().onclick();
 const steps=panel.children.at(-2);
 const states=()=>steps.children.map(step=>step.dataset.state);
 const meta=()=>panel.children.at(-1).children[0].children;
 assert.deepEqual(steps.children.map(step=>step.children[1].textContent),[
  words.en.researchPrepareStep,words.en.researchPlanStep,words.en.researchSearchStep,words.en.researchRankStep,words.en.researchCheckStep
 ]);
 assert.deepEqual(states(),['active','pending','pending','pending','pending']);
 await send({phase:'planning'});
 assert.deepEqual(states(),['done','active','pending','pending','pending']);
 await send({phase:'searching',route:{kind:'news',engines:['example'],queries:['Opus']}});
 assert.equal(app.run('projectTab'),'writing');
 assert.deepEqual(states(),['done','done','active','pending','pending']);
 assert.equal(meta()[0].textContent,words.en.searchNewsAndWeb);
 assert.match(meta()[1].textContent,/^Elapsed /);
 assert.equal(button().textContent,words.en.researchSearching);
 assert.equal(button().disabled,true);
 const id=app.run('currentWriting().sourceGap.research.roundId');
 await send({phase:'ranking',rankingProgress:{processed:0,total:15}});
 assert.deepEqual(states(),['done','done','done','active','pending']);
 assert.equal(button().textContent,words.en.researchRanking);
 assert.equal(meta()[0].textContent,'0/15 processed');
 await send({phase:'ranking',rankingProgress:{processed:6,total:15,remainingMs:60000}});
 assert.equal(panel.children.at(-2),steps);
 assert.equal(meta()[0].textContent,'6/15 processed');
 assert.match(meta()[1].textContent,/About 1 min left for scoring/);
 await send({phase:'done',data:{results:[{title:'Original announcement',url:'https://example.org/announcement'}],candidates:[]}});
 receive({done:true});
 await run;
 assert.ok(!panel.children.includes(steps));
 const more=panel.children.at(-1).children.find(child=>child.textContent===words.en.followupMoreInResearch);
 assert.ok(more);
 more.onclick();
 assert.equal(app.run('projectTab'),'research');
 assert.equal(app.run('researchStore().selectedRoundId'),id);
});

test('inline supplement checks skip lower scores and pause after three readable sources until Research continues',async()=>{
 const app=setup('');
 app.run("currentWriting().sourceGap={reason:'Need evidence',query:'Public report',brief:'Verify the report',preflight:true,sourceIds:[]};renderWritingSourceGap()");
 const checked=[],progress=[];
 const hits=[96,92,90,86,80,65].map((score,index)=>({url:'https://example.org/report-'+index,title:'Public report '+index,score}));
 app.setFetch(async(path,options)=>{
  if(path==='/api/research'){
   let sent=false;
   const done={phase:'done',data:{results:hits.slice(0,5),candidates:hits.slice(5)}};
   return {ok:true,body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:new TextEncoder().encode(JSON.stringify(done)+'\n')})})}};
  }
  const {url}=JSON.parse(options.body);
  checked.push(url);
  const tracker=panel.children.find(child=>child.className?.includes('followup-search-steps'));
  if(tracker){
   const meta=panel.children.find(child=>child.className?.includes('followup-search-meta'))||panel.children.at(-1).children[0];
   progress.push([tracker.children.at(-1).dataset.state,meta.children[0].textContent]);
  }
  return {ok:true,json:async()=>({url,title:'Source',text:'The public report contains additional evidence for the draft.'})};
 });
 const panel=app.get('writingSourceGap');
 await panel.children.at(-1).children.at(-1).onclick();
 assert.deepEqual(checked,hits.slice(0,3).map(item=>item.url));
 assert.deepEqual(progress,[
  ['active','0/5 checked · 0 ready to add'],
  ['active','1/5 checked · 1 ready to add'],
  ['active','2/5 checked · 2 ready to add']
 ]);
 assert.equal(panel.children.at(-2).children.length,4);
 const actions=panel.children.at(-1).children;
 assert.deepEqual(actions.map(action=>action.textContent),[
  words.en.followupMoreInResearch,words.en.followupWriteWithoutAdding,words.en.researchAdd
 ]);
 const more=panel.children.at(-1).children.find(child=>child.textContent===words.en.followupMoreInResearch);
 more.onclick();
 assert.equal(checked.length,3);
 assert.equal(app.get('researchContinueInline').hidden,false);
 app.get('researchContinueInline').onclick();
 await app.run('researchCheckQueue');
 assert.deepEqual(checked,hits.slice(0,5).map(item=>item.url));
 assert.equal(app.get('researchSteps').children[4].children[3].textContent,'Recommended 5/5');
 app.get('researchCandidatesLabel').onclick();
 await app.run('researchCheckQueue');
 assert.deepEqual(checked,hits.map(item=>item.url));
});

test('opening lower relevance from a paused inline search checks only that group',async()=>{
 const app=setup(''),requests=[];
 app.run(`projectTab='research';researchContext={projectId:activeProjectId};
  researchStore().rounds=[{id:'inline',completedAt:1,steps:{checking:'pending'},inlineChecks:'limited',
   results:[{title:'Next recommendation',url:'https://one.org/story',score:80}],
   candidates:[{title:'Other',url:'https://two.org/story',score:55}]}];renderResearch()`);
 app.setFetch(async(_url,options)=>{
  const {url}=JSON.parse(options.body);
  requests.push(url);
  return {ok:true,json:async()=>({url,text:'Body'})};
 });
 app.get('researchCandidatesLabel').onclick();
 await app.run('researchCheckQueue');
 assert.deepEqual(requests,['https://two.org/story']);
 assert.equal(app.get('researchContinueInline').hidden,false);
 app.get('researchContinueInline').onclick();
 await app.run('researchCheckQueue');
 assert.deepEqual(requests,['https://two.org/story','https://one.org/story']);
});

test('Research opened from Write uses the standard add button and returns the source to the draft',async()=>{
 const app=setup('');
 app.run(`
  const project=currentProject(),writing=currentWriting(),context={projectId:project.id};
  writing.autoSelectSources=false;
  writing.sourceGap={reason:'Evidence needed',query:'Public report',brief:'Check the date',sourceIds:[],
   research:{roundId:'r1',selected:[],writingId:writing.id}};
  const item={title:'Public report',url:'https://example.org/report',score:90};
  project.research={query:'Public report',selectedRoundId:'r1',rounds:[{id:'r1',query:'Public report',results:[item],inlineChecks:'limited',completedAt:1}]};
  rememberResearchBody(context,item,{checkedAt:Date.now(),url:item.url,title:item.title,text:'The report confirms the date stated in the official schedule.'});
  showProjectTab('research');
 `);
 const list=app.get('researchResultList');
 const card=list.children[0].children.at(-1).children[0];
 const add=card.children.at(-1).children.at(-1);
 assert.equal(add.textContent,words.en.researchAdd);
 assert.equal(add.className,'primary');
 await add.onclick();
 assert.equal(app.run('projectTab'),'research');
 assert.equal(app.run('currentWriting().selectedSourceIds.length'),1);
 app.run("showProjectTab('writing')");
 assert.equal(app.get('writingSourceGap').children[0].textContent,words.en.followupSourcesReady);
 assert.equal(app.get('writingSourceGap').children.at(-1).children.at(-1).textContent,words.en.followupContinueWriting);
});

for(const [button,instruction] of [
 ['rewritePassage',/Rewrite this passage for clarity/],
 ['expandPassage',/Expand this passage.*supported by the selected sources/],
 ['shortenPassage',/Shorten this passage.*Keep the central facts/]
]){
 test(`${button} suggests a change to the selected text only`,async()=>{
  const app=setup('');
  const article=app.get('article');
  const original='Keep this first. Rewrite this passage. Keep this last.';
  article.value=original;
  article.selectionStart=17;
  article.selectionEnd=38;
  app.run('rememberSelection()');
  assert.equal(app.get('selectionTools').hidden,false);
  let request;
  app.setFetch(async(path,options)=>{
   request=JSON.parse(options.body);
   return {ok:true,json:async()=>({choices:[{message:{content:'Edited.'}}]})};
  });
  app.get(button).onclick();
  assert.equal(app.get('passageEditDialog').open,true);
  assert.equal(app.get('passageComposerOptions').children[0],app.get('writingComposerOptions'));
  assert.match(app.get('passageEditInstruction').value,instruction);
  assert.equal(request,undefined);
  assert.equal(app.run('currentWriting().annotations.length'),0);
  await app.get('passageEditForm').onsubmit({preventDefault(){}});
  assert.equal(app.get('passageEditDialog').open,true);
  assert.equal(app.get('passageEditReview').hidden,false);
  assert.equal(app.get('passageEditDiff').children.length,2);
  assert.equal(app.get('selectionTools').hidden,true);
  assert.equal(app.run('activeAnnotation().quote'),'Rewrite this passage.');
  assert.equal(app.run('activeAnnotation().status'),'ready');
  assert.equal(request.writingTask,'annotation');
  const payload=JSON.parse(request.messages[1].content);
  assert.match(payload.task,instruction);
  assert.equal(payload.targetText,'Rewrite this passage.');
  assert.equal(article.value,original);
  app.get('acceptPassageSuggestion').onclick();
  assert.equal(app.get('passageEditDialog').open,false);
  assert.ok(app.get('composer').children.includes(app.get('writingComposerOptions')));
  assert.equal(article.value,'Keep this first. Edited. Keep this last.');
 });
}

test('Shorten sets a word limit for the selected passage and displays final counts',async()=>{
 const app=setup('');
 const article=app.get('article');
 const passage='The city council said on Friday that the river bridge will be closed until June while engineers repair its foundations.';
 article.value='Before. '+passage+' After.';
 article.selectionStart=8;
 article.selectionEnd=8+passage.length;
 app.get('brief').value='Write a detailed 1500-word article.';
 app.run("currentWriting().workspaceMode='write';rememberSelection()");
 const requests=[];
 const concise='The council says the bridge will stay closed until June.';
 app.setFetch(async(path,options)=>{
  const request=JSON.parse(options.body);
  assert.equal(request.reviseToPlan,true);
  assert.equal(request.maxPassageWords,12);
  requests.push(JSON.parse(request.messages[1].content));
  return {ok:true,json:async()=>({choices:[{message:{content:concise}}],
   briefReview:{stage:'checked',summary:'Final review',items:[]}})};
 });
 app.get('shortenPassage').onclick();
 assert.match(app.get('passageEditInstruction').value,/half its length/);
 await app.get('passageEditForm').onsubmit({preventDefault(){}});
 assert.equal(requests.length,1);
 assert.equal(requests[0].brief,undefined);
 assert.match(requests[0].task,/20 words to about 10 words, at most 12 words/);
 assert.equal(requests[0].targetText,passage);
 assert.equal(app.run('activeAnnotation().output'),concise);
 assert.equal(app.get('editorBriefSummary').textContent,'Final review');
 assert.deepEqual(app.get('passageEditDiff').children.map(c=>c.children[0].textContent),['Before edit · 20 words','After edit · 10 words']);
 assert.equal(article.value,'Before. '+passage+' After.');
 app.get('acceptPassageSuggestion').onclick();
 assert.equal(article.value,'Before. '+concise+' After.');
});

test('Shorten respects custom targets and rejects overlong results for saved default edits',async()=>{
 const app=setup('');
 const article=app.get('article');
 const passage='The council said the bridge would stay closed for the remainder of June.';
 article.value=passage;
 let calls=0;
 app.setFetch(async()=>{
  calls++;
  return {ok:true,json:async()=>({choices:[{message:{content:passage}}]})};
 });
 app.run(`currentWriting().workspaceMode='write';save();
  currentWriting().annotations=[{id:'saved',preset:'shorten',status:'cancelled',quote:$('article').value,
   start:0,end:$('article').value.length,snapshot:$('article').value,
   instruction:'Shorten this passage. Keep the central facts, attribution and qualifications.'}];
  selectEditTask('saved')`);
 await app.get('customRun').onclick();
 assert.equal(calls,1);
 assert.equal(app.run('activeAnnotation().status'),'failed');
 assert.match(app.get('editorTaskErrorMessage').textContent,/did not shorten/);
 app.get('brief').value='Cut just one word.';
 await app.get('customRun').onclick();
 assert.equal(calls,2);
 assert.equal(app.run('activeAnnotation().status'),'ready');
});

test('History hides pending, rejected and failed results while preserving their recorded state',async()=>{
 const app=setup(JSON.stringify({kind:'article',title:'Suggested',body:'Suggested revision.'}));
 app.get('brief').value='Revise the draft.';
 await app.get('customRun').onclick();
 assert.equal(app.get('article').value,'Original sentence.');
 assert.equal(app.run('currentWriting().writingRequests[0].resultVersion.article'),'Suggested revision.');
 const hasRow=label=>app.get('writingRequestsList').children.some(item=>item.children[0].textContent===label);
 assert.equal(hasRow('Revise the draft.'),false);
 app.get('discard').onclick();
 assert.equal(app.run('currentWriting().writingRequests[0].resultVersion.article'),'Suggested revision.');

 app.get('brief').value='Try again.';
 app.setFetch(async()=>{throw new Error('Connection failed');});
 await app.get('customRun').onclick();
 assert.equal(app.run('currentWriting().writingRequests.at(-1).resultVersion'),undefined);
 assert.equal(hasRow('Revise the draft.'),false);
 assert.equal(hasRow('Try again.'),false);
});

test('History associates a legacy version only with a uniquely matching completed request',()=>{
 const app=setup('');
 app.run(`
  const draft=currentWriting();
  draft.versions.push({...draft.versions[0],id:'legacy',label:'writingVersionDraft',brief:'Write a brief.',article:'Saved result.'});
  draft.writingRequests=[
   {id:'completed',request:'Write a brief.',reply:t('generatedInEditor')},
   {id:'stopped',request:'Write a brief.',reply:t('stoppedModel')}
  ];
  renderWritingRequests();
 `);
 const rows=app.get('writingRequestsList').children.filter(row=>row.children[0].textContent==='Write a brief.');
 assert.equal(rows.length,1);
 assert.equal(rows[0].children[1].children[0].textContent,words.en.generatedInEditor);
 assert.equal(rows[0].children[1].children.length,2);
});

test('the first saved version compares against an empty draft, even if the editor still matches it',()=>{
 const app=setup('');
 app.run(`
  const draft=currentWriting(),version=draft.versions[0];
  showWritingHistoryVersion(draft,version,'V1');
 `);
 const columns=app.get('writingComparisonBody').children.at(-2);
 assert.equal(columns.children.length,2);
 assert.equal(columns.children[0].children[1].children[0].textContent,'No draft before this version.');
 assert.ok(columns.children[1].children[1].children.at(-1).children.some(part=>part.textContent==='Original sentence.'));
});

test('Edit collects custom instructions for the selected passage before generating',async()=>{
 const app=setup('');
 const article=app.get('article');
 article.value='Intro. Original sentence. End.';
 article.selectionStart=7;
 article.selectionEnd=25;
 app.get('customPassageEdit').onclick();
 assert.equal(app.get('passageEditDialog').open,true);
 assert.equal(app.get('passageEditQuote').textContent,'Original sentence.');
 assert.equal(app.get('passageEditInstruction').value,'');
 assert.equal(app.run('currentWriting().annotations.length'),0);
 let request;
 app.setFetch(async(path,options)=>{
  request=JSON.parse(options.body);
  return {ok:true,json:async()=>({choices:[{message:{content:'A clearer sentence.'}}]})};
 });
 app.get('passageEditInstruction').value='Explain this in plain English.';
 const run=app.get('passageEditForm').onsubmit({preventDefault(){}});
 assert.equal(app.get('passageEditDialog').open,true);
 assert.equal(app.get('passageEditDialog').dataset.stage,'running');
 assert.equal(app.get('modelActivity').hidden,false);
 await run;
 assert.equal(app.get('passageEditDialog').dataset.stage,'review');
 const assignment=JSON.parse(request.messages[1].content);
 assert.equal(assignment.targetText,'Original sentence.');
 assert.match(assignment.task,/Explain this in plain English/);
 assert.equal(article.value,'Intro. Original sentence. End.');
 app.get('rejectPassageSuggestion').onclick();
 assert.equal(app.get('passageEditDialog').open,false);
 assert.equal(app.run('activeAnnotation().status'),'dismissed');
 assert.equal(article.value,'Intro. Original sentence. End.');
});

test('closing passage review with X or Escape preserves the suggestion and its pending decision',()=>{
 const app=setup('');
 app.run(`
  const writing=currentWriting();
  writing.annotations=[{id:'pending',quote:'Original sentence.',start:0,end:18,snapshot:writing.article,
   instruction:'Shorten it.',output:'Shorter.',status:'ready',requestId:'job'}];
  writing.writingRequests=[{id:'job',request:'Shorten it.',reply:t('followupRevisionReady')}];
  selectEditTask('pending');
 `);
 const dialog=app.get('passageEditDialog');
 app.get('customRun').onclick();
 assert.equal(dialog.open,true);
 app.get('closePassageEdit').onclick();
 assert.equal(dialog.open,false);
 assert.equal(app.run('activeAnnotation().status'),'ready');
 assert.equal(app.run('currentWriting().writingRequests[0].decision'),undefined);

 app.get('customRun').onclick();
 assert.equal(dialog.open,true);
 app.get('sourcePicker').open=true;
 dialog.oncancel({preventDefault(){}});
 assert.equal(app.get('sourcePicker').open,false);
 assert.equal(dialog.open,true);
 dialog.oncancel({preventDefault(){}});
 assert.equal(dialog.open,false);
 assert.equal(app.run('activeAnnotation().status'),'ready');
 assert.equal(app.run('activeAnnotation().output'),'Shorter.');
 assert.equal(app.run('currentWriting().writingRequests[0].decision'),undefined);
 assert.equal(app.get('article').value,'Original sentence.');
});

test('the X on an edit tab removes only that edit and preserves the manuscript and active sibling',()=>{
 const app=setup('');
 app.run(`
  const writing=currentWriting();
  writing.annotations=[
   {id:'applied',quote:'Original sentence.',instruction:'First edit',status:'applied'},
   {id:'ready',quote:'Original sentence.',instruction:'Second edit',status:'ready',output:'Shorter.'},
   {id:'working',quote:'Original sentence.',instruction:'Third edit',status:'running'}
  ];
  selectEditTask('ready');
 `);
 const tabStrip=app.get('annotationList');
 assert.equal(tabStrip.children[3].children[1].disabled,true);
 tabStrip.children[1].children[1].onclick();
 assert.equal(app.run('activeAnnotation().id'),'ready');
 assert.equal(app.run('currentWriting().annotations.length'),2);
 tabStrip.children[1].children[1].onclick();
 assert.equal(app.run('currentWriting().activeAnnotationId'),null);
 assert.equal(app.run('currentWriting().annotations[0].id'),'working');
 assert.equal(app.get('article').value,'Original sentence.');
});

test('dismissed edits accept new instructions, rerun in the dialog, and hide the draft uploader',async()=>{
 const app=setup('A new suggestion.');
 const initial=app.get('article').value;
 app.run(`
  const writing=currentWriting();
  writing.annotations=[{id:'edit',quote:'Original sentence.',start:0,end:18,snapshot:writing.article,
   instruction:'Shorten it.',output:'Rejected suggestion.',status:'dismissed',requestId:'previous'}];
  writing.writingRequests=[{id:'previous',request:'Shorten it.',reply:t('followupRevisionReady'),decision:t('changeRejected')}];
  selectEditTask('edit');
 `);
 assert.equal(app.get('brief').disabled,false);
 assert.equal(app.get('customRun').textContent,'Rerun this edit');
 assert.equal(app.get('openDraftUpload').hidden,true);
 let payload;
 app.setFetch(async(path,options)=>{
  payload=JSON.parse(options.body);
  return {ok:true,json:async()=>({choices:[{message:{content:'A new suggestion.'}}]})};
 });
 app.get('brief').value='';
 app.run('save();refreshEditorControls()');
 assert.equal(app.get('customRun').disabled,true);
 app.get('brief').value='Keep the meaning and clarify the attribution.';
 app.run('save();refreshEditorControls()');
 assert.equal(app.get('customRun').disabled,false);

 const retry=app.get('customRun').onclick();
 assert.equal(app.get('passageEditDialog').dataset.stage,'running');
 await retry;
 assert.match(JSON.parse(payload.messages[1].content).task,/clarify the attribution/);
 assert.equal(app.get('passageEditDialog').dataset.stage,'review');
 assert.equal(app.run('activeAnnotation().status'),'ready');
 assert.equal(app.run('currentWriting().writingRequests[0].decision'),words.en.changeRejected);
 assert.equal(app.get('article').value,initial);
 app.get('acceptPassageSuggestion').onclick();
 assert.equal(app.get('article').value,'A new suggestion.');
 app.run('selectEditTask(null)');
 assert.equal(app.get('openDraftUpload').hidden,false);
});

test('a generated preview stays visible through verification and never replaces the article on Stop',async()=>{
 const app=setup('');
 app.get('brief').value='Write the story.';
 app.run(`var stream;
  request=async(path,extra,options)=>{
   stream=options.onProgress;
   stream({phase:'drafting'});
   stream({phase:'generating',previewText:'{"kind":"article","title":"Draft","body":"Early text'});
   return new Promise((_,reject)=>options.controller.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError'))));
  }`);
 const work=app.get('customRun').onclick();
 assert.equal(app.get('generationPreviewBody').textContent,'Early text');
 assert.equal(app.get('generationPreviewTitle').textContent,'Draft');
 app.run(`stream({phase:'generating',previewText:' complete.","citations":['})`);
 assert.equal(app.get('generationPreviewStatus').textContent,'Preparing citations · unverified');
 assert.equal(app.get('generationPreviewBody').textContent,'Early text complete.');
 assert.equal(app.get('article').value,'Original sentence.');
 app.run(`stream({phase:'grounding',verification:{draft:JSON.stringify({kind:'article',title:'Draft',body:'Early text complete.'})}});
  stream({phase:'groundingBatch',index:1,total:2})`);
 assert.equal(app.get('generationPreviewBody').textContent,'Early text complete.');
 assert.equal(app.get('generationPreviewStatus').textContent,'Verifying facts · group 1 of 2');
 app.get('cancelGeneration').onclick();
 await work;
 assert.equal(app.get('editorTaskActions').hidden,true);
 assert.equal(app.get('checkFacts').textContent,'Check');
 assert.equal(app.get('checkFacts').disabled,false);
 assert.equal(app.get('article').value,'Original sentence.');
 assert.equal(app.run('currentWriting().pending'),null);
});

test('writing timings separate drafting, all verification rounds and optional brief coverage',()=>{
 const app=setup('');
 const result=app.run(`(()=>{
  const job={task:'auto',mode:'write',stageStarts:{planning:1000,generatingModel:3000,grounding:13000,checking:20000},ended:23000};
  noteWritingPhase(job,{phase:'grounding',recheck:true});
  snapshotEditorTask(currentWriting(),job);
  return writingDurations(currentWriting().taskStatus);
 })()`);
 assert.deepEqual({...result},{planning:'2s',generatingModel:'10s',grounding:'7s',checking:'3s'});
});

const suggestions=[
 {topic:'Scanning',reason:'Confirm the process.',query:'scanning process'},
 {topic:'Quantity',reason:'Confirm the count.',query:'book total'},
 {topic:'Motive',reason:'Confirm the motive.',query:'company statement'}
];
function nestedElements(root){
 return [root,...(root.children||[]).flatMap(nestedElements)];
}
function byLabel(root,text){
 const button=nestedElements(root).find(node=>node.textContent===text&&node.onclick&&!node.hidden);
 assert.ok(button,'Missing action '+text);
 return button;
}
function supplementResponse(url){
 const done={phase:'done',data:{results:[{url,title:'Report',score:90}],candidates:[]}};
 let sent=false;
 return {ok:true,body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:new TextEncoder().encode(JSON.stringify(done)+'\n')})})}};
}
test('source cards keep queries and choices on paging, allow changing selections, and resume the brief once',async()=>{
 const storage=new Map(),app=setup('',storage),panel=app.get('writingSourceGap');
 const brief='Review the reporting about books.';
 app.get('brief').value=brief;
 const payloads=[];
 app.setFetch(async(path,options)=>{
  if(path==='/api/research'){
   assert.equal(JSON.parse(options.body).query,'original documents');
   return supplementResponse('https://example.org/records');
  }
  if(path==='/api/website')return {ok:true,json:async()=>({url:'https://example.org/records',text:'The document describes the scanning process.'})};
  payloads.push(JSON.parse(options.body));
  return {ok:true,json:async()=>payloads.length===1?{sourceGaps:suggestions}:
   {choices:[{message:{content:JSON.stringify({kind:'article',title:'Books',body:'A report describes the process.'})}}]}};
 });
 await app.get('customRun').onclick();
 const query=()=>panel.children.find(el=>el.className==='followup-search-query');
 const nav=()=>panel.children[0].children[1].children;
 query().value='original documents';query().oninput();
 nav()[2].onclick();
 assert.equal(query().value,'book total');
 assert.equal(app.run('currentWriting().sourceGap.cards[0].skipped'),undefined);
 byLabel(panel,'Skip this one').onclick();
 assert.equal(nav()[1].textContent,'2 / 2');
 assert.equal(query().value,'company statement');
 byLabel(panel,'Skip this one').onclick();
 assert.equal(query().value,'original documents');
 await byLabel(panel,'Search sources').onclick();
 const checkbox=()=>nestedElements(panel).find(node=>node.type==='checkbox');
 checkbox().checked=true;checkbox().onchange();
 nav()[2].onclick();nav()[0].onclick();
 assert.equal(checkbox().checked,true);
 byLabel(panel,'Add to draft').onclick();
 assert.equal(app.run('currentWriting().selectedSourceIds.length'),1);
 assert.equal(setup('',storage).get('writingSourceGap').children[0].textContent,'Sources added to this draft');
 byLabel(panel,'Review suggestions').onclick();
 byLabel(panel,'Change selection').onclick();
 assert.equal(app.run('currentProject().sources.length'),1);
 assert.equal(app.run('currentWriting().selectedSourceIds.length'),0);
 assert.equal(checkbox().checked,true);
 byLabel(panel,'Add to draft').onclick();
 await byLabel(panel,'Continue writing').onclick();
 assert.equal(app.run('currentWriting().sourceGap'),null);
 assert.equal(panel.hidden,true);
 assert.equal(payloads.length,2);
 assert.equal(payloads[1].sourcePreflight,false);
 const submitted=JSON.parse(payloads[1].messages[1].content);
 assert.equal(submitted.brief,brief);
 assert.match(submitted.sources,/scanning process/);
 assert.equal(submitted.knownEvidenceGap,'Confirm the count.\nConfirm the motive.');
});

test('searching while paging keeps the result on the originating card and a queued search can be stopped',async()=>{
 const app=setup(''),panel=app.get('writingSourceGap');
 app.run(`currentWriting().sourceGap=makeGapSession(${JSON.stringify(suggestions)},'Original instruction',[],true);renderWritingSourceGap()`);
 let finish;
 const calls=[];
 app.setFetch(async(path,options)=>{
  if(path==='/api/website')return {ok:true,json:async()=>({url:'https://example.org/process',text:'Evidence of scanning.'})};
  calls.push(JSON.parse(options.body).query);
  return new Promise(resolve=>finish=resolve);
 });
 const first=byLabel(panel,'Search sources').onclick();
 panel.onkeydown({target:{},key:'ArrowRight',preventDefault(){}});
 byLabel(panel,'Search sources').onclick();
 assert.equal(app.run('projectTab'),'writing');
 assert.equal(app.run('queuedSuggestions.size'),1);
 byLabel(panel,'Stop').onclick();
 assert.equal(app.run('queuedSuggestions.size'),0);
 finish(supplementResponse('https://example.org/process'));
 await first;
 assert.equal(nestedElements(panel).some(node=>node.type==='checkbox'),false);
 panel.onkeydown({target:{},key:'ArrowLeft',preventDefault(){}});
 assert.ok(nestedElements(panel).some(node=>node.type==='checkbox'));
 assert.deepEqual(calls,['scanning process']);
});

test('optional suggestions in a draft can all be skipped without searching or losing the original request',async()=>{
 const message={kind:'message',reason:'needs_input',body:'Some facts are missing.',sourceGaps:suggestions};
 const app=setup(JSON.stringify(message)),panel=app.get('writingSourceGap');
 app.get('brief').value='Report on the book collection.';
 await app.get('customRun').onclick();
 for(let i=0;i<3;i++)byLabel(panel,'Skip this one').onclick();
 assert.equal(panel.children[0].textContent,'Write with current sources');
 assert.equal(app.run('currentProject().research?.rounds.length||0'),0);
 byLabel(panel,'Review suggestions').onclick();
 assert.equal(panel.children[1].children[1].textContent,'Skipped');
 assert.equal(app.run('currentWriting().sourceGap.brief'),'Report on the book collection.');
});

test('Check cleans a legacy count-only saved preview without running the planner or overwriting another draft',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.run("addProjectSource('Transport','Riders protested.')");
 app.get('brief').value='Write about bus fares.';
 app.run(`currentWriting().workspaceMode='write';request=async(path,extra,options)=>{
  const draft=JSON.stringify({kind:'article',title:'Buses',body:'Fares rose. Riders protested.'});
  options.onProgress({phase:'grounding',verification:{draft}});
  options.onProgress({phase:'groundingIssue',issue:{kind:'unsupported',count:1}});
  throw Error('The draft could not be verified against the selected sources.');
 }`);
 await app.get('customRun').onclick();
 const restored=setup('',storage);
 assert.equal(restored.get('editorTaskActions').hidden,true);
 assert.equal(restored.get('generationPreviewBody').textContent,'Fares rose. Riders protested.');
 restored.run(`var sent;request=async(path,extra,options)=>{
  sent=extra;
  options.onProgress({phase:'grounded',removed:1});
  return {removedSentences:1,choices:[{message:{content:JSON.stringify({kind:'article',title:'Buses',body:'Riders protested.'})}}]};
 }`);
 await restored.get('checkFacts').onclick();
 assert.equal(restored.run('sent.sourcePreflight'),false);
 assert.equal(restored.run('JSON.parse(sent.resumeVerification.draft).body'),'Fares rose. Riders protested.');
 assert.equal(restored.get('article').value,'Original sentence.');
 assert.equal(restored.run('currentWriting().pending.output'),'Riders protested.');
});

test('a queued suggestion keeps its own round and starting it does not abandon the first article check',async()=>{
 const app=setup(''),panel=app.get('writingSourceGap');
 app.run(`currentWriting().sourceGap=makeGapSession(${JSON.stringify(suggestions)},'Original instruction',[],true);renderWritingSourceGap()`);
 const searches=[],bodies=[];
 let finish;
 app.setFetch(async(path,options)=>{
  const {url,query}=JSON.parse(options.body);
  if(path==='/api/website'){
   bodies.push(url);
   return {ok:true,json:async()=>({url,text:'Reporting on the selected subject.'})};
  }
  searches.push(query);
  if(searches.length===1)return new Promise(resolve=>finish=resolve);
  return supplementResponse('https://example.org/count');
 });
 const first=byLabel(panel,'Search sources').onclick();
 panel.onkeydown({target:{},key:'ArrowRight',preventDefault(){}});
 byLabel(panel,'Search sources').onclick();
 finish(supplementResponse('https://example.org/process'));
 await first;
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(searches,['scanning process','book total']);
 assert.deepEqual(bodies.sort(),['https://example.org/count','https://example.org/process']);
 assert.deepEqual(Array.from(app.run('currentWriting().sourceGap.cards.slice(0,2).map(c=>supplementSearchRound(currentProject(),c).query)')),searches);
 const checkbox=nestedElements(panel).find(node=>node.type==='checkbox');
 checkbox.checked=true;checkbox.onchange();
 byLabel(panel,'Add to draft').onclick();
 assert.equal(app.run('currentWriting().sourceGap.index'),2);
 assert.equal(app.run('currentWriting().sourceGap.cards[0].addedIds'),undefined);
 assert.equal(app.run('currentWriting().sourceGap.cards[1].addedIds[0]'),app.run('currentProject().sources[0].id'));
});

test('title and sentence corrections use original offsets, preserving later paragraphs and valid citations',()=>{
 const app=setup('');
 const body='One. Two.\n\nKeep this paragraph.';
 const article={kind:'article',title:'Old',body,citations:[{quote:'Two.'},{quote:'Keep this paragraph.'}]};
 const issue={kind:'unsupported',count:3,details:[
  {start:10,end:14,reason:'Missing.',replacement:'Second sentence.'},
  {start:0,end:3,reason:'Headline.',replacement:'New headline'},
  {start:5,end:9,reason:'Unsupported.',replacement:''},
  {start:500,end:888,reason:'Bad offsets.',replacement:'Bad text.'}
 ]};
 const edited=app.run(`verificationForRetry({verificationDraft:{draft:${JSON.stringify(JSON.stringify(article))}},groundingIssue:${JSON.stringify(issue)}}).draft`);
 assert.deepEqual(JSON.parse(edited),{...article,title:'New headline',body:'Second sentence.\n\nKeep this paragraph.',citations:[article.citations[1]]});
});

test('Check on the editor uses the displayed article, removes only failed sentences and supports undo',async()=>{
 const app=setup('');
 app.get('title').value='Edited';
 app.get('article').value='A verified claim. An invented fact.';
 app.get('brief').value='';
 app.run(`const source=addProjectSource('Report','A verified claim.');
 currentWriting().citations=[{quote:'A verified claim.',sourceId:source.id,sourceQuote:'A verified claim.'},{quote:'An invented fact.'}];
 var sent;request=async(path,extra,options)=>{
  sent=extra;
  options.onProgress({phase:'grounded',removed:1});
  return {removedSentences:1,choices:[{message:{content:JSON.stringify({kind:'article',title:'Edited',body:'A verified claim.'})}}]};
 }`);
 await app.get('checkFacts').onclick();
 assert.equal(app.run('sent.sourcePreflight'),false);
 assert.equal(app.run('JSON.parse(sent.resumeVerification.draft).body'),'A verified claim. An invented fact.');
 assert.equal(app.get('article').value,'A verified claim.');
 assert.equal(app.get('title').value,'Edited');
 assert.equal(app.get('brief').value,'');
 assert.equal(app.run('currentWriting().citations.length'),1);
 assert.equal(app.get('factCheckStatus').textContent,words.en.reviewComplete+' · '+words.en.factUndoHint);
 app.get('undo').onclick();
 assert.equal(app.get('article').value,'A verified claim. An invented fact.');
 assert.equal(app.run('currentWriting().citations.length'),2);
 assert.equal(app.get('factCheckStatus').hidden,true);
 app.get('redo').onclick();
 assert.equal(app.get('article').value,'A verified claim.');
});

test('Check preserves the article on missing sources, timeouts, cancellation or a stale result',async()=>{
 const app=setup('');
 const check=app.get('checkFacts');
 app.run('var calls=0;request=async()=>{calls++}');
 await check.onclick();
 assert.equal(app.run('calls'),0);
 assert.equal(app.get('factCheckStatus').textContent,words.en.factNoSources);
 app.run(`addProjectSource('Notes','Original sentence.');
 request=async(path,extra,options)=>{
  options.onProgress({phase:'groundingIssue',issue:{kind:'timeout'}});
  throw Error('Timeout');
 }`);
 await check.onclick();
 assert.equal(app.get('article').value,'Original sentence.');
 assert.equal(app.get('factCheckStatus').textContent,words.en.factCheckTimeout);
 app.run(`var finish;request=async(path,extra,options)=>{
  options.onProgress({phase:'grounded',removed:1});
  return new Promise(resolve=>finish=()=>resolve({removedSentences:1,choices:[{message:{content:JSON.stringify({kind:'article',title:'',body:'Original.'})}}]}));
 }`);
 const cancelled=check.onclick();
 assert.equal(check.textContent,words.en.stopCheck);
 await check.onclick();
 app.run('finish()');await cancelled;
 assert.equal(app.get('article').value,'Original sentence.');
 const pending=check.onclick();
 app.get('article').value='Latest version.';
 app.run('save();finish()');
 await pending;
 assert.equal(app.get('article').value,'Latest version.');
 assert.equal(app.get('factCheckStatus').textContent,words.en.factCheckStale);
 assert.equal(check.textContent,'Check');
});

test('Check toolbar is always next to citations and the manual review controls are gone',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 assert.match(html,/id="citationsToggle"[^>]*><\/button><button id="checkFacts"/);
 assert.doesNotMatch(html,/editorChooseSources|editorTaskReview|generationPreviewIssues/);
});

test('an unsupported generated title cannot be restored by the title fallback or accepting a revision',async()=>{
 const app=setup('');
 app.get('title').value='Unsupported title';
 app.get('brief').value='Write an update.';
 app.run(`currentWriting().workspaceMode='write';
 request=async(path,extra,options)=>{
  options.onProgress({phase:'grounded',removed:1});
  return {removedSentences:1,removedTitle:true,choices:[{message:{content:JSON.stringify({kind:'article',title:'',body:'Supported sentence.'})}}]};
 }`);
 await app.get('customRun').onclick();
 assert.equal(app.run('currentWriting().pending.removedTitle'),true);
 app.get('accept').onclick();
 assert.equal(app.get('article').value,'Supported sentence.');
 assert.equal(app.get('title').value,'');
 app.get('undo').onclick();
 assert.equal(app.get('title').value,'Unsupported title');
});

test('a Check started from the editor leaves a hidden saved preview intact',async()=>{
 const app=setup('');
 app.run(`currentWriting().workspaceMode='write';addProjectSource('Report','Original sentence.');
 currentWriting().taskStatus={mode:'write',task:'auto',phase:'failedModel',verificationDraft:{
 draft:JSON.stringify({kind:'article',title:'Saved',body:'Other sentence.'})}};
 renderGenerationPreview();
 var checked;request=async(path,extra,options)=>{
  checked=JSON.parse(extra.resumeVerification.draft);
  options.onProgress({phase:'grounded'});
  return {choices:[{message:{content:extra.resumeVerification.draft}}]};
 }`);
 app.get('toggleSavedDraft').onclick();
 await app.get('checkFacts').onclick();
 assert.equal(app.run('checked.body'),'Original sentence.');
 assert.equal(app.get('factCheckStatus').textContent,words.en.factNoChanges);
 app.get('toggleSavedDraft').onclick();
 assert.equal(app.get('generationPreviewBody').textContent,'Other sentence.');
});

test('changing a source during Check prevents a stale deletion',async()=>{
 const app=setup('');
 app.run(`const source=addProjectSource('Report','Original sentence.');
 var finish;request=async(path,extra,options)=>{
  options.onProgress({phase:'grounded',removed:1});
  return new Promise(resolve=>finish=()=>resolve({removedSentences:1,choices:[{message:{content:JSON.stringify({kind:'article',title:'',body:'Original.'})}}]}));
 }`);
 const work=app.get('checkFacts').onclick();
 app.run("source.text='Changed report.';finish()");
 await work;
 assert.equal(app.get('article').value,'Original sentence.');
 assert.equal(app.get('factCheckStatus').textContent,words.en.factCheckStale);
});

test('a finished draft shows elapsed time without an extra status or a removal count in history',async()=>{
 const app=setup('');
 app.get('article').value='';
 app.get('brief').value='Write a brief.';
 app.run(`currentWriting().workspaceMode='write';
 request=async(path,extra,options)=>{
  options.onProgress({phase:'grounded',removed:9});
  return {removedSentences:9,choices:[{message:{content:JSON.stringify({kind:'article',title:'Report',body:'Verified text.'})}}]};
 }`);
 await app.get('customRun').onclick();
 assert.equal(app.get('modelActivityText').textContent,'');
 assert.equal(app.get('editorTaskTiming').hidden,false);
 assert.equal(app.run('currentWriting().writingRequests.at(-1).reply'),words.en.generatedInEditor);
 app.run(`currentWriting().writingRequests.at(-1).reply='Generated in editor · Unsupported sentences removed · 9';
 currentWriting().requestsCollapsed=false;
 renderWritingRequests();`);
 const row=app.get('writingRequestsList').children[0];
 assert.equal(row.children[1].children[0].textContent,words.en.generatedInEditor);
});

for(const [button,quote,reply,expected] of [
 ['expandPassage','Lead.\n','Expanded lead.\n\nMore context.','Expanded lead.\n\nMore context.\n'],
 ['rewritePassage','\n\nLead.\n\n','**Updated lead.**','\n\nUpdated lead.\n\n'],
 ['shortenPassage',' Lead. ','Short.',' Short. '],
 ['customPassageEdit','\nLead.','\nEdited.\n','\nEdited.']
]){
 test(button+' keeps selected whitespace through review, acceptance, undo and reload',async()=>{
  const storage=new Map(),app=setup(reply,storage);
  const article=app.get('article'),prefix=button==='expandPassage'?'':'Before.',suffix=button==='expandPassage'?'\nNext paragraph.':'After.';
  article.value=prefix+quote+suffix;
  article.selectionStart=prefix.length;
  article.selectionEnd=prefix.length+quote.length;
  app.run("currentWriting().workspaceMode='write';rememberSelection()");
  app.get(button).onclick();
  if(button==='customPassageEdit')app.get('passageEditInstruction').value='Edit it.';
  await app.get('passageEditForm').onsubmit({preventDefault(){}});
  assert.equal(app.run('activeAnnotation().output'),expected);
  app.get('acceptPassageSuggestion').onclick();
  const result=prefix+expected+suffix;
  const checkAccepted=view=>{
   assert.equal(view.get('article').value,result);
   assert.equal(view.get('customRun').textContent,'Accepted');
   assert.equal(view.get('customRun').disabled,true);
   assert.equal(view.get('modelActivityText').textContent,'Accepted');
   assert.equal(view.get('annotationList').children[1].children[0].children[1].textContent,'Accepted');
  };
  checkAccepted(app);
  assert.equal(app.run('currentWriting().versions.at(-1).article'),result);
  app.get('undo').onclick();
  assert.equal(article.value,prefix+quote+suffix);
  assert.equal(app.get('customRun').textContent,words.en.reviewSuggestion);
  assert.equal(app.get('modelActivityText').textContent,words.en.generationReady);
  app.get('redo').onclick();
  checkAccepted(app);
  checkAccepted(setup('',storage));
 });
}

test('a pending passage from a previous build still keeps both line breaks on accept',()=>{
 const app=setup('');
 app.get('article').value='First.\n\nSecond.';
 app.run("const edit={id:'old',status:'ready',quote:'First.\\n',start:0,end:7,snapshot:$('article').value,output:'Longer first.'};currentWriting().annotations.push(edit);restoreEditorTask(currentWriting());applyAnnotation('old')");
 assert.equal(app.get('article').value,'Longer first.\n\nSecond.');
});

test('Save version is in the editor heading and does not create an empty revision bar',()=>{
 const app=setup('');
 const button=app.get('editorSaveVersion'),summary=app.get('writingRevisionSummary');
 app.run("currentWriting().workspaceMode='write';renderWritingRevisionSummary()");
 assert.equal(button.hidden,true);
 app.get('article').value='Manual edit.';
 app.run('save();renderWritingRevisionSummary()');
 assert.equal(button.hidden,false);
 assert.equal(summary.hidden,true);
 button.onclick();
 assert.equal(app.run('currentWriting().versions.at(-1).article'),'Manual edit.');
 assert.equal(button.hidden,true);
 assert.equal(summary.hidden,true);
 app.run("currentWriting().pending={task:'auto',original:'Manual edit.',originalTitle:$('title').value};renderWritingRevisionSummary()");
 assert.equal(summary.hidden,false);
 assert.equal(summary.children[0].children.length,2);
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const heading=html.match(/<div class="editor-heading">(.*?)<\/div>/s)[1];
 assert.match(heading,/id="editorSaveVersion"[^>]*class="primary"/);
 assert.match(heading,/id="refreshCitations"[^>]*class="primary"/);
 assert.doesNotMatch(heading,/data-icon|<svg/);
});

test('Full article keeps its own coverage, timing and progress across passage edits, reload and closing a tab',async()=>{
 const storage=new Map(),app=setup('',storage);
 app.get('article').value='';
 app.get('brief').value='Write a story.';
 app.run(`currentWriting().workspaceMode='write';
 request=async(path,extra,options)=>{
  const full=extra.writingTask==='auto';
  if(full){
   options.onProgress({phase:'planning'});
   options.onProgress({phase:'grounded'});
  }
  const content=full?JSON.stringify({kind:'article',title:'Full',body:'First.\\n\\nSecond.'}):'Expanded first.';
  return {choices:[{message:{content}}],briefReview:{stage:'checked',summary:full?'Full plan':'Edit plan',items:[
   {requirement:full?'Original requirement':'Expand',status:'covered',quote:full?'First.':'Expanded first.'}
  ]}};
 }`);
 await app.get('customRun').onclick();
 const article=app.get('article');
 assert.equal(article.value,'First.\n\nSecond.');
 const fullStatus=app.run('JSON.stringify(currentWriting().taskStatus)');
 app.get('editorBriefReview').open=true;
 article.selectionStart=0;article.selectionEnd=7;
 app.run('rememberSelection()');
 app.get('expandPassage').onclick();
 await app.get('passageEditForm').onsubmit({preventDefault(){}});
 app.get('acceptPassageSuggestion').onclick();
 assert.equal(article.value,'Expanded first.\n\nSecond.');
 assert.equal(app.get('editorBriefSummary').textContent,'Edit plan');
 assert.equal(app.get('writingSteps').children.length,3);
 const checkFull=current=>{
  assert.equal(current.get('modelActivity').hidden,false);
  assert.equal(current.get('writingSteps').children.length,4);
  assert.equal(current.get('writingSteps').children[3].dataset.state,'done');
  assert.equal(current.get('editorBriefReview').hidden,false);
  assert.equal(current.get('editorBriefSummary').textContent,'Full plan');
  assert.equal(current.get('brief').value,'Write a story.');
  assert.equal(current.run('JSON.stringify(currentWriting().taskStatus)'),fullStatus);
 };
 app.run('selectEditTask(null)');
 checkFull(app);
 assert.equal(app.get('editorBriefReview').open,true);
 const restored=setup('',storage);
 checkFull(restored);
 restored.run('selectEditTask(currentWriting().annotations[0].id)');
 assert.equal(restored.get('editorBriefSummary').textContent,'Edit plan');
 assert.equal(restored.get('writingSteps').children.length,3);
 restored.run('removeAnnotation(activeAnnotation().id)');
 checkFull(restored);
 checkFull(setup('',storage));
});

test('failed or closed passage jobs cannot overwrite the main plan or another passage',()=>{
 const app=setup('');
 app.run(`const w=currentWriting();
 w.workspaceMode='write';
 w.annotations=[{id:'one',instruction:'Expand'},{id:'two',instruction:'Rewrite'}];
 const snapshot=(annotationId,summary)=>snapshotEditorTask(w,{mode:'write',phase:'completedModel',annotationId,briefReview:{stage:'checked',summary}});
 snapshot(undefined,'Full plan');
 snapshot('one','First plan');
 snapshot('two','Second plan');
 selectEditTask('one');
 failEditorTask(currentProject(),w,'rewrite','Missing model','MODEL_NOT_CONFIGURED',w.annotations[0],'write');`);
 assert.equal(app.run('visibleWritingTask().error'),'Missing model');
 app.run("removeAnnotation('one');snapshot('one','Stale plan')");
 assert.equal(app.get('editorBriefSummary').textContent,'Full plan');
 app.run("selectEditTask('two')");
 assert.equal(app.get('editorBriefSummary').textContent,'Second plan');
 app.run("selectEditTask(null)");
 assert.equal(app.get('editorBriefSummary').textContent,'Full plan');
 assert.equal(app.get('editorTaskError').hidden,true);
});

test('legacy edit status moves to its own tab and only linked draft milestones are recovered',()=>{
 const app=setup('');
 app.run(`const w=currentWriting();
 Object.assign(w,{workspaceMode:'write',annotations:[{id:'e',instruction:'Expand',status:'applied'}],
  versions:[{requestId:'draft',label:'writingVersionDraft',createdAt:5100}],
  writingRequests:[{id:'draft',request:'Original request',createdAt:100,reply:'Generated in editor · Unsupported sentences removed · 9'}],
  taskStatus:{mode:'write',annotationId:'e',phase:'completedModel',task:'rewrite',briefReview:{stage:'checked',summary:'Edit plan'}}});
 restoreEditorTask(w);renderEditorTaskStatus()`);
 assert.equal(app.get('editorBriefTitle').textContent,'Original brief');
 assert.equal(app.get('editorBriefSummary').textContent,'Original request');
 assert.equal(app.get('editorBriefList').children.length,0);
 assert.equal(app.get('editorTaskTiming').textContent,'5s');
 assert.deepEqual(app.get('writingSteps').children.map(x=>x.dataset.stage),['generatingModel','grounding']);
 app.run("selectEditTask('e')");
 assert.equal(app.get('editorBriefSummary').textContent,'Edit plan');
 app.run("w.taskStatus=w.annotations[0].taskStatus;w.versions[0].requestId='other';restoreEditorTask(w);selectEditTask(null)");
 assert.equal(app.get('modelActivity').hidden,true);
 assert.equal(app.get('editorBriefReview').hidden,true);
});

test('a passage pauses at Plan, searches for sources and resumes only the original selection after reload',async()=>{
 const storage=new Map(),app=setup('',storage);
 const original='Before. Original sentence. After.';
 const article=app.get('article');
 article.value=original;
 app.run(`currentWriting().workspaceMode='write';
 currentWriting().sourceGap={reason:'Other task',query:'Full article query',brief:'Full article',sourceIds:[],preflight:true};
 addProjectSource('Unrelated','Other news.');save();`);
 article.selectionStart=8;article.selectionEnd=26;
 app.run('rememberSelection()');
 app.get('customPassageEdit').onclick();
 const instruction='Replace this passage with an evaluation of a different model.';
 app.get('passageEditInstruction').value=instruction;
 const requests=[];
 const fetcher=async(path,options)=>{
  if(path==='/api/research')return supplementResponse('https://example.org/report');
  if(path==='/api/website')return {ok:true,json:async()=>({url:'https://example.org/report',text:'The evaluation establishes a speed improvement.'})};
  requests.push(JSON.parse(options.body));
  return {ok:true,json:async()=>requests.length===1?{
   sourceGap:{reason:'No evidence about this model.',query:'model evaluation'},
   briefReview:{stage:'planned',items:[{requirement:'Evaluate the model'}]}
  }:{choices:[{message:{content:'The model is faster.'}}]}};
 };
 app.setFetch(fetcher);
 await app.get('passageEditForm').onsubmit({preventDefault(){}});
 assert.equal(requests[0].sourcePreflight,true);
 assert.equal(app.get('passageEditDialog').open,false);
 assert.equal(app.get('writingSourceGap').hidden,false);
 assert.deepEqual(app.get('writingSteps').children.map(step=>step.dataset.state),['done','done','pending']);
 assert.equal(app.get('editorBriefReview').open,true);
 assert.equal(app.run('activeAnnotation().status'),'needsInput');
 assert.equal(app.run('activeAnnotation().output'),'');
 assert.equal(article.value,original);
 const editId=app.run('activeAnnotation().id');
 app.run('selectEditTask(null)');
 assert.equal(app.run('visibleGap(currentWriting()).query'),'Full article query');
 app.run('selectEditTask('+JSON.stringify(editId)+')');
 const view=setup('',storage);
 view.setFetch(fetcher);
 const panel=view.get('writingSourceGap');
 assert.equal(panel.hidden,false);
 assert.equal(view.run('visibleGap(currentWriting()).query'),'model evaluation');
 await byLabel(panel,'Search sources').onclick();
 const box=nestedElements(panel).find(node=>node.type==='checkbox');
 box.checked=true;box.onchange();
 byLabel(panel,words.en.researchAdd).onclick();
 assert.equal(requests.length,1);
 await byLabel(panel,words.en.followupContinueWriting).onclick();
 assert.equal(requests.length,2);
 assert.equal(requests[1].sourcePreflight,true);
 assert.equal(requests[1].writingTask,'annotation');
 const resumed=JSON.parse(requests[1].messages[1].content);
 assert.ok(resumed.task.includes(instruction));
 assert.equal(resumed.targetText,'Original sentence.');
 assert.match(resumed.sources,/speed improvement/);
 assert.equal(view.get('passageEditDialog').dataset.stage,'review');
 assert.equal(view.run('activeAnnotation().id'),editId);
 assert.equal(view.run('currentWriting().annotations.length'),1);
 assert.equal(view.run('currentWriting().sourceGap.query'),'Full article query');
 assert.equal(view.get('article').value,original);
 view.get('acceptPassageSuggestion').onclick();
 assert.equal(view.get('article').value,'Before. The model is faster. After.');
});

test('passage source cards survive a stale selection and a changed instruction must be checked again',async()=>{
 const app=setup('');
 app.run(`const w=currentWriting();w.workspaceMode='write';
 w.annotations=[{id:'one',quote:'Original sentence.',instruction:'Replace the paragraph.',status:'needsInput',start:0,end:18,snapshot:w.article,
 sourceGap:{annotationId:'one',brief:'Replace the paragraph.',query:'Research',reason:'Evidence missing',preflight:true,sourceIds:[]}}];
 selectEditTask('one');`);
 const panel=app.get('writingSourceGap');
 const calls=[];
 app.setFetch(async(path,options)=>{
  calls.push(JSON.parse(options.body));
  return {ok:true,json:async()=>({needsPassageSources:true})};
 });
 app.get('article').value='Someone edited this.';
 await byLabel(panel,words.en.writingUseExistingSources).onclick();
 assert.equal(calls.length,0);
 assert.equal(app.get('annotationError').textContent,words.en.writingPassageConflict);
 app.get('article').value='Original sentence.';
 app.get('brief').value='Evaluate another subject.';
 await byLabel(panel,words.en.writingUseExistingSources).onclick();
 assert.equal(calls[0].sourcePreflight,true);
 assert.equal(panel.hidden,false);
 assert.equal(app.get('passageEditDialog').open,false);
 await byLabel(panel,words.en.writingUseExistingSources).onclick();
 assert.equal(calls[1].sourcePreflight,false);
});

test('skipped cards stay out of button, keyboard and swipe navigation after reload',()=>{
 const storage=new Map(),app=setup('',storage);
 app.run(`currentWriting().sourceGap=makeGapSession(${JSON.stringify(suggestions)},'Original instruction',[],true);renderWritingSourceGap()`);
 const nav=view=>view.get('writingSourceGap').children[0].children[1].children;
 const query=view=>view.get('writingSourceGap').children.find(el=>el.className==='followup-search-query').value;
 nav(app)[2].onclick();
 byLabel(app.get('writingSourceGap'),'Skip this one').onclick();
 assert.equal(nav(app)[1].textContent,'2 / 2');
 nav(app)[0].onclick();
 assert.equal(query(app),'scanning process');
 nav(app)[2].onclick();
 assert.equal(query(app),'company statement');
 const reopened=setup('',storage),panel=reopened.get('writingSourceGap');
 panel.onkeydown({target:{},key:'ArrowLeft',preventDefault(){}});
 assert.equal(query(reopened),'scanning process');
 panel.ontouchstart({target:{},touches:[{clientX:180,clientY:50}]});
 panel.ontouchend({changedTouches:[{clientX:10,clientY:51}]});
 assert.equal(query(reopened),'company statement');
 assert.equal(reopened.run("addSourceToGap(currentWriting(),currentWriting().sourceGap,{id:'late'},currentWriting().sourceGap.cards[1])"),false);
 assert.equal(reopened.run('currentWriting().sourceGap.cards[1].skipped'),true);
});

test('an old passage saved on a skipped suggestion opens the remaining card and Keep skipped returns to the summary',()=>{
 const storage=new Map(),app=setup('',storage);
 app.run(`const w=currentWriting(),gap=makeGapSession(${JSON.stringify(suggestions.slice(0,2))},'Edit',[],true);
  w.workspaceMode='write';gap.annotationId='edit';gap.index=1;gap.cards[1].skipped=true;
  w.annotations=[{id:'edit',quote:w.article,instruction:'Edit',status:'needsInput',sourceGap:gap}];
  w.activeAnnotationId='edit';renderAnnotations();save();`);
 const view=setup('',storage),panel=view.get('writingSourceGap');
 assert.equal(panel.children[1].children[0].textContent,'Scanning');
 assert.equal(panel.children[0].children[1].hidden,true);
 byLabel(panel,'Skip this one').onclick();
 assert.equal(panel.children[0].textContent,'Write with current sources');
 panel.children[2].children[1].onclick();
 assert.equal(panel.children[1].children[0].textContent,'Quantity');
 byLabel(panel,'Keep skipped').onclick();
 view.run('renderWritingSourceGap()');
 assert.equal(panel.children[0].textContent,'Write with current sources');
 assert.equal(setup('',storage).get('writingSourceGap').children[0].textContent,'Write with current sources');
});

test('rechecking a brief preserves skips by query even if only that suggestion returns',()=>{
 const app=setup('');
 app.run(`const w=currentWriting(),previous=makeGapSession(${JSON.stringify(suggestions)},'Original instruction',[],true);
  previous.cards[1].skipped=true;
  const repeated={...previous.cards[1],query:' BOOK   total ',skipped:undefined};
  w.sourceGap=makeGapSession([repeated,previous.cards[0]],previous.brief,[],true,previous);
  renderWritingSourceGap()`);
 const panel=app.get('writingSourceGap');
 assert.equal(panel.children[1].children[0].textContent,'Scanning');
 app.run('w.sourceGap=makeGapSession([repeated],previous.brief,[],true,previous);renderWritingSourceGap()');
 assert.equal(panel.children[0].textContent,'Write with current sources');
 app.run("w.sourceGap=makeGapSession([repeated],'Different brief',[],true,previous);renderWritingSourceGap()");
 assert.equal(panel.children[0].textContent,'Additional sources needed');
});
