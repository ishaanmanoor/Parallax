# Changelog

Every release of Parallax, newest first. Desktop installers for each version are on [GitHub Releases](https://github.com/ishaanmanoor/Parallax/releases).

## 2.7.0 · 2027-01-01

- Add your own RSS or Atom feeds from Settings in the desktop app or a local server.
- The CLI, server and library are packaged for npm as `parallax-news`.
- The website installs as an app and opens offline with the last edition it loaded.
- A "Your briefing" header on Home with the date and, once you pick a city, the weather and headlines that mention it.
- Advanced search by exact phrase, excluded words, source and age.
- Sort a story by side or newest first and share it, and narrow topic pages with subtopic chips.
- Hide and reorder home sections, sidebar cards and section tabs, and pick which symbols the ticker shows.
- Export and import your settings, and use keyboard shortcuts (press ? for the list).
- A menu on every headline: save, share, go to the source, follow or hide it, and ask for more or fewer like it.
- A Following page for followed topics and sources, saved searches and saved stories.
- A page for each outlet, and muted words and hidden sources in Settings.
- Light, dark and system themes, accent colours, a font choice, compact density, and switches for tone bars, coverage bars and lean labels.
- `#/home` no longer shows "Page not found".

## 2.6.0 · 2026-12-04

- An About page, opened from the info icon in the header or the footer, explains what Parallax is, how it works, what it stands for, where to use it and who it credits.
- A design pass: panels get a faint edge against the black background, buttons, chips and tabs share one hover transition, selected text uses the theme color, and the bias and settings pages sit in a centered column.
- The page now has a description and social preview tags.
- The website Worker deploys from GitHub Actions on every push to `main`, and the release workflow can be run by hand.
- Links point at the new GitHub account, `ishaanmanoor`.
- Docs: an About section and contents list in the README, this changelog, a security policy, and issue and pull request templates.

## 2.5.0 · 2026-11-04

- Self hosting: a CLI, a headless feed server, a Docker image, static export, webhooks to Discord and Slack, an embed widget and a library for other Node apps, with an integration guide in `docs/INTEGRATION.md`.

## 2.4.0 · 2026-11-04

- 56 more outlets, for 144 in all.
- News sections, RSS, Atom and JSON feeds, a JSON API with an OpenAPI description and an MCP server for AI agents.

## 2.3.8 · 2026-10-24

- The Your topics slideshow is slower and slides articles in from the right.

## 2.3.7 · 2026-10-24

- Outlet logos, a Just in feed and a compact footer.
- Fixed the new stories button.

## 2.3.6 · 2026-10-24

- Fixed the desktop app not starting under Electron's Node.

## 2.3.5 · 2026-10-24

- Stories refresh in place and topic cards cycle.

## 2.3.4 · 2026-10-24

- More RSS feeds and a refreshed startup screen.

## 2.3.3 · 2026-10-24

- The website moved to Cloudflare Workers with scheduled news publishing.
- Live prices and new editions stream on the website.
- Refreshed ticker and footer styling.

## 2.3.2 · 2026-10-23

- No more freezes: the desktop server runs in its own process.
- A lighter app and a cleaner header and footer.

## 2.3.1 · 2026-10-23

- Falling light behind the startup screen.

## 2.3.0 · 2026-10-23

- A richer market pulse, live news updates and settings that persist in the desktop app.

## 2.2.0 · 2026-10-23

- Live markets, the startup animation and 88 rated sources.
- Fixed release builds so desktop updates publish.

## 2.1.1 · 2026-10-22

- The two lens logo for the app icon, favicon and header.

## 2.1.0 · 2026-10-22

- First public release: live feeds, sentiment and bias analysis, story clustering, market data, a Google News style layout with For you, Your topics and settings, international feeds with a World page, and over the air desktop updates.
