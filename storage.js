(function (global) {
  "use strict";

  const STORAGE_KEY = "mct_400l_efootball_league_v1";

  function sanitizeState(raw) {
    const fallback = global.LeagueEngine.createInitialState();
    if (!raw || typeof raw !== "object") {
      return fallback;
    }

    const settings = Object.assign(
      fallback.settings,
      raw.settings && typeof raw.settings === "object" ? raw.settings : {}
    );
    settings.minMatches = Math.max(1, Number(settings.minMatches) || 15);
    settings.winPts = Math.max(0, Number(settings.winPts));
    if (Number.isNaN(settings.winPts)) settings.winPts = 3;
    settings.drawPts = Math.max(0, Number(settings.drawPts));
    if (Number.isNaN(settings.drawPts)) settings.drawPts = 1;
    settings.lossPts = Math.max(0, Number(settings.lossPts));
    if (Number.isNaN(settings.lossPts)) settings.lossPts = 0;
    settings.playoffSpots = Math.max(1, Number(settings.playoffSpots) || 4);
    settings.autoForfeitEnabled = settings.autoForfeitEnabled !== false;
    settings.forfeitHours = Math.max(1, Number(settings.forfeitHours) || 48);
    settings.deadlineMode = settings.deadlineMode === "all_at_once" ? "all_at_once" : "sequential_matchday";
    settings.finalized = Boolean(settings.finalized);

    const players = Array.isArray(raw.players)
      ? raw.players
          .filter(function (p) {
            return p && typeof p.id === "string" && typeof p.name === "string" && p.name.trim();
          })
          .map(function (p, idx) {
            return {
              id: p.id,
              name: p.name.trim(),
              club: typeof p.club === "string" ? p.club.trim() : "",
              contact: typeof p.contact === "string" ? p.contact.trim() : "",
              color: typeof p.color === "string" && p.color ? p.color : global.LeagueEngine.pickAvatarColor(idx),
              createdAt: p.createdAt || new Date().toISOString()
            };
          })
      : [];

    const playerIds = new Set(
      players.map(function (p) {
        return p.id;
      })
    );

    const fixtures = Array.isArray(raw.fixtures)
      ? raw.fixtures
          .filter(function (f) {
            return (
              f &&
              typeof f.id === "string" &&
              playerIds.has(f.homeId) &&
              playerIds.has(f.awayId) &&
              f.homeId !== f.awayId
            );
          })
          .map(function (f, idx) {
            const outcomeType = typeof f.outcomeType === "string" ? f.outcomeType : "normal";
            const isPlayed =
              f.status === "played" &&
              ((Number.isInteger(Number(f.homeGoals)) &&
                Number.isInteger(Number(f.awayGoals)) &&
                Number(f.homeGoals) >= 0 &&
                Number(f.awayGoals) >= 0) ||
                outcomeType === "double_loss");

            return {
              id: f.id,
              matchNumber: Number(f.matchNumber) || idx + 1,
              round: Math.max(1, Number(f.round) || 1),
              homeId: f.homeId,
              awayId: f.awayId,
              homeGoals: isPlayed ? (outcomeType === "double_loss" ? 0 : Number(f.homeGoals)) : null,
              awayGoals: isPlayed ? (outcomeType === "double_loss" ? 0 : Number(f.awayGoals)) : null,
              status: isPlayed ? "played" : "upcoming",
              outcomeType: outcomeType,
              note: typeof f.note === "string" ? f.note.trim() : "",
              createdAt: f.createdAt || new Date().toISOString(),
              deadlineAt: typeof f.deadlineAt === "string" && f.deadlineAt ? f.deadlineAt : null,
              playedAt: isPlayed ? f.playedAt || new Date().toISOString() : null
            };
          })
      : [];

    const rules =
      Array.isArray(raw.rules) && raw.rules.length > 0
        ? raw.rules
            .filter(function (r) {
              return r && typeof r.title === "string" && typeof r.body === "string";
            })
            .map(function (r) {
              return {
                id: r.id || global.LeagueEngine.createId("rule"),
                category: r.category || "Format & Scoring",
                title: r.title.trim(),
                body: r.body.trim()
              };
            })
        : fallback.rules;

    const rawVersion = Number(raw.version) || 1;
    if (
      rawVersion < 2 &&
      !rules.some(function (r) {
        return r.id === "rule_48h_forfeit";
      })
    ) {
      const rule48h = fallback.rules.find(function (r) {
        return r.id === "rule_48h_forfeit";
      });
      if (rule48h) {
        rules.splice(Math.min(1, rules.length), 0, rule48h);
      }
    }

    return {
      version: 2,
      settings: settings,
      players: players,
      fixtures: global.LeagueEngine.reindexFixtures(fixtures),
      rules: rules,
      updatedAt: raw.updatedAt || new Date().toISOString(),
      publishedAt: raw.publishedAt || null
    };
  }

  function loadState() {
    try {
      const serialized = global.localStorage.getItem(STORAGE_KEY);
      if (!serialized) {
        return global.LeagueEngine.createInitialState();
      }
      const parsed = JSON.parse(serialized);
      return sanitizeState(parsed);
    } catch (_err) {
      return global.LeagueEngine.createInitialState();
    }
  }

  function saveState(state) {
    const clean = sanitizeState(state);
    clean.updatedAt = new Date().toISOString();
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch (_err) {
      // Ignore quota errors gracefully
    }
    return clean;
  }

  function clearState() {
    try {
      global.localStorage.removeItem(STORAGE_KEY);
    } catch (_err) {
      // Ignore
    }
    return global.LeagueEngine.createInitialState();
  }

  global.LeagueStorage = {
    STORAGE_KEY: STORAGE_KEY,
    loadState: loadState,
    saveState: saveState,
    clearState: clearState,
    sanitizeState: sanitizeState
  };
})(window);
