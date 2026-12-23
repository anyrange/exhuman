# Licenses

The [MIT License](LICENSE) covers original Humanoit code and documentation, including the editor and Companion, and exhuman's additions (see [NOTICE](NOTICE)). It also covers the three Soft Porcelain v1 texture maps listed below. For these maps, “Software” in the license includes the PNG files. Keep the copyright and permission notices when distributing copies or substantial portions of the code or maps.

Except for the three Soft Porcelain maps, the grant excludes models, data, artwork and media. It also excludes third-party material, branding, private inputs and material pending rights review. Check the terms below for each component you use or distribute, including any assets embedded in an export. See the [editor credits](packages/engine/public/licenses/index.html) for the notices included in the web build.

## Code and runtimes supplied with the editor

| Component and scope | License or notice |
| --- | --- |
| AnyHair solver in `packages/engine/public/hair-solver/`, plus `alembicExport.ts` and `types.ts` in `packages/engine/src/hair-studio/` | [Apache 2.0](packages/engine/public/hair-solver/LICENSE) and [DSH Studio notice](packages/engine/public/hair-solver/NOTICE.txt) |
| Browser WebAssembly dependencies of the AnyHair solver | [Native dependencies](packages/engine/public/licenses/Native-Web.txt) |
| Bundled packages and fonts | [Dependency licenses](packages/engine/public/licenses/Dependencies.txt) |

The npm package installs its Node dependencies from the registry with their own licenses. One of them carries other code inside: [`quickjs-wasi`](https://github.com/vercel-labs/quickjs-wasi) (MIT, Copyright (c) 2026 Vercel, Inc.), the sandbox of `exh run`, contains [QuickJS-ng](https://github.com/quickjs-ng/quickjs) compiled to WebAssembly, under the [same MIT terms](#quickjs-ng).

exhuman does not ship Companion. The MIT and zlib notices for the pako compressor, which `packages/setup` uses, are in the [dependency licenses](packages/engine/public/licenses/Dependencies.txt).

## Local inputs

exhuman does not ship Humanoit's photo hair generation (SAFE-Hair), speech or cloth baking. Their rows stay below for reference, with the terms that apply if you install them for the upstream editor.

| Package or input | License or notice |
| --- | --- |
| Humanoit Starter v3 | Built-in Humanoit preset code for Petite, Neutral, 32 clothing presets and six After Hours looks. Character data and optional fabric maps remain separate. |
| Silver jewelry v1 | Included procedural accessory recipes and editor previews. The reference photograph and character data are excluded. User-created packages retain their own terms. |
| Sora 05 v1 | Humanoit face controls and appearance maps, including generated lip detail. No reference photographs, preview, project or character mesh. See [content terms](packages/engine/public/licenses/index.html#library). |
| Shadow Blonde · Layered Waves v1 | Humanoit procedural curves, artist edits and mannequin preview. The original strand file was reproduced from authored lock paths without the portrait solver. See [content terms](packages/engine/public/licenses/index.html#library). |
| Soft Porcelain v1 | [MIT License](LICENSE) for `color.png`, `gray.png` and `normal.png` in `Addons/skin/porcelain/`. You may use, modify and redistribute these maps, including commercially and outside Humanoit. The reference photo and character model are excluded. |
| Character models, rig data and textures | [Publisher terms](packages/engine/public/licenses/Unreal-Engine.txt) and [OpenRigLogic license](packages/engine/public/licenses/OpenRigLogic.txt) for the corresponding components. |
| Momentum Human Rig, pose data and studio maps | [Apache 2.0](packages/engine/public/body/LICENSE.txt) and [Meta notice](packages/engine/public/body/NOTICE.txt) |
| Photo hair generation with SAFE-Hair | The [model and reference data licenses](packages/engine/public/licenses/SAFE-Hair.txt) limit this combination to internal noncommercial research. Companion downloads these inputs separately. |
| Face and pose landmark models | [MediaPipe model sources and notices](packages/engine/public/licenses/MediaPipe.txt) |
| Locally converted facial anatomy | [BodyParts3D, CC BY 4.0](packages/engine/public/licenses/BodyParts3D.txt) · [20130619 archive](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20130619/) |
| Locally converted lip detail | [Infinite 3D Head Scan, CC BY 3.0](packages/engine/public/licenses/LipScan.txt) |
| Local Stocking detail package in `Addons/stockings` and associated behavior | Adapted from Sakura Rabbit’s updated Stocking Tears project. Sources include `Wazi_Normal_Tension.psd`, `Fabric_Linen_Normal.png`, the `Resources/dong` stocking masks, the pull and contour scripts and the tear and fabric shaders. Third-party material. Distribution pending review. |
| Local After Hours textile detail v1 in `Addons/textiles` | Private material maps generated with Google Nano Banana from user-provided fabric samples. [Gemini API terms](https://ai.google.dev/gemini-api/terms) and the source owners’ rights apply. The references, generated images and derivatives have no redistribution clearance and are excluded from the source, web build and Companion installer. |
| MetaHuman Speech models and face mapping | Check the agreement supplied with the local speech package, including [publisher terms](packages/engine/public/licenses/Unreal-Engine.txt) for covered technology. |
| Cloth baking | The separately installed [NeDO Blender integration](https://github.com/Ni-zav/nedo-blender/blob/50feb2ca5fa6e9c20010ca0a78c32f7b3c757720/THIRD_PARTY_NOTICES.md) uses GPL-3.0-or-later and documents Apache-2.0 upstream components. [NeDO-Metal](https://github.com/eDeveloperOZ/NeDO-Metal/blob/6322482fb651c9f0c5016c982587b8d3acc442a2/LICENSE) uses Apache 2.0. |

## Ideas and documentation

The guides in [`docs/internals`](docs/internals) and parts of the workspace setup (the strict TypeScript base, the Effect conventions, the Vite+ tasks) follow [t3code](https://github.com/pingdotgg/t3code). Wherever its text or configuration remains, this notice applies:

```text
MIT License

Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### QuickJS-ng

The JavaScript engine inside `quickjs-wasi`:

```text
The MIT License (MIT)

Copyright (c) 2017-2024 Fabrice Bellard
Copyright (c) 2017-2024 Charlie Gordon
Copyright (c) 2023-2025 Ben Noordhuis
Copyright (c) 2023-2025 Saúl Ibarra Corretgé

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
