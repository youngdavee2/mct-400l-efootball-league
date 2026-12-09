# MCT 400L e-Football League (UNN Mechatronics)

A zero-backend, Premier League–style e-Football league management web app built for **Mechatronics Engineering (MCT), 400 Level, University of Nigeria, Nsukka (UNN)**.

## Public Link vs. Admin Link (David)

- **Public Read-Only Link (For Everybody in MCT 400L)**:
  `https://youngdavee2.github.io/mct-400l-efootball-league/`
  - Loads live data from `league-data.json` in read-only mode.
  - Classmates can view the Premier League table, Goal Difference, upcoming fixtures & 48h countdowns, past results, awards, and official rules—without being able to alter scores or players.

- **Admin Link (For David)**:
  `https://youngdavee2.github.io/mct-400l-efootball-league/?admin=1`
  - Unlocks player registration, randomized & custom fixture generation, score recording, 48h clock controls, rulebook editing, and **🚀 Publish Live**.
  - Clicking **⚙ Setup** lets David connect a GitHub Fine-Grained Personal Access Token (stored **only** in David's own browser `localStorage`, never committed to GitHub) scoped solely to `mct-400l-efootball-league` with **Contents: Read and write** permission.
  - After recording scores or adding players, clicking **🚀 Publish Live** commits the updated `league-data.json` directly to GitHub so everyone's public link updates in ~30–60 seconds.

## Features

- **Squad Registration (`Players` tab)**: Add players individually (with optional club & PSN/eFootball ID) or bulk-paste a list of names.
- **Randomized Fixture Generator (`Fixtures & Scores` tab)**:
  - Balanced round-robin (Berger table) generator with randomized order.
  - **Minimum 15-Match Mode**: Automatically repeats Home & Away cycles until at least 15 matches are scheduled (e.g., 6 players = 15 matches in 1 cycle; 4 players = 18 matches across 3 cycles; 5 players = 20 matches across 2 cycles).
  - Supports **Custom Fixtures**, **Swap Home/Away**, **Shuffle Upcoming**, and **Walkover (3-0)** shortcuts.
- **48-Hour No-Play Rule**: Active fixtures run on a 48-hour clock (sequential by Matchday or all at once). If 48 hours pass without a match played or score recorded, both players automatically take a loss (`+1 MP`, `+1 L`, `+0 Pts`, `0 GD`) and the league advances to the next Matchday.
- **Premier League Standings (`League Table` tab)**:
  - Tracks `MP`, `W`, `D`, `L`, `GF`, `GA`, `GD`, `Pts` (3W / 1D / 0L), and last-5 `Form` badges.
  - Tiebreakers: Points → Goal Difference → Goals Scored → Head-to-Head record.
- **Season Results & Awards (`Final Results & Awards` tab)**:
  - Live progress vs. 15-match minimum target, Championship Podium, Golden Attack, Brick Wall Defense, Biggest Win, Goal Thriller, and full Matchday Ledger.
- **Rules & Settings (`Rules & Settings` tab)**:
  - Editable MCT 400L official rulebook, customizable points/duration/target matches, JSON backup export/import, and 1-click **Copy Table for WhatsApp**.

## Run Locally

Because the public viewer loads `./league-data.json` via `fetch`, run a static local server inside `mct-400l-efootball-league`:

```bash
npx serve .
```

Then open:
- Public view: `http://localhost:3000/`
- Admin view: `http://localhost:3000/?admin=1`

## Launch on GitHub Pages

1. Make sure the `youngdavee2/mct-400l-efootball-league` repository is **Public** (**Settings → Danger Zone → Change visibility**).
2. Push all files (`index.html`, `styles.css`, `engine.js`, `storage.js`, `publisher.js`, `app.js`, `league-data.json`, `README.md`) to `main`:
   ```bash
   git add .
   git commit -m "Publish MCT 400L e-Football League with Admin & Public links"
   git push origin main
   ```
3. Under **Settings → Pages**, set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
4. Open `https://youngdavee2.github.io/mct-400l-efootball-league/?admin=1`, click **⚙ Setup** once to enter your GitHub Fine-Grained Token, and share `https://youngdavee2.github.io/mct-400l-efootball-league/` with MCT 400L!
