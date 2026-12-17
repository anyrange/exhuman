Humanoit Companion for Windows

Start and connect
1. Choose Extract All on the ZIP. Keep the extracted files together.
2. Double-click Start Humanoit Companion.cmd. Leave its window open.
3. In the Humanoit editor, choose Connect. Allow local network access if
   prompted. Check the address in the popup and approve only your editor.

Stop and remove
Press Ctrl+C in the companion window or close it. Starting again requires
a new connection. To remove the portable app, delete its extracted folder.
It runs as your user, with its own copy of Node.js. It installs no service.

Optional portrait hair generation (Windows 10 or later, x64)
Connect the editor and open Settings > Integrations > Companion. Choose
Set up hair generation. Review the research-only terms and download sizes
before starting. Python and the required models install in a separate
folder under %LOCALAPPDATA%\Humanoit\safe-hair. Keep Companion running
while it installs and tests the models. Compatible NVIDIA systems can
use CUDA. Other supported systems use the CPU. See the SAFE-Hair notice
in public\licenses for usage restrictions and credits.

Optional cloth baking (Windows x64)
Skip this step if you do not need cloth simulation. Setup requires internet
access, Git for Windows, uv and the Desktop development with C++ workload
in Visual Studio Build Tools, including the Windows SDK.

  https://git-scm.com/download/win
  https://docs.astral.sh/uv/getting-started/installation/
  https://visualstudio.microsoft.com/downloads/#build-tools-for-visual-studio-2022

Close the companion and double-click Set Up Cloth Baking.cmd once. Confirm
the download and leave the window open while it installs Python 3.12,
NeDO and its dependencies. Setup tests the CPU solver and selects CUDA
for garments when the local test succeeds. Other PCs can use CPU mode.
When the checks finish, start the companion and connect again.

The optional solver files stay under %LOCALAPPDATA%\Humanoit\cloth-bake
unless you set FORMA_NEDO_HOME. Keep them when updating the portable app.
Python and compiler caches are separate. Removing the portable app leaves
your solver files, project data and settings in place.
