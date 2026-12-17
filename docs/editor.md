# Humanoit editor guide

Start with [Run locally](../README.md#run-locally). This walkthrough uses the Petite template, the standard character packages and a desktop mouse or trackpad.

## First launch

Humanoit opens in a browser tab. A second program, Companion, prepares the files the editor needs on your computer. The tab waits for Companion before displaying the character.

If you see **Allow access to Companion**, click **Request access** and choose **Allow** in the browser prompt. This lets the site find Companion on your computer. You’ll approve the connection separately.

1. In the startup window, review **Show command** and run the displayed command in Terminal or PowerShell. **Copy AI instructions** gives the same setup task to a local assistant that can run commands. Leave Companion running.
2. When the status changes to **Companion is running**, choose **Connect**. In the approval window check that the address matches your editor tab before choosing **Allow connection**. Only approve an editor you trust.
3. Review the file list and terms, then choose **Download**. Companion verifies each package and prepares the character locally. If the transfer stops, choose **Download** again to reuse the verified files.

<p align="center"><a href="images/companion.webp"><img src="images/companion.webp" alt="Companion is running and the editor is waiting for Connect" width="680"></a></p>

| If you see… | Try this |
| --- | --- |
| The startup window again | Check the Companion terminal. Restart it with the original command if it stopped. Use **Show install options** to see the command when Companion is already running. |
| A missed prompt or **Access to Companion is blocked** | In Chrome, click the sliders icon beside the site address. Turn on **Apps on device** or open **Site settings** and set **Apps on device** to **Allow**. Return to Humanoit and choose **Check again** if the warning remains. |
| No approval window after clicking **Connect** | Allow pop-ups for the trusted editor address and retry **Connect**. |
| An incomplete download | Open **Settings → Integrations → Packages → Set up editor files**. From the checkout, `npm run packages:check` verifies the installed files. |
| A missing local service | Open **Settings → Integrations → Companion → Check this computer**. See [hardware support and setup](companion.md#what-runs-where) for each service. |

## Find your way around

Choose a tool on the left. Use the viewport to inspect the result and the **Properties** panel on the right to inspect a selection. Press <kbd>I</kbd> and point at the character to find controls for that part of the body. Press <kbd>Esc</kbd> to leave the tool.

| Action | Control |
| --- | --- |
| Pan, orbit, zoom | Drag the background, <kbd>Alt</kbd> + drag, scroll or pinch |
| Front, side, top | <kbd>1</kbd>, <kbd>3</kbd>, <kbd>7</kbd>. Hold <kbd>Shift</kbd> for the opposite view |
| Frame the body, switch projection, maximize the viewport | <kbd>F</kbd>, <kbd>5</kbd>, <kbd>Tab</kbd> |
| Make a small adjustment or enter an exact value | Hold <kbd>Shift</kbd> while dragging a slider or click its number |
| Reset one control | Double-click its label or use the reset arrow |
| Undo, save, save a copy | <kbd>Ctrl</kbd> + <kbd>Z</kbd>, <kbd>Ctrl</kbd> + <kbd>S</kbd>, <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd>. Use <kbd>⌘</kbd> on macOS |

## Shape a face in three views

Choose **Hair → Hairstyle → Bob Straight** and preview **Smile** in **Face → Expression**. Open **Face → Precision → Points → Contour**. Select **Upper cheek · L** with **Mirror** on, then drag the point. Hold <kbd>Shift</kbd> to adjust depth. Keep the camera still and switch shading below the viewport.

<p align="center">
<a href="images/studio.webp"><img src="images/studio.webp" width="32%" alt="Studio view with cheek markers and hair"></a>
<a href="images/clay.webp"><img src="images/clay.webp" width="32%" alt="Clay view of the same expression and cheek contour"></a>
<a href="images/wire.webp"><img src="images/wire.webp" width="32%" alt="Wire view showing the mesh around the cheek and smile"></a>
</p>

**Studio** shows the expression with hair and skin. **Clay** makes it easier to judge cheek volume without color. **Wire** shows how the mesh bends around the mouth. For broader changes, switch to **Face → Sculpt** and <kbd>Alt</kbd>-click a landmark to pin it while moving its neighbors.

## Fit a pair of hands

On a character using the installed character package, open **Hands → Shape → Hand identity**. Choose **Tapered almond** on one side or both. Turn on **Include finger pose** to transfer the gesture too. To inspect the paired pose under its own lighting, choose **Open crossed hands study**. The editor keeps your current project open and adds a new Petite project tab. A standard camera view leaves the portrait crop.

1. Set the bend locations and lengths under the individual finger names. Reduce **Shaft width** to narrow the spaces between joints. Adjust **PIP width** at the middle joint and **DIP width** at the last one. The thumb has one IP joint.
2. Open **Hands → Measure** to compare the joint and shaft widths on the neutral mesh. A ratio of 1.14 means the joint is 14% wider. Selecting a measurement draws its guide on the posed hand. The CSV uses millimetres for widths.
3. Under **Nails**, enable **Raised fingernails**. Set the overall free edge, taper, curvature and finish, then refine each digit separately. **Plate width adjustment** changes the shell without resizing the fingertip. Tilting the plate rolls its sides around the growth axis.
4. In **Hand surface**, enable **Detailed skin** and adjust knuckle contours, tendon response, veins and local warmth. Check the result in Studio light, then turn the hand and flex the fingers to distinguish silhouette changes from reflections.
5. After changing the pose or free edge, use **Hands → Measure → Check nail overlap**. This checks raised plates against one another and the character's skin, excluding each plate's own finger. It reports intersections in the current pose and leaves the geometry unchanged.

**Save current** in the hand library stores a reusable identity on this site. Use **Save project** to keep the arms, camera, light rig and complexion with the hands. The optional Soft Porcelain skin is installed separately through **Settings → Integrations → Packages**.

## Paint a streak of color

To recreate the [two-tone bob](images/hair.webp), choose **Bob Straight** in **Hair → Hairstyle → Library**. Open **Edit hairstyle → Edit** and set **Color** to `#115775`. Choose **Strands → Tint** and set **Accent color** to `#D65BF5`. Start with **Radius** at 52 px and **Strength** at 80%. Click a few neighboring locks. Hold <kbd>Alt</kbd> while dragging to turn the head without painting.

To match a photo, work on the fringe separately or keep a style in your projects folder, see [Edit and reuse a hairstyle](hair.md).

## Dress the character and preview movement

1. Choose **Clothing → Library** and add a **Foldover sweater**. In **Outfit**, select its layer, open **Material → Dye** and try `#C62C57`. Use the eye beside a layer to compare outfits without deleting pieces.
2. To settle the cloth, install the [optional cloth tools](companion.md#optional-models-and-solvers) first. On a supported Mac, run `npm run setup:cloth` from the checkout. With the garment selected, choose **Bake drape**. After a fit change, choose **Rebake**.
3. Open **Animation → Library**, play **Idle**, then pause. Choose **Keep this frame** to save the pose with the character. During a preview, <kbd>Space</kbd> toggles playback and <kbd>Esc</kbd> restores the previous pose.

**Dynamic** plays a five-second standing loop. Humanoit caches the preview in this browser. Click again to resume it or <kbd>Shift</kbd>-click to compute a fresh loop. Changing the dye can reuse a bake. A change to the fit or baked shading can require a new one.

<details>
<summary>How the cloth preview cache works</summary>

The loop interpolates between 50 poses. The sweater runs on the CPU. Pattern garments share a Metal simulation so layers can touch. Changing skirt stiffness can reuse the body motion, sweater and waistband attachments. Body edits reuse a garment simulation only when the solver inputs still match.

Humanoit keeps up to 512 MiB of assembled standing previews and 160 MiB of native cloth results in IndexedDB. Use the same browser profile, host and port to reuse the cache. Clearing site data or changing solver versions can require another bake.

</details>

## Save, rig and export

Use **Save As** to choose a project folder and keep an editable copy before building a rig. The last save becomes the reset point for the project. Use another **Save As** to keep two variations.

- **A posed character for another viewer** — Choose **Export → Rigged model** for a GLB with the visible outfit. The exported mesh keeps the posed fit. Live cloth simulation stays in the editor.
- **A character with motion** — In **Pose → Rigging**, choose **Build rig**. Shape editing locks while the rig is attached. Choose **Portable · 4 weights** for standard Three.js playback. Under **GLB motion**, select a clip and set its range or choose **Use full clip**, then **Export animation rig**. Choose **Remove rig** to edit proportions again.
- **Surface detail** — Choose **Export → Material maps** for face and body PNGs or **Face textures** for the face alone. **Surface model** exports OBJ geometry only.
- **A still image** — Frame the shot, choose the shading mode and click the camera icon above the viewport. **Export → Viewport image** produces the same PNG.

An editable project can include local assets. Review the [component terms](../LICENSES.md) before sharing one.

## Settings and optional tools

Open **Settings** from the project bar or press <kbd>Ctrl</kbd> + <kbd>,</kbd> (<kbd>⌘</kbd> + <kbd>,</kbd> on macOS). Dots mark pages with unsaved changes. **Save** applies them together. **Cancel** restores fabric previews. MCP connections take effect immediately.

- **This browser** remembers overlays, playback, fabric colors and export defaults. Clearing site data also clears cached previews and browser saves. Keep a separate project file.
- **This project** holds camera and body ranges. Use **Save project** to keep them in the file.
- **This computer** holds Companion packages and provider settings. Optional Google and Tripo jobs send selected inputs to those services and can incur charges. Disabling an integration leaves the key stored and does not cancel submitted jobs.

For more, see [voice, portrait hair and solver setup](companion.md#optional-models-and-solvers), [portrait hair usage limits](../public/licenses/SAFE-Hair.txt) and [connecting an MCP assistant](browser-and-mcp.md#try-it-locally).
