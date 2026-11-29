# Security Policy

## Supported versions

Security fixes are released for the latest `1.x` version of `@monaco-editor/loader`.

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through GitHub: open the [Security tab](https://github.com/suren-atoyan/monaco-loader/security) of this repository and choose **Report a vulnerability** ([direct link](https://github.com/suren-atoyan/monaco-loader/security/advisories/new)). The report is visible only to the maintainers.

Please include:

- the version of `@monaco-editor/loader` (and of `monaco-editor`, if it matters)
- what an attacker can do, and what they need for it
- a minimal way to reproduce the problem

You can expect a first answer within a week. If the report is accepted, a fix is prepared in a private advisory, released, and then the advisory is published with credit to the reporter (unless you prefer otherwise).

## Scope

In scope:

- the code of this repository and the published `@monaco-editor/loader` package
- the way the package is built and published

Out of scope:

- vulnerabilities in `monaco-editor` itself - please report them to [Microsoft](https://github.com/microsoft/monaco-editor/security)
- the availability or integrity of a CDN you load monaco from. By default this library downloads monaco from a CDN at runtime; if that does not fit your threat model, host the files yourself or bundle monaco with your application - see the [Security section of the README](./README.md#security)

## How releases are made

Releases are published to npm from GitHub Actions ([release.yml](./.github/workflows/release.yml)) with npm trusted publishing, without a long-lived npm token. Every version published this way carries a [provenance attestation](https://docs.npmjs.com/generating-provenance-statements) that links it to the commit and the workflow run it was built from.
