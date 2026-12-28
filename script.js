const CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vToicUZ8Hmh_kzoz-K6Vpy_ci2B4c8-nr5kK-KOVmAEYhS4IJ2PdVh4EgaQvzIrfOTMddlQG6Vp0drm/pub?gid=0&single=true&output=csv";
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const VOWELS = new Set(["A", "E", "I", "O", "U"]);
const LETTER_POINTS = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1,
  J: 8, K: 5, L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1,
  S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10
};
const FALLBACK_WORDS = [
  "ABOUT", "ABOVE", "APPLE", "BEACH", "BRAIN", "BREAD", "BRING", "CHAIR",
  "CHART", "CLEAN", "CLOUD", "COAST", "CRANE", "DANCE", "DREAM", "EARTH",
  "FLAME", "FRESH", "FRUIT", "GHOST", "GLASS", "GRACE", "GRAIN", "GREEN",
  "HAPPY", "HEART", "HOUSE", "LIGHT", "MAGIC", "MARCH", "MUSIC", "NIGHT",
  "OCEAN", "PAINT", "PAPER", "PARTY", "PEACE", "PLANT", "PLATE", "POWER",
  "PRIME", "QUIET", "RADIO", "RIVER", "ROUND", "SCORE", "SHAPE", "SHARE",
  "SHIRT", "SLIDE", "SMILE", "SOUND", "SPACE", "SPARK", "SPEAK", "STAGE",
  "STAIR", "STONE", "STORE", "STORY", "STUDY", "SWEET", "TABLE", "THINK",
  "TIGER", "TODAY", "TRACK", "TRAIN", "TRAIL", "WATER", "WORLD", "WRITE"
];

const STATS_KEY = "gameNameTbdStatsV1";
const WORD_CACHE_KEY = "gameNameTbdWordCacheV1";
const BELT_SPEED = 36;
const DIVIDER_HEIGHT = 18;
const DRAG_THRESHOLD = 10;

const appEl = document.getElementById("app");
const scoreEl = document.getElementById("score-value");
const bestEl = document.getElementById("best-value");
const startBestEl = document.getElementById("start-best");
const dictStatusEl = document.getElementById("dict-status");
const pauseBtn = document.getElementById("pause-btn");
const soundBtn = document.getElementById("sound-btn");
const resetBtn = document.getElementById("reset-btn");
const beltLaneEl = document.getElementById("belt-lane");
const beltTrackEl = document.getElementById("belt-track");
const indicatorLights = document.querySelectorAll(".indicator-light");
const gridPanelEl = document.getElementById("grid-panel");
const floatLayerEl = document.getElementById("float-layer");
const startOverlayEl = document.getElementById("start-overlay");
const playBtn = document.getElementById("play-btn");
const gameoverOverlayEl = document.getElementById("gameover-overlay");
const gameoverBestTagEl = document.getElementById("gameover-best-tag");
const gameoverScoreEl = document.getElementById("gameover-score");
const gameoverBestEl = document.getElementById("gameover-best");
const gameoverWordsEl = document.getElementById("gameover-words");
const playAgainBtn = document.getElementById("play-again-btn");

let wordSet = new Set(FALLBACK_WORDS);
let usedWords = new Set();
let score = 0;
let highScore = 0;
let beatBestThisRun = false;
let gameStarted = false;
let gameOver = false;
let paused = false;
let muted = false;
let resetConfirmTimer = null;
let audioCtx = null;

let tileSize = 50;
let beltGap = 5;
let gridGap = 5;
let rowGap = 12;
let beltWidth = 66;
let lastLayoutW = 0;
let lastLayoutH = 0;

let board = [];
let rowValid = [];
let rowDuplicate = [];
let rowClearing = [];

let beltItems = [];
let beltEls = new Map();
let beltScroll = 0;
let nextBeltId = 1;
let currentPass = 1;
let pendingCounts = {};
let bumpedLetters = new Set();
let currentLoopList = [];
let loopCursor = 0;
let passStats = {};
let idlePasses = 0;
let lastTileTakenPass = 0;
let lastFrameTime = 0;

let dragState = null;
let ghostEl = null;
let hoveredSlotKey = null;

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (err) {}
}

function loadHighScore() {
  const raw = readStorage(STATS_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.highScore === "number" && parsed.highScore >= 0) {
      highScore = Math.floor(parsed.highScore);
    }
  } catch (err) {}
}

function saveHighScore() {
  writeStorage(STATS_KEY, JSON.stringify({ highScore }));
}

function parseCsvColumnA(csvText) {
  const words = new Set();
  const lines = csvText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const commaIdx = line.indexOf(",");
    const raw = (commaIdx === -1 ? line : line.slice(0, commaIdx))
      .replace(/^"|"$/g, "")
      .trim()
      .toUpperCase();
    if (raw.length === 5 && /^[A-Z]{5}$/.test(raw)) {
      words.add(raw);
    }
  }
  return words;
}

async function loadWordList() {
  const cached = readStorage(WORD_CACHE_KEY);
  if (cached) {
    const cachedWords = cached.split(",").filter((w) => w.length === 5);
    if (cachedWords.length > 100) {
      wordSet = new Set(cachedWords);
      dictStatusEl.textContent = `${wordSet.size} WORDS READY`;
    }
  }
  try {
    const res = await fetch(CSV_URL, { cache: "no-store" });
    if (!res.ok) throw new Error("FETCH FAILED");
    const text = await res.text();
    const parsed = parseCsvColumnA(text);
    if (parsed.size > 0) {
      wordSet = parsed;
      writeStorage(WORD_CACHE_KEY, Array.from(parsed).join(","));
      dictStatusEl.textContent = `${wordSet.size} WORDS READY`;
      revalidateAllRows();
    } else if (!cached) {
      dictStatusEl.textContent = `BACKUP LIST (${wordSet.size})`;
    }
  } catch (err) {
    if (wordSet.size > FALLBACK_WORDS.length) {
      dictStatusEl.textContent = `CACHED LIST (${wordSet.size})`;
    } else {
      dictStatusEl.textContent = `BACKUP LIST (${wordSet.size})`;
    }
  }
}

function ensureAudio() {
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }
}

function playToneSequence(notes, type, peakGain, step, duration) {
  if (muted) return;
  try {
    ensureAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    notes.forEach((freq, idx) => {
      const start = now + idx * step;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peakGain, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    });
  } catch (err) {}
}

function playScoreSound() {
  playToneSequence([523.25, 659.25], "sine", 0.11, 0.065, 0.24);
}

function playRejectSound() {
  playToneSequence([210, 175], "triangle", 0.09, 0.08, 0.14);
}

function playGameOverSound() {
  playToneSequence([392, 329.63, 261.63], "triangle", 0.1, 0.13, 0.28);
}

function updateHud() {
  scoreEl.textContent = String(score);
  bestEl.textContent = String(highScore);
  startBestEl.textContent = `BEST: ${highScore}`;
  pauseBtn.textContent = paused ? "GO" : "PAUSE";
  pauseBtn.classList.toggle("is-active", paused);
  soundBtn.textContent = muted ? "MUTE" : "SFX";
  soundBtn.classList.toggle("is-active", muted);
}

function updateLights() {
  for (let i = 0; i < indicatorLights.length; i++) {
    indicatorLights[i].classList.toggle("is-on", i < idlePasses);
  }
}

function initPendingCounts() {
  pendingCounts = {};
  for (let i = 0; i < ALPHABET.length; i++) {
    pendingCounts[ALPHABET[i]] = 1;
  }
  bumpedLetters = new Set();
}

function buildLoopList(counts) {
  const list = [];
  for (let i = 0; i < ALPHABET.length; i++) {
    const ch = ALPHABET[i];
    const n = counts[ch] || 0;
    for (let k = 0; k < n; k++) {
      list.push(ch);
    }
  }
  return list;
}

function initPassStats(passNum, list) {
  const stats = {};
  for (let i = 0; i < list.length; i++) {
    const ch = list[i];
    if (!stats[ch]) {
      stats[ch] = { spawned: 0, used: 0, exited: 0 };
    }
    stats[ch].spawned++;
  }
  passStats[passNum] = stats;
}

function pruneOldPassStats() {
  let minActivePass = currentPass;
  for (let i = 0; i < beltItems.length; i++) {
    if (beltItems[i].pass < minActivePass) minActivePass = beltItems[i].pass;
  }
  Object.keys(passStats).forEach((key) => {
    const p = Number(key);
    if (p < minActivePass - 1) {
      delete passStats[key];
    }
  });
}

function duplicateAndBump(letter) {
  if (!pendingCounts[letter] || pendingCounts[letter] <= 0) return;

  let minPts = Infinity;
  let candidates = [];
  for (let i = 0; i < ALPHABET.length; i++) {
    const ch = ALPHABET[i];
    if (ch === letter || VOWELS.has(ch)) continue;
    if (pendingCounts[ch] > 0 && !bumpedLetters.has(ch)) {
      const pts = LETTER_POINTS[ch];
      if (pts < minPts) {
        minPts = pts;
        candidates = [ch];
      } else if (pts === minPts) {
        candidates.push(ch);
      }
    }
  }

  if (candidates.length === 0) return;
  const victim = candidates[Math.floor(Math.random() * candidates.length)];
  pendingCounts[letter]++;
  pendingCounts[victim]--;
  if (pendingCounts[victim] === 0) {
    bumpedLetters.add(victim);
  }
}

function handleTileExited(item) {
  const stats = passStats[item.pass];
  if (!stats || !stats[item.letter]) return;
  const entry = stats[item.letter];
  entry.exited++;
  if (entry.exited === entry.spawned && entry.used === 0) {
    duplicateAndBump(item.letter);
  }
}

function createBeltElement(item) {
  const el = document.createElement("div");
  el.className = "belt-item";
  el.dataset.beltId = String(item.id);
  if (item.type === "divider") {
    el.classList.add("belt-divider");
    el.textContent = `PASS ${item.pass}`;
  } else {
    el.classList.add("tile");
    el.innerHTML = `<span class="tile-letter">${item.letter}</span><span class="tile-pts">${LETTER_POINTS[item.letter]}</span>`;
  }
  el.style.top = `${item.y}px`;
  beltTrackEl.appendChild(el);
  beltEls.set(item.id, el);
  return el;
}

function spawnNextBeltItem(startY) {
  let y = startY;
  if (beltItems.length > 0) {
    const last = beltItems[beltItems.length - 1];
    y = last.y + last.h + beltGap;
  }

  if (loopCursor >= currentLoopList.length) {
    loopCursor = 0;
    currentPass++;
    pruneOldPassStats();
    currentLoopList = buildLoopList(pendingCounts);
    initPassStats(currentPass, currentLoopList);
    const divider = {
      id: nextBeltId++,
      type: "divider",
      pass: currentPass,
      y,
      h: DIVIDER_HEIGHT
    };
    beltItems.push(divider);
    createBeltElement(divider);
    return;
  }

  const letter = currentLoopList[loopCursor++];
  const item = {
    id: nextBeltId++,
    type: "tile",
    letter,
    pass: currentPass,
    used: false,
    y,
    h: tileSize
  };
  beltItems.push(item);
  createBeltElement(item);
}

function fillBeltBottom() {
  const laneH = beltLaneEl.clientHeight || 600;
  const threshold = beltScroll + laneH + (tileSize + beltGap) * 2;
  let guard = 0;
  while (guard < 80) {
    guard++;
    if (beltItems.length === 0) {
      spawnNextBeltItem(beltScroll + 8);
      continue;
    }
    const last = beltItems[beltItems.length - 1];
    if (last.y + last.h >= threshold) break;
    spawnNextBeltItem(last.y + last.h + beltGap);
  }
}

function resetBelt() {
  beltItems = [];
  beltEls.forEach((el) => el.remove());
  beltEls.clear();
  beltScroll = 0;
  lastFrameTime = 0;
  beltTrackEl.style.transform = "translate3d(0, 0, 0)";
  currentPass = 1;
  initPendingCounts();
  currentLoopList = buildLoopList(pendingCounts);
  loopCursor = 0;
  passStats = {};
  initPassStats(1, currentLoopList);
  fillBeltBottom();
}

function reflowBelt() {
  if (beltItems.length === 0) {
    fillBeltBottom();
    return;
  }
  let y = beltItems[0].y;
  for (let i = 0; i < beltItems.length; i++) {
    const item = beltItems[i];
    item.h = item.type === "divider" ? DIVIDER_HEIGHT : tileSize;
    item.y = y;
    const el = beltEls.get(item.id);
    if (el) el.style.top = `${item.y}px`;
    y += item.h + beltGap;
  }
  fillBeltBottom();
}

function scoreWord(word) {
  let total = 0;
  for (let i = 0; i < word.length; i++) {
    total += LETTER_POINTS[word[i]] || 0;
  }
  return total;
}

function evaluateRow(r) {
  const row = board[r];
  if (!row || row.some((ch) => ch === null)) {
    rowValid[r] = false;
    rowDuplicate[r] = false;
    return false;
  }
  const word = row.join("");
  if (!wordSet.has(word)) {
    rowValid[r] = false;
    rowDuplicate[r] = false;
    return false;
  }
  if (usedWords.has(word)) {
    rowValid[r] = false;
    rowDuplicate[r] = true;
    return false;
  }
  rowValid[r] = true;
  rowDuplicate[r] = false;
  return true;
}

function revalidateAllRows() {
  for (let r = 0; r < board.length; r++) {
    evaluateRow(r);
  }
  renderBoard();
}

function renderRow(r) {
  const rowEl = gridPanelEl.children[r];
  if (!rowEl) return;
  const isValid = rowValid[r] && !rowClearing[r];
  const isDup = rowDuplicate[r] && !rowClearing[r];
  rowEl.classList.toggle("is-valid", isValid);
  rowEl.classList.toggle("is-duplicate", isDup);

  const oldBadge = rowEl.querySelector(".row-badge");
  if (oldBadge) oldBadge.remove();

  if (isValid) {
    const word = board[r].join("");
    const badge = document.createElement("div");
    badge.className = "row-badge";
    badge.dataset.row = String(r);
    badge.textContent = `TAP +${scoreWord(word)}`;
    rowEl.appendChild(badge);
  } else if (isDup) {
    const badge = document.createElement("div");
    badge.className = "row-badge is-duplicate";
    badge.dataset.row = String(r);
    badge.textContent = "USED";
    rowEl.appendChild(badge);
  }

  for (let c = 0; c < 5; c++) {
    const slotEl = rowEl.children[c];
    if (!slotEl || !slotEl.classList.contains("grid-slot")) continue;
    slotEl.innerHTML = "";
    const ch = board[r][c];
    if (ch !== null) {
      const tileEl = document.createElement("div");
      tileEl.className = "tile";
      if (isValid) tileEl.classList.add("is-valid");
      if (isDup) tileEl.classList.add("is-duplicate");
      if (rowClearing[r]) tileEl.classList.add("is-valid", "tile-clearing");
      if (dragState && dragState.source === "grid" && dragState.moved && dragState.fromRow === r && dragState.fromCol === c) {
        tileEl.classList.add("is-dragging-source");
      }
      tileEl.dataset.row = String(r);
      tileEl.dataset.col = String(c);
      tileEl.innerHTML = `<span class="tile-letter">${ch}</span><span class="tile-pts">${LETTER_POINTS[ch]}</span>`;
      slotEl.appendChild(tileEl);
    }
  }
}

function renderBoard() {
  gridPanelEl.innerHTML = "";
  for (let r = 0; r < board.length; r++) {
    const rowEl = document.createElement("div");
    rowEl.className = "word-row";
    rowEl.dataset.row = String(r);
    for (let c = 0; c < 5; c++) {
      const slotEl = document.createElement("div");
      slotEl.className = "grid-slot";
      slotEl.dataset.row = String(r);
      slotEl.dataset.col = String(c);
      rowEl.appendChild(slotEl);
    }
    gridPanelEl.appendChild(rowEl);
    renderRow(r);
  }
}

function computeLayout() {
  const w = appEl.clientWidth;
  const h = appEl.clientHeight;
  if (lastLayoutW && w === lastLayoutW && Math.abs(h - lastLayoutH) < 2) {
    return;
  }

  const headerH = 68;
  const padX = 16;
  const railW = 22;
  const laneGap = 8;
  const beltPad = 14;
  const nextGridGap = w < 375 ? 4 : 5;
  const nextRowGap = h < 660 ? 10 : 12;
  const nextBeltGap = 5;
  const fixedW = padX + beltPad + railW + laneGap * 2 + nextGridGap * 4 + 8;
  const nextTileSize = Math.max(36, Math.min(66, Math.floor((w - fixedW) / 6)));
  const nextBeltWidth = nextTileSize + beltPad + 2;
  const availH = h - headerH - 36;
  const rowStep = nextTileSize + nextRowGap;
  const targetRows = Math.max(3, Math.min(12, Math.floor((availH + nextRowGap) / rowStep)));

  const changed =
    !lastLayoutW ||
    nextTileSize !== tileSize ||
    nextBeltGap !== beltGap ||
    nextGridGap !== gridGap ||
    nextRowGap !== rowGap ||
    targetRows !== board.length;

  lastLayoutW = w;
  lastLayoutH = h;
  if (!changed) return;

  tileSize = nextTileSize;
  beltGap = nextBeltGap;
  gridGap = nextGridGap;
  rowGap = nextRowGap;
  beltWidth = nextBeltWidth;

  const root = document.documentElement.style;
  root.setProperty("--tile-size", `${tileSize}px`);
  root.setProperty("--grid-gap", `${gridGap}px`);
  root.setProperty("--row-gap", `${rowGap}px`);
  root.setProperty("--belt-gap", `${beltGap}px`);
  root.setProperty("--belt-w", `${beltWidth}px`);

  while (board.length < targetRows) {
    board.push([null, null, null, null, null]);
    rowValid.push(false);
    rowDuplicate.push(false);
    rowClearing.push(false);
  }
  while (board.length > targetRows) {
    const last = board.length - 1;
    if (board[last].every((v) => v === null) && !rowClearing[last]) {
      board.pop();
      rowValid.pop();
      rowDuplicate.pop();
      rowClearing.pop();
    } else {
      break;
    }
  }

  renderBoard();
  reflowBelt();
}

function spawnPop(rowEl, text, isReject) {
  const rect = rowEl.getBoundingClientRect();
  const pop = document.createElement("div");
  pop.className = isReject ? "score-pop is-reject" : "score-pop";
  pop.textContent = text;
  pop.style.left = `${rect.left + rect.width / 2}px`;
  pop.style.top = `${rect.top + rect.height / 2}px`;
  floatLayerEl.appendChild(pop);
  setTimeout(() => pop.remove(), 760);
}

function rejectRow(r, message) {
  const rowEl = gridPanelEl.children[r];
  if (rowEl) {
    rowEl.classList.remove("row-shake");
    void rowEl.offsetWidth;
    rowEl.classList.add("row-shake");
    spawnPop(rowEl, message, true);
  }
  playRejectSound();
}

function clearRow(r) {
  if (gameOver || rowClearing[r]) return;
  if (rowDuplicate[r]) {
    rejectRow(r, "ALREADY USED");
    return;
  }
  if (!rowValid[r]) return;

  const word = board[r].join("");
  if (!wordSet.has(word)) {
    evaluateRow(r);
    renderRow(r);
    return;
  }
  if (usedWords.has(word)) {
    evaluateRow(r);
    renderRow(r);
    rejectRow(r, "ALREADY USED");
    return;
  }

  const pts = scoreWord(word);
  usedWords.add(word);
  rowClearing[r] = true;
  score += pts;
  if (score > highScore) {
    highScore = score;
    beatBestThisRun = true;
    saveHighScore();
  }
  updateHud();
  playScoreSound();

  const rowEl = gridPanelEl.children[r];
  if (rowEl) spawnPop(rowEl, `+${pts}`, false);
  renderRow(r);

  for (let i = 0; i < board.length; i++) {
    if (i !== r && !rowClearing[i]) {
      evaluateRow(i);
      renderRow(i);
    }
  }

  setTimeout(() => {
    board[r] = [null, null, null, null, null];
    rowValid[r] = false;
    rowDuplicate[r] = false;
    rowClearing[r] = false;
    renderRow(r);
  }, 260);
}

function triggerGameOver() {
  if (gameOver) return;
  gameOver = true;
  cancelDrag();
  playGameOverSound();
  gameoverScoreEl.textContent = `SCORE: ${score}`;
  gameoverBestEl.textContent = `BEST: ${highScore}`;
  gameoverWordsEl.textContent = `WORDS: ${usedWords.size}`;
  gameoverBestTagEl.classList.toggle("is-hidden", !beatBestThisRun);
  gameoverOverlayEl.classList.remove("is-hidden");
}

function createGhost(letter, x, y) {
  removeGhost();
  ghostEl = document.createElement("div");
  ghostEl.className = "tile tile-ghost";
  ghostEl.innerHTML = `<span class="tile-letter">${letter}</span><span class="tile-pts">${LETTER_POINTS[letter]}</span>`;
  document.body.appendChild(ghostEl);
  positionGhost(x, y);
}

function positionGhost(x, y) {
  if (!ghostEl) return;
  const half = tileSize / 2;
  ghostEl.style.transform = `translate3d(${x - half}px, ${y - half}px, 0) scale(1.08)`;
}

function removeGhost() {
  if (ghostEl) {
    ghostEl.remove();
    ghostEl = null;
  }
}

function clearHoverHighlight() {
  if (hoveredSlotKey) {
    const prev = gridPanelEl.querySelector(`.grid-slot[data-row="${hoveredSlotKey.r}"][data-col="${hoveredSlotKey.c}"]`);
    if (prev) prev.classList.remove("slot-hover");
    hoveredSlotKey = null;
  }
}

function findSlotAt(x, y) {
  const slots = gridPanelEl.querySelectorAll(".grid-slot");
  let best = null;
  let bestDist = tileSize * 0.68;
  for (let i = 0; i < slots.length; i++) {
    const el = slots[i];
    const r = Number(el.dataset.row);
    const c = Number(el.dataset.col);
    if (rowClearing[r]) continue;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dist = Math.hypot(x - cx, y - cy);
    if (dist <= bestDist) {
      bestDist = dist;
      best = { r, c, el };
    }
  }
  return best;
}

function getDragVisualCoords(clientX, clientY, isTouch) {
  return {
    x: clientX,
    y: isTouch ? clientY - tileSize * 0.62 : clientY
  };
}

function updateHover(x, y) {
  clearHoverHighlight();
  const target = findSlotAt(x, y);
  if (!target) return;
  if (dragState && dragState.source === "belt" && board[target.r][target.c] !== null) {
    return;
  }
  target.el.classList.add("slot-hover");
  hoveredSlotKey = { r: target.r, c: target.c };
}

function onPointerDown(e) {
  if (!gameStarted || gameOver || paused || dragState) return;
  if (e.button !== 0 && e.pointerType === "mouse") return;

  const badge = e.target.closest(".row-badge");
  if (badge) {
    e.preventDefault();
    clearRow(Number(badge.dataset.row));
    return;
  }

  const beltTileEl = e.target.closest("#belt-track .tile");
  if (beltTileEl) {
    const id = Number(beltTileEl.dataset.beltId);
    const item = beltItems.find((b) => b.id === id);
    if (!item || item.used) return;
    e.preventDefault();
    ensureAudio();
    const isTouch = e.pointerType === "touch";
    dragState = {
      source: "belt",
      item,
      beltEl: beltTileEl,
      letter: item.letter,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      isTouch,
      moved: true
    };
    beltTileEl.classList.add("is-dragging-source");
    const pos = getDragVisualCoords(e.clientX, e.clientY, isTouch);
    createGhost(item.letter, pos.x, pos.y);
    updateHover(pos.x, pos.y);
    return;
  }

  const gridTileEl = e.target.closest("#grid-panel .tile");
  if (gridTileEl) {
    const r = Number(gridTileEl.dataset.row);
    const c = Number(gridTileEl.dataset.col);
    if (rowClearing[r] || board[r][c] === null) return;
    e.preventDefault();
    ensureAudio();
    dragState = {
      source: "grid",
      fromRow: r,
      fromCol: c,
      letter: board[r][c],
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      isTouch: e.pointerType === "touch",
      moved: false
    };
    return;
  }

  const rowEl = e.target.closest(".word-row.is-valid, .word-row.is-duplicate");
  if (rowEl) {
    e.preventDefault();
    clearRow(Number(rowEl.dataset.row));
  }
}

function onPointerMove(e) {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  e.preventDefault();
  if (!dragState.moved) {
    const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
    if (dist < DRAG_THRESHOLD) return;
    dragState.moved = true;
    if (dragState.source === "grid") {
      renderRow(dragState.fromRow);
    }
    const pos = getDragVisualCoords(e.clientX, e.clientY, dragState.isTouch);
    createGhost(dragState.letter, pos.x, pos.y);
    updateHover(pos.x, pos.y);
    return;
  }
  const pos = getDragVisualCoords(e.clientX, e.clientY, dragState.isTouch);
  positionGhost(pos.x, pos.y);
  updateHover(pos.x, pos.y);
}

function finishDrag(e) {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  const state = dragState;
  dragState = null;
  removeGhost();
  clearHoverHighlight();

  if (gameOver) {
    if (state.source === "belt" && state.beltEl) {
      state.beltEl.classList.remove("is-dragging-source");
    } else if (state.source === "grid") {
      renderRow(state.fromRow);
    }
    return;
  }

  const pos = getDragVisualCoords(e.clientX, e.clientY, state.isTouch);
  const target = state.moved ? findSlotAt(pos.x, pos.y) : null;

  if (state.source === "belt") {
    if (state.beltEl) {
      state.beltEl.classList.remove("is-dragging-source");
    }
    if (target && board[target.r][target.c] === null) {
      board[target.r][target.c] = state.letter;
      state.item.used = true;
      if (state.beltEl) {
        state.beltEl.classList.add("is-used");
        state.beltEl.innerHTML = "";
      }
      if (passStats[state.item.pass] && passStats[state.item.pass][state.letter]) {
        passStats[state.item.pass][state.letter].used++;
      }
      if (state.item.pass > lastTileTakenPass) {
        lastTileTakenPass = state.item.pass;
      }
      if (idlePasses > 0) {
        idlePasses = 0;
        updateLights();
      }
      evaluateRow(target.r);
      renderRow(target.r);
    }
    return;
  }

  if (state.source === "grid") {
    if (!state.moved) {
      if (rowValid[state.fromRow] || rowDuplicate[state.fromRow]) {
        clearRow(state.fromRow);
      }
      return;
    }
    if (target && (target.r !== state.fromRow || target.c !== state.fromCol)) {
      const temp = board[target.r][target.c];
      board[target.r][target.c] = state.letter;
      board[state.fromRow][state.fromCol] = temp;
      evaluateRow(state.fromRow);
      evaluateRow(target.r);
      renderRow(state.fromRow);
      if (target.r !== state.fromRow) renderRow(target.r);
    } else {
      renderRow(state.fromRow);
    }
  }
}

function cancelDrag(e) {
  if (!dragState || (e && e.pointerId !== dragState.pointerId)) return;
  const state = dragState;
  dragState = null;
  removeGhost();
  clearHoverHighlight();
  if (state.source === "belt") {
    if (state.beltEl) state.beltEl.classList.remove("is-dragging-source");
  } else {
    renderRow(state.fromRow);
  }
}

function tickBelt(ts) {
  if (!paused && !gameOver) {
    if (!lastFrameTime) {
      lastFrameTime = ts;
    } else {
      const rawDt = (ts - lastFrameTime) / 1000;
      lastFrameTime = ts;
      if (rawDt > 0 && rawDt < 0.15) {
        const dt = Math.min(rawDt, 0.05);
        const speed = gameStarted ? BELT_SPEED : BELT_SPEED * 0.55;
        beltScroll += speed * dt;

        while (beltItems.length > 0 && beltItems[0].y + beltItems[0].h < beltScroll - beltGap * 2) {
          const removed = beltItems.shift();
          const el = beltEls.get(removed.id);
          if (el) {
            el.remove();
            beltEls.delete(removed.id);
          }
          if (gameStarted && !gameOver) {
            if (removed.type === "divider") {
              const finishedPass = removed.pass - 1;
              if (lastTileTakenPass < finishedPass) {
                idlePasses++;
                updateLights();
                if (idlePasses >= 3) {
                  triggerGameOver();
                  break;
                }
              }
            } else {
              handleTileExited(removed);
            }
          }
        }

        if (!gameOver) {
          if (beltScroll > 2000) {
            const shift = Math.floor(beltScroll);
            beltScroll -= shift;
            for (let i = 0; i < beltItems.length; i++) {
              const item = beltItems[i];
              item.y -= shift;
              const el = beltEls.get(item.id);
              if (el) el.style.top = `${item.y}px`;
            }
          }
          fillBeltBottom();
          beltTrackEl.style.transform = `translate3d(0, ${-beltScroll}px, 0)`;
        }
      }
    }
  } else {
    lastFrameTime = 0;
  }

  requestAnimationFrame(tickBelt);
}

function resetGame() {
  score = 0;
  beatBestThisRun = false;
  usedWords.clear();
  idlePasses = 0;
  lastTileTakenPass = 0;
  gameOver = false;
  paused = false;
  gameoverOverlayEl.classList.add("is-hidden");
  cancelDrag();
  for (let r = 0; r < board.length; r++) {
    board[r] = [null, null, null, null, null];
    rowValid[r] = false;
    rowDuplicate[r] = false;
    rowClearing[r] = false;
  }
  renderBoard();
  resetBelt();
  updateLights();
  updateHud();
}

function handleResetClick() {
  if (!resetBtn.classList.contains("is-confirm")) {
    resetBtn.classList.add("is-confirm");
    resetBtn.textContent = "SURE?";
    resetConfirmTimer = setTimeout(() => {
      resetBtn.classList.remove("is-confirm");
      resetBtn.textContent = "NEW";
    }, 2400);
    return;
  }
  clearTimeout(resetConfirmTimer);
  resetBtn.classList.remove("is-confirm");
  resetBtn.textContent = "NEW";
  resetGame();
}

playBtn.addEventListener("click", () => {
  ensureAudio();
  gameStarted = true;
  resetGame();
  startOverlayEl.classList.add("is-hidden");
});

playAgainBtn.addEventListener("click", () => {
  ensureAudio();
  gameStarted = true;
  resetGame();
});

pauseBtn.addEventListener("click", () => {
  if (!gameStarted || gameOver) return;
  cancelDrag();
  paused = !paused;
  lastFrameTime = 0;
  updateHud();
});

soundBtn.addEventListener("click", () => {
  muted = !muted;
  if (!muted) ensureAudio();
  updateHud();
});

resetBtn.addEventListener("click", handleResetClick);

appEl.addEventListener("pointerdown", onPointerDown, { passive: false });
window.addEventListener("pointermove", onPointerMove, { passive: false });
window.addEventListener("pointerup", finishDrag);
window.addEventListener("pointercancel", cancelDrag);

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(computeLayout, 100);
});

loadHighScore();
updateHud();
updateLights();
computeLayout();
resetBelt();
loadWordList();
requestAnimationFrame(tickBelt);