---
name: exhuman
description: Create, edit, render and export realistic 3D human characters (body, face, hair, clothing, pose) with the exhuman `exh` CLI or its MCP server. Use when asked to design a character, match a reference picture of a person, change measurements, hair, outfit or pose, render views of a character, or export a rigged GLB for a game or the web.
---

# exhuman

`exh` edits, renders and exports 3D human characters without a window. One session is one character.

## The loop

Write the character as a script and run it.

```js
// character.js
character({
  preset: 'neutral',
  body: {masculineFeminine: 1.5, height: 172, waist: 68, hip: 98},
  face: {noseWidth: -20, jawWidth: -15, eyeSize: 10},
  skin: {tone: 6},
  hair: {style: 'tousled', color: '#3b2417'},
  outfit: [{garment: 'ribSweater', color: '#7c8f86'}, 'jeans', 'lowSneakers'],
  pose: 'contrapposto',
})
```

```sh
exh --session hero run character.js --views front,three-quarter,face --qa
```

`qa` in the answer lists faults, each with a repair. Open the PNG it names, compare it with what was asked, change
the script and run it again until the picture is right: numbers do not show that. Then deliver:

```sh
exh --session hero run character.js --save hero.exhuman --glb hero.glb
```

Only what differs is edited. What you leave out stays, `null` is the default again, and `outfit` is the whole list.
Every command is a function too: `face.smooth({amount: 40})` after `character`. `exh character.get --out hero.js`
prints the present character as a script.

A run is one undo step, and a mistake in it changes nothing. For one small change, call a command alone:
`exh --session hero hair.color '#6b4327'`.

## Find ids and ranges, do not guess them

- `exh search leather jacket` gives the exact call for plain words.
- `exh guide clothing` has the ids and ranges of one part. Topics: script, character, body, face, hair, clothing,
  pose, animation, scene, render, match, qa, export, sessions, errors, setup.
- `exh describe body.set` lists the options of a command; `exh describe` lists every command.

Over MCP these are the tools `exh_run`, `exh_guide` (topics, commands and plain words) and `exh_call`
(`{"command":"hair.color","input":{"color":"#6b4327"}}`). `exh_status` says what is open and what is missing.
Pictures come back in the answer.

## Conventions

- Lengths and circumferences are cm (a height of 1.78 m is 178). Colors are `#RRGGBB`. Most sliders are -100..100,
  and 15 already shows.
- Pick clothes by their description, not by their id: `sweater` is a crop top.
- Say the value you want, not the change, so the script can run again.
- An error names every mistake of the call. When it has `fix`, that is the corrected call.
- Answers in a pipe are short JSON: a row of a list leaves out what equals `<list>Defaults`. `--json` gives all of it.

## The rest

| To | Use |
| --- | --- |
| See it from more sides | `exh render.sheet --views front,left,back,face` |
| Match a picture | `exh match turnaround.png face.png` first, then `exh guide match` |
| Have agents recreate a person | `exh recreate`, on the person's plan: ask first |
| Go back | `exh undo`, `exh snapshot.create before-hair`, `exh snapshot.restore before-hair` |
| Read values | `exh body.params`, `exh clothing.list`, `exh look.params skin` |
| Make it move | `exh guide animation` |
| Export for a game engine | `exh guide export` |
| Share one character between agents | `--as NAME` on every call; `exh guide sessions` |
| Let the person edit too | `exh ui --session hero`; read values again before you change them |
| See what is wrong | `exh doctor` |

## Rules

- When character files are missing, stop and ask the person to run `exh setup`. It prints terms of Epic Games that
  only they can accept. Never pass `--accept-terms` for them.
- Renders and exports contain Epic Games content. Pass the `notice` or `notices` of an answer on to the person.
- `unavailable`: it cannot run on this computer. Do not retry.
- Use a session name of your own, and close it when you are done: `exh session.close hero`.
