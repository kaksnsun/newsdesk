import {runWritingTask} from './writing-review.mjs';

// Forward streaming progress without exposing reasoning text or credentials.
export async function generate(input, res, endpoint) {
 const controller=new AbortController();
 // Drafting time must not consume the budget for checking the finished draft.
 let timer;
 function startDeadline(){
  clearTimeout(timer);
  timer=setTimeout(()=>controller.abort(new Error('Model exceeded the 15 minute generation limit')),900_000);
 }
 startDeadline();
 const disconnect=()=>{if(!res.writableEnded)controller.abort()};res.on('close',disconnect);
 let verifying=false;
 const send=data=>{
  if(data.phase==='grounding'&&!verifying){
   verifying=true;
   startDeadline();
  }
  if(!res.destroyed)res.write(JSON.stringify(data)+'\n');
 };
 res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-cache'});
 send({phase:'waiting'});
 try {
  const data=await runWritingTask(input,endpoint,controller.signal,send,
   (messages,options)=>streamDraft(input,messages,endpoint,controller.signal,options?.silent?()=>{}:send,options));
  send({phase:'done',data});
 }catch(error){
  const message=controller.signal.aborted?'Generation stopped or exceeded the 15 minute limit.':error.message;
  send({phase:'error',error:(input.apiKey?message.replaceAll(input.apiKey,'[redacted]'):message).slice(0,500)});
 }
 finally{clearTimeout(timer);res.off('close',disconnect);res.end()}
}

async function streamDraft(input,messages,endpoint,signal,send,{previewArticle=false}={}){
  const url=endpoint(input.baseURL,'chat/completions');
  const headers={'Content-Type':'application/json',...(input.apiKey?{Authorization:`Bearer ${input.apiKey}`}:{})};
  const post=extra=>fetch(url,{method:'POST',headers,signal,body:JSON.stringify({
   model:input.model,messages,stream:true,temperature:0.3,...extra
  })});
  const json=input.writingTask==='auto';
  const direct=previewArticle&&/qwen[34](?:[.\-_]|$)/i.test(input.model)&&!/thinking|qwq/i.test(input.model);
  const format=json?{response_format:{type:'json_object'}}:{};
  let upstream=await post(direct?{...format,enable_thinking:false,chat_template_kwargs:{enable_thinking:false}}:format);
  if(direct&&[400,405,422].includes(upstream.status)){
   await upstream.body?.cancel();
   signal.throwIfAborted();
   upstream=await post(format);
  }
  if(json&&[400,405,422].includes(upstream.status)){
   await upstream.body?.cancel();
   signal.throwIfAborted();
   upstream=await post({});
  }
  if(!upstream.ok){
   const data=await upstream.json().catch(()=>({}));
   const detail=typeof data.error==='string'?data.error:data.error?.message;
   throw Error(`HTTP ${upstream.status}${detail?' · '+detail:''}`);
  }
  if(!upstream.headers.get('content-type')?.includes('text/event-stream')){const data=await upstream.json();if(data.error)throw Error(data.error.message||String(data.error));if(data.choices?.[0]?.finish_reason==='length')throw Error('Model output limit reached. Increase the generation token limit in your model server, or request a shorter result. Thinking tokens may count toward this limit.');return data}
  let buffer='',content='',usage,finishReason,ended=false;const decoder=new TextDecoder();
  // Preview deltas are never a completed model response. Keep reasoning and
  // discussion messages out of the article preview, even across split tokens.
  let previewOffset=0,lastPreview=0,thinking=false;
  function flushPreview(force=false){
   if(!previewArticle||content.length===previewOffset)return;
   const now=Date.now();
   if(!force&&now-lastPreview<75)return;
   if(!previewOffset){
    const prefix=content.match(/^(?:\s*<think\b[^>]*>[\s\S]*?<\/think\s*>)*\s*(?:```(?:json)?\s*)?/i)[0];
    const jsonText=content.slice(prefix.length);
    if(!/^\{/.test(jsonText)||!/"kind"\s*:\s*"article"|"title"\s*:\s*"/.test(jsonText))return;
    previewOffset=prefix.length;
   }
   send({phase:'generating',characters:content.length,previewText:content.slice(previewOffset)});
   previewOffset=content.length;
   lastPreview=now;
  }
  function event(block){
   const raw=block.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
   if(!raw)return;
   if(raw==='[DONE]'){ended=true;return;}
   const data=JSON.parse(raw);
   if(data.error)throw Error(data.error.message||String(data.error));
   const choice=data.choices?.[0],delta=choice?.delta;
   if(data.usage)usage=data.usage;
   if(choice?.finish_reason){finishReason=choice.finish_reason;ended=true;}
   if(delta?.content){
    content+=delta.content;
    if(previewArticle)flushPreview();
    else send({phase:'generating',characters:content.length,text:delta.content});
   }else if(!thinking&&(delta?.reasoning_content||delta?.reasoning)){
    thinking=true;
    send({phase:'thinking'});
   }
  }
  for await(const chunk of upstream.body){buffer+=decoder.decode(chunk,{stream:true}).replace(/\r/g,'');let index;while((index=buffer.indexOf('\n\n'))>=0){event(buffer.slice(0,index));buffer=buffer.slice(index+2);if(ended)break;}if(ended)break;}
  if(!ended){buffer+=decoder.decode();if(buffer.trim())event(buffer);}if(!ended)throw Error('Model stream disconnected before completion. Please retry.');
  flushPreview(true);
  if(finishReason==='length')throw Error('Model output limit reached. Increase the generation token limit in your model server, or request a shorter result. Thinking tokens may count toward this limit.');
  return {choices:[{message:{content},finish_reason:finishReason}],usage};
}
