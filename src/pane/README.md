# pane

Opens a [Rex](https://www.superlogical.com/rex/docs) pane that follows a long
job, beside the pane you are in, and never takes the cursor.

```
pane deploy <host>         open a pane that follows <host>'s deploy
pane watch deploy <host>   follow it right here, without a pane
pane doctor                check what pane needs, likeliest problem first
```

The pane only watches. It starts nothing, and closing it stops nothing. Whether
a deploy worked is `fleet-deploy`'s to say, by its own exit status.

## What it does

- **Where it opens.** Alone in the tab, your pane gets a neighbor on its right.
  In a tab that is already split, the new one opens above yours. Never below.
  Panes that `pane` opened are left out of that count.
- **What it shows.** The deploy that is running, from its first line. With none
  running it says so and waits for the next one.
- **How it ends.** After a deploy that worked it closes, following a short pause.
  After one that failed it stays, and shows the next try in the same place.
- **Asking twice.** A pane that is still watching is left alone, and `pane` says
  which tab it is in. One whose watching ended is replaced, also during the
  pause before it closes.
- **Which hosts.** The ones `fleet-deploy` knows. Any other name is refused,
  because systemd would accept it and wait forever. A new host is added to the
  list in `src/cli/src/command.ts`.
- **A dropped connection.** It carries on from the last line it showed. After
  five minutes without an answer it stops and says that it lost the host, which
  is not the same as a failed deploy.

## How it knows

A deploy of any host runs on vik as the systemd unit `fleet-deploy@<host>`.
`pane` reads that unit's journal over ssh. The result is systemd's own record
that the start job ended, checked to have come from process 1, and never a word
found in the log.

Log text is written by other programs, so only colors reach the terminal. Other
control sequences could move the cursor, set the title or fill the clipboard.

## Who may do what

- **Who is asking:** whoever runs the command. It has no identity of its own.
- **What proves it:** your ssh key to vik, and Rex's own local socket.
- **What they may do:** whatever that account could already read. `pane` sends
  vik two read-only commands and asks for no `sudo`.

## When it does not work

Run `pane doctor`. The log is `~/.local/state/pane/pane.log`, and holds what was
opened, what was watched and how it ended, but no deploy output.

## Why TypeScript

Following a job across dropped connections, and telling one run's lines from
another's, is logic with a deadline in it. This repository tests and ships
TypeScript, and the plugin already carries its tools as Node programs.
