# Where Pastis's rivals already appear

Which pages on Pastis's "where to get mentioned" list ([mentions.json](mentions.json)) already name the restaurants real AI recommends instead of Pastis. Every page was read through String on Dec 13 (266 reads). Each was checked with the shared name matcher against Pastis's roster, on visible text only. A name counts only where it's written as a name, starting with a capital, so "catch your attention" isn't Catch and "the living room of our dreams" isn't The Living Room. "Regular rivals" are the 23 businesses real AI names in at least 5% of the Dec 12 audit's 150 answers ([real.json](../real.json)). Full data: [rival-coverage.json](rival-coverage.json).

## Results

| | Pages |
| --- | ---: |
| On the list | 266 |
| Read | 260 |
| Name Pastis | 13 |
| Name at least one regular rival | 83 |
| …of those, not Pastis (gaps) | **73** (40 listings, 30 guides, 2 forum threads, 1 Q&A) |

**Unlike Quad, Pastis's rivals are named on the pages AI reads.** Catch is on 20 pages, The Standard Grill on 21, Serafina Meatpacking on 16, Brass Monkey on 13 and RH Rooftop on 27. For Quad, the rivals AI names most (LionHub, Wat2Do) were on none ([Quad's write-up](../../quad/2b/rival-coverage.md)). So for a restaurant, AI's picks are visible on the open web, and getting onto these pages is the direct way to compete.

**Pastis is missing from every top-ranked page.** The 13 pages that name it each come up for only 1 or 2 questions: mostly Yelp searches, Tripadvisor's "near the High Line", and guides on modernluxury.com, foodsofny.com, nycrblc.com and one substack. The pages that come up for the most questions name 3–7 rivals and not Pastis:

| Questions | Page | Rivals named |
| ---: | --- | --- |
| 4 | Atly: Meatpacking's best cocktail and dinner spots | 7: Sirrah, The Standard Grill, Serafina, RH Rooftop, Catch, … |
| 4 | Atly: Meatpacking cocktails with outdoor seating | 6: The Standard Grill, RH Rooftop, Serafina, Brass Monkey, Catch |
| 4 | Culture Trip: 10 best bars in the Meatpacking District | 3: Brass Monkey, The Tippler, Chelsea Market |
| 3 | Atly: Meatpacking's best bars with outdoor seating | 7: Brass Monkey, The Standard Grill, Serafina, RH Rooftop, … |
| 3 | Giftya: best restaurants in the Meatpacking District | 4: The Standard Grill, Serafina, Chelsea Market, The Tippler |
| 3 | Yelp: Meatpacking nightlife search | 2: The Tippler, Brass Monkey |
| 2 | Atly: Meatpacking's best dinner spots | 7: Sirrah, RH Rooftop, The Standard Grill, Serafina, … |
| 2 | Tripadvisor: Meatpacking restaurants (two filters) | 4–5: The Standard Grill, Catch, RH Rooftop, Wild |

Atly alone accounts for 4 of the top 8 gaps.

## Caveats

- **Some counts are inflated.**
  - RH Rooftop is in the roster twice ("RH Rooftop Restaurant" and "…at RH New York"), so it's counted twice per page.
  - Chelsea Market is often named as a location ("in the Chelsea Market"), not a recommendation.
  - A common word starting a sentence ("Wild nights") still counts.
- **Yelp and Tripadvisor search pages change** with the reader and the time. Being listed there isn't something to ask for. Pastis's ranking there depends on its own listing and reviews.
- **The rival list is AI's**, from one day's audit. Pages change too; these were read on Dec 13.

## Reproduce

```sh
NODE_USE_ENV_PROXY=1 STRING_KEY_VIA_PROXY=1 npx tsx src/eval/rival-coverage.ts cache/exports/pastis   # page reads cache under cache/raw/
```
