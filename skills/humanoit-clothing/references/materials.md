# Photographic material review

The target is a garment a viewer could mistake for a photograph, including at close range. A stylized reference can establish the design while a real textile establishes the surface. Judge the actual moving, lit editor asset. A convincing flat texture or a successful fit test proves only part of the result.

## Before modeling

Make a short inventory by region. Identify the weave or knit, thickness, yarn direction, measurable repeat, dye variation, wear, light transmission and highlight width. Separate findings from guesses. Trace what happens at seams, specular edges, folds and contact patches. Get the large silhouette and intermediate folds right in neutral light first.

| Material | Evidence to reproduce |
| --- | --- |
| Knit, jersey and fleece | Count ribs or stitches over a known width. Turn grain with sleeves and cuffs. Keep V loops, twist, pilling and grazing fuzz at different scales. |
| Denim, flannel and checks | Align directional twill, nap and woven color at the panel scale. Keep abrasion on exposed threads, knees and raised seams. Cut pockets on the correct grain. |
| Lace, mesh and silk | Preserve holes, backing, scallops and strand density in silhouette, transmitted light and shadow. Test depth order and apparent opacity through both sides. |
| Leather, rubber, canvas and metal | Separate pores and flex creases, dull soles, woven uppers, polished bevels and thread. Check that a moving reflection crosses the right surfaces. |

## Generate only the detail that the garment needs

- Model volume, rolled returns, recessed channels and attached hardware that affect the outline or catch light. Use physical panel coordinates in metres for surface detail. Add a region-specific shader response where the standard fabric misses the characteristic behavior. Inspect `src/clothing/night-surface.js`, `shader.js`, `shader-glsl.js` and a matching cut in `night/`.
- Build registered maps from the same swatch. Keep base color free of highlights, use tangent-space OpenGL normals, perceptual roughness (white is rough), and a light map for **local ambient occlusion**. Keep directional illumination, cast shadows and broad folds live. Use linear data for relief, roughness and occlusion. Decode color in sRGB. Validate normal handedness on mirrored and rotated panels.
- If the user requests Nano Banana and authorizes sending a reference, use Humanoit's local Gemini provider from a private authoring process. Check availability via `keyStore().status()` in `services/api-keys.mjs`. Never put a credential in a prompt, log, workspace, URL, client bundle, or agent message. Share a small approved material-only crop and a physical scale. Deduplicate swatches across agents. Keep reference crops, raw output, intermediate maps and proofs outside the checkout.

Example prompt for a single aligned atlas

> Use this sample to infer a [width in mm] swatch of [material and construction]. Return a square 2×2 atlas with four equal, edge-to-edge, pixel-registered views of the same seamless repeat. Upper left is height, white peaks. Upper right is a tangent-space OpenGL +Y normal map. Lower left is grayscale perceptual roughness, white rough. Lower right is the local ambient-occlusion light map, white exposed. Preserve yarn scale, wear and direction. Omit borders, labels, directional shadows, perspective, broad folds, people, seams and graphics.

Inspect every quadrant. Reject wrong material, leaked graphics, obvious repeated blemishes or misplaced channels. For a square atlas use ImageMagick 7 and `node skills/humanoit-clothing/scripts/pack-swatch.mjs /private/input.jpg /private/new.png`. This finds overlapping periods and softens boundaries. It anchors normals to periodic height gradients where generated directions disagree. Output RG encodes tangent slopes about 0.5, B roughness variation about 0.5, A cavity exposure. Check a 3×3 repeat, a flat-lit patch and the actual garment. Rework poor alignment. Preserve the artist's map overrides and the procedural material when the private pack is absent. See [package delivery](packages.md) before installing anything.

## Compare the material on the wearer

1. Put the original beside the dressed editor render at matching scale. Check that the material reads correctly at full length, then inspect the same patch at 1:1. Compare repeat spacing, contrast between ridges and valleys, shadow color and highlight width. A loaded normal map can still leave the chest looking flat. If stitches resolve up close but disappear too early, check scale, filtering and relief at outfit distance.
2. Light the same fixed close-up with diffuse studio light, then a moving or grazing key. Inspect shoulders, bends, cut edges, stitching, hardware and worn areas. Verify maps are sampled. Switch detail off and on at the same exposure to diagnose its contribution. Judge the result against the original. A convincing improvement over the plain shader can still be the wrong fabric.
3. Rotate the model, relax the pose and inspect full length and 1:1 detail. Reject plastic-looking cloth, uniform gloss, oversized grain, sliding texture, baked highlights, tile boundaries, mirrored wear, repeating creases, shimmer, moiré and unnaturally sharp contact shadows. Check the standard scene again. Make a specific correction for each visible problem and repeat.
4. Apply the [visual acceptance criteria](../SKILL.md#who-can-accept-the-work) to the final material in every affected look. Identify which maps were active. If a private pack changes the appearance, review the included version separately before claiming the same quality for it. Keep private proof separate from cleared library thumbnails and verify exported appearance separately if requested.
