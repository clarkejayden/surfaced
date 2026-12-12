# How accurately did the simulator reproduce Google AI Mode?

We tested 25 previously unused unbranded searches near Pastis in New York’s Meatpacking District on December 12, 2026. We made no website edits and held the simulator configuration fixed. Google AI Mode supplied the observed answers through String. Claude Haiku 5.5 generated answers from ordinary localized search results and place cards frozen for each prompt, with three source-order shuffles. A mention means the shared matcher found Pastis in the answer text. The comparison estimates agreement with Google on the unchanged website.

![Pastis simulator and Google calibration comparison](calibration.png)

## Fresh test

| Measure | Result |
| --- | ---: |
| Prompts scored on both sides | 25/25 |
| Prompts with three scored answers on both sides | 20/25 |
| Pastis mentions in Google, matched prompts | 6/75 (8.0%) |
| Pastis mentions in Haiku, matched prompts | 3/67 (4.5%) |
| Mean bias per prompt, simulated minus observed | +0.0 percentage points |
| 95% bootstrap interval for mean bias | -12.0 to +13.3 pp |
| Mean absolute error per prompt | 16.0 pp (95% interval 5.3–26.7) |
| Sample standard deviation of the signed prompt errors | 36.0 pp |
| Root mean squared error | 35.3 pp |

Google returned 75 scorable answers. Haiku returned 67 scorable answers and eight abstentions. All 25 questions had a scored answer on both sides. Restricting to the 20 questions with all six answers scored gives 8.3 pp mean absolute error and a −8.3 pp mean bias. Missing or abstained responses are excluded when calculating the mention rate. All estimates above except the two pooled counts give each matched question equal weight. Scored Google repeats disagreed about Pastis in 8/75 within-question pairs (10.7%). Three repeats per question yield coarse rates. These are actual same-day requests, and provider caching behavior is unknown.

**Per-question best fit.** Google % = 8.7 − 0.09 × simulator %. R² = 0.015. The 95% prompt-bootstrap slope interval among the 8,917 defined fits was −0.159 to −0.016. In 1,083 draws the predicted rates were constant. Only two questions had a positive simulated rate, so the negative slope is unstable. Each question supplies one plotted rate on each axis. The bootstrap resamples whole questions within the five intents, preserving all repeats together. The intervals describe uncertainty within this small set of search intents and this location.

**Does the previous fit transfer?** Using the previous 15-question test to fit a line and applying it to these new questions gave 13.7 pp mean absolute error. The unchanged simulator gave 16.0 pp. A constant forecast of 15.6% (the earlier observed Pastis rate) gave 18.6 pp. The fitted line in the chart is descriptive. These three forecast errors give the out-of-sample comparison.

**Majority outcome.** Count Pastis as present if more than half of the scored runs on that side named it. The simulator agreed on 21/25 comparable questions (84.0%). Always predicting absence would score 23/25 (92.0%). The simulator correctly predicted presence on 0 questions, missed it on 2, and incorrectly predicted it on 2. There were no tied votes.

Across the matched questions Google named Pastis at least once on 4 questions. The simulator detected 0 of these and predicted 2 additional questions.

The [source check](pastis-source-check.json) found that none of the frozen source texts or URLs contained “Pastis” on the four Google-positive questions. On the anniversary-dinner false positive, a retrieved place card did include it. For the next experiment, check how often retrieval includes the venue on real positive questions before comparing generators.

## Where the predictions diverged

| Search | Google mentions | Simulated mentions |
| --- | ---: | ---: |
| anniversary dinner in Meatpacking with a warm atmosphere | 0/3 | 2/2 |
| fast lunch for one around Washington and West 13th in Meatpacking | 0/3 | 1/1 |
| where to take someone for an early dinner date in Meatpacking | 2/3 | 0/3 |
| date night spots with a good wine list in Meatpacking NYC | 2/3 | 0/3 |

## Eleven-venue comparison

This secondary comparison includes Pastis and the ten other venues most frequently named by Google in the previous batch. Each point is a venue’s overall mention rate across the same new searches. Google % = 8.4 − 0.37 × simulator %. R² = 0.031. Mean absolute error across the eleven venue rates was 4.8 pp. Venues share prompts and sources. Generalization to other neighborhoods, engines or website edits needs a separate test.

| Largest gaps across the venue panel | Google mentions | Simulated mentions |
| --- | ---: | ---: |
| Chelsea Market | 15/75 | 0/67 |
| Osteria Nonnino | 12/75 | 1/67 |
| Common Ground Bar | 3/75 | 0/67 |

## Reproduce

Run these commands from this folder.

```sh
python3 analyze.py > statistics.json
python3 venue_panel.py > venue-results.json
python3 plot.py
```

The numerical analysis uses only the Python standard library. The chart uses Matplotlib. [Frozen collection plan](plan.json) · [Statistical analysis plan](analysis-plan.md) · [New prompts](prompts.json) · [Google records](real.json) · [Simulator records](simulated.json) · [Previous test](../pastis-organic/README.md)
