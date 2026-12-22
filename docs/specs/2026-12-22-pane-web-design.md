# pane: web pages, apps and answers

**Status:** Draft, for review
**Date:** 2026-12-22
**A-Level:** A3

## Goal

An agent can put a real page in a Rex pane beside the person it works with, both
can look at the same page, and the person can answer by clicking.

Three commands join `pane deploy`:

| Command             | What it does                                                   |
| ------------------- | -------------------------------------------------------------- |
| `pane web <url>`    | shows a web page in a pane                                     |
| `pane app <path>`   | starts a project and shows it                                  |
| `pane ask <folder>` | shows a page the agent wrote, and prints what the person chose |

A fourth, `pane look`, gives the agent a picture of what a pane is showing.

## Why in Rex

- A pane belongs to Rex. It stays when the agent's session restarts.
- It is a command, so any agent can use it.
- Anything that runs in a browser fits.

Rex has no web pane. Its documentation says a block is always a terminal. It does
answer yes to the Kitty graphics protocol and to mouse reports in pixels, which
the documentation does not mention. Both were asked of Rex 1.0.1 on 2026-12-22.

## What the test showed

A throwaway test ran a hidden Chrome, drew its screen in a pane, and sent mouse
and keys back. Matt used it: the first round was choppy, the second "pretty clean".
Pane of 2884 by 868 pixels, page with one moving ball:

|                             | Every frame sharp | Half size while moving, sharp when still |
| --------------------------- | ----------------- | ---------------------------------------- |
| Frames a second             | 54 to 60          | 46 to 60                                 |
| Data to the terminal        | about 9 MB/s      | about 4.5 MB/s                           |
| CPU, Rex                    | 192%              | 82%                                      |
| CPU, Chrome and our program | 90%               | 36%                                      |
| Page not changing           | about 0           | no frames                                |

- Rex took 10 ms to accept a sharp picture and 3 ms for a half size one, in a
  pane half that wide.
- Memory was about 1.1 GB in the first round, nearly all of it Chrome.
- One scroll tick has to move the page by one terminal line. At 60 pixels a tick
  it jerked at any frame rate.
- A new pane says it is 80 by 24 until Rex has laid it out. Measure until the size
  holds still, because Chrome's scale is fixed when it starts.

Not tested: copying text out, links that open a new tab, file pickers, a pane
served by a Rex on another machine.

## `pane web <url>`

**Drawing.** One frame in flight: the next is asked for when the terminal has
taken the last. Half size after 6 frames within 250 ms or on any scroll, sharp
after 180 ms of quiet. A blinking caret is two frames a second and stays sharp.

**Keys.** The page gets every key but these:

| Key    | Does                                                                       |
| ------ | -------------------------------------------------------------------------- |
| Ctrl+Q | quits                                                                      |
| Ctrl+R | reloads                                                                    |
| Ctrl+O | opens the page in the person's own browser, with `rex open`                |
| Ctrl+C | copies the page's selection. With nothing selected, says that Ctrl+Q quits |

A link that wants a new tab opens in the same pane. Downloads are refused, and
the status line says so. The last row shows the address and those keys.

**Where it opens.** Where `pane deploy` would: right of a pane that is alone,
otherwise above, never below, and the cursor stays where it was. `pane web` with
the address of a pane already open says which tab it is in.

**What goes in the terminal.** The page arrives as a picture, so nothing it says
can move the cursor or fill the clipboard. Its title and address are the only
text we print, and they go through the same filter as deploy logs.

## `pane app <path>`

1. Reads `package.json` for a `dev` script and the lockfile for the package
   manager.
2. Starts the script and watches its output for the first loopback address.
3. Opens that address as `pane web` does.

`--url` names the address when the script does not print one. `--script` names
another script. `--terminal` runs the project in the pane itself, for a program
that draws its own terminal screen. We ask for that and do not guess it.

The server is a child of the pane and stops with it, along with everything it
started: the whole process group is stopped. If it stops first, or prints
no address in 30 seconds, the pane shows the end of its output and what to try.

This runs the project's own code as the person. The path has to be inside a
folder named in the config, `~/code` to begin with, and a downloads folder does
not belong there. It never installs dependencies: when they are missing it says
which command to run.

## `pane look`

`pane look [pane]` saves a sharp picture of the page, and prints its path, the
address, and errors from the page's console. The agent sees what the person sees,
including what they typed or scrolled to.

It refuses while a password field has the focus, and says why.

It asks the running pane over a Unix socket in `~/.local/state/pane/`, mode 0600.
The browser opens no debugging port: we drive it through a pipe.

## `pane ask <folder>`

The agent writes a small page, runs `pane ask`, and goes on. When the person
answers, the command prints one line of JSON and ends, which wakes the agent.

The page calls `pane.answer(value)`. Any JSON up to 64 KB is an answer. The first
one counts and the pane closes.

| How it ended         | Prints                                             | Exit |
| -------------------- | -------------------------------------------------- | ---- |
| answered             | `{"status":"answered","value":...,"proof":"none"}` | 0    |
| the person closed it | `{"status":"closed"}`                              | 3    |
| `--timeout` ran out  | `{"status":"timed-out"}`                           | 4    |

There is no time limit unless one is given.

`"proof":"none"` is there for the program that reads the line later and has not
read this document.

**The page is sealed.** `pane` reads the folder once, at the start, and serves that
copy on loopback, on a free port, behind a random path. The server refuses a
request whose Host header is not its own. `pane.answer` exists in the main frame
of such a page only, and never in `pane web` or `pane app`.

A content security policy alone does not seal it. Chrome 159, asked on 2026-12-22
to reach another address of the same Mac:

| Chrome has                                                                   | What got out                                       |
| ---------------------------------------------------------------------------- | -------------------------------------------------- |
| nothing                                                                      | image, fetch, beacon, prefetch, navigation, WebRTC |
| the policy, `default-src 'self'`                                             | navigation, WebRTC                                 |
| the policy with `webrtc 'block'`                                             | navigation, WebRTC                                 |
| the policy, and `--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"` | WebRTC                                             |
| both, and `--webrtc-ip-handling-policy=disable_non_proxied_udp`              | nothing                                            |

So all three are used. The older spelling, `--force-webrtc-ip-handling-policy`, is
accepted and does nothing. WebRTC over TCP was not tried. Chrome updates itself, so
this table is a test in the suite and not a fact we rely on, and `pane doctor` runs
it. A `pane ask` that finds a way out does not start.

### An answer is a choice, never an approval

Any program that can reach the person's Rex socket can type and click in any
pane. That includes the agent that opened it. We tried it: a click and a "yes"
sent with `rex send` reached the pane's program with nothing to mark them as sent.

So an answer says "this is what was picked". It does not say who picked it, and
nothing may treat it as permission. Merging, deploying, deleting and sending keep
asking where they ask today: in the session, or with a Touch ID.

Good uses: pick one of three designs, order a list, mark the lines of a diff worth
talking about, fill in a form.

**An approval page is never opened in a pane**, whatever it looks like. An approval
needs proof of a person that a program cannot send. That belongs to the permission
resolver in box.provisioning, which reads no pane, chat or answer.

## Security

|                    | Who is asking           | What proves it                          | What they may do                            |
| ------------------ | ----------------------- | --------------------------------------- | ------------------------------------------- |
| Command            | whoever runs it         | the account, and Rex's own local socket | open and close panes                        |
| Page in `pane web` | an outside site         | nothing                                 | draw in its own browser                     |
| Page in `pane app` | a project we trust      | its path is in the config               | the same, and its server runs as the person |
| Page in `pane ask` | the agent that wrote it | the random path                         | the same, and answer once                   |
| `pane look`        | the same account        | the socket's file mode                  | read the page                               |

- **Signing in inside a pane shares that login with every program that can reach the
  person's Rex socket.** It can click there as the person, so a Merge button on a
  signed-in page is an approval by click. This holds for `pane web` and `pane app`.
  The status line says so when a page has a password field, and Ctrl+O is the way
  to do it in the person's own browser instead.
- **The browser has a throwaway profile**, removed when the pane closes. It never
  sees the person's cookies, passwords or extensions, and a login made there ends
  with the pane.
- **Nothing listens beyond loopback.**
- **Text from a page is data.** What `pane look` or an answer brings back from an
  outside page may hold instructions. An agent does not follow them.

## Observability

`~/.local/state/pane/pane.log`, as today. One record each for: opened, browser
started, page loaded or failed, size changed, answered or closed, ended and why.
While frames are drawn, one record every 10 seconds with frames a second, slowest
frame and data sent. Never a page's text, an answer's value, or an address's query
string, which can carry a token.

`pane doctor` gains, likeliest first: this is a Rex pane, Rex answers yes
to pictures and to pixel mouse reports, a Chrome starts and draws one frame, a
sealed page stays sealed, and no profile is left behind by a pane that died.
Starting it matters: Chrome updates itself while our library is pinned.

## What we use and what we write

- **Playwright** (`playwright-core`) starts the installed Chrome, owns the pipe and
  the profile, and cleans up after a crash. Those are the parts that go wrong.
  Version 1.66.1 is 13 MB unpacked with no dependencies of its own, and the plugin
  has to carry it. `puppeteer-core` is the runner-up.
- **One part we still speak ourselves:** the stream of pictures, through
  Playwright's raw protocol session. The ADR names those calls.
- **We write** when to draw soft or sharp, where a pane opens, and the rules for
  answers.
- **Owed before phase 1: an ADR** on that stream and on the terminal side, which is one drawing
  command and the reading of mouse reports and keys. Those are published formats,
  so the default is a library. `@opentui/core` and `terminal-kit` are the ones to
  try, against pixel mouse reports first.

TypeScript, because it owns deadlines and the rest of `pane` is.

## Order of work

Each phase ships with its security and its log records.

1. **`pane web` and `pane look`.**
2. **`pane ask`.** Smaller than `pane app`, and no outside code runs.
3. **`pane app`.**
4. **An experiment: vik's Rex.** The pane would outlive the laptop's sleep. Vik
   needs a browser from Nix, and pictures over that connection are untested.

Round trips to reality:

1. `playwright-core` drives the same Chrome at the same frame rate, and the plugin
   can carry it, on the Node that `pane` runs on.
2. A library reads pixel mouse reports in Rex, or the ADR says why we do.
3. Matt uses `pane web` on a real page of ours. **Needs Matt.**
4. Matt answers a real question through `pane ask`. **Needs Matt.**
5. `pane app` starts three of our projects as they are.
6. Pictures from vik's Rex. **Needs Matt**, to look.

## Testing

- When to draw soft, coalescing of scroll ticks, key and mouse reading, finding an
  address in a server's output, and refusals of paths: plain tests, no browser.
- With the real Chrome and a pretend terminal: a click lands, typing arrives, the
  picture has the pane's size, and the profile is gone afterward, also after a
  crash.
- `pane ask`: each row of the table above, seen getting out first and then not. A
  page cannot answer twice or answer from a frame, and a file changed after the
  start is not served.
- By eye, in Rex: smoothness. No test can say that.

## Questions for Matt

1. **Logins.** This draft gives a fresh browser each time and keeps no profile.
   Delamain and Brendan both recommend it, for the reason in Security. The price is
   signing in to Grafana again each time, or using Ctrl+O. Agreed?
2. **Order.** `pane ask` now comes before `pane app`. Agreed?

Reviewed by Delamain on 2026-12-22, whose findings are in the text.
