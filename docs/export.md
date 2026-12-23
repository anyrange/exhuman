# Save and export

| Command | Writes | Notes |
| --- | --- | --- |
| `exh session.save hero.exhuman` | Editable project (`.exhuman`, a ZIP) | Reopen with `session.open --path hero.exhuman`; same as `export project` |
| `exh export glb` | Rigged GLB in the current pose | Clothing and baked hair; Y-up, metres; `--resolution` sets texture size (default 2048) |
| `exh export game` | GLB for game engines, one file per level of detail | A-pose, humanoid bones, blendshapes, checked after writing: see [game engines](game-engines.md) |
| `exh export obj` | Surface model (OBJ) | |
| `exh export animation` | Animated GLB with every joint of the rig, face included | `--clips Idle,walk` picks the [clips](animation.md) (default Idle); clothing and baked hair; large, so prefer `export game --clips` for games |
| `exh export csv` | Measurements CSV | Every body measurement, face distances and the survey report |
| `exh export maps` | Material texture ZIP | `--resolution` applies |
| `exh export faceMaps` | Face texture ZIP | |
| `exh export assembly` | ZIP with the GLB, project, measurements, a preview and Creator records | `--resolution` applies |
| `exh render`, `exh render.sheet` | PNG | Any size, named views or an explicit camera; MCP returns the image inline |

Without `--out`, files go to `~/.exhuman/exports/<session>/` and `~/.exhuman/renders/<session>/`.

In the web UI, **Export** in the top bar picks a format and downloads the file.

## Terms

Every export that contains the character (renders, GLBs, maps, projects) is made from Epic Games'
MetaHuman and Unreal Engine content and stays under the **Unreal Engine EULA**. `export` returns
the relevant licence notices in its `notices` field. Check those terms before you publish or share
one.
