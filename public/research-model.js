// Candidate results and saved sources have independent lifetimes.
function httpURL(value){
 try{
  const url=new URL(value);
  if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password)return url;
 }catch{}
}
function hasFullHost(url){
 const host=url.hostname.replace(/\.$/,'');
 return host.includes('.')||host.startsWith('[');
}
// A bare redirect host sometimes carries the absolute publisher URL. Never
// guess the publisher from a title, hostname fragment or opaque redirect ID.
function originalURL(url,depth=0){
 const host=url.hostname.replace(/^www\./,'').toLowerCase();
 const searchRedirect=(host==='duckduckgo.com'&&/^\/l\/?$/.test(url.pathname))
  ||(host==='google.com'&&url.pathname==='/url')
  ||(host==='bing.com'&&url.pathname.toLowerCase()==='/news/apiclick.aspx');
 if(hasFullHost(url)&&!searchRedirect)return url;
 if(depth>=3)return;
 const targets=['url','target','redirect','redirect_url','dest','destination','u','q','uddg'].map(key=>url.searchParams.get(key));
 const path=url.pathname.slice(1);
 if(/^https?:\/\//i.test(path))targets.push(path+url.search);
 else if(/^https?%3a/i.test(path))try{targets.push(decodeURIComponent(path));}catch{}
 for(const target of targets){
  if(!target||!/^https?:\/\//i.test(target))continue;
  const parsed=httpURL(target);
  const publisher=parsed&&originalURL(parsed,depth+1);
  if(publisher)return publisher;
 }
}
export function researchOriginalURL(value){
 const url=httpURL(value);
 return (url&&originalURL(url)?.href)||'';
}
export function isHashRoute(hash){return /^#!?\//.test(hash);}
export function canonicalResearchURL(value){
 const parsed=httpURL(value);
 if(!parsed)return '';
 // Keep unresolved links as identities for history and manual imports only.
 const url=originalURL(parsed)||parsed;
 // These two public hosts serve the same TiinyVerse pages.
 if(url.hostname==='www.tiinyverse.com')url.hostname='tiinyverse.com';
 // Hash routes identify distinct pages. Ordinary document anchors do not.
 if(!isHashRoute(url.hash))url.hash='';
 for(const key of [...url.searchParams.keys()])if(/^utm_|^(fbclid|gclid)$/i.test(key))url.searchParams.delete(key);
 url.searchParams.sort();
 if(url.pathname!=='/')url.pathname=url.pathname.replace(/\/+$/,'');
 return url.href;
}
export function researchResultURL(item){
 return researchOriginalURL(item.resolvedURL)||researchOriginalURL(item.originalURL)||researchOriginalURL(item.url);
}
export function namedQuery(query){
 const term=query.trim().replace(/^"([^"]+)"$/,'$1');
 if(!/^(?:[A-Z][\p{L}\d.-]*)(?:\s+[A-Z][\p{L}\d.-]*){0,3}$/u.test(term))return '';
 if(!term.includes(' ')&&!/[a-z][A-Z]/.test(term))return '';
 return term;
}
function nameWords(value){
 return value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
}
// Match every name token in order. The gap allowance is shared by the
// entire name, so longer names cannot spread across a whole paragraph.
function containsName(words,terms,maxExtraWords){
 const span=terms.length+maxExtraWords;
 for(let start=0;start<=words.length-terms.length;start++){
  if(words[start]!==terms[0])continue;
  let matched=1;
  for(let i=start+1;i<words.length&&i<start+span&&matched<terms.length;i++){
   if(words[i]===terms[matched])matched++;
   else if(/^(?:and|or|vs|versus)$/u.test(words[i]))break;
  }
  if(matched===terms.length)return true;
 }
 return false;
}
export function mentionsName(item,name,{maxExtraWords=0}={}){
 const terms=nameWords(name);
 if(!terms.length)return false;
 // Keep titles, snippets and separate clauses independent. A hyphen or a
 // version number such as 3.5 can still occur within a product name.
 const boundary=/[\n\r,;:!?|/。！？、，；：…—–&]|\.(?!\d)/u;
 return [item.title,item.snippet].some(value=>String(value||'').split(boundary)
  .some(phrase=>containsName(nameWords(phrase),terms,maxExtraWords)));
}
export function recommendNamedResult(item,name){
 return Number.isFinite(item.score)&&item.score>=70&&(!!item.communityPost||mentionsName(item,name,{maxExtraWords:2}));
}

// Old rounds stored the former exact-match decision. Move the same objects
// so saved article checks and import details stay attached.
export function restoreNamedRecommendations(round){
 if(!Array.isArray(round?.results)||!Array.isArray(round.candidates)||!round.candidates.length||typeof round.query!=='string')return;
 const name=namedQuery(round.query);
 if(!name)return;
 const promoted=new Set(round.candidates.filter(item=>item&&recommendNamedResult(item,name)));
 if(!promoted.size)return;
 for(const item of promoted)item.recommended=true;
 round.candidates=round.candidates.filter(item=>!promoted.has(item));
 round.results.push(...promoted);
 round.results.sort((a,b)=>(b.score??-1)-(a.score??-1));
 round.count=round.results.length;
}

export function mergeResearchResults(previous,incoming,mode='more'){
 const map=new Map();
 for(const item of [...(mode==='more'?previous:[]),...incoming]){
  const url=canonicalResearchURL(item.url);
  if(!url)continue;
  const old=map.get(url);
  const originalURL=researchOriginalURL(item.originalURL)||researchOriginalURL(item.url)||old?.originalURL;
  map.set(url,{...old,...item,url,...(originalURL?{originalURL}:{}),id:old?.id||item.id||url});
 }
 return [...map.values()].sort((a,b)=>(b.score||0)-(a.score||0));
}
export function parseResearchJSON(text){const clean=String(text||'').replace(/<think>[\s\S]*?<\/think>/g,'').trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'');try{return JSON.parse(clean)}catch{throw Error('The model returned invalid research JSON. Retry the search.');}}

// Older drafts and providers return one sourceGap. An explicit empty list
// clears preflight, whereas a missing or broken verdict cannot clear a gap.
export function writingSourceGaps(result){
 const raw=result?.sourceGaps??result?.sourceGap;
 if(raw===null)return [];
 if(!raw)return;
 const entries=Array.isArray(raw)?raw:[raw];
 const gaps=[],seen=new Set();
 for(const entry of entries){
  if(typeof entry?.reason!=='string'||typeof entry.query!=='string')continue;
  const reason=entry.reason.trim(),query=entry.query.trim().replace(/\s+/g,' ');
  if(!reason||reason.length>600||!query||query.length>240||seen.has(query.toLowerCase()))continue;
  const topic=typeof entry.topic==='string'?entry.topic.trim().slice(0,90):'';
  gaps.push({reason,query,...(topic?{topic}:{})});
  seen.add(query.toLowerCase());
  if(gaps.length===12)break;
 }
 return gaps.length||!entries.length?gaps:undefined;
}
