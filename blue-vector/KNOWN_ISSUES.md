# KNOWN ISSUES — MVP

No known blocking gameplay issues remain in the current MVP smoke-test scope.

## Non-blocking / deferred
- Audio: WebAudio-synthesised SFX (shot, explosions, hit, chip, power select, bomb) and a looping chiptune BGM are added; no audio files are used. A 🔊/🔇 toggle is saved in localStorage `blueVector.muted`. Audio is not verified on real phone hardware.
- Formation switching and Formation Gauge are deferred to Phase 2.
- Stage 2 is implemented (dusk to night cloud sea, arc formation, crosser, two-phase carrier boss). Stage 3 is not implemented; the `STAGES` table in index.html is ready for it.
- Aspect ratio: the field keeps its true 3:5 shape (480x800) and is letterboxed, centred inside the shell. On tall phones the HUD and the BOMB button sit in the bands above and below the field. In landscape the field is narrow (about 234px wide at 844x390).
- PWA / offline packaging is not implemented.
- The inaccessible original Work workspace was not recovered, so this implementation must not be described as byte-identical to that lost workspace.
