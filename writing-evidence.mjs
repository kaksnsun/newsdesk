const commonWords=new Set('a an and are as at be been by can could do does for from has have how in is it its of on or said should that the their them these they this to was were what when where which who why will with would article draft report write verify evidence whether'.split(' '));

function terms(text){
 return new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(word=>!commonWords.has(word)));
}

function sourceBlocks(sources){
 return sources.split(/(?=^\[Source #\d+: [^\r\n]*\]\r?$)/m);
}

const sourceHeader=/^\[Source #(\d+): [^\r\n]*\]\r?\n(?:https?:\/\/[^\r\n]*(?:\r?\n|$))?/;

// Only use passages the planner actually saw. Recover the original spelling
// for citations even if the model changed curly quotes or line wrapping.
const comparable=text=>text.replace(/[“”]/g,'"').replace(/[‘’]/g,"'").replace(/\s+/g,' ');
function originalQuote(body,quote){
 if(body.includes(quote))return quote;
 const normalized=comparable(quote);
 const index=comparable(body).indexOf(normalized);
 if(index<0)return;
 let offset=0,start;
 for(const match of body.matchAll(/\s+|\S/g)){
  if(offset===index)start=match.index;
  if(++offset===index+normalized.length)return body.slice(start,match.index+match[0].length);
 }
}

// Headers and links identify a source but contain no reportable evidence.
export function hasSourceText(sources){
 return sourceBlocks(sources).some(block=>block.replace(sourceHeader,'').trim().length>0);
}

function sourcePassages(excerpts){
 const passages=[];
 for(const source of sourceBlocks(excerpts)){
  const header=source.match(sourceHeader);
  if(header)passages.push({number:Number(header[1]),body:source.slice(header[0].length)});
 }
 return passages;
}

function locateQuote(passages,number,quote){
 if(!Number.isSafeInteger(number)||number<=0||typeof quote!=='string'||!quote.trim())return;
 for(const passage of passages){
  if(passage.number!==number)continue;
  const exact=originalQuote(passage.body,quote.trim());
  if(exact)return exact;
 }
}

// A match confirms provenance only. The writer and fact checker still have
// to evaluate the statement against the passage in context.
export function matchPlanEvidence(requirements,rows,excerpts){
 const passages=sourcePassages(excerpts);
 const entries=Array.isArray(rows)&&rows.length<=requirements.length?rows:[];
 return requirements.map((_,index)=>{
  const id=index+1;
  const matches=entries.filter(entry=>entry?.id===id);
  const {status,sourceNumber,sourceQuote}=matches.length===1?matches[0]:{};
  if(['missing','opinion','style'].includes(status))return {id,status};
  if(['supported','partial'].includes(status)&&typeof sourceQuote==='string'&&sourceQuote.trim().length>=8&&sourceQuote.length<=180){
   const exact=locateQuote(passages,sourceNumber,sourceQuote);
   if(exact&&exact.length<=240)return {id,status,sourceNumber,sourceQuote:exact};
  }
  return {id,status:'unverified'};
 });
}

// The editor and verification pass both locate citations by exact substring.
// Only restore typography from the same source, never rewrite prose or numbers.
export function restoreCitationQuotes(citations,excerpts){
 const passages=sourcePassages(excerpts);
 return citations.map(citation=>{
  if(typeof citation?.sourceQuote!=='string'||citation.sourceQuote.length>1000)return citation;
  const exact=locateQuote(passages,citation.sourceNumber,citation.sourceQuote);
  return exact?{...citation,sourceQuote:exact}:citation;
 });
}

export function selectCitationEvidence(sources,article,limit){
 if(!Array.isArray(article.citations))return '';
 const blocks=new Map();
 for(const source of sourceBlocks(sources)){
  const number=source.match(/^\[Source #(\d+):/)?.[1];
  if(number)blocks.set(number,source);
 }
 const snippets=new Set();
 let size=0;
 for(const {sourceNumber,sourceQuote,quote} of article.citations.slice(0,100).filter(citation=>citation&&typeof citation==='object')){
  if(typeof quote!=='string'||!quote.trim()||!article.body.includes(quote)||typeof sourceQuote!=='string'||!sourceQuote.trim())continue;
  const block=blocks.get(String(sourceNumber));
  if(!block)continue;
  const headerEnd=block.indexOf('\n')+1;
  const excerpt=block.indexOf(sourceQuote,headerEnd);
  if(excerpt<0)continue;
  const start=Math.max(headerEnd,excerpt-120),end=Math.min(block.length,excerpt+sourceQuote.length+120);
  const text=block.slice(0,headerEnd)+block.slice(start,end);
  if(snippets.has(text)||size+text.length+2>limit)continue;
  snippets.add(text);
  size+=text.length+2;
 }
 return [...snippets].join('\n\n');
}

export function selectWritingEvidence(sources,requests,limit,anchors=[]){
 if(sources.length<=limit)return sources;
 const chunks=[];
 for(const block of sourceBlocks(sources)){
  const match=block.match(sourceHeader);
  const header=match?.[0]||'';
  const number=Number(match?.[1]);
  const body=block.slice(header.length);
  const words=[...body.matchAll(/\S+/g)];
  for(let i=0;i<words.length;i+=120){
   const end=words[i+170]?.index??body.length;
   const excerpt=body.slice(words[i].index,end).trim();
   chunks.push({number,header,excerpt,text:header+excerpt,terms:terms(excerpt),heading:terms(header)});
   if(end===body.length)break;
  }
 }
 const frequency=new Map();
 for(const chunk of chunks){
  for(const word of chunk.terms)frequency.set(word,(frequency.get(word)||0)+1);
 }
 const ranked=requests.filter(Boolean).map(request=>{
  const search=terms(request);
  return chunks.map(chunk=>({chunk,score:[...search].reduce((score,word)=>{
   const weight=Math.log1p(chunks.length/(1+(frequency.get(word)||0)));
   return score+weight*(Number(chunk.terms.has(word))+0.35*Number(chunk.heading.has(word)));
  },0)})).sort((a,b)=>b.score-a.score);
 });
 const selected=new Set();
 let size=0;
 // Changing the ranking queries after planning must not remove the very
 // passages the plan relies on. Reserve at most one chunk per requirement.
 for(const {sourceNumber,sourceQuote} of anchors){
  if(!sourceQuote)continue;
  const chunk=chunks.find(entry=>entry.number===sourceNumber&&entry.excerpt.includes(sourceQuote));
  if(!chunk||selected.has(chunk))continue;
  const budget=Math.floor(limit/anchors.length)-2;
  if(chunk.text.length>budget){
   const offset=chunk.excerpt.indexOf(sourceQuote);
   const context=chunk.excerpt.slice(Math.max(0,offset-120),offset+sourceQuote.length+120);
   const text=chunk.header.length+context.length<=budget?chunk.header+context:
    `[Source #${sourceNumber}: Excerpt]\n${context}`;
   if(text.length>budget)continue;
   selected.add({text});
   size+=text.length+2;
  }else{
   selected.add(chunk);
   size+=chunk.text.length+2;
  }
 }
 // Give each requirement a turn before taking a second excerpt for any one of them.
 for(let rank=0;rank<chunks.length;rank++){
  let relevant=false;
  for(const list of ranked){
   const match=list[rank];
   if(!match?.score)continue;
   relevant=true;
   if(selected.has(match.chunk)||size+match.chunk.text.length+2>limit)continue;
   selected.add(match.chunk);
   size+=match.chunk.text.length+2;
  }
  if(!relevant||size>=limit-200)break;
 }
 if(!selected.size){
  for(const chunk of chunks){
   if(size+chunk.text.length+2>limit)break;
   selected.add(chunk);
   size+=chunk.text.length+2;
  }
 }
 return [...selected].map(chunk=>chunk.text).join('\n\n');
}
