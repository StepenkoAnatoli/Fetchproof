# Start here

For me, the operator. Not for the AI.

New to the kit? The five-minute first run, with no account, is "Try it in five minutes" on
the front page: https://github.com/StepenkoAnatoli/Fetchproof#try-it-in-five-minutes

---

## Where things live

| What | Where |
|---|---|
| The kit itself | `$HOME/.agents/fetchproof` - installed once, never moves |
| Research for THIS project | `<project folder>\research\` - working files, leave alone |
| My one pasteable file | `<project folder>\research\audits\` - named by topic + version + date |

Nothing gets copied between folders. Each project keeps its own research, inside itself.

The commands below are written for PowerShell, bash and zsh. In cmd.exe, write `%USERPROFILE%`
where a command says `$HOME`.

---

## Starting new research

1. **Open the project folder** - the actual project, never the kit's own folder.
2. **Set it up, once** - where it has no `research` folder yet:
   ```
   node "$HOME/.agents/fetchproof/bin/new-project.mjs" . --topic "<what I want researched>"
   ```
3. **Say what I want researched.** Claude Code reads the skill and starts. To another agent I
   say "Read AGENTS.md and follow it" first.
4. **When it's done, ask for the audit** - that's my one file:
   ```
   node "$HOME/.agents/fetchproof/bin/audit.mjs"
   ```
   Written to `research\audits\` in the project folder. One attachment instead of ten
   pastes:
   ```
   node "$HOME/.agents/fetchproof/bin/audit.mjs" --zip
   ```

If I'm ever unsure which folder I'm in, check before starting - the agent should ask if
it isn't sure, not go searching my disk.

---

## Picking up where I left off

From inside the project folder:

```
node "$HOME/.agents/fetchproof/bin/doctor.mjs"
node "$HOME/.agents/fetchproof/bin/preflight.mjs"
git log --oneline -5
git status
```

Then tell the agent to resume. Nothing committed is ever lost. A page it collected is
reused while it is no older than `refreshDays` in `research/plan.json` (30 days unless you
change it). A search is asked again on every run, and charged again where Firecrawl
answers it, until every unknown it is for is `CLOSED`.

---

## If something looks broken

```
node "$HOME/.agents/fetchproof/bin/doctor.mjs"
```

It names every problem and prints the exact fix. Run it, fix what it says, run it again.
Stop at READY.

---

## Budget

1,000 Firecrawl credits a month on the free plan. Resets monthly. Stops cleanly at zero while
the account's automatic top-up is off - no surprise charges. A page costs at least one credit,
and a PDF one more for each of its pages. A research cycle of web pages is roughly 40 credits.

---

## The rules the AI follows

Live in `AGENTS.md` inside the kit and every project it touches. I don't need to know
them. An AI can follow them only once it has read that file; the commit gate applies to every one.
