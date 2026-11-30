<br />
<div align="center">
  <a href="https://github.com/franciscoBSalgueiro/en-croissant">
    <img width="115" height="115" src="https://github.com/franciscoBSalgueiro/en-croissant/blob/master/src-tauri/icons/icon.png" alt="Logo">
  </a>

<h3 align="center">En Croissant</h3>

  <p align="center">
    The Ultimate Chess Toolkit
    <br />
    <a href="https://www.encroissant.org"><strong>encroissant.org</strong></a>
    <br />
    <br />
    <a href="https://discord.gg/tdYzfDbSSW">Discord Server</a>
    ·
    <a href="https://www.encroissant.org/download">Download</a>
    .
    <a href="https://www.encroissant.org/docs">Explore the docs</a>
  </p>
</div>

En-Croissant is an open-source, cross-platform chess GUI that aims to be powerful, customizable and easy to use.

## Fork additions: Trainer

This fork adds a **Trainer** page (target icon in the sidebar):

- **Analyze games**: runs Stockfish over your recent games from an imported account database and finds the moves where you lost the most winning chances.
- **Mistakes**: tags each mistake by cause (hung a piece, missed opponent's threat, allowed a fork, allowed a tactic, missed a tactic, allowed or missed checkmate, weakened king safety, opening inaccuracy, endgame error, positional) and shows the breakdown by cause, game phase and time spent. Click a cause badge to correct it; your correction is used in the stats, drills and puzzle recommendations.
- **Practice similar puzzles**: on the Mistakes tab, ranks Lichess puzzle themes (fork, pin, hanging piece, mate in 2, defensive move and others) by how many of your mistakes they match, and opens a puzzle tab filtered to that theme. Each mistake records the specific tactic (fork, pin, skewer, discovered attack) when one is recognised.
- **Drill**: turns those positions into puzzles with spaced repetition. Missed positions return in 10 minutes; solved ones space out to 1, 3, 7, 14, 30 and 60 days. Drills open as tabs on the board page, next to your games: "Open game in a tab" opens the game at that move (reusing its tab if it is already open), and the drill keeps your place when you switch back. After you answer, the move list shows the engine's line and your game move with the opponent's reply as a variation.
- **Repertoire check**: compares your games with your White and Black repertoire files and lists where you left your preparation, where your opponent played a move your repertoire does not cover, and where the prepared line ran out. Transpositions are followed.

The Trainer page remembers its last view and filters, so coming back from the board returns you to where you were. Results are stored in `trainer.json` in the app data folder, so only new games are analyzed on later runs.

## Features

- Store and analyze your games from [lichess.org](https://lichess.org) and [chess.com](https://chess.com)
- Multi-engine analysis. Supports all UCI engines
- Prepare a repertoire and train it with spaced repetition
- Simple engine and database installation and management
- Absolute or partial position search in the database

<img src="https://github.com/franciscoBSalgueiro/encroisssant-site/blob/master/public/showcase.webp" />

## Building from source

Refer to the [Tauri documentation](https://tauri.app/start/prerequisites/) for the requirements on your platform.

En-Croissant uses pnpm as the package manager for dependencies. Refer to the [pnpm install instructions](https://pnpm.io/installation) for how to install it on your platform.

```bash
git clone https://github.com/franciscoBSalgueiro/en-croissant
cd en-croissant
pnpm install
pnpm build
```

The built app can be found at `src-tauri/target/release`

## Donate

If you wish to support the development of this GUI, you can do so [here](https://encroissant.org/support). All donations are greatly appreciated!

## Contributing

For contributing to this project please refer to the [Contributing guide](./CONTRIBUTING.md).

## License

This software is licensed under GPL-3.0 License.
Some bundled chess piece sets are distributed under separate licenses.
