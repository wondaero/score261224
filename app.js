(() => {
  "use strict";

  const STORAGE_KEY = "christmas_scoreboard_v1";
  const DEFAULT_PRESETS = [1, 5, 10, -1, -5, -10];
  const MAX_HISTORY = 30;
  const MAX_SCORE_DELTA = 999999;
  const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const state = {
    players: [],
    presets: [...DEFAULT_PRESETS],
    selectedIds: [],
    multiSelectMode: false,
    snowEnabled: !REDUCED_MOTION,
    stepRankEnabled: !REDUCED_MOTION,
    musicPlaying: false,
    musicVolume: 0.2,
    prevRanks: {},
    lastScoredKey: null,
    history: [],
    lastActivity: null,
  };

  // ---------------------------------------------------------------------------
  // DOM Elements
  // ---------------------------------------------------------------------------
  const el = {
    snowCanvas: document.getElementById("snow-canvas"),
    toggleMusicBtn: document.getElementById("toggle-music-btn"),
    musicBtnLabel: document.getElementById("music-btn-label"),
    musicVolumeWrap: document.getElementById("music-volume-wrap"),
    musicVolumeInput: document.getElementById("music-volume-input"),
    toggleStepRankBtn: document.getElementById("toggle-step-rank-btn"),
    stepRankBtnLabel: document.getElementById("step-rank-btn-label"),
    toggleSnowBtn: document.getElementById("toggle-snow-btn"),
    snowBtnLabel: document.getElementById("snow-btn-label"),
    resetScoresBtn: document.getElementById("reset-scores-btn"),
    clearAllBtn: document.getElementById("clear-all-btn"),

    addForm: document.getElementById("add-player-form"),
    nameInput: document.getElementById("player-name-input"),
    addFeedback: document.getElementById("add-feedback"),

    targetBox: document.getElementById("target-box"),
    targetName: document.getElementById("target-name"),
    targetChips: document.getElementById("target-chips"),
    clearSelectionBtn: document.getElementById("clear-selection-btn"),
    targetScoreWrap: document.getElementById("target-score-wrap"),
    targetScore: document.getElementById("target-score"),

    presetGrid: document.getElementById("preset-grid"),
    customForm: document.getElementById("custom-score-form"),
    customInput: document.getElementById("custom-score-input"),
    customBtn: document.getElementById("custom-score-btn"),
    scoreFeedback: document.getElementById("score-feedback"),

    togglePresetEditorBtn: document.getElementById("toggle-preset-editor-btn"),
    presetEditor: document.getElementById("preset-editor"),
    presetEditorGrid: document.getElementById("preset-editor-grid"),
    resetPresetsBtn: document.getElementById("reset-presets-btn"),
    savePresetsBtn: document.getElementById("save-presets-btn"),

    activityText: document.getElementById("activity-text"),
    undoBtn: document.getElementById("undo-btn"),

    selectAllBtn: document.getElementById("select-all-btn"),
    toggleMultiSelectBtn: document.getElementById("toggle-multi-select-btn"),
    playerCountChip: document.getElementById("player-count-chip"),
    emptyState: document.getElementById("empty-state"),
    rankingList: document.getElementById("ranking-list"),
    scoreFloatLayer: document.getElementById("score-float-layer"),

    confirmDialog: document.getElementById("confirm-dialog"),
    dialogTitle: document.getElementById("dialog-title"),
    dialogDesc: document.getElementById("dialog-desc"),
    dialogCancelBtn: document.getElementById("dialog-cancel-btn"),
    dialogConfirmBtn: document.getElementById("dialog-confirm-btn"),
  };

  let feedbackTimer = null;
  let scoreFeedbackTimer = null;
  let pendingDialogAction = null;

  // Step-by-step ranking playback state
  const rankAnim = {
    token: 0,
    timerId: null,
    settleTimerId: null,
    movingId: null,
    direction: 0,
    visualIds: null,
  };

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

  function isMultiVisualActive() {
    return state.multiSelectMode || state.selectedIds.length > 1;
  }

  function saveState() {
    try {
      const payload = {
        players: state.players,
        presets: state.presets,
        selectedIds: state.selectedIds,
        snowEnabled: state.snowEnabled,
        stepRankEnabled: state.stepRankEnabled,
        musicVolume: state.musicVolume,
        prevRanks: state.prevRanks,
        lastScoredKey: state.lastScoredKey,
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
        parsed.presets.every(
          (v) => Number.isSafeInteger(v) && v !== 0 && Math.abs(v) <= MAX_SCORE_DELTA
        )
      ) {
        state.presets = [...parsed.presets];
      }

      const validIds = new Set(state.players.map((p) => p.id));
      if (Array.isArray(parsed.selectedIds)) {
        state.selectedIds = [...new Set(parsed.selectedIds.filter((id) => validIds.has(id)))];
      } else if (typeof parsed.selectedId === "string" && validIds.has(parsed.selectedId)) {
        state.selectedIds = [parsed.selectedId];
      }

      if (state.selectedIds.length === 0 && state.players.length > 0) {
        state.selectedIds = [getSortedPlayers()[0].id];
      }

      if (typeof parsed.snowEnabled === "boolean" && !REDUCED_MOTION) {
        state.snowEnabled = parsed.snowEnabled;
      }

      if (typeof parsed.stepRankEnabled === "boolean") {
        state.stepRankEnabled = parsed.stepRankEnabled;
      }

      if (
        typeof parsed.musicVolume === "number" &&
        parsed.musicVolume >= 0.05 &&
        parsed.musicVolume <= 1
      ) {
        state.musicVolume = parsed.musicVolume;
      }

      if (parsed.prevRanks && typeof parsed.prevRanks === "object") {
        const restored = {};
        for (const [id, rank] of Object.entries(parsed.prevRanks)) {
          if (validIds.has(id) && Number.isInteger(rank) && rank >= 1) {
            restored[id] = rank;
          }
        }
        state.prevRanks = restored;
      }

      if (typeof parsed.lastScoredKey === "string") {
        state.lastScoredKey = parsed.lastScoredKey;
      } else if (typeof parsed.lastScoredId === "string" && validIds.has(parsed.lastScoredId)) {
        state.lastScoredKey = parsed.lastScoredId;
      }
    } catch {
      // Ignore malformed storage data
    }
  }

  function pushHistory() {
    state.history.push({
      players: state.players.map((p) => ({ ...p })),
      selectedIds: [...state.selectedIds],
      multiSelectMode: state.multiSelectMode,
      prevRanks: { ...state.prevRanks },
      lastScoredKey: state.lastScoredKey,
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

  function setScoreFeedback(message, isSuccess = false) {
    el.scoreFeedback.textContent = message;
    el.scoreFeedback.classList.toggle("is-success", isSuccess);
    clearTimeout(scoreFeedbackTimer);
    if (message) {
      scoreFeedbackTimer = setTimeout(() => {
        el.scoreFeedback.textContent = "";
        el.scoreFeedback.classList.remove("is-success");
      }, 2800);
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

  function getSelectedPlayers() {
    if (state.selectedIds.length === 0) return [];
    const selectedSet = new Set(state.selectedIds);
    return getSortedPlayers().filter((p) => selectedSet.has(p.id));
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  function renderHeaderControls() {
    const hasPlayers = state.players.length > 0;
    const hasAnyScore = state.players.some((p) => p.score !== 0);

    el.resetScoresBtn.disabled = !hasPlayers || !hasAnyScore;
    el.clearAllBtn.disabled = !hasPlayers;

    el.toggleMusicBtn.classList.toggle("is-active", state.musicPlaying);
    el.toggleMusicBtn.setAttribute("aria-pressed", String(state.musicPlaying));
    el.musicBtnLabel.textContent = state.musicPlaying ? "노엘 오르골 켜짐" : "노엘 오르골 꺼짐";
    el.musicVolumeWrap.hidden = !state.musicPlaying;
    el.musicVolumeInput.value = String(Math.round(state.musicVolume * 100));

    el.toggleStepRankBtn.classList.toggle("is-active", state.stepRankEnabled);
    el.toggleStepRankBtn.setAttribute("aria-pressed", String(state.stepRankEnabled));
    el.stepRankBtnLabel.textContent = state.stepRankEnabled
      ? "한 칸씩 이동 켜짐"
      : "한 칸씩 이동 꺼짐";

    el.toggleSnowBtn.classList.toggle("is-active", state.snowEnabled);
    el.toggleSnowBtn.setAttribute("aria-pressed", String(state.snowEnabled));
    el.snowBtnLabel.textContent = state.snowEnabled ? "눈 효과 켜짐" : "눈 효과 꺼짐";
    el.snowCanvas.classList.toggle("is-hidden", !state.snowEnabled);

    const multiActive = hasPlayers && isMultiVisualActive();
    el.toggleMultiSelectBtn.disabled = !hasPlayers;
    el.toggleMultiSelectBtn.classList.toggle("is-active", multiActive);
    el.toggleMultiSelectBtn.setAttribute("aria-pressed", String(multiActive));
    el.toggleMultiSelectBtn.textContent = multiActive ? "다중 선택 중" : "다중 선택";

    el.selectAllBtn.hidden = !multiActive;
    if (multiActive) {
      const allSelected = state.selectedIds.length === state.players.length;
      el.selectAllBtn.textContent = allSelected ? "전체 해제" : "전체 선택";
    }
  }

  function renderPresetButtons() {
    const hasTarget = state.selectedIds.length > 0;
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

  function syncPresetButtonsState(hasTarget) {
    const buttons = el.presetGrid.querySelectorAll(".preset-btn");
    if (buttons.length !== state.presets.length) {
      renderPresetButtons();
      return;
    }
    buttons.forEach((btn) => {
      btn.disabled = !hasTarget;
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
    const selected = getSelectedPlayers();
    const count = selected.length;
    const hasTarget = count > 0;

    el.targetBox.classList.toggle("has-target", hasTarget);

    if (count === 1) {
      const one = selected[0];
      el.targetName.className = "target-name";
      el.targetName.textContent = one.name;
      el.targetScore.textContent = formatScore(one.score);
      el.targetScoreWrap.hidden = false;
      el.targetChips.hidden = true;
      el.targetChips.innerHTML = "";
      el.clearSelectionBtn.hidden = !state.multiSelectMode;
    } else if (count > 1) {
      el.targetName.className = "target-name";
      el.targetName.textContent = `${count}명 선택됨 (일괄 부여)`;
      el.targetScoreWrap.hidden = true;
      el.clearSelectionBtn.hidden = false;

      const MAX_CHIPS = 6;
      const visible = selected.slice(0, MAX_CHIPS);
      const extra = count - visible.length;
      el.targetChips.innerHTML =
        visible
          .map((p) => `<span class="target-chip">${escapeHtml(p.name)}</span>`)
          .join("") +
        (extra > 0 ? `<span class="target-chip">+${extra}명</span>` : "");
      el.targetChips.hidden = false;
    } else {
      el.targetName.className = "target-empty";
      el.targetName.textContent =
        state.players.length > 0
          ? "랭킹에서 참가자를 선택하세요"
          : "참가자를 먼저 등록하세요";
      el.targetScoreWrap.hidden = true;
      el.targetChips.hidden = true;
      el.targetChips.innerHTML = "";
      el.clearSelectionBtn.hidden = true;
    }

    el.customInput.disabled = !hasTarget;
    el.customBtn.disabled = !hasTarget;
    syncPresetButtonsState(hasTarget);
  }

  function renderActivityBar() {
    if (!state.lastActivity) {
      el.activityText.textContent = "최근 기록이 없습니다.";
    } else {
      el.activityText.innerHTML = state.lastActivity;
    }
    el.undoBtn.disabled = state.history.length === 0;
  }

  function cancelRankAnimation() {
    rankAnim.token += 1;
    clearTimeout(rankAnim.timerId);
    clearTimeout(rankAnim.settleTimerId);
    rankAnim.timerId = null;
    rankAnim.settleTimerId = null;
    rankAnim.movingId = null;
    rankAnim.direction = 0;
    rankAnim.visualIds = null;
  }

  function getRankedPlayersFromOrder(orderIds) {
    const byId = new Map(state.players.map((p) => [p.id, p]));
    const ordered = [];
    orderIds.forEach((id) => {
      const player = byId.get(id);
      if (player) ordered.push(player);
    });
    return ordered.map((player, idx) => ({
      ...player,
      rank: idx + 1,
      isTied: false,
    }));
  }

  function spawnScoreFloats(playerIds, delta) {
    if (REDUCED_MOTION || !delta || !Array.isArray(playerIds) || playerIds.length === 0) return;
    const layer = el.scoreFloatLayer;
    if (!layer) return;
    const layerRect = layer.getBoundingClientRect();

    playerIds.forEach((id) => {
      const row = el.rankingList.querySelector(
        `.ranking-row[data-id="${CSS.escape(id)}"]`
      );
      if (!row) return;
      const scoreBox = row.querySelector(".player-score-box");
      if (!scoreBox) return;

      const boxRect = scoreBox.getBoundingClientRect();
      const floatEl = document.createElement("span");
      floatEl.className = `score-float ${delta > 0 ? "is-pos" : "is-neg"}`;
      floatEl.textContent = formatDelta(delta);
      floatEl.style.top = `${Math.round(boxRect.top - layerRect.top - 8)}px`;
      floatEl.style.right = `${Math.max(4, Math.round(layerRect.right - boxRect.right + 4))}px`;
      layer.appendChild(floatEl);
      floatEl.addEventListener("animationend", () => floatEl.remove(), {
        once: true,
      });
    });
  }

  function renderRankingList(options = {}) {
    const {
      animateFlip = false,
      flipDurationMs = 340,
      changedPlayerIds = null,
      delta = 0,
      overrideOrderIds = null,
      movingPlayerId = null,
      moveDirection = 0,
    } = options;

    const ranked = Array.isArray(overrideOrderIds)
      ? getRankedPlayersFromOrder(overrideOrderIds)
      : getRankedPlayers();

    const selectedSet = new Set(state.selectedIds);
    const multiVisual = isMultiVisualActive();

    el.playerCountChip.textContent = `참가자 ${ranked.length}명`;
    el.emptyState.hidden = ranked.length > 0;
    el.rankingList.hidden = ranked.length === 0;
    el.rankingList.classList.toggle("is-multi-active", multiVisual);

    // FLIP Step 1: Capture previous row positions
    const prevTops = new Map();
    if (animateFlip && !REDUCED_MOTION) {
      el.rankingList.querySelectorAll(".ranking-row").forEach((row) => {
        prevTops.set(row.dataset.id, row.getBoundingClientRect().top);
      });
    }

    const fragment = document.createDocumentFragment();
    const checkSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>`;

    ranked.forEach((player) => {
      const isSelected = selectedSet.has(player.id);
      const li = document.createElement("li");
      li.className = "ranking-row";
      li.dataset.id = player.id;

      if (player.rank === 1) li.classList.add("is-rank-1");
      if (isSelected) li.classList.add("is-selected");
      if (player.id === movingPlayerId && moveDirection < 0) {
        li.classList.add("is-climbing");
      } else if (player.id === movingPlayerId && moveDirection > 0) {
        li.classList.add("is-dropping");
      }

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

      const isTransitFrame = Array.isArray(overrideOrderIds);
      const tieBadge = player.isTied ? `<span class="tie-tag">공동</span>` : "";
      const moveBadge =
        isTransitFrame && player.id === movingPlayerId && moveDirection !== 0
          ? `<span class="rank-move-tag ${moveDirection < 0 ? "is-up" : "is-down"}">${moveDirection < 0 ? "▲" : "▼"}</span>`
          : "";

      let rankShiftBadge = "";
      if (!isTransitFrame) {
        const prevRank = state.prevRanks[player.id];
        if (Number.isInteger(prevRank) && prevRank !== player.rank) {
          const diff = prevRank - player.rank;
          rankShiftBadge =
            diff > 0
              ? `<span class="rank-shift is-up" aria-label="${diff}단계 상승">▲${diff}</span>`
              : `<span class="rank-shift is-down" aria-label="${Math.abs(diff)}단계 하락">▼${Math.abs(diff)}</span>`;
        }
      }

      const selectedBadge =
        isSelected && !multiVisual
          ? `<span class="selected-tag">● 선택됨</span>`
          : "";
      const checkMarkup = multiVisual
        ? `<span class="row-check" aria-hidden="true">${checkSvg}</span>`
        : "";

      li.innerHTML = `
        <button
          type="button"
          class="row-select-btn"
          data-select-id="${escapeHtml(player.id)}"
          aria-pressed="${String(isSelected)}"
          aria-label="${player.rank}위 ${escapeHtml(player.name)}, ${player.score}점. 클릭하여 선택, Shift+클릭으로 다중 선택"
        >
          ${checkMarkup}
          <span class="rank-badge ${medalClass}">
            ${player.rank}
            ${starSvg}
          </span>
          <span class="player-info">
            <span class="player-name-row">
              <span class="player-name">${escapeHtml(player.name)}</span>
              ${tieBadge}
              ${moveBadge}
              ${rankShiftBadge}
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
      const durationSec = (flipDurationMs / 1000).toFixed(3);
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
        row.style.transition = `transform ${durationSec}s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.18s ease, border-color 0.18s ease`;
        row.style.transform = "translateY(0)";

        const cleanup = (ev) => {
          if (ev.propertyName !== "transform") return;
          row.style.transition = "";
          row.style.transform = "";
          row.removeEventListener("transitionend", cleanup);
        };
        row.addEventListener("transitionend", cleanup);
      });
    }

    // Score bump & persistent floating delta burst on changed player(s)
    if (Array.isArray(changedPlayerIds) && changedPlayerIds.length > 0 && delta !== 0) {
      changedPlayerIds.forEach((id) => {
        const targetRow = el.rankingList.querySelector(
          `.ranking-row[data-id="${CSS.escape(id)}"]`
        );
        const scoreEl = targetRow && targetRow.querySelector(".player-score");
        if (scoreEl) {
          scoreEl.classList.add("is-bumped");
          setTimeout(() => scoreEl.classList.remove("is-bumped"), 260);
        }
      });
      spawnScoreFloats(changedPlayerIds, delta);
    }
  }

  function renderAll(options = {}) {
    renderHeaderControls();
    renderTargetPanel();
    renderRankingList(options);
    renderActivityBar();
  }

  function playStepByStepRank(playerId, delta, preOrderIds, finalOrderIds) {
    const fromIdx = preOrderIds.indexOf(playerId);
    const toIdx = finalOrderIds.indexOf(playerId);

    if (
      !state.stepRankEnabled ||
      REDUCED_MOTION ||
      fromIdx === -1 ||
      toIdx === -1 ||
      fromIdx === toIdx
    ) {
      cancelRankAnimation();
      renderRankingList({
        animateFlip: false,
        changedPlayerIds: [playerId],
        delta,
      });
      return;
    }

    const steps = Math.abs(toIdx - fromIdx);
    const dir = toIdx < fromIdx ? -1 : 1;
    // Adaptive speed: 280ms per rank, capped at ~2.2s total for large lists
    const stepMs = Math.max(120, Math.min(280, Math.round(2200 / steps)));
    const flipMs = Math.max(95, Math.round(stepMs * 0.82));

    const myToken = ++rankAnim.token;
    clearTimeout(rankAnim.timerId);
    clearTimeout(rankAnim.settleTimerId);

    const displayIds = [...preOrderIds];
    let currIdx = fromIdx;

    rankAnim.movingId = playerId;
    rankAnim.direction = dir;
    rankAnim.visualIds = [...displayIds];

    // Step 0: Immediately display updated score & floating delta at current slot
    renderRankingList({
      animateFlip: false,
      overrideOrderIds: displayIds,
      changedPlayerIds: [playerId],
      delta,
      movingPlayerId: playerId,
      moveDirection: dir,
    });

    const runNextStep = () => {
      if (rankAnim.token !== myToken) return;

      const nextIdx = currIdx + dir;
      const tmp = displayIds[nextIdx];
      displayIds[nextIdx] = displayIds[currIdx];
      displayIds[currIdx] = tmp;
      currIdx = nextIdx;
      rankAnim.visualIds = [...displayIds];

      const isFinalStep = currIdx === toIdx;

      renderRankingList({
        animateFlip: true,
        flipDurationMs: flipMs,
        overrideOrderIds: isFinalStep ? null : displayIds,
        movingPlayerId: playerId,
        moveDirection: dir,
      });

      if (!isFinalStep) {
        rankAnim.timerId = setTimeout(runNextStep, stepMs);
      } else {
        rankAnim.timerId = null;
        rankAnim.settleTimerId = setTimeout(() => {
          if (rankAnim.token !== myToken) return;
          rankAnim.movingId = null;
          rankAnim.direction = 0;
          rankAnim.visualIds = null;
          renderRankingList({ animateFlip: false });
        }, flipMs + 180);
      }
    };

    // Short beat so user registers the score change before the first climb/drop
    rankAnim.timerId = setTimeout(runNextStep, 95);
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

    cancelRankAnimation();
    pushHistory();

    const newPlayer = {
      id: generateId(),
      name,
      score: 0,
    };
    state.players.push(newPlayer);
    state.selectedIds = [newPlayer.id];
    state.multiSelectMode = false;
    state.prevRanks = {};
    state.lastScoredKey = null;
    state.lastActivity = `<strong>${escapeHtml(name)}</strong> 등록 (0점 시작)`;

    saveState();
    renderAll({ animateFlip: true });

    el.nameInput.value = "";
    el.nameInput.focus();
    setFeedback(`"${name}" 등록 완료`, true);
  }

  function handleRowSelect(id, isModifierToggle) {
    if (!state.players.some((p) => p.id === id)) return;
    if (rankAnim.movingId) {
      cancelRankAnimation();
    }

    if (isModifierToggle || state.multiSelectMode) {
      if (window.getSelection) {
        window.getSelection().removeAllRanges();
      }
      const idx = state.selectedIds.indexOf(id);
      if (idx === -1) {
        state.selectedIds = [...state.selectedIds, id];
      } else {
        state.selectedIds = state.selectedIds.filter((item) => item !== id);
      }
    } else {
      state.selectedIds = [id];
    }

    saveState();
    renderHeaderControls();
    renderTargetPanel();
    renderRankingList();
  }

  function toggleMultiSelectMode() {
    if (state.players.length === 0) return;
    if (rankAnim.movingId) {
      cancelRankAnimation();
    }

    const currentlyActive = isMultiVisualActive();
    if (currentlyActive) {
      state.multiSelectMode = false;
      if (state.selectedIds.length > 1) {
        const firstSorted = getSelectedPlayers()[0];
        state.selectedIds = firstSorted ? [firstSorted.id] : [];
      }
    } else {
      state.multiSelectMode = true;
    }

    saveState();
    renderHeaderControls();
    renderTargetPanel();
    renderRankingList();
  }

  function toggleSelectAll() {
    if (state.players.length === 0) return;
    if (rankAnim.movingId) {
      cancelRankAnimation();
    }

    if (state.selectedIds.length === state.players.length) {
      state.selectedIds = [];
    } else {
      state.selectedIds = getSortedPlayers().map((p) => p.id);
    }

    saveState();
    renderHeaderControls();
    renderTargetPanel();
    renderRankingList();
  }

  function clearSelection() {
    if (rankAnim.movingId) {
      cancelRankAnimation();
    }
    state.selectedIds = [];
    state.multiSelectMode = false;
    saveState();
    renderHeaderControls();
    renderTargetPanel();
    renderRankingList();
  }

  function applyScore(delta) {
    const targets = getSelectedPlayers();
    if (targets.length === 0) return;
    if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > MAX_SCORE_DELTA) {
      return;
    }

    const isBatch = targets.length > 1;
    const targetIds = targets.map((p) => p.id);
    const targetKey = [...targetIds].sort().join(",");

    let preOrderIds = null;
    if (!isBatch) {
      const player = targets[0];
      // Preserve seamless mid-climb starting position when rapidly scoring the same player;
      // otherwise fast-forward any prior player's animation cleanly before starting.
      if (
        state.stepRankEnabled &&
        !REDUCED_MOTION &&
        rankAnim.movingId === player.id &&
        Array.isArray(rankAnim.visualIds)
      ) {
        const validSet = new Set(state.players.map((p) => p.id));
        preOrderIds = rankAnim.visualIds.filter((id) => validSet.has(id));
        clearTimeout(rankAnim.timerId);
        clearTimeout(rankAnim.settleTimerId);
      } else {
        if (rankAnim.movingId) {
          cancelRankAnimation();
          renderRankingList({ animateFlip: false });
        }
        preOrderIds = getSortedPlayers().map((p) => p.id);
      }
    } else if (rankAnim.movingId) {
      cancelRankAnimation();
      renderRankingList({ animateFlip: false });
    }

    pushHistory();

    // Snapshot previous ranks when scoring switches to a different player/group;
    // keep the starting snapshot on consecutive clicks for the same target(s) so ▲N accumulates.
    if (
      state.lastScoredKey !== targetKey ||
      Object.keys(state.prevRanks).length === 0
    ) {
      const snapshot = {};
      getRankedPlayers().forEach((p) => {
        snapshot[p.id] = p.rank;
      });
      state.prevRanks = snapshot;
      state.lastScoredKey = targetKey;
    }

    targets.forEach((p) => {
      p.score += delta;
    });

    const cls = delta > 0 ? "activity-delta-pos" : "activity-delta-neg";
    if (isBatch) {
      const leadName = escapeHtml(targets[0].name);
      state.lastActivity = `<strong>${leadName} 외 ${targets.length - 1}명</strong> <span class="${cls}">${formatDelta(delta)}점</span> 일괄 반영`;
    } else {
      const one = targets[0];
      state.lastActivity = `<strong>${escapeHtml(one.name)}</strong> <span class="${cls}">${formatDelta(delta)}점</span> (총 ${formatScore(one.score)}점)`;
    }

    saveState();
    renderHeaderControls();
    renderTargetPanel();
    renderActivityBar();

    if (isBatch) {
      renderRankingList({
        animateFlip: !REDUCED_MOTION,
        flipDurationMs: 360,
        changedPlayerIds: targetIds,
        delta,
      });
    } else {
      const finalOrderIds = getSortedPlayers().map((p) => p.id);
      playStepByStepRank(targets[0].id, delta, preOrderIds, finalOrderIds);
    }
  }

  function deletePlayer(id) {
    const idx = state.players.findIndex((p) => p.id === id);
    if (idx === -1) return;

    cancelRankAnimation();
    pushHistory();

    const [removed] = state.players.splice(idx, 1);
    state.selectedIds = state.selectedIds.filter((item) => item !== id);
    if (state.selectedIds.length === 0 && !state.multiSelectMode) {
      const sorted = getSortedPlayers();
      if (sorted.length > 0) {
        state.selectedIds = [sorted[0].id];
      }
    }
    if (state.players.length === 0) {
      state.multiSelectMode = false;
    }
    state.prevRanks = {};
    state.lastScoredKey = null;
    state.lastActivity = `<strong>${escapeHtml(removed.name)}</strong> 삭제됨`;

    saveState();
    renderAll({ animateFlip: true });
  }

  function resetAllScores() {
    if (state.players.length === 0) return;

    cancelRankAnimation();
    pushHistory();
    state.players.forEach((p) => {
      p.score = 0;
    });
    state.prevRanks = {};
    state.lastScoredKey = null;
    state.lastActivity = "모든 참가자 점수를 <strong>0점</strong>으로 초기화함";

    saveState();
    renderAll({ animateFlip: true });
  }

  function clearAllPlayers() {
    if (state.players.length === 0) return;

    cancelRankAnimation();
    pushHistory();
    state.players = [];
    state.selectedIds = [];
    state.multiSelectMode = false;
    state.prevRanks = {};
    state.lastScoredKey = null;
    state.lastActivity = "전체 참가자 목록을 삭제함";

    saveState();
    renderAll();
  }

  function undoLastAction() {
    if (state.history.length === 0) return;

    cancelRankAnimation();
    const prev = state.history.pop();
    state.players = prev.players;
    state.selectedIds = Array.isArray(prev.selectedIds) ? [...prev.selectedIds] : [];
    state.multiSelectMode = Boolean(prev.multiSelectMode);
    state.prevRanks = prev.prevRanks ? { ...prev.prevRanks } : {};
    state.lastScoredKey = prev.lastScoredKey || null;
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
    if (el.customInput.validity && el.customInput.validity.badInput) {
      setScoreFeedback("올바른 정수만 입력해 주세요.");
      el.customInput.focus();
      return;
    }
    if (!raw) {
      setScoreFeedback("적용할 점수를 입력해 주세요.");
      el.customInput.focus();
      return;
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value === 0 || Math.abs(value) > MAX_SCORE_DELTA) {
      setScoreFeedback(`0을 제외한 ±${MAX_SCORE_DELTA.toLocaleString("ko-KR")} 이하 정수를 입력해 주세요.`);
      el.customInput.focus();
      el.customInput.select();
      return;
    }
    setScoreFeedback("");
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
      const isModifier = e.shiftKey || e.ctrlKey || e.metaKey;
      handleRowSelect(selectBtn.dataset.selectId, isModifier);
    }
  });

  el.toggleMultiSelectBtn.addEventListener("click", toggleMultiSelectMode);
  el.selectAllBtn.addEventListener("click", toggleSelectAll);
  el.clearSelectionBtn.addEventListener("click", clearSelection);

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
    const hasBadInput = inputs.some((input) => input.validity && input.validity.badInput);
    const nextPresets = inputs.map((input) => Number(input.value.trim()));
    if (
      hasBadInput ||
      nextPresets.length !== 6 ||
      nextPresets.some(
        (v) => !Number.isSafeInteger(v) || v === 0 || Math.abs(v) > MAX_SCORE_DELTA
      )
    ) {
      setScoreFeedback(`프리셋은 0이 아닌 ±${MAX_SCORE_DELTA.toLocaleString("ko-KR")} 이하 정수 6개로 입력해 주세요.`);
      return;
    }

    state.presets = nextPresets;
    saveState();
    renderPresetButtons();
    el.presetEditor.hidden = true;
    el.togglePresetEditorBtn.setAttribute("aria-expanded", "false");
    el.togglePresetEditorBtn.classList.remove("is-active");
    setScoreFeedback("프리셋이 저장되었습니다.", true);
  });

  el.resetPresetsBtn.addEventListener("click", () => {
    state.presets = [...DEFAULT_PRESETS];
    saveState();
    renderPresetEditorInputs();
    renderPresetButtons();
    setScoreFeedback("프리셋을 기본값으로 복원했습니다.", true);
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

  el.toggleStepRankBtn.addEventListener("click", () => {
    state.stepRankEnabled = !state.stepRankEnabled;
    if (!state.stepRankEnabled && rankAnim.movingId) {
      cancelRankAnimation();
      renderRankingList({ animateFlip: false });
    }
    saveState();
    renderHeaderControls();
  });

  // ---------------------------------------------------------------------------
  // Music Box ("The First Noel" — High-Register Mechanical Music Box, Web Audio)
  // ---------------------------------------------------------------------------
  const noelMusicBox = (() => {
    // Restored to D major (+1 octave, D5–D7: 587–2349 Hz) for warm, gentle high-register music box tone
    const OCTAVE_SHIFT = 2;
    const NOTE_FREQ = {
      D4: 293.66 * OCTAVE_SHIFT,
      E4: 329.63 * OCTAVE_SHIFT,
      "F#4": 369.99 * OCTAVE_SHIFT,
      G4: 392.0 * OCTAVE_SHIFT,
      A4: 440.0 * OCTAVE_SHIFT,
      B4: 493.88 * OCTAVE_SHIFT,
      "C#5": 554.37 * OCTAVE_SHIFT,
      D5: 587.33 * OCTAVE_SHIFT,
      E5: 659.25 * OCTAVE_SHIFT,
      "F#5": 739.99 * OCTAVE_SHIFT,
      G5: 783.99 * OCTAVE_SHIFT,
      A5: 880.0 * OCTAVE_SHIFT,
      B5: 987.77 * OCTAVE_SHIFT,
      "C#6": 1108.73 * OCTAVE_SHIFT,
      D6: 1174.66 * OCTAVE_SHIFT,
    };

    const BPM = 82;
    const SEC_PER_BEAT = 60 / BPM;
    const LOOP_BEATS = 72; // 24 bars in 3/4 time

    function buildVerseHalf(offset) {
      return [
        // Bar 1 (D)
        [offset + 0.0, "D5", 0.9, false],
        [offset + 0.0, "D4", 0.36, true],
        [offset + 1.0, "A4", 0.28, true],
        [offset + 1.5, "E5", 0.78, false],
        [offset + 2.0, "F#5", 0.84, false],
        [offset + 2.0, "F#4", 0.26, true],
        [offset + 2.5, "G5", 0.82, false],
        // Bar 2 (D/F#)
        [offset + 3.0, "A5", 0.94, false],
        [offset + 3.0, "F#4", 0.36, true],
        [offset + 4.0, "D4", 0.28, true],
        [offset + 5.0, "B5", 0.8, false],
        [offset + 5.0, "A4", 0.26, true],
        [offset + 5.5, "C#6", 0.84, false],
        // Bar 3 (G - A - G)
        [offset + 6.0, "D6", 0.92, false],
        [offset + 6.0, "G4", 0.36, true],
        [offset + 7.0, "C#6", 0.86, false],
        [offset + 7.0, "A4", 0.3, true],
        [offset + 8.0, "B5", 0.84, false],
        [offset + 8.0, "G4", 0.3, true],
        // Bar 4 (D)
        [offset + 9.0, "A5", 0.9, false],
        [offset + 9.0, "F#4", 0.36, true],
        [offset + 10.0, "D4", 0.28, true],
        [offset + 11.0, "B5", 0.8, false],
        [offset + 11.0, "A4", 0.26, true],
        [offset + 11.5, "C#6", 0.84, false],
        // Bar 5 (G - A - Bm)
        [offset + 12.0, "D6", 0.92, false],
        [offset + 12.0, "G4", 0.36, true],
        [offset + 13.0, "C#6", 0.86, false],
        [offset + 13.0, "A4", 0.3, true],
        [offset + 14.0, "B5", 0.84, false],
        [offset + 14.0, "B4", 0.3, true],
        // Bar 6 (D/F# - G - A)
        [offset + 15.0, "A5", 0.88, false],
        [offset + 15.0, "F#4", 0.36, true],
        [offset + 16.0, "B5", 0.86, false],
        [offset + 16.0, "G4", 0.3, true],
        [offset + 17.0, "C#6", 0.88, false],
        [offset + 17.0, "A4", 0.3, true],
        // Bar 7 (D - D - A7)
        [offset + 18.0, "D6", 0.92, false],
        [offset + 18.0, "D4", 0.36, true],
        [offset + 19.0, "A5", 0.86, false],
        [offset + 19.0, "F#4", 0.3, true],
        [offset + 20.0, "G5", 0.84, false],
        [offset + 20.0, "E4", 0.3, true],
        // Bar 8 (D + pickup into next phrase)
        [offset + 21.0, "F#5", 0.9, false],
        [offset + 21.0, "D4", 0.36, true],
        [offset + 22.0, "A4", 0.28, true],
        [offset + 23.0, "F#5", 0.8, false],
        [offset + 23.5, "E5", 0.78, false],
      ];
    }

    // Complete 24-bar score (Pickup + Verse bars 1–16 + Chorus bars 17–24)
    const EVENTS = [
      // Pickup (beat 0.0 - 1.0)
      [0.0, "F#5", 0.8, false],
      [0.5, "E5", 0.78, false],

      // Verse Part 1 (Bars 1–8, beats 1.0 - 25.0)
      ...buildVerseHalf(1.0),

      // Verse Part 2 (Bars 9–16, beats 25.0 - 49.0)
      ...buildVerseHalf(25.0),

      // Chorus ("Noel, Noel, Noel, Noel, Born is the King of Israel", Bars 17–24)
      // Bar 17 (D)
      [49.0, "D5", 0.94, false],
      [49.0, "D4", 0.38, true],
      [50.0, "A4", 0.3, true],
      [50.5, "E5", 0.8, false],
      [51.0, "F#5", 0.84, false],
      [51.0, "F#4", 0.28, true],
      [51.5, "G5", 0.84, false],
      // Bar 18 (D/F# -> leap to D6 C#6)
      [52.0, "A5", 0.95, false],
      [52.0, "F#4", 0.38, true],
      [53.0, "D4", 0.3, true],
      [54.0, "D6", 0.92, false],
      [54.0, "A4", 0.3, true],
      [54.5, "C#6", 0.88, false],
      // Bar 19 (G)
      [55.0, "B5", 0.94, false],
      [55.0, "G4", 0.38, true],
      [56.0, "D5", 0.3, true],
      [57.0, "B5", 0.88, false],
      [57.0, "G4", 0.3, true],
      // Bar 20 (D)
      [58.0, "A5", 0.94, false],
      [58.0, "F#4", 0.38, true],
      [59.0, "D4", 0.3, true],
      [60.0, "A5", 0.88, false],
      [60.0, "A4", 0.28, true],
      // Bar 21 (G - A - Bm)
      [61.0, "D6", 0.94, false],
      [61.0, "G4", 0.38, true],
      [62.0, "C#6", 0.88, false],
      [62.0, "A4", 0.3, true],
      [63.0, "B5", 0.86, false],
      [63.0, "B4", 0.3, true],
      // Bar 22 (D/F# - G - A)
      [64.0, "A5", 0.9, false],
      [64.0, "F#4", 0.36, true],
      [65.0, "B5", 0.88, false],
      [65.0, "G4", 0.3, true],
      [66.0, "C#6", 0.9, false],
      [66.0, "A4", 0.3, true],
      // Bar 23 (D - D - A7)
      [67.0, "D6", 0.94, false],
      [67.0, "D4", 0.38, true],
      [68.0, "A5", 0.88, false],
      [68.0, "F#4", 0.3, true],
      [69.0, "G5", 0.86, false],
      [69.0, "E4", 0.3, true],
      // Bar 24 (D cadence, beats 70.0 - 72.0; beat 3 loops seamlessly to pickup at 0.0)
      [70.0, "F#5", 0.94, false],
      [70.0, "D4", 0.38, true],
      [70.5, "A4", 0.28, true],
      [71.0, "D5", 0.3, true],
    ].sort((a, b) => a[0] - b[0]);

    let ctx = null;
    let masterGain = null;
    let toneInput = null;
    let reverbSend = null;
    let pinNoiseBuffer = null;
    let schedulerId = null;
    let isRunning = false;
    let loopStartTime = 0;
    let nextEventIdx = 0;

    function createPinNoiseBuffer(audioCtx) {
      const len = Math.max(1, Math.floor(audioCtx.sampleRate * 0.008));
      const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) {
        const env = Math.pow(1 - i / len, 2.2);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      return buf;
    }

    function createWoodReverbBuffer(audioCtx, durationSec = 1.7) {
      const rate = audioCtx.sampleRate;
      const len = Math.floor(rate * durationSec);
      const buf = audioCtx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch += 1) {
        const data = buf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i += 1) {
          const t = i / len;
          // Smooth exponential wooden-chamber decay with progressive high-end warmth
          const env = Math.pow(1 - t, 2.8) * Math.exp(-t * 2.2);
          const white = Math.random() * 2 - 1;
          lp = lp * 0.72 + white * 0.28;
          data[i] = lp * env;
        }
      }
      return buf;
    }

    function ensureAudioContext() {
      if (ctx) return true;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;

      ctx = new AudioCtx();
      pinNoiseBuffer = createPinNoiseBuffer(ctx);

      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      masterGain.connect(ctx.destination);

      // Warm high-shelf softening + velvety lowpass for a gentle, unobtrusive ambient glow
      const highShelf = ctx.createBiquadFilter();
      highShelf.type = "highshelf";
      highShelf.frequency.setValueAtTime(2400, ctx.currentTime);
      highShelf.gain.setValueAtTime(-8.0, ctx.currentTime);

      const gentleLowpass = ctx.createBiquadFilter();
      gentleLowpass.type = "lowpass";
      gentleLowpass.frequency.setValueAtTime(5400, ctx.currentTime);
      gentleLowpass.Q.setValueAtTime(0.5, ctx.currentTime);

      highShelf.connect(gentleLowpass);
      gentleLowpass.connect(masterGain);

      // Dry path (slightly pulled back so the wooden chamber reverb wraps each note softly)
      toneInput = ctx.createGain();
      toneInput.gain.setValueAtTime(0.72, ctx.currentTime);
      toneInput.connect(highShelf);

      // Warm wooden music-box resonance chamber (lush stereo Convolver)
      reverbSend = ctx.createGain();
      reverbSend.gain.setValueAtTime(0.46, ctx.currentTime);

      const convolver = ctx.createConvolver();
      convolver.buffer = createWoodReverbBuffer(ctx, 1.95);

      const reverbWarmth = ctx.createBiquadFilter();
      reverbWarmth.type = "lowpass";
      reverbWarmth.frequency.setValueAtTime(2700, ctx.currentTime);

      reverbSend.connect(convolver);
      convolver.connect(reverbWarmth);
      reverbWarmth.connect(highShelf);

      return true;
    }

    function pluckTine(freq, startTime, velocity, isAccomp) {
      if (!ctx || !toneInput || !reverbSend) return;

      const nyquist = ctx.sampleRate * 0.45;
      // Shorter natural ring on higher steel comb teeth, longer on lower accompaniment teeth
      const decay = isAccomp
        ? 2.45
        : Math.max(1.45, 2.4 - (freq - 1100) / 1800);
      // Gentle gain curve compensating for upper-mid ear sensitivity so notes stay serene
      const highAtten = freq > 1500 ? Math.max(0.68, 1 - (freq - 1500) / 3400) : 1;
      const baseGain = velocity * 0.135 * highAtten;

      // 1. Crystal-pure steel tine fundamental (soft 6ms attack for mellow onset)
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(freq, startTime);
      gain1.gain.setValueAtTime(0.0001, startTime);
      gain1.gain.linearRampToValueAtTime(baseGain, startTime + 0.006);
      gain1.gain.exponentialRampToValueAtTime(0.0004, startTime + decay);
      osc1.connect(gain1);
      gain1.connect(toneInput);
      gain1.connect(reverbSend);
      osc1.start(startTime);
      osc1.stop(startTime + decay + 0.04);

      // 2. Subtle cantilevered steel-beam overtone (~6.27f)
      const tineModeFreq = freq * 6.27;
      if (tineModeFreq < nyquist) {
        const oscMode = ctx.createOscillator();
        const gainMode = ctx.createGain();
        oscMode.type = "sine";
        oscMode.frequency.setValueAtTime(tineModeFreq, startTime);
        gainMode.gain.setValueAtTime(0.0001, startTime);
        gainMode.gain.linearRampToValueAtTime(baseGain * 0.032, startTime + 0.002);
        gainMode.gain.exponentialRampToValueAtTime(0.0002, startTime + 0.04);
        oscMode.connect(gainMode);
        gainMode.connect(toneInput);
        oscMode.start(startTime);
        oscMode.stop(startTime + 0.05);
      }

      // 3. Whisper-soft 2nd harmonic warmth
      if (freq * 2 < nyquist) {
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = "sine";
        osc2.frequency.setValueAtTime(freq * 2, startTime);
        gain2.gain.setValueAtTime(0.0001, startTime);
        gain2.gain.linearRampToValueAtTime(baseGain * 0.045, startTime + 0.004);
        gain2.gain.exponentialRampToValueAtTime(0.0002, startTime + 0.26);
        osc2.connect(gain2);
        gain2.connect(toneInput);
        osc2.start(startTime);
        osc2.stop(startTime + 0.3);
      }

      // 4. Barely-there mechanical brass-pin pluck touch
      if (pinNoiseBuffer) {
        const noise = ctx.createBufferSource();
        noise.buffer = pinNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(Math.min(3600, freq * 1.9), startTime);
        bp.Q.setValueAtTime(2.0, startTime);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(baseGain * 0.065, startTime);
        noise.connect(bp);
        bp.connect(ng);
        ng.connect(toneInput);
        noise.start(startTime);
      }
    }

    function scheduleAhead() {
      if (!isRunning || !ctx) return;

      const now = ctx.currentTime;
      const loopDuration = LOOP_BEATS * SEC_PER_BEAT;
      const currentEvtTime = loopStartTime + EVENTS[nextEventIdx][0] * SEC_PER_BEAT;

      // Fast-forward cleanly in O(1) if returning from OS sleep or deep tab throttling
      if (now - currentEvtTime > 2.5) {
        const missedLoops = Math.floor((now - loopStartTime) / loopDuration);
        if (missedLoops > 0) {
          loopStartTime += missedLoops * loopDuration;
        }
        nextEventIdx = 0;
        while (
          nextEventIdx < EVENTS.length &&
          loopStartTime + EVENTS[nextEventIdx][0] * SEC_PER_BEAT < now - 0.02
        ) {
          nextEventIdx += 1;
        }
        if (nextEventIdx >= EVENTS.length) {
          nextEventIdx = 0;
          loopStartTime += loopDuration;
        }
      }

      // Use wider lookahead in background tabs where setInterval is throttled to ~1s
      const lookahead = document.hidden ? 1.25 : 0.18;
      const horizon = now + lookahead;

      while (true) {
        const evt = EVENTS[nextEventIdx];
        const noteTime = loopStartTime + evt[0] * SEC_PER_BEAT;
        if (noteTime > horizon) break;

        if (noteTime >= now - 0.05) {
          const freq = NOTE_FREQ[evt[1]];
          if (freq) {
            // Subtle cylinder pin roll (+8ms for melody over accomp) & organic ±2ms breath
            const rollOffset = evt[3] ? 0 : 0.008;
            const humanBreath = (Math.random() - 0.5) * 0.004;
            const exactTime = Math.max(now, noteTime + rollOffset + humanBreath);
            pluckTine(freq, exactTime, evt[2], evt[3]);
          }
        }

        nextEventIdx += 1;
        if (nextEventIdx >= EVENTS.length) {
          nextEventIdx = 0;
          loopStartTime += loopDuration;
        }
      }
    }

    document.addEventListener("visibilitychange", () => {
      if (isRunning && ctx) {
        if (!document.hidden && ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
        scheduleAhead();
      }
    });

    function setVolume(vol) {
      if (!ctx || !masterGain || !isRunning) return;
      const clamped = Math.max(0.05, Math.min(1, vol));
      masterGain.gain.cancelScheduledValues(ctx.currentTime);
      masterGain.gain.setTargetAtTime(clamped, ctx.currentTime, 0.03);
    }

    function start(volume) {
      if (!ensureAudioContext()) return false;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }

      isRunning = true;
      nextEventIdx = 0;
      loopStartTime = ctx.currentTime + 0.08;

      const clamped = Math.max(0.05, Math.min(1, volume));
      masterGain.gain.cancelScheduledValues(ctx.currentTime);
      masterGain.gain.setValueAtTime(
        Math.max(0.0001, masterGain.gain.value),
        ctx.currentTime
      );
      masterGain.gain.linearRampToValueAtTime(clamped, ctx.currentTime + 0.1);

      clearInterval(schedulerId);
      scheduleAhead();
      schedulerId = setInterval(scheduleAhead, 25);
      return true;
    }

    function stop() {
      isRunning = false;
      clearInterval(schedulerId);
      schedulerId = null;

      if (ctx && masterGain) {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
        masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.16);
      }
    }

    return { start, stop, setVolume };
  })();

  el.toggleMusicBtn.addEventListener("click", () => {
    if (state.musicPlaying) {
      noelMusicBox.stop();
      state.musicPlaying = false;
    } else {
      const started = noelMusicBox.start(state.musicVolume);
      state.musicPlaying = Boolean(started);
      if (!started) {
        setScoreFeedback("이 브라우저에서는 오르골 오디오를 지원하지 않습니다.");
      }
    }
    renderHeaderControls();
  });

  el.musicVolumeInput.addEventListener("input", () => {
    const val = Number(el.musicVolumeInput.value);
    if (!Number.isFinite(val)) return;
    state.musicVolume = Math.max(0.05, Math.min(1, val / 100));
    noelMusicBox.setVolume(state.musicVolume);
    saveState();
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

