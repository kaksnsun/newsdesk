# English news sources for Research

## Acceptance check

On 2026-12-18 we checked 23 candidates. We included four news outlets and three institutions. For each one we checked two articles from the official English edition in a fresh, signed-out Chrome session. We checked that article paragraphs could be selected using the mouse and that Newsdesk could extract the story as plain text. We did not sign in or bypass access controls. The sample links and extracted character counts below are a record of that check. A publisher can change access later.

| Type | Source | First sample | Second sample |
| --- | --- | --- | --- |
| Newsroom | AP | [8,363 characters](https://apnews.com/article/italy-gunmaker-beretta-quincentennial-484d31f7fb7b8e9ce1e23e9e63039728) | [8,470 characters](https://apnews.com/article/andy-burnham-10-year-plan-uk-9ff71433bbf3421710e0b4bc1d016329) |
| Newsroom | BBC News | [5,696 characters](https://www.bbc.com/news/articles/cqj9mmre7v1mo) | [5,679 characters](https://www.bbc.com/news/articles/c6n4kkwwvyl3o) |
| Newsroom | TechCrunch | [3,893 characters](https://techcrunch.com/2026/12/17/thinking-machines-launches-its-real-time-ai-model-in-limited-preview-about-seven-months-after-first-showing-it) | [5,212 characters](https://techcrunch.com/2026/12/17/indias-deep-tech-ambitions-collide-with-its-vcs-risk-appetite/) |
| Newsroom | The Straits Times | [5,437 characters](https://www.straitstimes.com/singapore/politics/diplomacy-not-a-luxury-for-spore-2027-to-be-busier-year-to-strengthen-ties-with-others-pm-wong) | [4,364 characters](https://www.straitstimes.com/life/japan-restaurant-bans-singaporeans-doubles-down-on-decision-after-receiving-1-star-google-reviews) |
| Institution | World Bank | [3,565 characters](https://www.worldbank.org/en/news/press-release/2025/09/02/the-gambia-economy-maintains-growth-momentum-amid-global-uncertainty) | [4,748 characters](https://www.worldbank.org/en/news/press-release/2025/07/25/boosting-growth-with-inclusive-financial-development-crucial-to-unlock-angola-s-poverty-alleviation-efforts) |
| Institution | UN News | [7,223 characters](https://news.un.org/en/story/2026/12/1168992) | [3,077 characters](https://news.un.org/en/story/2026/12/1168937) |
| Institution | WHO | [4,138 characters](https://www.who.int/news/item/17-12-2026-who-global-assessment-reveals-stronger-health-information-systems) | [3,456 characters](https://www.who.int/news/item/17-12-2026-who-director-general-returns-to-the-democratic-republic-of-the-congo-to-stress-need-for-peace-to-support-the-fight-against-ebola) |

## Sources held back

The following observations apply to the sample pages and test environment.

| Reason | Candidates |
| --- | --- |
| An access error or an oversized page prevented reliable reading | CNN, The New York Times, Bloomberg, The Wall Street Journal, IMF |
| The public browser check encountered an HTTP 403 or an overlay that interfered with selection | AFP, The Guardian |
| At least one page had a subscription prompt, restricted content or a non-free marker | Financial Times, CNBC, The Verge, Politico, Axios, Nikkei Asia |
| A section or paragraph was missing, or only a preview was available | WIRED, Ars Technica, The Japan Times |

## How a search works

The built-in search planner may pick up to three specialist sources per round, including the sites in the [catalog](../search-engines.json). It uses the existing SearXNG engines to query each chosen site in English. Direct links must match the official domain and article path. The title, snippet and available language tags are checked before scoring.

For the new sites, Research shows a pending count until article text is available. Recommended articles are checked automatically. Lower-relevance articles use the existing on-demand check. Research checks the destination, language and text again after reading or rendering. It skips blocked pages, timeouts, subscription notices and apparent previews. The Straits Times must explicitly mark the article as free. Articles below 100 words or 80% of a published word count are skipped conservatively. These heuristics can omit valid briefs or miss an unmarked cut-off.

This selection applies to the new specialist list. Existing general search engines can still find other outlets. Imports initiated independently from the Source library keep their existing behavior.

## Adding another source

1. Verify the English edition and identify the article paths. Check two representative public articles in a clean, signed-out browser. Verify that the beginning and end are readable and selectable.
2. Test the same links with the Newsdesk article reader. Compare the extracted text with the page. Keep the source out if the text is restricted, incomplete or unverified.
3. Record the URLs above. Add the verified domain, article path, `language` of `en` and `access` of `public-text` in the catalog. Run `npm test` and test a search against the site.
