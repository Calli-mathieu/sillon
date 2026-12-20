# Contributing

Thanks for wanting to help. Sillon is small on purpose: plain JavaScript, no build step, no framework.

```bash
npm install
```

```bash
npm start
```

```bash
npm test
```

A few rules that keep the project coherent:

- **Every change to a song goes through a command** (`src/core/commands.js`). That is what makes each action available by hand, to Claude, and undoable. A new feature starts there, with a test in `tests/`.
- If Claude should be able to use it, document the command in `src/main/prompt.mjs` (the manual given to Claude).
- Interface text is in French for now. Translations are welcome as a separate change.
- Never commit keys, tokens or personal files. No telemetry.

Bugs and ideas: open an issue. Security problems: see [SECURITY.md](SECURITY.md).
