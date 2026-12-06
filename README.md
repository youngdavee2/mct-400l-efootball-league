# MCT 400L e-Football League (UNN Mechatronics)

A zero-backend, Premier League–style e-Football league management web app built for **Mechatronics Engineering (MCT), 400 Level, University of Nigeria, Nsukka (UNN)**.

All players, fixtures, scores, rules, and league settings persist automatically in `localStorage`, with JSON export/import backups and instant deployment to **GitHub Pages**.

## Features

- **Squad Registration (`Players` tab)**: Add players individually (with optional club & PSN/eFootball ID) or bulk-paste a list of names.
- **Randomized Fixture Generator (`Fixtures & Scores` tab)**:
  - Balanced round-robin (Berger table) generator with randomized order.
  - **Minimum 15-Match Mode**: Automatically repeats Home & Away cycles until at least 15 matches are scheduled (e.g., 6 players = 15 matches in 1 cycle; 4 players = 18 matches across 3 cycles; 5 players = 20 matches across 2 cycles).
  - Supports **Custom Fixtures**, **Swap Home/Away**, **Shuffle Upcoming**, and **Walkover (3-0)** shortcuts.
- **48-Hour No-Play Rule**: Active fixtures run on a 48-hour clock (sequential by Matchday or all at once). If 48 hours pass without a match played or score recorded, both players automatically take a loss (`+1 MP`, `+1 L`, `+0 Pts`, `0 GD`) and the league advances to the next Matchday.
- **Premier League Standings (`League Table` tab)**:
  - Tracks `MP`, `W`, `D`, `L`, `GF`, `GA`, `GD`, `Pts` (3W / 1D / 0L), and last-5 `Form` badges.
  - Tiebreakers: Points -> Goal Difference -> Goals Scored -> Head-to-Head record.
- **Season Results & Awards (`Final Results & Awards` tab)**:
  - Live progress vs. 15-match minimum target, Championship Podium, Golden Attack, Brick Wall Defense, Biggest Win, Goal Thriller, and full Matchday Ledger.
- **Rules & Settings (`Rules & Settings` tab)**:
  - Editable MCT 400L official rulebook, customizable points/duration/target matches, JSON backup export/import, and 1-click **Copy Table for WhatsApp**.

## Run Locally

Because it uses standard static scripts (no build step required), you can either:
1. Open `index.html` directly in your browser, **or**
2. Serve locally with Node or Python:
   ```bash
   npx serve .
   ```

## Launch on GitHub Pages

From inside the `mct-400l-efootball-league` folder:

```bash
git init
git add .
git commit -m "Initial commit: MCT 400L e-Football League"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/mct-400l-efootball-league.git
git push -u origin main
```

Then on GitHub:
1. Open your repository **Settings** -> **Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Select branch **`main`** and folder **`/ (root)`**, then click **Save**.
4. Share the generated `https://<YOUR_USERNAME>.github.io/mct-400l-efootball-league/` link with your 400L classmates.
