# Five-beat gameplay short

A vertical clip, 30 s plus a 3 s end card (9:16, 1080×1920), that turns a scroll
into a play. Fill in one row per beat, then record with Godot's Movie Maker mode.

| Beat | Time | What happens on screen | Caption (big, few words) |
| --- | --- | --- | --- |
| 1. Hook | 0 to 3 s | Start in the middle of something. No title screen, no logo. | |
| 2. Tension | 3 to 12 s | Something could go wrong. | |
| 3. Payoff | 12 to 20 s | The near miss, the big combo, or the spectacular fail. | |
| 4. Teach the verb | 20 to 26 s | The one action a new player would do. | |
| 5. Score + challenge | 26 to 30 s | The number, and a dare: "Can you beat it?" | |
| End card | 30 to 33 s | Game name · Free. No download. · where to play | |

## Checklist

- [ ] Makes sense with the sound off (captions on the beats, big numbers)
- [ ] Last frame flows into the first, so it loops
- [ ] Same end card on every short
- [ ] Recorded with Movie Maker, not a screen recorder (no dropped frames)
- [ ] Music is cleared for commercial use, and noted below

## Recording with Movie Maker

- Editor: click the movie reel button (top right), then run the game.
- Command line: `godot --path . --write-movie capture/run.avi --fixed-fps 60`
- Formats: AVI (easy), PNG sequence (best quality), OGV (editor builds only).
  Set the default path under Project Settings > Editor > Movie Writer.
- Tip: a debug key that starts a run at the exciting moment saves a lot of takes.

## Posting

Post the same short everywhere, with a different tracked link per platform, e.g.
`?utm_source=tiktok&utm_medium=short&utm_campaign=launch`. Then compare which
platform sends players, not just views.

**Music used (title, source, licence):**

Part of the spiced-godot-kit. Free to copy and adapt (CC0).
