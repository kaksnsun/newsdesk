import {words} from './locales/index.js';

export function passageWordCount(text){
 return text.split(/\s+/u).filter(word=>/[\p{L}\p{N}]/u.test(word)).length;
}

export function defaultWritingTitle(projectName,task){
 const key={summary:'materialSummary',outline:'outlineLabel'}[task];
 if(!key)return projectName;
 return projectName+' — '+words.en[key];
}
export const articleFields=['markdownMode','style','styleRules','reference','negativePrompt','brief','title','article'];
export function makeWriting(project, values={}, id=crypto.randomUUID()) {
 return {id,name:'',markdownMode:'off',style:'',styleRules:'',reference:'',negativePrompt:'',brief:'',title:'',article:'',started:'explore',action:'draft',selectedSourceIds:(project.sources||[]).map(s=>s.id),autoSelectSources:true,annotations:[],undo:[],redo:[],...values,outputLanguage:'en'};
}
export function migrateProject(project) {
 // Keep older library records compatible without changing saved article text.
 if(Object.hasOwn(project,'outputLanguage'))project.outputLanguage='en';
 project.sources ||= [];project.importedArticles ||= [];
 const imports=project.sources.filter(s=>s.kind==='article');
 for(const source of imports)if(!project.importedArticles.some(a=>a.id===source.id))project.importedArticles.push({...source});
 project.sources=project.sources.filter(s=>s.kind!=='article');
 let next=Math.max(0,...project.sources.map(s=>Number(s.number)||0));
 for(const source of project.sources){source.number ||= ++next;source.sourceKind ||= source.url||source.fileType==='website'?'link':source.fileType&&source.fileType!=='text'?'file':'paste';}
 project.nextSourceNumber=Math.max(project.nextSourceNumber||1,next+1);
 if(!Array.isArray(project.writings)||!project.writings.length){
  const legacy=Object.fromEntries(articleFields.filter(k=>project[k]!==undefined).map(k=>[k,project[k]]));
  project.writings=[makeWriting(project,{...legacy,markdownMode:legacy.markdownMode==='on'?'on':'off'})];
 }
 const localSourceIds=new Set([...project.sources,...(project.deletedSources||[])].map(source=>source.id));
 for(const writing of project.writings){
  writing.outputLanguage='en';
  if(writing.started==='generated'&&writing.article?.trim()&&!writing.title?.trim()){
   writing.title=defaultWritingTitle(project.name,writing.action);
  }
  writing.annotations ||= [];writing.undo ||= [];writing.redo ||= [];
  writing.selectedSourceIds=Array.isArray(writing.selectedSourceIds)?writing.selectedSourceIds.filter(id=>localSourceIds.has(id)):project.sources.map(source=>source.id);
  if(writing.action===undefined)writing.action='draft';}
 if(!project.writings.some(w=>!w.deletedAt))project.writings.push(makeWriting(project));
 if(!project.writings.some(w=>w.id===project.activeWritingId&&!w.deletedAt))project.activeWritingId=project.writings.find(w=>!w.deletedAt).id;
 return project;
}
export function selectedSources(project,writing){
 const ids=new Set(writing.selectedSourceIds||[]);
 return (project.sources||[]).filter(source=>ids.has(source.id));
}
export function sourcesForPrompt(project,writing){
 return selectedSources(project,writing).map(source=>
  `[Source #${source.number}: ${source.name}]\n${source.url?source.url+'\n':''}${source.text}`
 ).join('\n\n');
}
// Attach a citation only when its draft passage and its supplied source excerpt can both be located.
export function articleCitationRanges(text,citations,sources){
 const byId=new Map(sources.map(source=>[source.id,source]));
 const byNumber=new Map(sources.map(source=>[String(source.number),source]));
 const ranges=[];
 for(const citation of citations||[]){
  if(typeof citation?.quote!=='string'||!citation.quote.trim()||
     typeof citation.sourceQuote!=='string'||!citation.sourceQuote.trim())continue;
  const source=citation.sourceId?byId.get(citation.sourceId):byNumber.get(String(citation.sourceNumber));
  if(!source||typeof source.text!=='string'||!source.text.includes(citation.sourceQuote))continue;
  const start=text.indexOf(citation.quote);
  if(start<0||text.indexOf(citation.quote,start+1)>=0)continue;
  ranges.push({start,end:start+citation.quote.length,source,quote:citation.quote,sourceQuote:citation.sourceQuote});
 }
 return ranges;
}

export function locateAnnotation(text,annotation){
 if(text===annotation.snapshot&&text.slice(annotation.start,annotation.end)===annotation.quote)return {start:annotation.start,end:annotation.end};
 const matches=[];let index=text.indexOf(annotation.quote);if(!annotation.quote)return null;
 while(index>=0){matches.push(index);index=text.indexOf(annotation.quote,index+1);}
 if(matches.length===1)return {start:matches[0],end:matches[0]+annotation.quote.length};
 const anchored=matches.filter(start=>(!annotation.prefix||text.slice(Math.max(0,start-annotation.prefix.length),start)===annotation.prefix)&&(!annotation.suffix||text.slice(start+annotation.quote.length,start+annotation.quote.length+annotation.suffix.length)===annotation.suffix));
 return anchored.length===1?{start:anchored[0],end:anchored[0]+annotation.quote.length}:null;
}

export function splitGeneratedArticle(output){
 const raw=String(output).trim();
 try{const data=JSON.parse(raw.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));if(data&&typeof data.title==='string'&&typeof data.body==='string'&&data.body.trim())return {title:data.title.trim(),body:data.body.trim()};}catch{}
 const match=raw.match(/^(?:#\s+([^\n]+)|(?:标题|Title)\s*[:：]\s*([^\n]+))\n+([\s\S]+)$/i);
 if(match)return {title:(match[1]||match[2]).trim().replace(/\s+#+$/,''),body:match[3].trim()};
 return {title:'',body:output};
}

// Independent, exact edits. Common line anchors keep unrelated paragraphs separate.
export function articleChanges(before,after){
 if(before===after)return [];
 const a=before.match(/[^\n]*\n|[^\n]+$/g)||[],b=after.match(/[^\n]*\n|[^\n]+$/g)||[];
 const changes=[];
 function add(start,oldText,newText){let left=0,right=0;while(left<oldText.length&&left<newText.length&&oldText[left]===newText[left])left++;if(left&&/[\uD800-\uDBFF]/.test(oldText[left-1]))left--;while(right<oldText.length-left&&right<newText.length-left&&oldText.at(-1-right)===newText.at(-1-right))right++;if(right&&/[\uDC00-\uDFFF]/.test(oldText[oldText.length-right]))right--;const from=start+left,to=start+oldText.length-right;if(from===to&&newText.slice(left,newText.length-right)==='')return;changes.push({start:from,end:to,before:before.slice(from,to),after:newText.slice(left,newText.length-right),baseline:before,left:before.slice(Math.max(0,from-40),from),right:before.slice(to,to+40),status:'pending'});}
 if(a.length*b.length>250000){add(0,before,after);return changes;}
 const dp=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)dp[i][j]=a[i]===b[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
 let i=0,j=0,offset=0,start=0,old='',next='';const flush=()=>{if(old||next){add(start,old,next);old='';next='';}};
 while(i<a.length||j<b.length){if(i<a.length&&j<b.length&&a[i]===b[j]){flush();offset+=a[i].length;i++;j++;start=offset;}else if(j<b.length&&(i===a.length||dp[i][j+1]>=dp[i+1][j])){if(!old&&!next)start=offset;next+=b[j++];}else{if(!old&&!next)start=offset;old+=a[i];offset+=a[i++].length;}}flush();return changes;
}
export function locateArticleChange(text,change){if(text===change.baseline&&text.slice(change.start,change.end)===change.before)return {start:change.start,end:change.end};if(change.before){const start=text.indexOf(change.before);if(start<0||text.indexOf(change.before,start+1)!==-1)return null;return {start,end:start+change.before.length};}const context=change.left+change.right;if(!context)return text===''?{start:0,end:0}:null;const start=text.indexOf(context);if(start<0||text.indexOf(context,start+1)!==-1)return null;return {start:start+change.left.length,end:start+change.left.length};}
export function verifiedSourceCorrections(text,candidates,sources){const accepted=[];if(!Array.isArray(candidates))return accepted;for(const candidate of candidates.slice(0,30)){if(!candidate||typeof candidate.quote!=='string'||!candidate.quote||typeof candidate.replacement!=='string'||!candidate.replacement.trim()||typeof candidate.sourceQuote!=='string'||!candidate.sourceQuote.trim()||candidate.quote===candidate.replacement)continue;const source=sources.find(s=>candidate.sourceNumber!==undefined&&String(s.number)===String(candidate.sourceNumber)||typeof candidate.sourceId==='string'&&s.id===candidate.sourceId);if(!source||!source.text.includes(candidate.sourceQuote)||!candidate.sourceQuote.includes(candidate.replacement.trim()))continue;const start=text.indexOf(candidate.quote);if(start<0||text.indexOf(candidate.quote,start+1)!==-1)continue;const end=start+candidate.quote.length;if(accepted.some(item=>start<item.end&&end>item.start))continue;accepted.push({start,end,quote:candidate.quote,replacement:candidate.replacement,sourceNumber:source.number,sourceId:source.id,sourceName:source.name,sourceQuote:candidate.sourceQuote});}return accepted.sort((a,b)=>a.start-b.start);}

// Keep the original three preset IDs so saved drafts and personal overrides carry forward.
const purposePresets = {
  objective: {
    name: { en: "Straight News", zh: "消息报道" },
    summary: { en: "Lead with the verified news, then add context and attributed responses.", zh: "最重要的已核实事实放在导语，随后交代背景和各方回应。" },
    rules: "Put the verified action and the actor in the first sentence. Use the verb that describes its current status. Follow with the detail that answers the brief most directly: who is affected, the scale of the decision, the relevant response, or the next date or action. Put attribution beside a projection, disputed assertion, or consequential figure on first mention. Give an undetermined date once if it matters to the assignment. End at the last relevant verified detail. Cut a second lead, a generic statement of significance, and lists of details the sources do not provide.\n\nUse the supplied evidence. Keep the original level of certainty, unit, time period and comparison basis. A count of trips or visits does not establish a count of people. The material determines how much space the story needs."
  },
  briefing: {
    name: { en: "Briefing", zh: "简报" },
    summary: { en: "Give readers the takeaway, key facts and what to watch next.", zh: "先用一句话概括要点，再列出事实、影响和后续看点。" },
    rules: "Give the reader the outcome or decision in one short sentence. Put new information in a short list when items can be read independently. Give each line one job, such as a number with its unit and source, a condition, a deadline, or an action. Keep a qualification in the same line as the fact it qualifies. Use a label only when it makes a specific fact easier to find. Skip generic headings and any line that repeats the opening. Include a next step only if the sources establish an action or an unresolved decision that matters to this task. Stop when the reader has the information needed to act or stay informed.\n\nUse the supplied evidence. Preserve attribution, time period, comparison basis and units. Keep a brief item as short as its evidence warrants."
  },
  explanatory: {
    name: { en: "Explainer", zh: "解释性报道" },
    summary: { en: "Answer a reader’s question with plain-language definitions and examples.", zh: "从读者的疑问出发，用通俗的定义和例子讲清来龙去脉。" },
    rules: "Answer the reader's actual question in the opening sentence. Organize the rest in the order a reader would use it: who the rule covers, what they have to do, and any exception that changes the answer. Put an exception next to the rule it modifies. Explain a term at the point where a reader needs it. If the record gives permission to apply, preserve that scope. Use an example only to resolve a real ambiguity. When an unpublished detail affects what readers can do next, name that detail if the record identifies it; otherwise state the affected step in plain language. Stop after the reader has the answer and any material limit. Skip rhetorical FAQ openings, restated definitions and reminders that the topic is complicated.\n\nUse the supplied evidence. Preserve the scope of each group, the timing, and the difference between a documented step and a possible next action."
  },
  analysis: {
    name: { en: "Analysis", zh: "分析" },
    summary: { en: "Weigh a central assessment against evidence, alternatives and uncertainty.", zh: "用证据检验核心判断，讨论其他解释，以及什么会改变结论。" },
    rules: "Start with the strongest reading the evidence supports and put the decisive fact nearby. Use a second piece of evidence only if it strengthens, weakens, or narrows that reading. Explain a competing account when the reporting gives a specific reason to consider it. Keep periods, units, populations and baselines aligned before comparing or calculating. An incompatible figure can show what a comparison cannot answer. Leave it out if it adds no insight. Keep a company's explanation attached to the company and distinguish it from a measured contribution. State a consequential uncertainty once, beside the inference it limits. End on new evidence that would change the assessment, if the sources make that evidence identifiable. Skip general claims about complexity, repeated caveats and a recap of the thesis.\n\nUse the supplied evidence. Preserve nominal or real values, the comparison basis and the stated period. Distinguish observation, a source's explanation and your inference."
  },
  investigative: {
    name: { en: "Investigative Reporting", zh: "调查报道" },
    summary: { en: "Trace findings to documents and witnesses, and include responses to allegations.", zh: "沿文件和证词呈现证据链，交代被质疑方的回应与待核实的问题。" },
    rules: "Open with the strongest documented finding. Identify the record, observation or firsthand account that supports it. Put the relevant answer or counteraccount next to the finding it addresses. Use each additional record or witness to advance the account. When a gap changes the conclusion, name what is missing and the specific event or claim the material cannot establish. Write that limit once. Let the evidence show how accounts differ; avoid a closing paragraph that restates the verification process. Mention outreach only when it is documented and material to the story.\n\nUse the supplied evidence. Preserve the difference between a missing record and a missing event, between direct observation and inference, and between a response and independent corroboration. Preserve authorized anonymity and the scope of each allegation."
  },
  profile: {
    name: { en: "Profile", zh: "人物报道" },
    summary: { en: "Reveal a person through documented scenes, choices and competing perspectives.", zh: "从有依据的场景与选择写出人物，也呈现其矛盾和他人的看法。" },
    rules: "Start with a documented choice, action or detail that shows the person's role. Use the next sourced decision, consequence or account to add something the reader does not already know. Identify who gave each interpretation. Let a specific action reveal the person without adding an adjective about character or a sentence telling the reader what the action symbolizes. If the record is thin, give the documented decision and its outcome plainly. Use the person's name or role when gender is unspecified. End at a supported consequence, action or telling detail. Skip a verdict on the person's character and a generic statement about their legacy.\n\nUse the supplied evidence. Preserve who said what and when. Tie another person's account to the subject's action only if the reporting establishes the link. Invent no scene, dialogue, motive, thought or composite person."
  },
  opinion: {
    name: { en: "Opinion", zh: "评论" },
    summary: { en: "Make a case, state its limits and address the strongest counterargument.", zh: "提出明确主张，交代适用边界，回应最有力的反方论据。" },
    rules: "Give the reader a position and a concrete criterion for judging it. Build the argument with the fact that matters most to that choice. Address the strongest objection supported by the material and say how it affects what you would do. Match the recommendation to the evidence. If it calls for a trial, name the measures and the threshold for proceeding. Use an appropriate measurement verb for each outcome. State the proposed action once; use the ending for a condition that would change it. Identify who would act where the record establishes that actor. Make each paragraph advance the case, and finish at the last concrete recommendation or consequence. Cut slogans, moral summations, rhetorical questions that restate the thesis and repeated statements that more evidence is needed.\n\nUse the supplied evidence for factual claims. Keep an observed change distinct from a measured causal effect and a group's report distinct from a measured outcome. Make the recommendation legible as a judgment."
  },
  narrative: {
    name: { en: "Narrative Feature", zh: "叙事特写" },
    summary: { en: "Tell the story through sourced scenes, telling details and chronology.", zh: "用有出处的场景、细节与时间线，串起人物和事件。" },
    rules: "Begin at a moment or decision recorded in the reporting. Move through dated actions and consequences, giving context where the next event needs it. Use a scene, a line of dialogue or a sensory detail only when the material records it. Let the sequence supply the arc. Put the action before the name of a record when the source can be credited in the same sentence. Give the last documented action in a concrete verb. Leave undocumented intervals undescribed. With sparse records, use a short reported chronology and let the last documented turning point carry the ending. Skip a cinematic opening, invented atmosphere and any line telling readers what the story ultimately represents.\n\nUse the supplied evidence. Preserve the sequence, attribution and stated reasons. A change between two dates does not establish what occurred during the interval or why a person acted beyond the reason supported by the record."
  },
};

const mediaGuidance = "Use these editorial characteristics as high-level references. Do not reproduce the outlet’s distinctive wording, signature expressions, or specific articles.\n\nApply this style within the requested scope. Use concrete subjects and verbs, and give each paragraph a distinct job. Cut opening generalities, stock transitions, generic significance claims, and closing recaps that add no information. Let the evidence determine length and structure. Keep attribution and qualifications attached to the claims they qualify. Preserve the source’s level of certainty, time frame, comparison basis and unit when translating or compressing. Distinguish counts of visits, trips or other instances from counts of distinct people. Use style references for editorial technique only. Any example, scene, explanation or implication must respect the assignment's evidence rules.";
const sourceSelectionGuidance = "Use the full supplied source material to select reporting before drafting. Pick an opening development, then choose separate facts, attributable observations, or like-for-like comparisons that move the story forward. Prefer a named person’s reported action, a decision with a date, or a concrete figure over explaining the significance of a fact already stated. Change scale or viewpoint only through evidence. State a limitation once, where the affected fact appears. Stop at the last useful fact, attributed response, or consequence. Treat requested length as a ceiling when the record does not support more. Never add interviewing, a scene, a quotation or a causal claim unsupported by the source.";
function mediaRules(focus, editing) {
  return [focus, mediaGuidance, editing, sourceSelectionGuidance].join("\n\n");
}
const mediaReferencePresets = {
  economist: {
    name: { en: "The Economist", zh: "经济学人" },
    summary: { en: "Examine the forces behind an event and its wider international significance.", zh: "从国际视角分析事件背后的力量，以及更广泛的政治和经济影响。" },
    rules: mediaRules("Lead with a qualified interpretation of the development. Explain the incentive, institutional constraint or trade-off that makes it intelligible, using concrete evidence. Widen to a cross-country comparison only when the materials support the comparison and explain its relevance. Keep the argument compact and let any wit arise from a specific observation.", "Editorial pass: Give each paragraph one job and advance the reporting on the next one. Put a useful fact, sourced experience or specific comparison where an explanation would otherwise repeat the previous paragraph. Put the source and baseline beside a number when it first matters. State a limit once alongside the claim it qualifies. Avoid telling readers what a reported detail illustrates if they can see it themselves. Use the available evidence to decide how to end. The last useful fact, attributed response or live decision can stand on its own. Use only supplied details for scenes, quotes, motives and causes.\n\nBuild the interpretation around one trade-off and trace it through the affected parties. Keep comparisons only if they clarify that trade-off.")
  },
  nyt: {
    name: { en: "The New York Times", zh: "纽约时报" },
    summary: { en: "Connect reported scenes and people’s experiences to the broader story.", zh: "结合现场细节和多方经历，说明事件如何影响个人与机构。" },
    rules: mediaRules("Open with a documented person's experience or a concrete development. Establish early how it connects to the wider story. Alternate between reporting at the human scale and explaining the institution or event that shapes it. Attribute different accounts close to the claims and make clear how much a single example can establish. Use a direct factual opening if there is no reported scene.", "Carry one documented human-scale detail through the opening, then widen to the findings readers could notice in their own journeys. When you switch to a different dataset, name who measured what and give the comparison in the same sentence. Select findings that answer different questions. Give a limitation next to the affected finding, and leave out a second explanation of how the dataset works. End on the last specific unresolved public impact the reporting identifies.")
  },
  ft: {
    name: { en: "Financial Times", zh: "金融时报" },
    summary: { en: "Link markets, companies and policy using precise figures and comparisons.", zh: "联系市场、企业与政策，解释数据口径、比较基准和商业风险。" },
    rules: mediaRules("Lead with the company, policy or market development and its commercial significance where supported. Use the next paragraph to connect the reported development to a specific commercial driver or exposure supported by the material. If the link is only an attributed explanation, keep it attributed and say what would establish its size when that matters. Identify the reporting period, currency or units and comparison basis where relevant. Distinguish company guidance from results and a cited analyst's assessment from an observed outcome.", "Lead with the named company, the move and the specific commercial exposure. Put the two relevant companies or segments in direct relation using the observed figures. Keep the commercial transmission to one passage, naming what the customer could change and which supplier would see it. Skip elementary descriptions of the industry. Attribute the premise and make just one qualified inference. Finish on the most specific reported figure or decision; a general warning about stock prices and future orders adds little.")
  },
  wsj: {
    name: { en: "The Wall Street Journal", zh: "华尔街日报" },
    summary: { en: "Follow a business development through firms, employees, investors and customers.", zh: "从企业和行业结构切入，追踪变化对员工、投资者及消费者的影响。" },
    rules: mediaRules("Lead with the business decision or operational change. Ground the account in the concrete terms of the decision and trace what it changes for the relevant company, workers, customers or investors. Use reported prices, costs or operating details when they clarify the stakes. Separate stated company rationale from independent evidence about the decision.", "Follow a company, buyer or investor making a concrete decision. Move from a reported market result to the business question behind it and then to the company's response. Use the distinction between developing and deploying a model only if it changes the customer's decision. State it once. Let a company's substantive response close the story if the evidence gives no further development or decision.")
  },
  reuters: {
    name: { en: "Reuters", zh: "路透社" },
    summary: { en: "Put the news first, attribute claims precisely and include responses to disputes.", zh: "开篇直陈事实，准确标注消息来源，为争议提供背景和回应。" },
    rules: mediaRules("Build the lead around the reported action. When the main development is a claim by one party, attribute it in the same sentence. Attribute the strongest consequential number in the first sentence that uses it, then move on to the next reported development. Follow with the strongest supporting detail and concise context. Keep attribution adjacent to contested figures or accounts. Include responses that address the dispute when supplied. Match headline certainty to the lead.", "Editorial pass: Give each paragraph one job and advance the reporting on the next one. Put a useful fact, sourced experience or specific comparison where an explanation would otherwise repeat the previous paragraph. Put the source and baseline beside a number when it first matters. State a limit once alongside the claim it qualifies. Avoid telling readers what a reported detail illustrates if they can see it themselves. Use the available evidence to decide how to end. The last useful fact, attributed response or live decision can stand on its own. Use only supplied details for scenes, quotes, motives and causes.\n\nUse market breadth or a relevant index contrast to advance the report. Give claims their sources when introduced. Finish with the last distinct reported market detail or response.")
  },
  ap: {
    name: { en: "Associated Press", zh: "美联社" },
    summary: { en: "Make the key facts and their public significance clear to a broad audience.", zh: "用易懂的语言呈现关键事实，以及它们对公众意味着什么。" },
    rules: mediaRules("State what changed and whom it affects in accessible language. Explain the practical significance for a general reader early when it is known. Unpack unfamiliar titles, agencies or terms only when the material establishes their role. If it does not, keep the source’s name or designation. Put the practical consequence for readers before background when the sources establish it. Keep chronology and attribution easy to follow, and avoid assuming the reader knows the local setting.", "Editorial pass: Give each paragraph one job and advance the reporting on the next one. Put a useful fact, sourced experience or specific comparison where an explanation would otherwise repeat the previous paragraph. Put the source and baseline beside a number when it first matters. State a limit once alongside the claim it qualifies. Avoid telling readers what a reported detail illustrates if they can see it themselves. Use the available evidence to decide how to end. The last useful fact, attributed response or live decision can stand on its own. Use only supplied details for scenes, quotes, motives and causes.\n\nGive the price and who pays first. Use a concrete example only if it changes what a reader would pay or do. Introduce the policy objective once, then advance to the next practical detail.")
  },
  bloomberg: {
    name: { en: "Bloomberg", zh: "彭博社" },
    summary: { en: "Lead with the market development and the figures that explain its significance.", zh: "从市场或公司变动切入，以关键数字和行业背景说明其意义。" },
    rules: mediaRules("Lead with the reported market move, result or company development and its key figure, when available. Specify the comparison point and period. Put the comparable benchmark, expectation or prior result immediately after the lead when one is supplied. If the sources lack one, keep the lead measured against its own stated baseline; use a different-scope figure only if its limitation directly answers the assignment. Treat price moves and proposed explanations as distinct; attribute commentary and avoid assigning causation from timing alone.", "Editorial pass: Give each paragraph one job and advance the reporting on the next one. Put a useful fact, sourced experience or specific comparison where an explanation would otherwise repeat the previous paragraph. Put the source and baseline beside a number when it first matters. State a limit once alongside the claim it qualifies. Avoid telling readers what a reported detail illustrates if they can see it themselves. Use the available evidence to decide how to end. The last useful fact, attributed response or live decision can stand on its own. Use only supplied details for scenes, quotes, motives and causes.\n\nMake the benchmark do its work in the paragraph where it appears. When moving to the wider market, name the relevant exposure or index relationship. Leave the benchmark behind once it has established the scale.")
  },
  bbc: {
    name: { en: "BBC", zh: "英国广播公司（BBC）" },
    summary: { en: "Explain events, competing claims and public impact for an international audience.", zh: "面向不同国家的读者，讲清事件经过、各方证据和公众影响。" },
    rules: mediaRules("Explain what happened and who is affected in plain language for readers unfamiliar with the place or institution. Define local terms on first use. When accounts differ, say who reports each account and what evidence supports it. Add only background needed to understand the timeline or practical impact.", "Route the reader from who pays and where, to any practical exception, then to the decision or challenge that shaped the launch. Group all the prices together. Explain an unfamiliar place or actor with one short appositive. Give each objection once, with the responsible actor and the action taken. Stop at the latest documented status. Skip a final explanation of a charge or policy purpose already stated.")
  },
  guardian: {
    name: { en: "The Guardian", zh: "卫报" },
    summary: { en: "Examine public-interest questions through affected communities and institutions.", zh: "从受影响群体的处境出发，审视权力关系和公共利益。" },
    rules: mediaRules("Lead with the public-interest development and ground its effects in a documented example or data. Identify the institution using its documented role. Place its account next to the record that corroborates or limits it, and explain what remains unaccounted for in terms of public oversight or impact. Mention responsibility or legal duties only where the evidence establishes them. Attribute claims and preserve limits on who the evidence represents. Use an institutional lead when affected people's experiences are absent.", "Start with a reported consequence for a person or service, then put the institutional action that threatens or changes it near the top. Use a new source or concrete finding to move each subsequent paragraph forward. Attribute the lived experience and leave room for the reader to draw its meaning. Give the authority's forecast once and the evidence limit once, beside what each qualifies. End at a real legal, funding or public-impact consequence in the reporting.")
  },
  atlantic: {
    name: { en: "The Atlantic", zh: "大西洋月刊" },
    summary: { en: "Develop a sustained argument through history, ideas and concrete examples.", zh: "从具体问题展开，以历史、观念和实例支撑深入论证。" },
    rules: mediaRules("Open with a specific tension in the reporting. Put the two observations that create it close together and develop a thesis about what can be decided from them. Develop the thesis through reported examples, relevant context and one serious complication, connecting each example to the argument. Skip sweeping historical parallels without evidence. Make the final sentence turn on a concrete choice, consequence, or piece of evidence specific to this case. Cut any opening or closing sentence that could be moved to another story with only the subject changed.", "Editorial pass: Give each paragraph one job and advance the reporting on the next one. Put a useful fact, sourced experience or specific comparison where an explanation would otherwise repeat the previous paragraph. Put the source and baseline beside a number when it first matters. State a limit once alongside the claim it qualifies. Avoid telling readers what a reported detail illustrates if they can see it themselves. Use the available evidence to decide how to end. The last useful fact, attributed response or live decision can stand on its own. Use only supplied details for scenes, quotes, motives and causes.\n\nMake the middle press on a concrete tension that the lead establishes. Develop a consequence with another specific reported detail. Let the consequence carry the ending without restating it as a final rhetorical question.")
  },
};

export const writingPresets = {...purposePresets,...mediaReferencePresets};
