<h1 align="center">Sillon</h1>

<p align="center">
  <b>A music studio you can talk to.</b><br>
  Make beats by hand, or ask Claude: every knob you can turn, it can turn too.
</p>

<p align="center">
  <a href="README.fr.md">Français</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#plug-in-your-claude">Plug in your Claude</a> ·
  <a href="SECURITY.md">Security</a>
</p>

![Sillon: playlist, channel rack and assistant](docs/studio.png)

Sillon (French for the *groove* of a record) is a free, open-source desktop studio in the spirit of FL Studio: step sequencer, piano roll, playlist, mixer. Its particularity: the whole studio is driven by commands, so Claude can do anything you can do, and you watch it happen live.

> "Make me a trap beat at 150 BPM with rolling hi-hats"<br>
> "Add a dark melody with the bell"<br>
> "Build a full track: intro, verse, chorus, outro"<br>
> "Do the mix: balance, clean up and bring it to the right loudness"

No AI account is bundled. You plug in **your own** Claude.

## Quick start

**1. Install and launch**

On a Mac with Apple silicon: **[download Sillon](https://github.com/Calli-mathieu/sillon/releases/latest)**, unzip, and move `Sillon.app` to Applications.

The app is not notarized by Apple, so macOS blocks the first launch. Open it once, then go to **System Settings → Privacy & Security** and click **Open Anyway** (older macOS: right-click the app → Open). This is needed only once.

Or run from source, on any system (Node.js 22 or later):

```bash
git clone https://github.com/Calli-mathieu/sillon.git
```

```bash
cd sillon && npm install && npm start
```

**2. Make a beat by hand, in 30 seconds**

- Click a kit on the left (for example **Minuit**, trap): its sounds appear in the channel rack.
- Click squares in the grid to place hits. Press **Space** to play.
- Open **Piano roll** to write a melody, **Mixeur** to add effects.

**3. Or ask Claude**

Open **Assistant → Réglages**, plug in your Claude (below), then just say what you want to hear. Everything Claude does can be undone in one click.

## Plug in your Claude

| | Connector (MCP) | API key |
|---|---|---|
| **You talk to Claude…** | in your own Claude app (Claude Desktop, Claude Code, any MCP client) | inside Sillon |
| **Uses** | your own Claude account | an Anthropic API key, billed per use |
| **Setup** | copy and paste one block | paste your key |

### Connector (MCP)

1. In Sillon: **Assistant → Réglages → Brancher mon Claude**.
2. Click the copy button for your app:
   - **Claude Desktop**: Settings → Developer → Edit Config, paste, restart Claude.
   - **Claude Code**: paste the copied command in a terminal.
3. Keep Sillon open and ask Claude for music. Changes appear live, each with an undo button.

Claude gets four tools: `guide` (the manual), `get_state` (read the song), `run_commands` (change it) and `analyze_mix` (measure it).

### API key

In **Assistant → Réglages**, paste a key created on [platform.claude.com](https://platform.claude.com). It is encrypted with your system keychain and only ever sent to the Claude API.

## What is inside

| Piano roll | Mixer and mix analysis |
|---|---|
| ![Piano roll](docs/piano-roll.png) | ![Mixer](docs/mixer.png) |

- **Compose**: step sequencer, piano roll, patterns, playlist arrangement
- **Sounds**: synth with presets, 808 bass, drum synths, sampler, four original drum kits (house, techno, trap, boom-bap)
- **Record**: microphone or audio interface, import WAV, MP3, AIFF, FLAC… Name your samples well and Claude finds them by name
- **Mix**: EQ, filter, reverb, delay, distortion, compressor, sidechain, stereo width, limiter
- **Measure**: loudness (LUFS), peaks, frequency balance, clashes between sounds. Claude cannot hear, so it mixes from these real measurements
- **Finish**: loudness targeting, WAV export, undo and redo for everything

Not included: VST/AU plugins. Instruments and effects are built in.

## Shortcuts

| Key | Action |
|---|---|
| Space | Play / pause |
| R | Record from the audio input |
| ⌘Z / ⇧⌘Z | Undo / redo |
| ⌘S | Save the song |
| ⌘I | Import samples |
| ⌘E | Export to WAV |

## Safe by design

No account, no telemetry, no network request except to the Claude API when you use your key. The connector only listens on your own machine, behind a random token, and Claude can only run music commands: it cannot touch your files. Details in [SECURITY.md](SECURITY.md).

## Status

Early version, built and checked on macOS (Apple silicon). Windows and Linux should be within reach (Electron) but are untested. Recording with real audio hardware and the built-in chat against the live API need wider testing: [reports are welcome](../../issues). The interface is in French for now.

Build the macOS app into `dist/` with:

```bash
npm run package
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The code is plain JavaScript with no build step: `src/core/` (song model and commands), `src/renderer/` (interface and audio engine), `src/main/` (assistant and connector door), `src/mcp/bridge.mjs` (the MCP server Claude launches).

## License

[MIT](LICENSE). The drum kits in `assets/kits/` are original, generated by `tools/make-kits.mjs`, and covered by the same license. Sillon is an independent project, not affiliated with Anthropic or Image-Line.
