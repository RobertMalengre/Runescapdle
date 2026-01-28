// Runescapdle MVP (vanilla JS).
// - Client-side only
// - Autocomplete for quest names (excludes already guessed)
// - Grid reveals per guess with flip animation
// - Daily quest selection (UTC deterministic)
// - Local streak tracking via localStorage

const DATA_URL = "./data/quests.json";
const DEV_RANDOM_QUEST = true; // ← set to false when done testing

// Official-ish tiers (you said: match what the wiki shows).
// Difficulty includes "Special" on the wiki for some content; you said you want to exclude those from your dataset.
const DIFFICULTY_LABEL = {
  Novice: "Novice",
  Intermediate: "Intermediate",
  Experienced: "Experienced",
  Master: "Master",
  Grandmaster: "Grandmaster",
  Special: "Special",
};

const LENGTH_LABEL = {
  "Very short": "Very short",
  Short: "Short",
  Medium: "Medium",
  Long: "Long",
  "Very long": "Very long",
};

const el = {
  input: document.getElementById("guessInput"),
  submit: document.getElementById("submitBtn"),
  suggestions: document.getElementById("suggestions"),
  grid: document.getElementById("grid"),
  dayNum: document.getElementById("dayNum"),
  streak: document.getElementById("streak"),
  toast: document.getElementById("toast"),
};

let quests = [];
let answer = null;
let guessedIds = new Set();
let selectedSuggestionIndex = -1;
let currentSuggestions = [];

// ---------- Utilities ----------

function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.toast.classList.add("hidden"), 2200);
}

function normalizeName(s) {
  return (s ?? "").toLowerCase().trim().replace(/\s+/g, " ");
}

// Name length rule:
// count alphanumeric only (letters + digits), ignore spaces, punctuation, symbols.
// This avoids weirdness with "&", apostrophes, colons, etc.
function nameLenAlphaNum(name) {
  const m = (name ?? "").match(/[a-z0-9]/gi);
  return m ? m.length : 0;
}

function dayNumberUTC(date = new Date()) {
  const utcMidnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.floor(utcMidnight / 86400000);
}

function mulberry32(seed) {
  return function () {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function questOfTheDayIndex(questsLen, dayNum) {
  const rng = mulberry32(dayNum);
  return Math.floor(rng() * questsLen);
}

function cmpEqual(value, target) {
  return { ok: value === target, arrow: "" };
}

function cmpWithArrow(value, target) {
  if (value === target) return { ok: true, arrow: "" };
  return { ok: false, arrow: value < target ? "up" : "down" };
}

function compareGuess(guess, ans) {
  return {
    difficulty: cmpEqual(guess.difficulty, ans.difficulty),
    length: cmpEqual(guess.length, ans.length),
    startArea: cmpEqual(guess.startArea, ans.startArea),
    year: cmpWithArrow(guess.year, ans.year),
    nameLen: cmpWithArrow(guess.nameLen, ans.nameLen),
  };
}

function arrowChar(dir) {
  if (dir === "up") return "↑";
  if (dir === "down") return "↓";
  return "";
}

function escapeHtml(s) {
  return (s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#039;");
}

// ---------- Suggestions ----------

function getSuggestions(input, limit = 10) {
  const q = normalizeName(input);
  if (!q) return [];
  return quests
    .filter(x => !guessedIds.has(x.id) && x.nameNorm.startsWith(q))
    .slice(0, limit);
}

function renderSuggestions(items) {
  currentSuggestions = items;
  selectedSuggestionIndex = -1;

  if (!items.length) {
    el.suggestions.classList.add("hidden");
    el.suggestions.innerHTML = "";
    return;
  }

  el.suggestions.classList.remove("hidden");
  el.suggestions.innerHTML = items.map((q, idx) => {
    const meta = `${q.year} • ${q.startArea}`;
    return `
      <div class="suggestion" role="option" data-idx="${idx}" aria-selected="false">
        <div class="suggestion__name">${escapeHtml(q.name)}</div>
        <div class="suggestion__meta">${escapeHtml(meta)}</div>
      </div>
    `;
  }).join("");

  // Click select
  el.suggestions.querySelectorAll(".suggestion").forEach(node => {
    node.addEventListener("mousedown", (ev) => {
      // mousedown so it triggers before input loses focus
      ev.preventDefault();
      const idx = Number(node.dataset.idx);
      chooseSuggestion(idx);
    });
  });
}

function highlightSuggestion(newIdx) {
  const nodes = el.suggestions.querySelectorAll(".suggestion");
  nodes.forEach(n => n.setAttribute("aria-selected", "false"));
  if (newIdx >= 0 && newIdx < nodes.length) {
    nodes[newIdx].setAttribute("aria-selected", "true");
    selectedSuggestionIndex = newIdx;
  } else {
    selectedSuggestionIndex = -1;
  }
}

function chooseSuggestion(idx) {
  const item = currentSuggestions[idx];
  if (!item) return;
  el.input.value = item.name;
  renderSuggestions([]);
  el.submit.disabled = false;
  el.input.focus();
}

// ---------- Grid rendering ----------

function makeTile(frontLabel, backText, isOk, arrowDir, delayMs) {
  const colorClass = isOk ? "green" : "red";
  const arrow = (!isOk && arrowDir) ? `<span class="arrow">${arrowChar(arrowDir)}</span>` : "";
  return `
    <div class="tile ${colorClass}" style="animation-delay:${delayMs}ms">
      ${arrow}
      <div class="tileInner">
        <div class="face front">${escapeHtml(frontLabel)}</div>
        <div class="face back">${escapeHtml(backText)}</div>
      </div>
    </div>
  `;
}

function addGuessRow(guess, result, reveal = true) {
  const tilesHtml = [
    makeTile("Difficulty", DIFFICULTY_LABEL[guess.difficulty] ?? String(guess.difficulty), result.difficulty.ok, "", 0),
    makeTile("Length", LENGTH_LABEL[guess.length] ?? String(guess.length), result.length.ok, "", 120),
    makeTile("Start area", guess.startArea, result.startArea.ok, "", 240),
    makeTile("Release year", String(guess.year), result.year.ok, result.year.arrow, 360),
    makeTile("Name length", String(guess.nameLen), result.nameLen.ok, result.nameLen.arrow, 480),
  ].join("");

  const row = document.createElement("div");
  row.className = "gridRow";
  row.innerHTML = tilesHtml;

  el.grid.prepend(row);

  if (reveal) {
    const tiles = [...row.querySelectorAll(".tile")];
    tiles.forEach((t, i) => {
      setTimeout(() => t.classList.add("reveal"), 120 + i * 120);
    });
  }
}

// ---------- Local save / streak ----------

function storageKey(dayNum) {
  return `runescapdle:v1:${dayNum}`;
}

function loadState(dayNum) {
  try {
    const raw = localStorage.getItem(storageKey(dayNum));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveState(dayNum, state) {
  localStorage.setItem(storageKey(dayNum), JSON.stringify(state));
}

function loadStreak() {
  try {
    const raw = localStorage.getItem("runescapdle:streak:v1");
    return raw ? JSON.parse(raw) : { streak: 0, lastWinDay: null };
  } catch {
    return { streak: 0, lastWinDay: null };
  }
}

function saveStreak(obj) {
  localStorage.setItem("runescapdle:streak:v1", JSON.stringify(obj));
}

function updateStreakOnWin(todayDay) {
  const s = loadStreak();
  const last = s.lastWinDay;
  if (last === null) {
    s.streak = 1;
  } else if (last === todayDay - 1) {
    s.streak += 1;
  } else if (last < todayDay - 1) {
    s.streak = 1;
  }
  s.lastWinDay = todayDay;
  saveStreak(s);
  return s.streak;
}

// ---------- Main flow ----------

async function init() {
  quests = await fetch(DATA_URL).then(r => r.json());

  // Ensure derived fields exist (nameNorm, nameLen) even if missing.
  quests = quests.map(q => ({
    ...q,
    nameNorm: q.nameNorm ?? normalizeName(q.name),
    nameLen: q.nameLen ?? nameLenAlphaNum(q.name),
  }));

  // Exclude "Special" difficulties if they exist in the dataset (you said you want to leave those out).
  quests = quests.filter(q => q.difficulty !== "Special");

  let dayNum;

  if (DEV_RANDOM_QUEST) {
    dayNum = Math.floor(Math.random() * 1_000_000); // fake day for storage keys
    const idx = Math.floor(Math.random() * quests.length);
    answer = quests[idx];
    el.dayNum.textContent = "DEV";
  } else {
    dayNum = dayNumberUTC();
    el.dayNum.textContent = String(dayNum);
    const idx = questOfTheDayIndex(quests.length, dayNum);
    answer = quests[idx];
  }


  // Load today's progress
  const saved = loadState(dayNum);
  if (saved?.guessedIds?.length) {
    guessedIds = new Set(saved.guessedIds);
  }

  // Render saved rows (so refresh doesn't wipe you)
  if (saved?.guesses?.length) {
    // Render in the original order (first guess at top)
    // Our grid prepends, so render from last to first.
    for (let i = saved.guesses.length - 1; i >= 0; i--) {
      const g = saved.guesses[i];
      const res = compareGuess(g, answer);
      addGuessRow(g, res, false);
    }
    // After rendering, reveal quickly
    setTimeout(() => {
      document.querySelectorAll(".tile").forEach(t => t.classList.add("reveal"));
    }, 60);
  }

  // Streak display
  const streakObj = loadStreak();
  el.streak.textContent = String(streakObj.streak ?? 0);

  // If already won today, disable input
  if (saved?.won) {
    el.input.disabled = true;
    el.submit.disabled = true;
    toast("You already solved today's quest.");
  }

  wireEvents(dayNum);
}

function findQuestByNameExact(name) {
  const n = normalizeName(name);
  return quests.find(q => q.nameNorm === n) ?? null;
}

function wireEvents(dayNum) {
  el.input.addEventListener("input", () => {
    const items = getSuggestions(el.input.value, 10);
    renderSuggestions(items);
    el.submit.disabled = !findQuestByNameExact(el.input.value);
  });

  el.input.addEventListener("keydown", (e) => {
    if (el.suggestions.classList.contains("hidden")) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.min(selectedSuggestionIndex + 1, currentSuggestions.length - 1);
      highlightSuggestion(next);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.max(selectedSuggestionIndex - 1, 0);
      highlightSuggestion(next);
    } else if (e.key === "Enter") {
      // If a suggestion is highlighted, pick it; otherwise submit if exact match
      if (selectedSuggestionIndex >= 0) {
        e.preventDefault();
        chooseSuggestion(selectedSuggestionIndex);
      } else {
        submitGuess(dayNum);
      }
    } else if (e.key === "Escape") {
      renderSuggestions([]);
    }
  });

  // Clicking outside closes suggestions
  document.addEventListener("click", (e) => {
    const within = el.suggestions.contains(e.target) || el.input.contains(e.target);
    if (!within) renderSuggestions([]);
  });

  el.submit.addEventListener("click", () => submitGuess(dayNum));
}

function submitGuess(dayNum) {
  const q = findQuestByNameExact(el.input.value);
  if (!q) {
    toast("Pick a quest from the list (exact match).");
    return;
  }
  if (guessedIds.has(q.id)) {
    toast("You already guessed that quest.");
    return;
  }

  guessedIds.add(q.id);

  const guess = {
    id: q.id,
    name: q.name,
    difficulty: q.difficulty,
    length: q.length,
    startArea: q.startArea,
    year: q.year,
    nameLen: q.nameLen,
  };

  const res = compareGuess(guess, answer);
  addGuessRow(guess, res, true);

  // Save progress
  const prev = loadState(dayNum) ?? { guesses: [], guessedIds: [], won: false };
  prev.guesses.push(guess);
  prev.guessedIds = Array.from(guessedIds);
  saveState(dayNum, prev);

  // Clear input + suggestions
  el.input.value = "";
  renderSuggestions([]);
  el.submit.disabled = true;

  // Win check
  if (guess.id === answer.id) {
    prev.won = true;
    saveState(dayNum, prev);

    const newStreak = updateStreakOnWin(dayNum);
    el.streak.textContent = String(newStreak);

    el.input.disabled = true;
    el.submit.disabled = true;
    toast(`Victory! Streak: ${newStreak}`);
  }
}

init().catch(err => {
  console.error(err);
  toast("Failed to load quests dataset.");
});
