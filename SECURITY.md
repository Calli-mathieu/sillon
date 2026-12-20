# Security

## What Sillon does with your data

- **No account, no telemetry.** Sillon makes no network request on its own. The only outgoing traffic is to the Claude API, and only if you add an API key and use the built-in chat.
- **API key.** Stored encrypted with the operating system keychain (Electron `safeStorage`), never written in clear text, never logged, and sent only to the Claude API.
- **Connector (MCP).** Listens on `127.0.0.1` only, on a random port, and requires a random token regenerated at every launch. The token lives in a file readable only by your user account. Requests carrying a browser `Origin` header are refused, so a web page cannot drive the app. The connector can be switched off in the assistant settings.
- **What Claude can do.** Only music commands: notes, sounds, arrangement, mix. It cannot read or write arbitrary files, run programs, or import files from your disk. The app itself only reads audio files.
- **Interface.** Runs sandboxed, without Node.js access, under a strict Content Security Policy, and cannot navigate to remote pages.

## Reporting a vulnerability

Please do not open a public issue. Use **Security → Report a vulnerability** on the GitHub repository (private advisory). You should get an answer within a week.
