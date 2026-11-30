# G1 JOCKEY WEB — UI design (Phase 10-F)

Status: this document is the design direction; the "What is done / not done" section at the end says what the code
does today. Nothing here changes race logic, horse AI or ability numbers, the controls, or the 手応え system.

## 1. Analysis of the screens as they were

| Screen | What was wrong |
|---|---|
| Menu | A heading and a stack of plain buttons; no sense of place, nothing about the day or the meeting. |
| 出馬表 (race setup) | A page of eleven default `<select>` boxes and a grid of small cards; the horses (the point of the screen) were a list of names; no gate colours, no jockey, no popularity, no profile. |
| Race | The picture is good; the bar, chips and pad were three different looks; the guide text was an afterthought. |
| Result | A table and a few numbers: the finishing place, the time and the margin were as small as everything else; the race flow (positions through the race) was not shown. |
| Career / World | One long column of panels: orders, trust, rivals, schedule, history all at one level, no tabs, no hierarchy. |
| All | Every screen styled its own way from one flat stylesheet: no common components, no type scale, no motion. |

## 2. Concept

Three ideas, in this order of weight:

1. **Sports broadcast**: figures first. Place, time, distance to go and the like are set large in a sharp,
   tabular, slightly condensed numeral face; labels are small, capitalised and grey. A number is never lost in a sentence.
2. **Luxury**: restraint. Navy and charcoal grounds, one champagne gold, hairline borders, generous space, no glow, no
   gradient except where it carries meaning (the stand-silhouette hero of the menu).
3. **Cinematic**: the race picture is the star. HUD pieces are small flat panels at the edges; the result screen opens
   on the finishing place like a title card.

## 3. Colour

The first build followed the brief's palette (navy and champagne gold). The brief's palette was then dropped by the
owner, and the colours were chosen from the subject itself: the turf, the white lines, the furlong pole, the dirt.

| Role | Token | Value |
|---|---|---|
| Ground | `--turf-1` / `--turf-0` | `#0e2a1b` / `#07170f`: the turf at night, with faint mowing stripes on the page |
| Panels, raised | `--turf-2` / `--turf-3` | `#143623` / `#1d4631` |
| Text | `--text` | `#f2f0e8` chalk white (the rails and lines) |
| Secondary, tertiary text | `--text-2` / `--text-3` | `#b6c5b9` / `#7f9786` |
| Action, mark | `--pole` (`--pole-hi` for text) | `#d93d2a` / `#ff7b66`: the red of the furlong pole; the main button, the active tab, the brand |
| Values, selection | `--sand` (`--sand-hi`) | `#d8c08a` / `#e8d3a0`: the dirt track; ratings, the selected row, your own row |
| Good / caution / danger | `--ok` / `--warn` / `--bad` | `#55d48e` / `#f0a63c` / `#ff6b5a` |

Gate colours (枠番) follow the JRA: white, black, red, blue, yellow, green, orange, pink; they run under the top bar of every screen.

## 4. Type

- Display and numerals: `Bahnschrift, 'DIN Alternate', 'Barlow Condensed', 'Roboto Condensed', 'Arial Narrow', system-ui`;
  `font-variant-numeric: tabular-nums`.
- Japanese text: `'Hiragino Sans', 'Noto Sans JP', 'Yu Gothic', system-ui`.
- Scale (px): display 64 / 44, title 30, section 18, body 14, label 11 (caps, tracked), figure 20–48.
- Weights: 800 for figures and titles, 600 for labels and buttons, 400 for body.

## 5. Shape and surfaces

One radius family: panels 12, controls 8, pills 999. One border: 1 px `rgba(255,255,255,.08)`. Panels are flat: a
single faint inner top highlight and one soft drop shadow. Hover and selection change border and ground, never glow.

## 6. Design system (`src/ui/ds/`)

`Button` (primary, secondary, ghost; sizes), `Panel` (eyebrow, title, actions), `Tabs`, `Stat` (label, figure, unit,
tone, count-up), `Meter` (value bar, segmented, tones), `Chip`/`Tag`, `GateNumber`, `Modal`, `Tooltip`,
`Toast` (notification store and host), `ScreenHeader`, and the tokens in `ds/tokens.css`. Screens use these and the
shared classes; they do not define their own colours.

## 7. Screens

- **Menu**: a hero drawn in CSS (dusk sky, stand silhouette, turf stripes in perspective, rail line) with the title;
  navigation as large cards; a side column with today's date, the notes of this version and the last race.
- **出馬表**: conditions in a compact panel; the field as a table (gate colour, number, horse, jockey, running style, ability,
  人気, characters); the selected row is outlined in gold; the horse profile beside it (below it on a phone).
- **Horse profile**: name large, rating as a figure, six ability meters, 距離適性 as a range on a distance axis,
  脚質 as a four-step indicator, 気性 as a meter, characters as tags; 戦績 and 血統 when the data has them.
- **Race**: the HUD stays at the edges as small flat pills; the 手応え dial keeps its meaning and is recoloured; the pad
  and bar use the same buttons; the key guide sits under the picture on a desktop and is hidden on a phone.
- **Result**: the finishing place as a title card with the figures (time, 上がり3F, margin, 距離ロス) as tiles; the
  race flow (the horse's place at each quarter) as a line; the evaluation; the table with the player's row in gold;
  the photo-finish panel when there is one.
- **Career / World / Replay / Setup extras**: tabs in place of one long column; the same panels and figures.

## 8. Motion

160 ms ease for hover and press, 260 ms fade-and-rise when a screen opens, panels reveal 40 ms apart, tabs slide an
underline, figures count up once, result rows appear in order. All of it is off under `prefers-reduced-motion`.

## 9. Responsive

PC (≥ 1100): two columns where there is something to compare; tablet (700–1100): one wide column with side-by-side
tiles; phone (< 700): one column, thumb-height controls, tables become scrolling cards. The race screen keeps its
portrait and landscape layouts.

## 10. Rules kept

No feature removed; no race logic, AI or ability change; the controls are as they were; the 手応え system is as it
was; the existing tests stay and pass; no extra work per frame in the race (the HUD is CSS).

## 11. What is done and not done (honest list)

Done:
- Tokens (`ds/tokens.css`) and the shared classes on them; the top bar (brand and four places) on the screens that are not the race.
- Components in `src/ui/ds/`: Button, Panel, Tabs, Stat (with count-up), Meter, Steps, Chip, GateNumber (JRA frame colours),
  ScreenHeader, Modal, Tooltip, Toast (store and host).
- Screens rebuilt on them: menu (hero, today's date, notes, last race), race setup (conditions, 出馬表 table, horse
  profile), result (title card, figures, race flow, evaluation, table, photo-finish panel), career start, career
  (summary, tabs, offers), world; race HUD chips, bar and pad recoloured to the same palette; the 手応え dial kept.
- Motion: screen fade-and-rise, panels in order, tab underline, count-up, meters filling, race-flow line drawn, result rows in order;
  all off under `prefers-reduced-motion`.
- Checked at 390, 820 and 1280 px wide: no sideways overflow on the menu, setup, career start, career (three tabs) and world.

Not done, or only partly:
- Modal, Tooltip and Toast exist and are tested for types only; no screen opens a modal or posts a toast yet.
- The horse profile is on the race setup only. `HorseExtra` (戦績, 血統) is supported by the component but no screen passes it yet;
  there is no profile in the career or the world screens.
- No separate screens for 厩舎, 年間スケジュール or 設定 (the game has none: their contents are tabs of the career screen and the
  setup panels).
- The menu's 開催情報 is today's date and a fixed list of notes, not a real race meeting; its picture is drawn in CSS, not a photograph.
- The replay screen only takes the new colours of the race bar; the developer tools are unchanged.
- Not measured: the frame rate of the race screen before and after (the HUD is CSS and nothing was added per frame).

Screens, before and after, on PC and phone: [`docs/ui/README.md`](ui/README.md) (the "before" is the previous green-and-gold build).
Checked with the whole test suite: 721 passed, 1 skipped (the same as before this phase, apart from nothing removed).

## 12. Second pass: review against the `frontend-design` skill (anthropics/skills)

The first build was checked against the skill's list of defaults. What it found, and what changed:

| Found | Change |
|---|---|
| A tracked all-caps English label above every heading ("TODAY", "NEWS", "RESULT"…): the commonest tell | Removed everywhere; panels now have a plain Japanese title over a rule (the rule groups the content) |
| One radius, one shadow and the same fade-and-rise on every card, panel, row and offer | Panels are flat, 6 px, no shadow; the entrance animations on pages, panels, rows and offers are gone. Motion now answers an action (tab underline, selection, button press) or marks the one moment of the result screen (the place counting up, the race-flow line being drawn) |
| "Big number with a small label" for the date | A plain dated line in the heading face |
| Nothing that belonged to racing | The eight frame colours (枠番) run under the top bar of every screen, and the menu hero is a row of eight stalls in those colours; names and headlines are set in a heavy Mincho like a racing paper (競馬新聞) over gothic data |
| Labels built as "WORD — fragment", meta lines of middle dots | English section labels replaced by Japanese ones; the dots kept only where they join short facts |

Checked, not decided by the skill: the palette stays navy, champagne gold and off-white because the brief fixed it.
Not verified: the Mincho face is a system font (Hiragino Mincho on Apple devices, Yu Mincho on Windows); this sandbox has none, so
the headlines were rendered in the fallback face here and not seen in Mincho.
