# cinematic

A small kit for films about how a run is recorded: a study by night or a desk by day (as the site's theme is), a
wooden table, a cast of figurines, parcels with tags, and the record as a header over the film that fills line by
line as the run writes it. Built on three.js; loaded late, with the page's film.

**The rule: kit = mechanism; the page's story and words live in the page.** Nothing here names a run, a chapter or a
caption. A page brings its beats, its words and its data, and wires the kit together (see
`../how-it-works/scene/`: `scene.ts` wires, `script.ts` holds the beats, `cast.ts` turns a run into kit calls).

Every moment is a pure function of the film's cursor `p`, so a film can run backwards and a still is just a moment.

| folder | its one job |
|---|---|
| `motion/` | the cursor's sums (`win`, `span`, `ease`, `stopClock`), a jump onto the stage, a walk along keys |
| `look/` | what things are made of and how they read: materials (`Materials` frees all it makes), finishes, palette (the site's brand yellow and status colours), crisp text on canvas (`ink`, `Card`), the grade (vignette by night, grain), sparks and their trails (light added by night, colour laid on by day) |
| `set/` | the room (table, lights: a warm key light from above with no visible source; `setDay` for a bright desk), the laptop and its chat screen, the light ring and the follow spot (in the page's colour, `tone`), places on the table |
| `cast/` | the postman, the fairy, the model (a hologram: points and lines of light on a dark base, its name across it), what they say (bubbles, name plates), and the tools: `tools/registry.ts` maps a tool's name to its object (a new tool is one file and one line; any other name gets an engraved box) |
| `record/` | the record's header: `ledger.ts` (HTML over the canvas, styled by `ledger.css` from the site's theme tokens; it imports its stylesheet, so the styles load with the film's late chunk), `ledgerView.ts` (what it shows at a point of the film: pending and written lines, the window, the check's ticks; pure), `ledgerPicture.ts` (the same view painted on a 2D canvas, for the reduced-motion stills, which have no HTML over them; `fitText` and `pictureLayout` are pure), the lines' timing, badges. Opened (the ending, or its button), the header lies over the film and the film steps back (`has-cl-open` on the stage); the camera keeps fitting the scene below the closed header |
| `parcel/` | the parcel, its luggage tag (with a stamped mark when it shows only part of a message), the side the tag hangs on so it covers nothing the shot is about, a note clipped to a parcel, and the shortening rules (a cut is never silent) |
| `camera/` | fitting a set of points inside the free part of the frame (below a header, `View.clear`), shot keys, framing a moving character |

`index.ts` is the facade: a page imports from `../cinematic`. A module a page needs eagerly (outside the lazy film
chunk) imports the one leaf it needs instead, so it does not pull in three.js.

Tests sit beside the code (`*.test.ts`) and run with the site's `check:browser-demos`.
