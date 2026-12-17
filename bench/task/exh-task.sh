#!/bin/sh
# The headline agent task with the exh CLI on a warm (or cold) daemon.
set -e
exh --session task session.open --preset asian --replace
exh --session task body.set height=170 waist=64
exh --session task hair.set Hair_S_Casual --color '#3b2a20'
exh --session task clothing.add hoodie
exh --session task clothing.dye hoodie '#7a2e2e'
exh --session task render front --width 768 --height 1024 --out task.png
exh --session task export glb --out task.glb
