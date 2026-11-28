(() => {
  "use strict";

  const STORAGE_KEY = "cp_algo_graph_progress_v1";
  const THEME_KEY = "cp_algo_graph_theme_v1";

  const CARD_W = 216;
  const CARD_H = 82;
  const GAP_X = 26;
  const GAP_Y_SUB = 46;
  const LAYER_PAD_TOP = 48;
  const LAYER_PAD_BOTTOM = 28;
  const LAYER_GAP = 86;
  const WORLD_PAD_X = 64;
  const WORLD_PAD_Y = 52;

  const state = {
    meta: null,
    categories: [],
    categoryMap: new Map(),
    categoryOrder: new Map(),
    layers: [],
    layerMap: new Map(),
    articles: [],
    byId: new Map(),
    directPrereqs: new Map(),
    directUnlocks: new Map(),
    edges: [], // { from, to }

    progress: {}, // { [id]: "read" | "typed" }
    theme: "dark",

    selectedId: null,
    hoveredId: null,
    focusSubgraph: false,
    showFoundations: true,
    coreOnly: false,
    activeCategory: "all",
    activeStatus: "all", // all | ready | unread | read | typed
    searchQuery: "",

    zoom: 0.92,
    visibleIds: new Set(),
    positions: new Map(), // id -> { x, y }
    layerBounds: new Map(), // layer -> { top, bottom, labelY, hasNodes }
    worldWidth: 2600,
    worldHeight: 2200,

    cards: new Map(), // id -> HTMLElement
    layerHeaders: new Map(), // layer -> HTMLElement
    rafPending: false,
  };

  // DOM refs
  const dom = {
    canvas: document.getElementById("edge-canvas"),
    viewport: document.getElementById("graph-viewport"),
    world: document.getElementById("graph-world"),
    scaler: document.getElementById("world-scaler"),
    searchInput: document.getElementById("search-input"),
    clearSearchBtn: document.getElementById("clear-search-btn"),
    categoryChips: document.getElementById("category-chips"),
    statusPills: document.querySelectorAll(".status-pills .pill"),
    visibleBadge: document.getElementById("visible-badge"),
    resetFiltersBtn: document.getElementById("reset-filters-btn"),
    totalCountLabel: document.getElementById("total-count-label"),
    countTyped: document.getElementById("count-typed"),
    countRead: document.getElementById("count-read"),
    countCoreDone: document.getElementById("count-core-done"),
    countHoursLeft: document.getElementById("count-hours-left"),
    foundationsBtn: document.getElementById("foundations-btn"),
    foundationsBtnCount: document.getElementById("foundations-btn-count"),
    coreOnlyBtn: document.getElementById("core-only-btn"),
    coreBtnCount: document.getElementById("core-btn-count"),
    barTyped: document.getElementById("bar-typed"),
    barRead: document.getElementById("bar-read"),
    exportBtn: document.getElementById("export-btn"),
    importInput: document.getElementById("import-input"),
    themeBtn: document.getElementById("theme-btn"),
    focusBanner: document.getElementById("focus-banner"),
    focusTitle: document.getElementById("focus-title"),
    focusCounts: document.getElementById("focus-counts"),
    exitFocusBtn: document.getElementById("exit-focus-btn"),
    emptyState: document.getElementById("empty-state"),
    emptyResetBtn: document.getElementById("empty-reset-btn"),
    loadError: document.getElementById("load-error"),
    zoomLabel: document.getElementById("zoom-label"),
    zoomInBtn: document.getElementById("zoom-in-btn"),
    zoomOutBtn: document.getElementById("zoom-out-btn"),
    zoomFitBtn: document.getElementById("zoom-fit-btn"),
    jumpBtns: document.querySelectorAll("[data-jump-layer]"),
    inspector: document.getElementById("inspector"),
    inspectorEmpty: document.getElementById("inspector-empty"),
    inspectorBody: document.getElementById("inspector-body"),
    insCloseBtn: document.getElementById("ins-close-btn"),
    insCategory: document.getElementById("ins-category"),
    insLayer: document.getElementById("ins-layer"),
    insCoreBadge: document.getElementById("ins-core-badge"),
    insTime: document.getElementById("ins-time"),
    insComplexity: document.getElementById("ins-complexity"),
    insTitle: document.getElementById("ins-title"),
    insSubcat: document.getElementById("ins-subcat"),
    insExtLink: document.getElementById("ins-ext-link"),
    insFocusBtn: document.getElementById("ins-focus-btn"),
    insSegBtns: document.querySelectorAll(".status-segmented .seg-btn"),
    insInvariant: document.getElementById("ins-invariant"),
    insCpp: document.getElementById("ins-cpp"),
    insPrereqs: document.getElementById("ins-prereqs"),
    insUnlocks: document.getElementById("ins-unlocks"),
    insPrereqCount: document.getElementById("ins-prereq-count"),
    insUnlockCount: document.getElementById("ins-unlock-count"),
    toast: document.getElementById("toast"),
  };

  const ctx = dom.canvas.getContext("2d");
  let toastTimer = null;

  function showToast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.add("hidden"), 2600);
  }

  function loadStoredTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      state.theme = saved === "light" ? "light" : "dark";
    } catch {
      state.theme = "dark";
    }
    document.documentElement.setAttribute("data-theme", state.theme);
  }

  function toggleTheme() {
    state.theme = state.theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", state.theme);
    try {
      localStorage.setItem(THEME_KEY, state.theme);
    } catch {}
    scheduleDraw();
  }

  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        const clean = {};
        for (const [id, st] of Object.entries(parsed)) {
          if (state.byId.has(id) && (st === "read" || st === "typed")) {
            clean[id] = st;
          }
        }
        state.progress = clean;
      }
    } catch {
      state.progress = {};
    }
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
    } catch {}
  }

  function getStatus(id) {
    return state.progress[id] || "unread";
  }

  function isReadyToLearn(id) {
    if (getStatus(id) !== "unread") return false;
    const deps = state.directPrereqs.get(id) || [];
    return deps.every((d) => {
      const depNode = state.byId.get(d);
      if (!state.showFoundations && depNode && depNode.layer === -1) return true;
      const st = getStatus(d);
      return st === "read" || st === "typed";
    });
  }

  function setStatus(id, status) {
    if (!state.byId.has(id)) return;
    if (status === "unread") {
      delete state.progress[id];
    } else if (status === "read" || status === "typed") {
      state.progress[id] = status;
    }
    saveProgress();
    updateProgressSummary();
    updateAllCardStates();
    if (state.selectedId === id) {
      renderInspector();
    } else if (state.selectedId) {
      // Update dep chip dots in inspector if open
      renderInspectorDeps();
    }
    if (state.activeStatus !== "all") {
      applyFiltersAndLayout(false);
    }
  }

  function getTransitive(startId, adjMap) {
    const visited = new Set();
    const queue = [...(adjMap.get(startId) || [])];
    for (const n of queue) visited.add(n);
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      for (const nxt of adjMap.get(u) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    return visited;
  }

  function getChainInfo(id) {
    if (!id || !state.byId.has(id)) {
      return {
        activeId: null,
        directPrereqs: new Set(),
        transPrereqs: new Set(),
        directUnlocks: new Set(),
        transUnlocks: new Set(),
      };
    }
    return {
      activeId: id,
      directPrereqs: new Set(state.directPrereqs.get(id) || []),
      transPrereqs: getTransitive(id, state.directPrereqs),
      directUnlocks: new Set(state.directUnlocks.get(id) || []),
      transUnlocks: getTransitive(id, state.directUnlocks),
    };
  }

  // ================= FILTERING & BOTTOM-UP LAYOUT =================
  function computeVisibleIds() {
    if (state.focusSubgraph && state.selectedId && state.byId.has(state.selectedId)) {
      const info = getChainInfo(state.selectedId);
      const set = new Set([state.selectedId, ...info.transPrereqs, ...info.transUnlocks]);
      if (!state.showFoundations) {
        for (const id of [...set]) {
          if (id !== state.selectedId && state.byId.get(id)?.layer === -1) set.delete(id);
        }
      }
      return set;
    }

    const q = state.searchQuery.trim().toLowerCase();
    const set = new Set();
    for (const a of state.articles) {
      if (!state.showFoundations && a.layer === -1) continue;
      if (state.coreOnly && !a.core) continue;
      if (state.activeCategory !== "all" && a.category !== state.activeCategory) continue;
      const st = getStatus(a.id);
      if (state.activeStatus === "ready") {
        if (!isReadyToLearn(a.id)) continue;
      } else if (state.activeStatus !== "all" && st !== state.activeStatus) {
        continue;
      }
      if (q) {
        const hay = `${a.title} ${a.category} ${a.subcategory} ${a.invariant} ${a.cppNotes} ${a.complexity}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      set.add(a.id);
    }
    return set;
  }

  function computeLayout(visibleIds) {
    state.positions.clear();
    state.layerBounds.clear();

    const count = visibleIds.size;
    if (count === 0) {
      state.worldWidth = Math.max(800, dom.viewport.clientWidth);
      state.worldHeight = Math.max(600, dom.viewport.clientHeight);
      return;
    }

    const viewportCssW = dom.viewport.clientWidth || window.innerWidth;
    const viewportWorldW = viewportCssW / state.zoom;
    const padX = viewportCssW <= 640 ? 18 : WORLD_PAD_X;
    const availW = Math.max(CARD_W, viewportWorldW - padX * 2);
    const fitCols = Math.max(1, Math.floor((availW + GAP_X) / (CARD_W + GAP_X)));
    const maxCols = Math.min(
      fitCols,
      count >= 45 ? 7 : count >= 20 ? 5 : Math.max(1, Math.min(4, count))
    );

    // Step 1: Group visible nodes by layer (3 -> 2 -> 1 -> 0, top to bottom)
    // Within each layer, compute intra-layer topological depth so same-layer edges ALWAYS go upward!
    const layerRows = new Map(); // layer -> array of rows (each row is array of article ids)
    let widestRowLen = 1;

    for (const layerId of [3, 2, 1, 0, -1]) {
      const nodesInLayer = state.articles.filter(
        (a) => a.layer === layerId && visibleIds.has(a.id)
      );
      if (nodesInLayer.length === 0) {
        layerRows.set(layerId, []);
        continue;
      }

      const inLayerSet = new Set(nodesInLayer.map((a) => a.id));
      const subDepth = new Map();

      function getSubDepth(id) {
        if (subDepth.has(id)) return subDepth.get(id);
        let maxD = -1;
        for (const dep of state.directPrereqs.get(id) || []) {
          if (inLayerSet.has(dep)) {
            maxD = Math.max(maxD, getSubDepth(dep));
          }
        }
        const d = maxD + 1;
        subDepth.set(id, d);
        return d;
      }

      let maxSub = 0;
      for (const a of nodesInLayer) {
        maxSub = Math.max(maxSub, getSubDepth(a.id));
      }

      const rows = [];
      // Highest subDepth at TOP of layer band down to 0 at BOTTOM of layer band
      for (let sd = maxSub; sd >= 0; sd--) {
        const bucket = nodesInLayer
          .filter((a) => subDepth.get(a.id) === sd)
          .sort((a, b) => {
            const ca = state.categoryOrder.get(a.category) ?? 99;
            const cb = state.categoryOrder.get(b.category) ?? 99;
            if (ca !== cb) return ca - cb;
            return a.title.localeCompare(b.title);
          });

        // Wrap bucket into chunks of maxCols
        for (let i = 0; i < bucket.length; i += maxCols) {
          const slice = bucket.slice(i, i + maxCols).map((a) => a.id);
          rows.push(slice);
          widestRowLen = Math.max(widestRowLen, slice.length);
        }
      }
      layerRows.set(layerId, rows);
    }

    const contentW = widestRowLen * CARD_W + Math.max(0, widestRowLen - 1) * GAP_X;
    const worldWidth = Math.max(contentW + padX * 2, viewportWorldW);
    let cursorY = WORLD_PAD_Y;

    // Place layers top-to-bottom: 3, 2, 1, 0, -1
    const activeLayers = [3, 2, 1, 0, -1].filter((l) => (layerRows.get(l) || []).length > 0);
    activeLayers.forEach((layerId, idx) => {
      const rows = layerRows.get(layerId);
      const bandTop = cursorY;
      const labelY = bandTop + 10;
      let y = bandTop + LAYER_PAD_TOP;

      for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        const rowW = row.length * CARD_W + Math.max(0, row.length - 1) * GAP_X;
        const startX = (worldWidth - rowW) / 2;
        for (let c = 0; c < row.length; c++) {
          state.positions.set(row[c], {
            x: Math.round(startX + c * (CARD_W + GAP_X)),
            y: Math.round(y),
          });
        }
        y += CARD_H + (r < rows.length - 1 ? GAP_Y_SUB : 0);
      }

      const bandBottom = y + LAYER_PAD_BOTTOM;
      state.layerBounds.set(layerId, {
        top: bandTop,
        bottom: bandBottom,
        labelY,
        hasNodes: true,
      });
      cursorY = bandBottom + (idx < activeLayers.length - 1 ? LAYER_GAP : 0);
    });

    state.worldWidth = Math.round(worldWidth);
    state.worldHeight = Math.round(cursorY + WORLD_PAD_Y);
  }

  // ================= DOM CREATION & SYNC =================
  function buildCategoryChips() {
    dom.categoryChips.innerHTML = "";
    const allChip = document.createElement("button");
    allChip.type = "button";
    allChip.className = "cat-chip active";
    allChip.dataset.category = "all";
    allChip.innerHTML = `All (${state.articles.length})`;
    allChip.addEventListener("click", () => {
      state.activeCategory = "all";
      updateFilterUI();
      applyFiltersAndLayout(true);
    });
    dom.categoryChips.appendChild(allChip);

    for (const cat of state.categories) {
      const count = state.articles.filter((a) => a.category === cat.name).length;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "cat-chip";
      chip.dataset.category = cat.name;
      chip.style.setProperty("--chip-color", cat.color);
      chip.innerHTML = `<span class="cat-dot" style="background:${cat.color}"></span>${cat.short} <span style="opacity:.65">${count}</span>`;
      chip.addEventListener("click", () => {
        state.activeCategory = state.activeCategory === cat.name ? "all" : cat.name;
        if (state.activeCategory === "Foundations" && !state.showFoundations) {
          state.showFoundations = true;
        }
        updateFilterUI();
        applyFiltersAndLayout(true);
      });
      dom.categoryChips.appendChild(chip);
    }
  }

  function buildWorldElements() {
    dom.scaler.innerHTML = "";
    state.cards.clear();
    state.layerHeaders.clear();

    // Create 4 layer headers
    for (const layer of state.layers) {
      const hdr = document.createElement("div");
      hdr.className = "layer-header hidden";
      hdr.innerHTML = `<span class="layer-tag">${layer.name}</span><span class="layer-desc">${layer.subtitle}</span>`;
      dom.scaler.appendChild(hdr);
      state.layerHeaders.set(layer.id, hdr);
    }

    // Create all 163 node cards once
    const frag = document.createDocumentFragment();
    for (const a of state.articles) {
      const catInfo = state.categoryMap.get(a.category) || { color: "#94a3b8", short: a.category };
      const prereqLen = (state.directPrereqs.get(a.id) || []).length;
      const unlockLen = (state.directUnlocks.get(a.id) || []).length;

      const card = document.createElement("article");
      const cls = ["node-card"];
      if (a.core) cls.push("is-core");
      if (a.layer === -1) cls.push("is-foundation");
      card.className = cls.join(" ");
      card.dataset.id = a.id;
      card.style.setProperty("--cat-color", catInfo.color);
      card.setAttribute("tabindex", "0");
      card.setAttribute("role", "button");
      card.setAttribute("aria-label", `${a.title} (${a.category}, Layer ${a.layer}${a.core ? ", Core" : ""})`);

      const starBadge = a.core ? `<span class="core-star" title="Core CP syllabus topic">★</span>` : "";
      const srcLabel = a.sourceLabel || "cp-algorithms.com";

      const mins = a.estMinutes || 20;
      card.innerHTML = `
        <div class="card-top">
          <span class="card-cat">${starBadge}${escapeHtml(catInfo.short)}</span>
          <div class="card-actions">
            <span class="card-status-pill unread">Unread</span>
            <a class="ext-link" href="${escapeHtml(a.url)}" target="_blank" rel="noopener noreferrer" title="Open ${escapeHtml(a.title)} on ${escapeHtml(srcLabel)}" aria-label="Open article on ${escapeHtml(srcLabel)}">↗</a>
          </div>
        </div>
        <div class="card-title" title="${escapeHtml(a.title)}">${escapeHtml(a.title)}</div>
        <div class="card-meta">
          <span>L${a.layer} · ~${mins}m · ${escapeHtml(a.complexity)}</span>
          <span class="card-deg" title="Direct prerequisites → Direct unlocks">${prereqLen}→ · →${unlockLen}</span>
        </div>
      `;

      const extLink = card.querySelector(".ext-link");
      extLink.addEventListener("pointerdown", (e) => e.stopPropagation());
      extLink.addEventListener("click", (e) => e.stopPropagation());

      card.addEventListener("pointerenter", () => {
        if (state.hoveredId !== a.id) {
          state.hoveredId = a.id;
          updateHighlightClasses();
          scheduleDraw();
        }
      });

      card.addEventListener("pointerleave", () => {
        if (state.hoveredId === a.id) {
          state.hoveredId = null;
          updateHighlightClasses();
          scheduleDraw();
        }
      });

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        selectNode(a.id);
      });

      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectNode(a.id);
        }
      });

      frag.appendChild(card);
      state.cards.set(a.id, card);
    }
    dom.scaler.appendChild(frag);
  }

  function applyWorldDimensions() {
    dom.scaler.style.width = `${state.worldWidth}px`;
    dom.scaler.style.height = `${state.worldHeight}px`;
    dom.scaler.style.transform = `scale(${state.zoom})`;
    dom.world.style.width = `${Math.ceil(state.worldWidth * state.zoom)}px`;
    dom.world.style.height = `${Math.ceil(state.worldHeight * state.zoom)}px`;
    dom.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function applyCardPositions() {
    for (const [layerId, hdr] of state.layerHeaders.entries()) {
      const b = state.layerBounds.get(layerId);
      if (b && b.hasNodes) {
        hdr.classList.remove("hidden");
        hdr.style.transform = `translate3d(0px, ${b.labelY}px, 0)`;
      } else {
        hdr.classList.add("hidden");
      }
    }

    for (const a of state.articles) {
      const card = state.cards.get(a.id);
      const pos = state.positions.get(a.id);
      if (pos && state.visibleIds.has(a.id)) {
        card.classList.remove("hidden");
        card.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
      } else {
        card.classList.add("hidden");
      }
    }
  }

  function updateAllCardStates() {
    for (const a of state.articles) {
      const card = state.cards.get(a.id);
      if (!card) continue;
      const st = getStatus(a.id);
      const ready = isReadyToLearn(a.id);
      card.classList.remove("status-unread", "status-read", "status-typed", "is-ready");
      card.classList.add(`status-${st}`);
      if (ready) card.classList.add("is-ready");

      const pill = card.querySelector(".card-status-pill");
      pill.className = "card-status-pill";
      if (st === "typed") {
        pill.classList.add("typed");
        pill.textContent = "Typed";
      } else if (st === "read") {
        pill.classList.add("read");
        pill.textContent = "Read";
      } else if (ready) {
        pill.classList.add("ready");
        pill.textContent = "Ready";
      } else {
        pill.classList.add("unread");
        pill.textContent = "Unread";
      }
    }
  }

  function updateHighlightClasses() {
    const activeId = state.selectedId || state.hoveredId;
    const info = getChainInfo(activeId);
    const hasActive = Boolean(activeId);

    for (const a of state.articles) {
      const card = state.cards.get(a.id);
      if (!card) continue;
      card.classList.remove("selected", "is-prereq", "is-unlock", "dimmed");
      if (!hasActive) continue;

      if (a.id === activeId) {
        card.classList.add("selected");
      } else if (info.transPrereqs.has(a.id)) {
        card.classList.add("is-prereq");
      } else if (info.transUnlocks.has(a.id)) {
        card.classList.add("is-unlock");
      } else {
        card.classList.add("dimmed");
      }
    }
  }

  function formatDuration(totalMins) {
    const mins = Math.round(totalMins);
    if (mins < 60) return `~${mins}m`;
    if (mins < 600) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m === 0 ? `~${h}h` : `~${h}h ${m}m`;
    }
    return `~${(mins / 60).toFixed(1)}h`;
  }

  function updateProgressSummary() {
    let typed = 0;
    let read = 0;
    let coreTotal = 0;
    let coreDone = 0;
    let foundationsTotal = 0;
    let minsLeft = 0;
    for (const a of state.articles) {
      if (a.layer === -1) foundationsTotal++;
      if (!state.showFoundations && a.layer === -1) continue;
      const st = getStatus(a.id);
      const est = a.estMinutes || 20;
      if (st === "typed") {
        typed++;
      } else if (st === "read") {
        read++;
        minsLeft += est * 0.5;
      } else {
        minsLeft += est;
      }
      if (a.core) {
        coreTotal++;
        if (st === "read" || st === "typed") coreDone++;
      }
    }
    const scopedTotal = state.showFoundations
      ? state.articles.length
      : state.articles.filter((a) => a.layer >= 0).length;
    const total = scopedTotal || 1;
    dom.countTyped.textContent = typed;
    dom.countRead.textContent = read;
    dom.countCoreDone.textContent = `${coreDone}/${coreTotal}`;
    dom.countHoursLeft.textContent = `${(minsLeft / 60).toFixed(1)}h`;
    dom.coreBtnCount.textContent = `(${coreTotal})`;
    dom.foundationsBtnCount.textContent = `(${foundationsTotal})`;
    dom.barTyped.style.width = `${(typed / total) * 100}%`;
    dom.barRead.style.width = `${(read / total) * 100}%`;
  }

  function updateFilterUI() {
    dom.categoryChips.querySelectorAll(".cat-chip").forEach((chip) => {
      chip.classList.toggle("active", chip.dataset.category === state.activeCategory);
    });
    dom.statusPills.forEach((pill) => {
      pill.classList.toggle("active", pill.dataset.status === state.activeStatus);
    });
    dom.foundationsBtn.classList.toggle("active", state.showFoundations);
    dom.coreOnlyBtn.classList.toggle("active", state.coreOnly);
    dom.clearSearchBtn.classList.toggle("hidden", !state.searchQuery);
    const hasFilter =
      !state.showFoundations ||
      state.coreOnly ||
      state.activeCategory !== "all" ||
      state.activeStatus !== "all" ||
      state.searchQuery.trim() !== "" ||
      state.focusSubgraph;
    dom.resetFiltersBtn.classList.toggle("hidden", !hasFilter);
  }

  function applyFiltersAndLayout(fitOnFocus = false) {
    state.visibleIds = computeVisibleIds();
    computeLayout(state.visibleIds);
    applyWorldDimensions();
    applyCardPositions();
    updateHighlightClasses();

    const visCount = state.visibleIds.size;
    let visMins = 0;
    for (const id of state.visibleIds) {
      visMins += state.byId.get(id)?.estMinutes || 20;
    }
    dom.visibleBadge.textContent = visCount > 0 ? `${visCount} shown · ${formatDuration(visMins)}` : "0 shown";
    dom.emptyState.classList.toggle("hidden", visCount > 0);
    updateFilterUI();
    updateFocusBanner();

    if (fitOnFocus && visCount > 0 && (state.focusSubgraph || visCount <= 55)) {
      fitGraphToViewport();
    }
    scheduleDraw();
  }

  // ================= CANVAS EDGE RENDERER (60 FPS) =================
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = dom.viewport.clientWidth;
    const h = dom.viewport.clientHeight;
    if (w <= 0 || h <= 0) return;
    dom.canvas.width = Math.round(w * dpr);
    dom.canvas.height = Math.round(h * dpr);
    dom.canvas.style.width = `${w}px`;
    dom.canvas.style.height = `${h}px`;
    scheduleDraw();
  }

  function scheduleDraw() {
    if (state.rafPending) return;
    state.rafPending = true;
    requestAnimationFrame(() => {
      state.rafPending = false;
      drawCanvas();
    });
  }

  function drawCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewW = dom.viewport.clientWidth;
    const viewH = dom.viewport.clientHeight;
    if (viewW <= 0 || viewH <= 0) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);

    const scrollX = dom.viewport.scrollLeft;
    const scrollY = dom.viewport.scrollTop;
    const z = state.zoom;

    // Visible world bounds for culling
    const worldMinX = scrollX / z;
    const worldMinY = scrollY / z;
    const worldMaxX = (scrollX + viewW) / z;
    const worldMaxY = (scrollY + viewH) / z;

    ctx.save();
    ctx.translate(-scrollX, -scrollY);
    ctx.scale(z, z);

    const isLight = state.theme === "light";

    // 1. Subtle blueprint dot grid (only inside visible viewport!)
    const gridStep = 40;
    const gx0 = Math.max(0, Math.floor(worldMinX / gridStep) * gridStep);
    const gx1 = Math.min(state.worldWidth, Math.ceil(worldMaxX / gridStep) * gridStep);
    const gy0 = Math.max(0, Math.floor(worldMinY / gridStep) * gridStep);
    const gy1 = Math.min(state.worldHeight, Math.ceil(worldMaxY / gridStep) * gridStep);

    ctx.fillStyle = isLight ? "rgba(15, 23, 42, 0.09)" : "rgba(148, 163, 184, 0.11)";
    for (let x = gx0; x <= gx1; x += gridStep) {
      for (let y = gy0; y <= gy1; y += gridStep) {
        ctx.fillRect(x, y, 1.4, 1.4);
      }
    }

    // 2. Layer divider bands
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.10)" : "rgba(148, 163, 184, 0.14)";
    for (const [layerId, b] of state.layerBounds.entries()) {
      if (!b.hasNodes) continue;
      if (b.top >= worldMinY - 10 && b.top <= worldMaxY + 10) {
        ctx.beginPath();
        ctx.moveTo(20, b.top);
        ctx.lineTo(state.worldWidth - 20, b.top);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);

    // 3. Draw Dependency Edges in 2 passes (background idle/dim first, highlighted on top)
    const activeId = state.selectedId || state.hoveredId;
    const info = getChainInfo(activeId);
    const hasActive = Boolean(activeId);

    const bgEdges = [];
    const fgEdges = [];

    for (const edge of state.edges) {
      if (!state.visibleIds.has(edge.from) || !state.visibleIds.has(edge.to)) continue;
      const pFrom = state.positions.get(edge.from);
      const pTo = state.positions.get(edge.to);
      if (!pFrom || !pTo) continue;

      const sx = pFrom.x + CARD_W * 0.5;
      const sy = pFrom.y; // top of lower card
      const tx = pTo.x + CARD_W * 0.5;
      const ty = pTo.y + CARD_H; // bottom of upper card

      // Viewport bounding-box cull
      const minX = Math.min(sx, tx) - 40;
      const maxX = Math.max(sx, tx) + 40;
      const minY = Math.min(sy, ty) - 40;
      const maxY = Math.max(sy, ty) + 40;
      if (maxX < worldMinX || minX > worldMaxX || maxY < worldMinY || minY > worldMaxY) {
        continue;
      }

      if (!hasActive) {
        bgEdges.push({ sx, sy, tx, ty, kind: "idle" });
        continue;
      }

      const isDirectPrereq = edge.to === activeId && info.directPrereqs.has(edge.from);
      const isDirectUnlock = edge.from === activeId && info.directUnlocks.has(edge.to);
      const isTransPrereq =
        (info.transPrereqs.has(edge.to) || edge.to === activeId) && info.transPrereqs.has(edge.from);
      const isTransUnlock =
        (info.transUnlocks.has(edge.from) || edge.from === activeId) && info.transUnlocks.has(edge.to);

      if (isDirectPrereq) {
        fgEdges.push({ sx, sy, tx, ty, kind: "direct-prereq" });
      } else if (isDirectUnlock) {
        fgEdges.push({ sx, sy, tx, ty, kind: "direct-unlock" });
      } else if (isTransPrereq) {
        fgEdges.push({ sx, sy, tx, ty, kind: "trans-prereq" });
      } else if (isTransUnlock) {
        fgEdges.push({ sx, sy, tx, ty, kind: "trans-unlock" });
      } else {
        bgEdges.push({ sx, sy, tx, ty, kind: "dim" });
      }
    }

    // Pass 1: idle or dimmed edges
    if (bgEdges.length > 0) {
      ctx.beginPath();
      ctx.lineWidth = 1.15;
      if (!hasActive) {
        ctx.strokeStyle = isLight ? "rgba(71, 85, 105, 0.16)" : "rgba(148, 163, 184, 0.125)";
      } else {
        ctx.strokeStyle = isLight ? "rgba(71, 85, 105, 0.045)" : "rgba(148, 163, 184, 0.04)";
      }
      for (const e of bgEdges) {
        traceBezier(ctx, e.sx, e.sy, e.tx, e.ty);
      }
      ctx.stroke();
    }

    // Pass 2: highlighted chain edges + arrowheads
    const prereqColor = isLight ? "#0284c7" : "#38bdf8";
    const unlockColor = isLight ? "#059669" : "#34d399";

    for (const e of fgEdges) {
      const isPrereq = e.kind === "direct-prereq" || e.kind === "trans-prereq";
      const isDirect = e.kind === "direct-prereq" || e.kind === "direct-unlock";
      ctx.save();
      ctx.strokeStyle = isPrereq ? prereqColor : unlockColor;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = isDirect ? 2.5 : 1.65;
      ctx.globalAlpha = isDirect ? 0.96 : 0.62;

      ctx.beginPath();
      traceBezier(ctx, e.sx, e.sy, e.tx, e.ty);
      ctx.stroke();

      drawArrowhead(ctx, e.tx, e.ty, isDirect ? 6.5 : 5);
      ctx.restore();
    }

    ctx.restore();
  }

  function traceBezier(c, sx, sy, tx, ty) {
    const dy = Math.abs(sy - ty);
    const cp = Math.max(30, Math.min(dy * 0.48, 150));
    c.moveTo(sx, sy);
    c.bezierCurveTo(sx, sy - cp, tx, ty + cp, tx, ty);
  }

  function drawArrowhead(c, tx, ty, size) {
    // Tip points upward into (tx, ty)
    c.beginPath();
    c.moveTo(tx, ty);
    c.lineTo(tx - size * 0.62, ty + size * 1.25);
    c.lineTo(tx + size * 0.62, ty + size * 1.25);
    c.closePath();
    c.fill();
  }

  // ================= SELECTION & INSPECTOR =================
  function selectNode(id, centerIfHidden = false) {
    if (!state.byId.has(id)) return;
    state.selectedId = id;
    dom.inspector.classList.remove("collapsed");
    dom.inspectorEmpty.classList.add("hidden");
    dom.inspectorBody.classList.remove("hidden");

    if (state.focusSubgraph) {
      applyFiltersAndLayout(true);
    } else {
      updateHighlightClasses();
      scheduleDraw();
      if (centerIfHidden || !state.visibleIds.has(id)) {
        if (!state.visibleIds.has(id)) {
          resetAllFilters(false);
        }
        scrollToNode(id);
      }
    }
    renderInspector();
    // Keep canvas aligned after inspector opens/resizes viewport
    setTimeout(resizeCanvas, 200);
  }

  function clearSelection() {
    state.selectedId = null;
    if (state.focusSubgraph) {
      state.focusSubgraph = false;
      applyFiltersAndLayout(false);
    } else {
      updateHighlightClasses();
      scheduleDraw();
    }
    dom.inspector.classList.add("collapsed");
    dom.inspectorEmpty.classList.remove("hidden");
    dom.inspectorBody.classList.add("hidden");
    updateFocusBanner();
    setTimeout(resizeCanvas, 200);
  }

  function toggleFocusSubgraph() {
    if (!state.selectedId) return;
    state.focusSubgraph = !state.focusSubgraph;
    applyFiltersAndLayout(true);
    renderInspector();
  }

  function updateFocusBanner() {
    if (!state.focusSubgraph || !state.selectedId) {
      dom.focusBanner.classList.add("hidden");
      return;
    }
    const art = state.byId.get(state.selectedId);
    const info = getChainInfo(state.selectedId);
    dom.focusBanner.classList.remove("hidden");
    dom.focusTitle.textContent = art.title;
    let chainMins = art.estMinutes || 20;
    for (const pid of info.transPrereqs) chainMins += state.byId.get(pid)?.estMinutes || 20;
    for (const uid of info.transUnlocks) chainMins += state.byId.get(uid)?.estMinutes || 20;
    dom.focusCounts.textContent = `(${info.transPrereqs.size} prerequisites · ${info.transUnlocks.size} unlocks · ${formatDuration(chainMins)})`;
  }

  function renderInspector() {
    const a = state.byId.get(state.selectedId);
    if (!a) return;
    const catInfo = state.categoryMap.get(a.category) || { color: "#94a3b8" };
    const st = getStatus(a.id);

    dom.insCategory.textContent = a.category;
    dom.insCategory.style.color = catInfo.color;
    dom.insCategory.style.borderColor = catInfo.color;
    dom.insLayer.textContent = `Layer ${a.layer}`;
    dom.insCoreBadge.classList.toggle("hidden", !a.core);
    const estMins = a.estMinutes || 20;
    if (dom.insTime) dom.insTime.textContent = `~${estMins}m study`;
    dom.insComplexity.textContent = a.complexity;

    dom.insTitle.textContent = a.title;
    dom.insSubcat.textContent = `${a.subcategory} · ~${estMins} min study`;
    dom.insExtLink.href = a.url;
    dom.insExtLink.textContent = `Open on ${a.sourceLabel || "cp-algorithms"} ↗`;

    dom.insFocusBtn.classList.toggle("active", state.focusSubgraph);
    dom.insFocusBtn.textContent = state.focusSubgraph ? "Exit Focus" : "Focus Subgraph";

    dom.insSegBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.setStatus === st);
    });

    dom.insInvariant.textContent = a.invariant;
    dom.insCpp.textContent = a.cppNotes;

    renderInspectorDeps();
  }

  function renderInspectorDeps() {
    const a = state.byId.get(state.selectedId);
    if (!a) return;
    const prereqs = state.directPrereqs.get(a.id) || [];
    const unlocks = state.directUnlocks.get(a.id) || [];

    dom.insPrereqCount.textContent = prereqs.length;
    dom.insUnlockCount.textContent = unlocks.length;

    renderDepChips(dom.insPrereqs, prereqs, "Foundational primitive (no prerequisites)");
    renderDepChips(dom.insUnlocks, unlocks, "Terminal synthesis topic");
  }

  function renderDepChips(container, ids, emptyText) {
    container.innerHTML = "";
    if (ids.length === 0) {
      const span = document.createElement("span");
      span.className = "dep-empty";
      span.textContent = emptyText;
      container.appendChild(span);
      return;
    }
    for (const id of ids) {
      const target = state.byId.get(id);
      if (!target) continue;
      const st = getStatus(id);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dep-chip";
      btn.innerHTML = `<i class="status-dot ${st}"></i><span>${escapeHtml(target.title)}</span>`;
      btn.addEventListener("click", () => {
        selectNode(id, true);
        scrollToNode(id);
      });
      container.appendChild(btn);
    }
  }

  // ================= VIEWPORT NAVIGATION (ZOOM, PAN, JUMP) =================
  function setZoom(nextZoom, anchorClientX = null, anchorClientY = null) {
    const clamped = Math.max(0.38, Math.min(1.3, Number(nextZoom.toFixed(2))));
    if (clamped === state.zoom) return;

    const rect = dom.viewport.getBoundingClientRect();
    const ax = anchorClientX !== null ? anchorClientX - rect.left : rect.width / 2;
    const ay = anchorClientY !== null ? anchorClientY - rect.top : rect.height / 2;

    const worldX = (dom.viewport.scrollLeft + ax) / state.zoom;
    const worldY = (dom.viewport.scrollTop + ay) / state.zoom;

    state.zoom = clamped;
    applyWorldDimensions();

    dom.viewport.scrollLeft = Math.max(0, worldX * state.zoom - ax);
    dom.viewport.scrollTop = Math.max(0, worldY * state.zoom - ay);
    scheduleDraw();
  }

  function fitGraphToViewport() {
    const vw = dom.viewport.clientWidth;
    const vh = dom.viewport.clientHeight;
    if (vw <= 0 || vh <= 0) return;
    const zx = (vw - 28) / state.worldWidth;
    const zy = (vh - 28) / state.worldHeight;
    const target = Math.max(0.38, Math.min(1.05, Math.min(zx, zy)));
    state.zoom = Number(target.toFixed(2));
    applyWorldDimensions();
    dom.viewport.scrollLeft = Math.max(0, (state.worldWidth * state.zoom - vw) / 2);
    dom.viewport.scrollTop = Math.max(0, (state.worldHeight * state.zoom - vh) / 2);
    scheduleDraw();
  }

  function scrollToLayer(layerId, smooth = true) {
    const b = state.layerBounds.get(layerId);
    if (!b || !b.hasNodes) {
      showToast(`No visible nodes in Layer ${layerId}`);
      return;
    }
    const vw = dom.viewport.clientWidth;
    const vh = dom.viewport.clientHeight;
    const targetLeft = Math.max(0, (state.worldWidth * state.zoom - vw) / 2);
    const bandMidY = ((b.top + b.bottom) / 2) * state.zoom;
    const targetTop = Math.max(0, bandMidY - vh / 2);
    dom.viewport.scrollTo({
      left: targetLeft,
      top: targetTop,
      behavior: smooth ? "smooth" : "auto",
    });
  }

  function scrollToNode(id) {
    const pos = state.positions.get(id);
    if (!pos) return;
    const vw = dom.viewport.clientWidth;
    const vh = dom.viewport.clientHeight;
    const cx = (pos.x + CARD_W / 2) * state.zoom;
    const cy = (pos.y + CARD_H / 2) * state.zoom;
    dom.viewport.scrollTo({
      left: Math.max(0, cx - vw / 2),
      top: Math.max(0, cy - vh / 2),
      behavior: "smooth",
    });
  }

  function resetAllFilters(relayout = true) {
    state.showFoundations = true;
    state.coreOnly = false;
    state.activeCategory = "all";
    state.activeStatus = "all";
    state.searchQuery = "";
    state.focusSubgraph = false;
    dom.searchInput.value = "";
    updateProgressSummary();
    updateAllCardStates();
    if (relayout) applyFiltersAndLayout(false);
  }

  // ================= EXPORT / IMPORT JSON =================
  function exportProgressJSON() {
    const payload = {
      version: 1,
      source: "cp-algorithms-dependency-graph",
      exportedAt: new Date().toISOString(),
      progress: state.progress,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const day = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `cp-algorithms-progress-${day}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${Object.keys(state.progress).length} progress entries`);
  }

  function handleImportJSON(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || "{}"));
        const rawMap = data && typeof data.progress === "object" ? data.progress : data;
        if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) {
          throw new Error("Invalid JSON structure");
        }
        const next = {};
        let importedCount = 0;
        let ignoredCount = 0;
        for (const [id, status] of Object.entries(rawMap)) {
          if (!state.byId.has(id)) {
            ignoredCount++;
            continue;
          }
          if (status === "read" || status === "typed") {
            next[id] = status;
            importedCount++;
          } else if (status === "unread") {
            importedCount++;
          }
        }
        state.progress = next;
        saveProgress();
        updateProgressSummary();
        updateAllCardStates();
        if (state.selectedId) renderInspector();
        if (state.activeStatus !== "all") applyFiltersAndLayout(false);
        showToast(
          ignoredCount > 0
            ? `Imported ${importedCount} entries (${ignoredCount} unknown IDs skipped)`
            : `Imported ${importedCount} progress entries`
        );
      } catch (err) {
        showToast(`Import failed: ${err.message}`);
      } finally {
        dom.importInput.value = "";
      }
    };
    reader.readAsText(file);
  }

  // ================= EVENTS =================
  function bindEvents() {
    let lastLayoutColsKey = "";
    let resizeTimer = null;
    const handleResize = () => {
      resizeCanvas();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const vw = dom.viewport.clientWidth || window.innerWidth;
        const bucket = Math.floor(vw / 180);
        const key = `${bucket}`;
        if (key !== lastLayoutColsKey) {
          lastLayoutColsKey = key;
          applyFiltersAndLayout(false);
        }
      }, 120);
    };
    window.addEventListener("resize", handleResize);
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(resizeCanvas).observe(dom.viewport);
    }

    dom.viewport.addEventListener("scroll", scheduleDraw, { passive: true });

    // Click empty background to clear selection
    let panActive = false;
    let panMoved = false;
    let panStartX = 0;
    let panStartY = 0;
    let scrollStartX = 0;
    let scrollStartY = 0;

    dom.viewport.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      if (e.target.closest(".node-card") && e.button === 0) return;
      panActive = true;
      panMoved = false;
      panStartX = e.clientX;
      panStartY = e.clientY;
      scrollStartX = dom.viewport.scrollLeft;
      scrollStartY = dom.viewport.scrollTop;
      dom.viewport.classList.add("panning");
    });

    window.addEventListener("pointermove", (e) => {
      if (!panActive) return;
      const dx = e.clientX - panStartX;
      const dy = e.clientY - panStartY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) panMoved = true;
      dom.viewport.scrollLeft = scrollStartX - dx;
      dom.viewport.scrollTop = scrollStartY - dy;
    });

    window.addEventListener("pointerup", () => {
      if (!panActive) return;
      panActive = false;
      dom.viewport.classList.remove("panning");
    });

    dom.viewport.addEventListener("click", (e) => {
      if (panMoved) {
        panMoved = false;
        return;
      }
      if (!e.target.closest(".node-card") && state.selectedId) {
        clearSelection();
      }
    });

    // Ctrl+Wheel / trackpad pinch zoom
    dom.viewport.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.09 : 0.91;
          setZoom(state.zoom * factor, e.clientX, e.clientY);
        }
      },
      { passive: false }
    );

    // Search
    dom.searchInput.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      applyFiltersAndLayout(false);
    });
    dom.clearSearchBtn.addEventListener("click", () => {
      state.searchQuery = "";
      dom.searchInput.value = "";
      applyFiltersAndLayout(false);
      dom.searchInput.focus();
    });

    // Layer -1 Foundations toggle
    dom.foundationsBtn.addEventListener("click", () => {
      state.showFoundations = !state.showFoundations;
      if (!state.showFoundations && state.activeCategory === "Foundations") {
        state.activeCategory = "all";
      }
      updateProgressSummary();
      updateAllCardStates();
      updateFilterUI();
      applyFiltersAndLayout(false);
    });

    // Core syllabus toggle
    dom.coreOnlyBtn.addEventListener("click", () => {
      state.coreOnly = !state.coreOnly;
      updateFilterUI();
      applyFiltersAndLayout(true);
      if (state.coreOnly) {
        requestAnimationFrame(() => scrollToLayer(0, false));
      }
    });

    // Status pills
    dom.statusPills.forEach((pill) => {
      pill.addEventListener("click", () => {
        state.activeStatus = pill.dataset.status;
        updateFilterUI();
        applyFiltersAndLayout(false);
      });
    });

    dom.resetFiltersBtn.addEventListener("click", () => resetAllFilters(true));
    dom.emptyResetBtn.addEventListener("click", () => resetAllFilters(true));

    // Focus & Inspector
    dom.insCloseBtn.addEventListener("click", clearSelection);
    dom.insFocusBtn.addEventListener("click", toggleFocusSubgraph);
    dom.exitFocusBtn.addEventListener("click", () => {
      state.focusSubgraph = false;
      applyFiltersAndLayout(false);
      if (state.selectedId) {
        renderInspector();
        scrollToNode(state.selectedId);
      }
    });

    dom.insSegBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.selectedId) {
          setStatus(state.selectedId, btn.dataset.setStatus);
        }
      });
    });

    // HUD buttons
    dom.zoomInBtn.addEventListener("click", () => setZoom(state.zoom + 0.12));
    dom.zoomOutBtn.addEventListener("click", () => setZoom(state.zoom - 0.12));
    dom.zoomFitBtn.addEventListener("click", fitGraphToViewport);
    dom.jumpBtns.forEach((btn) => {
      btn.addEventListener("click", () => scrollToLayer(Number(btn.dataset.jumpLayer)));
    });

    // Export / Import / Theme
    dom.exportBtn.addEventListener("click", exportProgressJSON);
    dom.importInput.addEventListener("change", (e) => handleImportJSON(e.target.files[0]));
    dom.themeBtn.addEventListener("click", toggleTheme);

    // Keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      const inInput =
        document.activeElement &&
        (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "TEXTAREA");

      if (e.key === "/" && !inInput) {
        e.preventDefault();
        dom.searchInput.focus();
        dom.searchInput.select();
        return;
      }

      if (e.key === "Escape") {
        if (inInput) {
          dom.searchInput.blur();
          return;
        }
        if (state.focusSubgraph) {
          state.focusSubgraph = false;
          applyFiltersAndLayout(false);
          if (state.selectedId) renderInspector();
        } else if (state.selectedId) {
          clearSelection();
        }
        return;
      }

      if (inInput || !state.selectedId) return;

      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFocusSubgraph();
      } else if (e.key === "1") {
        setStatus(state.selectedId, "unread");
      } else if (e.key === "2") {
        setStatus(state.selectedId, "read");
      } else if (e.key === "3") {
        setStatus(state.selectedId, "typed");
      }
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ================= BOOTSTRAP =================
  async function init() {
    if (window.innerWidth <= 540) state.zoom = 1.0;
    loadStoredTheme();
    bindEvents();

    try {
      const res = await fetch("./algorithms.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      state.meta = data.meta;
      state.categories = data.categories;
      state.layers = data.layers;
      state.articles = data.articles;

      data.categories.forEach((c, idx) => {
        state.categoryMap.set(c.name, c);
        state.categoryOrder.set(c.name, idx);
      });
      data.layers.forEach((l) => state.layerMap.set(l.id, l));

      for (const a of state.articles) {
        state.byId.set(a.id, a);
        state.directPrereqs.set(a.id, [...(a.deps || [])]);
        state.directUnlocks.set(a.id, []);
      }

      for (const a of state.articles) {
        for (const dep of a.deps || []) {
          if (state.directUnlocks.has(dep)) {
            state.directUnlocks.get(dep).push(a.id);
            state.edges.push({ from: dep, to: a.id });
          }
        }
      }

      dom.totalCountLabel.textContent = state.articles.length;

      loadProgress();
      buildCategoryChips();
      buildWorldElements();
      updateProgressSummary();
      updateAllCardStates();
      applyFiltersAndLayout(false);
      resizeCanvas();

      // Start centered at Layer -1 (or Layer 0) at the bottom of the graph
      requestAnimationFrame(() => {
        scrollToLayer(-1, false);
        drawCanvas();
      });
    } catch (err) {
      dom.loadError.classList.remove("hidden");
      dom.loadError.innerHTML = `
        <h2>Could not load <code>algorithms.json</code></h2>
        <p>If you opened <code>index.html</code> directly via <code>file://</code>, browser security blocks <code>fetch()</code>.</p>
        <p>Run a local static server inside this directory: <code>python -m http.server 8000</code> and open <code>http://localhost:8000</code>.</p>
      `;
      console.error("Failed to load algorithms.json:", err);
    }
  }

  init();
})();
