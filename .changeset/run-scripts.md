---
'@anyrange/exhuman': minor
---

`exh run character.js` makes a whole character with one command. The script declares it as data, `character({body: {waist: 64}, hair: {style: 'lob'}, outfit: ['plainTee', 'trousers']})`, and running it again changes only what differs. Every other command is there as a function too. All mistakes are named at once, with their place, and an error puts everything back. The same call can render a sheet (`--views`), save (`--save`) and export (`--glb`, `--game`). `character.get` prints the current character in the same form, and `clothing.params` lists what a garment takes. Scripts run in a sandbox without files, network or timers.
