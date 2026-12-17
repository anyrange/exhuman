---
name: humanoit-clothing
description: Create, coordinate or review editable Humanoit clothing, footwear and accessories. Judge photographic fidelity against references in the 3D editor and deliver through Clothing → Library and the appropriate package path.
---

# Make clothing for Humanoit

## Visual acceptance comes first

**“Unapologetic perfection for every pixel.”** Could you believe this is a photograph of **that exact garment**, both at full length and up close? If you can point to a visible mismatch in the clothing, reject the pass. If you can tell it's a game asset from the fabric, folds or edges, reject it even when the cut matches. “The general idea is correct,” “much improved” and “no major blockers” all fall short. Catch the problem before the user has to point it out.

**Give every maker this brief, with the original images and the specific piece filled in.**

> Make **[piece]** for **[wearer and look]** from **[reference or brief]**. Open every relevant original yourself. Identify what makes this particular piece unmistakable. Match **[defining features]** exactly. After each significant change, put the actual Humanoit render beside the original at the same angle and scale. Ask “Why isn't it exact?” Fix the largest difference, render again and check the other views. Keep going down to the smallest visible difference. Return the matched views and the least convincing close-up. A working implementation is only a candidate.

Use Sand crop top and Sand track shorts as a benchmark for care. Choose construction and physics separately for each piece. Even a basic or a stylized design needs convincing real materials. For a text-only brief, define the intended fit, fabric and distinctive construction first. Label assumptions about unseen details.

### Reject these near misses

| Check against the original | Reject even when other checks pass |
| --- | --- |
| **Shape and weight** | A sweater follows the torso like a shell, the sleeves bunch in the wrong places, or the hem stands away instead of settling. Compare the negative space under the arms and the waist, seat and ankle profiles. |
| **Construction and thickness** | The shorts have the right outline but a paper-thin hem. The beanie has a turned cuff but the wrong crown, tilt or thickness. Follow the edge in profile and check what casts the shadow. |
| **Fabric and light** | The sweater reads smooth at outfit scale. Count ribs across the same span and compare groove depth under raking light. Check the hat separately. Its ribs may be wider and deeper. Reject denim with the wrong wash or wear, and leather missing deep darks or localized shine. |
| **Smaller and reused pieces** | A sneaker lies flat where the toe should lift, the sole has the wrong curve, the glasses have the wrong rim shape, or reused stockings are too light. Inspect in profile and tune each instance in its outfit. |

For each piece, check shape, construction, color and light response separately. Measure what the image supports. Compare the same landmarks, repeat counts and rendered color patches side by side. A close average cannot excuse a visibly wrong region.

## Read the garment and check the result

1. **Match the view.** Use the requested character or a fresh Petite (`asian`) in an isolated project. Match pose, perspective, crop and lighting as closely as possible. Keep that camera fixed for iterations. Compare full silhouettes first, then equal-scale crops. Also check the usual Studio lighting.
2. **Trace each edge.** Follow it through every turn. Which panel continues, which ends, which passes underneath? Where does the cloth grip, bridge or hang free? Mark landmarks such as shoulder, waist, cuff and hem relative to the body. Fix the pattern and local ease before adding detail. Preserve intentional fullness. Remove unexplained bulk, floating fabric, sag and bunching at their source.
3. **Build the visible structure.** Model thickness wherever it changes the outline, overlap, highlight or contact shadow. Use the finished panel edge to place returns, binding, stitch channels and hardware. Keep fine grain in the material. Remove dark lines, symmetric joins or repetitive wrinkles the reference doesn't show. Place folds where tension, compression or gravity explains them.
4. **Match color under light.** Sample corresponding rendered midtone patches away from highlights and seams. Check trim, shadows and grazing highlights separately. Tune base color, roughness, sheen, grain scale and normal strength against those views. A matching swatch can still look like the wrong textile. Preserve the scene and the wearer's body.
5. **Try to break the fit.** Inspect front, both sides, rear and close oblique views. Rotate through joins, relax the pose, bend the relevant joints and change a relevant body measurement. Inspect during drag and after refit. Check for clipping, open seams, detached trim or folds that collapse. Recheck the original view after every correction.

**Sand example.** In profile, the front leg binding sweeps up into the snap strip. The back hem ends underneath. Two mirrored strips missed that construction. The rolled lip and recessed stitching need to catch light edge-on. The rear panel also needed less length under the seat while retaining the front folds. For a loose coat, the equivalent check might be how the lapel rolls over the facing while the hem hangs clear.

## Who can accept the work

Use [Photographic material review](references/materials.md) for every garment, shoe and accessory. It covers Nano Banana swatches, normal, roughness and occlusion maps, tile processing and the visual acceptance checks.

Before splitting work, compare the originals for duplicates and true variations. A loose hem and a half tuck may share one cut. Record what changes per look. Give each maker and critic the skill, relevant views, wearer, pose, adjacent layers and material targets. Assign file ownership, shared swatches, integration and packaging once. If feedback changes the brief, update everyone affected and reopen earlier decisions.

1. **Maker** — Reject your own visible misses. If a shared shader, cut or solver prevents a match, show the lead the failing crop and request the specific change. Keep working on the rest. Never lower the bar to fit a file assignment.
2. **Independent critic in parallel work** — Inspect the originals and candidate images before reading the maker's assessment. Give a verdict for each piece. For each miss, name the view, what the original does, what the render does and what must change. Recheck the same crop after correction. A maker cannot approve their own submission.
3. **Lead** — Personally open the matched images for **every look** in the final editor configuration. Inspect the complete dressed wearer, including hair contact, accessories, layers, hosiery, soles and relaxed limbs. Zoom into the weakest detail of each piece. Send every remaining miss back, including ones the critic missed. Recheck affected looks after integration, map changes or a new solve. When working solo, perform a fresh critical review yourself.

Keep a short private record per piece with the comparison, defect, correction and new evidence. One outstanding piece keeps the look open. Tests, zero collisions, loaded maps, elapsed time and iteration counts never confer visual approval.

- **REWORK** — A visible discrepancy remains. Correct it and repeat the comparison.
- **UNVERIFIED** — Get the missing view, solve or review. If a concrete blocker survives the available fixes, show the evidence and report the work as unfinished.
- **PASS** — The lead has inspected the final evidence, rechecked every reported defect and can find no visible discrepancy in the requested clothing.

## Build in the editor

In `src/clothing/`, inspect the nearest working garment before adding a new type.

- **Choose the cut.** Reuse an existing type for a preset variation. For new geometry, declare a stable template in `definitions.js`. Follow `layers.js` into the appropriate constructor shared by editing and motion. Use `loose` for sewn patterns, `fitted` for body-following bands or hosiery, `tailored` for constructed panels, and `couture` for custom draped assemblies.
- **Prove the drape.** Where gravity defines the shape, run the appropriate cloth solve. In `tailored.js`, `stretchFit: true` bypasses `restFit` and disables `bakeInput`. Check cut support in `scripts/cloth-bake/solve.py` and verify the editor applied the NeDO result for the current cut, wearer and pose. Compare the shoulders, cuffs and hem before and after settling. Check contact with the layers underneath. A sweater can clear the body and still cut through the skirt.
- **Check the actual device.** On Apple silicon, test Metal first. Pattern garments and tailored pullovers have separate probes. For `knitCrew` and `hoodie`, inspect `stats.optimizer`, the number of steps and support crossings. “Metal + CPU” runs the learned update on Metal with CPU contacts. Rebuild once to exclude a cache hit. Record a fallback or failed probe honestly. Preserve authored drapes when changing devices.
- **Inspect the frames between keys.** Test static, relaxed, moving and seated poses, including the unbaked fit. On a 50-key cycle, inspect the 100 intermediate frames at thirds as well as the keys for crossings, seam gaps and flipped triangles. Recheck the decoded, quantized output. Report the poses and cadence you actually tested.
- **For stretch tailoring**, follow `sand-top.js`, `sand-shorts.js` and `sand-finish.js`. Scale from wearer landmarks, sew shared edges while retaining panel UVs, settle against the body, then add trim. Register in `stretchCuts` in `stretch-fit.js`. Keep topology stable and supply UVs and occlusion. The refit worker receives reduced body data and region fit settings only. Check `tailored.js` before depending on other inputs.
- **Keep it editable.** Match mesh group names to regions in `wardrobe.js`. Define material defaults and fit ranges there and expose controls in `panel-fields.js`. Inspect the Sand-specific branches in `baseRegions`, `shader.js` and the inspector. A new stretch type can accidentally inherit shorts defaults. Test that controls change the render and Reset restores the design.
- **Make it wearable.** In `atelier.js` keep `configure` and `presetRegions` consistent. Check `outsideIn` and `alternatives` in both insertion orders. Hide conflicting pieces without discarding edits. Check top switching in `panel.js` and `outfits.js`. Use `coverage` in `definitions.js` to suppress only the corresponding painted layer while worn.

## Deliver and verify

For included presets, add a stable `{id, type, name}` to [starter.garments](../../src/content/starter.js). Keep the preset ID distinct from each worn instance ID. Review the Starter revision and update the inventory test in `tests/platform/content.test.mjs`. Leave `petite.outfit` and existing projects alone unless a default change was requested. Supply a cleared garment preview at `public/thumbs/garments/<type>.webp` and list it in `services/web-assets.txt`. For After Hours, use the preset ID for variation thumbnails and supply a separate garment-only card for each featured look.

**Photograph the actual 3D garment for the Library.** Use the [offline card studio](../../scripts/clothing-cards/studio.mjs) with its synthetic fitting stand and cleared procedural finishes. Add new IDs and camera angles as needed. Run `node scripts/clothing-cards/render.mjs <preset-id> <look-id>` with Chrome installed. Use `CARD_OUTPUT` for drafts. Check the three-quarter and `-side.webp` views at full size and at card size, including the silhouette, opening, sleeve hang, hardware, shadows and small details. Reject flat silhouettes, drawn substitutes, clipped hems and floating soles. List both files in the web allowlist. Keep private packs, bodies and reference pixels out of these renders.

**Time the first wear and a repeat wear.** Test a cold click, pause on the card, try it again, then switch rapidly between two choices. Verify that hovering and keyboard focus only change the preview and the last selection wins. Watch for blocked input, repeated shader compilation, repeated map downloads and full fits after a dye change. Compare geometry and rendered detail with the direct fit across poses. Separate time to show the piece from time to settle the cloth. Never simplify a material or skip collision or drape checks for a faster preview.

For optional data, downloadable collections, accessories or external inputs, read [Package delivery](references/packages.md) before choosing a format. Follow [repository rules](../../AGENTS.md) for all assets, including previews.

Exercise **Clothing → Library** in the real editor. Add, edit, duplicate, hide, swap, reset, save and reopen. Verify the card, layer order, retained edits and **Settings → Integrations → Packages** listing. Use [Sand tests](../../tests/clothing/sand.test.mjs) and [inspector QA](../../scripts/qa/clothing-panel.mjs) as examples. Add a regression for the distinctive risk, such as measured clearance in a specific region. Sand's fit tolerance applies only to its cut.

Run the new garment's tests alongside the baseline below. The Sand tests need local character files.

```sh
node --test --test-concurrency=1 tests/clothing/definitions.test.mjs tests/clothing/outfits.test.mjs tests/clothing/sand.test.mjs tests/clothing/accessories.test.mjs tests/platform/content.test.mjs
```

Show the original and final editor render side by side for each supplied view, plus the hardest detail at equal scale, privately. Separate the visual verdict from technical checks, untested cases and delivery status (local, included or published). Never present known visual failures as ready with caveats. Keep references and working renders outside Git and release artifacts. Clean only your own scratch files.
