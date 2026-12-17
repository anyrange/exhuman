#!/bin/sh
# The same task as one atomic `exh run` batch (task.json) after opening the session.
set -e
exh --session task session.open --preset asian --replace
exh --session task run "$(dirname "$0")/task.json"
