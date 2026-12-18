import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {approvedNewsSources,catalog,newsSources,newsResultSource,incompleteNewsText} from '../news-sources.mjs';
import {performResearch,searchQueries} from '../research.mjs';
import {extractWebsite} from '../website.mjs';

const ap=newsSources.get('AP');
const story={title:'The central bank holds interest rates steady',content:'The central bank announced that it would keep interest rates unchanged this month.'};
const es='Los vecinos de la ciudad se reunieron en la plaza central para conocer los resultados de las elecciones.';
const url='https://apnews.com/article/story';

test('the planner can only select reviewed English sites with public text and article paths',()=>{
 assert.ok(newsSources.size>0);
 assert.equal(newsSources.size,catalog.news.length);
 assert.deepEqual(approvedNewsSources([ap,{...ap,language:'fr'},{...ap,language:undefined},
  {...ap,access:'unknown'},{...ap,articlePath:''},{...ap,site:'apnews.com/es'},
  {...ap,site:'apnews.com site:other.org'}]),[ap]);
 for(const name of ['Bloomberg','The Wall Street Journal','Financial Times','Nikkei Asia','The New York Times','The Verge','IMF']){
  assert.equal(newsSources.has(name),false);
 }
});

test('each targeted edition has two distinct reviewed article URLs on its own site',()=>{
 const record=readFileSync(new URL('../docs/ENGLISH-NEWS-SOURCES.md',import.meta.url),'utf8');
 for(const source of newsSources.values()){
  const line=record.split('\n').find(row=>row.includes('| '+source.name+' |'));
  const links=new Set(line?.match(/https:\/\/[^)\s]+/g));
  assert.ok(links.size>=2,source.name);
  for(const link of links)assert.equal(newsResultSource(story,link,source),source.name);
 }
});

test('a translated snippet, an English label or a similar hostname cannot qualify a foreign item',()=>{
 assert.equal(newsResultSource(story,url,ap),'AP');
 for(const link of [url+'?lang=fr',url+'?locale=es-MX','https://apnews.com.es/article/1',
  'https://apnews.com.evil.example/article/1','https://apnews.com/es/article/1',
  'https://www.bbc.com/news/articles/a','https://apnews.com/hub/world-news']){
  assert.equal(newsResultSource(story,link,ap),false,link);
 }
 for(const row of [{...story,title:es},{...story,language:'es'},{...story,content:es,language:'en'},
  {...story,lang:'fr'},{title:'2026'},{title:'東京の今日の最新の情報です'},{}]){
  assert.equal(newsResultSource(row,url,ap),false);
 }
 assert.equal(newsResultSource(story,'https://www.bbc.co.uk/news/articles/a',newsSources.get('BBC News')),'BBC News');
 assert.equal(newsResultSource(story,'https://www.bbc.com/news/topics/cat'),false);
 assert.equal(newsResultSource({title:es},'https://example.org/world'),null);
});

test('a substantial English snippet can corroborate an English headline the heavy dictionary mislabels',()=>{
 for(const title of ['AI agents are running into a busywork problem',
   'House of Lords to be scrapped in Burnham’s 10-year plan as Palace seeks assurances on details']){
  assert.equal(newsResultSource({...story,title},url,ap),'AP');
 }
});

test('an accessible English article needs more than a teaser or subscription message',()=>{
 const body=(story.content+' ').repeat(12).trim();
 const html=(meta,text=body)=>'<html lang="en"><head><script type="application/ld+json">'+
  JSON.stringify({'@type':'NewsArticle',articleBody:text,...meta})+'</script></head><body></body></html>';
 const read=(meta,text)=>extractWebsite(html(meta,text),url,{research:true});
 assert.equal(read({isAccessibleForFree:true,wordCount:170}).text,body);
 for(const meta of [{isAccessibleForFree:false},{isAccessibleForFree:'False'},{isPaywalled:true},{wordCount:700}]){
  assert.throws(()=>read(meta),{code:'access_blocked'});
 }
 assert.throws(()=>read({},body+' Subscribe to continue reading'),{code:'access_blocked'});
 assert.throws(()=>read({},story.content),{code:'access_blocked'});
 const straits='https://www.straitstimes.com/world/example-story';
 assert.throws(()=>extractWebsite(html({}),straits,{research:true}),{code:'access_blocked'});
 assert.equal(extractWebsite(html({isAccessibleForFree:true}),straits,{research:true}).text,body);
 assert.equal(incompleteNewsText('https://other.example/a',story.content),false);
});

test('ordinary searches also check publisher URLs, including wrapped links, without changing other sites',async()=>{
 const rows=[{...story,url:'https://www.bing.com/news/apiclick.aspx?url='+encodeURIComponent(url)},
  {...story,url:url+'?utm_source=duplicate'}, {...story,url:url+'-es',language:'es'},
  {title:es,language:'es',url:'https://other.example/report'}];
 const data=await searchQueries('http://search.local',['markets'],{fetcher:async()=>Response.json({results:rows})});
 assert.deepEqual(data.results.map(r=>[r.url,r.newsSource,r.sourceLanguage]),[[url,'AP','en'],['https://other.example/report',undefined,'es']]);
});

test('the three specialist slots share the existing search queue and use only configured domains and providers',async()=>{
 const requests=[],ranked=[],seenTopics=[];
 const sites=['AP','BBC News','WHO'].map(name=>newsSources.get(name).site);
 const input={query:'Quel avenir pour les marchés ?',mode:'replace',searchURL:'http://search.local',baseURL:'http://model.local/v1',model:'local',
  engineGroups:{default:['bing','reuters'],topic:[...newsSources.keys(),'pubmed'],standby:['google'],newsEngines:['bing news','yahoo news']}};
 const fetcher=async(address,options)=>{
  if(String(address).includes('/chat/completions')){
   const prompt=JSON.parse(JSON.parse(options.body).messages[1].content);
   let answer;
   if(prompt.candidates){
    ranked.push(...prompt.candidates);
    answer={items:prompt.candidates.map(c=>({id:c.id,score:80,recommended:true}))};
   }else{
    seenTopics.push(...prompt.availableTopicEngines);
    answer={queries:['marchés'],language:'fr',topicEngines:['ap','AP','unknown.org','BBC News','WHO','pubmed'],newsQuery:'markets site:bad.example'};
   }
   return Response.json({choices:[{message:{content:JSON.stringify(answer)}}]});
  }
  const params=new URL(address).searchParams;
  requests.push(Object.fromEntries(params));
  const site=params.get('q').split(' site:')[1];
  const destination=[url,'https://www.bbc.com/news/articles/id','https://www.who.int/news/item/press-release'][sites.indexOf(site)];
  return Response.json({results:site?[{...story,url:destination},{...story,url:destination+'-es',lang:'es'},{...story,url:'https://bad.example/other'}]
   :[{...story,url:'https://example.org/a'},{...story,url:'https://other.net/b'}]});
 };
 const data=await performResearch(input,{endpoint:(base,path)=>new URL(path,base+'/'),fetcher});
 assert.deepEqual(data.modelIssues,[]);
 assert.deepEqual(seenTopics,input.engineGroups.topic);
 assert.deepEqual(requests.map(r=>r.q),['marchés',...sites.map(site=>'markets site:'+site)]);
 assert.equal(requests[0].engines,'bing,reuters');
 assert.equal(requests[0].language,'fr');
 assert.ok(requests.slice(1).every(r=>r.language==='en-US'&&r.engines==='bing news,yahoo news'));
 assert.deepEqual(data.routes[0].siteQueries,requests.slice(1).map(r=>r.q));
 assert.equal(ranked.length,5);
 assert.deepEqual(data.results.filter(r=>r.newsSource).map(r=>r.newsSource),['AP','BBC News','WHO']);
});
