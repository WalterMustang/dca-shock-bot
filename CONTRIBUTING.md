# Contributing to DCA Shock Bot

Small fixes to simulation accuracy, Telegram usability, and setup are welcome.
The simulator and its tests run locally with Node.js 24 LTS and npm.

## Start without a Telegram token

You don't need a Telegram account or a bot token to make and check a change.

1. Fork the repository and clone your fork. If you use nvm, run `nvm install` and
   `nvm use` from the repository root.
2. Install, then open the DCA Coach browser demo locally:

   ```sh
   npm ci
   npm run demo        # builds demo/dist and serves http://localhost:8080/
   ```

   The demo runs the bot's own Coach calculation in your browser. Stop the server
   with Ctrl+C; after a change, run `npm run demo` again to rebuild.
3. Run the tests and the demo build before you open a PR:

   ```sh
   npm test
   npm run build:demo
   ```

   The tests use a dummy bot token and run without Telegram or QuickChart.

### When you need a Telegram token

Only to try a change in a real Telegram chat: commands, buttons, captions or
anything else that only shows in Telegram. Then create your own test bot with
[@BotFather](https://t.me/BotFather) and follow the
[self-hosting steps](README.md#self-host-it). Keep its token in your local
environment, never in a commit, issue or PR.

## Find a starting point

Pick one of the [open good first issues](https://github.com/WalterMustang/dca-shock-bot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22).
For anything else, check the [open issues](https://github.com/WalterMustang/dca-shock-bot/issues) first.
Some wait on a dataset or a decision: see [Later / Blocked](IMPLEMENTATION_PLAN.md#later--blocked).

No code needed: run the [five-minute phone smoke test](docs/phone-smoke-test.md) on the live demo.

| Area | File |
| --- | --- |
| Simulation math | [src/sim/simulation.js](src/sim/simulation.js) |
| Command parsing | [src/parsing/commands.js](src/parsing/commands.js) |
| Captions and inline buttons | [src/ui/formatting.js](src/ui/formatting.js) |
| Telegram handlers and goal calculator | [index.js](index.js) |
| Coach shared by the bot and the browser demo | [src/coach/core.js](src/coach/core.js) |
| Asset comparison (Compare tab and `npm run compare`) and start-date challenge | [src/compare/](src/compare/) |
| Contribution plan comparison (Compare tab) | [src/sim/demo.js](src/sim/demo.js) |
| Browser demo page | [demo/](demo/) |
| Regression tests | [index.test.js](index.test.js) |

## Claim an issue

1. Check for an assignee, an accepted claim in the comments, or a linked PR.
   If someone is already working on it, pick another open issue rather than
   racing them with a second PR.
2. If it's free, comment with what you'd like to tackle before you start coding.
   Wait for a maintainer to confirm in a reply or assign the issue to you.
3. If you stop or need to hand it back, leave a comment so someone else can pick
   it up. Mention any partial work that might help them.

You don't need to claim an issue to help without coding. Comment on the relevant
issue with a reproducible case or a small, anonymized sample input and expected
result. Say what you tried and what happened. Leave out bot tokens, personal
financial details, and private screenshots.

## Open a pull request

1. Create a branch for one change and run `npm test` before opening a PR.
2. For a bug, include the exact Telegram command or fixture, what you expected,
   and what happened.
3. Include a regression test for changes to simulation or parsing behavior.
   For chat changes, include the commands and result from your test bot. For
   demo changes, describe what you checked in the browser; the
   [phone smoke test](docs/phone-smoke-test.md) has steps and a report template.
