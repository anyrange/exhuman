# Agents inside exhuman

exhuman can run the coding agent you already have, so nobody needs a terminal to be helped by one.
It uses Claude Code or Codex as they are installed and signed in on your computer, on your own plan,
through [Nest](https://github.com/anyrange/nest). There is no key to enter and no exhuman account.
Your messages and pictures go to the provider of that agent, and to nobody else.

`exh agent.models` lists what can run. Everything below is also in the web UI (`exh ui`).

## Recreate a person from pictures

```sh
exh --session hero recreate portrait.jpg,front.jpg,side.jpg --height 172 --notes "leave out the glasses"
exh --session hero recreate.status
```

1. One agent studies the pictures: what sets this face, figure, hair and outfit apart, and which view
   each picture shows.
2. Another makes the person in five parts, figure, face, hair, outfit and finish. It starts each with
   what exhuman measures by itself (`exh match`) and goes on by eye.
3. After each part a third agent, which did not make it, compares it with the pictures, scores the
   likeness from 0 to 10 and lists what differs. Under 8 the part is reworked, up to `--rounds` times
   (3), and the best attempt stays.
4. The project and a contact sheet are saved in the exports folder.

It takes a good while and a real share of a plan's limits. Fewer rounds, another `--model` or a lower
`--effort` cost less. It goes on after a restart of the daemon, and waits when a limit is reached.

- `--ask` waits for you after each part: `exh recreate.answer`, or `--change "wider jaw"`.
- `exh agent.send "her nose is narrower" --thread <id>` reaches the agent at work at once.
- `exh agent.stop <id>` stops it. The character stays as it is; `exh snapshot.restore "before recreate"`
  brings back the one from before.

Good pictures decide the result: a sharp, evenly lit portrait from the front, a profile, and the whole
person from the front on a plain background. PNG, JPEG or WebP, up to 3.5 MB each, at most eight.
Only recreate adults, and only people who agreed to it.

## Talk to an agent

```sh
exh --session hero agent.send "Make him look ten years older"
exh agent.read <thread> --wait
```

`agent.list` has the conversations of a session, and `agent.forget` deletes one.

## What it may do

An agent in here has the tools of [`exh mcp`](mcp.md) for the character of its conversation. It has no
shell and no files of yours, cannot open other characters, accept terms or start more agents, and
writes only to exhuman's own folders. Claude Code runs without any tool of its own. Codex cannot give
its own up, so its sandbox holds it to reading, without network. Each edit is an ordinary undo step.

Conversations and copies of the pictures are in `~/.exhuman/agents`.
