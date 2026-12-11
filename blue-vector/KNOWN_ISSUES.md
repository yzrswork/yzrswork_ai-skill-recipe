# KNOWN ISSUES — MVP

No known blocking gameplay issues remain in the current MVP smoke-test scope.

## Non-blocking / deferred
- Audio: WebAudio-synthesised SFX (shot, explosions, hit, chip, power select, bomb) and a looping chiptune BGM are added; no audio files are used. A 🔊/🔇 toggle is saved in localStorage `blueVector.muted`. Audio is not verified on real phone hardware.
- Formation switching and Formation Gauge are deferred to Phase 2.
- Stage 2 is implemented (dusk to night cloud sea, arc formation, crosser, two-phase carrier boss). Stage 3 is not implemented; the `STAGES` table in index.html is ready for it.
- Landscape (844x390): the canvas is stretched to the 480px shell, so the aspect ratio is distorted (pre-existing, not changed in this work).
- Portrait is distorted too: the 480x800 canvas fills the shell at 100% x 100%, so on a 390x844 screen it is drawn 390x844 (x0.81 wide, x1.06 tall), about 1.3 times taller than its true shape. Keeping the 3:5 ratio would leave bands above and below the field on tall phones, so letterboxing versus filling is an Owner decision (pre-existing, not changed in this work).
- PWA / offline packaging is not implemented.
- The inaccessible original Work workspace was not recovered, so this implementation must not be described as byte-identical to that lost workspace.
