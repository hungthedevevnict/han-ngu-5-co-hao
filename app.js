// Cô Hảo · ICC — Giáo trình Hán ngữ 5 Interactive Learning App
(function () {
  const LS_KEY = "co_hao_hn5_state_v1";

  const state = {
    lessonSlug: "bai-3",
    activeTab: "vocab",
    gameTab: "match",
    sgkTab: "ex1",
    vocabQuery: "",
    fcIndex: 0,
    fcFlipped: false,
    fcOnlyUnlearned: false,
    showPinyin: true,
    showVi: true,
    textMode: "dialogue", // 'dialogue' | 'original'
    autoplayTimer: null,
    // Match game runtime
    matchSetIdx: 0,
    matchLeftSel: null,
    matchRightSel: null,
    matchSolved: new Set(),
    matchRightOrder: [],
    // Sentence builder runtime
    sbPlaced: {}, // idx -> array of token indices
    // Order paragraph runtime
    ordPlaced: {}, // pIdx -> array of keys
    // Persistent student state
    persisted: loadPersisted()
  };

  function loadPersisted() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return {
      studentName: "",
      studentClass: "",
      knownWords: {}, // "bai-3:1": true
      completedLessons: {}, // "bai-3": { score: 9, total: 10 }
      mistakes: [] // { id, lesson, source, question, correct, explain, ts }
    };
  }

  function savePersisted() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state.persisted)); } catch (e) {}
    updateGlobalCounters();
  }

  // ---- Real Pre-Generated AI MP3 Player + Sound Effects (100% Reliable) ----
  let activeAudio = null;
  let audioCtx = null;

  function getAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  window.playSfx = function (type) {
    try {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const playTone = (freq, start, dur, wave = "sine", gainVal = 0.16) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(freq, now + start);
        g.gain.setValueAtTime(0.001, now + start);
        g.gain.exponentialRampToValueAtTime(gainVal, now + start + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.02);
      };
      if (type === "correct") {
        playTone(587.33, 0, 0.12, "triangle", 0.18);   // D5
        playTone(880.0, 0.09, 0.22, "triangle", 0.2); // A5
      } else if (type === "wrong") {
        playTone(220.0, 0, 0.12, "sawtooth", 0.11);
        playTone(174.6, 0.11, 0.18, "sawtooth", 0.11);
      } else if (type === "win") {
        playTone(523.25, 0, 0.12, "triangle", 0.18);
        playTone(659.25, 0.11, 0.12, "triangle", 0.18);
        playTone(783.99, 0.22, 0.14, "triangle", 0.2);
        playTone(1046.5, 0.34, 0.32, "triangle", 0.22);
      }
    } catch (e) {}
  };

  let zhVoice = null;
  function pickVoice() {
    if (!("speechSynthesis" in window)) return;
    const voices = window.speechSynthesis.getVoices();
    zhVoice =
      voices.find(v => /zh[-_]CN/i.test(v.lang) && /Ting|Xiaoxiao|Google|Sinji|Natural/i.test(v.name)) ||
      voices.find(v => /zh[-_]CN/i.test(v.lang)) ||
      voices.find(v => /^zh/i.test(v.lang)) ||
      null;
  }
  if ("speechSynthesis" in window) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }

  window.speakCN = function (text, rate = 1.0, onEnd = null) {
    stopSpeak();
    const clean = String(text || "").trim();
    const map = window.HAN_NGU_5_AUDIO_MAP || {};
    const mp3Url = map[clean];
    if (mp3Url) {
      const audio = new Audio(mp3Url);
      activeAudio = audio;
      if (rate && rate !== 1.0) audio.playbackRate = Math.max(0.7, Math.min(1.4, rate));
      if (onEnd) {
        audio.onended = () => {
          if (activeAudio === audio) activeAudio = null;
          onEnd();
        };
      }
      audio.onerror = () => {
        fallbackTTS(clean, rate, onEnd);
      };
      audio.play().catch(() => fallbackTTS(clean, rate, onEnd));
      return;
    }
    fallbackTTS(clean, rate, onEnd);
  };

  function fallbackTTS(text, rate, onEnd) {
    if (!("speechSynthesis" in window)) {
      if (onEnd) onEnd();
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    if (zhVoice) u.voice = zhVoice;
    u.rate = rate || 0.92;
    if (onEnd) u.onend = onEnd;
    window.speechSynthesis.speak(u);
  }

  window.stopSpeak = function () {
    if (state.autoplayTimer) {
      clearTimeout(state.autoplayTimer);
      state.autoplayTimer = null;
    }
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch (e) {}
      activeAudio = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  };

  // ---- Mistake Notebook (Sổ lỗi sai) ----
  function addMistake(source, question, correct, explain) {
    const lesson = getLesson();
    const key = `${lesson.slug}|${question}`;
    if (state.persisted.mistakes.some(m => m.key === key)) return;
    state.persisted.mistakes.unshift({
      key,
      lesson: `Bài ${lesson.num}: ${lesson.cnTitle}`,
      source,
      question,
      correct,
      explain,
      ts: new Date().toLocaleDateString("vi-VN")
    });
    savePersisted();
  }

  window.removeMistake = function (idx) {
    state.persisted.mistakes.splice(idx, 1);
    savePersisted();
    renderMistakesModal();
  };

  window.clearAllMistakes = function () {
    if (!confirm("Xoá toàn bộ câu trong Sổ lỗi sai?")) return;
    state.persisted.mistakes = [];
    savePersisted();
    renderMistakesModal();
  };

  function getLesson() {
    return window.HAN_NGU_5_LESSONS[state.lessonSlug];
  }

  function getAllWords(lesson) {
    const list = [];
    lesson.vocabGroups.forEach((g, gi) => {
      g.words.forEach(w => list.push({ ...w, groupTitle: g.title, groupIdx: gi }));
    });
    return list;
  }

  function escHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escJs(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, " ");
  }

  // ---- Global Counters & Modals ----
  function updateGlobalCounters() {
    const errCount = state.persisted.mistakes.length;
    const navC = document.getElementById("nav-err-count");
    const heroC = document.getElementById("hero-err-count");
    if (navC) navC.textContent = errCount;
    if (heroC) heroC.textContent = errCount;

    const doneCount = Object.keys(state.persisted.completedLessons).length;
    const doneEl = document.getElementById("stat-done");
    if (doneEl) doneEl.textContent = doneCount;

    const lbl = document.getElementById("hero-student-label");
    if (lbl) {
      if (state.persisted.studentName) {
        lbl.textContent = `${state.persisted.studentName}${state.persisted.studentClass ? " · " + state.persisted.studentClass : ""}`;
      } else {
        lbl.textContent = "Nhập tên & lớp";
      }
    }
  }

  window.scrollToTop = function () {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  window.jumpToSection = function (id, tab) {
    if (tab) {
      state.activeTab = tab;
      renderApp();
    }
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  window.openProfileModal = function () {
    document.getElementById("inp-student-name").value = state.persisted.studentName || "";
    document.getElementById("inp-student-class").value = state.persisted.studentClass || "";
    document.getElementById("modal-profile").classList.add("open");
  };

  window.saveProfile = function () {
    state.persisted.studentName = document.getElementById("inp-student-name").value.trim();
    state.persisted.studentClass = document.getElementById("inp-student-class").value.trim();
    savePersisted();
    closeModals();
  };

  window.openMistakeModal = function () {
    renderMistakesModal();
    document.getElementById("modal-mistakes").classList.add("open");
  };

  function renderMistakesModal() {
    const box = document.getElementById("mistakes-list");
    const list = state.persisted.mistakes;
    if (!list.length) {
      box.innerHTML = `<div class="card" style="text-align:center;background:var(--green-soft);border-color:var(--green)">
        <div style="font-size:26px">🎉</div>
        <div style="font-weight:700;color:var(--green)">Tuyệt vời! Sổ lỗi sai đang trống.</div>
        <div class="muted" style="font-size:13px">Khi bạn làm sai câu nào, hệ thống sẽ tự ghi lại tại đây để bạn ôn kỹ hơn.</div>
      </div>`;
      return;
    }
    box.innerHTML = list.map((m, i) => `
      <div class="q-card" style="border-left:4px solid var(--red)">
        <div class="flex-between">
          <span style="font-size:12px;font-weight:700;color:var(--royal)">${escHtml(m.lesson)} · ${escHtml(m.source)}</span>
          <button class="btn-outline" style="padding:3px 9px;font-size:12px" onclick="removeMistake(${i})">✓ Đã thuộc</button>
        </div>
        <div class="mt-8" style="font-weight:700">${escHtml(m.question)}</div>
        <div class="mt-8" style="color:var(--green);font-weight:700">✓ Đáp án đúng: ${escHtml(m.correct)}</div>
        ${m.explain ? `<div class="muted" style="font-size:12.5px;margin-top:4px">${escHtml(m.explain)}</div>` : ""}
      </div>
    `).join("");
  }

  window.openCatalogModal = function () {
    const grid = document.getElementById("catalog-grid");
    grid.innerHTML = window.HAN_NGU_5_CATALOG.map(c => {
      const done = !!state.persisted.completedLessons[c.slug];
      return `
        <div class="cat-card ${c.ready ? "ready" : ""}" onclick="selectLesson('${c.slug}', true)">
          <div class="flex-between">
            <span style="font-weight:800;color:var(--red);font-size:12.5px">BÀI ${c.num} · Trang ${c.page}</span>
            ${c.ready ? `<span class="badge-ready">${done ? "✓ Đã xong" : "● Sẵn sàng"}</span>` : `<span class="badge-soon">Sắp cập nhật</span>`}
          </div>
          <div style="font-size:20px;font-weight:800;color:var(--navy-dark);margin-top:6px">${escHtml(c.cn)}</div>
          <div class="muted" style="font-size:12.5px">${escHtml(c.py)}</div>
          <div style="font-size:13.5px;font-weight:600;margin-top:4px">${escHtml(c.vi)}</div>
        </div>
      `;
    }).join("");
    document.getElementById("modal-catalog").classList.add("open");
  };

  window.closeModals = function () {
    document.querySelectorAll(".modal-backdrop").forEach(m => m.classList.remove("open"));
  };

  // ---- Lesson Strip ----
  function renderLessonStrip() {
    const strip = document.getElementById("lesson-strip");
    strip.innerHTML = window.HAN_NGU_5_CATALOG.map(c => {
      const active = c.slug === state.lessonSlug ? "active" : "";
      const soon = !c.ready ? "soon" : "";
      const done = state.persisted.completedLessons[c.slug] ? `<span class="dot-done"></span>` : "";
      return `<button class="lesson-pill ${active} ${soon}" onclick="selectLesson('${c.slug}', false)">
        ${done} Bài ${c.num} ${escHtml(c.cn)}
      </button>`;
    }).join("");
  }

  window.selectLesson = function (slug, fromModal) {
    if (fromModal) closeModals();
    const cat = window.HAN_NGU_5_CATALOG.find(c => c.slug === slug);
    if (!cat) return;
    if (!cat.ready) {
      alert(`Bài ${cat.num}: ${cat.cn} (${cat.vi}) sẽ sớm được cập nhật theo lộ trình nhé!`);
      return;
    }
    stopSpeak();
    state.lessonSlug = slug;
    state.activeTab = "vocab";
    state.gameTab = "match";
    state.sgkTab = "ex1";
    state.vocabQuery = "";
    state.fcIndex = 0;
    state.fcFlipped = false;
    state.matchSetIdx = 0;
    state.matchRightOrder = [];
    state.matchSolved = new Set();
    state.matchLeftSel = null;
    state.matchRightSel = null;
    state.sbPlaced = {};
    state.ordPlaced = {};
    renderLessonStrip();
    renderApp();
    window.location.hash = slug;
    const area = document.getElementById("lesson-area");
    if (area) area.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  window.setTab = function (tab) {
    stopSpeak();
    state.activeTab = tab;
    if (tab === "games" && state.gameTab === "match" && !state.matchRightOrder.length) {
      initMatchGame();
    }
    renderApp();
  };

  // ---- Main Renderer ----
  function renderApp() {
    const lesson = getLesson();
    if (!lesson) return;
    const root = document.getElementById("app-root");

    const tabs = [
      { id: "vocab", label: "Từ vựng" },
      { id: "flashcard", label: "Flashcard" },
      { id: "games", label: "Trò chơi & Dịch" },
      { id: "video", label: "🎬 Video bài khoá" },
      { id: "grammar", label: "Ngữ pháp" },
      { id: "para", label: "Luyện dịch đoạn" },
      { id: "sgk", label: "Bài tập SGK" },
      { id: "test", label: "Kiểm tra" }
    ];

    const doneInfo = state.persisted.completedLessons[lesson.slug];
    const catIdx = window.HAN_NGU_5_CATALOG.findIndex(c => c.slug === lesson.slug);
    const nextCat = window.HAN_NGU_5_CATALOG[catIdx + 1];
    const totalReadyWords = Object.values(window.HAN_NGU_5_LESSONS).reduce((acc, l) => acc + getAllWords(l).length, 0);
    const statW = document.getElementById("stat-words");
    if (statW) {
      statW.textContent = totalReadyWords;
      const lbl = statW.nextElementSibling;
      if (lbl) lbl.textContent = `từ mới đã mở`;
    }

    let tabHtml = "";
    if (state.activeTab === "vocab") tabHtml = renderVocabTab(lesson);
    else if (state.activeTab === "flashcard") tabHtml = renderFlashcardTab(lesson);
    else if (state.activeTab === "games") tabHtml = renderGamesTab(lesson);
    else if (state.activeTab === "video") tabHtml = renderVideoTab(lesson);
    else if (state.activeTab === "grammar") tabHtml = renderGrammarTab(lesson);
    else if (state.activeTab === "para") tabHtml = renderParaTab(lesson);
    else if (state.activeTab === "sgk") tabHtml = renderSgkTab(lesson);
    else if (state.activeTab === "test") tabHtml = renderTestTab(lesson);

    root.innerHTML = `
      <!-- LESSON HEADER CARD -->
      <div class="lesson-hero-card">
        <div>
          <span class="lesson-badge">汉语教程 5 · BÀI ${lesson.num}</span>
          ${doneInfo ? `<span class="badge-ready" style="margin-left:8px">✓ Đã hoàn thành (${doneInfo.score}/${doneInfo.total})</span>` : ""}
          <div class="lesson-cn-title">${escHtml(lesson.cnTitle)}</div>
          <div class="lesson-sub-title">${escHtml(lesson.pinyinTitle)} &nbsp;·&nbsp; ${escHtml(lesson.viTitle)}</div>
          <div class="lesson-quick-row">
            <button class="btn-navy" onclick="setTab('video')">🎬 Xem Video AI đối thoại</button>
            <button class="btn-outline" onclick="setTab('games')">🎮 Trò chơi từ vựng</button>
            <button class="btn-outline" onclick="setTab('sgk')">📝 Bài tập SGK</button>
          </div>
        </div>
        <div class="lesson-visual-panel">
          <img src="${lesson.heroImage}" alt="${escHtml(lesson.cnTitle)}" />
          <div class="lesson-visual-actions">
            <button class="btn-outline" onclick="openCatalogModal()">☰ Tất cả 11 bài</button>
            ${nextCat ? `<button class="btn-navy" onclick="selectLesson('${nextCat.slug}', false)">Bài ${nextCat.num}: ${escHtml(nextCat.cn)} →</button>` : ""}
          </div>
        </div>
      </div>

      <!-- TAB BAR -->
      <div class="tabs-bar">
        ${tabs.map(t => `<button class="tab-btn ${state.activeTab === t.id ? "active" : ""}" onclick="setTab('${t.id}')">${t.label}</button>`).join("")}
      </div>

      <!-- OBJECTIVE -->
      <div class="objective-banner">
        <strong>Mục tiêu Bài ${lesson.num}:</strong> ${escHtml(lesson.objective)}
      </div>

      <!-- ACTIVE TAB CONTENT -->
      <div id="tab-content">${tabHtml}</div>
    `;
  }

  // =========================================================================
  // TAB 1: TỪ VỰNG
  // =========================================================================
  function renderVocabTab(lesson) {
    const q = state.vocabQuery.trim().toLowerCase();
    let totalShown = 0;

    const groupsHtml = lesson.vocabGroups.map(g => {
      const filtered = g.words.filter(w => {
        if (!q) return true;
        return (
          w.hanzi.includes(q) ||
          w.py.toLowerCase().includes(q) ||
          w.vi.toLowerCase().includes(q) ||
          w.hv.toLowerCase().includes(q)
        );
      });
      totalShown += filtered.length;
      if (!filtered.length) return "";
      return `
        <div class="vocab-group-banner" style="border-top:4px solid ${g.themeColor || "var(--royal)"}">
          <img src="${g.banner || g.thumb}" alt="${escHtml(g.title)}" />
          <div class="vocab-group-banner-body">
            <div class="vocab-group-banner-title">${escHtml(g.title)}</div>
            <div class="vocab-group-banner-desc">${escHtml(g.desc || "")}</div>
          </div>
        </div>
        <div class="vocab-list">
          ${filtered.map(w => `
            <div class="vocab-row">
              <button class="spk-btn" title="Nghe từ vựng" onclick="speakCN('${escJs(w.hanzi)}')">🔊</button>
              <div class="vocab-word-box">
                ${w.img
                  ? `<img class="vocab-thumb" src="${w.img}" alt="${escHtml(w.hanzi)}" onclick="speakCN('${escJs(w.hanzi)}')" />`
                  : `<div class="vocab-icon-big" onclick="speakCN('${escJs(w.hanzi)}')">${w.icon}</div>`}
                <div>
                  <div class="vocab-hanzi" onclick="speakCN('${escJs(w.hanzi)}')">${escHtml(w.hanzi)}</div>
                  <div class="vocab-py">${escHtml(w.py)}</div>
                </div>
              </div>
              <div>
                <div class="vocab-meaning">${escHtml(w.vi)}</div>
                <div class="vocab-meta">${escHtml(w.pos)} · Hán Việt: <em>${escHtml(w.hv)}</em></div>
                <span class="vocab-coll">Cụm: ${escHtml(w.coll)}</span>
              </div>
              <div class="vocab-ex-col">
                <button class="spk-btn" title="Nghe câu ví dụ" onclick="speakCN('${escJs(w.exCn)}')">🔊</button>
                <div>
                  <div class="vocab-ex-cn">${escHtml(w.exCn)}</div>
                  <div class="vocab-ex-py">${escHtml(w.exPy)}</div>
                  <div class="vocab-ex-vi">${escHtml(w.exVi)}</div>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      `;
    }).join("");

    return `
      <div class="vocab-toolbar">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <button class="btn-navy" onclick="playAllVocab()">🔊 Nghe tất cả từ vựng</button>
          <button class="btn-outline" onclick="stopSpeak()">⏹ Dừng đọc</button>
          <span class="muted" style="font-size:13px">Bấm vào từng từ hoặc nút 🔊 ở ví dụ để nghe phát âm chuẩn.</span>
        </div>
        <input class="vocab-search" placeholder="🔍 Tìm chữ Hán, Pinyin, nghĩa Việt..." value="${escHtml(state.vocabQuery)}"
               oninput="onVocabSearch(this.value)" />
      </div>
      ${totalShown ? groupsHtml : `<div class="card">Không tìm thấy từ vựng khớp với "<strong>${escHtml(state.vocabQuery)}</strong>".</div>`}
    `;
  }

  window.onVocabSearch = function (val) {
    state.vocabQuery = val;
    renderApp();
    const inp = document.querySelector(".vocab-search");
    if (inp) { inp.focus(); inp.setSelectionRange(val.length, val.length); }
  };

  window.playAllVocab = function () {
    stopSpeak();
    const words = getAllWords(getLesson());
    let i = 0;
    function next() {
      if (i >= words.length) return;
      speakCN(words[i].hanzi, 0.88, () => {
        i++;
        state.autoplayTimer = setTimeout(next, 550);
      });
    }
    next();
  };

  // =========================================================================
  // TAB 2: FLASHCARD
  // =========================================================================
  function renderFlashcardTab(lesson) {
    const all = getAllWords(lesson);
    const knownCount = all.filter(w => state.persisted.knownWords[`${lesson.slug}:${w.id}`]).length;
    const pool = state.fcOnlyUnlearned
      ? all.filter(w => !state.persisted.knownWords[`${lesson.slug}:${w.id}`])
      : all;

    if (!pool.length) {
      return `<div class="card" style="text-align:center;padding:36px">
        <div style="font-size:40px">🎉</div>
        <h3 class="text-green mt-8">Bạn đã thuộc toàn bộ ${all.length} từ mới Bài ${lesson.num}!</h3>
        <button class="btn-navy mt-16" onclick="toggleFcFilter(false)">Xem lại tất cả thẻ</button>
      </div>`;
    }

    if (state.fcIndex >= pool.length) state.fcIndex = 0;
    const w = pool[state.fcIndex];
    const isKnown = !!state.persisted.knownWords[`${lesson.slug}:${w.id}`];

    return `
      <div class="fc-wrap">
        <div class="flex-between card" style="padding:12px 16px">
          <div style="font-weight:700;color:var(--navy-dark)">Tiến độ thuộc từ: <span class="text-green">${knownCount}/${all.length}</span></div>
          <div style="display:flex;gap:8px">
            <button class="btn-outline" onclick="toggleFcFilter(${!state.fcOnlyUnlearned})">
              ${state.fcOnlyUnlearned ? "📋 Hiện tất cả" : "🎯 Chỉ ôn từ chưa thuộc"}
            </button>
            <button class="btn-outline" onclick="fcShuffle()">🔀 Trộn ngẫu nhiên</button>
          </div>
        </div>

        <div class="muted" style="font-size:13px">Thẻ <strong>${state.fcIndex + 1} / ${pool.length}</strong> · Bấm vào thẻ để lật xem nghĩa &amp; ví dụ</div>

        <div class="fc-scene" onclick="fcFlip()">
          <div class="fc-card ${state.fcFlipped ? "flipped" : ""}">
            <div class="fc-face">
              ${w.img
                ? `<img src="${w.img}" alt="${escHtml(w.hanzi)}" style="width:150px;height:105px;object-fit:cover;border-radius:14px;border:2px solid var(--border);margin-bottom:6px" />`
                : `<div style="font-size:48px">${w.icon}</div>`}
              <div class="fc-hanzi" style="font-size:46px;margin:4px 0">${escHtml(w.hanzi)}</div>
              <div class="muted" style="font-size:13.5px">${escHtml(w.pos)} ${isKnown ? " · ✅ Đã thuộc" : ""}</div>
              <button class="btn-outline mt-12" onclick="event.stopPropagation(); speakCN('${escJs(w.hanzi)}')">🔊 Nghe phát âm</button>
            </div>
            <div class="fc-face fc-back">
              <div style="font-size:28px;font-weight:800;color:var(--navy-dark)">${escHtml(w.hanzi)} <span style="font-size:19px;color:var(--royal);font-weight:600">${escHtml(w.py)}</span></div>
              <div style="font-size:19px;font-weight:800;color:var(--red);margin:6px 0 4px">${escHtml(w.vi)}</div>
              <div class="muted" style="font-size:13.5px">Hán Việt: <em>${escHtml(w.hv)}</em></div>
              <span class="vocab-coll" style="margin-top:6px">Cụm: ${escHtml(w.coll)}</span>
              <div class="card mt-12" style="width:100%;text-align:left;padding:10px 14px;margin-bottom:0;background:#FFF">
                <div style="font-weight:700;font-size:16px;color:var(--navy-dark)">${escHtml(w.exCn)}</div>
                <div class="muted" style="font-size:13.5px">${escHtml(w.exVi)}</div>
              </div>
              <button class="btn-outline mt-12" onclick="event.stopPropagation(); speakCN('${escJs(w.exCn)}')">🔊 Nghe câu ví dụ</button>
            </div>
          </div>
        </div>

        <div class="fc-controls">
          <button class="btn-outline" onclick="fcMove(-1)">← Thẻ trước</button>
          <button class="btn-outline" style="border-color:var(--red);color:var(--red)" onclick="fcMark(${w.id}, false)">🔁 Cần ôn thêm</button>
          <button class="btn-navy" style="background:var(--green)" onclick="fcMark(${w.id}, true)">✅ Đã thuộc</button>
          <button class="btn-outline" onclick="fcMove(1)">Thẻ sau →</button>
        </div>
      </div>
    `;
  }

  window.fcFlip = function () { state.fcFlipped = !state.fcFlipped; renderApp(); };
  window.fcMove = function (d) { state.fcIndex = (state.fcIndex + d + 1000) % 1000; state.fcFlipped = false; renderApp(); };
  window.fcShuffle = function () {
    const all = getAllWords(getLesson());
    state.fcIndex = Math.floor(Math.random() * all.length);
    state.fcFlipped = false;
    renderApp();
  };
  window.toggleFcFilter = function (flag) { state.fcOnlyUnlearned = flag; state.fcIndex = 0; state.fcFlipped = false; renderApp(); };
  window.fcMark = function (id, known) {
    const key = `${state.lessonSlug}:${id}`;
    if (known) state.persisted.knownWords[key] = true;
    else delete state.persisted.knownWords[key];
    savePersisted();
    state.fcFlipped = false;
    state.fcIndex++;
    renderApp();
  };

  // =========================================================================
  // TAB 3: TRÒ CHƠI TỪ VỰNG & LUYỆN DỊCH
  // =========================================================================
  function getCurrentMatchSet() {
    const sets = getLesson().games.matchSets;
    return sets[state.matchSetIdx] || sets[0];
  }

  function initMatchGame(setIdx) {
    if (typeof setIdx === "number") state.matchSetIdx = setIdx;
    const pairs = getCurrentMatchSet().pairs;
    state.matchSolved = new Set();
    state.matchLeftSel = null;
    state.matchRightSel = null;
    state.matchRightOrder = [...pairs].sort(() => Math.random() - 0.5);
  }

  window.selectMatchSet = function (idx) {
    initMatchGame(idx);
    renderApp();
  };

  window.setGameTab = function (gt) {
    state.gameTab = gt;
    if (gt === "match" && !state.matchRightOrder.length) initMatchGame();
    renderApp();
  };

  function renderGamesTab(lesson) {
    const gTabs = [
      { id: "match", label: "🎮 1. Ghép từ nhớ nghĩa (Có âm thanh)" },
      { id: "nuance", label: `🎯 2. Thử thách đa dạng Bài ${lesson.num} (10 câu)` },
      { id: "builder", label: "🧩 3. Sắp xếp thành câu" },
      { id: "translate", label: "⚔️ 4. Đấu trường Dịch Việt → Trung" }
    ];

    let inner = "";
    if (state.gameTab === "match") {
      if (!state.matchRightOrder.length) initMatchGame();
      const curSet = getCurrentMatchSet();
      const pairs = curSet.pairs;
      const done = state.matchSolved.size === pairs.length;
      inner = `
        <div class="card">
          <div class="flex-between">
            <div>
              <h3 style="color:var(--navy-dark)">🎮 Trò chơi Ghép từ nhanh — Nhớ nghĩa từ mới Bài ${lesson.num}</h3>
              <p class="muted" style="font-size:13.5px">Bấm 1 thẻ tiếng Trung (trái) rồi ghép với nghĩa/vế tương ứng (phải). Có âm thanh vui nhộn khi ghép Đúng / Sai và đọc phát âm chuẩn!</p>
            </div>
            <div style="display:flex;gap:8px;align-items:center">
              <span style="font-weight:800;color:var(--green)">Đã ghép: ${state.matchSolved.size}/${pairs.length}</span>
              <button class="btn-outline" onclick="resetMatchGame()">🔄 Chơi lại</button>
            </div>
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            ${lesson.games.matchSets.map((ms, idx) => `
              <button class="btn-outline" style="${state.matchSetIdx === idx ? "background:var(--royal);color:#FFF;border-color:var(--royal)" : ""}"
                      onclick="selectMatchSet(${idx})">${escHtml(ms.title)}</button>
            `).join("")}
          </div>

          ${done ? `<div class="explain-box mt-12" style="background:var(--green-soft);border-color:var(--green);color:var(--green);font-weight:700">
            🎉 Quá đỉnh! Bạn đã ghép đúng toàn bộ ${pairs.length} cặp của "${escHtml(curSet.title)}"! Thử chuyển sang mức tiếp theo nhé!
          </div>` : ""}

          <div class="match-grid mt-16">
            <div class="match-col">
              ${pairs.map(p => {
                const m = state.matchSolved.has(p.id);
                const sel = state.matchLeftSel === p.id;
                return `<button id="ml-${p.id}" class="match-tile ${m ? "matched" : sel ? "selected" : ""}"
                        onclick="pickMatch('L', ${p.id})">
                  ${m ? "✅ " : ""}<span style="font-size:18px">${escHtml(p.left)}</span>
                </button>`;
              }).join("")}
            </div>
            <div class="match-col">
              ${state.matchRightOrder.map(p => {
                const m = state.matchSolved.has(p.id);
                const sel = state.matchRightSel === p.id;
                return `<button id="mr-${p.id}" class="match-tile ${m ? "matched" : sel ? "selected" : ""}"
                        onclick="pickMatch('R', ${p.id})">
                  ${m ? "✅ " : ""}<span style="font-size:16px">${escHtml(p.right)}</span>
                </button>`;
              }).join("")}
            </div>
          </div>
        </div>
      `;
    } else if (state.gameTab === "nuance") {
      inner = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">🎯 Thử thách tổng hợp kiến thức Bài ${lesson.num} (10 câu đa dạng 4 thể loại)</h3>
          <p class="muted" style="font-size:13.5px">Bám sát 100% từ vựng &amp; ngữ pháp đã học đến Bài ${lesson.num}: <strong>Dịch Việt → Trung · Đục lỗ điền từ · Tìm câu sửa đúng · Phân biệt từ</strong>. Câu sai tự động lưu vào Sổ lỗi sai!</p>
        </div>
        ${lesson.games.nuanceQuiz.map((q, qi) => `
          <div class="q-card" id="nq-${qi}">
            <div class="q-title">
              ${q.tag ? `<span class="q-tag-pill">${escHtml(q.tag)}</span>` : ""}
              Câu ${qi + 1}: ${escHtml(q.q)}
            </div>
            <div class="opt-grid">
              ${q.opts.map((o, oi) => `<button class="opt-btn" onclick="answerNuance(${qi}, ${oi}, this)">${String.fromCharCode(65 + oi)}. ${escHtml(o)}</button>`).join("")}
            </div>
            <div class="explain-box hidden" id="nq-exp-${qi}"></div>
          </div>
        `).join("")}
      `;
    } else if (state.gameTab === "builder") {
      inner = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">🧩 Sắp xếp mảnh ghép thành câu Hán ngữ 5 chuẩn</h3>
          <p class="muted" style="font-size:13.5px">Bấm lần lượt vào các mảnh từ tiếng Trung để ghép đúng trật tự câu theo nghĩa tiếng Việt. Bấm vào mảnh đã đặt để gỡ ra.</p>
        </div>
        ${lesson.games.sentenceBuilder.map((sb, si) => {
          const placed = state.sbPlaced[si] || [];
          // deterministic shuffle per sentence
          const order = sb.tokens.map((t, ti) => ({ t, ti })).sort((a, b) => ((a.ti * 7 + si * 3) % 11) - ((b.ti * 7 + si * 3) % 11));
          return `
            <div class="q-card">
              <div class="q-title">Câu ${si + 1}: <span style="color:var(--royal)">${escHtml(sb.vi)}</span></div>
              <div class="chip-zone">
                ${placed.length
                  ? placed.map((ti, pos) => `<span class="word-chip placed" onclick="sbRemove(${si}, ${pos})">${escHtml(sb.tokens[ti])}</span>`).join("")
                  : `<span class="muted" style="font-size:13px">Bấm các mảnh từ bên dưới để xếp câu...</span>`}
              </div>
              <div class="chip-bank">
                ${order.map(o => `<span class="word-chip ${placed.includes(o.ti) ? "used" : ""}" onclick="sbAdd(${si}, ${o.ti})">${escHtml(o.t)}</span>`).join("")}
              </div>
              <div class="mt-8" style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn-navy" onclick="sbCheck(${si})">✓ Kiểm tra</button>
                <button class="btn-outline" onclick="sbReset(${si})">↺ Xếp lại</button>
                <button class="btn-outline" onclick="speakCN('${escJs(sb.answer)}')">🔊 Nghe câu chuẩn</button>
              </div>
              <div id="sb-res-${si}" class="explain-box hidden"></div>
            </div>
          `;
        }).join("")}
      `;
    } else if (state.gameTab === "translate") {
      inner = `
        <div class="card" style="border-left:4px solid var(--purple)">
          <h3 style="color:var(--purple)">⚔️ Đấu trường Dịch Việt → Trung (8 câu thực chiến)</h3>
          <p class="muted" style="font-size:13.5px">Gõ bản dịch tiếng Trung của bạn (hoặc bấm vào các cụm từ gợi ý để lắp nhanh vào ô nhập), sau đó bấm <strong>So sánh đáp án chuẩn</strong> để tự chấm và nghe phát âm!</p>
        </div>
        ${lesson.games.translationBattle.map((tr, ti) => `
          <div class="q-card">
            <div class="q-title">Câu ${ti + 1}: ${escHtml(tr.vi)}</div>
            <div class="chip-bank">
              <span class="muted" style="font-size:12px;align-self:center">Từ gợi ý (bấm để chèn):</span>
              ${tr.hints.map(h => `<span class="wb-tag" style="font-size:12.5px" onclick="insertHint('tr-inp-${ti}', '${escJs(h)}')">${escHtml(h)}</span>`).join("")}
            </div>
            <input id="tr-inp-${ti}" class="text-input" placeholder="Gõ bản dịch tiếng Trung của bạn tại đây..." />
            <div class="mt-8" style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn-navy" style="background:var(--purple)" onclick="revealTrans(${ti})">👁 So sánh đáp án chuẩn</button>
              <button class="btn-outline" onclick="speakCN('${escJs(tr.modelCn)}')">🔊 Nghe mẫu</button>
            </div>
            <div id="tr-ans-${ti}" class="explain-box hidden" style="background:var(--purple-soft);border-color:var(--purple)">
              <div style="font-weight:800;font-size:15.5px;color:var(--navy-dark)">${escHtml(tr.modelCn)}</div>
              <div class="muted" style="font-size:12.5px">${escHtml(tr.modelPy)}</div>
            </div>
          </div>
        `).join("")}
      `;
    }

    return `
      <div class="subtabs">
        ${gTabs.map(g => `<button class="subtab-btn ${state.gameTab === g.id ? "active" : ""}" onclick="setGameTab('${g.id}')">${g.label}</button>`).join("")}
      </div>
      ${inner}
    `;
  }

  window.resetMatchGame = function () { initMatchGame(state.matchSetIdx); renderApp(); };
  window.pickMatch = function (side, id) {
    if (state.matchSolved.has(id)) return;
    if (side === "L") state.matchLeftSel = id;
    else state.matchRightSel = id;

    if (state.matchLeftSel && state.matchRightSel) {
      const pairs = getCurrentMatchSet().pairs;
      if (state.matchLeftSel === state.matchRightSel) {
        const pair = pairs.find(p => p.id === id);
        state.matchSolved.add(id);
        state.matchLeftSel = null;
        state.matchRightSel = null;
        const allDone = state.matchSolved.size === pairs.length;
        playSfx(allDone ? "win" : "correct");
        if (pair && pair.speak) setTimeout(() => speakCN(pair.speak), 180);
        renderApp();
      } else {
        playSfx("wrong");
        const lEl = document.getElementById(`ml-${state.matchLeftSel}`);
        const rEl = document.getElementById(`mr-${state.matchRightSel}`);
        if (lEl) lEl.classList.add("wrong");
        if (rEl) rEl.classList.add("wrong");
        setTimeout(() => {
          state.matchLeftSel = null;
          state.matchRightSel = null;
          renderApp();
        }, 380);
      }
    } else {
      renderApp();
    }
  };

  window.answerNuance = function (qi, oi, btn) {
    const q = getLesson().games.nuanceQuiz[qi];
    const card = document.getElementById(`nq-${qi}`);
    const btns = card.querySelectorAll(".opt-btn");
    btns.forEach((b, idx) => {
      b.disabled = true;
      if (idx === q.ans) b.classList.add("correct");
      else if (idx === oi) b.classList.add("wrong");
    });
    const exp = document.getElementById(`nq-exp-${qi}`);
    const ok = oi === q.ans;
    playSfx(ok ? "correct" : "wrong");
    exp.classList.remove("hidden");
    exp.innerHTML = `<strong style="color:${ok ? "var(--green)" : "var(--red)"}">${ok ? "✅ Chính xác!" : "❌ Chưa đúng (đã lưu vào Sổ lỗi sai)!"}</strong> ${escHtml(q.explain)}`;
    if (!ok) addMistake("Thử thách Bài 3", q.q, q.opts[q.ans], q.explain);
  };

  window.sbAdd = function (si, ti) {
    state.sbPlaced[si] = state.sbPlaced[si] || [];
    if (!state.sbPlaced[si].includes(ti)) state.sbPlaced[si].push(ti);
    renderApp();
  };
  window.sbRemove = function (si, pos) {
    if (!state.sbPlaced[si]) return;
    state.sbPlaced[si].splice(pos, 1);
    renderApp();
  };
  window.sbReset = function (si) { state.sbPlaced[si] = []; renderApp(); };
  window.sbCheck = function (si) {
    const sb = getLesson().games.sentenceBuilder[si];
    const placed = (state.sbPlaced[si] || []).map(ti => sb.tokens[ti]).join("");
    const res = document.getElementById(`sb-res-${si}`);
    res.classList.remove("hidden");
    if (placed === sb.answer) {
      playSfx("correct");
      res.style.background = "var(--green-soft)";
      res.style.borderColor = "var(--green)";
      res.innerHTML = `<strong class="text-green">✅ Tuyệt vời! Trật tự hoàn toàn chính xác:</strong> ${escHtml(sb.answer)}`;
      setTimeout(() => speakCN(sb.answer), 180);
    } else {
      playSfx("wrong");
      res.style.background = "var(--red-soft)";
      res.style.borderColor = "var(--red)";
      res.innerHTML = `<strong class="text-red">❌ Chưa khớp!</strong> Đáp án chuẩn: <strong>${escHtml(sb.answer)}</strong>`;
      addMistake("Sắp xếp câu", sb.vi, sb.answer, "Chú ý trật tự trạng ngữ & bổ ngữ trong tiếng Trung.");
    }
  };

  window.insertHint = function (inpId, txt) {
    const el = document.getElementById(inpId);
    if (!el) return;
    el.value = el.value ? el.value + txt : txt;
    el.focus();
  };
  window.revealTrans = function (ti) {
    const el = document.getElementById(`tr-ans-${ti}`);
    if (el) el.classList.toggle("hidden");
  };

  // =========================================================================
  // TAB 4: VIDEO BÀI KHOÁ (AI DIALOGUE MP4 + TRANSCRIPT + SGK QUESTIONS)
  // =========================================================================
  function renderVideoTab(lesson) {
    const transcriptHtml = state.textMode === "dialogue"
      ? lesson.dialogueLines.map(d => `
          <div class="dlg-row ${d.speaker}">
            <img class="dlg-avatar" src="${d.avatar}" alt="${escHtml(d.name)}" />
            <div style="flex:1">
              <div class="flex-between">
                <div>
                  <strong style="color:${d.speaker === "xiaofang" ? "var(--red)" : "#1F4E5F"}">${escHtml(d.name)}</strong>
                  <span class="muted" style="font-size:12px"> · ${escHtml(d.role)} · ${escHtml(d.scene)}</span>
                </div>
                <button class="spk-btn" onclick="speakCN('${escJs(d.cn)}')" title="Nghe câu này">🔊</button>
              </div>
              <div style="font-size:16px;font-weight:700;color:var(--navy-dark);margin-top:4px">${escHtml(d.cn)}</div>
              ${state.showPinyin ? `<div class="muted" style="font-size:12.5px;margin-top:2px">${escHtml(d.py)}</div>` : ""}
              ${state.showVi ? `<div style="font-size:13.5px;color:#334155;margin-top:3px">${escHtml(d.vi)}</div>` : ""}
            </div>
          </div>
        `).join("")
      : lesson.textParagraphs.map((p, pi) => `
          <div class="card">
            <div class="flex-between">
              <span class="lesson-badge" style="margin:0;background:var(--navy)">Đoạn ${pi + 1} · ${escHtml(p.tag)}</span>
              <button class="btn-outline" onclick="speakCN('${escJs(p.cn)}')">🔊 Nghe đoạn này</button>
            </div>
            <div style="font-size:16.5px;font-weight:600;color:var(--navy-dark);margin-top:10px;line-height:1.8">${escHtml(p.cn)}</div>
            ${state.showPinyin ? `<div class="muted mt-8" style="font-size:12.5px">${escHtml(p.py)}</div>` : ""}
            ${state.showVi ? `<div class="mt-8" style="font-size:13.5px;color:#334155;border-top:1px dashed var(--border);padding-top:8px">${escHtml(p.vi)}</div>` : ""}
          </div>
        `).join("");

    return `
      <div class="video-stage">
        <video controls playsinline preload="metadata" poster="${lesson.heroImage}">
          <source src="${lesson.videoSrc}" type="video/mp4" />
          Trình duyệt của bạn không hỗ trợ phát video MP4.
        </video>
        <div class="video-caption-bar">
          <div>🎬 <strong>Video hội thoại AI Bài ${lesson.num}: ${escHtml(lesson.cnTitle)}</strong> — Lồng tiếng AI phân vai nam/nữ (小芳 &amp; 阿明) + Phụ đề 3 lớp</div>
          <div>🎬 HD 720p · MP4</div>
        </div>
      </div>

      <div class="card flex-between">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="subtab-btn ${state.textMode === "dialogue" ? "active" : ""}" onclick="setTextMode('dialogue')">💬 Kịch bản đối thoại Video (${lesson.dialogueLines.length} câu)</button>
          <button class="subtab-btn ${state.textMode === "original" ? "active" : ""}" onclick="setTextMode('original')">📖 Nguyên văn Bài đọc (${lesson.textParagraphs.length} đoạn)</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn-outline" onclick="togglePinyin()">${state.showPinyin ? "👁 Ẩn Pinyin" : "👁 Hiện Pinyin"}</button>
          <button class="btn-outline" onclick="toggleVi()">${state.showVi ? "🇻🇳 Ẩn dịch Việt" : "🇻🇳 Hiện dịch Việt"}</button>
        </div>
      </div>

      ${transcriptHtml}

      <div class="sec-heading"><span class="sec-diamond"></span> 回答课文问题 · Trả lời câu hỏi bài đọc</div>
      ${lesson.textQuestions.map((q, qi) => `
        <div class="q-card">
          <div class="flex-between">
            <div style="font-weight:700;color:var(--navy-dark)">${escHtml(q.q)}</div>
            <div style="display:flex;gap:6px">
              <button class="spk-btn" onclick="speakCN('${escJs(q.q)}')">🔊</button>
              <button class="btn-outline" onclick="document.getElementById('tq-ans-${qi}').classList.toggle('hidden')">Gợi ý trả lời</button>
            </div>
          </div>
          <div id="tq-ans-${qi}" class="explain-box hidden">${escHtml(q.a)}</div>
        </div>
      `).join("")}
    `;
  }

  window.setTextMode = function (m) { state.textMode = m; renderApp(); };
  window.togglePinyin = function () { state.showPinyin = !state.showPinyin; renderApp(); };
  window.toggleVi = function () { state.showVi = !state.showVi; renderApp(); };

  // =========================================================================
  // TAB 5: NGỮ PHÁP (5 ĐIỂM 词语用法 CHÍNH THỨC SGK TRANG 32–34)
  // =========================================================================
  function renderGrammarTab(lesson) {
    return lesson.grammar.map(g => `
      <div class="gram-card">
        <div class="gram-head">
          <div style="font-size:17px;font-weight:800">${escHtml(g.num)} ${escHtml(g.title)}</div>
          <span class="badge-ready" style="background:rgba(255,255,255,0.18);color:#F7E8C3">${escHtml(g.badge)}</span>
        </div>
        <div style="padding:16px 20px">
          <div class="gram-formula">${escHtml(g.formula)}</div>
          <p style="font-size:14px;color:var(--text)">${escHtml(g.desc)}</p>
          <div class="mt-12">
            ${g.examples.map((ex, i) => `
              <div style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid #F1EDE4">
                <button class="spk-btn" onclick="speakCN('${escJs(ex.cn)}')">🔊</button>
                <div>
                  <div style="font-weight:700;color:var(--navy-dark);font-size:15px">${i + 1}. ${escHtml(ex.cn)}</div>
                  <div class="muted" style="font-size:13px">${escHtml(ex.vi)}</div>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `).join("");
  }

  // =========================================================================
  // TAB 6: LUYỆN DỊCH ĐOẠN VĂN
  // =========================================================================
  function renderParaTab(lesson) {
    const pt = lesson.paragraphTranslation;
    const fullCn = pt.sentences.map(s => s.cn).join("");
    return `
      <div class="card" style="border-left:4px solid var(--purple)">
        <div class="flex-between">
          <div>
            <h3 style="color:var(--purple)">✍️ ${escHtml(pt.title)}</h3>
            <p class="muted" style="font-size:13.5px">Vận dụng đồng thời cả từ mới và 5 điểm ngữ pháp Bài ${lesson.num} để dịch hoàn chỉnh đoạn văn mẫu.</p>
          </div>
          <button class="btn-navy" onclick="speakCN('${escJs(fullCn)}')">🔊 Nghe trọn đoạn mẫu</button>
        </div>
      </div>
      ${pt.sentences.map((s, i) => `
        <div class="q-card">
          <div class="q-title">${escHtml(s.vi)}</div>
          <div class="muted" style="font-size:12.5px">Gợi ý cấu trúc: <strong class="text-royal">${escHtml(s.hint)}</strong></div>
          <input id="pt-inp-${i}" class="text-input" placeholder="Nhập câu dịch tiếng Trung của bạn..." />
          <div class="mt-8" style="display:flex;gap:8px">
            <button class="btn-navy" style="background:var(--purple)" onclick="document.getElementById('pt-ans-${i}').classList.toggle('hidden')">👁 Xem đáp án chuẩn</button>
            <button class="btn-outline" onclick="speakCN('${escJs(s.cn)}')">🔊 Nghe mẫu</button>
          </div>
          <div id="pt-ans-${i}" class="explain-box hidden" style="background:var(--purple-soft);border-color:var(--purple)">
            <strong style="font-size:15.5px;color:var(--navy-dark)">${escHtml(s.cn)}</strong>
          </div>
        </div>
      `).join("")}
    `;
  }

  // =========================================================================
  // TAB 7: TRỌN BỘ 9 DẠNG BÀI TẬP SGK (TRANG 34–38)
  // =========================================================================
  window.setSgkTab = function (st) { state.sgkTab = st; renderApp(); };

  function renderSgkTab(lesson) {
    const ex = lesson.sgkExercises;
    const sub = [
      { id: "ex1", label: "1. Ngữ âm (语音)" },
      { id: "ex2", label: "2. Cụm từ (词语)" },
      { id: "ex3", label: "3. Điền từ (选词填空)" },
      { id: "ex4", label: "4. Hoàn thành câu" },
      { id: "ex5", label: "5. Hội thoại" },
      { id: "ex6", label: "6. Nối đoạn" },
      { id: "ex7", label: "7. Sửa câu sai" },
      { id: "ex8", label: "8. Tình huống" },
      { id: "ex9", label: `9. Đọc điền từ (${ex.clozeTitle.split(" ")[0]})` }
    ];

    let body = "";
    if (state.sgkTab === "ex1") {
      body = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">1. (1) 辨音辨调 · Phân biệt âm &amp; thanh điệu (Bấm để nghe so sánh)</h3>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:10px;margin-top:12px">
            ${ex.phoneticsPairs.map(p => `
              <div style="display:flex;justify-content:space-between;align-items:center;border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:#FDFCF9">
                <button class="btn-outline" onclick="speakCN('${escJs(p.a)}')">🔊 <strong>${escHtml(p.a)}</strong> <span class="muted">${escHtml(p.aPy)}</span></button>
                <span class="muted">≠</span>
                <button class="btn-outline" onclick="speakCN('${escJs(p.b)}')">🔊 <strong>${escHtml(p.b)}</strong> <span class="muted">${escHtml(p.bPy)}</span></button>
              </div>
            `).join("")}
          </div>
          <h3 class="mt-16" style="color:var(--navy-dark)">1. (2) 朗读 · Đọc thành tiếng 4 thành ngữ / câu hay</h3>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:12px">
            ${ex.phoneticsIdioms.map(id => `
              <div class="q-card" style="margin:0;cursor:pointer" onclick="speakCN('${escJs(id.cn)}')">
                <div style="font-size:20px;font-weight:800;color:var(--red)">🔊 ${escHtml(id.cn)}</div>
                <div class="muted" style="font-size:12.5px">${escHtml(id.py)}</div>
                <div style="font-size:13px;margin-top:4px">${escHtml(id.vi)}</div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    } else if (state.sgkTab === "ex2") {
      body = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">2. 词语 · Luyện đọc liền nhiều âm tiết (32 cụm từ Bài ${lesson.num})</h3>
          <p class="muted" style="font-size:13px">Bấm vào từng cụm để nghe phát âm và đọc nhẩm theo cho trôi chảy.</p>
          <div class="mt-12" style="display:grid;gap:10px">
            ${ex.phrasesGroups.map((grp, gi) => `
              <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 10px;background:#FAF8F3;border-radius:10px;border:1px solid var(--border)">
                <strong style="color:var(--royal);min-width:24px">${gi + 1}.</strong>
                ${grp.map(ph => `<button class="btn-outline" onclick="speakCN('${escJs(ph)}')">🔊 ${escHtml(ph)}</button>`).join("")}
              </div>
            `).join("")}
          </div>
        </div>
      `;
    } else if (state.sgkTab === "ex3") {
      body = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">3. 选词填空 · Chọn từ thích hợp điền vào chỗ trống (Bài ${lesson.num})</h3>
          <div class="word-bank-bar mt-12">
            ${ex.fillWordBank.map(w => `<span class="wb-tag" onclick="speakCN('${escJs(w)}')">${escHtml(w)}</span>`).join("")}
          </div>
          ${ex.fillQuestions.map((fq, fi) => `
            <div style="padding:9px 0;border-bottom:1px solid #F1EDE4;font-size:15px">
              ${escHtml(fq.before)}
              <select id="sgk-fill-${fi}" class="blank-select">
                <option value="">-- chọn --</option>
                ${ex.fillWordBank.map(w => `<option value="${escHtml(w)}">${escHtml(w)}</option>`).join("")}
              </select>
              ${escHtml(fq.after)}
              <span id="sgk-fill-fb-${fi}" style="font-size:13px;font-weight:700;margin-left:6px"></span>
            </div>
          `).join("")}
          <div class="mt-16" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
            <button class="btn-navy" onclick="checkSgkFill()">✓ Chấm điểm 10 câu</button>
            <button class="btn-outline" onclick="showSgkFillAns()">👁 Hiện đáp án</button>
            <span id="sgk-fill-score" style="font-weight:800;color:var(--royal)"></span>
          </div>
        </div>
      `;
    } else if (state.sgkTab === "ex4") {
      body = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">4. 完成句子 · Hoàn thành câu (Bài ${lesson.num})</h3>
          <p class="muted" style="font-size:13px">Gõ câu trả lời của bạn vào ô trống, sau đó bấm <strong>Xem đáp án gợi ý</strong> để đối chiếu.</p>
        </div>
        ${ex.completeSentences.map((cs, i) => `
          <div class="q-card">
            <div class="q-title">${escHtml(cs.prompt)}</div>
            <input class="text-input" placeholder="Gõ hoàn chỉnh câu bằng tiếng Trung..." />
            <div class="mt-8" style="display:flex;gap:8px">
              <button class="btn-outline" onclick="document.getElementById('cs-ans-${i}').classList.toggle('hidden')">👁 Đáp án gợi ý</button>
              <button class="btn-outline" onclick="speakCN('${escJs(cs.model)}')">🔊 Nghe mẫu</button>
            </div>
            <div id="cs-ans-${i}" class="explain-box hidden"><strong>Mẫu:</strong> ${escHtml(cs.model)}</div>
          </div>
        `).join("")}
      `;
    } else if (state.sgkTab === "ex5") {
      body = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">5. 完成会话 · Hoàn thành bài hội thoại (Bài ${lesson.num})</h3>
        </div>
        ${ex.completeDialogues.map((cd, i) => `
          <div class="q-card">
            <div class="flex-between">
              <div class="q-title" style="margin:0">${escHtml(cd.a)} <span class="badge-soon">Từ gợi ý: ${escHtml(cd.hint)}</span></div>
              <button class="spk-btn" onclick="speakCN('${escJs(cd.a.replace(/^\(\d+\)\s*A：/, ""))}')">🔊</button>
            </div>
            <input class="text-input" placeholder="B：Nhập lời đáp có chứa từ gợi ý..." />
            <div class="mt-8" style="display:flex;gap:8px">
              <button class="btn-outline" onclick="document.getElementById('cd-ans-${i}').classList.toggle('hidden')">👁 Xem mẫu đáp</button>
              <button class="btn-outline" onclick="speakCN('${escJs(cd.model.replace(/^B：/, ""))}')">🔊 Nghe mẫu B</button>
            </div>
            <div id="cd-ans-${i}" class="explain-box hidden"><strong>${escHtml(cd.model)}</strong></div>
          </div>
        `).join("")}
      `;
    } else if (state.sgkTab === "ex6") {
      body = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">6. 连句成段 · Liên kết câu thành đoạn văn (Bài ${lesson.num})</h3>
          <p class="muted" style="font-size:13px">Bấm lần lượt vào các câu A, B, C, D theo đúng thứ tự logic của đoạn văn.</p>
        </div>
        ${ex.orderParagraphs.map((op, pi) => {
          const placed = state.ordPlaced[pi] || [];
          return `
            <div class="q-card">
              <div class="q-title">${escHtml(op.title)}</div>
              <div class="chip-zone">
                ${placed.length
                  ? placed.map((k, pos) => {
                      const item = op.items.find(x => x.key === k);
                      return `<span class="word-chip placed" onclick="ordRemove(${pi}, ${pos})">${k}. ${escHtml(item.text)}</span>`;
                    }).join("")
                  : `<span class="muted" style="font-size:13px">Chọn lần lượt A / B / C / D bên dưới...</span>`}
              </div>
              <div style="display:grid;gap:7px;margin:10px 0">
                ${op.items.map(it => `
                  <button class="opt-btn ${placed.includes(it.key) ? "correct" : ""}" ${placed.includes(it.key) ? "disabled" : ""}
                          onclick="ordAdd(${pi}, '${it.key}')">
                    <strong>${it.key}.</strong> ${escHtml(it.text)}
                  </button>
                `).join("")}
              </div>
              <div style="display:flex;gap:8px">
                <button class="btn-navy" onclick="ordCheck(${pi})">✓ Kiểm tra thứ tự</button>
                <button class="btn-outline" onclick="ordReset(${pi})">↺ Xếp lại</button>
              </div>
              <div id="ord-res-${pi}" class="explain-box hidden"></div>
            </div>
          `;
        }).join("")}
      `;
    } else if (state.sgkTab === "ex7") {
      body = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">7. 改错句 · Sửa câu sai (Bài ${lesson.num})</h3>
          <p class="muted" style="font-size:13px">Tự sửa lại câu sai vào ô bên dưới rồi đối chiếu đáp án và giải thích chi tiết.</p>
        </div>
        ${ex.errorCorrection.map((ec, i) => `
          <div class="q-card">
            <div class="q-title" style="color:var(--red)">✗ ${escHtml(ec.wrong)}</div>
            <input class="text-input" placeholder="Gõ lại câu đã sửa đúng..." />
            <div class="mt-8" style="display:flex;gap:8px">
              <button class="btn-navy" onclick="document.getElementById('ec-ans-${i}').classList.toggle('hidden')">✓ Xem câu sửa đúng &amp; Giải thích</button>
              <button class="btn-outline" onclick="speakCN('${escJs(ec.fix.split("（")[0])}')">🔊 Nghe câu đúng</button>
            </div>
            <div id="ec-ans-${i}" class="explain-box hidden" style="background:var(--green-soft);border-color:var(--green)">
              <div style="font-weight:800;color:var(--green)">✓ ${escHtml(ec.fix)}</div>
              <div style="font-size:13px;margin-top:4px">${escHtml(ec.reason)}</div>
            </div>
          </div>
        `).join("")}
      `;
    } else if (state.sgkTab === "ex8") {
      body = `
        <div class="card">
          <h3 style="color:var(--navy-dark)">8. 情景表达 · Biểu đạt tình huống thực tế (Bài ${lesson.num})</h3>
          <h4 class="mt-12 text-royal">A. Những câu sau nói trong tình huống nào?</h4>
          ${ex.situationsA.map((s, i) => `
            <div class="q-card mt-8">
              <div class="flex-between">
                <strong>${escHtml(s.sent)}</strong>
                <button class="btn-outline" onclick="document.getElementById('sa-${i}').classList.toggle('hidden')">Xem gợi ý</button>
              </div>
              <div id="sa-${i}" class="explain-box hidden">${escHtml(s.ans)}</div>
            </div>
          `).join("")}
          <h4 class="mt-16 text-red">B. Gặp những tình huống sau bạn sẽ nói thế nào?</h4>
          ${ex.situationsB.map((s, i) => `
            <div class="q-card mt-8">
              <div class="q-title">${escHtml(s.prompt)}</div>
              <input class="text-input" placeholder="Tập đặt câu tiếng Trung..." />
              <div class="mt-8" style="display:flex;gap:8px">
                <button class="btn-outline" onclick="document.getElementById('sb8-${i}').classList.toggle('hidden')">👁 Xem câu mẫu</button>
                <button class="btn-outline" onclick="speakCN('${escJs(s.ans)}')">🔊 Nghe mẫu</button>
              </div>
              <div id="sb8-${i}" class="explain-box hidden"><strong>Mẫu:</strong> ${escHtml(s.ans)}</div>
            </div>
          `).join("")}
        </div>
      `;
    } else if (state.sgkTab === "ex9") {
      const passageHtml = ex.clozeParts.map(part => {
        if (part.blank === undefined) return escHtml(part.text || "").replace(/\n\n/g, "<br><br>");
        return `<input id="cloze-${part.blank}" class="blank-input" placeholder="(${part.blank})" title="Gợi ý: ${escHtml(part.hint)}" />`;
      }).join("");
      body = `
        <div class="card">
          <div class="flex-between">
            <h3 style="color:var(--navy-dark)">9. 综合填空 · Đọc hiểu điền từ: 《${escHtml(ex.clozeTitle)}》</h3>
            <span class="badge-soon">Di chuột vào ô trống để xem gợi ý từ loại</span>
          </div>
          <div style="font-size:16.5px;line-height:2.15;margin-top:14px;color:var(--navy-dark);background:#FDFBF7;padding:18px;border-radius:12px;border:1px solid var(--border)">
            ${passageHtml}
          </div>
          <div class="mt-16" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
            <button class="btn-navy" onclick="checkCloze()">✓ Chấm điểm 8 chỗ trống</button>
            <button class="btn-outline" onclick="fillClozeAnswers()">👁 Điền đáp án mẫu</button>
            <button class="btn-outline" onclick="document.getElementById('cloze-vi-box').classList.toggle('hidden')">🇻🇳 Xem bản dịch tiếng Việt</button>
            <span id="cloze-score" style="font-weight:800;color:var(--royal)"></span>
          </div>
          <div id="cloze-vi-box" class="explain-box hidden mt-12">
            <strong>Dịch nghĩa 《${escHtml(ex.clozeTitle)}》:</strong> ${escHtml(ex.clozeVi)}
          </div>
        </div>
      `;
    }

    return `
      <div class="subtabs">
        ${sub.map(s => `<button class="subtab-btn ${state.sgkTab === s.id ? "active" : ""}" onclick="setSgkTab('${s.id}')">${s.label}</button>`).join("")}
      </div>
      ${body}
    `;
  }

  window.checkSgkFill = function () {
    const qs = getLesson().sgkExercises.fillQuestions;
    let right = 0;
    qs.forEach((q, i) => {
      const sel = document.getElementById(`sgk-fill-${i}`);
      const fb = document.getElementById(`sgk-fill-fb-${i}`);
      sel.classList.remove("ok", "bad");
      if (sel.value === q.ans) {
        right++;
        sel.classList.add("ok");
        fb.innerHTML = `<span class="text-green">✓</span>`;
      } else {
        sel.classList.add("bad");
        fb.innerHTML = `<span class="text-red">✗ (${q.ans})</span>`;
        addMistake("SGK Bài 3 · 选词填空", `${q.before}____${q.after}`, q.ans, "Ôn lại nghĩa và cụm Collocation trong bảng từ mới Bài 3.");
      }
    });
    document.getElementById("sgk-fill-score").textContent = `Kết quả: ${right}/${qs.length} câu đúng!`;
  };

  window.showSgkFillAns = function () {
    getLesson().sgkExercises.fillQuestions.forEach((q, i) => {
      const sel = document.getElementById(`sgk-fill-${i}`);
      sel.value = q.ans;
      sel.classList.remove("bad");
      sel.classList.add("ok");
    });
  };

  window.ordAdd = function (pi, key) {
    state.ordPlaced[pi] = state.ordPlaced[pi] || [];
    if (!state.ordPlaced[pi].includes(key)) state.ordPlaced[pi].push(key);
    renderApp();
  };
  window.ordRemove = function (pi, pos) {
    state.ordPlaced[pi].splice(pos, 1);
    renderApp();
  };
  window.ordReset = function (pi) { state.ordPlaced[pi] = []; renderApp(); };
  window.ordCheck = function (pi) {
    const op = getLesson().sgkExercises.orderParagraphs[pi];
    const placed = state.ordPlaced[pi] || [];
    const ok = placed.join("-") === op.ans.join("-");
    playSfx(ok ? "correct" : "wrong");
    const el = document.getElementById(`ord-res-${pi}`);
    el.classList.remove("hidden");
    el.style.background = ok ? "var(--green-soft)" : "var(--red-soft)";
    el.style.borderColor = ok ? "var(--green)" : "var(--red)";
    el.innerHTML = `
      <div style="font-weight:800;color:${ok ? "var(--green)" : "var(--red)"}">
        ${ok ? "✅ Chính xác tuyệt đối!" : `❌ Chưa đúng! Thứ tự chuẩn là: ${op.ans.join(" → ")}`}
      </div>
      <div style="font-size:13px;margin-top:5px"><strong>Dịch đoạn:</strong> ${escHtml(op.vi)}</div>
    `;
    if (!ok) addMistake("SGK Bài 6 · 连句成段", op.title, op.ans.join(" → "), op.vi);
  };

  window.checkCloze = function () {
    const blanks = getLesson().sgkExercises.clozeParts.filter(p => p.blank);
    let right = 0;
    blanks.forEach(b => {
      const inp = document.getElementById(`cloze-${b.blank}`);
      const val = inp.value.trim();
      inp.classList.remove("ok", "bad");
      if (b.accepted.includes(val)) {
        right++;
        inp.classList.add("ok");
      } else {
        inp.classList.add("bad");
        addMistake("SGK Bài 9 · 一把雨伞", `Chỗ trống (${b.blank}) — gợi ý: ${b.hint}`, b.accepted.join(" / "), "Xem lại mạch ngữ cảnh câu chuyện 一把雨伞.");
      }
    });
    document.getElementById("cloze-score").textContent = `Kết quả: ${right}/${blanks.length} chỗ trống đúng!`;
  };

  window.fillClozeAnswers = function () {
    getLesson().sgkExercises.clozeParts.filter(p => p.blank).forEach(b => {
      const inp = document.getElementById(`cloze-${b.blank}`);
      inp.value = b.accepted[0];
      inp.classList.remove("bad");
      inp.classList.add("ok");
    });
  };

  // =========================================================================
  // TAB 8: KIỂM TRA NHANH (10 CÂU — TỰ ĐÁNH DẤU HOÀN THÀNH BÀI 3)
  // =========================================================================
  function renderTestTab(lesson) {
    return `
      <div class="card" style="border-left:4px solid var(--gold)">
        <h3 style="color:var(--navy-dark)">🏆 Kiểm tra tổng hợp Bài ${lesson.num}: ${escHtml(lesson.cnTitle)} (10 câu)</h3>
        <p class="muted" style="font-size:13.5px">Đạt từ <strong>8/10 câu đúng</strong> trở lên để đánh dấu hoàn thành Bài ${lesson.num} trên hồ sơ học tập của bạn!</p>
      </div>
      ${lesson.miniTest.map((q, qi) => `
        <div class="q-card" id="mt-${qi}">
          <div class="q-title">${escHtml(q.q)}</div>
          <div class="opt-grid">
            ${q.opts.map((o, oi) => `
              <label class="opt-btn" style="display:flex;gap:8px;align-items:center">
                <input type="radio" name="mt-q-${qi}" value="${oi}" />
                <span>${String.fromCharCode(65 + oi)}. ${escHtml(o)}</span>
              </label>
            `).join("")}
          </div>
          <div id="mt-fb-${qi}" class="explain-box hidden"></div>
        </div>
      `).join("")}
      <div class="card flex-between">
        <button class="btn-gold" onclick="submitMiniTest()">📝 Nộp bài &amp; Chấm điểm</button>
        <div id="mt-total" style="font-weight:800;font-size:16px;color:var(--navy-dark)"></div>
      </div>
    `;
  }

  window.submitMiniTest = function () {
    const lesson = getLesson();
    let score = 0;
    lesson.miniTest.forEach((q, qi) => {
      const sel = document.querySelector(`input[name="mt-q-${qi}"]:checked`);
      const fb = document.getElementById(`mt-fb-${qi}`);
      fb.classList.remove("hidden");
      const val = sel ? parseInt(sel.value, 10) : -1;
      if (val === q.ans) {
        score++;
        fb.style.background = "var(--green-soft)";
        fb.style.borderColor = "var(--green)";
        fb.innerHTML = `<strong class="text-green">✅ Chính xác!</strong> ${escHtml(q.explain)}`;
      } else {
        fb.style.background = "var(--red-soft)";
        fb.style.borderColor = "var(--red)";
        fb.innerHTML = `<strong class="text-red">❌ Chưa đúng!</strong> Đáp án đúng: <strong>${q.opts[q.ans]}</strong> — ${escHtml(q.explain)}`;
        addMistake("Kiểm tra Bài 3", q.q, q.opts[q.ans], q.explain);
      }
    });
    const totalEl = document.getElementById("mt-total");
    if (score >= 8) {
      playSfx("win");
      state.persisted.completedLessons[lesson.slug] = { score, total: lesson.miniTest.length };
      savePersisted();
      renderLessonStrip();
      totalEl.innerHTML = `<span class="text-green">🎉 Chúc mừng! Bạn đạt ${score}/${lesson.miniTest.length} — Đã hoàn thành Bài ${lesson.num}!</span>`;
    } else {
      totalEl.innerHTML = `<span class="text-red">Điểm của bạn: ${score}/${lesson.miniTest.length} — Hãy ôn Sổ lỗi sai và thử lại để đạt ≥ 8/10 nhé!</span>`;
    }
  };

  // ---- Init ----
  function init() {
    const hash = (window.location.hash || "").replace("#", "");
    if (hash && window.HAN_NGU_5_LESSONS[hash]) {
      state.lessonSlug = hash;
    }
    updateGlobalCounters();
    renderLessonStrip();
    renderApp();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
