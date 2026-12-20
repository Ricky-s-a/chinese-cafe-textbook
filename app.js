const STORAGE_KEYS = {
  scriptMode: "chinese-cafe-textbook:scriptMode",
  difficulty: "chinese-cafe-textbook:difficulty",
  lastLesson: "chinese-cafe-textbook:lastLesson",
  category: "chinese-cafe-textbook:category",
};

const DATA_VERSION = "2b3e4206eed0";

// Traditional conversion exceptions. OpenCC sometimes picks the wrong
// Traditional form for a Simplified character whose correct form depends on
// meaning (for example 干 = dry 乾 vs. do 幹). Two kinds of exceptions:
//
// 1. EXACT_CONVERSIONS: applied only when the whole input text matches the
//    key exactly, e.g. a standalone vocabulary card. Keys are Simplified,
//    values are the Traditional form to display. Because they only apply to
//    the whole text, they cannot corrupt longer words: 干 alone becomes 乾,
//    while 干活 still converts through OpenCC to 幹活.
//
// 2. CONTEXTUAL_CONVERSION_FIXES: applied after OpenCC, so keys must be
//    OpenCC's (wrong) Traditional output, including enough surrounding
//    context to be unambiguous, e.g. "有點幹" -> "有點乾". Never add a bare
//    single character here: replacing every 幹 with 乾 would break 幹活,
//    so keep fixes contextual.
const EXACT_CONVERSIONS = {
  干: "乾",
};

const CONTEXTUAL_CONVERSION_FIXES = {
  有點幹: "有點乾", // 033 喉嚨有點幹, 046 頭髮有點幹 (dry, not do)
  晾不幹: "晾不乾", // 041 clothes not drying
  嚐了再加: "嘗了再加", // 010 match standalone vocab 嘗 for highlighting
  再來復查: "再來複查", // 016 match vocab 複查 for highlighting
};

const memoryStorage = new Map();

function storageGet(key) {
  if (memoryStorage.has(key)) return memoryStorage.get(key);
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  memoryStorage.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Keep the in-memory value so the page remains usable when storage is
    // blocked, full, or otherwise unavailable.
  }
}

const savedScriptMode = storageGet(STORAGE_KEYS.scriptMode);
const savedDifficulty = storageGet(STORAGE_KEYS.difficulty);

const state = {
  lessons: [],
  categories: [],
  category: storageGet(STORAGE_KEYS.category) || "all",
  scriptMode: savedScriptMode === "traditional" ? "traditional" : "simplified",
  difficulty: ["beginner", "intermediate", "advanced"].includes(savedDifficulty)
    ? savedDifficulty
    : "beginner",
  search: "",
  converter: null,
  converterLoading: null,
  converterLoadingState: false,
  converterFailed: false,
  revealed: new Set(),
  selectedVocab: null,
  searchIndex: new Map(),
  audioManifest: null,
  isComposingSearch: false,
  pendingConverterListUpdate: false,
};

const app = document.querySelector("#app");
const notice = document.querySelector("#converterNotice");

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function toTraditional(text) {
  if (!state.converter) return text;
  if (Object.prototype.hasOwnProperty.call(EXACT_CONVERSIONS, text)) return EXACT_CONVERSIONS[text];
  try {
    let converted = state.converter(text);
    const fixes = Object.entries(CONTEXTUAL_CONVERSION_FIXES).sort(
      ([left], [right]) => right.length - left.length,
    );
    for (const [wrongOutput, correctOutput] of fixes) {
      converted = converted.replaceAll(wrongOutput, correctOutput);
    }
    return converted;
  } catch {
    state.converterFailed = true;
    updateNotice();
    return text;
  }
}

function zhLang() {
  return state.scriptMode === "traditional" ? "zh-Hant" : "zh-Hans";
}

function convertChinese(text) {
  if (state.scriptMode !== "traditional") return text;
  return toTraditional(text);
}

// Audio playback prefers pre-generated audio files (audio/, mapped by
// data/audio-manifest.json) so every device hears the same mainland
// Mandarin voices: A and vocabulary use a feminine voice, B a masculine
// one. When a file is missing or fails to load, playback falls back to
// the device speech synthesizer with a mainland Mandarin (zh-CN) voice
// only: Taiwan, Hong Kong, and Cantonese voices are never selected. The
// spoken text is always the original Simplified form, even when
// Traditional characters are displayed.
const speechState = {
  activeKey: null,
  queueKey: null,
  token: 0,
  message: "",
  currentAudio: null,
  preloadedAudio: null,
};

function audioFileFor(kind, lessonId, index) {
  const entry = state.audioManifest?.[lessonId];
  if (!entry) return null;
  const files = kind === "dialogue" ? entry.dialogue : entry.vocabulary;
  return files?.[index] || null;
}

function audioKey(kind, lessonId, index) {
  return `${lessonId}:${kind}:${index}`;
}

function audioButtonHtml(kind, lesson, index, label) {
  const key = audioKey(kind, lesson.id, index);
  const playing = speechState.activeKey === key;
  return `
    <button
      type="button"
      class="audio-button ${playing ? "is-playing" : ""}"
      data-audio-kind="${escapeHtml(kind)}"
      data-audio-index="${index}"
      data-audio-key="${escapeHtml(key)}"
      data-audio-label="${escapeHtml(label)}"
      aria-label="${playing ? "停止" : escapeHtml(label)}"
      aria-pressed="${String(playing)}"
    ><span aria-hidden="true">${playing ? "■" : "▶"}</span></button>
  `;
}

function mainlandVoice(voices) {
  const eligible = voices.filter((voice) => {
    const lang = voice.lang.toLowerCase().replaceAll("_", "-");
    return (
      lang === "zh-cn" ||
      lang.startsWith("zh-cn-") ||
      lang === "cmn-hans-cn" ||
      lang.startsWith("cmn-hans-cn-") ||
      lang === "zh-hans-cn"
    );
  });
  if (!eligible.length) return null;
  const preferredNames = ["xiaoxiao", "yunxi", "tingting", "ting-ting", "普通话", "简体"];
  const score = (voice) => {
    const name = voice.name.toLowerCase();
    let value = voice.localService ? 1 : 0;
    preferredNames.forEach((preferred, index) => {
      if (name.includes(preferred)) value += preferredNames.length - index;
    });
    return value;
  };
  return [...eligible].sort((left, right) => score(right) - score(left))[0];
}

function setAudioMessage(message) {
  speechState.message = message;
  const status = document.querySelector("#audioStatus");
  if (status) {
    status.textContent = message;
    status.hidden = !message;
  }
}

function updateAudioButtons() {
  document.querySelectorAll("[data-audio-key]").forEach((button) => {
    const playing = button.dataset.audioKey === speechState.activeKey;
    button.classList.toggle("is-playing", playing);
    button.setAttribute("aria-pressed", String(playing));
    button.setAttribute("aria-label", playing ? "停止" : button.dataset.audioLabel);
    const icon = button.querySelector("span");
    if (icon) icon.textContent = playing ? "■" : "▶";
  });
  document.querySelectorAll("[data-audio-row-key]").forEach((row) => {
    row.classList.toggle("is-playing", row.dataset.audioRowKey === speechState.activeKey);
  });
  document.querySelectorAll("[data-audio-all]").forEach((button) => {
    const playing = button.dataset.audioAll === speechState.queueKey;
    button.classList.toggle("is-playing", playing);
    button.setAttribute("aria-pressed", String(playing));
    button.innerHTML = `<span aria-hidden="true">${playing ? "■" : "▶"}</span> ${playing ? "停止" : "通し再生"}`;
  });
}

function stopSpeech() {
  speechState.token += 1;
  speechState.activeKey = null;
  speechState.queueKey = null;
  if (speechState.currentAudio) {
    speechState.currentAudio.pause();
    speechState.currentAudio = null;
  }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  updateAudioButtons();
}

// items: [{ key, text, rate, file }]. A queueKey marks play-all mode so its
// button can toggle the whole queue; single items toggle by their own key.
// Items with a pre-generated file play that file; the rest (and any file
// that fails to load) fall back to device speech synthesis.
function speakItems(items, queueKey = null) {
  const needsSynthesis = items.some((item) => !item.file);
  let voice = null;
  if (needsSynthesis) {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      setAudioMessage("このブラウザでは音声読み上げを使えません。");
      return;
    }
    const voices = window.speechSynthesis.getVoices();
    voice = mainlandVoice(voices);
    if (voices.length && !voice) {
      setAudioMessage(
        "大陸の普通话（zh-CN）音声が見つかりません。端末の読み上げ設定で中国語（簡体字・中国）の音声を追加してください。",
      );
      return;
    }
  }

  const token = ++speechState.token;
  speechState.queueKey = queueKey;
  setAudioMessage("");
  if (speechState.currentAudio) speechState.currentAudio.pause();
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();

  let position = 0;
  const speakNext = () => {
    if (token !== speechState.token) return;
    if (position >= items.length) {
      speechState.activeKey = null;
      speechState.queueKey = null;
      speechState.currentAudio = null;
      updateAudioButtons();
      return;
    }
    const item = items[position];
    position += 1;
    speechState.activeKey = item.key;
    updateAudioButtons();
    document
      .querySelector(`[data-audio-row-key="${CSS.escape(item.key)}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });

    // Warm the next file while this one plays so play-all has no gaps.
    const nextItem = items[position];
    if (nextItem?.file) {
      speechState.preloadedAudio = new Audio(`audio/${nextItem.file}`);
      speechState.preloadedAudio.preload = "auto";
    }

    let advanced = false;
    const advance = () => {
      if (advanced || token !== speechState.token) return;
      advanced = true;
      window.setTimeout(speakNext, position < items.length ? 280 : 0);
    };

    const speakWithSynthesis = () => {
      if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
        advance();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(item.text);
      utterance.lang = "zh-CN";
      if (voice) utterance.voice = voice;
      utterance.rate = item.rate;
      utterance.pitch = 1;
      utterance.onend = advance;
      utterance.onerror = (event) => {
        if (event.error === "interrupted" || event.error === "canceled") return;
        advance();
      };
      window.speechSynthesis.speak(utterance);
    };

    if (item.file) {
      const audio = new Audio(`audio/${item.file}`);
      speechState.currentAudio = audio;
      audio.onended = advance;
      audio.onerror = () => {
        if (token !== speechState.token) return;
        speakWithSynthesis();
      };
      audio.play().catch(() => {
        if (token !== speechState.token) return;
        speakWithSynthesis();
      });
    } else {
      speakWithSynthesis();
    }
  };
  speakNext();
}

function toggleSpeech(items, queueKey = null) {
  const singleKey = items.length === 1 ? items[0].key : null;
  if (
    (queueKey && speechState.queueKey === queueKey) ||
    (singleKey && speechState.activeKey === singleKey)
  ) {
    stopSpeech();
    return;
  }
  speakItems(items, queueKey);
}

function normalizeSearchText(text) {
  return String(text).normalize("NFKC").toLowerCase().trim();
}

function normalizePinyin(text) {
  return String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll("v", "u")
    .replace(/[^a-z0-9]/g, "");
}

// Search field types, in display order. Rank decides result ordering:
// number/title first, then vocabulary, then category, then dialogue,
// Japanese, and pinyin-only matches. Within a rank, lesson id order is kept.
const SEARCH_FIELD_TYPES = [
  { type: "number", label: "番号", rank: 0 },
  { type: "title", label: "タイトル", rank: 0 },
  { type: "vocabulary", label: "単語", rank: 1 },
  { type: "category", label: "カテゴリー", rank: 2 },
  { type: "dialogue", label: "会話", rank: 3 },
  { type: "freeTalk", label: "フリートーク", rank: 3 },
  { type: "pinyin", label: "ピンイン", rank: 3 },
  { type: "japanese", label: "日本語", rank: 3 },
];

function buildSearchIndex() {
  state.searchIndex = new Map(
    state.lessons.map((lesson) => {
      const fields = [];
      const addTextField = (type, text) => {
        fields.push({ type, kind: "text", value: normalizeSearchText(text) });
      };
      const addChineseField = (type, text) => {
        addTextField(type, text);
        // Convert field by field (not joined) so exact conversions apply to
        // standalone vocabulary and the index matches what is displayed.
        const traditional = toTraditional(text);
        if (traditional !== text) addTextField(type, traditional);
      };
      const addPinyinField = (text) => {
        fields.push({ type: "pinyin", kind: "pinyin", value: normalizePinyin(text) });
      };

      addTextField("number", lesson.id);
      addChineseField("title", lesson.title);
      lesson.vocabulary.forEach((item) => addChineseField("vocabulary", item.zh));
      addTextField("category", lesson.category || "");
      lesson.dialogue.forEach((item) => addChineseField("dialogue", item.zh));
      (lesson.freeTalk || []).forEach((item) => addChineseField("freeTalk", item.zh));
      lesson.vocabulary.forEach((item) => addPinyinField(item.pinyin));
      lesson.dialogue.forEach((item) => addPinyinField(item.pinyin));
      (lesson.freeTalk || []).forEach((item) => addPinyinField(item.pinyin));
      lesson.vocabulary.forEach((item) => addTextField("japanese", item.ja));
      lesson.dialogue.forEach((item) => addTextField("japanese", item.ja));
      (lesson.freeTalk || []).forEach((item) => addTextField("japanese", item.ja));

      return [lesson.id, fields];
    }),
  );
}

// Returns { rank, reasons } for a match, or null. Reasons are field-type
// labels in SEARCH_FIELD_TYPES order, e.g. ["タイトル", "単語", "会話"].
function lessonSearchMatch(lesson, query) {
  if (!query) return { rank: 0, reasons: [] };
  const fields = state.searchIndex.get(lesson.id);
  if (!fields) return null;
  const textQuery = normalizeSearchText(query);
  const pinyinQuery = normalizePinyin(query);
  const matchedTypes = new Set();
  for (const field of fields) {
    const fieldQuery = field.kind === "pinyin" ? pinyinQuery : textQuery;
    if (fieldQuery && field.value.includes(fieldQuery)) matchedTypes.add(field.type);
  }
  if (!matchedTypes.size) return null;
  const matchedFieldTypes = SEARCH_FIELD_TYPES.filter((fieldType) =>
    matchedTypes.has(fieldType.type),
  );
  return {
    rank: Math.min(...matchedFieldTypes.map((fieldType) => fieldType.rank)),
    reasons: matchedFieldTypes.map((fieldType) => fieldType.label),
  };
}

function updateNotice() {
  if (state.converterLoadingState) {
    notice.textContent = "繁体字変換を読み込んでいます…";
    notice.hidden = false;
    return;
  }
  if (state.converterFailed && state.scriptMode === "traditional") {
    notice.textContent = "繁体字変換を読み込めなかったため、簡体字で表示しています。";
    notice.hidden = false;
    return;
  }
  if (state.converterFailed && /\p{Script=Han}/u.test(state.search)) {
    notice.textContent = "繁体字変換を読み込めなかったため、繁体字での検索は使えません。";
    notice.hidden = false;
    return;
  }
  notice.hidden = true;
}

function syncControls() {
  document.querySelectorAll("[data-script-mode]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.scriptMode === state.scriptMode));
  });
  document.querySelectorAll("[data-difficulty]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.difficulty === state.difficulty));
  });
  updateNotice();
}

function ensureConverterLoaded() {
  if (state.converter) return Promise.resolve(true);
  if (state.converterLoading) return state.converterLoading;

  state.converterLoadingState = true;
  updateNotice();
  state.converterLoading = (async () => {
    try {
      // cn2t contains only the Simplified -> Traditional dictionaries,
      // unlike full.js which bundles every conversion direction.
      const module = await import(
        "https://cdn.jsdelivr.net/npm/opencc-js@1.4.2/dist/esm/cn2t.js"
      );
      const OpenCC = module.default || module;
      state.converter = OpenCC.Converter({ from: "cn", to: "tw" });
      state.converterFailed = false;
    } catch {
      state.converter = null;
      state.converterFailed = true;
    } finally {
      state.converterLoading = null;
      state.converterLoadingState = false;
    }

    buildSearchIndex();
    syncControls();
    refreshAfterConverterLoad();
    return Boolean(state.converter);
  })();

  return state.converterLoading;
}

function maybeLoadConverterForSearch(query) {
  if (state.converter || state.converterLoading || state.converterFailed) return;
  if (/\p{Script=Han}/u.test(query)) {
    void ensureConverterLoaded();
  }
}

function currentRoute() {
  const hash = window.location.hash || "#/";
  const match = hash.match(/^#\/lesson\/(\d{3})$/);
  if (match) return { name: "lesson", id: match[1] };
  return { name: "list" };
}

function lessonById(id) {
  return state.lessons.find((lesson) => lesson.id === id);
}

function categoryOptions() {
  const counts = new Map();
  state.lessons.forEach((lesson) => {
    if (lesson.category) counts.set(lesson.category, (counts.get(lesson.category) || 0) + 1);
  });
  const ordered = state.categories.length
    ? state.categories.map((category) => category.name).filter((name) => counts.has(name))
    : [...counts.keys()];
  const extras = [...counts.keys()].filter((name) => !ordered.includes(name));
  return [...ordered, ...extras].map((name) => ({ name, count: counts.get(name) }));
}

function categoryFilterHtml() {
  const options = [
    { value: "all", label: "すべて", count: state.lessons.length },
    ...categoryOptions().map((category) => ({
      value: category.name,
      label: category.name,
      count: category.count,
    })),
  ];
  return `
    <label class="category-select">
      <span class="sr-only">カテゴリーで絞り込む</span>
      <select id="categorySelect" aria-label="カテゴリーで絞り込む">
        ${options
          .map(
            (option) => `
              <option value="${escapeHtml(option.value)}" ${state.category === option.value ? "selected" : ""}>
                ${escapeHtml(option.label)}（${escapeHtml(option.count)}）
              </option>
            `,
          )
          .join("")}
      </select>
    </label>
  `;
}

function difficultyNote() {
  if (state.difficulty === "beginner") {
    return "初級: 中国語・ピンイン・日本語訳・単語をすべて表示します。";
  }
  if (state.difficulty === "intermediate") {
    return "中級: 日本語訳は隠れています。発話をタップすると表示されます。";
  }
  return "上級: 中国語だけを表示します。発話をタップするとピンインと日本語訳が表示されます。";
}

// Returns [{ lesson, match }] sorted by match rank, then lesson id.
// Without a query every lesson matches with no reasons, in id order.
function filteredLessons() {
  const query = state.search.trim();
  return state.lessons
    .filter((lesson) => state.category === "all" || lesson.category === state.category)
    .map((lesson) => ({ lesson, match: lessonSearchMatch(lesson, query) }))
    .filter(({ match }) => match !== null)
    .sort(
      (left, right) =>
        left.match.rank - right.match.rank ||
        Number(left.lesson.id) - Number(right.lesson.id),
    );
}

function resumeCardHtml() {
  const lastLessonId = storageGet(STORAGE_KEYS.lastLesson);
  const lastLesson = lastLessonId ? lessonById(lastLessonId) : null;
  const firstLesson = state.lessons[0] || null;
  return `
        <p class="eyebrow">Continue</p>
        ${
          lastLesson
            ? `<h2>${escapeHtml(lastLesson.id)} ${escapeHtml(convertChinese(lastLesson.title))}</h2>
               <p>前回読んだレッスンから続けられます。</p>
               <a href="#/lesson/${escapeHtml(lastLesson.id)}">続きを読む</a>`
            : firstLesson
              ? `<h2>まずは${escapeHtml(firstLesson.id)}から</h2>
               <p>${escapeHtml(convertChinese(firstLesson.title))}の会話から始めましょう。</p>
               <a href="#/lesson/${escapeHtml(firstLesson.id)}">${escapeHtml(firstLesson.id)}を開く</a>`
              : `<h2>レッスンを読み込んでいます</h2>`
        }
  `;
}

function listResultsHtml() {
  const filtered = filteredLessons();
  return `
    <p class="result-count" aria-live="polite" aria-atomic="true">${escapeHtml(filtered.length)}件のレッスン</p>

    ${
      filtered.length
        ? `<section class="lesson-grid" aria-label="レッスン一覧">
            ${filtered
              .map(
                ({ lesson, match }) => `
                  <a class="lesson-card" href="#/lesson/${escapeHtml(lesson.id)}">
                    <span class="lesson-card-meta">
                      <span class="lesson-number">${escapeHtml(lesson.id)}</span>
                      <span class="category-badge">${escapeHtml(lesson.category || "未分類")}</span>
                    </span>
                    <strong>${escapeHtml(convertChinese(lesson.title))}</strong>
                    <span class="lesson-card-note">会話${escapeHtml(lesson.dialogue.length)}発話・単語${escapeHtml(lesson.vocabulary.length)}件</span>
                    ${
                      match.reasons.length
                        ? `<span class="match-reason">${escapeHtml(match.reasons.join("・"))}一致</span>`
                        : ""
                    }
                  </a>
                `,
              )
              .join("")}
          </section>`
        : `<p class="empty">一致するレッスンがありません。</p>`
    }
  `;
}

// Update only the results region. The search input and category select DOM
// nodes are never recreated here, so IME composition, focus, cursor, and
// Safari predictive text survive result updates.
function updateListResults() {
  const results = document.querySelector("#listResults");
  if (!results) return false;
  results.innerHTML = listResultsHtml();
  return true;
}

function updateResumeCard() {
  const resumeCard = document.querySelector("#resumeCard");
  if (resumeCard) resumeCard.innerHTML = resumeCardHtml();
}

// Called when OpenCC finishes loading. On the list page, refresh only the
// resume card and results; never rebuild the toolbar. If the user is in the
// middle of IME composition, defer the results update until compositionend
// (applySearch then re-renders results with the rebuilt search index).
function refreshAfterConverterLoad() {
  if (currentRoute().name !== "list" || !document.querySelector("#listResults")) {
    render();
    return;
  }
  updateResumeCard();
  if (state.isComposingSearch) {
    state.pendingConverterListUpdate = true;
    return;
  }
  updateListResults();
}

function bindListControls() {
  const categorySelect = document.querySelector("#categorySelect");
  categorySelect.addEventListener("change", (event) => {
    state.category = event.target.value;
    storageSet(STORAGE_KEYS.category, state.category);
    updateListResults();
  });

  const searchInput = document.querySelector("#searchInput");
  const applySearch = (event) => {
    state.search = event.target.value;
    state.pendingConverterListUpdate = false;
    updateListResults();
    maybeLoadConverterForSearch(state.search);
    updateNotice();
  };
  searchInput.addEventListener("compositionstart", () => {
    state.isComposingSearch = true;
  });
  searchInput.addEventListener("compositionend", (event) => {
    state.isComposingSearch = false;
    applySearch(event);
  });
  searchInput.addEventListener("input", (event) => {
    if (state.isComposingSearch || event.isComposing) return;
    applySearch(event);
  });
}

function renderList() {
  // Reuse the existing shell when it is already on screen (search typing,
  // category change, script/difficulty toggles, converter load). Only the
  // resume card and results are refreshed, preserving the input nodes.
  if (document.querySelector("#searchInput") && document.querySelector("#listResults")) {
    const categorySelect = document.querySelector("#categorySelect");
    if (categorySelect && categorySelect.value !== state.category) {
      categorySelect.value = state.category;
    }
    updateResumeCard();
    if (!state.isComposingSearch) updateListResults();
    return;
  }

  app.innerHTML = `
    <section class="hero">
      <div class="hero-card">
        <p class="eyebrow">Chinese cafe textbook</p>
        <h1>カフェで話す中国語、${escapeHtml(state.lessons.length)}本。</h1>
        <p>日常会話から旅行・仕事・健康まで、中国語・ピンイン・日本語訳の順で読める会話テキストです。簡体字と繁体字、初級・中級・上級を切り替えて練習できます。</p>
      </div>
      <aside class="resume-card" id="resumeCard">${resumeCardHtml()}</aside>
    </section>

    <div class="toolbar">
      <h2>レッスン一覧</h2>
      <div class="search-controls">
        ${categoryFilterHtml()}
        <label class="search">
          <span class="sr-only">レッスンを検索</span>
          <input id="searchInput" type="search" placeholder="番号・タイトル・単語・ピンイン・日本語で検索" value="${escapeHtml(state.search)}">
        </label>
      </div>
    </div>

    <div id="listResults">${listResultsHtml()}</div>
  `;

  bindListControls();
}

function utteranceHtml(lesson, item, index) {
  const key = `${lesson.id}:${index}`;
  const revealed = state.revealed.has(key);
  const showPinyin = state.difficulty !== "advanced" || revealed;
  const showJapanese = state.difficulty === "beginner" || revealed;
  const toggleable = state.difficulty !== "beginner";
  const hint =
    toggleable && !revealed
      ? `<span class="reveal-hint">タップで${state.difficulty === "advanced" ? "ピンインと日本語訳" : "日本語訳"}を表示</span>`
      : "";

  const rowKey = audioKey("dialogue", lesson.id, index);
  return `
    <div
      class="utterance dialogue-utterance ${speechState.activeKey === rowKey ? "is-playing" : ""}"
      data-speaker="${escapeHtml(item.speaker)}"
      data-audio-row-key="${escapeHtml(rowKey)}"
    >
      <button
        type="button"
        class="utterance-main ${toggleable ? "is-toggleable" : ""}"
        data-utterance-key="${escapeHtml(key)}"
        aria-expanded="${toggleable ? String(revealed) : "true"}"
        ${toggleable ? "" : "disabled"}
      >
        <span class="speaker-row">
          <span class="speaker" aria-hidden="true">${escapeHtml(item.speaker)}</span>
          <span>
            <span class="zh" lang="${zhLang()}">${escapeHtml(convertChinese(item.zh))}</span>
            ${showPinyin ? `<span class="pinyin">${escapeHtml(item.pinyin)}</span>` : ""}
            ${showJapanese ? `<span class="ja">${escapeHtml(item.ja)}</span>` : ""}
            ${hint}
          </span>
        </span>
      </button>
      ${audioButtonHtml("dialogue", lesson, index, "この発話を再生")}
    </div>
  `;
}

function vocabExamples(lesson, item) {
  const inLesson = lesson.dialogue
    .filter((utterance) => utterance.zh.includes(item.zh))
    .map((utterance) => ({ lesson, utterance }));
  if (inLesson.length) return inLesson.slice(0, 2);

  const elsewhere = [];
  for (const otherLesson of state.lessons) {
    if (otherLesson.id === lesson.id) continue;
    for (const utterance of otherLesson.dialogue) {
      if (utterance.zh.includes(item.zh)) {
        elsewhere.push({ lesson: otherLesson, utterance });
        if (elsewhere.length >= 2) return elsewhere;
      }
    }
  }
  return elsewhere;
}

function highlightedChinese(text, word) {
  const convertedText = convertChinese(text);
  const convertedWord = convertChinese(word);
  const escapedText = escapeHtml(convertedText);
  const escapedWord = escapeHtml(convertedWord);
  if (!escapedWord || !escapedText.includes(escapedWord)) return escapedText;
  return escapedText.replaceAll(escapedWord, `<mark>${escapedWord}</mark>`);
}

function hskLevelLabel(item) {
  if (!item.hskLevel) return "HSK語彙表外";
  return item.hskEstimated ? `新HSK ${item.hskLevel}級（推定）` : `新HSK ${item.hskLevel}級`;
}

function vocabDetailHtml(lesson) {
  const selected = state.selectedVocab;
  if (!selected || selected.lessonId !== lesson.id) return "";
  const item = lesson.vocabulary[selected.index];
  if (!item) return "";
  const examples = vocabExamples(lesson, item);

  return `
    <section class="vocab-detail" aria-label="単語の詳細">
      <div class="vocab-detail-head">
        <div>
          <strong lang="${zhLang()}">${escapeHtml(convertChinese(item.zh))}</strong>
          <span class="pinyin">${escapeHtml(item.pinyin)}</span>
          <span class="ja">${escapeHtml(item.ja)}</span>
          <span class="hsk-badge">${escapeHtml(hskLevelLabel(item))}</span>
        </div>
        <span class="vocab-detail-actions">
          ${audioButtonHtml("vocab", lesson, selected.index, "この単語を再生")}
          <button type="button" class="vocab-close" data-vocab-close aria-label="単語の詳細を閉じる">閉じる</button>
        </span>
      </div>
      <p class="vocab-detail-meta">${escapeHtml(lesson.id)} ${escapeHtml(convertChinese(lesson.title))}・${escapeHtml(lesson.category || "未分類")}</p>
      <h3>例文</h3>
      ${
        examples.length
          ? examples
              .map(
                ({ lesson: exampleLesson, utterance }) => `
                  <article class="vocab-example">
                    <p class="zh" lang="${zhLang()}">${escapeHtml(utterance.speaker)}：${highlightedChinese(utterance.zh, item.zh)}</p>
                    <p class="pinyin">${escapeHtml(utterance.pinyin)}</p>
                    <p class="ja">${escapeHtml(utterance.ja)}</p>
                    ${
                      exampleLesson.id === lesson.id
                        ? ""
                        : `<a href="#/lesson/${escapeHtml(exampleLesson.id)}">${escapeHtml(exampleLesson.id)} ${escapeHtml(convertChinese(exampleLesson.title))}で見る</a>`
                    }
                  </article>
                `,
              )
              .join("")
          : `<p class="vocab-no-example">この単語を使った例文は、まだ会話文の中にありません。</p>`
      }
    </section>
  `;
}

function vocabularyHtml(lesson) {
  const detail = vocabDetailHtml(lesson);
  // On the two-column phone layout, opening the full-width detail right
  // after a left-column card would leave the right cell empty. Insert it
  // after the row is filled instead.
  const selectedIndex =
    state.selectedVocab?.lessonId === lesson.id ? state.selectedVocab.index : -1;
  const detailAfterIndex =
    window.innerWidth <= 760 &&
    selectedIndex % 2 === 0 &&
    selectedIndex + 1 < lesson.vocabulary.length
      ? selectedIndex + 1
      : selectedIndex;
  const cards = lesson.vocabulary
    .map((item, index) => {
      const selected =
        state.selectedVocab?.lessonId === lesson.id && state.selectedVocab?.index === index;
      const rowKey = audioKey("vocab", lesson.id, index);
      return `
        <div
          class="vocab-card ${selected ? "is-selected" : ""} ${speechState.activeKey === rowKey ? "is-playing" : ""}"
          data-audio-row-key="${escapeHtml(rowKey)}"
        >
          <button
            type="button"
            class="vocab-main"
            data-vocab-index="${index}"
            aria-expanded="${String(selected)}"
          >
            <strong lang="${zhLang()}">${escapeHtml(convertChinese(item.zh))}</strong>
            <span class="pinyin">${escapeHtml(item.pinyin)}</span>
            <span class="ja">${escapeHtml(item.ja)}</span>
          </button>
          ${audioButtonHtml("vocab", lesson, index, "この単語を再生")}
        </div>
        ${index === detailAfterIndex ? detail : ""}
      `;
    })
    .join("");

  if (state.difficulty === "advanced") {
    return `
      <details class="vocabulary-details" ${detail ? "open" : ""}>
        <summary>単語を表示する</summary>
        <div class="vocabulary-grid">${cards}</div>
      </details>
    `;
  }

  return `<div class="vocabulary-grid">${cards}</div>`;
}

// Free-talk questions follow the same difficulty rules as dialogue:
// beginner shows zh+pinyin+ja, intermediate hides Japanese until tap,
// advanced shows Chinese only until tap. The whole card is the tap target,
// reusing the utterance reveal handler via data-utterance-key.
function freeTalkHtml(lesson) {
  const questions = lesson.freeTalk || [];
  if (!questions.length) return "";
  const cards = questions
    .map((item, index) => {
      const key = `${lesson.id}:free:${index}`;
      const revealed = state.revealed.has(key);
      const showPinyin = state.difficulty !== "advanced" || revealed;
      const showJapanese = state.difficulty === "beginner" || revealed;
      const toggleable = state.difficulty !== "beginner";
      const hint =
        toggleable && !revealed
          ? `<span class="reveal-hint">タップで${state.difficulty === "advanced" ? "ピンインと日本語訳" : "日本語訳"}を表示</span>`
          : "";
      return `
        <button
          type="button"
          class="utterance free-talk-question ${toggleable ? "is-toggleable" : ""}"
          data-utterance-key="${escapeHtml(key)}"
          aria-expanded="${toggleable ? String(revealed) : "true"}"
          ${toggleable ? "" : "disabled"}
        >
          <span class="speaker-row">
            <span class="speaker free-talk-mark" aria-hidden="true">Q${index + 1}</span>
            <span>
              <span class="zh" lang="${zhLang()}">${escapeHtml(convertChinese(item.zh))}</span>
              ${showPinyin ? `<span class="pinyin">${escapeHtml(item.pinyin)}</span>` : ""}
              ${showJapanese ? `<span class="ja">${escapeHtml(item.ja)}</span>` : ""}
              ${hint}
            </span>
          </span>
        </button>
      `;
    })
    .join("");
  return `
    <h2 class="section-title">フリートーク</h2>
    <section class="dialogue free-talk" aria-label="フリートーク">
      ${cards}
    </section>
  `;
}

function renderLesson(id) {
  const lesson = lessonById(id);
  if (!lesson) {
    app.innerHTML = `
      <p class="error">レッスンが見つかりませんでした。</p>
      <p><a class="back-link" href="#/">一覧へ戻る</a></p>
    `;
    return;
  }

  storageSet(STORAGE_KEYS.lastLesson, lesson.id);
  const index = state.lessons.findIndex((item) => item.id === lesson.id);
  const previous = state.lessons[index - 1];
  const next = state.lessons[index + 1];

  app.innerHTML = `
    <div class="detail-top">
      <a class="back-link" href="#/">← 一覧へ</a>
      <span class="lesson-number">${escapeHtml(lesson.id)} / ${escapeHtml(state.lessons.length)}</span>
    </div>

    <article class="detail-card">
      <p class="eyebrow">Lesson ${escapeHtml(lesson.id)}</p>
      <h1 class="detail-title" lang="${zhLang()}">${escapeHtml(convertChinese(lesson.title))}</h1>
      <p class="detail-category"><span class="category-badge">${escapeHtml(lesson.category || "未分類")}</span></p>
      <p class="mode-note">${escapeHtml(difficultyNote())}</p>
      <p id="audioStatus" class="audio-status" role="status" aria-live="polite" ${speechState.message ? "" : "hidden"}>${escapeHtml(speechState.message)}</p>

      <div class="section-head">
        <h2 class="section-title">会話文</h2>
        <button
          type="button"
          class="play-all-button ${speechState.queueKey === `${lesson.id}:all` ? "is-playing" : ""}"
          data-audio-all="${escapeHtml(lesson.id)}:all"
          aria-pressed="${String(speechState.queueKey === `${lesson.id}:all`)}"
        ><span aria-hidden="true">${speechState.queueKey === `${lesson.id}:all` ? "■" : "▶"}</span> ${speechState.queueKey === `${lesson.id}:all` ? "停止" : "通し再生"}</button>
      </div>
      <section class="dialogue" aria-label="会話文">
        ${lesson.dialogue.map((item, itemIndex) => utteranceHtml(lesson, item, itemIndex)).join("")}
      </section>

      <h2 class="section-title">単語</h2>
      ${vocabularyHtml(lesson)}

      ${freeTalkHtml(lesson)}
    </article>

    <nav class="detail-nav" aria-label="レッスン移動">
      ${
        previous
          ? `<a class="nav-link" href="#/lesson/${escapeHtml(previous.id)}">← ${escapeHtml(previous.id)} ${escapeHtml(convertChinese(previous.title))}</a>`
          : `<span class="nav-link" aria-disabled="true">← 前のレッスンなし</span>`
      }
      ${
        next
          ? `<a class="nav-link" href="#/lesson/${escapeHtml(next.id)}">${escapeHtml(next.id)} ${escapeHtml(convertChinese(next.title))} →</a>`
          : `<span class="nav-link" aria-disabled="true">次のレッスンなし →</span>`
      }
    </nav>
  `;

  document.querySelectorAll("[data-vocab-index]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.vocabIndex);
      const alreadySelected =
        state.selectedVocab?.lessonId === lesson.id && state.selectedVocab?.index === index;
      state.selectedVocab = alreadySelected ? null : { lessonId: lesson.id, index };
      renderLesson(id);
      if (!alreadySelected) {
        document.querySelector(".vocab-detail")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });
  });

  document.querySelector("[data-vocab-close]")?.addEventListener("click", () => {
    state.selectedVocab = null;
    renderLesson(id);
  });

  document.querySelector("[data-audio-all]")?.addEventListener("click", () => {
    toggleSpeech(
      lesson.dialogue.map((item, itemIndex) => ({
        key: audioKey("dialogue", lesson.id, itemIndex),
        text: item.zh,
        rate: 0.92,
        file: audioFileFor("dialogue", lesson.id, itemIndex),
      })),
      `${lesson.id}:all`,
    );
  });

  document.querySelectorAll("[data-audio-kind]").forEach((button) => {
    button.addEventListener("click", () => {
      const kind = button.dataset.audioKind;
      const index = Number(button.dataset.audioIndex);
      const item = kind === "dialogue" ? lesson.dialogue[index] : lesson.vocabulary[index];
      if (!item) return;
      toggleSpeech([
        {
          key: audioKey(kind, lesson.id, index),
          text: item.zh,
          rate: kind === "vocab" ? 0.85 : 0.92,
          file: audioFileFor(kind, lesson.id, index),
        },
      ]);
    });
  });

  updateAudioButtons();

  document.querySelectorAll("[data-utterance-key]").forEach((button) => {
    button.addEventListener("click", () => {
      if (state.difficulty === "beginner") return;
      const key = button.dataset.utteranceKey;
      if (state.revealed.has(key)) {
        state.revealed.delete(key);
      } else {
        state.revealed.add(key);
      }
      renderLesson(id);
    });
  });
}

function render() {
  syncControls();
  if (!state.lessons.length) {
    app.innerHTML = `<p class="loading">読み込み中…</p>`;
    return;
  }
  const route = currentRoute();
  if (route.name === "lesson") {
    renderLesson(route.id);
  } else {
    renderList();
  }
}

document.querySelectorAll("[data-script-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    state.scriptMode = button.dataset.scriptMode;
    storageSet(STORAGE_KEYS.scriptMode, state.scriptMode);
    render();
    if (state.scriptMode === "traditional") {
      void ensureConverterLoaded();
    }
  });
});

document.querySelectorAll("[data-difficulty]").forEach((button) => {
  button.addEventListener("click", () => {
    state.difficulty = button.dataset.difficulty;
    storageSet(STORAGE_KEYS.difficulty, state.difficulty);
    state.revealed.clear();
    render();
  });
});

window.addEventListener("hashchange", () => {
  stopSpeech();
  state.revealed.clear();
  state.selectedVocab = null;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

async function init() {
  syncControls();
  if ("speechSynthesis" in window) {
    // Voice lists load asynchronously in some browsers; warm it up so the
    // mainland voice can be picked on the first tap.
    window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", () => {
      window.speechSynthesis.getVoices();
    });
  }
  if (state.scriptMode === "traditional") {
    void ensureConverterLoaded();
  }
  try {
    const response = await fetch(`data/lessons.json?v=${DATA_VERSION}`, { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    state.lessons = data.lessons || [];
    state.categories = data.categories || [];
    try {
      const manifestResponse = await fetch(`data/audio-manifest.json?v=${DATA_VERSION}`, {
        cache: "no-cache",
      });
      if (manifestResponse.ok) state.audioManifest = await manifestResponse.json();
    } catch {
      // No manifest: playback falls back to device speech synthesis.
      state.audioManifest = null;
    }
    const lessonCount = document.querySelector("#lessonCount");
    if (lessonCount) lessonCount.textContent = `${state.lessons.length} lessons`;
    buildSearchIndex();
    if (
      state.category !== "all" &&
      !state.lessons.some((lesson) => lesson.category === state.category)
    ) {
      state.category = "all";
      storageSet(STORAGE_KEYS.category, state.category);
    }
    render();
  } catch (error) {
    app.innerHTML = `
      <p class="error">レッスンデータを読み込めませんでした。data/lessons.json が生成されているか確認してください。</p>
    `;
    console.error(error);
  }
}

init();
