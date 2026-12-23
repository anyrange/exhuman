---
'@anyrange/exhuman': minor
---

`exh face.compare face.png turnaround.png` shows how much a character's face looks like the person: it finds from where each picture was taken, draws the character from there with its hair and clothes, and puts both side by side at the same size. `off` lists how far each feature is off in mm per picture and `mean` sums it up in one number, so an agent can tell whether its last edit made the face more or less like the person. It changes nothing. Lists of pictures on the command line now take parts such as `sheet.png@0,0,0.25,1`, and a list at the end of a command takes all remaining words.
