(() => {
  "use strict";

  const STORAGE_KEY = "christmas_scoreboard_v1";
  const DEFAULT_PRESETS = [1, 5, 10, -1, -5, -10];
  const MAX_HISTORY = 30;
  const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const state = {
    players: [],
    presets: [...DEFAULT_PRESETS],
    selectedId: null,
    snowEnabled: !REDUCED_MOTION,
    history: [],
    lastActivity: null,
  };

  // ---------------------------------------------------------------------------
  // DOM Elements
  // ---------------------------------------------------------------------------
  const el = {
    snowCanvas: document.getElementById("snow-canvas"),
    toggleSnowBtn: document.getElementById("toggle-snow-btn"),
    snowBtnLabel: document.getElementById("snow-btn-label"),
    resetScoresBtn: document.getElementById("reset-scores-btn"),
    clearAllBtn: document.getElementById("clear-all-btn"),

    addForm: document.getElementById("add-player-form"),
    nameInput: document.getElementById("player-name-input"),
    addFeedback: document.getElementById("add-feedback"),

    targetBox: document.getElementById("target-box"),
    targetName: document.getElementById("target-name"),
    targetScoreWrap: document.getElementById("target-score-wrap"),
    targetScore: document.getElementById("target-score"),

    presetGrid: document.getElementById("preset-grid"),
    customForm: document.getElementById("custom-score-form"),
    customInput: document.getElementById("custom-score-input"),
    customBtn: document.getElementById("custom-score-btn"),

    togglePresetEditorBtn: document.getElementById("toggle-preset-editor-btn"),
    presetEditor: document.getElementById("preset-editor"),
    presetEditorGrid: document.getElementById("preset-editor-grid"),
    resetPresetsBtn: document.getElementById("reset-presets-btn"),
    savePresetsBtn: document.getElementById("save-presets-btn"),

    activityText: document.getElementById("activity-text"),
    undoBtn: document.getElementById("undo-btn"),

    playerCountChip: document.getElementById("player-count-chip"),
    emptyState: document.getElementById("empty-state"),
    rankingList: document.getElementById("ranking-list"),

    confirmDialog: document.getElementById("confirm-dialog"),
    dialogTitle: document.getElementById("dialog-title"),
    dialogDesc: document.getElementById("dialog-desc"),
    dialogCancelBtn: document.getElementById("dialog-cancel-btn"),
    dialogConfirmBtn: document.getElementById("dialog-confirm-btn"),
  };

  let feedbackTimer = null;
  let pendingDialogAction = null;

  // ---------------------------------------------------------------------------
  // Utilities & Storage
  // ---------------------------------------------------------------------------
  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `p_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function formatDelta(delta) {
    return delta > 0 ? `+${delta}` : `${delta}`;
  }

  function formatScore(score) {
    return Number(score).toLocaleString("ko-KR");
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function saveState() {
    try {
      const payload = {
        players: state.players,
        presets: state.presets,
        selectedId: state.selectedId,
        snowEnabled: state.snowEnabled,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors (e.g., private browsing quota)
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);

      if (Array.isArray(parsed.players)) {
        state.players = parsed.players
          .filter((p) => p && typeof p.name === "string" && p.name.trim() !== "")
          .map((p) => ({
            id: typeof p.id === "string" ? p.id : generateId(),
            name: p.name.trim(),
            score: Number.isFinite(Number(p.score)) ? Math.trunc(Number(p.score)) : 0,
          }));
      }

      if (
        Array.isArray(parsed.presets) &&
        parsed.presets.length === 6 &&
        parsed.presets.every((v) => Number.isInteger(v) && v !== 0)
      ) {
        state.presets = [...parsed.presets];
      }

      if (
        typeof parsed.selectedId === "string" &&
        state.players.some((p) => p.id === parsed.selectedId)
      ) {
        state.selectedId = parsed.selectedId;
      } else if (state.players.length > 0) {
        state.selectedId = getSortedPlayers()[0].id;
      }

      if (typeof parsed.snowEnabled === "boolean" && !REDUCED_MOTION) {
        state.snowEnabled = parsed.snowEnabled;
      }
    } catch {
      // Ignore malformed storage data
    }
  }

  function pushHistory() {
    state.history.push({
      players: state.players.map((p) => ({ ...p })),
      selectedId: state.selectedId,
      lastActivity: state.lastActivity,
    });
    if (state.history.length > MAX_HISTORY) {
      state.history.shift();
    }
  }

  function setFeedback(message, isSuccess = false) {
    el.addFeedback.textContent = message;
    el.addFeedback.classList.toggle("is-success", isSuccess);
    clearTimeout(feedbackTimer);
    if (message) {
      feedbackTimer = setTimeout(() => {
        el.addFeedback.textContent = "";
        el.addFeedback.classList.remove("is-success");
      }, 2600);
    }
  }

  // ---------------------------------------------------------------------------
  // Sorting & Ranking Logic
  // ---------------------------------------------------------------------------
  function getSortedPlayers() {
    return [...state.players].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.name.localeCompare(b.name, "ko", { numeric: true, sensitivity: "base" });
    });
  }

  function getRankedPlayers() {
    const sorted = getSortedPlayers();
    const scoreCounts = new Map();
    for (const p of sorted) {
      scoreCounts.set(p.score, (scoreCounts.get(p.score) || 0) + 1);
    }

    let currentRank = 1;
    return sorted.map((player, idx) => {
      if (idx > 0 && player.score !== sorted[idx - 1].score) {
        currentRank = idx + 1;
      }
      return {
        ...player,
        rank: currentRank,
        isTied: scoreCounts.get(player.score) > 1,
      };
    });
  }

  function getSelectedPlayer() {
    if (!state.selectedId) return null;
    return state.players.find((p) => p.id === state.selectedId) || null;
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  function renderHeaderControls() {
    const hasPlayers = state.players.length > 0;
    const hasAnyScore = state.players.some((p) => p.score !== 0);

    el.resetScoresBtn.disabled = !hasPlayers || !hasAnyScore;
    el.clearAllBtn.disabled = !hasPlayers;

    el.toggleSnowBtn.classList.toggle("is-active", state.snowEnabled);
    el.toggleSnowBtn.setAttribute("aria-pressed", String(state.snowEnabled));
    el.snowBtnLabel.textContent = state.snowEnabled ? "눈 효과 켜짐" : "눈 효과 꺼짐";
    el.snowCanvas.classList.toggle("is-hidden", !state.snowEnabled);
  }

  function renderPresetButtons() {
    const hasTarget = Boolean(getSelectedPlayer());
    el.presetGrid.innerHTML = "";

    state.presets.forEach((value, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = `preset-btn-${idx}`;
      btn.className = `preset-btn ${value > 0 ? "is-positive" : "is-negative"}`;
      btn.textContent = formatDelta(value);
      btn.dataset.delta = String(value);
      btn.disabled = !hasTarget;
      btn.setAttribute("aria-label", `${formatDelta(value)}점 부여`);
      el.presetGrid.appendChild(btn);
    });
  }

  function renderPresetEditorInputs() {
    el.presetEditorGrid.innerHTML = "";
    state.presets.forEach((value, idx) => {
      const input = document.createElement("input");
      input.type = "number";
      input.step = "1";
      input.className = "text-input";
      input.value = String(value);
      input.dataset.presetIndex = String(idx);
      input.setAttribute("aria-label", `프리셋 ${idx + 1} 값`);
      el.presetEditorGrid.appendChild(input);
    });
  }

  function renderTargetPanel() {
    const selected = getSelectedPlayer();
    const hasTarget = Boolean(selected);

    el.targetBox.classList.toggle("has-target", hasTarget);

    if (hasTarget) {
      el.targetName.className = "target-name";
      el.targetName.textContent = selected.name;
      el.targetScore.textContent = formatScore(selected.score);
      el.targetScoreWrap.hidden = false;
    } else {
      el.targetName.className = "target-empty";
      el.targetName.textContent =
        state.players.length > 0
          ? "랭킹에서 참가자를 선택하세요"
          : "참가자를 먼저 등록하세요";
      el.targetScoreWrap.hidden = true;
    }

    el.customInput.disabled = !hasTarget;
    el.customBtn.disabled = !hasTarget;
    renderPresetButtons();
  }

  function renderActivityBar() {
    if (!state.lastActivity) {
      el.activityText.textContent = "최근 기록이 없습니다.";
    } else {
      el.activityText.innerHTML = state.lastActivity;
    }
    el.undoBtn.disabled = state.history.length === 0;
  }

  function renderRankingList(options = {}) {
    const { animateFlip = false, changedPlayerId = null, delta = 0 } = options;
    const ranked = getRankedPlayers();

    el.playerCountChip.textContent = `참가자 ${ranked.length}명`;
    el.emptyState.hidden = ranked.length > 0;
    el.rankingList.hidden = ranked.length === 0;

    // FLIP Step 1: Capture previous row positions
    const prevTops = new Map();
    if (animateFlip && !REDUCED_MOTION) {
      el.rankingList.querySelectorAll(".ranking-row").forEach((row) => {
        prevTops.set(row.dataset.id, row.getBoundingClientRect().top);
      });
    }

    const fragment = document.createDocumentFragment();

    ranked.forEach((player) => {
      const li = document.createElement("li");
      li.className = "ranking-row";
      li.dataset.id = player.id;

      if (player.rank === 1) li.classList.add("is-rank-1");
      if (player.id === state.selectedId) li.classList.add("is-selected");

      const medalClass =
        player.rank === 1
          ? "medal-1"
          : player.rank === 2
          ? "medal-2"
          : player.rank === 3
          ? "medal-3"
          : "";

      const starSvg =
        player.rank === 1
          ? `<svg class="rank-star" viewBox="0 0 24 24" fill="#f5d896" aria-hidden="true"><path d="M12 2l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 16.2l-5.6 3.1 1.2-6.3L3 8.6l6.3-.8L12 2z"/></svg>`
          : "";

      const tieBadge = player.isTied ? `<span class="tie-tag">공동</span>` : "";
      const selectedBadge =
        player.id === state.selectedId
          ? `<span class="selected-tag">● 선택됨</span>`
          : "";

      li.innerHTML = `
        <button
          type="button"
          class="row-select-btn"
          data-select-id="${escapeHtml(player.id)}"
          aria-pressed="${String(player.id === state.selectedId)}"
          aria-label="${player.rank}위 ${escapeHtml(player.name)}, ${player.score}점. 클릭하여 선택"
        >
          <span class="rank-badge ${medalClass}">
            ${player.rank}
            ${starSvg}
          </span>
          <span class="player-info">
            <span class="player-name-row">
              <span class="player-name">${escapeHtml(player.name)}</span>
              ${tieBadge}
              ${selectedBadge}
            </span>
          </span>
          <span class="player-score-box">
            <span class="player-score">${formatScore(player.score)}</span>
            <span class="player-score-unit">점</span>
          </span>
        </button>
        <button type="button" class="row-delete-btn" data-delete-id="${escapeHtml(player.id)}" aria-label="${escapeHtml(player.name)} 삭제" title="참가자 삭제">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      `;

      fragment.appendChild(li);
    });

    el.rankingList.innerHTML = "";
    el.rankingList.appendChild(fragment);

    // FLIP Step 2 & 3: Invert and Play smooth rank transitions
    if (animateFlip && !REDUCED_MOTION && prevTops.size > 0) {
      el.rankingList.querySelectorAll(".ranking-row").forEach((row) => {
        const oldTop = prevTops.get(row.dataset.id);
        if (oldTop === undefined) return;
        const newTop = row.getBoundingClientRect().top;
        const dy = oldTop - newTop;
        if (Math.abs(dy) < 1) return;

        row.style.transition = "none";
        row.style.transform = `translateY(${dy}px)`;
        // Force reflow
        row.offsetHeight;
        row.style.transition =
          "transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.18s ease, border-color 0.18s ease";
        row.style.transform = "translateY(0)";

        const cleanup = () => {
          row.style.transition = "";
          row.style.transform = "";
          row.removeEventListener("transitionend", cleanup);
        };
        row.addEventListener("transitionend", cleanup);
      });
    }

    // Score bump & floating delta burst on changed player
    if (changedPlayerId && delta !== 0) {
      const targetRow = el.rankingList.querySelector(
        `.ranking-row[data-id="${CSS.escape(changedPlayerId)}"]`
      );
      if (targetRow) {
        const scoreEl = targetRow.querySelector(".player-score");
        const scoreBox = targetRow.querySelector(".player-score-box");
        if (scoreEl) {
          scoreEl.classList.add("is-bumped");
          setTimeout(() => scoreEl.classList.remove("is-bumped"), 260);
        }
        if (scoreBox && !REDUCED_MOTION) {
          const floatEl = document.createElement("span");
          floatEl.className = `score-float ${delta > 0 ? "is-pos" : "is-neg"}`;
          floatEl.textContent = formatDelta(delta);
          scoreBox.appendChild(floatEl);
          floatEl.addEventListener("animationend", () => floatEl.remove(), {
            once: true,
          });
        }
      }
    }
  }

  function renderAll(options = {}) {
    renderHeaderControls();
    renderTargetPanel();
    renderRankingList(options);
    renderActivityBar();
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------
  function addPlayer(rawName) {
    const name = rawName.trim();
    if (!name) {
      setFeedback("참가자 이름을 입력해 주세요.");
      el.nameInput.focus();
      return;
    }

    const exists = state.players.some(
      (p) => p.name.toLowerCase() === name.toLowerCase()
    );
    if (exists) {
      setFeedback(`"${name}" 참가자는 이미 등록되어 있습니다.`);
      el.nameInput.select();
      return;
    }

    pushHistory();

    const newPlayer = {
      id: generateId(),
      name,
      score: 0,
    };
    state.players.push(newPlayer);
    state.selectedId = newPlayer.id;
    state.lastActivity = `<strong>${escapeHtml(name)}</strong> 등록 (0점 시작)`;

    saveState();
    renderAll({ animateFlip: true });

    el.nameInput.value = "";
    el.nameInput.focus();
    setFeedback(`"${name}" 등록 완료`, true);
  }

  function selectPlayer(id) {
    if (!state.players.some((p) => p.id === id)) return;
    state.selectedId = id;
    saveState();
    renderTargetPanel();
    renderRankingList();
  }

  function applyScore(delta) {
    const player = getSelectedPlayer();
    if (!player) return;
    if (!Number.isInteger(delta) || delta === 0) return;

    pushHistory();

    player.score += delta;
    const cls = delta > 0 ? "activity-delta-pos" : "activity-delta-neg";
    state.lastActivity = `<strong>${escapeHtml(player.name)}</strong> <span class="${cls}">${formatDelta(delta)}점</span> (총 ${formatScore(player.score)}점)`;

    saveState();
    renderAll({
      animateFlip: true,
      changedPlayerId: player.id,
      delta,
    });
  }

  function deletePlayer(id) {
    const idx = state.players.findIndex((p) => p.id === id);
    if (idx === -1) return;

    pushHistory();

    const [removed] = state.players.splice(idx, 1);
    if (state.selectedId === id) {
      const sorted = getSortedPlayers();
      state.selectedId = sorted.length > 0 ? sorted[0].id : null;
    }
    state.lastActivity = `<strong>${escapeHtml(removed.name)}</strong> 삭제됨`;

    saveState();
    renderAll({ animateFlip: true });
  }

  function resetAllScores() {
    if (state.players.length === 0) return;

    pushHistory();
    state.players.forEach((p) => {
      p.score = 0;
    });
    state.lastActivity = "모든 참가자 점수를 <strong>0점</strong>으로 초기화함";

    saveState();
    renderAll({ animateFlip: true });
  }

  function clearAllPlayers() {
    if (state.players.length === 0) return;

    pushHistory();
    state.players = [];
    state.selectedId = null;
    state.lastActivity = "전체 참가자 목록을 삭제함";

    saveState();
    renderAll();
  }

  function undoLastAction() {
    if (state.history.length === 0) return;

    const prev = state.history.pop();
    state.players = prev.players;
    state.selectedId = prev.selectedId;
    state.lastActivity = prev.lastActivity || "이전 상태로 되돌렸습니다.";

    saveState();
    renderAll({ animateFlip: true });
  }

  // ---------------------------------------------------------------------------
  // Confirmation Dialog
  // ---------------------------------------------------------------------------
  function openConfirmDialog({ title, description, confirmLabel, onConfirm }) {
    el.dialogTitle.textContent = title;
    el.dialogDesc.textContent = description;
    el.dialogConfirmBtn.textContent = confirmLabel;
    pendingDialogAction = onConfirm;

    if (typeof el.confirmDialog.showModal === "function") {
      el.confirmDialog.showModal();
    } else if (window.confirm(`${title}\n\n${description}`)) {
      onConfirm();
    }
  }

  // ---------------------------------------------------------------------------
  // Event Listeners
  // ---------------------------------------------------------------------------
  el.addForm.addEventListener("submit", (e) => {
    e.preventDefault();
    addPlayer(el.nameInput.value);
  });

  el.presetGrid.addEventListener("click", (e) => {
    const btn = e.target.closest(".preset-btn");
    if (!btn || btn.disabled) return;
    const delta = Number(btn.dataset.delta);
    applyScore(delta);
  });

  el.customForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = el.customInput.value.trim();
    if (!raw) return;
    const value = Number(raw);
    if (!Number.isInteger(value) || value === 0) {
      el.customInput.focus();
      el.customInput.select();
      return;
    }
    applyScore(value);
    el.customInput.value = "";
    el.customInput.focus();
  });

  el.rankingList.addEventListener("click", (e) => {
    const deleteBtn = e.target.closest("[data-delete-id]");
    if (deleteBtn) {
      deletePlayer(deleteBtn.dataset.deleteId);
      return;
    }

    const selectBtn = e.target.closest("[data-select-id]");
    if (selectBtn) {
      selectPlayer(selectBtn.dataset.selectId);
    }
  });

  el.togglePresetEditorBtn.addEventListener("click", () => {
    const isOpening = el.presetEditor.hidden;
    el.presetEditor.hidden = !isOpening;
    el.togglePresetEditorBtn.setAttribute("aria-expanded", String(isOpening));
    el.togglePresetEditorBtn.classList.toggle("is-active", isOpening);
    if (isOpening) {
      renderPresetEditorInputs();
    }
  });

  el.savePresetsBtn.addEventListener("click", () => {
    const inputs = [...el.presetEditorGrid.querySelectorAll("input")];
    const nextPresets = inputs.map((input) => Number(input.value.trim()));
    if (
      nextPresets.length !== 6 ||
      nextPresets.some((v) => !Number.isInteger(v) || v === 0)
    ) {
      setFeedback("프리셋은 0이 아닌 정수로 6개 모두 입력해 주세요.");
      return;
    }

    state.presets = nextPresets;
    saveState();
    renderPresetButtons();
    el.presetEditor.hidden = true;
    el.togglePresetEditorBtn.setAttribute("aria-expanded", "false");
    el.togglePresetEditorBtn.classList.remove("is-active");
    setFeedback("프리셋이 저장되었습니다.", true);
  });

  el.resetPresetsBtn.addEventListener("click", () => {
    state.presets = [...DEFAULT_PRESETS];
    saveState();
    renderPresetEditorInputs();
    renderPresetButtons();
    setFeedback("프리셋을 기본값으로 복원했습니다.", true);
  });

  el.undoBtn.addEventListener("click", undoLastAction);

  el.resetScoresBtn.addEventListener("click", () => {
    openConfirmDialog({
      title: "모든 점수를 초기화할까요?",
      description:
        "참가자 목록은 유지되고 모든 참가자의 점수만 0점으로 돌아갑니다.",
      confirmLabel: "0점으로 초기화",
      onConfirm: resetAllScores,
    });
  });

  el.clearAllBtn.addEventListener("click", () => {
    openConfirmDialog({
      title: "참가자 목록을 모두 삭제할까요?",
      description:
        "저장된 모든 참가자와 점수가 삭제됩니다. (직후 되돌리기로 복구 가능)",
      confirmLabel: "전체 삭제",
      onConfirm: clearAllPlayers,
    });
  });

  el.dialogCancelBtn.addEventListener("click", () => {
    pendingDialogAction = null;
    el.confirmDialog.close();
  });

  el.dialogConfirmBtn.addEventListener("click", () => {
    const action = pendingDialogAction;
    pendingDialogAction = null;
    el.confirmDialog.close();
    if (typeof action === "function") action();
  });

  el.confirmDialog.addEventListener("click", (e) => {
    if (e.target === el.confirmDialog) {
      pendingDialogAction = null;
      el.confirmDialog.close();
    }
  });

  // ---------------------------------------------------------------------------
  // Gentle Snowfall Canvas
  // ---------------------------------------------------------------------------
  const snow = (() => {
    const canvas = el.snowCanvas;
    const ctx = canvas.getContext("2d");
    let flakes = [];
    let rafId = null;
    let width = 0;
    let height = 0;

    function createFlakes() {
      const count = Math.min(54, Math.max(24, Math.floor(width / 28)));
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 1.1 + Math.random() * 2.4,
        speedY: 0.35 + Math.random() * 0.7,
        drift: (Math.random() - 0.5) * 0.35,
        phase: Math.random() * Math.PI * 2,
        opacity: 0.2 + Math.random() * 0.45,
      }));
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      createFlakes();
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.y += f.speedY;
        f.phase += 0.012;
        f.x += f.drift + Math.sin(f.phase) * 0.25;

        if (f.y > height + 6) {
          f.y = -6;
          f.x = Math.random() * width;
        }
        if (f.x < -6) f.x = width + 6;
        if (f.x > width + 6) f.x = -6;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 250, 240, ${f.opacity})`;
        ctx.fill();
      }
      rafId = requestAnimationFrame(draw);
    }

    function start() {
      if (rafId !== null || REDUCED_MOTION) return;
      resize();
      rafId = requestAnimationFrame(draw);
    }

    function stop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      ctx.clearRect(0, 0, width, height);
    }

    window.addEventListener("resize", () => {
      if (state.snowEnabled && !REDUCED_MOTION) resize();
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        stop();
      } else if (state.snowEnabled && !REDUCED_MOTION) {
        start();
      }
    });

    return { start, stop };
  })();

  el.toggleSnowBtn.addEventListener("click", () => {
    state.snowEnabled = !state.snowEnabled;
    saveState();
    renderHeaderControls();
    if (state.snowEnabled) {
      snow.start();
    } else {
      snow.stop();
    }
  });

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  loadState();
  renderAll();
  if (state.snowEnabled && !REDUCED_MOTION) {
    snow.start();
  }
})();
