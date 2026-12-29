# Chrome Web Store statistics

The extension contains no analytics or tracking, and neither does the website. This page explains the totals Google shows the developer about GGTranslate’s page in the Chrome Web Store, and the labels on links to it.

## What is measured

Google runs the store and measures visits to it with Google Analytics 4. Since 29 December 2026, the developer can see its reports for GGTranslate’s page, through [the store’s own setting](https://developer.chrome.com/docs/webstore/google-analytics/). Nothing was added to GGTranslate for this, and no update was needed.

| Google sends | When |
|---|---|
| `page_view`, `session_start`, `first_visit`, `user_engagement` | Someone opens or reads the store page |
| `install` | Someone adds GGTranslate and accepts the browser’s permission question |

The reports cover the store page only. They never include chat, usernames, translations, API keys, settings, other sites or how GGTranslate is used.

## Google’s limits

Google owns the Analytics property and sets these. The developer has the Marketer role, which can’t be changed.

- Identifiers are removed, and reports about individual people are off. Google can also hide numbers that are too small.
- Detailed data for custom reports (explorations) is deleted after two months. The standard reports keep their totals.
- The developer can mark key events and save explorations, but can’t change the standard reports, how long data is kept or who has access.
- It can’t be linked to Google Ads or other services.
- Figures can take 24 to 48 hours to settle, and days follow Los Angeles time.
- It starts from the day it was turned on. Earlier visits aren’t included, and removals never are. The [developer dashboard](https://chrome.google.com/webstore/devconsole/) has installs, removals and weekly users.
- Installs are counted differently in Analytics and in the dashboard, so the two won’t match exactly.

## Where to look

In [Google Analytics](https://analytics.google.com/), open the property named after the extension’s ID, under **Chrome Web Store developer properties**.

| Question | Report |
|---|---|
| Which links bring visits and installs? | **Explore → Store visits and installs by source** |
| How do visits arrive? | **Reports → Generate leads → Traffic acquisition** |
| Where did new visitors first come from? | **Reports → Generate leads → User acquisition** |
| How many installs were there? | **Reports → View user engagement & retention → Events**, then `install` |
| Which countries? | **Reports → User attributes → Demographic details** |

`install` is a key event. **Session key event rate** is the share of visits that ended in an install.

## Labels on links

A label says where a link was, and it is the same for everyone who uses the link. The store reads three parts:

| Part | Meaning | Values |
|---|---|---|
| `utm_source` | The site or app the link is on | `github`, `website`, `twitch`, `reddit`, and so on |
| `utm_medium` | The kind of link | `referral` for a page, `social` for a post or chat, `video` for a video description, `email` for a newsletter |
| `utm_campaign` | The place on that site, or a named launch | `readme`, `home`, `install-guide`, `post`, `launch-1-0` |

Use lower case, with hyphens between words. Never put a person’s name or username in a label. Label only links to the store, because the website and GitHub don’t read them.

### In use

| Where | Source | Medium | Campaign |
|---|---|---|---|
| README | `github` | `referral` | `readme` |
| Website home page | `website` | `referral` | `home` |
| Installation guide | `website` | `referral` | `install-guide` |
| Bottom of every website page | `website` | `referral` | `footer` |
| Page in another language, such as Spanish | `website` | `referral` | `page-es`, `page-pt-br`, `page-de`, `page-fr`, `page-ja`, `page-ko` |
| Page that opens after GGTranslate is removed | `website` | `referral` | `goodbye` |

The website’s description for search engines keeps the plain address. `tests/site.test.js` checks all of these.

### Ready to use

None of these has been posted anywhere. Check each site’s rules on promotion first.

| Where | Link |
|---|---|
| Twitch channel panel | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=twitch&utm_medium=social&utm_campaign=panel` |
| Twitch chat command | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=twitch&utm_medium=social&utm_campaign=chat` |
| Reddit post | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=reddit&utm_medium=social&utm_campaign=post` |
| Reddit comment | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=reddit&utm_medium=social&utm_campaign=comment` |
| Discord server | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=discord&utm_medium=social&utm_campaign=server` |
| YouTube description | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=youtube&utm_medium=video&utm_campaign=description` |
| YouTube comment | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=youtube&utm_medium=video&utm_campaign=comment` |
| TikTok profile | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=tiktok&utm_medium=video&utm_campaign=profile` |
| X post | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=x&utm_medium=social&utm_campaign=post` |
| Bluesky post | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=bluesky&utm_medium=social&utm_campaign=post` |
| Mastodon post | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=mastodon&utm_medium=social&utm_campaign=post` |
| Product Hunt | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=producthunt&utm_medium=referral&utm_campaign=listing` |
| AlternativeTo | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=alternativeto&utm_medium=referral&utm_campaign=listing` |
| GitHub release notes | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=github&utm_medium=referral&utm_campaign=release-notes` |
| Article or blog | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=blog&utm_medium=referral&utm_campaign=article` |
| Newsletter | `https://chromewebstore.google.com/detail/ggtranslate/kiohbbhbcbhlidgggckkekihlpccakgg?utm_source=newsletter&utm_medium=email&utm_campaign=issue` |

For a launch, change only the campaign, such as `utm_campaign=launch-1-0`.
