# cinematic

A small kit for films about how a run is recorded: a dark study, a wooden table, a cast of figurines, parcels with
tags, and a glass record that lines fly to. Built on three.js; loaded late, with the page's film.

**The rule: kit = mechanism; the page's story and words live in the page.** Nothing here names a run, a chapter or a
caption. A page brings its beats, its words and its data, and wires the kit together (see
`../how-it-works/scene/`: `scene.ts` wires, `script.ts` holds the beats, `cast.ts` turns a run into kit calls).

Every moment is a pure function of the film's cursor `p`, so a film can run backwards and a still is just a moment.

| folder | its one job |
|---|---|
| `motion/` | the cursor's sums (`win`, `span`, `ease`, `stopClock`), a jump onto the stage, a walk along keys |
| `look/` | what things are made of and how they read: materials (`Materials` frees all it makes), finishes, palette, crisp text on canvas (`ink`, `Card`), the grade (vignette, grain), sparks and their trails |
| `set/` | the room (table, lamp, lights), the laptop and its chat screen, the light ring and the follow spot, places on the table |
| `cast/` | the postman, the fairy, the model (a hologram: points and lines of light on a dark base, its name across it), what they say (bubbles, name plates), and the tools: `tools/registry.ts` maps a tool's name to its object (a new tool is one file and one line; any other name gets an engraved box) |
| `record/` | the glass record, the lines staged in the air and flown to it, their timing, badges |
| `parcel/` | the parcel, its luggage tag (with a stamped mark when it shows only part of a message), the side the tag hangs on so it covers nothing the shot is about, a note clipped to a parcel, and the shortening rules (a cut is never silent) |
| `camera/` | fitting a set of points inside the free part of the frame, shot keys, framing a moving character |

`index.ts` is the facade: a page imports from `../cinematic`. A module a page needs eagerly (outside the lazy film
chunk) imports the one leaf it needs instead, so it does not pull in three.js.

Tests sit beside the code (`*.test.ts`) and run with the site's `check:browser-demos`.
