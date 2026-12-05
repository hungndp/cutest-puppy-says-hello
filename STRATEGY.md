# Strategy — Draw the Cutest Puppy

## The moment

Pip, a golden puppy, sits on a round terracotta rug in warm morning light.
Head tilted toward the viewer, big glossy brown eyes straight at you, tongue
out, red bow on top of his head — and one paw raised mid-wave, because a tiny
blue butterfly has just fluttered past it. Two daisies dot the rug. One clear
moment, readable at a glance: a puppy saying hello.

## Why this shape

- **First-glance cuteness first.** The judge weighs cuteness before craft,
  so the puppy fills the frame: oversized head, oversized eyes with two
  catchlights each, floppy caramel ears, pink tongue, blush cheeks.
- **A moment, not a portrait.** The raised paw + butterfly is the one
  fresh idea; everything else (bow, daisies, rug) frames it and never
  competes with it.
- **Warm palette, clean background.** Cream gradient, terracotta rug,
  red bow as the single saturated accent. No text in the picture — the
  brief says cuteness is shown, not explained.
- **Byte band.** The sibling melody image comp's top 10 were all 12–92 KB;
  this render targets the same ~15–90 KB band (final: 65,418 B), well
  under the 1 MiB gate, at the full 1024×1024.

## How it is drawn

`main.ts` (Node stdlib only — no canvas, no Pillow, no network, no fonts):
a small software rasterizer draws the scene at 2x and downsamples for
smooth edges, then a hand-rolled PNG encoder (zlib + CRC32, per-row filter
choice) writes deterministic bytes. Scene order: background, rug, shadow,
tail, body, head, ears, face, bow, paws, daisies, butterfly, fur tufts,
light wash. Output goes to `$MAKEFUN_OUTPUT_DIR/entry.png` (default
`/output`); the run is deterministic — two runs are byte-identical.

## Title

"Pip Says Hello" — the scene, in the brief's language, never a changelog.
