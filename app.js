(() => {
  const STORAGE_PREFIX = "orka_e3";
  const isHttpOrigin =
    window.location.protocol === "http:" || window.location.protocol === "https:";

  const DEFAULT_EDGE_URL = isHttpOrigin
    ? window.location.origin.includes(":4000")
      ? `${window.location.protocol}//${window.location.hostname}:8080`
      : "http://127.0.0.1:8080"
    : "http://127.0.0.1:8080";

  const DEFAULT_CTRL_URL = isHttpOrigin
    ? `${window.location.protocol}//${window.location.hostname}:8090`
    : "http://127.0.0.1:8090";

  const DEFAULT_BRAND = {
    name: "Orka Hybrid Proxy E3",
    shortName: "Orka E3",
    provider: "orka_e3",
    hsnName: "orka_e3_hsn",
    serviceName: "hybrid_proxy_orka_e3",
  };

  const COLOR_META = {
    green: {
      label: "Available",
      short: "GREEN",
      rank: 0,
      className: "badge-green",
    },
    purple: {
      label: "Unsure / Higher Tier",
      short: "PURPLE",
      rank: 1,
      className: "badge-purple",
    },
    red: {
      label: "Unavailable",
      short: "RED",
      rank: 2,
      className: "badge-red",
    },
  };

  function originKey(name) {
    const origin =
      window.location.origin && window.location.origin !== "null"
        ? window.location.origin
        : "file";
    return `${STORAGE_PREFIX}:${origin}:${name}`;
  }

  function safeGet(key) {
    try {
      return window.localStorage.getItem(key)?.trim() || "";
    } catch {
      return "";
    }
  }

  function safeSet(key, val) {
    try {
      if (!val) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, val);
    } catch {}
  }

  function getEdgeUrl() {
    const saved = safeGet(originKey("edge_url"));
    return (saved || DEFAULT_EDGE_URL).replace(/\/+$/, "");
  }

  function setEdgeUrl(url) {
    const clean = String(url || "").trim().replace(/\/+$/, "");
    safeSet(originKey("edge_url"), clean);
    return clean || DEFAULT_EDGE_URL;
  }

  function getControlUrl() {
    const saved = safeGet(originKey("ctrl_url"));
    return (saved || DEFAULT_CTRL_URL).replace(/\/+$/, "");
  }

  function setControlUrl(url) {
    const clean = String(url || "").trim().replace(/\/+$/, "");
    safeSet(originKey("ctrl_url"), clean);
    return clean || DEFAULT_CTRL_URL;
  }

  function normalizeColor(rawColor, allowed, tier) {
    const c = String(rawColor || "").trim().toLowerCase();
    if (c === "green" || c === "purple" || c === "red") return c;
    if (c === "available" || c === "free") return "green";
    if (c === "unavailable" || c === "blocked") return "red";
    const t = String(tier || "").trim().toLowerCase();
    if (t === "free") return "green";
    if (t === "unavailable" || t === "blocked") return "red";
    return allowed ? "green" : "purple";
  }

  function normalizeAvailability(rawAvail, color) {
    const a = String(rawAvail || "").trim().toLowerCase();
    if (a === "available" || a === "unknown" || a === "unavailable") return a;
    if (color === "green") return "available";
    if (color === "red") return "unavailable";
    return "unknown";
  }

  function normalizeRoutes(rawRoutes, fallbackService, color, availability, tier) {
    const list = Array.isArray(rawRoutes) ? rawRoutes : [];
    const normalized = list
      .map((r) => {
        if (!r || typeof r !== "object") return null;
        const service = String(r.service || r.provider || fallbackService || "unknown").trim();
        const rColor = normalizeColor(r.color, Boolean(r.allowed), r.tier || tier);
        const rAvail = normalizeAvailability(r.availability, rColor);
        return {
          service,
          provider: String(r.provider || service).trim(),
          url: String(r.url || "").trim(),
          tier: String(r.tier || tier || rColor).trim(),
          color: rColor,
          availability: rAvail,
          allowed: rColor === "green",
          slot: typeof r.slot === "number" ? r.slot : undefined,
          badge: typeof r.badge === "string" ? r.badge : undefined,
          rttMs: typeof r.rttMs === "number" ? r.rttMs : undefined,
          state: String(r.state || "unknown"),
        };
      })
      .filter(Boolean);

    if (normalized.length > 0) return normalized;

    return [
      {
        service: fallbackService || "unknown",
        provider: fallbackService || "unknown",
        url: "",
        tier: String(tier || color),
        color,
        availability,
        allowed: color === "green",
        state: "unknown",
      },
    ];
  }

  function normalizeModel(raw) {
    const item = typeof raw === "string" ? { id: raw } : raw || {};
    const id = String(item.id || item.model || "").trim();
    if (!id) return null;

    const tier = String(item.tier || "").trim();
    const color = normalizeColor(item.color, Boolean(item.allowed), tier);
    const availability = normalizeAvailability(item.availability, color);
    const primaryService = String(item.service || item.provider || "unknown").trim();

    const routes = normalizeRoutes(item.routes, primaryService, color, availability, tier);
    const serviceSet = new Set(
      [
        ...(Array.isArray(item.services) ? item.services : []),
        ...routes.map((r) => r.service),
        primaryService,
      ]
        .map((s) => String(s || "").trim())
        .filter(Boolean)
    );

    const services = Array.from(serviceSet);
    const multiService = Boolean(item.multiService) || services.length > 1;

    return {
      id,
      object: String(item.object || "model"),
      owned_by: String(item.owned_by || primaryService),
      service: routes[0]?.service || primaryService,
      provider: String(item.provider || primaryService),
      services,
      serviceCount: services.length,
      multiService,
      allowed: color === "green",
      color,
      availability,
      tier: tier || routes[0]?.tier || color,
      capabilities: Array.isArray(item.capabilities) ? item.capabilities : ["chat"],
      routes,
    };
  }

  function createTimeoutSignal(timeoutMs) {
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      return AbortSignal.timeout(timeoutMs);
    }
    const controller = new AbortController();
    setTimeout(() => controller.abort(), timeoutMs);
    return controller.signal;
  }

  async function fetchJson(url, opts = {}) {
    const timeoutMs = typeof opts.timeoutMs === "number" ? opts.timeoutMs : 8000;
    const signal = opts.signal || createTimeoutSignal(timeoutMs);
    const res = await fetch(url, {
      ...opts,
      signal,
      headers: {
        accept: "application/json",
        ...(opts.headers || {}),
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 180)}`);
    }
    return res.json();
  }

  function computeSummary(models) {
    const countsByColor = { green: 0, purple: 0, red: 0 };
    const countsByAvailability = { available: 0, unknown: 0, unavailable: 0 };
    let multiServiceModels = 0;

    for (const m of models) {
      countsByColor[m.color] = (countsByColor[m.color] || 0) + 1;
      countsByAvailability[m.availability] = (countsByAvailability[m.availability] || 0) + 1;
      if (m.multiService) multiServiceModels++;
    }

    return {
      totalModels: models.length,
      multiServiceModels,
      countsByColor,
      countsByAvailability,
    };
  }

  async function loadCatalog({ refresh = false, edgeUrl = getEdgeUrl() } = {}) {
    const q = refresh ? "?refresh=1" : "";
    const endpoints = [
      `${edgeUrl}/models/allowed${q}`,
      `${edgeUrl}/models/multi${q}`,
      `${edgeUrl}/v1/models${q}`,
    ];

    let lastErr = null;
    for (const endpoint of endpoints) {
      try {
        const payload = await fetchJson(endpoint, { timeoutMs: 9000 });
        const rawList = Array.isArray(payload?.models)
          ? payload.models
          : Array.isArray(payload?.data)
            ? payload.data
            : [];
        const models = rawList.map(normalizeModel).filter(Boolean);
        return {
          endpoint,
          models,
          summary: payload?.summary || computeSummary(models),
          sources: payload?.sources || [],
          fetchedAt: payload?.fetchedAt || Date.now(),
        };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("Unable to load catalog from edge gateway");
  }

  async function loadStatus({ edgeUrl = getEdgeUrl(), ctrlUrl = getControlUrl() } = {}) {
    try {
      return await fetchJson(`${edgeUrl}/_hybrid/status`, { timeoutMs: 5000 });
    } catch {
      return fetchJson(`${ctrlUrl}/status`, { timeoutMs: 5000 });
    }
  }

  async function runTrace({ target = "", ctrlUrl = getControlUrl() } = {}) {
    const q = target ? `?target=${encodeURIComponent(target)}` : "";
    return fetchJson(`${ctrlUrl}/trace${q}`, { timeoutMs: 10000 });
  }

  function filterModels(
    models,
    { query = "", color = "all", service = "all", multiOnly = false } = {}
  ) {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (color && color !== "all" && m.color !== color) return false;
      if (service && service !== "all" && !m.services.includes(service)) return false;
      if (multiOnly && !m.multiService) return false;
      if (q) {
        const hay = `${m.id} ${m.services.join(" ")} ${m.color} ${m.tier}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function formatModelSpecifier(modelId, pinnedService = "") {
    const svc = String(pinnedService || "").trim();
    if (!svc || svc === "auto") return modelId;
    return `${svc}:${modelId}`;
  }

  function extractFailoverHeaders(headers) {
    if (!headers) return null;
    return {
      requested: headers.get("x-model-requested") || "",
      used: headers.get("x-model-used") || "",
      failover: headers.get("x-model-failover") || "none",
      attempts: Number(headers.get("x-failover-attempts") || "1") || 1,
      service: headers.get("x-proxy-service") || "",
      services: (headers.get("x-model-services") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      hop: Number(headers.get("x-proxy-hop") || "0") || 0,
    };
  }

  async function sendChatCompletion({
    edgeUrl = getEdgeUrl(),
    model,
    pinnedService = "",
    messages,
    stream = false,
    extra = {},
  }) {
    const modelSpec = formatModelSpecifier(model, pinnedService);
    const headers = { "content-type": "application/json" };
    if (pinnedService && pinnedService !== "auto") {
      headers["x-preferred-service"] = pinnedService;
    }

    const res = await fetch(`${edgeUrl}/v1/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...extra,
        model: modelSpec,
        messages,
        stream,
      }),
    });

    const telemetry = extractFailoverHeaders(res.headers);
    return { res, telemetry };
  }

  async function streamChatCompletion({
    edgeUrl = getEdgeUrl(),
    model,
    pinnedService = "",
    messages,
    extra = {},
    onToken,
    onDone,
  }) {
    const { res, telemetry } = await sendChatCompletion({
      edgeUrl,
      model,
      pinnedService,
      messages,
      stream: true,
      extra,
    });

    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const parsed = JSON.parse(data);
          const delta =
            parsed?.choices?.[0]?.delta?.content ??
            parsed?.choices?.[0]?.message?.content ??
            "";
          if (delta) {
            fullText += delta;
            onToken?.(delta, fullText, telemetry);
          }
        } catch {}
      }
    }

    onDone?.(fullText, telemetry);
    return { text: fullText, telemetry };
  }

  function hydrateBranding(brand = DEFAULT_BRAND) {
    const merged = { ...DEFAULT_BRAND, ...(brand || {}) };
    document.querySelectorAll("[data-brand]").forEach((el) => {
      const key = el.getAttribute("data-brand");
      if (key && merged[key]) el.textContent = merged[key];
    });
    return merged;
  }

  function renderColorPill(color) {
    const meta = COLOR_META[color] || COLOR_META.purple;
    return `<span class="orka-badge ${meta.className}" title="${meta.label}">${meta.short}</span>`;
  }

  function renderServiceChips(model, onSelectService) {
    const wrap = document.createElement("div");
    wrap.className = "orka-services";

    if (model.multiService) {
      const multi = document.createElement("span");
      multi.className = "orka-badge badge-multi";
      multi.textContent = `${model.serviceCount} services`;
      wrap.appendChild(multi);
    }

    for (const route of model.routes) {
      const btn = document.createElement(onSelectService ? "button" : "span");
      btn.className = `orka-svc-chip svc-${route.color}`;
      const rtt = typeof route.rttMs === "number" ? ` · ${Math.round(route.rttMs)}ms` : "";
      btn.textContent = `${route.service}${rtt}`;
      btn.title = `${route.service} (${route.color} / ${route.availability})`;
      if (onSelectService) {
        btn.type = "button";
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          onSelectService(model, route.service);
        });
      }
      wrap.appendChild(btn);
    }

    return wrap;
  }

  window.OrkaUI = {
    DEFAULT_BRAND,
    COLOR_META,
    DEFAULT_EDGE_URL,
    DEFAULT_CTRL_URL,
    getEdgeUrl,
    setEdgeUrl,
    getControlUrl,
    setControlUrl,
    normalizeModel,
    computeSummary,
    filterModels,
    fetchJson,
    loadCatalog,
    loadStatus,
    runTrace,
    formatModelSpecifier,
    extractFailoverHeaders,
    sendChatCompletion,
    streamChatCompletion,
    hydrateBranding,
    renderColorPill,
    renderServiceChips,
  };
})();
