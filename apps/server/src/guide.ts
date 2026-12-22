// The agent guide printed by `exh guide` and served as MCP server instructions.
// Sections start with "## "; `exh guide <topic>` prints the matching ones.

const GUIDE = `# exhuman agent guide

exhuman (\`exh\`) drives a 3D character engine headlessly: a daemon keeps the
editor open in headless Chrome, and every command edits, inspects, renders or exports
one named session. Everything you can do is listed by \`exh describe\`; this guide is
the workflow.

## First run

1. \`exh doctor\` — Node, assets, Chrome, GPU and daemon in one report.
2. If assets are missing: \`exh setup\` prints the publisher terms (Epic/Unreal Engine
   EULA for the MetaHuman-derived character). Only a person may accept them; then run
   \`exh setup --accept-terms\`. Never accept on someone's behalf. \`exh setup --check\`
   never downloads.
3. \`exh session.open --preset asian\` (Petite starter) or \`--preset neutral\`, or
   \`exh session.open --path look.exhuman\` to open a saved project.

## Sessions

- Every command acts on one session: \`--session NAME\` (or EXH_SESSION). Open it first.
- The daemon starts itself on the first command and stops after 20 idle minutes.
  Idle sessions are parked on disk after 30 minutes and resume on next use with the
  exact same state, journal and snapshots.
- \`session.list\`, \`session.info\`, \`session.close [--forget]\`, \`session.reset\`.
- Sessions are serialized: commands on one session run one at a time; different
  sessions run in parallel.
- A person may have the same session open in the web UI (\`exh ui --session NAME\`)
  and edit it while you work; their steps show up in \`history\` with client "web.<tab>".

## Look before and after you edit

- \`catalog.list <kind>\` gives valid ids: presets, hairstyles, garments, looks, poses,
  clips, expressions, eyes, skins, tones, finishes, lights, views, crops, lashes,
  handPresets, footPresets, fabrics, exports.
  \`garments\` rows say what each piece looks like (\`about\`): names alone mislead.
- \`body.params\` (keys, ranges, units, pins), \`face.params\`, \`hair.params\`,
  \`look.params\` (skin, eyes, makeup), \`scene.params\`, \`clothing.list\`,
  \`state.get <path>\` (dotted path into the raw editor state; --depth limits output).
- \`render --view front\` writes a PNG; \`render.sheet\` makes a labelled contact sheet
  of several views. Look at the image after meaningful edits — numbers alone do not
  tell you whether the character looks right.

## Editing

Mutating commands return {changed, revision, diff}: diff lists the state paths that
changed with small before/after values. Each one is one undo step.

- Body: \`body.set waist=64 hip=96 --pin height\`. Lengths and circumferences in cm,
  sliders 0..1 or as in body.params. Set values become pinned solver targets; --pin
  freezes more controls; \`body.pin\`, \`body.unpin-all\`. \`body.detail\` shapes
  breasts/glutes/muscle definition. \`body.measure --format csv --out m.csv\`.
- Face: \`face.set key=value\`, \`face.smooth --amount 40\`, \`face.expression smile\`, \`eyes.set\`, \`eyes.preset\`,
  \`skin.set --tone '#c58c6b'\`, \`lips.set lipColor=#a0675f lipTint=5\` (the base lips),
  \`makeup.set --layer Lips --color '#9b2f3f'\` (a makeup layer on top).
- Hair: \`hair.set Hair_S_Casual --color '#7b4731'\`, \`hair.color\`, \`hair.groom\`
  (\`taper=70\` fades the nape and the sides), \`brows.set\`, \`lashes.set\`.
  \`beard.set full --length 25\` for a beard or mustache of strands (ten styles),
  \`stubble.set --amount 45\` for stubble or a beard shadow, \`--scalp 60\` for the skin
  under a fade or a buzz cut. \`hair.set none\` removes hair.
- Clothing: \`clothing.add hoodie --color '#3d5a80'\`, \`clothing.look plum\`,
  \`clothing.dye\`, \`clothing.fit\`, \`clothing.visible\`, \`clothing.remove\`.
  Adding a garment can hide garments it replaces; the result says which.
- Pose: \`pose.set contrapposto\`, \`pose.joint upperarm_l --rotation 0,10,-40 --mirror\`, \`hands.set fist\`, \`feet.set tiptoe\`,
  \`animation.play\`. Scene: \`scene.light nocturne\`, \`scene.backdrop '#202020'\`.
- Raw: \`state.set <path> <json>\` writes any editor state field (validated by the
  editor). Prefer the typed commands; use this for the long tail.

## Undo, snapshots and batches

- \`undo [--steps n]\`, \`redo\`, \`history\`. Undo restores the exact previous state and
  verifies it.
- Several agents on one session: each adds \`--as NAME\` (EXH_AGENT, or the MCP \`agent\`
  argument). \`undo\` and \`redo\` then stay on your own steps and keep what others
  changed. \`session.reset\` and \`snapshot.restore\` still change everything.
- \`snapshot.create NAME\` before exploring, \`snapshot.restore NAME\` to go back
  (exact; restore is itself undoable), \`snapshot.diff NAME\`, \`snapshot.list\`.
- \`exh run file.json\` (or \`-\` for stdin) runs a JSON array of {command, input}
  atomically: if any step fails the session is rolled back to before the batch.
  Example: [{"command":"hair.set","input":{"style":"Hair_S_Casual"}},
  {"command":"pose.set","input":{"pose":"t"}}]

## Render

- \`render --view front|back|left|right|three-quarter|face|face-three-quarter|face-left|
  face-right|face-back|eyes|hands|feet|torso|top\` or \`--camera '{"position":[x,y,z],"target":[x,y,z]}'\`
  (metres). \`--width/--height\` in pixels (default 768x1024), \`--transparent\`,
  \`--background '#ffffff'\`, \`--out path.png\` (default ~/.exhuman/renders/<session>/).
- \`render.sheet --views front,three-quarter,face\` for a contact sheet.
- \`render.compare reference.png front\` holds the character against a picture: both side by
  side, their outlines laid over each other, and \`bands\` with both widths from head to foot.
  Fix the band that differs most, then compare again.
- Over MCP, render tools return the image inline plus its path.

## Export and save

- \`export glb\` (rigged, posed bind), \`export obj\`, \`export animation\` (needs a rig),
  \`export csv\` (measurements), \`export maps\`, \`export assembly\`, \`export project\`.
- \`export game --bones godot|ue5|mixamo --lod 1,0.5,0.25\` writes engine-ready GLBs (A-pose, 52
  humanoid bones, ARKit blendshapes), one per level. Read \`game.valid\`, \`game.problems\` and
  each level's \`triangles\` and \`deviation\` (metres). Budgets work too: \`--lod 1,100000,40000\`.
- Character exports carry the Epic/Unreal Engine licence notice; it is returned in
  \`notices\`. Pass it on to the person: exported MetaHuman-derived files may only be
  used under those terms.
- \`session.save --path look.exhuman\` saves a project; \`session.open --path\` reopens it.

## Errors

Errors are {"error":{"code","message","hint"}} with exit code 1 (2 for invalid input
or unknown command). Codes: invalid_input, unknown_command, no_session, session_exists,
session_busy, page_crashed, engine_error, unavailable, not_found, setup_required,
terms_required, daemon_unreachable, unauthorized, internal. Read the hint; it names the
command that fixes the problem. \`unavailable\` means the editor cannot do that here
(for example cloth settling needs the native solver) — do not retry.

## Output

JSON on stdout when piped or with --json (\`--compact\` for one line); readable text on
a terminal. \`exh <command> --help\` shows options; \`exh describe <command>\` gives JSON
schemas and examples. Commands also accept \`exh body set\` for \`exh body.set\`.
`

export function guideText(topic?: string): string {
  if (!topic) return GUIDE.trim()
  const sections = GUIDE.split(/\n(?=## )/)
  const needle = topic.toLowerCase()
  const hits = sections.slice(1).filter(s => s.split('\n')[0]!.toLowerCase().includes(needle))
  const found = hits.length ? hits : sections.slice(1).filter(s => s.toLowerCase().includes(needle))
  if (!found.length) {
    const headings = sections
      .slice(1)
      .map(s => s.split('\n')[0]!.replace('## ', ''))
      .join(', ')
    return `No guide section matches "${topic}". Sections: ${headings}.`
  }
  return found.map(s => s.trim()).join('\n\n')
}
