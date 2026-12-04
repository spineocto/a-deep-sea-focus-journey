# Deep Sea Focus Journey

> A Lovecraftian deep-sea Pomodoro timer. Focus to sink. Look away, and something looks back.

Built with [Kiro](https://kiro.dev) for **Kiroween 2026**, Costume Contest category.

**Live demo:** https://spineocto.github.io/a-deep-sea-focus-journey/

**Demo video:** https://youtu.be/fg03wfZuFFI (2:31, English captions)

[![Watch the demo](docs/preview/thumbnail.jpg)](https://youtu.be/fg03wfZuFFI)

![The storybook cover](docs/preview/round5-cover-closed.png)

![The eye opens after you look away](docs/preview/round5-eye-3.png)

![A codex card: Dumbo octopus](docs/preview/round4-card-dumbo-octopus.png)

## What it is

A focus timer for people who struggle to stay on task. Each focus round sinks a small 1930s diving bell, with a Dumbo octopus companion inside, deeper toward the bottom of the Mariana Trench (10,900 m). When you leave the tab, you get no scolding pop-up. Something in the dark opens its eye and the bell drifts back up. Losing focus becomes part of the story.

## How to play

1. Pick 15, 25 or 45 minutes. Optionally write what you will focus on on the paper slip. Press `START DESCENT`.
2. The bell sinks 12 m per focused minute. Time and depth come from timestamps, so a background tab does not slow the dive.
3. The dive passes through five zones, each a chapter of the book: Sunlit (0-200 m), Twilight (200-1,000 m), Midnight (1,000-4,000 m), Abyssal (4,000-6,000 m) and Hadal (6,000 m+). Each zone is darker and stranger than the last.
4. If the tab is hidden for more than 5 seconds, the eye opens and the caption reads `WARNING: SOMETHING IS WATCHING YOU`. The bell rises by 20% of this round's descent per event, at most 50% per round. One hidden stretch counts as one event. The eye comes closer with each distraction in a session. When you come back, the ink recedes and the octopus peeks out.
5. Finishing a round lights up a creature in the searchlight and adds its card to the codex: 10 cards, nine real deep-sea species with sourced depths plus the ending card. Each species has its own unlock depth (0, 200, 1,000, 2,000, 3,000, 4,000, 5,000, 6,000 and 8,500 m). You get the shallowest locked card whose unlock depth the bell has reached, so a long dive catches up one card per round. When nothing new is in reach, the round is a duplicate record. The first round is always the moon jellyfish. Each round also writes a handwritten dive log page, which you can save as a PNG.
6. A 5-minute short break follows each round (oxygen refills). Every 4th round brings a 15-minute long break. Both can be skipped.
7. At 10,900 m the searchlight finds supergiant amphipods (*Hirondellea gigas*), the sonar reports `SIGNAL DETECTED BELOW THE KNOWN DEPTH.`, and the book closes on its back cover. After that the timer keeps working, the codex is kept, and a quiet "dive again" option resets depth only.

There is no pause button. Abandoning a round keeps the depth already gained but gives no card. Closing the page mid-round counts as abandoning it. Depth never resets on its own and progress is saved in localStorage. Sound (per-zone ambience made with the Web Audio API) is off by default. The layout also works on phones.

## For judges: trying it fast

A real dive to the bottom takes about 15 hours of focus. To see everything quickly:

- **Debug panel:** open the live demo with `?debug=1` (https://spineocto.github.io/a-deep-sea-focus-journey/?debug=1), or press **Shift+D** on a keyboard. The panel has:
  - **Toggle demo mode**: time runs 60 times faster (a 25-minute round takes 25 seconds; a "DEMO x60" tag shows while it is on). Demo progress is saved separately and does not touch real progress. It can only be switched while idle.
  - **Test distraction**: runs the real distraction sequence during a focus round, without switching tabs.
  - **Depth slider and zone jumps** (Sunlit to Hadal, Ending), and **Preview 60s**, which animates the whole descent in about a minute. These only change the view, not your saved progress.
  - **Codex** showcase (all unlocked / mixed) and **Play unlock** for the ink-in card reveal.
  - **Eye 1/2/3**, **Return**, **Cover** and **Sample log** for the escalating eye, the return reaction, the cover and a dive log page.
  - **Reset view** (or Escape) clears these previews.
- **URL shortcuts:** `?zone=1` to `?zone=5`, `?depth=8000`, `?ending=1`, `?preview=1`, `?codex=all`. With `?debug=1` also `&eye=1|2|3`, `&return=1`, `&cover=1`, `&log=1`, `&reveal=1`.

Suggested path: turn on demo mode, start a 15-minute round, switch tabs for more than 5 seconds, come back, and let the round finish to see the creature reveal.

## Why it fits the Costume Contest

The whole app is dressed as a dark, hand-drawn picture book of the deep sea: paper grain, gouache washes and wobbly ink lines, with a muted ink palette and one warm amber lamp. Zone names are chapter headings, the codex is a naturalist's journal with pinned specimen drawings, and the app opens and closes like a book.

The art is not AI-generated and not flat vector. Python scripts in [`art/`](art) (Pillow + numpy) pre-render the zone backgrounds, bell, eye and creature engravings as small WebP files, with all tunable values (jitter, grain, glow, eye opacity) at the top of each script. The page adds light, motion and fog with CSS and Canvas.

The spooky parts do a job. The eye is the distraction penalty. Ink bleeding in from the page edges shows that you looked away. Locked codex cards are silhouettes, and a card "inks in" when you earn it. The companion is never scared or hidden.

## How Kiro was used

- **Specs:** the core (timer, depth, state machine, distraction rule, codex, storage) was planned in [`.kiro/specs/focus-core/`](.kiro/specs/focus-core) as requirements, design and tasks before any feature code. The code still follows that module split.
- **Steering:** [`.kiro/steering/`](.kiro/steering) holds the product rules, the visual style (with a "Never" list), the tech rules and the language rules, so the look stayed consistent across many sessions.
- **Hooks:** [`.kiro/hooks/`](.kiro/hooks) runs the related tests on save, checks CSS against the visual rules, reminds to re-render art after editing a script, and recaptures preview screenshots on demand.
- **Vibe coding:** the things that had to be seen rather than specified (how close the eye gets, the ink recede, the cover swing, the ambience) were tuned by describing the feeling, screenshotting and adjusting.

Full write-up: [`docs/how-kiro-was-used.md`](docs/how-kiro-was-used.md). Kiro config: [`/.kiro`](.kiro).

## Tech

Vite + TypeScript, no framework, no backend. All tunable numbers live in [`src/config.ts`](src/config.ts). Tests use Vitest and fast-check (property-based tests): 415 tests in 24 files, all passing.

Run locally:

```bash
npm install
npm run dev        # http://localhost:5173
npx vitest run     # run the tests once
npm run build      # production build into dist/
```

## License
MIT

## Credits / Sources

Codex cards show short field notes; the real facts (names, depth ranges) come from these sources:

| Creature | Depth used | Sources |
|---|---|---|
| Moon jellyfish *Aurelia aurita* | 0–1,250 m | SeaLifeBase; WoRMS |
| Barreleye *Macropinna microstoma* | 600–800 m | MBARI; Monterey Bay Aquarium |
| Humpback anglerfish *Melanocetus johnsonii* | 100–3,600 m | FishBase; Pietsch via Zenodo |
| Pelican eel *Eurypharynx pelecanoides* | 500–7,625 m (usually 1,200–1,400 m) | [FishBase](https://fishbase.se/summary/4526) |
| Tripodfish *Bathypterois grallator* | 878–4,720 m | [FishBase](https://fishbase.se/summary/Bathypterois-grallator); [Aquarium of the Pacific](https://www.aquariumofpacific.org/onlinelearningcenter/species/tripod_fish) |
| Dumbo octopus *Grimpoteuthis* spp. | 1,000–7,000 m (deepest filmed 6,957 m, Java Trench, 2020) | NHM London; Marine Biology 2020; Guinness |
| Sea pig *Scotoplanes globosa* | 550–6,700 m | [Monterey Bay Aquarium](https://www.montereybayaquarium.org/animals-the-ocean/animals-a-to-z/sea-pig); [MBARI](https://www.mbari.org/animal/sea-pig/) |
| Mariana snailfish *Pseudoliparis swirei* | 6,198–8,178 m | FishBase; NOAA Ocean Exploration |
| Xenophyophore (Xenophyophorea) | down to 10,641 m (Sirena Deep, Mariana Trench) | [Scripps Institution of Oceanography, 2011](https://scripps.ucsd.edu/news/scientists-id-giant-amoebas-extreme-deep) |
| Supergiant amphipod *Hirondellea gigas* | ~6,800–11,000 m (collected at 10,929 m) | Cell 2025; Mitochondrial DNA B 2016 |

More links are in `docs/codex.md`. Fonts: IM Fell English, Caveat, Cormorant Garamond, IBM Plex Mono (all OFL, via Fontsource), and [Jason Handwriting 7](https://github.com/jasonhandwriting/JasonHandwriting) (清松手寫體7 by Yu Ching-Sung, OFL) for Chinese handwriting, sliced into small unicode-range files by `scripts/slice_cjk_font.py`. Creature and scene art is generated by the scripts in `art/` (Pillow + numpy).
