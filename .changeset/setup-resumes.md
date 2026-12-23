---
'@anyrange/exhuman': patch
---

`exh setup` continues an interrupted download where it stopped, and Ctrl-C ends it cleanly: the running converter stops and no half-made files stay behind.

Setup no longer looks for the texture decoder in the cache of an older app (`~/Library/Caches/Forma`). It downloads its own copy when it converts files, or uses the one named by `EXH_GROOM_OODLE`.
