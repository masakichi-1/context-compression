# Phase 10-E: 騎乗システム統合改修 (riding integration)

Status as of this commit. "Done" means implemented, tested, and run; "Not done" means absent from the code.
Estimates are marked (est.).

## Phase A: inventory of the integration spec against the code

| Spec item | State | Where |
|---|---|---|
| スタミナ (stamina) | existing | `physics/StaminaModel.ts` (critical-speed model, never regenerates), `physics/FatigueModel.ts` |
| 手応え | existing | `horse/HandFeel.ts` (HandFeelSensor, noisy by rider perception) |
| 折り合い / 掛かり | existing | `horse/HorseTemperament.ts` (HorseMind: kakari, focus/ソラ) |
| ハミ / 手綱 | existing | `controller/ReinsController.ts` (gentle vs harsh pull, jerkiness) |
| 追い (push, stroke rhythm) | existing | `controller/RhythmController.ts`, `PlayerController` |
| ムチ | existing | `controller/WhipController.ts` (response, habituation, resentment) |
| 根性 / duel | existing | `PlayerController` willingness (duelGuts) |
| NPC AI (perception → tactics → path → decision) | existing | `ai/*` |
| 馬の能力を数値一つ | **new, done** | `HorseData.rating`, `abilitiesFromRating` |
| 3 riding states, plus a ムチ button (one strike a press) and ← → buttons (move sideways while held; the jockey finds the way otherwise); no stroke control | **new, done** | `InputMapper RIDING_KEYMAP`, `assistPlayer` (JockeyAI supplies rein, strokes, posture, auto whip) |
| Cameras: only 騎手目線 / 騎手の後ろ while riding | **new, done** | `RIDING_CAMERAS` |
| Phone portrait + landscape; buttons, and tilting the phone (landscape) to move left / right | **new, done**, tilt not tried on a real phone | `TiltInput.ts` (right = right, left = left, level = the jockey finds the way), `Controls.tsx` |
| One circular dial (手応え = 折り合い, stamina as ring) | **new, done** | `ui/HUD/Hud.tsx` |
| Starting gate, horses start in stalls | **new, done** | `graphics/environment/StartingGate.ts` |
| 個性・性格 (8 characters, one to three per horse), random generation, shapes 気性/操縦性/根性/quirks | **new, done** | `horse/HorseCharacter.ts`, `CareerWorld.generateHorse`, `world/Horses.toHorseData` |
| やる気 (motivation) per race, by character, affects effort | **new, done** | `raceDayMotivation`, `RaceManager`, `PlayerController` (±6 % of effort at the extremes) |
| NPC AI rides to the character (drive earlier / later, presses the pace) | **new, done** (only for horses that record a character) | `JockeyAI` |
| 潜在能力 (hidden headroom unlocked by good rides) | Dropped (the user does not want it: the jockey only rides) | — |
| 手前 / 手前替え (lead-leg change) | **new, done in the physics**; not in the animation | `physics/LeadLegModel.ts`: inside leg in bends, changes on the straight, a small grip loss on the wrong leg; `HorseRaceState.lead`. The gallop clips do not show the leading leg |
| Character inheritance from sire / dam | Dropped (the user does not want bloodline elements) | characters are drawn from the horse id |
| Tactical traits beyond running style and characters (e.g. per-race plans) | Not done | `RunningStyle` + character shift only |
| Settings for the controls | **new, done** | race setup screen: tilt sensitivity (8/14/22°), direction, start with tilt on (Android; iOS still needs the button for the permission); saved on the device (`controller/ControlSettings.ts`) |
| Balance simulation across characters | **new, small** | `tests/simulation/characterBalance.test.ts`: the same horse with each of the 8 characters, 4 races each: mean places 9.0–12.75 (spread 3.75, test limit 6). 4 races per character is too few to rank them; it only rules out a free win or a hopeless character |

## Notes
- A horse has one to three characters (55 % / 35 % / 10 %), none against another (calm–keen, calm–timid, keen–steady, lazy–sharp, game–timid); the second and third count 70 %. Horses with characters reshape their `temperament`, `handling`, `guts`, `idling`, `whipResponse` once, at generation, so a saved horse stays the same. Older records without a character get a deterministic draw from the id for display (`charactersOf`) but are **not** reshaped and not ridden to a character by the AI, so existing replays and balance tests are unchanged.
- Tilt: turn the phone clockwise = move right, anticlockwise = move left (14° on, 8° off); 追う / 馬なり / 抑える are buttons only; the rest position is learnt. Landscape and touch devices only. iOS asks for the motion permission when the toggle is pressed. Not verified on a physical phone.
