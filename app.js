(() => {
  "use strict";

  const STORAGE_KEYS = {
    LEADERBOARD: "mult100_leaderboard_v1",
    LAST_NAME: "mult100_last_name_v1",
    TIMER_SECONDS: "mult100_timer_seconds_v1",
    AUTO_ADVANCE: "mult100_auto_advance_v1",
  };

  const DEFAULT_TIMER_SECONDS = 180; // 預設 3 分鐘
  const MAX_LEADERBOARD_ENTRIES = 50;

  // 應用程式狀態
  const state = {
    questions: [], // [{ id, a, b, answer }]
    totalSeconds: DEFAULT_TIMER_SECONDS,
    remainingSeconds: DEFAULT_TIMER_SECONDS,
    elapsedSeconds: 0,
    timerId: null,
    timerStatus: "idle", // idle | running | paused | finished
    submitted: false,
    autoAdvance: true,
    pendingJumpTimer: null,
    lastResult: null,
    savedRecordId: null,
    lastSavedIdForHighlight: null,
  };

  // DOM 參照
  const el = {
    sheetGrid: document.getElementById("sheetGrid"),
    timerPanel: document.querySelector(".timer-panel"),
    timerDisplay: document.getElementById("timerDisplay"),
    timerStatusLabel: document.getElementById("timerStatusLabel"),
    btnStartPause: document.getElementById("btnStartPause"),
    btnOpenTimerModal: document.getElementById("btnOpenTimerModal"),
    progressFill: document.getElementById("progressFill"),
    answeredCount: document.getElementById("answeredCount"),
    bottomStatusText: document.getElementById("bottomStatusText"),
    bottomHint: document.getElementById("bottomHint"),

    btnShuffle: document.getElementById("btnShuffle"),
    btnLeaderboard: document.getElementById("btnLeaderboard"),
    btnPrint: document.getElementById("btnPrint"),
    toggleAutoAdvance: document.getElementById("toggleAutoAdvance"),

    completeBanner: document.getElementById("completeBanner"),
    btnSubmitFromBanner: document.getElementById("btnSubmitFromBanner"),

    reviewBanner: document.getElementById("reviewBanner"),
    reviewBadge: document.getElementById("reviewBadge"),
    reviewSummaryText: document.getElementById("reviewSummaryText"),
    btnShowResultAgain: document.getElementById("btnShowResultAgain"),
    btnRetryNew: document.getElementById("btnRetryNew"),

    btnJumpEmpty: document.getElementById("btnJumpEmpty"),
    btnSubmit: document.getElementById("btnSubmit"),

    // Timer Modal
    timerModal: document.getElementById("timerModal"),
    inputMinutes: document.getElementById("inputMinutes"),
    inputSeconds: document.getElementById("inputSeconds"),
    timerError: document.getElementById("timerError"),
    btnSaveTimer: document.getElementById("btnSaveTimer"),

    // Result Modal
    resultModal: document.getElementById("resultModal"),
    resultModalTitle: document.getElementById("resultModalTitle"),
    resultReason: document.getElementById("resultReason"),
    resScore: document.getElementById("resScore"),
    resAccuracy: document.getElementById("resAccuracy"),
    resTime: document.getElementById("resTime"),
    resAvg: document.getElementById("resAvg"),
    resCorrect: document.getElementById("resCorrect"),
    resWrong: document.getElementById("resWrong"),
    resBlank: document.getElementById("resBlank"),
    playerNameInput: document.getElementById("playerNameInput"),
    btnSaveRecord: document.getElementById("btnSaveRecord"),
    saveFeedback: document.getElementById("saveFeedback"),
    saveRecordBox: document.getElementById("saveRecordBox"),
    resultLeaderboardWrap: document.getElementById("resultLeaderboardWrap"),
    btnReviewSheet: document.getElementById("btnReviewSheet"),
    btnResultNewQuiz: document.getElementById("btnResultNewQuiz"),

    // Standalone Leaderboard Modal
    leaderboardModal: document.getElementById("leaderboardModal"),
    standaloneLeaderboardWrap: document.getElementById("standaloneLeaderboardWrap"),
    btnClearLeaderboard: document.getElementById("btnClearLeaderboard"),
  };

  /* ================================
     工具函式
     ================================ */
  function safeGetStorage(key, fallback = null) {
    try {
      const val = localStorage.getItem(key);
      return val === null ? fallback : val;
    } catch {
      return fallback;
    }
  }

  function safeSetStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // 忽略隱私模式或儲存空間不足錯誤
    }
  }

  function formatTime(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function formatDate(isoString) {
    try {
      const d = new Date(isoString);
      const mm = d.getMonth() + 1;
      const dd = d.getDate();
      const hh = String(d.getHours()).padStart(2, "0");
      const min = String(d.getMinutes()).padStart(2, "0");
      return `${mm}/${dd} ${hh}:${min}`;
    } catch {
      return "";
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // 簡易溫和音效（使用 Web Audio API，不需額外音檔）
  function playChime(type = "finish") {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const notes = type === "timeout" ? [523.25, 440, 349.23] : [523.25, 659.25, 783.99];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, now + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.14);
        osc.stop(now + i * 0.14 + 0.35);
      });
    } catch {
      // 忽略音效播放失敗
    }
  }

  /* ================================
     產生 1×1 ～ 10×10 隨機 100 題
     ================================ */
  function generateShuffledQuestions() {
    const list = [];
    for (let a = 1; a <= 10; a++) {
      for (let b = 1; b <= 10; b++) {
        list.push({ a, b, answer: a * b });
      }
    }
    // Fisher-Yates 洗牌演算法
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list.map((item, idx) => ({ id: idx, ...item }));
  }

  function renderQuestions() {
    const frag = document.createDocumentFragment();
    state.questions.forEach((q, idx) => {
      const cell = document.createElement("div");
      cell.className = "q-cell";
      cell.dataset.index = String(idx);

      const num = document.createElement("span");
      num.className = "q-num";
      num.textContent = `${idx + 1}.`;

      const body = document.createElement("div");
      body.className = "q-body";

      const expr = document.createElement("span");
      expr.className = "q-expr";
      expr.textContent = `${q.a}×${q.b}=`;

      const input = document.createElement("input");
      input.type = "text";
      input.className = "q-input";
      input.id = `q-input-${idx}`;
      input.dataset.index = String(idx);
      input.inputMode = "numeric";
      input.pattern = "[0-9]*";
      input.enterKeyHint = idx === state.questions.length - 1 ? "done" : "next";
      input.maxLength = 3;
      input.autocomplete = "off";
      input.setAttribute("aria-label", `第 ${idx + 1} 題，${q.a} 乘以 ${q.b}`);

      body.appendChild(expr);
      body.appendChild(input);
      cell.appendChild(num);
      cell.appendChild(body);
      frag.appendChild(cell);
    });

    el.sheetGrid.innerHTML = "";
    el.sheetGrid.appendChild(frag);
  }

  function getInputs() {
    return Array.from(el.sheetGrid.querySelectorAll(".q-input"));
  }

  function focusQuestion(index, { selectAll = true, scroll = true } = {}) {
    if (index < 0 || index >= state.questions.length) return;
    const input = document.getElementById(`q-input-${index}`);
    if (!input || input.disabled) return;
    input.focus({ preventScroll: scroll });
    if (selectAll && input.value) {
      try {
        input.select();
      } catch {
        // 部分行動瀏覽器不支援
      }
    }
    if (scroll) {
      input.closest(".q-cell")?.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      });
    }
  }

  function jumpToNext(currentIndex) {
    // 優先跳到下一題空白；若後面都填了就跳到下一題
    const nextIndex = currentIndex + 1;
    if (nextIndex >= state.questions.length) return;
    focusQuestion(nextIndex, { selectAll: true, scroll: true });
  }

  function jumpToFirstEmpty() {
    const inputs = getInputs();
    const emptyIdx = inputs.findIndex((inp) => inp.value.trim() === "");
    if (emptyIdx !== -1) {
      focusQuestion(emptyIdx, { selectAll: true, scroll: true });
    } else if (!state.submitted) {
      el.btnSubmit.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  /* ================================
     計時器控制
     ================================ */
  function stopTimerInterval() {
    if (state.timerId !== null) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function updateTimerUI() {
    el.timerDisplay.textContent = formatTime(state.remainingSeconds);

    el.timerPanel.classList.remove("warning", "danger");
    if (!state.submitted && state.timerStatus === "running") {
      if (state.remainingSeconds <= 10) {
        el.timerPanel.classList.add("danger");
      } else if (state.remainingSeconds <= 30) {
        el.timerPanel.classList.add("warning");
      }
    }

    if (state.submitted) {
      el.timerStatusLabel.textContent = "已結束";
      el.btnStartPause.textContent = "已完成";
      el.btnStartPause.disabled = true;
    } else if (state.timerStatus === "idle") {
      el.timerStatusLabel.textContent = "輸入第一題自動開始";
      el.btnStartPause.textContent = "開始";
      el.btnStartPause.disabled = false;
    } else if (state.timerStatus === "running") {
      el.timerStatusLabel.textContent = "倒數計時中";
      el.btnStartPause.textContent = "暫停";
      el.btnStartPause.disabled = false;
    } else if (state.timerStatus === "paused") {
      el.timerStatusLabel.textContent = "已暫停";
      el.btnStartPause.textContent = "繼續";
      el.btnStartPause.disabled = false;
    }
  }

  function startTimer() {
    if (state.submitted || state.timerStatus === "running") return;
    if (state.remainingSeconds <= 0) return;

    state.timerStatus = "running";
    stopTimerInterval();

    state.timerId = setInterval(() => {
      state.remainingSeconds = Math.max(0, state.remainingSeconds - 1);
      state.elapsedSeconds = state.totalSeconds - state.remainingSeconds;
      updateTimerUI();

      if (state.remainingSeconds <= 0) {
        stopTimerInterval();
        finishQuiz("timeout");
      }
    }, 1000);

    updateTimerUI();
  }

  function pauseTimer() {
    if (state.timerStatus !== "running") return;
    stopTimerInterval();
    state.timerStatus = "paused";
    updateTimerUI();
  }

  function resetTimer(newTotalSeconds = state.totalSeconds) {
    stopTimerInterval();
    state.totalSeconds = newTotalSeconds;
    state.remainingSeconds = newTotalSeconds;
    state.elapsedSeconds = 0;
    state.timerStatus = "idle";
    updateTimerUI();
  }

  /* ================================
     進度更新
     ================================ */
  function updateProgress() {
    const inputs = getInputs();
    let filled = 0;
    inputs.forEach((inp) => {
      const hasVal = inp.value.trim() !== "";
      if (hasVal) filled++;
      const cell = inp.closest(".q-cell");
      if (cell) cell.classList.toggle("filled", hasVal);
    });

    el.answeredCount.textContent = String(filled);
    el.bottomStatusText.innerHTML = state.submitted
      ? `已批改完成｜得分 <strong>${state.lastResult ? state.lastResult.score : 0}</strong> 分`
      : `已完成 <strong>${filled}</strong> / 100 題`;

    el.progressFill.style.width = `${(filled / 100) * 100}%`;

    const allDone = !state.submitted && filled === state.questions.length;
    el.completeBanner.classList.toggle("hidden", !allDone);
    el.btnSubmit.classList.toggle("ready-pulse", allDone);
  }

  /* ================================
     出題 / 重新開始
     ================================ */
  function startNewQuiz({ focusFirst = false } = {}) {
    if (state.pendingJumpTimer) {
      clearTimeout(state.pendingJumpTimer);
      state.pendingJumpTimer = null;
    }

    state.submitted = false;
    state.lastResult = null;
    state.savedRecordId = null;
    state.lastSavedIdForHighlight = null;
    state.questions = generateShuffledQuestions();

    renderQuestions();
    resetTimer(state.totalSeconds);

    el.reviewBanner.classList.add("hidden");
    el.completeBanner.classList.add("hidden");
    el.btnSubmit.disabled = false;
    el.btnSubmit.textContent = "✅ 交卷批改";
    el.btnJumpEmpty.classList.remove("hidden");

    updateProgress();
    closeAllModals();

    if (focusFirst) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      setTimeout(() => focusQuestion(0, { selectAll: false, scroll: false }), 120);
    }
  }

  /* ================================
     交卷批改與結算
     ================================ */
  function finishQuiz(reason = "manual") {
    if (state.submitted) return;
    if (state.pendingJumpTimer) {
      clearTimeout(state.pendingJumpTimer);
      state.pendingJumpTimer = null;
    }

    stopTimerInterval();
    state.timerStatus = "finished";
    state.submitted = true;
    state.elapsedSeconds = Math.min(state.totalSeconds, state.totalSeconds - state.remainingSeconds);

    const inputs = getInputs();
    let correct = 0;
    let wrong = 0;
    let blank = 0;

    state.questions.forEach((q, idx) => {
      const input = inputs[idx];
      const cell = input.closest(".q-cell");
      const raw = input.value.trim();

      input.disabled = true;
      cell.classList.remove("active");

      // 清除舊的訂正提示
      const oldFix = cell.querySelector(".q-correction");
      if (oldFix) oldFix.remove();

      if (raw === "") {
        blank++;
        cell.classList.add("is-blank");
        const fix = document.createElement("div");
        fix.className = "q-correction";
        fix.textContent = `答：${q.answer}`;
        cell.appendChild(fix);
      } else if (Number(raw) === q.answer) {
        correct++;
        cell.classList.add("is-correct");
      } else {
        wrong++;
        cell.classList.add("is-wrong");
        const fix = document.createElement("div");
        fix.className = "q-correction";
        fix.textContent = `正解：${q.answer}`;
        cell.appendChild(fix);
      }
    });

    const total = state.questions.length;
    const score = correct; // 100 題每題 1 分
    const accuracy = Math.round((correct / total) * 1000) / 10;
    const avgPerQuestion =
      state.elapsedSeconds > 0 ? (state.elapsedSeconds / total).toFixed(1) : "0.0";

    state.lastResult = {
      reason,
      score,
      accuracy,
      correct,
      wrong,
      blank,
      elapsedSeconds: state.elapsedSeconds,
      avgPerQuestion,
      totalLimitSeconds: state.totalSeconds,
    };

    updateTimerUI();
    updateProgress();

    el.btnSubmit.disabled = true;
    el.btnSubmit.classList.remove("ready-pulse");
    el.btnSubmit.textContent = "已交卷";
    el.btnJumpEmpty.classList.add("hidden");

    // 更新試卷頂部批改橫幅
    el.reviewBadge.textContent = reason === "timeout" ? "時間到" : "批改完成";
    el.reviewSummaryText.textContent = `得分 ${score} 分｜正確率 ${accuracy}%｜答對 ${correct}／錯 ${wrong}／未填 ${blank}｜用時 ${formatTime(state.elapsedSeconds)}`;
    el.reviewBanner.classList.remove("hidden");

    playChime(reason === "timeout" ? "timeout" : "finish");
    openResultModal();
  }

  function openResultModal() {
    if (!state.lastResult) return;
    const r = state.lastResult;

    el.resultModalTitle.textContent =
      r.reason === "timeout"
        ? "⏰ 時間到！批改完成"
        : r.score === 100
          ? "🏆 太厲害了！全對 100 分！"
          : "🎉 練習完成！";

    el.resultReason.textContent =
      r.reason === "timeout"
        ? `倒數 ${formatTime(r.totalLimitSeconds)} 時間結束，系統已自動交卷`
        : "手動交卷批改完成";

    el.resScore.textContent = String(r.score);
    el.resAccuracy.textContent = String(r.accuracy);
    el.resTime.textContent = formatTime(r.elapsedSeconds);
    el.resAvg.textContent = String(r.avgPerQuestion);
    el.resCorrect.textContent = String(r.correct);
    el.resWrong.textContent = String(r.wrong);
    el.resBlank.textContent = String(r.blank);

    // 預填上次名字
    const lastName = safeGetStorage(STORAGE_KEYS.LAST_NAME, "");
    if (!el.playerNameInput.value && lastName) {
      el.playerNameInput.value = lastName;
    }

    if (state.savedRecordId) {
      el.btnSaveRecord.disabled = true;
      el.btnSaveRecord.textContent = "已儲存";
      el.saveFeedback.classList.remove("hidden");
    } else {
      el.btnSaveRecord.disabled = false;
      el.btnSaveRecord.textContent = "儲存紀錄";
      el.saveFeedback.classList.add("hidden");
    }

    renderLeaderboard(el.resultLeaderboardWrap, { allowDelete: false, highlightId: state.lastSavedIdForHighlight });
    openModal(el.resultModal);
  }

  /* ================================
     速度榜（localStorage）
     ================================ */
  function loadLeaderboard() {
    try {
      const raw = safeGetStorage(STORAGE_KEYS.LEADERBOARD, "[]");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveLeaderboard(list) {
    // 排序：分數高 → 用時短 → 時間新
    list.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.elapsedSeconds !== b.elapsedSeconds) return a.elapsedSeconds - b.elapsedSeconds;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    const trimmed = list.slice(0, MAX_LEADERBOARD_ENTRIES);
    safeSetStorage(STORAGE_KEYS.LEADERBOARD, JSON.stringify(trimmed));
    return trimmed;
  }

  function handleSaveRecord() {
    if (!state.lastResult || state.savedRecordId) return;

    const rawName = el.playerNameInput.value.trim();
    const name = rawName || "小達人";
    safeSetStorage(STORAGE_KEYS.LAST_NAME, name);

    const recordId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const record = {
      id: recordId,
      name,
      score: state.lastResult.score,
      accuracy: state.lastResult.accuracy,
      elapsedSeconds: state.lastResult.elapsedSeconds,
      createdAt: new Date().toISOString(),
    };

    const list = loadLeaderboard();
    list.push(record);
    saveLeaderboard(list);

    state.savedRecordId = recordId;
    state.lastSavedIdForHighlight = recordId;

    el.btnSaveRecord.disabled = true;
    el.btnSaveRecord.textContent = "已儲存";
    el.saveFeedback.classList.remove("hidden");

    renderLeaderboard(el.resultLeaderboardWrap, { allowDelete: false, highlightId: recordId });
  }

  function renderLeaderboard(container, { allowDelete = false, highlightId = null } = {}) {
    const list = loadLeaderboard();
    if (list.length === 0) {
      container.innerHTML = `<div class="lb-empty">目前還沒有紀錄喔！完成練習並留下名字，當第一個冠軍吧 🥇</div>`;
      return;
    }

    const medals = ["🥇", "🥈", "🥉"];
    const rowsHtml = list
      .map((item, idx) => {
        const rankText = idx < 3 ? medals[idx] : `${idx + 1}`;
        const rowClass = item.id === highlightId ? "is-new" : "";
        const delCell = allowDelete
          ? `<td><button type="button" class="lb-del-btn" data-del-id="${escapeHtml(item.id)}" title="刪除此筆紀錄" aria-label="刪除">🗑</button></td>`
          : "";
        return `
          <tr class="${rowClass}">
            <td class="lb-rank">${rankText}</td>
            <td class="name-cell">${escapeHtml(item.name)}</td>
            <td><strong>${item.score}</strong> 分</td>
            <td>${item.accuracy}%</td>
            <td class="mono">${formatTime(item.elapsedSeconds)}</td>
            <td>${formatDate(item.createdAt)}</td>
            ${delCell}
          </tr>
        `;
      })
      .join("");

    container.innerHTML = `
      <table class="lb-table">
        <thead>
          <tr>
            <th>名次</th>
            <th style="text-align:left;">名字</th>
            <th>分數</th>
            <th>正確率</th>
            <th>用時</th>
            <th>日期</th>
            ${allowDelete ? "<th></th>" : ""}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  }

  /* ================================
     Modal 開關管理
     ================================ */
  function openModal(modalEl) {
    modalEl.classList.remove("hidden");
  }

  function closeModal(modalEl) {
    modalEl.classList.add("hidden");
  }

  function closeAllModals() {
    closeModal(el.timerModal);
    closeModal(el.resultModal);
    closeModal(el.leaderboardModal);
  }

  /* ================================
     事件綁定
     ================================ */
  function bindEvents() {
    // 題目輸入事件（事件委派）
    el.sheetGrid.addEventListener("focusin", (e) => {
      const target = e.target;
      if (!target.classList.contains("q-input")) return;
      target.closest(".q-cell")?.classList.add("active");
    });

    el.sheetGrid.addEventListener("focusout", (e) => {
      const target = e.target;
      if (!target.classList.contains("q-input")) return;
      target.closest(".q-cell")?.classList.remove("active");
    });

    el.sheetGrid.addEventListener("input", (e) => {
      const input = e.target;
      if (!input.classList.contains("q-input") || state.submitted) return;

      // 只允許數字
      const cleaned = input.value.replace(/\D+/g, "").slice(0, 3);
      if (input.value !== cleaned) {
        input.value = cleaned;
      }

      // 輸入第一個數字時自動啟動計時
      if (cleaned.length > 0 && state.timerStatus === "idle") {
        startTimer();
      }

      updateProgress();

      // 依正確答案位數自動跳題
      if (state.pendingJumpTimer) {
        clearTimeout(state.pendingJumpTimer);
        state.pendingJumpTimer = null;
      }

      if (state.autoAdvance && cleaned.length > 0) {
        const idx = Number(input.dataset.index);
        const q = state.questions[idx];
        const expectedLen = String(q.answer).length;
        if (cleaned.length >= expectedLen && idx < state.questions.length - 1) {
          // 稍微停頓 110ms 讓小朋友看到自己剛輸入的數字，再跳下一格
          state.pendingJumpTimer = setTimeout(() => {
            if (document.activeElement === input && !state.submitted) {
              jumpToNext(idx);
            }
          }, 110);
        }
      }
    });

    el.sheetGrid.addEventListener("keydown", (e) => {
      const input = e.target;
      if (!input.classList.contains("q-input") || state.submitted) return;
      const idx = Number(input.dataset.index);

      if (e.key === "Enter") {
        e.preventDefault();
        if (state.pendingJumpTimer) {
          clearTimeout(state.pendingJumpTimer);
          state.pendingJumpTimer = null;
        }
        if (idx < state.questions.length - 1) {
          jumpToNext(idx);
        } else {
          // 最後一題按 Enter：提示交卷按鈕
          el.btnSubmit.focus();
        }
      } else if (e.key === "Backspace" && input.value === "" && idx > 0) {
        e.preventDefault();
        focusQuestion(idx - 1, { selectAll: false, scroll: true });
      } else if (e.key === "ArrowRight" && idx < state.questions.length - 1) {
        e.preventDefault();
        focusQuestion(idx + 1, { selectAll: true, scroll: true });
      } else if (e.key === "ArrowLeft" && idx > 0) {
        e.preventDefault();
        focusQuestion(idx - 1, { selectAll: true, scroll: true });
      } else if (e.key === "ArrowDown") {
        const cols = window.innerWidth < 768 ? 2 : 5;
        if (idx + cols < state.questions.length) {
          e.preventDefault();
          focusQuestion(idx + cols, { selectAll: true, scroll: true });
        }
      } else if (e.key === "ArrowUp") {
        const cols = window.innerWidth < 768 ? 2 : 5;
        if (idx - cols >= 0) {
          e.preventDefault();
          focusQuestion(idx - cols, { selectAll: true, scroll: true });
        }
      }
    });

    // 開始 / 暫停 / 繼續
    el.btnStartPause.addEventListener("click", () => {
      if (state.submitted) return;
      if (state.timerStatus === "running") {
        pauseTimer();
      } else {
        startTimer();
        jumpToFirstEmpty();
      }
    });

    // 隨機出題
    el.btnShuffle.addEventListener("click", () => {
      const hasInput = getInputs().some((inp) => inp.value.trim() !== "");
      if (!state.submitted && hasInput) {
        const ok = confirm("目前已有作答內容，確定要重新隨機出 100 題嗎？");
        if (!ok) return;
      }
      startNewQuiz({ focusFirst: true });
    });

    // 列印
    el.btnPrint.addEventListener("click", () => window.print());

    // 自動跳題開關
    el.toggleAutoAdvance.addEventListener("change", () => {
      state.autoAdvance = el.toggleAutoAdvance.checked;
      safeSetStorage(STORAGE_KEYS.AUTO_ADVANCE, state.autoAdvance ? "1" : "0");
      el.bottomHint.textContent = state.autoAdvance
        ? "按 Enter 或輸入完自動跳下一題"
        : "目前為手動模式：按 Enter 跳下一題";
    });

    // 跳到未作答
    el.btnJumpEmpty.addEventListener("click", jumpToFirstEmpty);

    // 交卷
    const confirmAndSubmit = () => {
      if (state.submitted) return;
      const blankCount = getInputs().filter((inp) => inp.value.trim() === "").length;
      if (blankCount > 0) {
        const ok = confirm(`還有 ${blankCount} 題未作答，確定要現在交卷批改嗎？`);
        if (!ok) {
          jumpToFirstEmpty();
          return;
        }
      }
      finishQuiz("manual");
    };

    el.btnSubmit.addEventListener("click", confirmAndSubmit);
    el.btnSubmitFromBanner.addEventListener("click", confirmAndSubmit);

    // 批改後橫幅按鈕
    el.btnShowResultAgain.addEventListener("click", openResultModal);
    el.btnRetryNew.addEventListener("click", () => startNewQuiz({ focusFirst: true }));

    // 結果視窗按鈕
    el.btnSaveRecord.addEventListener("click", handleSaveRecord);
    el.playerNameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleSaveRecord();
      }
    });
    el.btnReviewSheet.addEventListener("click", () => {
      closeModal(el.resultModal);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    el.btnResultNewQuiz.addEventListener("click", () => startNewQuiz({ focusFirst: true }));

    // 速度榜視窗
    el.btnLeaderboard.addEventListener("click", () => {
      renderLeaderboard(el.standaloneLeaderboardWrap, { allowDelete: true, highlightId: state.lastSavedIdForHighlight });
      openModal(el.leaderboardModal);
    });

    el.standaloneLeaderboardWrap.addEventListener("click", (e) => {
      const btn = e.target.closest(".lb-del-btn");
      if (!btn) return;
      const id = btn.dataset.delId;
      if (!confirm("確定要刪除這筆速度榜紀錄嗎？")) return;
      const filtered = loadLeaderboard().filter((item) => item.id !== id);
      saveLeaderboard(filtered);
      renderLeaderboard(el.standaloneLeaderboardWrap, { allowDelete: true });
    });

    el.btnClearLeaderboard.addEventListener("click", () => {
      if (loadLeaderboard().length === 0) return;
      if (!confirm("確定要清除全部速度榜紀錄嗎？此動作無法復原。")) return;
      saveLeaderboard([]);
      renderLeaderboard(el.standaloneLeaderboardWrap, { allowDelete: true });
    });

    // 自訂時間視窗
    el.btnOpenTimerModal.addEventListener("click", () => {
      const m = Math.floor(state.totalSeconds / 60);
      const s = state.totalSeconds % 60;
      el.inputMinutes.value = String(m);
      el.inputSeconds.value = String(s);
      el.timerError.classList.add("hidden");
      updatePresetActive(state.totalSeconds);
      openModal(el.timerModal);
    });

    el.timerModal.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sec = Number(btn.dataset.seconds);
        el.inputMinutes.value = String(Math.floor(sec / 60));
        el.inputSeconds.value = String(sec % 60);
        el.timerError.classList.add("hidden");
        updatePresetActive(sec);
      });
    });

    const syncPresetHighlight = () => {
      const m = Math.max(0, parseInt(el.inputMinutes.value || "0", 10));
      const s = Math.max(0, parseInt(el.inputSeconds.value || "0", 10));
      updatePresetActive(m * 60 + s);
    };
    el.inputMinutes.addEventListener("input", syncPresetHighlight);
    el.inputSeconds.addEventListener("input", syncPresetHighlight);

    el.btnSaveTimer.addEventListener("click", () => {
      const m = Math.max(0, parseInt(el.inputMinutes.value || "0", 10) || 0);
      const s = Math.max(0, parseInt(el.inputSeconds.value || "0", 10) || 0);
      const total = Math.min(3600, m * 60 + s);

      if (total < 10) {
        el.timerError.classList.remove("hidden");
        return;
      }

      if (!state.submitted && state.timerStatus !== "idle") {
        const ok = confirm("套用新時間會重新開始倒數計時（題目與已填答案會保留），確定嗎？");
        if (!ok) return;
      }

      state.totalSeconds = total;
      safeSetStorage(STORAGE_KEYS.TIMER_SECONDS, String(total));
      if (!state.submitted) {
        resetTimer(total);
      }
      closeModal(el.timerModal);
    });

    // 關閉 Modal（按鈕與點擊背景）
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.close;
        const target = document.getElementById(id);
        if (target) closeModal(target);
      });
    });

    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) closeModal(backdrop);
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAllModals();
    });
  }

  function updatePresetActive(sec) {
    el.timerModal.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.seconds) === sec);
    });
  }

  /* ================================
     初始化
     ================================ */
  function init() {
    // 讀取偏好設定
    const savedTimer = parseInt(safeGetStorage(STORAGE_KEYS.TIMER_SECONDS, ""), 10);
    if (!Number.isNaN(savedTimer) && savedTimer >= 10 && savedTimer <= 3600) {
      state.totalSeconds = savedTimer;
    } else {
      state.totalSeconds = DEFAULT_TIMER_SECONDS;
    }

    const savedAuto = safeGetStorage(STORAGE_KEYS.AUTO_ADVANCE, "1");
    state.autoAdvance = savedAuto !== "0";
    el.toggleAutoAdvance.checked = state.autoAdvance;
    el.bottomHint.textContent = state.autoAdvance
      ? "按 Enter 或輸入完自動跳下一題"
      : "目前為手動模式：按 Enter 跳下一題";

    bindEvents();
    startNewQuiz({ focusFirst: false });
  }

  init();
})();
