(function () {
  "use strict";

  const Engine = window.LeagueEngine;
  const Storage = window.LeagueStorage;
  const Publisher = window.LeaguePublisher;

  const isAdmin = Publisher.isAdminMode();
  let viewerSource = isAdmin ? "admin_local" : "loading";
  let state = isAdmin ? Storage.loadState() : Engine.createInitialState();
  let activeTab = "standings";
  let activeScoreFixtureId = null;

  document.body.classList.toggle("is-admin", isAdmin);
  document.body.classList.toggle("is-viewer", !isAdmin);

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message, isError) {
    const stack = $("toastStack");
    const toast = document.createElement("div");
    toast.className = "toast" + (isError ? " error" : "");
    toast.textContent = message;
    stack.appendChild(toast);
    setTimeout(function () {
      toast.remove();
    }, 3200);
  }

  function commitState(nextState) {
    if (!isAdmin) return;
    const preSaved = Storage.sanitizeState(nextState);
    const synced = Engine.syncFixtureDeadlines(preSaved.fixtures, preSaved.settings);
    if (synced.changed) {
      preSaved.fixtures = synced.fixtures;
    }
    state = Storage.saveState(preSaved);
    renderAll();
    if (synced.expiredFixtures.length > 0) {
      const n = synced.expiredFixtures.length;
      showToast(
        n +
          " fixture" +
          (n > 1 ? "s" : "") +
          " hit the " +
          state.settings.forfeitHours +
          "h deadline — marked Both Lost (+1 MP, +0 Pts)."
      );
    }
  }

  function runDeadlineCheck(showToastOnExpiry) {
    const synced = Engine.syncFixtureDeadlines(state.fixtures, state.settings);
    if (synced.changed) {
      if (isAdmin) {
        state = Storage.saveState(Object.assign({}, state, { fixtures: synced.fixtures }));
        renderAll();
        if (showToastOnExpiry && synced.expiredFixtures.length > 0) {
          const n = synced.expiredFixtures.length;
          showToast(
            n +
              " fixture" +
              (n > 1 ? "s" : "") +
              " exceeded " +
              state.settings.forfeitHours +
              "h without a score — marked Both Lost (+1 MP, +0 Pts)."
          );
        }
      } else {
        state = Object.assign({}, state, { fixtures: synced.fixtures });
        renderAll();
      }
      return;
    }
    // Keep live countdown labels fresh without touching open modals
    const summary = Engine.computeSeasonSummary(state.players, state.fixtures, state.settings);
    renderStandingsTab(summary);
    renderFixturesTab();
  }

  function formatTimestamp(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  async function loadPublicLiveData(showSuccessToast) {
    try {
      const remoteRaw = await Publisher.fetchRemoteLeagueData();
      const sanitized = Storage.sanitizeState(remoteRaw);
      const synced = Engine.syncFixtureDeadlines(sanitized.fixtures, sanitized.settings);
      sanitized.fixtures = synced.fixtures;
      state = sanitized;
      viewerSource = "remote";
      renderAll();
      if (showSuccessToast) showToast("Refreshed latest published standings!");
    } catch (_err) {
      const localFallback = Storage.loadState();
      const synced = Engine.syncFixtureDeadlines(localFallback.fixtures, localFallback.settings);
      localFallback.fixtures = synced.fixtures;
      state = localFallback;
      viewerSource = "local_fallback";
      renderAll();
      if (showSuccessToast) {
        showToast("Showing local preview (deploy on GitHub Pages for live league-data.json).", true);
      }
    }
  }

  async function hydrateAdminIfEmpty() {
    if (!isAdmin) return;
    if (state.players.length > 0 || state.fixtures.length > 0) return;
    try {
      const remoteRaw = await Publisher.fetchRemoteLeagueData();
      const sanitized = Storage.sanitizeState(remoteRaw);
      if (sanitized.players.length > 0 || sanitized.fixtures.length > 0) {
        state = Storage.saveState(sanitized);
        Publisher.savePublishMeta({
          lastPublishedAt: sanitized.publishedAt || sanitized.updatedAt,
          lastPublishedDigest: Publisher.computeStateDigest(state)
        });
        renderAll();
        showToast("Loaded existing live league data from GitHub.");
      }
    } catch (_err) {
      // No remote data yet or opened via file:// — ignore silently
    }
  }

  function switchTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll(".nav-tab").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
    });
    document.querySelectorAll(".tab-panel").forEach(function (panel) {
      panel.classList.toggle("active", panel.id === "tab-" + tabName);
    });
  }

  function openModal(id) {
    const modal = $(id);
    if (modal) modal.classList.remove("hidden");
  }

  function closeModal(id) {
    const modal = $(id);
    if (modal) modal.classList.add("hidden");
  }

  function getPlayerMap() {
    const map = {};
    state.players.forEach(function (p) {
      map[p.id] = p;
    });
    return map;
  }

  function renderModeStrip() {
    const el = $("modeStripText");
    if (isAdmin) {
      const meta = Publisher.loadPublishMeta();
      const cfg = Publisher.loadGitHubConfig();
      const currentDigest = Publisher.computeStateDigest(state);
      const hasContent = state.players.length > 0 || state.fixtures.length > 0;
      const inSync = Boolean(meta.lastPublishedAt && meta.lastPublishedDigest === currentDigest);

      if (!cfg.token) {
        el.innerHTML =
          '<span class="badge badge-gold">SETUP NEEDED</span> Click <strong>⚙ Setup</strong> once to connect your GitHub token so <strong>Publish Live</strong> pushes straight to everyone\'s link.';
      } else if (inSync) {
        el.innerHTML =
          '<span class="badge badge-green">✓ Live in Sync</span> Public link updated at ' +
          escapeHtml(formatTimestamp(meta.lastPublishedAt));
      } else if (hasContent) {
        el.innerHTML =
          '<span class="badge badge-gold">● Unpublished Changes</span> Saved locally — click <strong>🚀 Publish Live</strong> so classmates see updates.';
      } else {
        el.innerHTML =
          '<span class="badge badge-muted">ADMIN WORKSPACE</span> Add players &amp; fixtures, then click <strong>Publish Live</strong>.';
      }
      return;
    }

    if (viewerSource === "loading") {
      el.innerHTML = '<span class="badge badge-muted">LOADING</span> Fetching official league standings...';
    } else if (viewerSource === "local_fallback") {
      el.innerHTML =
        '<span class="badge badge-muted">LOCAL PREVIEW</span> Showing browser cache (live <code>league-data.json</code> loads when hosted on GitHub Pages).';
    } else {
      const ts = state.publishedAt || state.updatedAt;
      el.innerHTML =
        '<span class="badge badge-green">LIVE OFFICIAL TABLE</span> Read-only view • Last published by David: ' +
        escapeHtml(formatTimestamp(ts));
    }
  }

  function renderHeaderAndOnboarding(summary) {
    $("leagueTitleHeading").textContent = state.settings.title || "MCT 400L e-Football League";
    document.title = (state.settings.title || "MCT 400L e-Football League") + " — UNN Mechatronics";

    $("statSeasonName").textContent = state.settings.season || "2026/27";
    $("statPlayerCount").textContent = String(state.players.length);
    $("statMatchProgress").textContent = summary.playedMatches + " / " + summary.totalMatches;
    $("statMinTarget").textContent = String(summary.minMatches) + (summary.meetsMinMatches ? " ✓" : "");
    $("statLeader").textContent =
      summary.champion && summary.playedMatches > 0 ? summary.champion.name + " (" + summary.champion.pts + " pts)" : "—";

    $("seasonProgressBar").style.width = summary.completionPct + "%";
    $("seasonProgressLabel").textContent =
      summary.totalMatches > 0
        ? summary.completionPct + "% (" + summary.playedMatches + "/" + summary.totalMatches + ")"
        : "No fixtures yet";

    const showOnboarding = isAdmin && (state.players.length === 0 || state.fixtures.length === 0);
    $("onboardingBanner").classList.toggle("hidden", !showOnboarding);

    const showViewerWaiting = !isAdmin && viewerSource !== "loading" && state.players.length === 0;
    $("viewerWaitingBanner").classList.toggle("hidden", !showViewerWaiting);

    const hasFixtures = state.fixtures.length > 0;
    $("btnQuickScore").disabled = !hasFixtures;
    $("btnQuickScore").title = hasFixtures ? "Record a match result" : "Generate or add fixtures first";

    $("linkViewPublic").href = Publisher.getPublicUrl();
    renderModeStrip();
  }

  function renderStandingsTab(summary) {
    const tbody = $("standingsBody");
    const emptyEl = $("standingsEmpty");
    const standings = summary.standings;

    if (standings.length === 0) {
      tbody.innerHTML = "";
      emptyEl.classList.remove("hidden");
    } else {
      emptyEl.classList.add("hidden");
      const playoffCut = Math.min(state.settings.playoffSpots || 4, Math.max(1, standings.length - 1));

      tbody.innerHTML = standings
        .map(function (row) {
          let zoneClass = "";
          if (row.position === 1 && summary.playedMatches > 0) {
            zoneClass = "zone-champ";
          } else if (row.position <= playoffCut && standings.length > 2) {
            zoneClass = "zone-playoff";
          } else if (standings.length >= 4 && row.position === standings.length) {
            zoneClass = "zone-bottom";
          }

          const gdClass = row.gd > 0 ? "gd-pos" : row.gd < 0 ? "gd-neg" : "gd-zero";
          const gdLabel = row.gd > 0 ? "+" + row.gd : String(row.gd);
          const formHtml =
            row.form.length > 0
              ? row.form
                  .map(function (res) {
                    return '<span class="form-pill form-' + res + '">' + res + "</span>";
                  })
                  .join("")
              : '<span class="help-text">—</span>';

          return (
            '<tr class="' +
            zoneClass +
            '">' +
            '<td class="col-pos"><span class="pos-badge">' +
            row.position +
            "</span></td>" +
            '<td class="col-player">' +
            '<div class="player-cell">' +
            '<span class="avatar-dot" style="background:' +
            escapeHtml(row.color) +
            '">' +
            escapeHtml(Engine.getInitials(row.name)) +
            "</span>" +
            '<div class="player-meta">' +
            '<span class="player-name">' +
            escapeHtml(row.name) +
            "</span>" +
            (row.club ? '<span class="player-club">' + escapeHtml(row.club) + "</span>" : "") +
            "</div></div></td>" +
            "<td>" +
            row.mp +
            "</td>" +
            "<td>" +
            row.w +
            "</td>" +
            "<td>" +
            row.d +
            "</td>" +
            "<td>" +
            row.l +
            "</td>" +
            '<td class="hide-xs">' +
            row.gf +
            "</td>" +
            '<td class="hide-xs">' +
            row.ga +
            "</td>" +
            '<td class="' +
            gdClass +
            '">' +
            gdLabel +
            "</td>" +
            '<td class="col-pts">' +
            row.pts +
            "</td>" +
            '<td class="col-form hide-sm"><div class="form-strip">' +
            formHtml +
            "</div></td>" +
            "</tr>"
          );
        })
        .join("");
    }

    const playerMap = getPlayerMap();
    const upcoming = state.fixtures
      .filter(function (f) {
        return f.status === "upcoming" && playerMap[f.homeId] && playerMap[f.awayId];
      })
      .slice(0, 5);

    const recent = state.fixtures
      .filter(function (f) {
        return f.status === "played" && playerMap[f.homeId] && playerMap[f.awayId];
      })
      .slice(-5)
      .reverse();

    $("nextMatchesList").innerHTML =
      upcoming.length > 0
        ? upcoming
            .map(function (f) {
              const cd = state.settings.autoForfeitEnabled ? Engine.formatCountdown(f.deadlineAt) : null;
              const cdBadge = cd
                ? ' <span class="badge ' +
                  (cd.state === "warning" ? "badge-gold" : cd.state === "active" ? "badge-sky" : "badge-muted") +
                  '">⏱ ' +
                  escapeHtml(cd.label) +
                  "</span>"
                : "";
              return (
                '<div class="mini-match">' +
                '<div class="mini-match-teams">' +
                '<span class="badge badge-muted">MD' +
                f.round +
                "</span>" +
                cdBadge +
                "<span><strong>" +
                escapeHtml(playerMap[f.homeId].name) +
                "</strong> vs <strong>" +
                escapeHtml(playerMap[f.awayId].name) +
                "</strong></span>" +
                "</div>" +
                (isAdmin
                  ? '<button type="button" class="btn btn-primary btn-xs" data-record-fixture="' +
                    escapeHtml(f.id) +
                    '">Score</button>'
                  : "") +
                "</div>"
              );
            })
            .join("")
        : '<div class="empty-state">No upcoming fixtures queued.</div>';

    $("recentResultsList").innerHTML =
      recent.length > 0
        ? recent
            .map(function (f) {
              const isDoubleLoss = f.outcomeType === "double_loss";
              return (
                '<div class="mini-match">' +
                '<div class="mini-match-teams">' +
                (isDoubleLoss
                  ? '<span class="badge badge-danger">L - L</span>'
                  : '<span class="badge badge-green">FT</span>') +
                "<span>" +
                escapeHtml(playerMap[f.homeId].name) +
                " vs " +
                escapeHtml(playerMap[f.awayId].name) +
                "</span>" +
                "</div>" +
                '<span class="score-chip">' +
                (isDoubleLoss ? "NO-PLAY" : f.homeGoals + " - " + f.awayGoals) +
                "</span>" +
                "</div>"
              );
            })
            .join("")
        : '<div class="empty-state">No match scores recorded yet.</div>';
  }

  function renderFixturesTab() {
    const statusFilter = $("fixtureFilterStatus").value;
    const roundFilter = $("fixtureFilterRound").value;
    const playerFilter = $("fixtureFilterPlayer").value;

    const roundsSet = new Set();
    state.fixtures.forEach(function (f) {
      roundsSet.add(f.round);
    });
    const sortedRounds = Array.from(roundsSet).sort(function (a, b) {
      return a - b;
    });

    const roundSelect = $("fixtureFilterRound");
    roundSelect.innerHTML =
      '<option value="all">All Matchdays (' +
      sortedRounds.length +
      ")</option>" +
      sortedRounds
        .map(function (r) {
          return '<option value="' + r + '">Matchday ' + r + "</option>";
        })
        .join("");
    if (roundFilter !== "all" && roundsSet.has(Number(roundFilter))) {
      roundSelect.value = roundFilter;
    }

    const playerSelect = $("fixtureFilterPlayer");
    playerSelect.innerHTML =
      '<option value="all">All Players</option>' +
      state.players
        .map(function (p) {
          return '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + "</option>";
        })
        .join("");
    if (
      playerFilter !== "all" &&
      state.players.some(function (p) {
        return p.id === playerFilter;
      })
    ) {
      playerSelect.value = playerFilter;
    }

    const playerMap = getPlayerMap();
    const filtered = state.fixtures.filter(function (f) {
      if (!playerMap[f.homeId] || !playerMap[f.awayId]) return false;
      if (statusFilter !== "all" && f.status !== statusFilter) return false;
      if (roundSelect.value !== "all" && f.round !== Number(roundSelect.value)) return false;
      if (playerSelect.value !== "all" && f.homeId !== playerSelect.value && f.awayId !== playerSelect.value) {
        return false;
      }
      return true;
    });

    const deadlineBanner = $("deadlineBanner");
    if (state.fixtures.length > 0 && state.settings.autoForfeitEnabled) {
      const hours = state.settings.forfeitHours || 48;
      const upcomingList = state.fixtures.filter(function (f) {
        return f.status === "upcoming";
      });
      if (upcomingList.length > 0) {
        const activeRound = upcomingList.reduce(function (m, f) {
          return Math.min(m, f.round);
        }, upcomingList[0].round);
        deadlineBanner.classList.remove("hidden");
        deadlineBanner.innerHTML =
          "<span>⏱ <strong>" +
          hours +
          "h Auto-Loss Rule Active:</strong> Unplayed fixtures past " +
          hours +
          " hours close automatically as <strong>Both Lost (+1 MP, +1 L, +0 Pts)</strong>. " +
          (state.settings.deadlineMode === "all_at_once"
            ? "All fixtures start immediately."
            : "Active clock: <strong>Matchday " + activeRound + "</strong>.") +
          "</span>";
      } else {
        deadlineBanner.classList.add("hidden");
      }
    } else {
      deadlineBanner.classList.add("hidden");
    }

    const container = $("fixturesContainer");
    if (state.fixtures.length === 0) {
      container.innerHTML =
        '<div class="card empty-state">' +
        (state.players.length < 2
          ? "<p>Register at least <strong>2 players</strong> first, then generate randomized fixtures (≥ 15 matches).</p>"
          : "<p>No fixtures scheduled yet. Click <strong>🎲 Generate Random Fixtures</strong> to build your league schedule!</p>") +
        "</div>";
      return;
    }

    if (filtered.length === 0) {
      container.innerHTML = '<div class="card empty-state"><p>No fixtures match the active filters.</p></div>';
      return;
    }

    // Group by Matchday
    const grouped = new Map();
    filtered.forEach(function (f) {
      if (!grouped.has(f.round)) grouped.set(f.round, []);
      grouped.get(f.round).push(f);
    });

    const roundKeys = Array.from(grouped.keys()).sort(function (a, b) {
      return a - b;
    });

    container.innerHTML = roundKeys
      .map(function (roundNum) {
        const list = grouped.get(roundNum);
        const doneCount = list.filter(function (m) {
          return m.status === "played";
        }).length;

        const rowsHtml = list
          .map(function (f) {
            const home = playerMap[f.homeId];
            const away = playerMap[f.awayId];
            const played = f.status === "played";
            const isDoubleLoss = played && f.outcomeType === "double_loss";
            const homeWin = played && !isDoubleLoss && f.homeGoals > f.awayGoals;
            const awayWin = played && !isDoubleLoss && f.awayGoals > f.homeGoals;

            const outcomeTag =
              played && f.outcomeType && f.outcomeType !== "normal"
                ? isDoubleLoss
                  ? '<span class="badge badge-danger">BOTH LOST</span>'
                  : '<span class="badge badge-gold">' +
                    (f.outcomeType.indexOf("walkover") === 0 ? "W/O" : "FF") +
                    "</span>"
                : "";

            const cd = !played && state.settings.autoForfeitEnabled ? Engine.formatCountdown(f.deadlineAt) : null;
            const cdHtml = cd
              ? '<span class="badge ' +
                (cd.state === "warning"
                  ? "badge-gold"
                  : cd.state === "active"
                  ? "badge-sky"
                  : cd.state === "expired"
                  ? "badge-danger"
                  : "badge-muted") +
                '">⏱ ' +
                escapeHtml(cd.label) +
                "</span>"
              : "";

            const scoreDisplay = isDoubleLoss
              ? "NO-PLAY (L - L)"
              : played
              ? f.homeGoals + " - " + f.awayGoals
              : "vs";

            return (
              '<div class="fixture-row">' +
              '<div class="fixture-num">' +
              "<span>Match #" +
              f.matchNumber +
              "</span>" +
              cdHtml +
              (f.note ? '<span title="' + escapeHtml(f.note) + '">📝 Note</span>' : "") +
              "</div>" +
              '<div class="fixture-matchup">' +
              '<div class="fixture-team home">' +
              '<span class="fixture-team-name ' +
              (homeWin ? "winner" : "") +
              '">' +
              escapeHtml(home.name) +
              "</span>" +
              (home.club ? '<span class="fixture-team-club">' + escapeHtml(home.club) + "</span>" : "") +
              "</div>" +
              '<div class="fixture-score-box ' +
              (isDoubleLoss ? "double-loss" : played ? "played" : "") +
              '">' +
              scoreDisplay +
              (outcomeTag ? " " + outcomeTag : "") +
              "</div>" +
              '<div class="fixture-team away">' +
              '<span class="fixture-team-name ' +
              (awayWin ? "winner" : "") +
              '">' +
              escapeHtml(away.name) +
              "</span>" +
              (away.club ? '<span class="fixture-team-club">' + escapeHtml(away.club) + "</span>" : "") +
              "</div>" +
              "</div>" +
              (isAdmin
                ? '<div class="fixture-actions">' +
                  '<button type="button" class="btn ' +
                  (played ? "btn-secondary" : "btn-primary") +
                  ' btn-sm" data-record-fixture="' +
                  escapeHtml(f.id) +
                  '">' +
                  (played ? "Edit Score" : "Record Score") +
                  "</button>" +
                  (!played && state.settings.autoForfeitEnabled && f.deadlineAt
                    ? '<button type="button" class="btn btn-ghost btn-sm" data-reset-timer="' +
                      escapeHtml(f.id) +
                      '" title="Restart ' +
                      (state.settings.forfeitHours || 48) +
                      'h countdown">↻ ' +
                      (state.settings.forfeitHours || 48) +
                      "h</button>"
                    : "") +
                  '<button type="button" class="btn btn-ghost btn-sm" data-swap-fixture="' +
                  escapeHtml(f.id) +
                  '" title="Swap Home/Away">⇄</button>' +
                  '<button type="button" class="btn btn-danger-ghost btn-sm" data-delete-fixture="' +
                  escapeHtml(f.id) +
                  '" title="Delete fixture">✕</button>' +
                  "</div>"
                : "") +
              "</div>"
            );
          })
          .join("");

        return (
          '<div class="round-group">' +
          '<div class="round-header">' +
          '<div class="round-title">Matchday ' +
          roundNum +
          ' <span class="badge ' +
          (doneCount === list.length ? "badge-green" : "badge-muted") +
          '">' +
          doneCount +
          "/" +
          list.length +
          " played</span></div>" +
          "</div>" +
          '<div class="fixture-list">' +
          rowsHtml +
          "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  function renderPlayersTab(summary) {
    $("rosterCount").textContent = String(state.players.length);
    const grid = $("playersGrid");
    const emptyEl = $("playersEmpty");

    if (state.players.length === 0) {
      grid.innerHTML = "";
      emptyEl.classList.remove("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    const statsById = {};
    summary.standings.forEach(function (r) {
      statsById[r.playerId] = r;
    });

    grid.innerHTML = state.players
      .map(function (player) {
        const st = statsById[player.id] || { position: "-", mp: 0, pts: 0, gd: 0 };
        const gdStr = st.gd > 0 ? "+" + st.gd : String(st.gd);
        return (
          '<div class="player-card">' +
          '<div class="player-card-top">' +
          '<span class="avatar-dot" style="background:' +
          escapeHtml(player.color) +
          '">' +
          escapeHtml(Engine.getInitials(player.name)) +
          "</span>" +
          '<div class="player-meta">' +
          '<span class="player-name">' +
          escapeHtml(player.name) +
          "</span>" +
          '<span class="player-club">' +
          escapeHtml(player.club || "No club set") +
          (player.contact ? " • " + escapeHtml(player.contact) : "") +
          "</span>" +
          "</div>" +
          "</div>" +
          '<div class="player-card-stats">' +
          "<span>Pos: #" +
          st.position +
          "</span>" +
          "<span>MP: " +
          st.mp +
          "</span>" +
          "<span>GD: " +
          gdStr +
          "</span>" +
          "<span>Pts: " +
          st.pts +
          "</span>" +
          "</div>" +
          (isAdmin
            ? '<div class="player-card-actions">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-edit-player="' +
              escapeHtml(player.id) +
              '">Edit</button>' +
              '<button type="button" class="btn btn-danger-ghost btn-xs" data-remove-player="' +
              escapeHtml(player.id) +
              '">Remove</button>' +
              "</div>"
            : "") +
          "</div>"
        );
      })
      .join("");
  }

  function renderResultsTab(summary) {
    const btnFin = $("btnToggleFinalize");
    btnFin.textContent = state.settings.finalized ? "🔓 Reopen Season" : "🏁 Finalize Season";

    const statusBanner = $("seasonStatusBanner");
    if (summary.playedMatches === 0) {
      statusBanner.innerHTML =
        '<div><span class="badge badge-muted">SEASON NOT STARTED</span>' +
        '<h3 style="margin:8px 0 4px;">Awaiting Kickoff</h3>' +
        '<p class="panel-subtitle">Add players, generate at least ' +
        summary.minMatches +
        " matches, and record match results to unlock the championship podium and season awards.</p></div>";
    } else if (summary.isCompleted) {
      const champ = summary.champion;
      statusBanner.innerHTML =
        '<div><span class="badge badge-gold">OFFICIAL FINAL RESULT</span>' +
        '<h3 style="margin:8px 0 4px;">🏆 ' +
        escapeHtml(champ ? champ.name : "Champion") +
        " wins the " +
        escapeHtml(state.settings.title) +
        "!</h3>" +
        '<p class="panel-subtitle">' +
        summary.playedMatches +
        " matches completed (" +
        summary.totalGoals +
        " total goals, " +
        summary.avgGoalsPerMatch +
        " goals/match)." +
        (summary.deadlockedAtTop
          ? " Note: Top two are tied on Points, GD, and GF—refer to tiebreaker playoff rule!"
          : "") +
        "</p></div>";
    } else {
      const matchesShort = Math.max(0, summary.minMatches - summary.playedMatches);
      statusBanner.innerHTML =
        '<div><span class="badge badge-green">LIVE TITLE RACE</span>' +
        '<h3 style="margin:8px 0 4px;">Current Leader: ' +
        escapeHtml(summary.champion ? summary.champion.name : "—") +
        "</h3>" +
        '<p class="panel-subtitle">' +
        summary.playedMatches +
        " of " +
        summary.totalMatches +
        " scheduled matches played. " +
        (matchesShort > 0
          ? matchesShort + " more played matches needed to reach the " + summary.minMatches + "-match league minimum."
          : "Minimum " + summary.minMatches + "-match threshold achieved! Finish remaining fixtures or finalize.") +
        "</p></div>";
    }

    const podium = [
      { row: summary.champion, rank: 1, medal: "🥇 1st Place • Champion" },
      { row: summary.runnerUp, rank: 2, medal: "🥈 2nd Place • Runner-Up" },
      { row: summary.thirdPlace, rank: 3, medal: "🥉 3rd Place" }
    ];

    $("podiumSection").innerHTML = podium
      .map(function (item) {
        if (!item.row) {
          return (
            '<div class="podium-card rank-' +
            item.rank +
            '">' +
            '<span class="podium-rank">' +
            item.medal +
            "</span>" +
            '<span class="podium-name">—</span>' +
            '<span class="podium-metrics">Pending players</span>' +
            "</div>"
          );
        }
        const gdStr = item.row.gd > 0 ? "+" + item.row.gd : String(item.row.gd);
        return (
          '<div class="podium-card rank-' +
          item.rank +
          '">' +
          '<span class="podium-rank">' +
          item.medal +
          "</span>" +
          '<span class="podium-name">' +
          escapeHtml(item.row.name) +
          "</span>" +
          (item.row.club ? '<span class="player-club">' + escapeHtml(item.row.club) + "</span>" : "") +
          '<span class="podium-metrics">' +
          item.row.pts +
          " pts • " +
          item.row.w +
          "W-" +
          item.row.d +
          "D-" +
          item.row.l +
          "L • GD " +
          gdStr +
          "</span>" +
          "</div>"
        );
      })
      .join("");

    const awards = [];
    if (summary.topAttack) {
      awards.push({
        title: "Golden Attack (Most Goals)",
        winner: summary.topAttack.name,
        detail: summary.topAttack.gf + " goals scored in " + summary.topAttack.mp + " matches"
      });
    }
    if (summary.bestDefense) {
      awards.push({
        title: "Brick Wall (Best Defense)",
        winner: summary.bestDefense.name,
        detail: summary.bestDefense.ga + " conceded in " + summary.bestDefense.mp + " matches"
      });
    }
    if (summary.biggestWin) {
      awards.push({
        title: "Biggest Victory",
        winner: summary.biggestWin.winnerName + " (" + summary.biggestWin.scoreline + ")",
        detail: "vs " + summary.biggestWin.loserName + " (+" + summary.biggestWin.diff + " GD swing)"
      });
    }
    if (summary.highestScoringMatch) {
      awards.push({
        title: "Goal Thriller",
        winner: summary.highestScoringMatch.homeName + " " + summary.highestScoringMatch.scoreline + " " + summary.highestScoringMatch.awayName,
        detail: summary.highestScoringMatch.sum + " total goals in one match"
      });
    }
    awards.push({
      title: "League Goal Tally",
      winner: summary.totalGoals + " Goals",
      detail: summary.avgGoalsPerMatch + " goals/match across " + summary.playedMatches + " games"
    });

    $("awardsSection").innerHTML = awards
      .map(function (a) {
        return (
          '<div class="award-card">' +
          '<div class="award-title">' +
          escapeHtml(a.title) +
          "</div>" +
          '<div class="award-winner">' +
          escapeHtml(a.winner) +
          "</div>" +
          '<div class="award-detail">' +
          escapeHtml(a.detail) +
          "</div>" +
          "</div>"
        );
      })
      .join("");

    const playerMap = getPlayerMap();
    const played = state.fixtures.filter(function (f) {
      return f.status === "played" && playerMap[f.homeId] && playerMap[f.awayId];
    });
    $("ledgerCountBadge").textContent = played.length + " completed";

    $("resultsLedger").innerHTML =
      played.length > 0
        ? played
            .map(function (f) {
              const isDoubleLoss = f.outcomeType === "double_loss";
              return (
                '<div class="mini-match">' +
                '<div class="mini-match-teams">' +
                '<span class="badge badge-muted">Match #' +
                f.matchNumber +
                " • MD" +
                f.round +
                "</span>" +
                "<span><strong>" +
                escapeHtml(playerMap[f.homeId].name) +
                "</strong> vs <strong>" +
                escapeHtml(playerMap[f.awayId].name) +
                "</strong></span>" +
                (f.note ? '<span class="help-text">(' + escapeHtml(f.note) + ")</span>" : "") +
                "</div>" +
                '<span class="score-chip">' +
                (isDoubleLoss ? "NO-PLAY (L - L)" : f.homeGoals + " - " + f.awayGoals) +
                "</span>" +
                "</div>"
              );
            })
            .join("")
        : '<div class="empty-state">Recorded match results will appear here chronologically.</div>';
  }

  function renderRulesTab() {
    $("rulesList").innerHTML = state.rules
      .map(function (rule, idx) {
        return (
          '<div class="rule-item">' +
          '<div class="rule-head">' +
          '<div><span class="badge badge-muted">' +
          escapeHtml(rule.category) +
          '</span> <span class="rule-title">' +
          (idx + 1) +
          ". " +
          escapeHtml(rule.title) +
          "</span></div>" +
          (isAdmin
            ? '<div class="fixture-actions">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-edit-rule="' +
              escapeHtml(rule.id) +
              '">Edit</button>' +
              '<button type="button" class="btn btn-danger-ghost btn-xs" data-delete-rule="' +
              escapeHtml(rule.id) +
              '">✕</button>' +
              "</div>"
            : "") +
          "</div>" +
          '<p class="rule-body">' +
          escapeHtml(rule.body) +
          "</p>" +
          "</div>"
        );
      })
      .join("");

    $("viewerSettingsSummary").innerHTML =
      '<div class="viewer-setting-row"><span>Season</span><strong>' +
      escapeHtml(state.settings.season) +
      "</strong></div>" +
      '<div class="viewer-setting-row"><span>Points (W / D / L)</span><strong>' +
      state.settings.winPts +
      " / " +
      state.settings.drawPts +
      " / " +
      state.settings.lossPts +
      "</strong></div>" +
      '<div class="viewer-setting-row"><span>Min League Matches</span><strong>' +
      state.settings.minMatches +
      "</strong></div>" +
      '<div class="viewer-setting-row"><span>Match Duration</span><strong>' +
      escapeHtml(state.settings.matchDuration) +
      "</strong></div>" +
      '<div class="viewer-setting-row"><span>Auto No-Play Rule</span><strong>' +
      (state.settings.autoForfeitEnabled ? (state.settings.forfeitHours || 48) + "h (Both Lose)" : "Off") +
      "</strong></div>" +
      '<div class="viewer-setting-row"><span>Qualifying / Playoff Spots</span><strong>Top ' +
      state.settings.playoffSpots +
      "</strong></div>";

    $("settingLeagueTitle").value = state.settings.title;
    $("settingSeason").value = state.settings.season;
    $("settingMinMatches").value = state.settings.minMatches;
    $("settingWinPts").value = state.settings.winPts;
    $("settingDrawPts").value = state.settings.drawPts;
    $("settingLossPts").value = state.settings.lossPts;
    $("settingMatchDuration").value = state.settings.matchDuration;
    $("settingPlayoffSpots").value = state.settings.playoffSpots;
    $("settingAutoForfeit").value = state.settings.autoForfeitEnabled ? "true" : "false";
    $("settingForfeitHours").value = state.settings.forfeitHours || 48;
    $("settingDeadlineMode").value = state.settings.deadlineMode || "sequential_matchday";
  }

  function renderAll() {
    const summary = Engine.computeSeasonSummary(state.players, state.fixtures, state.settings);
    renderHeaderAndOnboarding(summary);
    renderStandingsTab(summary);
    renderFixturesTab();
    renderPlayersTab(summary);
    renderResultsTab(summary);
    renderRulesTab();
  }

  function updateGeneratePreview() {
    const n = state.players.length;
    const box = $("genPreviewBox");
    if (n < 2) {
      box.textContent = "Add at least 2 players in the Players tab before generating fixtures.";
      return;
    }

    const mode = $("genFormatMode").value;
    $("genMinMatchesWrap").classList.toggle("hidden", mode !== "min_matches");
    const targetMin = Math.max(1, Number($("genTargetMatches").value) || 15);
    const singleMatches = (n * (n - 1)) / 2;

    let cycles = 1;
    if (mode === "double") cycles = 2;
    else if (mode === "triple") cycles = 3;
    else if (mode === "min_matches") cycles = Math.ceil(targetMin / singleMatches);

    const totalNew = cycles * singleMatches;
    const roundsPerCycle = n % 2 === 0 ? n - 1 : n;
    const totalRounds = cycles * roundsPerCycle;

    box.innerHTML =
      "<strong>" +
      n +
      " players</strong> • 1 cycle = " +
      singleMatches +
      " matches. Will generate <strong>" +
      totalNew +
      " randomized fixtures</strong> across <strong>" +
      totalRounds +
      " Matchdays</strong> (" +
      cycles +
      " round-robin cycle" +
      (cycles > 1 ? "s" : "") +
      ").";
  }

  function populateScoreModal(fixtureId) {
    const playerMap = getPlayerMap();
    const select = $("scoreFixtureSelect");
    const validFixtures = state.fixtures.filter(function (f) {
      return playerMap[f.homeId] && playerMap[f.awayId];
    });

    if (validFixtures.length === 0) {
      showToast("No fixtures available yet. Generate fixtures first!", true);
      return false;
    }

    // Order upcoming first, then played
    const ordered = validFixtures.slice().sort(function (a, b) {
      if (a.status !== b.status) return a.status === "upcoming" ? -1 : 1;
      return a.matchNumber - b.matchNumber;
    });

    select.innerHTML = ordered
      .map(function (f) {
        const tag =
          f.status === "played"
            ? f.outcomeType === "double_loss"
              ? " [NO-PLAY L-L]"
              : " [FT " + f.homeGoals + "-" + f.awayGoals + "]"
            : " [Upcoming]";
        return (
          '<option value="' +
          escapeHtml(f.id) +
          '">Match #' +
          f.matchNumber +
          " (MD" +
          f.round +
          "): " +
          escapeHtml(playerMap[f.homeId].name) +
          " vs " +
          escapeHtml(playerMap[f.awayId].name) +
          tag +
          "</option>"
        );
      })
      .join("");

    const chosenId =
      fixtureId &&
      ordered.some(function (f) {
        return f.id === fixtureId;
      })
        ? fixtureId
        : ordered[0].id;

    select.value = chosenId;
    loadFixtureIntoScoreEditor(chosenId);
    return true;
  }

  function syncScoreInputsLock() {
    const isDoubleLoss = $("scoreTagSelect").value === "double_loss";
    $("scoreHomeInput").disabled = isDoubleLoss;
    $("scoreAwayInput").disabled = isDoubleLoss;
    if (isDoubleLoss) {
      $("scoreHomeInput").value = 0;
      $("scoreAwayInput").value = 0;
    }
  }

  function loadFixtureIntoScoreEditor(fixtureId) {
    activeScoreFixtureId = fixtureId;
    const playerMap = getPlayerMap();
    const fixture = state.fixtures.find(function (f) {
      return f.id === fixtureId;
    });
    if (!fixture) return;

    $("scoreModalTitle").textContent = "Match #" + fixture.matchNumber + " • Matchday " + fixture.round;
    $("scoreHomeName").textContent = playerMap[fixture.homeId] ? playerMap[fixture.homeId].name : "Home";
    $("scoreAwayName").textContent = playerMap[fixture.awayId] ? playerMap[fixture.awayId].name : "Away";
    $("scoreHomeInput").value = fixture.status === "played" ? fixture.homeGoals : 0;
    $("scoreAwayInput").value = fixture.status === "played" ? fixture.awayGoals : 0;
    $("scoreTagSelect").value = fixture.outcomeType || "normal";
    $("scoreNoteInput").value = fixture.note || "";
    $("btnClearThisScore").classList.toggle("hidden", fixture.status !== "played");
    syncScoreInputsLock();
  }

  function copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(function () {
          showToast(successMsg);
        })
        .catch(function () {
          fallbackCopy(text, successMsg);
        });
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast(successMsg);
    } catch (_err) {
      showToast("Could not copy automatically. Export JSON or copy manually.", true);
    }
    ta.remove();
  }

  function addSinglePlayer(name, club, contact) {
    const cleanName = name.trim();
    if (!cleanName) return false;
    const duplicate = state.players.some(function (p) {
      return p.name.toLowerCase() === cleanName.toLowerCase();
    });
    if (duplicate) {
      showToast('Player "' + cleanName + '" is already registered.', true);
      return false;
    }

    const nextPlayers = state.players.concat([
      {
        id: Engine.createId("ply"),
        name: cleanName,
        club: (club || "").trim(),
        contact: (contact || "").trim(),
        color: Engine.pickAvatarColor(state.players.length),
        createdAt: new Date().toISOString()
      }
    ]);
    commitState(Object.assign({}, state, { players: nextPlayers }));
    return true;
  }

  function downloadLeagueDataJson() {
    const payload = Object.assign({}, state, {
      publishedAt: new Date().toISOString()
    });
    const blob = new Blob([JSON.stringify(payload, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "league-data.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("Downloaded league-data.json.");
  }

  function openPublishSetupModal() {
    if (!isAdmin) return;
    const cfg = Publisher.loadGitHubConfig();
    $("sharePublicUrlInput").value = Publisher.getPublicUrl();
    $("shareAdminUrlInput").value = Publisher.getAdminUrl();
    $("ghOwnerInput").value = cfg.owner;
    $("ghRepoInput").value = cfg.repo;
    $("ghBranchInput").value = cfg.branch;
    $("ghPathInput").value = cfg.path;
    $("ghTokenInput").value = cfg.token;
    openModal("publishSetupModal");
  }

  async function handlePublishLive(configOverride) {
    if (!isAdmin) return;
    const cfg = configOverride || Publisher.loadGitHubConfig();
    if (!cfg.token) {
      openPublishSetupModal();
      showToast("Add your GitHub token once to enable 1-click Publish Live.");
      return;
    }

    const btn = $("btnPublishLive");
    const origText = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "Publishing...";

    try {
      await Publisher.publishToGitHub(state, cfg);
      renderModeStrip();
      closeModal("publishSetupModal");
      showToast("Published live! Public link updates in ~30–60s.");
    } catch (err) {
      showToast("Publish failed: " + (err && err.message ? err.message : "Unknown error"), true);
    } finally {
      btn.disabled = false;
      btn.innerHTML = origText;
    }
  }

  // Event Wiring
  function bindEvents() {
    document.querySelectorAll(".nav-tab").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchTab(btn.getAttribute("data-tab"));
      });
    });

    document.querySelectorAll("[data-goto]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchTab(btn.getAttribute("data-goto"));
      });
    });

    document.querySelectorAll("[data-close]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        closeModal(btn.getAttribute("data-close"));
      });
    });

    document.querySelectorAll(".modal-backdrop").forEach(function (backdrop) {
      backdrop.addEventListener("click", function (e) {
        if (e.target === backdrop) backdrop.classList.add("hidden");
      });
    });

    $("btnStartAddPlayers").addEventListener("click", function () {
      switchTab("players");
      $("playerNameInput").focus();
    });

    function handleLoadDemo() {
      if (state.players.length > 0 || state.fixtures.length > 0) {
        if (!window.confirm("Replace your current league data with the 6-player, 15-match sample demo?")) {
          return;
        }
      }
      commitState(Engine.createDemoLeagueState());
      showToast("Loaded 6-player, 15-match demo league!");
    }

    $("btnLoadDemo").addEventListener("click", handleLoadDemo);
    $("btnOnboardingDemo").addEventListener("click", handleLoadDemo);

    $("btnCopyWhatsApp").addEventListener("click", function () {
      copyText(Engine.formatWhatsAppReport(state, false), "League table copied for WhatsApp!");
    });

    $("btnCopyFinalReport").addEventListener("click", function () {
      copyText(Engine.formatWhatsAppReport(state, true), "Full season results copied!");
    });

    $("btnRefreshLive").addEventListener("click", function () {
      loadPublicLiveData(true);
    });

    $("btnPublishLive").addEventListener("click", function () {
      handlePublishLive(null);
    });

    $("btnOpenPublishSetup").addEventListener("click", openPublishSetupModal);

    $("btnCopyPublicLink").addEventListener("click", function () {
      copyText(Publisher.getPublicUrl(), "Copied Public Link for MCT 400L!");
    });

    $("btnModalCopyPublic").addEventListener("click", function () {
      copyText($("sharePublicUrlInput").value, "Copied Public Link!");
    });

    $("btnModalCopyAdmin").addEventListener("click", function () {
      copyText($("shareAdminUrlInput").value, "Copied David's Admin Link!");
    });

    $("btnDownloadLeagueJson").addEventListener("click", downloadLeagueDataJson);

    $("btnPullFromGitHub").addEventListener("click", async function () {
      if (!isAdmin) return;
      try {
        const cfg = {
          owner: $("ghOwnerInput").value.trim(),
          repo: $("ghRepoInput").value.trim(),
          branch: $("ghBranchInput").value.trim(),
          path: $("ghPathInput").value.trim(),
          token: $("ghTokenInput").value.trim()
        };
        let remoteRaw;
        if (cfg.token) {
          const endpoint =
            "https://api.github.com/repos/" +
            encodeURIComponent(cfg.owner) +
            "/" +
            encodeURIComponent(cfg.repo) +
            "/contents/" +
            cfg.path
              .split("/")
              .map(encodeURIComponent)
              .join("/") +
            "?ref=" +
            encodeURIComponent(cfg.branch) +
            "&t=" +
            Date.now();
          const res = await fetch(endpoint, {
            headers: {
              Accept: "application/vnd.github.raw+json",
              Authorization: "Bearer " + cfg.token,
              "X-GitHub-Api-Version": "2022-11-28"
            },
            cache: "no-store"
          });
          if (!res.ok) throw new Error("GitHub pull failed (HTTP " + res.status + ")");
          remoteRaw = await res.json();
        } else {
          remoteRaw = await Publisher.fetchRemoteLeagueData();
        }
        if (
          (state.players.length > 0 || state.fixtures.length > 0) &&
          !window.confirm("Replace your local Admin draft with the live data from GitHub?")
        ) {
          return;
        }
        const sanitized = Storage.sanitizeState(remoteRaw);
        state = Storage.saveState(sanitized);
        Publisher.savePublishMeta({
          lastPublishedAt: sanitized.publishedAt || sanitized.updatedAt,
          lastPublishedDigest: Publisher.computeStateDigest(state)
        });
        renderAll();
        closeModal("publishSetupModal");
        showToast("Pulled latest live data from GitHub!");
      } catch (err) {
        showToast("Pull failed: " + (err && err.message ? err.message : "Could not fetch"), true);
      }
    });

    $("githubSetupForm").addEventListener("submit", function (e) {
      e.preventDefault();
      if (!isAdmin) return;
      const cfg = Publisher.saveGitHubConfig({
        owner: $("ghOwnerInput").value,
        repo: $("ghRepoInput").value,
        branch: $("ghBranchInput").value,
        path: $("ghPathInput").value,
        token: $("ghTokenInput").value
      });
      if (!cfg.token) {
        renderModeStrip();
        closeModal("publishSetupModal");
        showToast("Repo settings saved (add token when ready to publish).");
        return;
      }
      handlePublishLive(cfg);
    });

    $("btnQuickScore").addEventListener("click", function () {
      if (populateScoreModal(null)) {
        openModal("scoreModal");
      }
    });

    // Add single player
    $("addPlayerForm").addEventListener("submit", function (e) {
      e.preventDefault();
      const name = $("playerNameInput").value;
      const club = $("playerClubInput").value;
      const contact = $("playerContactInput").value;
      if (addSinglePlayer(name, club, contact)) {
        $("addPlayerForm").reset();
        showToast("Added " + name.trim() + " to MCT 400L League!");
      }
    });

    // Bulk add players
    $("bulkAddForm").addEventListener("submit", function (e) {
      e.preventDefault();
      const raw = $("bulkPlayersInput").value.trim();
      if (!raw) return;

      const tokens = raw
        .split(/[\n,]+/)
        .map(function (t) {
          return t.trim();
        })
        .filter(Boolean);

      const existingLower = new Set(
        state.players.map(function (p) {
          return p.name.toLowerCase();
        })
      );

      let addedCount = 0;
      const nextPlayers = state.players.slice();

      tokens.forEach(function (entry) {
        const parts = entry.split(/\s+-\s+/);
        const name = parts[0].trim();
        const club = parts.length > 1 ? parts.slice(1).join(" - ").trim() : "";
        if (!name || existingLower.has(name.toLowerCase())) return;
        existingLower.add(name.toLowerCase());
        nextPlayers.push({
          id: Engine.createId("ply"),
          name: name.slice(0, 40),
          club: club.slice(0, 36),
          contact: "",
          color: Engine.pickAvatarColor(nextPlayers.length),
          createdAt: new Date().toISOString()
        });
        addedCount++;
      });

      if (addedCount > 0) {
        commitState(Object.assign({}, state, { players: nextPlayers }));
        $("bulkPlayersInput").value = "";
        showToast("Added " + addedCount + " player" + (addedCount > 1 ? "s" : "") + "!");
      } else {
        showToast("No new unique player names found.", true);
      }
    });

    $("btnClearPlayers").addEventListener("click", function () {
      if (state.players.length === 0) return;
      if (!window.confirm("Remove ALL players and their fixtures?")) return;
      commitState(Object.assign({}, state, { players: [], fixtures: [] }));
      showToast("All players and fixtures cleared.");
    });

    // Players grid delegation
    $("playersGrid").addEventListener("click", function (e) {
      const editBtn = e.target.closest("[data-edit-player]");
      if (editBtn) {
        const pid = editBtn.getAttribute("data-edit-player");
        const player = state.players.find(function (p) {
          return p.id === pid;
        });
        if (!player) return;
        $("editPlayerId").value = player.id;
        $("editPlayerName").value = player.name;
        $("editPlayerClub").value = player.club || "";
        $("editPlayerContact").value = player.contact || "";
        openModal("editPlayerModal");
        return;
      }

      const removeBtn = e.target.closest("[data-remove-player]");
      if (removeBtn) {
        const pid = removeBtn.getAttribute("data-remove-player");
        const player = state.players.find(function (p) {
          return p.id === pid;
        });
        if (!player) return;
        const relatedFixtures = state.fixtures.filter(function (f) {
          return f.homeId === pid || f.awayId === pid;
        }).length;

        const msg =
          relatedFixtures > 0
            ? 'Remove "' + player.name + '" and their ' + relatedFixtures + " fixture(s)?"
            : 'Remove "' + player.name + '"?';
        if (!window.confirm(msg)) return;

        commitState(
          Object.assign({}, state, {
            players: state.players.filter(function (p) {
              return p.id !== pid;
            }),
            fixtures: Engine.reindexFixtures(
              state.fixtures.filter(function (f) {
                return f.homeId !== pid && f.awayId !== pid;
              })
            )
          })
        );
        showToast("Removed " + player.name + ".");
      }
    });

    $("editPlayerForm").addEventListener("submit", function (e) {
      e.preventDefault();
      const id = $("editPlayerId").value;
      const name = $("editPlayerName").value.trim();
      if (!name) return;

      const nextPlayers = state.players.map(function (p) {
        if (p.id !== id) return p;
        return Object.assign({}, p, {
          name: name,
          club: $("editPlayerClub").value.trim(),
          contact: $("editPlayerContact").value.trim()
        });
      });
      commitState(Object.assign({}, state, { players: nextPlayers }));
      closeModal("editPlayerModal");
      showToast("Player updated.");
    });

    // Generate Fixtures Modal
    $("btnOpenGenerateModal").addEventListener("click", function () {
      if (state.players.length < 2) {
        showToast("Add at least 2 players first before generating fixtures.", true);
        switchTab("players");
        return;
      }
      $("genTargetMatches").value = state.settings.minMatches || 15;
      updateGeneratePreview();
      openModal("generateModal");
    });

    $("genFormatMode").addEventListener("change", updateGeneratePreview);
    $("genTargetMatches").addEventListener("input", updateGeneratePreview);

    $("generateFixturesForm").addEventListener("submit", function (e) {
      e.preventDefault();
      if (state.players.length < 2) return;

      const formatMode = $("genFormatMode").value;
      const targetMinMatches = Math.max(1, Number($("genTargetMatches").value) || 15);
      const replaceMode = $("genReplaceMode").value;

      let kept = [];
      let startRound = 1;

      if (replaceMode === "replace_unplayed") {
        kept = state.fixtures.filter(function (f) {
          return f.status === "played";
        });
      } else if (replaceMode === "append") {
        kept = state.fixtures.slice();
      }

      if (kept.length > 0) {
        startRound =
          kept.reduce(function (maxR, f) {
            return Math.max(maxR, f.round);
          }, 0) + 1;
      }

      const effectiveTarget =
        formatMode === "min_matches" && replaceMode === "replace_unplayed"
          ? Math.max(1, targetMinMatches - kept.length)
          : targetMinMatches;

      const generated = Engine.generateFixtures(state.players, {
        formatMode: formatMode,
        targetMinMatches: effectiveTarget,
        startRound: startRound,
        startMatchNumber: kept.length + 1
      });

      const combined = Engine.reindexFixtures(kept.concat(generated));
      commitState(Object.assign({}, state, { fixtures: combined }));
      closeModal("generateModal");
      switchTab("fixtures");
      showToast("Generated " + generated.length + " randomized fixtures!");
    });

    // Custom Fixture Modal
    $("btnOpenCustomFixture").addEventListener("click", function () {
      if (state.players.length < 2) {
        showToast("Add at least 2 players first.", true);
        switchTab("players");
        return;
      }
      const optionsHtml = state.players
        .map(function (p) {
          return '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.name) + "</option>";
        })
        .join("");

      $("customHomeSelect").innerHTML = optionsHtml;
      $("customAwaySelect").innerHTML = optionsHtml;
      $("customAwaySelect").selectedIndex = 1;
      const maxRound = state.fixtures.reduce(function (m, f) {
        return Math.max(m, f.round);
      }, 0);
      $("customRoundInput").value = maxRound + 1;
      $("customLabelInput").value = "";
      openModal("customFixtureModal");
    });

    $("customFixtureForm").addEventListener("submit", function (e) {
      e.preventDefault();
      const homeId = $("customHomeSelect").value;
      const awayId = $("customAwaySelect").value;
      if (homeId === awayId) {
        showToast("Home and Away players must be different.", true);
        return;
      }
      const round = Math.max(1, Number($("customRoundInput").value) || 1);
      const note = $("customLabelInput").value.trim();

      const nextFixtures = Engine.reindexFixtures(
        state.fixtures.concat([
          {
            id: Engine.createId("fix"),
            matchNumber: state.fixtures.length + 1,
            round: round,
            homeId: homeId,
            awayId: awayId,
            homeGoals: null,
            awayGoals: null,
            status: "upcoming",
            outcomeType: "normal",
            note: note,
            createdAt: new Date().toISOString(),
            deadlineAt: null,
            playedAt: null
          }
        ])
      );

      commitState(Object.assign({}, state, { fixtures: nextFixtures }));
      closeModal("customFixtureModal");
      showToast("Custom fixture added to Matchday " + round + ".");
    });

    // Filters & fixture bulk actions
    $("fixtureFilterStatus").addEventListener("change", renderFixturesTab);
    $("fixtureFilterRound").addEventListener("change", renderFixturesTab);
    $("fixtureFilterPlayer").addEventListener("change", renderFixturesTab);

    $("btnShuffleUnplayed").addEventListener("click", function () {
      const played = state.fixtures.filter(function (f) {
        return f.status === "played";
      });
      const upcoming = state.fixtures.filter(function (f) {
        return f.status !== "played";
      });
      if (upcoming.length < 2) {
        showToast("Need at least 2 upcoming fixtures to shuffle.", true);
        return;
      }
      const roundPool = upcoming.map(function (f) {
        return f.round;
      });
      const shuffled = Engine.shuffleArray(upcoming).map(function (f, idx) {
        return Object.assign({}, f, { round: roundPool[idx] });
      });
      const combined = Engine.reindexFixtures(
        played.concat(shuffled).sort(function (a, b) {
          return a.round - b.round;
        })
      );
      commitState(Object.assign({}, state, { fixtures: combined }));
      showToast("Upcoming fixtures randomized!");
    });

    $("btnClearFixtures").addEventListener("click", function () {
      if (state.fixtures.length === 0) return;
      if (!window.confirm("Delete all fixtures and recorded scores? Players will remain.")) return;
      commitState(Object.assign({}, state, { fixtures: [] }));
      showToast("All fixtures cleared.");
    });

    // Click delegation for recording/editing/swapping/deleting fixtures across Standings + Fixtures
    document.addEventListener("click", function (e) {
      if (!isAdmin) return;
      const recBtn = e.target.closest("[data-record-fixture]");
      if (recBtn) {
        const fid = recBtn.getAttribute("data-record-fixture");
        if (populateScoreModal(fid)) {
          openModal("scoreModal");
        }
        return;
      }

      const swapBtn = e.target.closest("[data-swap-fixture]");
      if (swapBtn) {
        const fid = swapBtn.getAttribute("data-swap-fixture");
        const nextFixtures = state.fixtures.map(function (f) {
          if (f.id !== fid) return f;
          return Object.assign({}, f, {
            homeId: f.awayId,
            awayId: f.homeId,
            homeGoals: f.awayGoals,
            awayGoals: f.homeGoals
          });
        });
        commitState(Object.assign({}, state, { fixtures: nextFixtures }));
        showToast("Swapped Home and Away.");
        return;
      }

      const resetBtn = e.target.closest("[data-reset-timer]");
      if (resetBtn) {
        const fid = resetBtn.getAttribute("data-reset-timer");
        const hours = Math.max(1, Number(state.settings.forfeitHours) || 48);
        const freshDeadline = new Date(Date.now() + hours * 3600000).toISOString();
        const nextFixtures = state.fixtures.map(function (f) {
          if (f.id !== fid) return f;
          return Object.assign({}, f, { deadlineAt: freshDeadline });
        });
        commitState(Object.assign({}, state, { fixtures: nextFixtures }));
        showToast("Restarted " + hours + "h match clock.");
        return;
      }

      const delBtn = e.target.closest("[data-delete-fixture]");
      if (delBtn) {
        const fid = delBtn.getAttribute("data-delete-fixture");
        if (!window.confirm("Delete this fixture?")) return;
        const nextFixtures = Engine.reindexFixtures(
          state.fixtures.filter(function (f) {
            return f.id !== fid;
          })
        );
        commitState(Object.assign({}, state, { fixtures: nextFixtures }));
        showToast("Fixture deleted.");
      }
    });

    // Score Modal Events
    $("scoreFixtureSelect").addEventListener("change", function () {
      loadFixtureIntoScoreEditor($("scoreFixtureSelect").value);
    });

    $("scoreTagSelect").addEventListener("change", function () {
      const val = $("scoreTagSelect").value;
      if (val === "walkover_home") {
        $("scoreHomeInput").value = 3;
        $("scoreAwayInput").value = 0;
      } else if (val === "walkover_away") {
        $("scoreHomeInput").value = 0;
        $("scoreAwayInput").value = 3;
      }
      syncScoreInputsLock();
    });

    $("scoreForm").addEventListener("submit", function (e) {
      e.preventDefault();
      if (!activeScoreFixtureId) return;
      const outcomeType = $("scoreTagSelect").value;
      const isDoubleLoss = outcomeType === "double_loss";
      const hg = isDoubleLoss ? 0 : Math.max(0, parseInt($("scoreHomeInput").value, 10) || 0);
      const ag = isDoubleLoss ? 0 : Math.max(0, parseInt($("scoreAwayInput").value, 10) || 0);
      const note = $("scoreNoteInput").value.trim() || (isDoubleLoss ? (state.settings.forfeitHours || 48) + "h No-Play (Both Lost)" : "");

      const nextFixtures = state.fixtures.map(function (f) {
        if (f.id !== activeScoreFixtureId) return f;
        return Object.assign({}, f, {
          homeGoals: hg,
          awayGoals: ag,
          status: "played",
          outcomeType: outcomeType,
          note: note,
          playedAt: f.playedAt || new Date().toISOString()
        });
      });

      commitState(Object.assign({}, state, { fixtures: nextFixtures }));
      closeModal("scoreModal");
      showToast(isDoubleLoss ? "Marked Both Lost (+1 MP, +1 L, +0 Pts)." : "Score recorded: " + hg + " - " + ag);
    });

    $("btnClearThisScore").addEventListener("click", function () {
      if (!activeScoreFixtureId) return;
      const hours = Math.max(1, Number(state.settings.forfeitHours) || 48);
      const freshDeadline = state.settings.autoForfeitEnabled
        ? new Date(Date.now() + hours * 3600000).toISOString()
        : null;
      const nextFixtures = state.fixtures.map(function (f) {
        if (f.id !== activeScoreFixtureId) return f;
        return Object.assign({}, f, {
          homeGoals: null,
          awayGoals: null,
          status: "upcoming",
          outcomeType: "normal",
          note: "",
          deadlineAt: freshDeadline,
          playedAt: null
        });
      });
      commitState(Object.assign({}, state, { fixtures: nextFixtures }));
      closeModal("scoreModal");
      showToast("Match reset to upcoming with a fresh " + hours + "h clock.");
    });

    // Finalize season toggle
    $("btnToggleFinalize").addEventListener("click", function () {
      const nextFinal = !state.settings.finalized;
      commitState(
        Object.assign({}, state, {
          settings: Object.assign({}, state.settings, { finalized: nextFinal })
        })
      );
      showToast(nextFinal ? "Season marked as Finalized!" : "Season reopened.");
    });

    // Rules
    $("btnAddRule").addEventListener("click", function () {
      $("ruleEditId").value = "";
      $("ruleModalTitle").textContent = "Add New Rule";
      $("ruleTitleInput").value = "";
      $("ruleCategorySelect").value = "Format & Scoring";
      $("ruleBodyInput").value = "";
      openModal("ruleModal");
    });

    $("rulesList").addEventListener("click", function (e) {
      const editBtn = e.target.closest("[data-edit-rule]");
      if (editBtn) {
        const rid = editBtn.getAttribute("data-edit-rule");
        const rule = state.rules.find(function (r) {
          return r.id === rid;
        });
        if (!rule) return;
        $("ruleEditId").value = rule.id;
        $("ruleModalTitle").textContent = "Edit Rule";
        $("ruleTitleInput").value = rule.title;
        $("ruleCategorySelect").value = rule.category;
        $("ruleBodyInput").value = rule.body;
        openModal("ruleModal");
        return;
      }

      const delBtn = e.target.closest("[data-delete-rule]");
      if (delBtn) {
        const rid = delBtn.getAttribute("data-delete-rule");
        if (!window.confirm("Delete this rule from the league rulebook?")) return;
        commitState(
          Object.assign({}, state, {
            rules: state.rules.filter(function (r) {
              return r.id !== rid;
            })
          })
        );
        showToast("Rule removed.");
      }
    });

    $("ruleForm").addEventListener("submit", function (e) {
      e.preventDefault();
      const editId = $("ruleEditId").value;
      const title = $("ruleTitleInput").value.trim();
      const category = $("ruleCategorySelect").value;
      const body = $("ruleBodyInput").value.trim();
      if (!title || !body) return;

      let nextRules;
      if (editId) {
        nextRules = state.rules.map(function (r) {
          return r.id === editId ? Object.assign({}, r, { title: title, category: category, body: body }) : r;
        });
      } else {
        nextRules = state.rules.concat([
          {
            id: Engine.createId("rule"),
            title: title,
            category: category,
            body: body
          }
        ]);
      }

      commitState(Object.assign({}, state, { rules: nextRules }));
      closeModal("ruleModal");
      showToast(editId ? "Rule updated." : "Rule added.");
    });

    // League Settings
    $("leagueSettingsForm").addEventListener("submit", function (e) {
      e.preventDefault();
      const nextSettings = Object.assign({}, state.settings, {
        title: $("settingLeagueTitle").value.trim() || "MCT 400L e-Football League",
        season: $("settingSeason").value.trim() || "2026/27",
        minMatches: Math.max(1, Number($("settingMinMatches").value) || 15),
        winPts: Math.max(0, Number($("settingWinPts").value) || 0),
        drawPts: Math.max(0, Number($("settingDrawPts").value) || 0),
        lossPts: Math.max(0, Number($("settingLossPts").value) || 0),
        matchDuration: $("settingMatchDuration").value.trim() || "6 mins / half",
        playoffSpots: Math.max(1, Number($("settingPlayoffSpots").value) || 4),
        autoForfeitEnabled: $("settingAutoForfeit").value === "true",
        forfeitHours: Math.max(1, Number($("settingForfeitHours").value) || 48),
        deadlineMode: $("settingDeadlineMode").value === "all_at_once" ? "all_at_once" : "sequential_matchday"
      });
      commitState(Object.assign({}, state, { settings: nextSettings }));
      showToast("League settings saved!");
    });

    // Backup Export / Import / Reset
    $("btnExportJson").addEventListener("click", function () {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "mct-400l-efootball-backup.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast("Exported backup JSON.");
    });

    $("importJsonInput").addEventListener("change", function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const parsed = JSON.parse(String(reader.result));
          commitState(Storage.sanitizeState(parsed));
          showToast("Backup restored successfully!");
        } catch (_err) {
          showToast("Invalid JSON backup file.", true);
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    $("btnResetAllData").addEventListener("click", function () {
      if (!isAdmin) return;
      if (!window.confirm("Factory reset EVERYTHING (players, scores, fixtures, and custom rules)?")) return;
      state = Storage.clearState();
      renderAll();
      showToast("League data reset to fresh defaults.");
    });
  }

  bindEvents();
  if (isAdmin) {
    renderAll();
    runDeadlineCheck(true);
    hydrateAdminIfEmpty();
  } else {
    renderAll();
    loadPublicLiveData(false);
  }
  window.setInterval(function () {
    runDeadlineCheck(isAdmin);
  }, 30000);
})();
