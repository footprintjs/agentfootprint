/**
 * The cinematic kit: a study by night or a desk by day, a table, a cast of figurines and a record that fills as a
 * header over the film, for films about how a run is recorded. Mechanism only: a page brings its story (beats, words, data) and wires the kit together. See README.md.
 */

/* motion: the cursor's sums, a jump, a walk */
export { clamp, ease, hash, lerp, span, stopClock, through, win } from './motion/math';
export { jump, type Hop } from './motion/jump';
export { Walk, type Gait } from './motion/walk';

/* look: materials, finishes, colours, crisp text, the grade, sparks */
export { Materials } from './look/materials';
export { brass, glass, steel, walnut } from './look/finishes';
export { GLYPH, GOLD, INK, MARK, NIGHT, PAPER, WORDS, type Mark } from './look/palette';
export { Easel, MONO, panel, say, sheet, wide, wrap, type Pen } from './look/ink';
export { Card } from './look/card';
export { SERIF, drawn, paperGrain } from './look/paper';
export { woodTexture, type Wood } from './look/wood';
export { Grade } from './look/grade';
export { Sparks } from './look/sparks';
export { bar, comet, motes } from './look/trails';

/* set: places, the room, the laptop and its chat, the stage's light */
export { facing, type Ellipse, type Placed, type Seat, type Spot } from './set/place';
export { Room } from './set/room';
export { Laptop } from './set/laptop';
export { SCREEN, type Chat } from './set/chat';
export { Follow, Projection } from './set/light';

/* cast: the postman, the fairy, the model, the tools, what they say */
export { Postman, POSTMAN_SIZE, type PostmanPose } from './cast/postman';
export { Fairy } from './cast/fairy';
export { Hologram } from './cast/hologram';
export { namePlate, speech, thought } from './cast/bubbles';
export { objectFor, type DeskObject } from './cast/tools/registry';
export { ToolRack, type RackLayout, type ToolMoment } from './cast/tools/rack';

/* record: the header that fills as the film moves (HTML over the canvas), its view, the lines' timing, badges */
export { Ledger, type LedgerFrame, type LedgerRow, type LedgerWords, type StagePoint } from './record/ledger';
export { FRESH, ledgerView, type LedgerLine, type LedgerView, type Tick } from './record/ledgerView';
export { fitText, inkOf, paintLedger, pictureLayout, pictureRowAt, type PictureInk, type PictureLayout } from './record/ledgerPicture';
export { FLIGHT, type Moment } from './record/timing';
export { pill } from './record/badge';

/* parcel: the parcel, its tag and the side it hangs on, a note clipped to it, the shortening rules */
export { Parcel, ParcelParts } from './parcel/parcel';
export { tagCard, type Label } from './parcel/tag';
export { hangAt, hangOf, type Hang, type KeepOut } from './parcel/hang';
export { POINTER, TIP, noteCard, noteLabel } from './parcel/note';
export { LINES, PER_LINE, cut, linesOf, shortened } from './parcel/shorten';

/* camera: fit points in the free frame, shot keys, framing a moving subject */
export { axesOf, corners, fit, freeRoom, type Angle, type View } from './camera/fit';
export { shot, shotAt, type ShotKey } from './camera/shots';
export { Framing, around, pull } from './camera/frames';
