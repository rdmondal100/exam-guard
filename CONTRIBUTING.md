# Contributing to ExamGuard AI

Thanks for your interest. Bug reports, fixes, tests and documentation are welcome.

## Setup

You need Windows, Node.js 22 or newer, and pnpm (version pinned in `package.json`).

```bash
pnpm install
pnpm fetch-toolchains   # once, for running student code
pnpm dev:teacher
pnpm dev:student
```

## Before opening a pull request

```bash
pnpm lint
pnpm typecheck
pnpm format:check
pnpm test
```

- Open an issue first for large changes.
- Keep each pull request to one change, and add tests for new behaviour.
- Put shared message schemas in `packages/shared`.
- Never commit API keys, databases, screenshots or real student data.
- Tests must not call the real AI API.

`requirements.md` is the source of truth for product behaviour.
