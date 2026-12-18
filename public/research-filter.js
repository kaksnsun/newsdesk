import { researchOriginalURL } from './research-model.js';

const chineseHosts = [
  'baidu.com', 'sogou.com', 'bilibili.com', 'b23.tv', 'mp.weixin.qq.com',
  'weibo.com', 'weibo.cn', 'zhihu.com', 'toutiao.com', 'douyin.com',
  'news.qq.com', 'news.sina.com.cn', 'thepaper.cn'
];
const han = /\p{Script=Han}/u;
const kanaOrHangul = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const chineseEdition = /^(?:zh(?:[-_][a-z]+)*|chinese|zhongwen)$/i;

export function isChineseEngine(name) {
  return typeof name === 'string' && /^(?:baidu|sogou|wechat|bilibili|sina|360search|quark)(?:[ ._-]|$)/i.test(name.trim());
}

export function isChineseLanguage(code) {
  if (typeof code !== 'string') return false;
  return /^(?:zh|zho|chi|cmn|yue)(?:[-_][a-z0-9]+)*$|^(?:(?:simplified|traditional) )?chinese\b|中文|汉语|漢語/i.test(code.trim());
}

function chineseURL(value) {
  if (!value) return false;
  const original = researchOriginalURL(value);
  if (!original) return false;
  const { hostname, pathname, searchParams } = new URL(original);
  const host = hostname.replace(/\.$/, '');
  if (chineseHosts.some(domain => host === domain || host.endsWith('.' + domain))) return true;
  // Language editions can share a publisher and country domain.
  if (chineseEdition.test(host.split('.')[0])) return true;
  if (pathname.split('/').some(part => chineseEdition.test(part))) return true;
  return ['lang', 'language', 'locale', 'hl'].some(key => isChineseLanguage(searchParams.get(key)));
}

export function isChineseSource(item) {
  return isChineseEngine(item.engine)
    || (Array.isArray(item.engines) && item.engines.some(isChineseEngine))
    || [item.language, item.sourceLanguage, item.lang].some(isChineseLanguage)
    || [item.url, item.original_url, item.resolvedURL].some(chineseURL);
}

export function isChineseText(value) {
  if (typeof value !== 'string' || !han.test(value)) return false;
  const text = value.replace(/<[^<>]*>|https?:\/\/\S+/giu, ' ');
  let letters = 0, ideographs = 0, otherCJK = 0;
  for (const character of text) {
    if (!/\p{L}/u.test(character)) continue;
    letters++;
    if (han.test(character)) ideographs++;
    else if (kanaOrHangul.test(character)) otherCJK++;
  }
  // Treat sparse Han names in other languages and occasional kana in a
  // Chinese article as mentions, not the language of the whole report.
  return ideographs > 0 && ideographs * 6 >= letters && ideographs > otherCJK * 30;
}

export function isExcludedResearchItem(item) {
  if (isChineseSource(item)) return true;
  const body = [item.content, item.snippet, item.text];
  if (body.some(isChineseText)) return true;
  // A Japanese headline can consist solely of kanji. Check the rest of the
  // result and its declared language before treating such a title as Chinese.
  if (!isChineseText(item.title)) return false;
  const japaneseOrKorean = [item.language, item.sourceLanguage, item.lang]
    .some(code => /^(?:ja|ko|jpn|kor)(?:[-_]|$)/i.test(code));
  return !japaneseOrKorean && !body.some(text => kanaOrHangul.test(text));
}
