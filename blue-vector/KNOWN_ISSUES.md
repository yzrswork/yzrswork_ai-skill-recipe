# KNOWN ISSUES — MVP

No known blocking gameplay issues remain in the current MVP smoke-test scope.

## Non-blocking / deferred
- Audio: WebAudio-synthesised SFX (shot, explosions, hit, chip, power select, bomb) and a looping chiptune BGM are added; no audio files are used. A 🔊/🔇 toggle is saved in localStorage `blueVector.muted`. Audio is not verified on real phone hardware.
- Formation switching and Formation Gauge are deferred to Phase 2.
- Multiple stages are deferred; MVP contains one continuous stage and one boss.
- PWA / offline packaging is not implemented.
- The inaccessible original Work workspace was not recovered, so this implementation must not be described as byte-identical to that lost workspace.
