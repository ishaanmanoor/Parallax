# Security policy

## Supported versions

Only the latest release of the desktop app and the current website get fixes. The desktop app updates itself, so most installs pick up a fix within six hours of a release.

## Reporting a vulnerability

Please report security problems privately through [GitHub's private vulnerability reporting](https://github.com/ishaanmanoor/Parallax/security/advisories/new) rather than in a public issue. Include the steps to reproduce, whether it affects the website, the desktop app, the self hosted server or the library, and the version you saw it on.

You should hear back within a week. Once a fix ships, the advisory is published with credit to the reporter unless you would rather stay anonymous.

## Scope

In scope: the desktop app's isolation and preload bridge, the Content Security Policy, escaping of feed text, the server's image fetching and its private address checks, and the public API, feeds and MCP server.

Out of scope: wrong lean or tone scores (open a normal issue), problems in the outlets' own feeds, and the unofficial Yahoo Finance endpoints changing.

The design behind these protections is described under Security in the [README](README.md#security).
