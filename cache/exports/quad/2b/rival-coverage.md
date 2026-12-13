# Where Quad's rivals already appear

Which pages on Quad's "where to get mentioned" list ([mentions.json](mentions.json)) already name the businesses real AI recommends instead of Quad. Every page was read through String on Dec 13 (98 reads). Each was checked with the shared name matcher against Quad's roster, on visible text only, so link targets and bare URLs don't count. A name counts only where it's written as a name, starting with a capital (Quad keeps its own stricter rule). "Regular rivals" are the 17 businesses real AI names in at least 5% of the Dec 12 audit's 300 answers ([real.json](../real.json)). Full data: [rival-coverage.json](rival-coverage.json).

## Results

| | Pages |
| --- | ---: |
| On the list | 98 |
| Read (the rest blocked or empty, including all 4 Quora pages) | 85 |
| Name Quad | **0** |
| Name at least one regular rival | 14 |

**The rivals AI names most aren't named on these pages.** LionHub (named in 108 of 300 answers) and Wat2Do (43) appear on none of the 85 readable pages. Real AI gets them from their own and official pages, which the list leaves off because nobody else can post there:

| Rival | Answers naming it | Sites those answers cite most |
| --- | ---: | --- |
| LionHub | 108 | lionhub.columbia.edu (76), apps.apple.com (24), columbia.wat2do.io (22), gs.columbia.edu (18) |
| Columbia Business School | 69 | students.business.columbia.edu (44), undergrad.admissions.columbia.edu (17), groups.gsb.columbia.edu (14) |
| Wat2Do | 43 | columbia.wat2do.io (43), lionhub.columbia.edu (17), gs.columbia.edu (10) |

So the rivals win on pages they or Columbia publish. Quad's own site never comes up in these searches at all ([mentions.json](mentions.json): own site in 0 of 50).

**The gaps worth acting on** are pages about finding clubs and events that name a rival but not Quad:

| Questions | Page | Names |
| ---: | --- | --- |
| 3 | mim-essay.com: Columbia extracurricular activities | Activities Day |
| 2 | hercampus.com: how to find clubs and events on campus (Columbia/Barnard) | LionLink |
| 2 | schooligio.ai: student life at Columbia | University Life, Arts Initiative |
| 1 | eventreels.com: Columbia University events guide | University Events Calendar |
| 4 | wallstreetoasis.com forum: which finance clubs to join at Columbia | CFIG (a club, not a rival platform) |

The other 9 gaps are business-school admissions pages (GMAT Club, CB Insights, admityogi.com) that name Columbia Business School as a school, not as a rival to Quad. Skip them.

## Caveats

- **Quora isn't covered.** The 4 Quora pages couldn't be read, including the list's #1 (13 questions), so whether they name rivals is unknown.
- **Pages change.** These are the pages as read on Dec 13.
- **The rival list is AI's, not a market map.** It's whatever real AI named, so it includes schools, offices and clubs as well as competing apps.

## Reproduce

```sh
NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/rival-coverage.ts cache/exports/quad   # page reads cache under cache/raw/
```
