import {readFileSync} from 'node:fs';
import {detectAll} from 'tinyld';
import {detectAll as detectHeavy} from 'tinyld/heavy';
import {isChineseText} from './public/research-filter.js';
import {researchOriginalURL} from './public/research-model.js';

export const catalog=JSON.parse(readFileSync(new URL('./search-engines.json',import.meta.url),'utf8'));
const english=code=>typeof code==='string' && /^(?:en(?:[-_][a-z0-9]+)*|eng|english)$/i.test(code.trim());
const foreignPath=/^\/(?:es|espanol|español|espanola|spanish|fr|francais|de|it|ja|jp|ar|ru|pt|br|ko|kr|zh|cn|chinese|tr|hi|fa|ukrainian|mundo|noticias)(?:[-_][a-z]+)?(?:\/|$)/i;

// Only pre-checked public English editions (docs/ENGLISH-NEWS-SOURCES.md).
// The model can select names from this list but cannot add domains.
export function approvedNewsSources(entries){
 return entries.filter(entry=>{
  if(entry?.language!=='en'||entry.access!=='public-text'||!entry.name?.trim()||!entry.articlePath?.startsWith('^/'))return false;
  try{new RegExp(entry.articlePath);}catch{return false;}
  return [entry.site,...(entry.also||[])].every(site=>typeof site==='string'&&
   /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[a-z0-9-]+)*$/.test(site)&&!foreignPath.test(new URL('https://'+site).pathname));
 });
}
export const newsSources=new Map(approvedNewsSources(catalog.news).map(source=>[source.name,source]));
const editions=new Map();
for(const source of newsSources.values()){
 for(const site of [source.site,...(source.also||[])]){
  const {hostname,pathname}=new URL('https://'+site);
  if(!editions.has(hostname))editions.set(hostname,{source,paths:[],article:new RegExp(source.articlePath,'i')});
  editions.get(hostname).paths.push(pathname);
 }
}

function edition(value){
 const original=researchOriginalURL(value);
 if(!original)return;
 const url=new URL(original);
 const host=url.hostname.replace(/^www\./,'').replace(/\.$/,'');
 const match=editions.get(host);
 if(!match)return;
 const path=url.pathname.toLowerCase();
 // Leave unrelated sections such as WHO health reference pages alone.
 if(!foreignPath.test(path)&&!match.paths.some(prefix=>prefix==='/'||path===prefix||path.startsWith(prefix+'/')))return;
 const allowed=!foreignPath.test(path)&&match.article.test(path)
  && !['language','lang','locale','hl'].some(k=>url.searchParams.has(k)&&!english(url.searchParams.get(k)));
 return {source:match.source,allowed};
}
function nonEnglishMetadata(item){
 return [item.language,item.lang,item.sourceLanguage].some(code=>code&&!english(code));
}
function inEnglish(value,corroborated=false){
 const text=value.slice(0,12000).replace(/<[^<>]*>|https?:\/\/\S+|&(?:#?\w+);/giu,' ')
  .replace(/\bEl Ni[ñn]o\b|\bLa Ni[ñn]a\b/giu,' ').replace(/\s+/g,' ').trim();
 const latin=text.match(/[a-z]/gi)?.length||0;
 if((text.match(/[a-z]+/gi)||[]).length<3||latin<(text.match(/\p{L}/gu)?.length||0)*0.75||isChineseText(text))return false;
 if(detectHeavy(text)[0]?.lang==='en')return true;
 // The heavy dictionary sometimes misclassifies English headlines containing
 // foreign names. Require independent English evidence for a second opinion.
 if(!corroborated)return false;
 const second=detectAll(text)[0];
 return second?.lang==='en'&&second.accuracy>=0.8;
}

// Verified name, null for an unrelated site, or false for a rejected result.
export function newsResultSource(row,url,requested){
 const match=edition(url);
 if(requested&&match?.source!==requested)return false;
 if(!match)return null;
 if(!match.allowed||nonEnglishMetadata(row))return false;
 const title=String(row.title||''),snippet=String(row.content||row.snippet||'');
 const substantial=snippet.trim().length>=60;
 if(substantial&&!inEnglish(snippet))return false;
 if(!inEnglish(title+' '+snippet,substantial))return false;
 // A translated snippet is insufficient evidence for a foreign headline.
 if(title.trim().split(/\s+/).length>=3&&!inEnglish(title)&&detectAll(title)[0]?.lang!=='en')return false;
 return match.source.name;
}

export function isExcludedNewsPage(requestURL,page){
 const from=edition(requestURL),to=edition(page.url||page.pageURL||requestURL);
 if(!from&&!to)return false;
 if(!to?.allowed||(from&&(!from.allowed||from.source!==to.source))||nonEnglishMetadata(page))return true;
 const text=page.text||page.pageText;
 // Redirects and HTTP headers can be checked before a body is available.
 return !!text?.trim()&&!inEnglish(text,english(page.language));
}

const subscriptionNotice=/\b(?:subscribe|sign in|log in|register|become a member) (?:now )?to (?:continue (?:reading|with)|(?:read|unlock|access) (?:this|the (?:full|rest)))|\b(?:this (?:article|story) is (?:only )?(?:available|exclusive) (?:to|for) subscribers|you.ve reached your (?:free |monthly )?(?:article |reading )?limit|unlock this article)\b/i;

// Check the publisher's access flags before using embedded article data.
// Treat a word count as a lower bound with tolerance for formatting differences.
export function restrictedNewsHTML(url,html){
 const match=edition(url);
 if(!match)return false;
 if(/["']isAccessibleForFree["']\s*:\s*["']?false|["']isPaywalled["']\s*:\s*["']?true/i.test(html))return true;
 return !!match.source.requireFreeMarker&&!/["']isAccessibleForFree["']\s*:\s*["']?true/i.test(html);
}
export function incompleteNewsText(url,text,html=''){
 if(!edition(url))return false;
 const words=text.trim().split(/\s+/).length;
 const declared=Number(html.match(/"wordCount"\s*:\s*"?(\d+)/i)?.[1]||0);
 return words<100||words<declared*0.8||subscriptionNotice.test(text.replace(/\s+/g,' '))||/(?:\.\.\.|…)\s*$/.test(text);
}
