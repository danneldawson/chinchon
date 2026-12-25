# Guided-hand sound files

Dannel's custom clips live here as 128 kbps MP3s:
`guided_hint.mp3`, `guided_meld.mp3`, `guided_close_ready.mp3`, `guided_win.mp3`.

The game looks for each name with these extensions, in order: `.mp3`, `.wav`, `.ogg`.
When the `.mp3` is present it is the only file requested.

| File stem | When it plays |
|---|---|
| `guided_hint` | A recommended pile, card, or Close button starts wobbling |
| `guided_meld` | The player lays a new meld |
| `guided_close_ready` | Close unlocks |
| `guided_win` | The guided round is won |

Examples: `guided_hint.mp3`, `guided_meld.wav`, `guided_win.ogg`.

If a file is missing, the client plays a quiet Web Audio fallback. If sound is
muted, nothing plays. Missing files never throw.
