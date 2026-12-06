(function (global) {
  "use strict";

  const AVATAR_COLORS = [
    "#00e676",
    "#38bdf8",
    "#f5b700",
    "#fb7185",
    "#a78bfa",
    "#34d399",
    "#fb923c",
    "#f472b6",
    "#60a5fa",
    "#facc15"
  ];

  function createId(prefix) {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return prefix + "_" + crypto.randomUUID().slice(0, 8);
    }
    return prefix + "_" + Math.random().toString(36).slice(2, 10);
  }

  function defaultSettings() {
    return {
      title: "MCT 400L e-Football League",
      season: "2026/27",
      minMatches: 15,
      winPts: 3,
      drawPts: 1,
      lossPts: 0,
      matchDuration: "6 mins / half",
      playoffSpots: 4,
      autoForfeitEnabled: true,
      forfeitHours: 48,
      deadlineMode: "sequential_matchday",
      finalized: false
    };
  }

  function defaultRules() {
    return [
      {
        id: "rule_format",
        category: "Format & Scoring",
        title: "Premier League Format & Minimum 15 Matches",
        body: "All matches are played in a Premier League round-robin format. A Win earns 3 points, a Draw earns 1 point, and a Loss earns 0 points. The tournament must run for at least 15 total league matches (if fewer than 6 players register, multi-round Home & Away cycles are scheduled automatically)."
      },
      {
        id: "rule_48h_forfeit",
        category: "Walkovers & Disputes",
        title: "48-Hour Match Deadline (No-Play = Both Lose)",
        body: "Every active fixture must be played and scored within 48 hours. If 48 hours elapse with no match played or no score recorded, the fixture closes automatically as a No-Play Double Loss: both players receive +1 Match Played (MP) and +1 Loss (L) with 0 points awarded and 0 goals added, and the league advances."
      },
      {
        id: "rule_tiebreakers",
        category: "Format & Scoring",
        title: "Standings Tiebreaker Order",
        body: "League positions are determined in strict order: (1) Total Points, (2) Goal Difference (GD = Goals For minus Goals Against), (3) Total Goals Scored (GF), and (4) Head-to-Head record between tied players. If 1st place ends deadlocked on all tiebreakers, a 1-match Golden Goal / Penalty decider crowns the Champion."
      },
      {
        id: "rule_match_settings",
        category: "Match Settings",
        title: "Official e-Football Match Configuration",
        body: "Match Duration: 6 mins/half (unless updated in League Settings). Game Speed: 0 (Normal). Injuries: OFF. Extra Time & Penalties: OFF during regular league fixtures—matches ending level after 90 minutes remain draws."
      },
      {
        id: "rule_conduct",
        category: "Conduct & Fair Play",
        title: "Team Selection, Fair Play & No Time-Wasting",
        body: "Players must agree on club tier rules before Matchday 1. Deliberate time-wasting (excessive back-passing in your own half), pause-spamming during attacks, or distracting opponents is forbidden and may attract a formal warning or 3-point deduction."
      },
      {
        id: "rule_disconnect",
        category: "Walkovers & Disputes",
        title: "Disconnection, Power Cut & Rage-Quit Protocol",
        body: "If a match disconnects unintentionally before half-time, replay the remaining half/minutes while preserving the existing scoreline. Intentional rage-quits or unplugging result in an automatic 3 - 0 forfeit win awarded to the opponent."
      },
      {
        id: "rule_walkover",
        category: "Walkovers & Disputes",
        title: "Late Arrival Walkover & Score Verification",
        body: "Players have a 15-minute grace period from scheduled kickoff. Unexcused no-shows award a 3 - 0 walkover to the present player. Both managers must confirm the full-time score before leaving the console so the Admin logs the official result."
      }
    ];
  }

  function createInitialState() {
    return {
      version: 2,
      settings: defaultSettings(),
      players: [],
      fixtures: [],
      rules: defaultRules(),
      updatedAt: new Date().toISOString()
    };
  }

  function shuffleArray(items, rng) {
    const arr = items.slice();
    const rand = typeof rng === "function" ? rng : Math.random;
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function getInitials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function pickAvatarColor(index) {
    return AVATAR_COLORS[index % AVATAR_COLORS.length];
  }

  /**
   * Generates balanced single round-robin rounds using the Berger circle algorithm.
   * Returns an array of rounds, where each round is an array of { homeId, awayId }.
   */
  function generateSingleRoundRobinRounds(playerIds, rng) {
    if (!Array.isArray(playerIds) || playerIds.length < 2) {
      return [];
    }

    const pool = shuffleArray(playerIds, rng);
    if (pool.length % 2 !== 0) {
      pool.push(null); // Bye
    }

    const n = pool.length;
    const numRounds = n - 1;
    const half = n / 2;
    const rounds = [];

    const fixed = pool[0];
    let rotating = pool.slice(1);

    for (let r = 0; r < numRounds; r++) {
      const currentOrder = [fixed].concat(rotating);
      const matches = [];

      for (let i = 0; i < half; i++) {
        const p1 = currentOrder[i];
        const p2 = currentOrder[n - 1 - i];
        if (!p1 || !p2) continue;

        // Alternate home/away fairness across rounds and slots
        const swap = (r + i) % 2 === 1;
        matches.push({
          homeId: swap ? p2 : p1,
          awayId: swap ? p1 : p2
        });
      }

      rounds.push(shuffleArray(matches, rng));
      // Rotate clockwise: last element moves to front of rotating
      rotating = [rotating[rotating.length - 1]].concat(rotating.slice(0, rotating.length - 1));
    }

    return shuffleArray(rounds, rng);
  }

  /**
   * Generates randomized fixtures according to formatMode:
   * - "single": 1 cycle
   * - "double": 2 cycles (Home & Away)
   * - "triple": 3 cycles
   * - "min_matches": repeats cycles until total generated matches >= targetMinMatches
   */
  function generateFixtures(players, options) {
    const opts = Object.assign(
      {
        formatMode: "min_matches",
        targetMinMatches: 15,
        startRound: 1,
        startMatchNumber: 1,
        rng: Math.random
      },
      options || {}
    );

    const playerIds = players.map(function (p) {
      return p.id;
    });

    if (playerIds.length < 2) {
      return [];
    }

    const matchesPerCycle = (playerIds.length * (playerIds.length - 1)) / 2;
    let cycles = 1;

    if (opts.formatMode === "double") {
      cycles = 2;
    } else if (opts.formatMode === "triple") {
      cycles = 3;
    } else if (opts.formatMode === "min_matches") {
      const target = Math.max(1, Number(opts.targetMinMatches) || 15);
      cycles = Math.ceil(target / matchesPerCycle);
    }

    const generated = [];
    let currentRound = Math.max(1, Number(opts.startRound) || 1);
    let matchNumber = Math.max(1, Number(opts.startMatchNumber) || 1);
    let previousCycleRounds = null;

    for (let c = 0; c < cycles; c++) {
      let cycleRounds;
      if (c % 2 === 1 && previousCycleRounds) {
        // Mirror Home/Away from the previous cycle and shuffle matchday order
        cycleRounds = shuffleArray(
          previousCycleRounds.map(function (rnd) {
            return rnd.map(function (m) {
              return { homeId: m.awayId, awayId: m.homeId };
            });
          }),
          opts.rng
        );
      } else {
        cycleRounds = generateSingleRoundRobinRounds(playerIds, opts.rng);
        previousCycleRounds = cycleRounds;
      }

      for (let r = 0; r < cycleRounds.length; r++) {
        const roundMatches = cycleRounds[r];
        for (let m = 0; m < roundMatches.length; m++) {
          generated.push({
            id: createId("fix"),
            matchNumber: matchNumber++,
            round: currentRound,
            homeId: roundMatches[m].homeId,
            awayId: roundMatches[m].awayId,
            homeGoals: null,
            awayGoals: null,
            status: "upcoming",
            outcomeType: "normal",
            note: "",
            createdAt: new Date().toISOString(),
            deadlineAt: null,
            playedAt: null
          });
        }
        currentRound++;
      }
    }

    return generated;
  }

  function reindexFixtures(fixtures) {
    return fixtures.map(function (f, idx) {
      return Object.assign({}, f, { matchNumber: idx + 1 });
    });
  }

  function formatCountdown(deadlineIso, nowMs) {
    if (!deadlineIso) {
      return { state: "queued", label: "Queued" };
    }
    const now = typeof nowMs === "number" ? nowMs : Date.now();
    const target = Date.parse(deadlineIso);
    if (Number.isNaN(target)) {
      return { state: "queued", label: "Queued" };
    }
    const diff = target - now;
    if (diff <= 0) {
      return { state: "expired", label: "48h Expired" };
    }
    const totalMinutes = Math.floor(diff / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const label = hours > 0 ? hours + "h " + minutes + "m left" : minutes + "m left";
    return {
      state: hours < 12 ? "warning" : "active",
      label: label
    };
  }

  /**
   * Activates 48h deadlines (sequentially by matchday or all at once) and automatically
   * closes expired unplayed fixtures as a Double Loss (+1 MP, +1 L, +0 Pts for both).
   */
  function syncFixtureDeadlines(fixtures, settings, nowMs) {
    const cfg = Object.assign(defaultSettings(), settings || {});
    const now = typeof nowMs === "number" ? nowMs : Date.now();
    const forfeitHours = Math.max(1, Number(cfg.forfeitHours) || 48);
    const windowMs = forfeitHours * 3600000;
    const deadlineMode = cfg.deadlineMode === "all_at_once" ? "all_at_once" : "sequential_matchday";

    const list = fixtures.map(function (f) {
      return Object.assign({}, f);
    });

    if (!cfg.autoForfeitEnabled) {
      return {
        fixtures: list,
        expiredFixtures: [],
        changed: false
      };
    }

    let changed = false;
    const expiredFixtures = [];

    function markExpired(f) {
      f.status = "played";
      f.outcomeType = "double_loss";
      f.homeGoals = 0;
      f.awayGoals = 0;
      f.playedAt = f.deadlineAt || new Date(now).toISOString();
      if (!f.note) {
        f.note = forfeitHours + "h No-Play (Both Lost)";
      }
      changed = true;
      expiredFixtures.push(f);
    }

    if (deadlineMode === "all_at_once") {
      list.forEach(function (f) {
        if (f.status !== "upcoming") return;
        if (!f.deadlineAt) {
          f.deadlineAt = new Date(now + windowMs).toISOString();
          changed = true;
        }
        const deadlineMs = Date.parse(f.deadlineAt);
        if (!Number.isNaN(deadlineMs) && deadlineMs <= now) {
          markExpired(f);
        }
      });

      return {
        fixtures: list,
        expiredFixtures: expiredFixtures,
        changed: changed
      };
    }

    // Sequential by Matchday
    let baseStartMs = now;
    const maxIterations = list.length + 2;

    for (let step = 0; step < maxIterations; step++) {
      const upcoming = list.filter(function (f) {
        return f.status === "upcoming";
      });
      if (upcoming.length === 0) break;

      const activeRound = upcoming.reduce(function (minR, f) {
        return Math.min(minR, f.round);
      }, upcoming[0].round);

      const roundUpcoming = upcoming.filter(function (f) {
        return f.round === activeRound;
      });

      roundUpcoming.forEach(function (f) {
        if (!f.deadlineAt) {
          f.deadlineAt = new Date(baseStartMs + windowMs).toISOString();
          changed = true;
        }
      });

      let roundHadExpiry = false;
      let latestExpiryMs = 0;

      roundUpcoming.forEach(function (f) {
        const deadlineMs = Date.parse(f.deadlineAt);
        if (!Number.isNaN(deadlineMs) && deadlineMs <= now) {
          markExpired(f);
          roundHadExpiry = true;
          if (latestExpiryMs === 0 || deadlineMs > latestExpiryMs) {
            latestExpiryMs = deadlineMs;
          }
        }
      });

      const stillRemainingInRound = list.some(function (f) {
        return f.status === "upcoming" && f.round === activeRound;
      });

      if (!roundHadExpiry || stillRemainingInRound) {
        break;
      }

      baseStartMs = latestExpiryMs;
    }

    return {
      fixtures: list,
      expiredFixtures: expiredFixtures,
      changed: changed
    };
  }

  /**
   * Computes Premier League standings with Points, GD, GF, Form, and Head-to-Head tiebreaking.
   */
  function computeStandings(players, fixtures, settings) {
    const cfg = Object.assign(defaultSettings(), settings || {});
    const winPts = Number(cfg.winPts);
    const drawPts = Number(cfg.drawPts);
    const lossPts = Number(cfg.lossPts);

    const rowsMap = {};
    players.forEach(function (player) {
      rowsMap[player.id] = {
        playerId: player.id,
        name: player.name,
        club: player.club || "",
        contact: player.contact || "",
        color: player.color || AVATAR_COLORS[0],
        mp: 0,
        w: 0,
        d: 0,
        l: 0,
        gf: 0,
        ga: 0,
        gd: 0,
        pts: 0,
        form: []
      };
    });

    const playedFixtures = fixtures
      .filter(function (f) {
        return (
          f.status === "played" &&
          Number.isInteger(f.homeGoals) &&
          Number.isInteger(f.awayGoals) &&
          rowsMap[f.homeId] &&
          rowsMap[f.awayId]
        );
      })
      .slice()
      .sort(function (a, b) {
        if (a.round !== b.round) return a.round - b.round;
        return (a.matchNumber || 0) - (b.matchNumber || 0);
      });

    playedFixtures.forEach(function (f) {
      const home = rowsMap[f.homeId];
      const away = rowsMap[f.awayId];

      home.mp += 1;
      away.mp += 1;

      if (f.outcomeType === "double_loss") {
        home.l += 1;
        home.pts += lossPts;
        home.form.push("L");
        away.l += 1;
        away.pts += lossPts;
        away.form.push("L");
        return;
      }

      const hg = f.homeGoals;
      const ag = f.awayGoals;

      home.gf += hg;
      home.ga += ag;
      away.gf += ag;
      away.ga += hg;

      if (hg > ag) {
        home.w += 1;
        home.pts += winPts;
        home.form.push("W");
        away.l += 1;
        away.pts += lossPts;
        away.form.push("L");
      } else if (hg < ag) {
        away.w += 1;
        away.pts += winPts;
        away.form.push("W");
        home.l += 1;
        home.pts += lossPts;
        home.form.push("L");
      } else {
        home.d += 1;
        home.pts += drawPts;
        home.form.push("D");
        away.d += 1;
        away.pts += drawPts;
        away.form.push("D");
      }
    });

    const rows = Object.values(rowsMap).map(function (row) {
      row.gd = row.gf - row.ga;
      row.form = row.form.slice(-5);
      return row;
    });

    // Primary sort: Points desc, GD desc, GF desc
    rows.sort(function (a, b) {
      if (b.pts !== a.pts) return b.pts - a.pts;
      if (b.gd !== a.gd) return b.gd - a.gd;
      if (b.gf !== a.gf) return b.gf - a.gf;
      return a.name.localeCompare(b.name);
    });

    // Apply Head-to-Head tiebreak for groups identical on (pts, gd, gf)
    let i = 0;
    while (i < rows.length) {
      let j = i + 1;
      while (
        j < rows.length &&
        rows[j].pts === rows[i].pts &&
        rows[j].gd === rows[i].gd &&
        rows[j].gf === rows[i].gf
      ) {
        j++;
      }

      if (j - i > 1) {
        const tiedGroup = rows.slice(i, j);
        const tiedIds = new Set(
          tiedGroup.map(function (r) {
            return r.playerId;
          })
        );
        const h2h = {};
        tiedIds.forEach(function (id) {
          h2h[id] = { pts: 0, gd: 0, gf: 0 };
        });

        playedFixtures.forEach(function (f) {
          if (tiedIds.has(f.homeId) && tiedIds.has(f.awayId)) {
            if (f.outcomeType === "double_loss") {
              h2h[f.homeId].pts += lossPts;
              h2h[f.awayId].pts += lossPts;
              return;
            }
            const hg = f.homeGoals;
            const ag = f.awayGoals;
            h2h[f.homeId].gf += hg;
            h2h[f.homeId].gd += hg - ag;
            h2h[f.awayId].gf += ag;
            h2h[f.awayId].gd += ag - hg;

            if (hg > ag) {
              h2h[f.homeId].pts += winPts;
              h2h[f.awayId].pts += lossPts;
            } else if (hg < ag) {
              h2h[f.awayId].pts += winPts;
              h2h[f.homeId].pts += lossPts;
            } else {
              h2h[f.homeId].pts += drawPts;
              h2h[f.awayId].pts += drawPts;
            }
          }
        });

        tiedGroup.sort(function (a, b) {
          const ha = h2h[a.playerId];
          const hb = h2h[b.playerId];
          if (hb.pts !== ha.pts) return hb.pts - ha.pts;
          if (hb.gd !== ha.gd) return hb.gd - ha.gd;
          if (hb.gf !== ha.gf) return hb.gf - ha.gf;
          return a.name.localeCompare(b.name);
        });

        for (let k = 0; k < tiedGroup.length; k++) {
          rows[i + k] = tiedGroup[k];
        }
      }
      i = j;
    }

    return rows.map(function (row, idx) {
      return Object.assign({}, row, { position: idx + 1 });
    });
  }

  function computeSeasonSummary(players, fixtures, settings) {
    const cfg = Object.assign(defaultSettings(), settings || {});
    const standings = computeStandings(players, fixtures, cfg);
    const playerMap = {};
    players.forEach(function (p) {
      playerMap[p.id] = p;
    });

    const played = fixtures.filter(function (f) {
      return (
        f.status === "played" &&
        Number.isInteger(f.homeGoals) &&
        Number.isInteger(f.awayGoals) &&
        playerMap[f.homeId] &&
        playerMap[f.awayId]
      );
    });

    const totalMatches = fixtures.length;
    const playedMatches = played.length;
    const remainingMatches = Math.max(0, totalMatches - playedMatches);
    const completionPct = totalMatches > 0 ? Math.round((playedMatches / totalMatches) * 100) : 0;
    const minMatches = Math.max(1, Number(cfg.minMatches) || 15);
    const meetsMinMatches = playedMatches >= minMatches;
    const allScheduledPlayed = totalMatches > 0 && remainingMatches === 0;
    const isCompleted = Boolean(cfg.finalized) || (allScheduledPlayed && meetsMinMatches);

    let totalGoals = 0;
    let biggestWin = null;
    let highestScoringMatch = null;

    played.forEach(function (f) {
      if (f.outcomeType === "double_loss") {
        return;
      }
      const hg = f.homeGoals;
      const ag = f.awayGoals;
      const sum = hg + ag;
      const diff = Math.abs(hg - ag);
      totalGoals += sum;

      if (diff > 0 && (!biggestWin || diff > biggestWin.diff || (diff === biggestWin.diff && sum > biggestWin.sum))) {
        biggestWin = {
          fixture: f,
          diff: diff,
          sum: sum,
          winnerName: hg > ag ? playerMap[f.homeId].name : playerMap[f.awayId].name,
          loserName: hg > ag ? playerMap[f.awayId].name : playerMap[f.homeId].name,
          scoreline: hg > ag ? hg + " - " + ag : ag + " - " + hg
        };
      }

      if (!highestScoringMatch || sum > highestScoringMatch.sum) {
        highestScoringMatch = {
          fixture: f,
          sum: sum,
          homeName: playerMap[f.homeId].name,
          awayName: playerMap[f.awayId].name,
          scoreline: hg + " - " + ag
        };
      }
    });

    const activeRows = standings.filter(function (r) {
      return r.mp > 0;
    });

    let topAttack = null;
    if (activeRows.length > 0) {
      topAttack = activeRows
        .slice()
        .sort(function (a, b) {
          if (b.gf !== a.gf) return b.gf - a.gf;
          return b.gd - a.gd;
        })[0];
    }

    let bestDefense = null;
    if (activeRows.length > 0) {
      bestDefense = activeRows
        .slice()
        .sort(function (a, b) {
          const avgA = a.ga / a.mp;
          const avgB = b.ga / b.mp;
          if (avgA !== avgB) return avgA - avgB;
          if (a.ga !== b.ga) return a.ga - b.ga;
          return b.pts - a.pts;
        })[0];
    }

    const deadlockedAtTop =
      standings.length >= 2 &&
      standings[0].pts === standings[1].pts &&
      standings[0].gd === standings[1].gd &&
      standings[0].gf === standings[1].gf &&
      playedMatches > 0;

    return {
      standings: standings,
      totalMatches: totalMatches,
      playedMatches: playedMatches,
      remainingMatches: remainingMatches,
      completionPct: completionPct,
      minMatches: minMatches,
      meetsMinMatches: meetsMinMatches,
      allScheduledPlayed: allScheduledPlayed,
      isCompleted: isCompleted,
      totalGoals: totalGoals,
      avgGoalsPerMatch: playedMatches > 0 ? (totalGoals / playedMatches).toFixed(2) : "0.00",
      champion: standings[0] || null,
      runnerUp: standings[1] || null,
      thirdPlace: standings[2] || null,
      topAttack: topAttack,
      bestDefense: bestDefense,
      biggestWin: biggestWin,
      highestScoringMatch: highestScoringMatch,
      deadlockedAtTop: deadlockedAtTop
    };
  }

  function formatWhatsAppReport(state, includeFullResults) {
    const summary = computeSeasonSummary(state.players, state.fixtures, state.settings);
    const title = (state.settings && state.settings.title) || "MCT 400L e-Football League";
    const season = (state.settings && state.settings.season) || "2026/27";
    const playerMap = {};
    state.players.forEach(function (p) {
      playerMap[p.id] = p;
    });

    const lines = [];
    lines.push("*" + title + "* (" + season + ")");
    lines.push("UNN Mechatronics Engineering • 400 Level");
    lines.push("Progress: " + summary.playedMatches + "/" + summary.totalMatches + " matches played (Min target: " + summary.minMatches + ")");
    lines.push("");

    if (summary.isCompleted && summary.champion) {
      lines.push("🏆 *CHAMPION: " + summary.champion.name + "* (" + summary.champion.pts + " pts, GD " + (summary.champion.gd >= 0 ? "+" + summary.champion.gd : summary.champion.gd) + ")");
      lines.push("");
    }

    lines.push("*LEAGUE TABLE*");
    if (summary.standings.length === 0) {
      lines.push("_No players registered yet._");
    } else {
      lines.push("```");
      lines.push("#  Player           MP  W-D-L   GD  Pts");
      summary.standings.forEach(function (r) {
        const pos = String(r.position).padEnd(2, " ");
        const name = r.name.slice(0, 15).padEnd(15, " ");
        const mp = String(r.mp).padStart(2, " ");
        const wdl = (r.w + "-" + r.d + "-" + r.l).padStart(5, " ");
        const gdStr = (r.gd > 0 ? "+" + r.gd : String(r.gd)).padStart(4, " ");
        const pts = String(r.pts).padStart(4, " ");
        lines.push(pos + " " + name + " " + mp + " " + wdl + " " + gdStr + " " + pts);
      });
      lines.push("```");
    }

    const played = state.fixtures.filter(function (f) {
      return f.status === "played";
    });
    const recent = includeFullResults ? played : played.slice(-5);
    if (recent.length > 0) {
      lines.push("");
      lines.push(includeFullResults ? "*ALL RECORDED RESULTS*" : "*LATEST RESULTS*");
      recent.forEach(function (f) {
        const h = playerMap[f.homeId] ? playerMap[f.homeId].name : "?";
        const a = playerMap[f.awayId] ? playerMap[f.awayId].name : "?";
        if (f.outcomeType === "double_loss") {
          lines.push("• MD" + f.round + ": " + h + " vs " + a + " — NO-PLAY (Both Lost)");
        } else {
          lines.push("• MD" + f.round + ": " + h + " " + f.homeGoals + " - " + f.awayGoals + " " + a);
        }
      });
    }

    if (includeFullResults && summary.playedMatches > 0) {
      lines.push("");
      lines.push("*SEASON AWARDS*");
      if (summary.topAttack) {
        lines.push("⚽ Golden Boot (Team Goals): " + summary.topAttack.name + " (" + summary.topAttack.gf + " GF)");
      }
      if (summary.bestDefense) {
        lines.push("🧤 Best Defense: " + summary.bestDefense.name + " (" + summary.bestDefense.ga + " GA)");
      }
      if (summary.biggestWin) {
        lines.push("💥 Biggest Win: " + summary.biggestWin.winnerName + " " + summary.biggestWin.scoreline + " " + summary.biggestWin.loserName);
      }
    }

    const upcoming = state.fixtures.filter(function (f) {
      return f.status === "upcoming";
    }).slice(0, 5);
    if (upcoming.length > 0 && !includeFullResults) {
      lines.push("");
      lines.push("*NEXT FIXTURES*");
      upcoming.forEach(function (f) {
        const h = playerMap[f.homeId] ? playerMap[f.homeId].name : "?";
        const a = playerMap[f.awayId] ? playerMap[f.awayId].name : "?";
        lines.push("• MD" + f.round + ": " + h + " vs " + a);
      });
    }

    return lines.join("\n");
  }

  function createDemoLeagueState() {
    const base = createInitialState();
    const demoPlayers = [
      { name: "Chidi", club: "Arsenal", contact: "MCT-401" },
      { name: "Tunde", club: "Real Madrid", contact: "MCT-408" },
      { name: "Obinna", club: "Man City", contact: "MCT-412" },
      { name: "Kelechi", club: "Liverpool", contact: "MCT-419" },
      { name: "Ibrahim", club: "Barcelona", contact: "MCT-425" },
      { name: "Nnamdi", club: "Bayern Munich", contact: "MCT-431" }
    ].map(function (p, idx) {
      return {
        id: "ply_demo_" + (idx + 1),
        name: p.name,
        club: p.club,
        contact: p.contact,
        color: pickAvatarColor(idx),
        createdAt: new Date().toISOString()
      };
    });

    // 6 players -> single round-robin = exactly 15 matches!
    const fixtures = generateFixtures(demoPlayers, {
      formatMode: "min_matches",
      targetMinMatches: 15
    });

    // Pre-fill first 11 matches so user sees live table, GD, Form, AND 4 upcoming matches to record!
    const sampleScores = [
      [3, 1],
      [2, 2],
      [1, 0],
      [4, 2],
      [0, 1],
      [2, 0],
      [1, 1],
      [3, 2],
      [0, 2],
      [2, 1],
      [3, 0]
    ];

    for (let i = 0; i < sampleScores.length && i < fixtures.length; i++) {
      fixtures[i].homeGoals = sampleScores[i][0];
      fixtures[i].awayGoals = sampleScores[i][1];
      fixtures[i].status = "played";
      fixtures[i].playedAt = new Date(Date.now() - (sampleScores.length - i) * 3600000).toISOString();
    }

    base.players = demoPlayers;
    base.fixtures = syncFixtureDeadlines(fixtures, base.settings).fixtures;
    return base;
  }

  const api = {
    AVATAR_COLORS: AVATAR_COLORS,
    createId: createId,
    defaultSettings: defaultSettings,
    defaultRules: defaultRules,
    createInitialState: createInitialState,
    createDemoLeagueState: createDemoLeagueState,
    shuffleArray: shuffleArray,
    getInitials: getInitials,
    pickAvatarColor: pickAvatarColor,
    generateSingleRoundRobinRounds: generateSingleRoundRobinRounds,
    generateFixtures: generateFixtures,
    reindexFixtures: reindexFixtures,
    formatCountdown: formatCountdown,
    syncFixtureDeadlines: syncFixtureDeadlines,
    computeStandings: computeStandings,
    computeSeasonSummary: computeSeasonSummary,
    formatWhatsAppReport: formatWhatsAppReport
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.LeagueEngine = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
