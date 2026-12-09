(function (global) {
  "use strict";

  const ADMIN_CFG_KEY = "mct_400l_admin_github_cfg_v1";
  const PUBLISH_META_KEY = "mct_400l_publish_meta_v1";

  function defaultGitHubConfig() {
    return {
      owner: "youngdavee2",
      repo: "mct-400l-efootball-league",
      branch: "main",
      path: "league-data.json",
      token: ""
    };
  }

  function isAdminMode(locationObj) {
    const loc = locationObj || global.location;
    if (!loc) return false;
    const params = new URLSearchParams(loc.search || "");
    const hash = String(loc.hash || "").toLowerCase();
    return (
      params.get("admin") === "1" ||
      params.get("admin") === "true" ||
      params.get("mode") === "admin" ||
      hash === "#admin" ||
      hash === "#/admin"
    );
  }

  function getPublicUrl(locationObj) {
    const loc = locationObj || global.location;
    if (!loc) return "https://youngdavee2.github.io/mct-400l-efootball-league/";
    return loc.origin && loc.origin !== "null"
      ? loc.origin + loc.pathname
      : loc.href.split("?")[0].split("#")[0];
  }

  function getAdminUrl(locationObj) {
    return getPublicUrl(locationObj) + "?admin=1";
  }

  function loadGitHubConfig() {
    const defaults = defaultGitHubConfig();
    try {
      const raw = global.localStorage.getItem(ADMIN_CFG_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        owner: String(parsed.owner || defaults.owner).trim() || defaults.owner,
        repo: String(parsed.repo || defaults.repo).trim() || defaults.repo,
        branch: String(parsed.branch || defaults.branch).trim() || defaults.branch,
        path: String(parsed.path || defaults.path).trim().replace(/^\/+/, "") || defaults.path,
        token: String(parsed.token || "").trim()
      };
    } catch (_err) {
      return defaults;
    }
  }

  function saveGitHubConfig(cfg) {
    const defaults = defaultGitHubConfig();
    const clean = {
      owner: String((cfg && cfg.owner) || defaults.owner).trim() || defaults.owner,
      repo: String((cfg && cfg.repo) || defaults.repo).trim() || defaults.repo,
      branch: String((cfg && cfg.branch) || defaults.branch).trim() || defaults.branch,
      path: String((cfg && cfg.path) || defaults.path).trim().replace(/^\/+/, "") || defaults.path,
      token: String((cfg && cfg.token) || "").trim()
    };
    try {
      global.localStorage.setItem(ADMIN_CFG_KEY, JSON.stringify(clean));
    } catch (_err) {
      // Ignore storage quota issues
    }
    return clean;
  }

  function loadPublishMeta() {
    try {
      const raw = global.localStorage.getItem(PUBLISH_META_KEY);
      return raw ? JSON.parse(raw) : { lastPublishedAt: null, lastPublishedDigest: "" };
    } catch (_err) {
      return { lastPublishedAt: null, lastPublishedDigest: "" };
    }
  }

  function savePublishMeta(meta) {
    try {
      global.localStorage.setItem(PUBLISH_META_KEY, JSON.stringify(meta));
    } catch (_err) {
      // Ignore
    }
  }

  function computeStateDigest(state) {
    return JSON.stringify({
      settings: state.settings,
      players: state.players,
      fixtures: state.fixtures,
      rules: state.rules
    });
  }

  function encodeBase64Utf8(text) {
    if (typeof TextEncoder !== "undefined") {
      const bytes = new TextEncoder().encode(text);
      let binary = "";
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      return global.btoa(binary);
    }
    return global.btoa(unescape(encodeURIComponent(text)));
  }

  async function fetchRemoteLeagueData() {
    const url = "./league-data.json?t=" + Date.now();
    const res = await global.fetch(url, { cache: "no-store" });
    if (!res.ok) {
      throw new Error("Could not load league-data.json (HTTP " + res.status + ")");
    }
    return res.json();
  }

  async function publishToGitHub(state, configOverride) {
    const cfg = configOverride ? saveGitHubConfig(configOverride) : loadGitHubConfig();
    if (!cfg.token) {
      throw new Error("GitHub token is missing. Add your Personal Access Token in GitHub Publish Setup.");
    }

    const endpoint =
      "https://api.github.com/repos/" +
      encodeURIComponent(cfg.owner) +
      "/" +
      encodeURIComponent(cfg.repo) +
      "/contents/" +
      cfg.path
        .split("/")
        .map(encodeURIComponent)
        .join("/");

    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + cfg.token,
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    let existingSha = null;
    const getRes = await global.fetch(endpoint + "?ref=" + encodeURIComponent(cfg.branch) + "&t=" + Date.now(), {
      method: "GET",
      headers: headers,
      cache: "no-store"
    });

    if (getRes.ok) {
      const existingData = await getRes.json();
      existingSha = existingData.sha || null;
    } else if (getRes.status !== 404) {
      const errBody = await getRes.json().catch(function () {
        return {};
      });
      throw new Error(errBody.message || "GitHub lookup failed (HTTP " + getRes.status + ")");
    }

    const payloadObj = Object.assign({}, state, {
      publishedAt: new Date().toISOString()
    });
    const jsonText = JSON.stringify(payloadObj, null, 2) + "\n";

    const putBody = {
      message: "Update MCT 400L League (" + (state.fixtures ? state.fixtures.filter(function (f) { return f.status === "played"; }).length : 0) + " matches played)",
      content: encodeBase64Utf8(jsonText),
      branch: cfg.branch
    };
    if (existingSha) {
      putBody.sha = existingSha;
    }

    const putRes = await global.fetch(endpoint, {
      method: "PUT",
      headers: headers,
      body: JSON.stringify(putBody)
    });

    const putJson = await putRes.json().catch(function () {
      return {};
    });

    if (!putRes.ok) {
      throw new Error(putJson.message || "GitHub publish failed (HTTP " + putRes.status + ")");
    }

    const meta = {
      lastPublishedAt: payloadObj.publishedAt,
      lastPublishedDigest: computeStateDigest(state)
    };
    savePublishMeta(meta);

    return {
      commitSha: putJson.commit && putJson.commit.sha ? putJson.commit.sha : "",
      publishedAt: payloadObj.publishedAt
    };
  }

  const api = {
    defaultGitHubConfig: defaultGitHubConfig,
    isAdminMode: isAdminMode,
    getPublicUrl: getPublicUrl,
    getAdminUrl: getAdminUrl,
    loadGitHubConfig: loadGitHubConfig,
    saveGitHubConfig: saveGitHubConfig,
    loadPublishMeta: loadPublishMeta,
    savePublishMeta: savePublishMeta,
    computeStateDigest: computeStateDigest,
    encodeBase64Utf8: encodeBase64Utf8,
    fetchRemoteLeagueData: fetchRemoteLeagueData,
    publishToGitHub: publishToGitHub
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.LeaguePublisher = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
