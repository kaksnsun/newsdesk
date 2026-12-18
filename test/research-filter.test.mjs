import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isChineseEngine, isChineseLanguage, isChineseSource, isChineseText, isExcludedResearchItem
} from '../public/research-filter.js';

test('Research rejects Chinese engines, including stale and aggregated engine names', () => {
  for (const name of ['baidu', 'Baidu News', 'sogou', 'sogou wechat', 'BiliBili', 'sina', '360search', 'quark']) {
    assert.ok(isChineseEngine(name), name);
  }
  assert.ok(isChineseSource({ engines: ['bing', 'sogou wechat'] }));
  assert.equal(isChineseEngine('bing news'), false);
  assert.equal(isChineseEngine('reuters'), false);
});

test('Research recognizes Chinese editions and publishers even behind redirect links', () => {
  for (const tag of ['zh', 'ZH_cn', 'zh-Hant-TW', 'zho', 'cmn-Hans', 'yue', 'Chinese (Traditional)']) {
    assert.ok(isChineseLanguage(tag), tag);
    assert.ok(isChineseSource({ sourceLanguage: tag }));
  }
  for (const url of [
    'https://mp.weixin.qq.com/s/123', 'https://news.baidu.com/story',
    'https://www.google.com/url?url=https%3A%2F%2Fwww.bilibili.com%2Fvideo%2F123',
    'https://zh.wikipedia.org/wiki/El_Nino', 'https://example.org/news/zh-Hans/story',
    'https://www.bbc.com/zhongwen/zh-tw/story', 'https://example.com/story?lang=zh_CN'
  ]) {
    assert.ok(isChineseSource({ url }), url);
    assert.ok(isChineseSource({ resolvedURL: url }), url);
  }
  for (const url of ['https://english.news.cn/story', 'https://notbaidu.com/news', 'https://example.com/baidu.com', 'https://example.org/en/chinese-economy']) {
    assert.equal(isChineseSource({ url }), false, url);
  }
});

test('Research checks title, snippet and extracted text independently of search locale', () => {
  const source = { language: 'en', title: 'Pacific economy', url: 'https://example.org' };
  for (const field of ['title', 'content', 'snippet', 'text']) {
    for (const text of ['<b>El Niño</b> 对环太平洋地区的经济影响', '經濟與產業發展報告']) {
      assert.ok(isExcludedResearchItem({ ...source, [field]: text }), field);
    }
  }
  assert.ok(isChineseText('Anthropic 上市'));
  assert.ok(isChineseText('这是一份有关环太平洋地区经济发展状况的报告，其中包括日本气象机构发布的最新数据和「ひ」字样。'));
  assert.equal(isChineseText('A report about the market in Beijing (北京)'), false);
});

test('Research keeps Japanese, Korean, and Latin-script material', () => {
  for (const source of [
    { title: '日本経済新聞', sourceLanguage: 'ja' },
    { title: '東京株式市場', snippet: '日本の株価が上昇しました。' },
    { title: '東京の気候変動', text: '気候変動と農業について考える。' },
    { title: '韓國', content: '한국의 기후 정책' },
    { title: 'China’s new climate strategy', text: 'Économie du Pacifique' }
  ]) assert.equal(isExcludedResearchItem(source), false, source.title);
});
