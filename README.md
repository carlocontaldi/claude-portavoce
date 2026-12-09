<h1 align="center">
  <img src="assets/portavoce-logo.png" alt="" width="120"><br>
  Claude Portavoce
</h1>

> **por·ta·vo·ce** · Italian /portaˈvotʃe/ (*por-ta-VOH-cheh*) · *noun*, masculine and feminine, plural unchanged
>
> 1. One who speaks on behalf of another person or a group; a spokesperson.
> 2. A megaphone; on ships, a speaking tube that carries the voice from one room to the next.
>
> *From* portare, *to carry, and* voce, *voice.*

<br>

Claude Code stops when a 5-hour, weekly, per-model (Opus, Sonnet, Fable) or spend limit is hit. Claude Portavoce speaks
for it while it can't: it watches the clock for you and sends a push, and an email through ntfy, a minute after each cap
resets (by default), with no terminal or Claude session left open. The message says which caps came back, and whether
another one still holds.

<p align="center">
  <img src="assets/portavoce-banner.png" alt="" width="1280"><br>
</p>

**Token-free.** It makes no model calls: a plain Python process does the waiting, and the hook fires after Claude has
already stopped and prints nothing. It adds nothing to the conversation and costs none of your usage. The `/portavoce`
commands run a local script, also with no model call.

## How it works

1. The plugin's StopFailure hook (it acts on the `rate_limit` error) hands the event to a detached watcher and returns
   at once.
2. The watcher reads the caps from the limit error at the end of the transcript (its `rate_limit_info`, else the `resets
   ... (zone)` time in the message), sleeps until reset + 60 s (or the post-reset delay), then POSTs to
   `ntfy.sh/<topic>`.
3. One watcher runs per reset time. A limit message with no reset time is only logged. A window cap is waited for up to
   8 days, a spend cap up to 35.
4. When the error also reports a spend cap (Claude Code's "individual" or "monthly spend limit"), a cap that resets
   later gets its own push when it does, and caps resetting within two minutes of each other share one.
5. The error does not say whether a spend cap is daily, weekly or monthly, so Portavoce infers it from the reset time
   and keeps "individual spend limit" when it cannot tell. Monthly: more than a week away, at the turn of a month, or at
   a day and time already seen for a monthly cap. Weekly: one to seven days away. Daily: the error's own daily flag.

The watcher is an ordinary background process: it outlives the terminal and the Claude session, but not a reboot or
shutdown, and a push that falls due while the machine is off is never sent.

### After Timelord's Last call

[Claude Timelord](https://github.com/carlocontaldi/claude-timelord)'s Last call stops a session at 99% of a limit, so
the limit is never hit and no StopFailure fires. Portavoce still reports that reset: when a turn of a session ends,
its plugin module reads Timelord's file
`~/.claude/last-call/<session id>.json`. For an automatic Last call whose reset is still ahead it starts the same
watcher, with the same push and email, once per reset time. A Ring (a Last call rung by hand, far from a limit), and a
marker from a Timelord older than 0.6.0, which does not say whether it was one, are left out.

Every push and email for a reset says how many sessions Last call stopped before it, also when one of them then hit
the limit: "Your 5-hour limit has reset. You can continue. Timelord's Last call ran in 2 sessions before this reset."

## What leaves your machine

One HTTPS request to ntfy.sh (or to the server in `PORTAVOCE_NTFY_URL`) per push, tried up to three times, 30 s apart,
when it fails for a reason that can pass (a 4xx other than 429 is not retried), and nothing else. `/portavoce test`
sends one too, titled `Claude Portavoce test` with a `Tags` header.

- **URL:** the topic.
- **Headers:** your email address and token; a fixed title that starts with a parrot and a check mark emoji (none with
  *Show the parrot emoji* off; sent as an RFC 2047 encoded word, which ntfy decodes); and `Icon`, the address of the
  logo on raw.githubusercontent.com (the ntfy app on your phone downloads the image, this machine does not).
- **Body:** one line, built from parts like these:
  - "Your 5-hour limit has reset. You can continue."
  - "Your 5-hour limit and weekly spend limit have both reset. You can continue."
  - "Your 5-hour limit has reset. You can continue. Usage credits stay capped by your weekly spend limit until Nov 17,
    00:00 UTC." (a spend cap limits only the usage credits, so the plan is usable again)
  - "Your 5-hour limit has reset. Still in force: weekly limit (until Dec 3, 03:00 UTC)."
- An email also ends with the signature `— Claude Portavoce`; a push to the phone alone does not.

## Requirements

- Linux or Windows, and Python 3.9 or newer, standard library only. Locks use `fcntl.flock` on Linux and
  `msvcrt.locking` on Windows; CI runs the tests on both.
- Python on Windows has no time zone database unless `tzdata` is installed. Without it, a reset stated in a named zone
  is read in the machine's own zone, which is the zone Claude Code states it in.
- The hook and the slash commands run the first of `python3`, `python` and `py -3` that works (a default python.org
  install on Windows puts only `py` on the PATH).
- For the email only: an [ntfy.sh](https://ntfy.sh) account and access token. ntfy.sh refuses emails from anonymous
  requests (HTTP 400, code 40053 when last tried, 2026-10-20). A push to the phone needs neither.

The StopFailure hook is registered three times, and the script does its work once for all deliveries (see
[Install](#install)):

1. A shell command in `hooks/hooks.json`, which Claude Code runs under Bash (on Windows, Git for Windows, its default
   hook shell there).
2. A PowerShell copy of that command, for Windows without Git for Windows. Where PowerShell is missing, as on most Linux
   machines, it fails with a line in Claude Code's debug log and nothing else.
3. A `classic.StopFailure` hook in the plugin's module, which needs no shell. It needs Claude Code 2.1.286 or later: it
   ran on every one of the 42 builds published from 2.1.286 to 2.1.331 against a fake API that answers 429, and earlier
   builds ignore a plugin's modules.

Where Claude Code seats its built-in `cc-plugin-sec-default` plugin (a Team or Enterprise plan, or a machine with
managed settings), the module hook is skipped, with the notice "its classic.StopFailure hook was skipped", and the
command hook does the work. On Windows without Git for Windows, the PowerShell copy does the work; its launcher tests
run under Windows PowerShell 5.1 and PowerShell 7, and it has not yet run in a real session.

## Install

At the prompt of a terminal session:

```
/plugin install portavoce --marketplace carlocontaldi/claude-portavoce
```

From a shell:

```
claude plugin install portavoce --marketplace carlocontaldi/claude-portavoce
```

A hook registered twice, for example by an old `hooks.StopFailure` entry for `limit_restore_notify.py` in
`~/.claude/settings.json`, still does its work once: the script remembers each hook input for an hour and ignores a
second delivery of it.

## Configure

Claude Code asks for the values below when you enable the plugin (all optional: leave them empty to push to the phone
only) and hands them to the hook as environment variables. The token is kept in Claude Code's secure storage: on Linux,
a Secret Service keyring when one is available. Without one, typical on a headless server, it falls back to
`~/.claude/.credentials.json`, a plaintext file readable only by you (behaviour of Claude Code 2.1.319). The keys, for
`--values-stdin` below, are `ntfy_topic`, `notify_email`, `ntfy_token`, `show_parrot` and `delay_seconds`.

| Value | Required | Meaning |
| --- | --- | --- |
| ntfy topic | No | Empty: a private topic Portavoce makes, `claude-portavoce-<random>` (see below). Set a name to use your own. |
| Notification email | No | Where ntfy sends the email. Empty: no email, the push goes to the phone only. |
| ntfy access token | No | Your ntfy access token. ntfy.sh refuses an email without it, so Portavoce sends the email only when this and the notification email are both set. |
| Show the parrot emoji | No | On by default. The push and email titles start with 🦜✅; off gives plain titles. |
| Post-reset delay | No | Seconds to wait after a reset before the push, 0 to 86400. Empty: 60; any other value that is not a whole number from 0 to 86400 is logged and 60 is used. A value other than 60 moves the push away from Goon's resume time, so the shared email (see below) applies only while the two are within five seconds. |

With either the email or the token missing, Portavoce pushes to the phone only, so subscribe the phone as in step 2
below.

Change a value later from a shell; options you leave out keep their values:

```
claude plugin configure portavoce@claude-portavoce          # shows which are set
echo '{"ntfy_topic": "my-own-topic"}' | claude plugin configure portavoce@claude-portavoce --values-stdin
echo '{"ntfy_topic": ""}' | claude plugin configure portavoce@claude-portavoce --values-stdin    # back to the private topic
```

## Set up ntfy

1. **Email and token (optional, for the email).** [Sign up](https://ntfy.sh/app) (free), open Account, create an access
   token and enter it as the access token above. The free tier allows 5 emails a day, shared with [Claude
   Goon](https://github.com/carlocontaldi/claude-goon) if you use its email option. The email arrives whether or not a
   phone is subscribed.
2. **Phone (optional).** In a Claude Code session run `/portavoce topic`. The first time, Portavoce makes a private
   topic, `claude-portavoce-` and 22 random letters and digits, keeps it in `~/.claude/portavoce/topic` (readable only
   by you) and shows it. Install the ntfy app (Android: Google Play or F-Droid; iOS: App Store), tap **+**, enter that
   topic and keep the default server, `ntfy.sh`. On Android, opening `ntfy://ntfy.sh/<topic>` subscribes in one step.
3. **Try it.** `/portavoce test` sends one push to the topic, without an email, and says whether it went through.

`/portavoce topic new` makes another topic if the first one leaks (subscribe to it and drop the old one). The email's
sender reads `ntfy.sh/<topic>`; that comes from ntfy and the topic name.

A topic on the public server is readable and writable by anyone who knows its name, which is why the name is random and
not a fixed one such as `claude-portavoce`. ntfy.sh [offers reserved topics with access control on paid
plans](https://docs.ntfy.sh/terms/).

## With Goon

When [Claude Goon](https://github.com/carlocontaldi/claude-goon) is installed too, the two send one email instead of
two, so the free tier's five emails a day last longer. It applies when Goon will email the same address as Portavoce and
its resume time is within five seconds of Portavoce's push time (both are set a minute after the reset unless you change
the post-reset delay). Goon puts Portavoce's announcement at the start of its own email (`Your 5-hour limit has reset.
You can continue. Goon: resumed 2 closed sessions.`). Portavoce still pushes to its own topic, without the email, as
soon as Goon has claimed the email.

Portavoce sends its own email in every other case:

- no Goon, or a Goon without an email and an ntfy token set, or with another address;
- quiet hours that move Goon's resume;
- a Goon that is off or has nothing to report (every session had already continued), or whose push failed;
- a cap that resets later than the one Goon waits for;
- a shared folder `~/.claude/meridiana/` that cannot be used (each plugin then sends its own email).

When Goon claimed the email but sent nothing, your phone gets a second push from Portavoce, the one with the email. If
Goon has not claimed the email within 10 minutes, Portavoce sends its own and Goon then pushes without one.

A decision file settles who emails, so the two never both send the email for one reset; the exceptions are listed in the
[Meridiana README](https://github.com/carlocontaldi/claude-meridiana#one-email-for-both-plugins). The files hold only
which caps reset and when, and stay on this machine. The log says `left the announcement with Goon` when it hands over.

## Check it

`~/.claude/portavoce/log.txt` records each cap seen (`5-hour limit and weekly spend limit; will push at ...`), each push
(`pushed (attempt 1)`), and failures. The folder is `~/.claude/portavoce/`; set `PORTAVOCE_DIR` to use another. To test
against a local server, set `PORTAVOCE_NTFY_URL`.

The zone in the limit message is the IANA zone of the machine running Claude Code, so each machine needs its own copy of
the hook and config. A hook only fires for sessions on the machine where it is installed.

## Test

`hooks/limitwatch.py` is a copy of [claude-meridiana](https://github.com/carlocontaldi/claude-meridiana), shared with
Claude Goon; change it there and run its `sync.py`, not here. A test fails if the copy no longer matches its header.

```
python3 -m unittest discover -s tests
claude plugin test .
```

`tests/e2e_stopfailure.py` runs each hook alone against the fake API that answers 429. With `--real-login` it runs under
your own login, where only the command hook is expected to run. CI runs it on Claude Code 2.1.286, 2.1.325 and the
newest build.

## License

[MIT](LICENSE)
