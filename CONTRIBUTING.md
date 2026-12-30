# Contributing to Parallax

Thanks for helping out. Fork the repo, create a branch off `main` and open a pull request when your change is ready.

## Local setup

Install dependencies with `npm install`. Run `npm run web` for the website and API, `npm start` for the desktop app, and `npm test` before opening a pull request. If you are offline or a feed is down, `npm run web:offline` serves the saved feeds in `test/fixtures`.

## Guidelines

Keep `src` free of a build step so it can still be hosted as plain static files. Server logic goes in `server`, with one module per job. New data sources must be free and keyless, and should fail without breaking the rest of the page.

Changes to outlet ratings in `server/sources.js` should cite the published rating they follow. Changes to the phrase lists in `server/bias.js` should add phrases that are clearly coded to one side, with a test that shows the match. Add a saved feed to `test/fixtures` when you add a new feed format.

Commit messages should be a single line. User facing changes get a line in [CHANGELOG.md](CHANGELOG.md) under the next version.

## Branches and pull requests

Only the owner can push to this repository, so work from a fork. Branch from the latest `main` as `type/short-name`, in lower case with hyphens:

| Type | For |
| --- | --- |
| `feature/` | Something new people can use |
| `fix/` | A bug |
| `docs/` | Docs only |
| `chore/` | Tooling, CI, dependencies, refactors nobody sees |

Open a pull request against `main` and fill in the template. The `test` check should pass. Merging to `main` deploys the
website, so the owner merges.

## AI tools

AI coding tools are welcome. A person is responsible for every change and reads it before it is merged. When a tool
wrote most of a pull request, say so in one line of the description.

## Repository settings (owner)

The rulesets are kept in [.github/rulesets/](.github/rulesets). Change the file first, then apply it.
`gh api repos/ishaanmanoor/Parallax/rulesets` lists the ids:

```sh
gh api -X PUT repos/ishaanmanoor/Parallax/rulesets/<id> --input .github/rulesets/main.json
```

## Reporting issues

Open a GitHub issue using the bug report or wrong rating template, with steps to reproduce, the platform you were on and whether it happened on the web, the desktop app or both. For a wrong lean or tone score, include the headline and the score you saw. Report security problems privately as described in [SECURITY.md](SECURITY.md).
