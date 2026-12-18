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

async function run(t, replies, writingTask='auto',request=brief) {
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
    const failed=reply===504||!reply;
    res.writeHead(failed?504:200,{'Content-Type':'application/json'});
    res.end(JSON.stringify(failed?{error:{message:'PRIVATE_PROVIDER_ERROR'}}:{choices:choices(reply)}));
  });
  provider.listen(0,'127.0.0.1');
  await once(provider,'listening');
  t.after(()=>{provider.closeAllConnections();provider.close();});
  const input={stream:true,model:'Qwen/Qwen4-35B-A3B',baseURL:`http://127.0.0.1:${provider.address().port}/v1`,messages:[messages[0],{role:'user',content:JSON.stringify(request)}]};
  if(writingTask)input.writingTask=writingTask;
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
