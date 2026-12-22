import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {createServer} from 'node:http';
import {generate} from '../generation.mjs';

const brief = {
  task:'Draft a news article.', topic:'Night buses', brief:'Report the schedule and fares.',
  style:'Briefing', styleRules:'Keep it short.', targetText:'', sources:'[Source #1: Bus timetable]\nPRIVATE_SOURCE_BODY'
};
const messages = [{role:'system', content:'Use the selected evidence.'}, {role:'user', content:JSON.stringify(brief)}];
const plan = {summary:'Explain the bus service.', requirements:['Report the schedule.', 'Report fares.'], prioritySources:[1,99]};
const article = {kind:'article', title:'Night service', body:'Buses run until midnight. Fares start at $3.'};
const checks = [
  {id:1, status:'covered', quote:'Buses run until midnight.', note:'The last service is stated.'},
  {id:2, status:'partial', quote:'Fares start at $3.', note:'Only the minimum fare is given.'}
];
const choices = value => [{message:{content:typeof value==='string'?value:JSON.stringify(value)}, finish_reason:'stop'}];

async function run(t, replies, writingTask='auto',request=brief,options={}) {
  const calls=[], events=[];
  const client=Object.assign(new EventEmitter(), {
    writeHead(){}, write(line){events.push(JSON.parse(line));return true;}, end(){this.writableEnded=true;}
  });
  const provider=createServer(async (req,res)=>{
    let body='';
    for await(const chunk of req)body+=chunk;
    const reply=replies[calls.length];
    calls.push(JSON.parse(body));
    if(typeof reply==='function')return reply(res,client);
    const status=Number.isInteger(reply)?reply:reply?200:504;
    const failed=status!==200;
    res.writeHead(status,{'Content-Type':'application/json'});
    res.end(JSON.stringify(failed?{error:{message:'PRIVATE_PROVIDER_ERROR'}}:{choices:choices(reply)}));
  });
  provider.listen(0,'127.0.0.1');
  await once(provider,'listening');
  t.after(()=>{provider.closeAllConnections();provider.close();});
  const input={stream:true,model:'Qwen/Qwen4-35B-A3B',baseURL:`http://127.0.0.1:${provider.address().port}/v1`,messages:[messages[0],{role:'user',content:JSON.stringify(request)}]};
  if(writingTask)input.writingTask=writingTask;
  Object.assign(input,options);
  await generate(input,client,(base,path)=>new URL(base+'/'+path));
  assert.doesNotMatch(JSON.stringify(events),/PRIVATE_SOURCE_BODY|PRIVATE_PROVIDER_ERROR|PRIVATE_REASONING/);
  return {calls,events,data:events.at(-1)?.data};
}

test('only the assignment shapes the plan and the check never resends source documents',async t=>{
  const stream=res=>{
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    for(const delta of [{reasoning_content:'PRIVATE_REASONING'},{content:JSON.stringify(article)}])
      res.write('data: '+JSON.stringify({choices:[{delta}]})+'\n\n');
    res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  };
  const {calls,events,data}=await run(t,[plan,stream,{checks}]);
  assert.equal(calls.length,3);
  assert.doesNotMatch(JSON.stringify([calls[0],calls[2]]),/PRIVATE_SOURCE_BODY/);
  const assignment=JSON.parse(calls[0].messages.at(-1).content);
  assert.deepEqual(assignment,{action:'auto',topic:brief.topic,task:brief.task,brief:brief.brief});
  assert.doesNotMatch(JSON.stringify(calls[0]),/Bus timetable|Keep it short/);
  assert.match(JSON.stringify(calls[2]),/Buses run until midnight/);
  const draft=JSON.parse(calls[1].messages.at(-1).content);
  assert.deepEqual(draft.writingPlan,{summary:plan.summary,requirements:plan.requirements});
  assert.equal(draft.sources,brief.sources);
  assert.deepEqual(events.map(e=>e.phase).filter(p=>['planning','plan','checking','done'].includes(p)),
    ['planning','plan','checking','done']);
  assert.equal(events.find(e=>e.phase==='plan').briefReview.stage,'planned');
  assert.equal(events.find(e=>e.phase==='checking').draft,JSON.stringify(article));
  assert.equal(events.filter(e=>e.text).map(e=>e.text).join(''),JSON.stringify(article));
  assert.deepEqual(data.choices,choices(article));
  assert.equal(data.briefReview.stage,'checked');
  assert.deepEqual(data.briefReview.items.map(x=>x.status),['covered','partial']);
  assert.equal(data.briefReview.items[0].note,'');
  assert.equal(data.briefReview.items[1].note,checks[1].note);
});

test('a fabricated quote or unrelated check ID cannot establish coverage',async t=>{
  const invalid=[{...checks[0],quote:'The bus runs all night.'},{...checks[1],id:99}];
  const {data}=await run(t,[plan,article,{checks:invalid}]);
  assert.deepEqual(data.choices,choices(article));
  assert.equal(data.briefReview.stage,'incomplete');
  assert.deepEqual(data.briefReview.items.map(x=>x.status),['unchecked','unchecked']);
  assert.doesNotMatch(JSON.stringify(data.briefReview),/runs all night/);
});

test('duplicate checks and requirements the planner missed never inflate coverage',async t=>{
  const {data}=await run(t,[plan,article,{checks:[checks[0],...checks],omissions:['Include the weekend schedule.']}]);
  assert.equal(data.briefReview.stage,'incomplete');
  assert.deepEqual(data.briefReview.items.map(x=>x.status),['unchecked','partial','unchecked']);
  assert.equal(data.briefReview.items.at(-1).requirement,'Include the weekend schedule.');
});

test('malformed omissions cannot produce a complete check',async t=>{
  const {data}=await run(t,[plan,article,{checks,omissions:'unparsed requirement'}]);
  assert.equal(data.briefReview.stage,'incomplete');
});

test('a summary has its own focus check and uses actual draft sentences as excerpts',async t=>{
  const {data,calls}=await run(t,[{...plan,intent:'article',shortSummary:true},article,{checks:[
    {id:1,status:'covered',sentenceId:2,note:''},
    {id:2,status:'covered',sentenceId:3,note:'States the minimum fare.'},
    {id:3,status:'covered',sentenceId:1,note:'The short story stays on topic.'}
  ]}]);
  assert.match(calls[1].messages[0].content,/Unless the user specifies a different length/);
  const {requirements,draft}=JSON.parse(calls[2].messages.at(-1).content);
  assert.match(requirements[2].requirement,/summary focused/);
  assert.equal(draft[1].text,'Buses run until midnight.');
  assert.equal(data.briefReview.items[0].quote,draft[1].text);
  assert.equal(data.briefReview.stage,'checked');
});

test('unsupported sentence references are unchecked and a regular article has no summary limit',async t=>{
  const {data,calls}=await run(t,[{...plan,intent:'article',shortSummary:false},article,
    {checks:[{id:1,status:'covered',sentenceId:999,note:'No match.'},checks[1]]}]);
  assert.equal(data.briefReview.items[0].status,'unchecked');
  assert.doesNotMatch(calls[1].messages[0].content,/250–400/);
  assert.equal(data.briefReview.items.length,2);
});

test('explicit summary intent survives an omitted flag and user length wins',async t=>{
  for(const length of ['',' in 800 words']){
    const request='Write a news summary of the service change'+length;
    const {calls}=await run(t,[{...plan,shortSummary:false},article,{checks}],'auto',{...brief,task:request,brief:request});
    const [system,user]=calls[1].messages;
    assert.equal(system.content.includes('250–400'),!length);
    assert.match(JSON.parse(user.content).writingPlan.requirements.at(-1),/summary focused/);
  }
});

test('a month abbreviation or an honorific cannot leave a truncated review excerpt',async t=>{
  const sentence='Dr. Smith announced the change on Dec. 3.';
  const draft={...article,body:sentence+' Fares start at $3.'};
  const {calls,data}=await run(t,[plan,draft,{checks:[
    {id:1,status:'partial',sentenceId:2,note:'No timetable was given.'},checks[1]
  ]}]);
  const passages=JSON.parse(calls[2].messages[1].content).draft;
  assert.deepEqual(passages.map(row=>row.text),[draft.title,sentence,'Fares start at $3.']);
  assert.equal(data.briefReview.items[0].quote,sentence);
});

test('a plain-text continuation keeps gaps distinct from insufficient evidence',async t=>{
  const body='The schedule has not been confirmed.';
  const answer={checks:[
    {id:1,status:'insufficient',quote:body,note:'No schedule is confirmed.'},
    {id:2,status:'missing',quote:'',note:'Fares are not discussed.'}
  ]};
  const {data}=await run(t,[plan,body,answer],'continue');
  assert.deepEqual(data.choices,choices(body));
  assert.equal(data.briefReview.stage,'checked');
  assert.deepEqual(data.briefReview.items.map(x=>x.status),['insufficient','missing']);
});

test('planning failure sends the original draft request and skips review',async t=>{
  const {data,calls}=await run(t,[504,article]);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1].messages,messages);
  assert.deepEqual(data.choices,choices(article));
  assert.equal(data.briefReview.stage,'unavailable');
});

test('review failure preserves the original generated article',async t=>{
  const {data,calls}=await run(t,[plan,article,504]);
  assert.equal(calls.length,3);
  assert.deepEqual(data.choices,choices(article));
  assert.equal(data.briefReview.stage,'unavailable');
});

test('a clarification message never starts an article check',async t=>{
  const reply={kind:'message',message:'Which bus route?'};
  const {calls,events,data}=await run(t,[plan,reply]);
  assert.equal(calls.length,2);
  assert.ok(!events.some(e=>e.phase==='checking'));
  assert.deepEqual(data.choices,choices(reply));
});

test('requests without writingTask still use one unchanged generation call',async t=>{
  const {calls,data}=await run(t,[article],null);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].messages,messages);
  assert.deepEqual(data.choices,choices(article));
  assert.equal(data.briefReview,undefined);
});

test('disconnect during planning cancels the request without starting a draft',{timeout:3000},async t=>{
  const {calls,events}=await run(t,[(res,client)=>{
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.write(': waiting\n\n');
    client.destroyed=true;
    client.emit('close');
  }]);
  assert.equal(calls.length,1);
  assert.ok(events.some(e=>e.phase==='planning'));
  assert.ok(!events.some(e=>e.phase==='done'));
});

for(const status of [400,405,422]){
  test(`auto retries only the draft without JSON mode after HTTP ${status}`,async t=>{
    const reject=res=>{
      res.writeHead(status,{'Content-Type':'application/json'});
      res.end(JSON.stringify({error:{message:'Unsupported response_format'}}));
    };
    const {calls,data}=await run(t,[plan,reject,article,{checks}]);
    assert.equal(calls.length,4);
    assert.deepEqual(calls.map(call=>call.response_format),[undefined,{type:'json_object'},undefined,undefined]);
    assert.deepEqual(calls[2].messages,calls[1].messages);
    assert.equal(calls[2].max_tokens,calls[1].max_tokens);
    assert.equal(data.briefReview.stage,'checked');
    assert.deepEqual(data.choices,choices(article));
  });
}

for(const [name,reply] of [
  ['a sourced title and body without kind',{title:article.title,body:article.body}],
  ['a JSON fence after a preamble','Here is the draft.\n```json\n'+JSON.stringify(article)+'\n```'],
  ['a thinking prefix','<think>PRIVATE_REASONING</think>\n'+JSON.stringify(article)]
]){
  test(`auto normalizes ${name} before checking and delivering the draft`,async t=>{
    const {events,data}=await run(t,[plan,reply,{checks}]);
    assert.deepEqual(JSON.parse(events.find(e=>e.phase==='checking').draft),article);
    assert.deepEqual(JSON.parse(data.choices[0].message.content),article);
    assert.equal(data.briefReview.stage,'checked');
  });
}

for(const [name,reply] of [
  ['ambiguous prose','Which fares do you want me to include?'],
  ['a body without a title or discriminator',{body:'Which fares do you want me to include?'}],
  ['truncated JSON','{"kind":"article","title":"Night service","body":"Buses run']
]){
  test(`auto never treats ${name} as a completed article`,async t=>{
    const {calls,events,data}=await run(t,[plan,reply]);
    assert.equal(calls.length,2);
    assert.ok(!events.some(e=>e.phase==='checking'));
    const content=data?.choices?.[0]?.message?.content;
    assert.equal(content,choices(reply)[0].message.content);
  });
}

test('a source gap reported during preflight stops before draft generation',async t=>{
 const gap={reason:'The selected material does not give the fare.',query:'Night buses   fares'};
 const {calls,events,data}=await run(t,[{...plan,intent:'article',sourceGap:gap}],'auto',brief,{sourcePreflight:true});
 assert.equal(calls.length,1);
 assert.ok(!events.some(event=>event.phase==='drafting'));
 assert.deepEqual(data.sourceGap,{...gap,query:'Night buses fares'});
 assert.equal(data.choices,undefined);
});

test('source preflight can clear an assignment and allow drafting',async t=>{
 const {calls,events,data}=await run(t,[{...plan,intent:'article',sourceGap:null},article,{issues:[]},{checks}],'auto',brief,{sourcePreflight:true});
 assert.equal(calls.length,4);
 assert.equal(JSON.parse(calls[0].messages[1].content).sources,brief.sources);
 assert.equal(calls[1].chat_template_kwargs.enable_thinking,false);
 assert.deepEqual(events.map(event=>event.phase).slice(0,5),['waiting','planning','plan','sourceChecked','drafting']);
 assert.equal(data.choices[0].message.content,JSON.stringify(article));
});

test('source check records timeout, API and invalid response separately and drafting can continue',async t=>{
 for(const [reply,issue] of [[504,{kind:'timeout',status:504}],[503,{kind:'api',status:503}],['not JSON',{kind:'format'}],[{unexpected:true},{kind:'format'}]]){
  const {events,data}=await run(t,[{...plan,intent:'article'},reply,article,{issues:[]},{checks}],'auto',brief,{sourcePreflight:true});
  assert.deepEqual(events.find(event=>event.phase==='sourceChecked'),{phase:'sourceChecked',available:false,issue});
  assert.equal(data.choices[0].message.content,JSON.stringify(article));
 }
});

test('a request requiring no additional evidence completes the source step without another model call',async t=>{
 const {calls,events}=await run(t,[{...plan,intent:'article',needsSourceCheck:false},article,{issues:[]},{checks}],'auto',brief,{sourcePreflight:true});
 assert.equal(calls.length,4);
 assert.equal(events.find(event=>event.phase==='sourceChecked').available,true);
 assert.ok(!events.some(event=>event.phase==='sourceCheck'));
});

test('continuing with current sources deletes unsupported claims before releasing the draft to coverage',async t=>{
 const unsupported={...article,body:'Buses run until midnight. The new route raised revenue by $3 million.'};
 const revised={...article,body:'Buses run until midnight.'};
 const stream=res=>{
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  res.write('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(unsupported)}}]})+'\n\n');
  res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
 };
 const {calls,events,data}=await run(t,[plan,stream,{issues:[{sentenceId:3,reason:'No measured revenue figure is supplied.'}]},{checks}],
  'auto',{...brief,knownEvidenceGap:'Missing revenue data'},{sourcePreflight:false});
 assert.match(calls[1].messages[0].content,/Build the article from the selected source texts/);
 assert.equal(JSON.parse(calls[1].messages[1].content).knownEvidenceGap,'Missing revenue data');
 assert.equal(JSON.parse(calls[2].messages[1].content).sources,brief.sources);
 assert.equal(data.removedSentences,1);
 assert.equal(calls.length,4);
 assert.match(calls[1].messages[0].content,/Omit unsupported details entirely/);
 assert.deepEqual(events.filter(event=>['grounding','checking','done'].includes(event.phase)).map(event=>event.phase),['grounding','checking','done']);
 assert.equal(events.find(event=>event.phase==='checking').draft,JSON.stringify(revised));
 assert.match(events.find(event=>event.phase==='grounding').verification.draft,/raised revenue by/);
 assert.equal(events.filter(event=>event.previewText).map(event=>event.previewText).join(''),JSON.stringify(unsupported));
 assert.ok(events.findIndex(event=>event.previewText)<events.findIndex(event=>event.phase==='grounding'));
 assert.doesNotMatch(JSON.stringify(events.filter(event=>event.phase!=='grounding'&&!event.previewText)),/raised revenue by/);
 assert.doesNotMatch(JSON.stringify(calls[3]),/PRIVATE_SOURCE_BODY|raised revenue by/);
 assert.deepEqual(data.choices,choices(revised));
});

test('an unavailable, malformed or failing evidence review cannot release an unverified draft',async t=>{
 for(const checks of [[504,504],[{issues:[{sentenceId:999,reason:'Invalid reference.'}]},{}],[503,503]]){
  const result=await run(t,[plan,article,...checks],'auto',brief,{sourcePreflight:false});
  assert.match(result.events.at(-1).error,/could not be verified against the selected sources/);
  assert.ok(!result.events.some(event=>event.phase==='checking'||event.draft||event.text));
  assert.equal(result.data,undefined);
 }
});

test('no supported body never replaces the editor or becomes a successful fact check',async t=>{
 const {events,data}=await run(t,[plan,article,{issues:[2,3].map(sentenceId=>({sentenceId,reason:'No source.'}))}],
  'auto',brief,{sourcePreflight:false});
 assert.deepEqual(events.find(e=>e.phase==='groundingIssue').issue,{kind:'empty',count:2});
 assert.ok(!events.some(e=>e.phase==='grounded'||e.phase==='checking'));
 assert.equal(data,undefined);
});

test('the saved draft can be verified again without regenerating it',async t=>{
 const draft=JSON.stringify(article);
 const {calls,events,data}=await run(t,[{issues:[]},{checks}],'auto',brief,{
  sourcePreflight:false,resumeVerification:{draft,plan}
 });
 assert.equal(calls.length,2);
 assert.deepEqual(events.map(event=>event.phase),['waiting','plan','grounding','grounded','checking','done']);
 assert.equal(events.find(event=>event.phase==='grounding').verification.draft,draft);
 assert.equal(data.choices[0].message.content,draft);
});

test('source preflight escalates a reported gap using bounded excerpts from the selected sources',async t=>{
 const filler=('Unrelated materials discuss parking lots and painted curbs. ').repeat(400);
 const sources='[Source #1: Bus timetable]\nhttps://example.test/timetable\n'+filler+
  ' The bus schedule states that buses run until midnight.\n\n'+
  '[Source #2: Tickets]\nhttps://example.test/tickets\n'+filler+' The bus fares start at $3.';
 const gap={reason:'Check the bus fares.',query:'Night buses fares'};
 const {calls,events}=await run(t,[{...plan,intent:'article',sourceGap:gap},{sourceGap:null},article,{issues:[]},{checks}],
  'auto',{...brief,sources},{sourcePreflight:true});
 const checked=JSON.parse(calls[0].messages[1].content).sources;
 assert.ok(checked.length<=9_000);
 assert.match(checked,/\[Source #1: Bus timetable\][\s\S]*buses run until midnight/);
 assert.match(checked,/\[Source #2: Tickets\][\s\S]*fares start at \$3/);
 const recheck=JSON.parse(calls[1].messages[1].content);
 assert.ok(recheck.sources.length<=14_000);
 assert.deepEqual(recheck.recheck,gap);
 assert.ok(events.some(event=>event.phase==='sourceCheckRetry'&&event.expanding));
 assert.ok(events.some(event=>event.phase==='grounded'));
});

test('writing checks request structured answers and fall back when the provider rejects those options',async t=>{
 const {calls,data}=await run(t,[422,{...plan,intent:'article'}, {sourceGap:null},article,{issues:[]},{checks}],
  'auto',brief,{sourcePreflight:true});
 assert.deepEqual(calls[0].response_format,{type:'json_object'});
 assert.equal(calls[0].chat_template_kwargs.enable_thinking,false);
 assert.equal(calls[1].response_format,undefined);
 assert.equal(calls[1].chat_template_kwargs,undefined);
 assert.match(calls[1].messages.at(-1).content,/\/no_think$/);
 assert.deepEqual(calls[4].response_format,{type:'json_object'});
 assert.equal(data.choices[0].message.content,JSON.stringify(article));
});

test('Check deletes only unsupported sentences and never replaces a failed headline with the brief',async t=>{
 const draft={...article,title:'A $3 million rise',body:'Buses run until midnight. Ridership doubled.\n\nFares start at $3.',
  citations:[{quote:'Ridership doubled.'},{quote:'Fares start at $3.'}],sourceGap:{query:'old search'}};
 const flags={issues:[{sentenceId:1,reason:'No financial evidence.'},{sentenceId:3,reason:'Unverified.'}]};
 const {calls,data,events}=await run(t,[flags],'auto',brief,{
  sourcePreflight:false,resumeVerification:{draft:JSON.stringify(draft)}
 });
 assert.equal(calls.length,1);
 assert.equal(data.removedSentences,2);
 assert.equal(data.removedTitle,true);
 assert.equal(events.find(e=>e.phase==='grounded').removed,2);
 assert.deepEqual(JSON.parse(data.choices[0].message.content),{kind:'article',title:'',
  body:'Buses run until midnight.\n\nFares start at $3.',citations:[draft.citations[1]]});
});

test('repeated text, adjacent flags and a deleted paragraph keep the original verified text',async t=>{
 const draft={kind:'article',title:'',body:'Keep this. Same text. Keep this.\n\nDelete this.\n\nSame text. End here. Delete this.'};
 const issues=[2,4,6,7,6].map(sentenceId=>({sentenceId,reason:'No source.'}));
 const {calls,data}=await run(t,[{issues}],'auto',brief,{sourcePreflight:false,resumeVerification:{draft:JSON.stringify(draft)}});
 assert.equal(calls.length,1);
 assert.equal(data.removedSentences,4);
 assert.equal(JSON.parse(data.choices[0].message.content).body,'Keep this. Keep this.\n\nSame text.');
});

test('a failed later batch never applies a partial deletion',async t=>{
 const draft=JSON.stringify({...article,body:Array.from({length:30},(_,i)=>'Route '+i+' opens.').join(' ')});
 const {events,data}=await run(t,[{issues:[{sentenceId:2,reason:'No route.'}]},504,504],
  'auto',brief,{sourcePreflight:false,resumeVerification:{draft}});
 assert.ok(!data);
 assert.equal(events.find(e=>e.phase==='groundingIssue').issue.kind,'timeout');
 assert.equal(events.find(e=>e.phase==='grounding').verification.draft,draft);
 assert.ok(!events.some(e=>e.phase==='grounded'));
});

test('fact check receives literal cited excerpts from relevant selected sources',async t=>{
 const {selectCitationEvidence}=await import('../writing-evidence.mjs');
 const sources='[Source #1: Bus timetable]\nhttps://example.test/schedule\n'+
  'The last departure is midnight. '.repeat(1200)+
  '\n\n[Source #2: Fares]\nTickets cost three dollars.';
 const citations=[
  {sourceNumber:2,quote:'Fares start at $3.',sourceQuote:'Tickets cost three dollars.'},
  {sourceNumber:1,quote:'Buses run until midnight.',sourceQuote:'Fabricated source excerpt.'}
 ];
 const draft={...article,citations};
 const excerpts=selectCitationEvidence(sources,draft,10_000);
 assert.match(excerpts,/Source #2: Fares/);
 assert.doesNotMatch(excerpts,/Fabricated|Source #1/);
 const {calls}=await run(t,[{issues:[]},{checks}],'auto',{...brief,sources},{sourcePreflight:false,resumeVerification:{draft:JSON.stringify(draft),plan}});
 assert.equal(JSON.parse(calls[0].messages[1].content).citedExcerpts,excerpts);
});

test('a long draft is checked in groups with stable sentence IDs',async t=>{
 const draft={...article,body:Array.from({length:28},(_,index)=>`Sentence number ${index+1} is in this draft.`).join(' ')};
 const {calls,events,data}=await run(t,[{issues:[]},{issues:[]},{checks}],'auto',brief,{
  sourcePreflight:false,resumeVerification:{draft:JSON.stringify(draft),plan}
 });
 const sections=calls.slice(0,2).map(call=>JSON.parse(call.messages[1].content).draft);
 assert.deepEqual(sections.map(group=>group.length),[24,5]);
 assert.equal(sections[1][0].sentenceId,25);
 assert.deepEqual(events.filter(event=>event.phase==='groundingBatch').map(event=>event.index),[1,2]);
 assert.equal(JSON.parse(data.choices[0].message.content).body,draft.body);
});

test('a timed out batch retries only that group before removing unsupported sentences',async t=>{
 const draft={...article,body:Array.from({length:31},(_,index)=>`Service number ${index+1} has been announced.`).join(' ')};
 const flags={issues:[{sentenceId:29,reason:'Qualify this service.'}]};
 const {calls,events,data}=await run(t,[{issues:[]},504,flags,{checks}],
  'auto',brief,{sourcePreflight:false,resumeVerification:{draft:JSON.stringify(draft),plan}});
 const groups=calls.map(call=>JSON.parse(call.messages[1].content).draft);
 assert.equal(calls.length,4);
 assert.deepEqual(groups[1],groups[2]);
 assert.ok(events.some(event=>event.phase==='groundingBatch'&&event.retrying&&event.index===2));
 assert.doesNotMatch(data.choices[0].message.content,/Service number 28 /);
 assert.match(data.choices[0].message.content,/Service number 29 /);
});

test('streamed previews exclude reasoning and stay separate from the verified output',async t=>{
 const stream=res=>{
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  for(const delta of [{reasoning_content:'PRIVATE_REASONING'},{content:'<think>PRIVATE_REASONING</think>'},{content:JSON.stringify(article).slice(0,30)},{content:JSON.stringify(article).slice(30)}]){
   res.write('data: '+JSON.stringify({choices:[{delta}]})+'\n\n');
  }
  res.end('data: [DONE]\n\n');
 };
 const {events,data}=await run(t,[{...plan,sourceGap:null},stream,504,504],'auto',brief,{sourcePreflight:true});
 assert.equal(events.filter(e=>e.previewText).map(e=>e.previewText).join(''),JSON.stringify(article));
 assert.equal(events.find(e=>e.phase==='groundingIssue').issue.kind,'timeout');
 assert.ok(!events.some(e=>e.phase==='checking'||e.text||e.draft));
 assert.equal(data,undefined);
});

test('a failed combined pass retries with a smaller evidence sample and retains the plan',async t=>{
 const sources=brief.sources+' '+('Night buses schedule and fares. '.repeat(900));
 const {calls,events,data}=await run(t,[504,{...plan,intent:'article',sourceGap:null},article,{issues:[]},{checks}],
  'auto',{...brief,sources},{sourcePreflight:true});
 assert.equal(calls.length,5);
 assert.equal(calls[0].messages[0].content,calls[1].messages[0].content);
 assert.ok(JSON.parse(calls[1].messages[1].content).sources.length<=6000);
 assert.deepEqual(JSON.parse(calls[2].messages[1].content).writingPlan.requirements,plan.requirements);
 assert.equal(events.find(event=>event.phase==='sourceCheckRetry').issue.kind,'timeout');
 assert.equal(data.briefReview.stage,'checked');
});

test('format errors retry only the affected group and out-of-range IDs never pass',async t=>{
 const draft={...article,body:Array.from({length:26},(_,i)=>'New service number '+i+' was announced.').join(' ')};
 const bad={issues:[{sentenceId:1,reason:'Wrong group.'}]};
 const {calls,events,data}=await run(t,[{issues:[]},bad,{issues:[]},{checks}],'auto',brief,{
  sourcePreflight:false,resumeVerification:{draft:JSON.stringify(draft),plan}
 });
 assert.equal(calls.length,4);
 assert.deepEqual(JSON.parse(calls[1].messages[1].content).draft,JSON.parse(calls[2].messages[1].content).draft);
 assert.match(calls[2].messages[0].content,/25, 26, 27/);
 assert.equal(events.find(e=>e.retrying).issue.code,'unknown_sentence');
 assert.equal(JSON.parse(data.choices[0].message.content).body,draft.body);
 const failed=await run(t,[{issues:[]},bad,bad],'auto',brief,{sourcePreflight:false,resumeVerification:{draft:JSON.stringify(draft),plan}});
 assert.equal(failed.data,undefined);
 assert.equal(failed.events.find(e=>e.phase==='groundingIssue').issue.code,'unknown_sentence');
});

test('verification groups retain the evidence supplied to the writer for every group',async t=>{
 const sources='[Source #1: Service]\n'+('Night buses cost $3 and run until midnight. '.repeat(700));
 const draft={...article,body:Array.from({length:27},(_,i)=>'Service number '+i+' runs.').join(' ')};
 const issues=[{sentenceId:2,reason:'Check the route.'}];
 const {calls,data}=await run(t,[{...plan,sourceGap:null},draft,{issues},{issues:[]},{checks}],
  'auto',{...brief,sources},{sourcePreflight:true});
 const payloads=calls.map(c=>JSON.parse(c.messages[1].content));
 assert.ok(payloads[1].sources.length>14000);
 for(const payload of payloads.slice(2,-1))assert.equal(payload.sources,payloads[1].sources);
 assert.equal(calls.length,5);
 assert.doesNotMatch(data.choices[0].message.content,/Service number 0 /);
});

test('the plan hands literal evidence to the writer without pre-judging the independent fact check',async t=>{
 const sources='[Source #1: Schedule]\nhttps://example.test/schedule\nThe agency’s buses run\nuntil midnight.\n\n[Source #2: Fares]\nFares start at $3.';
 const evidence=[
  {id:1,status:'supported',sourceNumber:1,sourceQuote:"The agency's buses run until midnight."},
  {id:2,status:'partial',sourceNumber:2,sourceQuote:'Fares start at $3.'}
 ];
 const {calls,events,data}=await run(t,[{...plan,intent:'article',sourceGap:null,evidence},article,{issues:[]},{checks}],
  'auto',{...brief,sources},{sourcePreflight:true});
 assert.equal(calls.length,4);
 assert.match(calls[0].messages[0].content,/one row per requirement/);
 const draft=JSON.parse(calls[1].messages[1].content);
 assert.deepEqual(draft.writingPlan.evidence,[{...evidence[0],sourceQuote:'The agency’s buses run\nuntil midnight.'},evidence[1]]);
 assert.match(calls[1].messages[0].content,/every factual clause/);
 const audit=JSON.parse(calls[2].messages[1].content);
 assert.equal(audit.sources,sources);
 assert.equal(audit.writingPlan,undefined);
 assert.equal(events.find(e=>e.phase==='grounding').verification.plan.evidence,undefined);
 assert.equal(data.briefReview.stage,'checked');
});

test('a planner cannot promote headers, URLs, invented, misattributed or ambiguous quotes to evidence',async()=>{
 const {matchPlanEvidence}=await import('../writing-evidence.mjs');
 const sources='[Source #1: Private timetable]\nhttps://example.test/schedule\nBuses run until midnight.\n[Source #2: Prices]\nFares start at $3.';
 const row={id:1,status:'supported',sourceNumber:1,sourceQuote:'Buses run until midnight.'};
 for(const rows of [
  undefined,{},[],[row,row],[{...row,id:0}],[{...row,sourceNumber:2}],[{...row,sourceNumber:99}],
  [{...row,sourceQuote:'Private timetable'}],[{...row,sourceQuote:'https://example.test/schedule'}],
  [{...row,sourceQuote:'Buses run until 2 am.'}],[{...row,status:'approved'}],[{...row,sourceQuote:null}]
 ])assert.deepEqual(matchPlanEvidence(['Report the hours.'],rows,sources),[{id:1,status:'unverified'}]);
});

test('using current sources keeps the gap and distinguishes criticism from missing facts without a second search',async t=>{
 const request={...brief,brief:'Criticize the scanning process. Give the number of books.',knownEvidenceGap:'No confirmed count.',
  sources:'[Source #1: Report]\nThe books were scanned. No count was provided.'};
 const requirements=['Describe the scanning process.','State the number of books.','Assess the decision.','Keep it short.'];
 const evidence=[{id:1,status:'supported',sourceNumber:1,sourceQuote:'The books were scanned.'},
  {id:2,status:'missing'},{id:3,status:'opinion'},{id:4,status:'style'}];
 const result={kind:'article',title:'Book scanning',body:'The books were scanned. No count was provided.'};
 const {calls,events}=await run(t,[{summary:'Assess book scanning.',requirements,evidence,sourceGap:{reason:'Missing count',query:'books'}},
  result,{issues:[]},{checks:[]}],'auto',request,{sourcePreflight:false});
 assert.equal(calls.length,4);
 const [planner,writer]=calls.map(c=>JSON.parse(c.messages[1].content));
 assert.equal(planner.knownEvidenceGap,request.knownEvidenceGap);
 assert.equal(planner.sources,request.sources);
 assert.equal(writer.knownEvidenceGap,request.knownEvidenceGap);
 assert.deepEqual(writer.writingPlan.evidence,evidence);
 assert.ok(!events.some(event=>event.phase==='sourceCheckRetry'));
});

test('a passage found only by a focused recheck survives the draft ranking budget and reaches verification',async t=>{
 const extra='The transport board set the minimum charge at $3.';
 const sources='[Source #1: Timetable]\nBuses run until midnight. '+('Night buses schedule and fares throughout the city. '.repeat(900))+
  '\n\n[Source #2: Decision]\n'+extra;
 const first={id:1,status:'supported',sourceNumber:1,sourceQuote:'Buses run until midnight.'};
 const second={id:2,status:'partial',sourceNumber:2,sourceQuote:extra};
 const gap={reason:'Check the minimum charge.',query:'transport board minimum charge'};
 const {calls}=await run(t,[{...plan,sourceGap:gap,evidence:[first,{id:2,status:'missing'}]},
  {sourceGap:null,evidence:[second]},article,{issues:[]},{checks}],'auto',{...brief,sources},{sourcePreflight:true});
 const [planner,expanded,writer,audit]=calls.map(c=>JSON.parse(c.messages[1].content));
 assert.ok(!planner.sources.includes(extra));
 assert.ok(expanded.sources.includes(extra));
 assert.deepEqual(writer.writingPlan.evidence,[first,second]);
 assert.ok(writer.sources.length<=18_000);
 assert.ok(writer.sources.includes(extra));
 assert.equal(audit.sources,writer.sources);
});

test('an omitted evidence map falls back to checking the text and never exempts the draft from verification',async t=>{
 const {calls,events}=await run(t,[{...plan,sourceGap:null},article,{issues:[{sentenceId:1,reason:'Unsupported.'}]},503],
  'auto',brief,{sourcePreflight:true});
 assert.deepEqual(JSON.parse(calls[1].messages[1].content).writingPlan.evidence,[{id:1,status:'unverified'},{id:2,status:'unverified'}]);
 assert.ok(events.some(e=>e.phase==='grounding'));
 assert.equal(events.find(e=>e.phase==='grounded').removed,1);
});

test('draft citations recover exact typography from the numbered body without changing disputed numbers',async t=>{
 const original='The agency’s last  bus leaves at midnight.';
 const sources='[Source #1: Night service]\n'+original+' Fares start at $3.\n\n[Source #2: Unrelated]\nFares start at $8.';
 const citations=[
  {sourceNumber:1,quote:'Buses run until midnight.',sourceQuote:"The agency's last bus leaves at midnight."},
  {sourceNumber:1,quote:'Fares start at $3.',sourceQuote:'Fares start at $8.'}
 ];
 const {events}=await run(t,[{...plan,sourceGap:null},{...article,citations},{issues:[]},{checks}],'auto',{...brief,sources},{sourcePreflight:true});
 const saved=JSON.parse(events.find(e=>e.phase==='grounding').verification.draft);
 assert.equal(saved.body,article.body);
 assert.deepEqual(saved.citations,[{...citations[0],sourceQuote:original},citations[1]]);
});

test('planning returns each actionable source gap with a distinct, editable query',async t=>{
 const first={topic:'Start date',reason:'No effective date.',query:'Night buses opening date'};
 const second={topic:'Prices',reason:'No fare schedule.',query:'City bus fare schedule'};
 const sourceGaps=[first,{}, {...first,query:'NIGHT   BUSES opening date'},second];
 const {calls,data}=await run(t,[{...plan,sourceGaps}],'auto',brief,{sourcePreflight:true});
 assert.equal(calls.length,1);
 assert.match(calls[0].messages[0].content,/sourceGaps/);
 assert.deepEqual(data.sourceGaps,[first,second]);
 assert.deepEqual(data.sourceGap,first);
});

test('a focused source check can clear just one question or all outstanding questions',async t=>{
 const sources=brief.sources+' '+('Night buses schedule. '.repeat(700));
 const a={reason:'Start date',query:'Night buses opening date'},b={reason:'No price',query:'Bus fare schedule'};
 const first={...plan,sourceGaps:[a,b]};
 const partial=await run(t,[first,{sourceGaps:[b]}],'auto',{...brief,sources},{sourcePreflight:true});
 assert.deepEqual(JSON.parse(partial.calls[1].messages[1].content).recheck,[a,b]);
 assert.deepEqual(partial.data.sourceGap,b);
 assert.equal(partial.data.sourceGaps,undefined);
 const resolved=await run(t,[first,{sourceGaps:[]},article,{issues:[]},{checks}],'auto',{...brief,sources},{sourcePreflight:true});
 assert.equal(resolved.calls.length,5);
 assert.equal(resolved.events.find(event=>event.phase==='sourceChecked').available,true);
});

test('a legacy saved draft can be cleaned without running the planner or generating more text',async t=>{
 const issue={sentenceId:3,reason:'The fare amount is not documented.'};
 const draft=JSON.stringify(article);
 const {calls,events,data}=await run(t,[{issues:[issue]},{checks}],'auto',brief,{sourcePreflight:false,resumeVerification:{draft,plan}});
 assert.equal(calls.length,2);
 assert.ok(!events.some(e=>['planning','drafting'].includes(e.phase)));
 assert.equal(JSON.parse(data.choices[0].message.content).body,'Buses run until midnight.');
});

test('an empty source selection never authorizes a deletion or a new factual article',async t=>{
 const {calls,events}=await run(t,[],'auto',{...brief,sources:''},{sourcePreflight:false,resumeVerification:{draft:JSON.stringify(article)}});
 assert.equal(calls.length,0);
 assert.equal(events.find(e=>e.phase==='groundingIssue').issue.kind,'noSources');
 const result=await run(t,[{...plan,intent:'article',sourceGaps:[]}],'auto',{...brief,sources:''},{sourcePreflight:true});
 assert.equal(result.calls.length,1);
 assert.ok(!result.data);
});

test('a manual Check uses the edited claims to select sources and keeps evidence on timeout retry',async t=>{
 const sources='[Source #1: Buses]\n'+('Night buses run less often. '.repeat(1400))+
  '\n\n[Source #2: Ferry]\nThe harbor ferry reopens in August.';
 const draft=JSON.stringify({...article,body:'The harbor ferry reopens in August.'});
 const {calls,data}=await run(t,[504,{issues:[]}],'auto',{...brief,sources},{sourcePreflight:false,resumeVerification:{draft}});
 assert.equal(calls.length,2);
 const evidence=calls.map(c=>JSON.parse(c.messages[1].content).sources);
 assert.ok(evidence[0].length<=18_000);
 assert.match(evidence[0],/harbor ferry reopens/);
 assert.equal(evidence[1],evidence[0]);
 assert.equal(data.choices[0].message.content,draft);
});

test('titles and URLs alone are not evidence for removing sentences',async t=>{
 const sources='[Source #1: Timetable]\nhttps://example.org/\n\n[Source #2: Fares]\n';
 const {calls,events}=await run(t,[],'auto',{...brief,sources},{sourcePreflight:false,resumeVerification:{draft:JSON.stringify(article)}});
 assert.equal(calls.length,0);
 assert.equal(events.find(e=>e.phase==='groundingIssue').issue.kind,'noSources');
});

const followPlan={reviseToPlan:true};
const fullCoverage={checks:[{id:1,status:'covered',sentenceId:1},{id:2,status:'covered',sentenceId:2}]};
const editBrief={...brief,task:'Shorten only the selected passage.',targetText:'Buses run until midnight. Tickets cost $3 for adults and $1 for children.'};

test('a single passage revision follows the same plan, corrects drift and meets the word limit',async t=>{
 const original='Buses run until midnight each and every day. Fares start at $3.';
 const correction='Buses run until midnight. Adults pay $3, children $1.';
 const {calls,data,events}=await run(t,[plan,original,{checks:[fullCoverage.checks[0],checks[1]]},correction,fullCoverage],
  'annotation',editBrief,{...followPlan,maxPassageWords:10});
 assert.equal(calls.length,5);
 assert.match(calls[1].messages[0].content,/writingPlan.requirements/);
 const sent=i=>JSON.parse(calls[i].messages[1].content);
 assert.deepEqual(sent(3).writingPlan,sent(1).writingPlan);
 assert.equal(sent(3).targetText,editBrief.targetText);
 assert.equal(sent(3).revision.previousDraft,original);
 assert.equal(sent(3).revision.maximumWords,10);
 assert.equal(sent(3).revision.gaps[0].requirement,plan.requirements[1]);
 assert.deepEqual(sent(4).requirements,sent(2).requirements);
 assert.equal(events.filter(event=>event.phase==='revising').length,1);
 assert.equal(data.choices[0].message.content,correction);
 assert.deepEqual(data.briefReview.items.map(item=>item.status),['covered','covered']);
 assert.equal(data.briefReview.items[1].quote,'Adults pay $3, children $1.');
});

test('a length violation alone triggers one correction even when the model marked everything covered',async t=>{
 const corrected='Buses run until midnight. Adults pay $3, children $1.';
 const {calls,data}=await run(t,[plan,editBrief.targetText,fullCoverage,corrected,fullCoverage],
  'annotation',editBrief,{...followPlan,maxPassageWords:10});
 assert.equal(calls.length,5);
 assert.equal(data.choices[0].message.content,corrected);
});

test('complete and evidence-limited reviews do not trigger revisions',async t=>{
 for(const verdict of [fullCoverage,{checks:[fullCoverage.checks[0],{...checks[1],status:'insufficient'}]}]){
  const {calls}=await run(t,[plan,article.body,verdict],'annotation',editBrief,followPlan);
  assert.equal(calls.length,3);
 }
});

test('a revision cannot trade away a covered item or inflate a failed review',async t=>{
 const first={checks:[fullCoverage.checks[0],{id:2,status:'missing',note:'Give fares.'}]};
 for(const next of [{checks:[{id:1,status:'missing',note:'Give schedule.'},fullCoverage.checks[1]]},504,{checks:[]}]){
  const {calls,data}=await run(t,[plan,article.body,first,editBrief.targetText,next],'annotation',editBrief,followPlan);
  assert.equal(calls.length,5);
  assert.equal(data.choices[0].message.content,article.body);
  assert.deepEqual(data.briefReview.items.map(item=>item.status),['covered','missing']);
 }
});

test('a revised article must pass a fresh source audit before its coverage is compared',async t=>{
 const revision={...article,body:'Buses run until midnight. Adults pay $3 and children pay $1.'};
 const responses=[plan,article,{issues:[]},{checks},revision];
 const options={...followPlan,sourcePreflight:false};
 const {calls,data}=await run(t,[...responses,{issues:[]},{checks:[{id:1,status:'covered',sentenceId:2},{id:2,status:'covered',sentenceId:3}]}],'auto',brief,options);
 assert.equal(calls.length,7);
 assert.match(calls[5].messages[1].content,/children pay/);
 assert.doesNotMatch(calls[6].messages[1].content,/PRIVATE_SOURCE_BODY/);
 assert.equal(JSON.parse(data.choices[0].message.content).body,revision.body);
 const failed=await run(t,[...responses,401],'auto',brief,options);
 assert.deepEqual(failed.data.choices,choices(article));
 assert.equal(failed.data.briefReview.items[1].status,'partial');
 assert.doesNotMatch(JSON.stringify(failed.events),/children pay/);
});

test('meeting the word limit cannot compensate for losing a covered qualification',async t=>{
 const shorter='Buses run until midnight. Fares vary.';
 const weaker={checks:[fullCoverage.checks[0],{id:2,status:'partial',sentenceId:2,note:'Keep both fares.'}]};
 const {data}=await run(t,[plan,editBrief.targetText,fullCoverage,shorter,weaker],
  'annotation',editBrief,{...followPlan,maxPassageWords:10});
 assert.equal(data.choices[0].message.content,editBrief.targetText);
});

const replacement={...editBrief,task:'Replace the passage with an evaluation of a new model.',brief:'Write about schedules.',sources:'[Source #1: Transit]\nBuses run until midnight.'};
const evaluationPlan={intent:'article',needsSourceCheck:true,summary:'Evaluate the model.',requirements:['Evaluate the model using performance results.'],evidence:[{id:1,status:'missing'}]};
const modelGap={reason:'The selected sources contain no performance evidence.',query:'model performance results'};
const checkedEdit={...followPlan,sourcePreflight:true};

test('a passage plans against selected sources and returns the Add source request before drafting',async t=>{
 const {data,events,calls}=await run(t,[{...evaluationPlan,sourceGaps:[modelGap]}],'annotation',replacement,checkedEdit);
 assert.equal(calls.length,1);
 const input=JSON.parse(calls[0].messages[1].content);
 assert.equal(input.sources,replacement.sources);
 assert.equal(input.passage,replacement.targetText);
 assert.equal(input.task,replacement.task);
 assert.equal(input.brief,undefined);
 assert.equal(events.find(e=>e.phase==='planning').withSources,true);
 assert.deepEqual(events.map(e=>e.phase),['waiting','planning','plan','done']);
 assert.deepEqual(data.sourceGap,modelGap);
 assert.equal(data.choices,undefined);
 assert.equal(data.briefReview.stage,'planned');
});

test('an empty gap list cannot override a missing evidence row or empty source material',async t=>{
 for(const sources of ['',replacement.sources]){
  const {calls,data,events}=await run(t,[{...evaluationPlan,sourceGaps:[]},{sourceGaps:[],evidence:[{id:1,status:'missing'}]}],
   'annotation',{...replacement,sources},checkedEdit);
  assert.equal(calls.length,2);
  assert.equal(data.needsPassageSources,true);
  assert.ok(!events.some(e=>e.phase==='drafting'));
 }
});

test('a passage with supporting evidence resumes as plain replacement text and leaves the full brief out',async t=>{
 const evidence='The model processes a batch in two seconds.';
 const planned={...evaluationPlan,sourceGaps:[],evidence:[{id:1,status:'supported',sourceNumber:2,sourceQuote:evidence}]};
 const request={...replacement,sources:replacement.sources+'\n\n[Source #2: Results]\n'+evidence};
 const {calls,data,events}=await run(t,[planned,evidence,{checks:[fullCoverage.checks[0]]}],'annotation',request,checkedEdit);
 assert.equal(calls.length,3);
 assert.equal(JSON.parse(calls[1].messages[1].content).writingPlan.evidence[0].sourceQuote,evidence);
 assert.equal(JSON.parse(calls[1].messages[1].content).brief,undefined);
 assert.equal(data.choices[0].message.content,evidence);
 assert.ok(events.some(e=>e.phase==='sourceChecked'&&e.available));
 assert.ok(!events.some(e=>e.phase==='grounding'));
});

test('routine shortening can proceed without new sources, while late evidence failures never become edits',async t=>{
 const sourceFree={...plan,needsSourceCheck:false,sourceGaps:[],evidence:[{id:1,status:'style'},{id:2,status:'style'}]};
 const plain=await run(t,[sourceFree,article.body,fullCoverage],'annotation',{...editBrief,sources:''},checkedEdit);
 assert.equal(plain.data.choices[0].message.content,article.body);
 const late=await run(t,[sourceFree,article.body,{checks:[fullCoverage.checks[0],{...checks[1],status:'insufficient'}]}],'annotation',replacement,checkedEdit);
 assert.equal(late.data.needsPassageSources,true);
 assert.equal(late.data.choices,undefined);
});

test('a broad source library cannot clear a passage gap with an unsupported second verdict',async t=>{
 const request={...replacement,sources:replacement.sources+' Unrelated public notices.'.repeat(800)};
 const {calls,data}=await run(t,[{...evaluationPlan,sourceGaps:[modelGap]},{sourceGaps:[],evidence:[]}],
  'annotation',request,checkedEdit);
 assert.equal(calls.length,2);
 assert.deepEqual(data.sourceGap,modelGap);
 assert.equal(JSON.parse(calls[1].messages[1].content).request,request.task);
 assert.equal(data.choices,undefined);
});

test('a failed source check does not generate a placeholder or claim that evidence is absent',async t=>{
 const {events}=await run(t,[401],'annotation',replacement,checkedEdit);
 assert.equal(events.at(-1).phase,'error');
 assert.ok(events.some(e=>e.phase==='sourceChecked'&&!e.available));
 assert.ok(!events.some(e=>e.phase==='drafting'));
});
