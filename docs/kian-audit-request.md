Hey Kian,

Could you send me **one real Google AI Mode result from your audit** so I can connect it to the 2a simulator? One question from any business you’ve already tested is enough.

For that result, I need three things.

- The business and location you were testing, the exact customer query, and its prompt ID.
- The location used for the search, when it ran, and the run number if you repeated it.
- The full answer text and all citation URLs Google returned. If Google showed the business only in a place card, please keep that detail separate from the answer text.

Feel free to forward this to your coding agent. It can export one existing real run from your audit logs. The matching entries from `prompts.json` and `real.json` in our shared format would be perfect, but the raw saved response and query are enough for the first check. If you haven’t saved a real run yet, just let me know when the first one is available.

I’ll use String to save the pages Google cited, run the same question against those unchanged pages, and compare which businesses Google and the simulator name.

When the full batch is ready, could you send those two files with all repeats (including errors and missing answers), the tuning/holdout labels, and `businesses.json` with the target and competitor IDs and aliases? That batch will let me measure agreement across prompts. If you already have a separately collected repeat batch, I can also compare against how much Google varies between runs.

Thanks,

Kuljot
