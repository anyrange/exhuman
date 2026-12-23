# Scripts

One JavaScript file holds the whole character:

```js
// character.js
character({
  preset: 'asian',
  body: {height: 170, waist: 65},
  face: {noseWidth: -14, cheekbone: 16},
  hair: {style: 'lob', color: '#4a2c1d'},
  outfit: [{garment: 'hoodie', color: '#7c8f86'}, 'cargo', 'canvasLow'],
  pose: 'contrapposto',
})
```

```sh
exh --session hero run character.js --views front,back,face --out out/
```

The session is opened if it does not exist. The answer lists what changed, what the script logged, and
the files that were written. Change a value, run it again, and only that value is edited. The whole run
is one step for `undo`. Three scripts to start from are in [`examples/`](../examples).

## Options

| Option | What it does |
| --- | --- |
| `--views front,face` | Renders these views into one sheet, `--size` pixels high (default 768). MCP gets it inline |
| `--out out/` | Folder of the sheet (`<session>.png`), or its `.png` path |
| `--save hero.exhuman` | Saves the project |
| `--glb hero.glb`, `--game hero.glb` | Exports the model, or the game model |
| `--qa` | Checks the character and adds the findings |
| `--args '{"waist": 70}'` | What the script reads as `args` |
| `--fresh` | Starts over from the preset first, so the result depends on the script alone |
| `--preset neutral` | The starting body of a new session, or with `--fresh` |

`exh run -` reads the script from stdin. MCP and HTTP clients can send the source as `script`.
`exh run steps.json` still runs a [list of commands](cli.md).

## `character({...})`

`exh describe character` lists the sections: `preset`, `name`, `body`, `face`, `skin`, `eyes`, `brows`,
`lashes`, `lips`, `makeup`, `hair`, `beard`, `stubble`, `outfit`, `pose`, `hands`, `feet`, `expression` and
`scene`. Their keys and ranges are those of `body.params`, `face.params`, `look.params`, `hair.params`,
`clothing.params <garment>`, `pose.params` and `scene.params`.

- A section or value you leave out stays as it is. `null` puts a value back to its default; in `body` it
  removes the pin.
- `outfit` is the whole list: what is not in it is taken off.
- Everything is checked before the first edit. One error names all the mistakes:

  ```text
  character.js:3:1 character: 3 mistakes: body.waist: 300 is outside 60.92 to 138.82;
  hair.colour: does not exist; did you mean color?; outfit[0]: got "jeans"; did you mean cargo?
  ```

- Removing a line from the script does not undo what it did before. Use `null` or `--fresh` for that.

- `face: {photo: 'face.png'}` sculpts the face after a portrait, past the sliders (`exh face.likeness`), and
  `skin: {photo: 'face.png'}` takes freckles, moles and blush from it (`exh skin.photo`). The character
  keeps what it read, and the script reads the picture again only when the file changed. `character.get` writes
  its path; for a picture you no longer have, save the project instead.
- `face: {photo: 'head.glb'}` fits the head to a 3D scan instead (`exh face.likeness head.glb`; `.glb` or
  `.obj`, best bald with a neutral face). Its size, side and up axis do not matter.

`exh character.get` prints the current character as such an object, and `--out hero.js` writes it as a
script. Sculpting by hand, brush strokes in the hair and garments that are not in the library are not part of it.

## Everything else

Every command that can be part of a batch is a function: `body.set(...)`, `hair.set('lob', {color: '#3b2417'})`,
`render('face')`. Positional arguments come first, the others in an object. `export` is a reserved word,
so it is `exh.export('glb', {out: 'hero.glb'})`.

```js
const {controls} = await body.measure()
log(controls.find(({key}) => key === 'inseam').fitted)
```

- Commands run one after the other, in the order they are written, also without `await`. Write `await` to use an answer.
- An error ends the script, names the line, and puts the character back to where it was before the run.
- `log(...)` adds a line to the answer.

A script runs in a sandbox, QuickJS compiled to WebAssembly. It has no files, network, process, imports or
timers. It may use 5 seconds of its own (commands do not count), 64 MB and 1000 commands.
Commands of a script write files where their `out` says, like the same commands on the command line.
