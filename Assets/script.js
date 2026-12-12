const suits = ["♠", "♥", "♦", "♣"];
const values = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

let deck = [];
let waste = [];
let initialDeck = [];

let draggedCard = null;
let draggedStack = [];
let dragGhost = null;
let activePointerId = null;

let currentDropColumn = null;
let currentDropFoundation = null;

let dragOffsetX = 0;
let dragOffsetY = 0;
let dragStartX = 0;
let dragStartY = 0;

const $ = (id) => document.getElementById(id);
const numberFormat = new Intl.NumberFormat("ro-RO");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let storage = null;
try { storage = window.localStorage; } catch { /* The game also works without storage permission. */ }
let profile = Progression.readProfile(storage);
let mode = "campaign";
let level = Math.min(profile.completedLevels + 1, 10);
let endlessRound = 1;
let endlessScore = 0;
let gameStatus = "dealing";
let busy = false;
let moves = 0;
let mistakes = 0;
let redealsUsed = 0;
let startedAt = 0;
let elapsed = 0;
let dealGeneration = 0;
let toastTimeout;
let gameReady;
let autoCompleting = false;
let autoCompletePromise = Promise.resolve(false);
const AUTO_COMPLETE_THRESHOLD = 42;
const animations = new Set();

function rules() { return mode === "endless" ? Progression.endless : Progression.levels[level - 1]; }
function limit(value) { return value === null ? "∞" : String(value); }
function foundationCount() { return document.querySelectorAll(".foundation .playing-card").length; }
function remainingRedeals() { return rules().redeals === null ? null : Math.max(0, rules().redeals - redealsUsed); }

function showToast(message) {
  clearTimeout(toastTimeout);
  $("toast").textContent = message;
  $("toast").classList.remove("hidden");
  toastTimeout = setTimeout(() => $("toast").classList.add("hidden"), 3500);
}

function updateTimer() {
  if (gameStatus === "playing") elapsed = Math.floor((Date.now() - startedAt) / 1000);
  $("time-value").textContent = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
}

function updateUI() {
  const config = rules();
  const endless = mode === "endless";
  const provisional = gameStatus === "playing" ? Math.round(foundationCount() * 1000 / 52) : 0;
  $("mode-label").textContent = endless ? "RUNDA ENDLESS" : "NIVELUL";
  $("level-value").textContent = String(endless ? endlessRound : level).padStart(2, "0");
  $("level-total").textContent = endless ? " / ∞" : " / 10";
  $("difficulty-label").textContent = config.badge;
  $("score-label").textContent = endless ? "SCOR ENDLESS" : "SCOR CAMPANIE";
  $("score-value").textContent = numberFormat.format((endless ? endlessScore : profile.campaignScore) + provisional);
  $("score-total").textContent = endless ? " puncte" : " / 15.000";
  $("moves-value").textContent = moves;
  $("moves-total").textContent = ` / ${limit(config.moves)}`;
  $("redeals-value").textContent = limit(remainingRedeals());
  $("mistakes-value").textContent = `${mistakes} / ${limit(config.mistakes)}`;
  $("table-title").textContent = config.name.toLocaleUpperCase("ro");
  $("rules-summary").textContent = config.mistakes === null ? "Ia-ți timp. Descoperă masa." : config.mistakes === 1 ? "O singură plasare invalidă pierde runda." : `${config.moves} mutări · ${config.mistakes} greșeli permise`;
  $("game-table").setAttribute("aria-busy", String(busy));
  $("new-game-btn").disabled = busy || gameStatus === "won";
  $("restart-btn").disabled = busy || gameStatus === "won";
  $("help-btn").disabled = autoCompleting;
  $("stock").disabled = busy || gameStatus !== "playing" || (deck.length === 0 && (waste.length === 0 || remainingRedeals() === 0));
  $("stock-count").textContent = deck.length ? `${deck.length} de cărți` : waste.length === 0 ? "Pachet gol" : remainingRedeals() === 0 ? "Fără reciclări" : "Reciclează pachetul";
  $("stock").setAttribute("aria-label", deck.length ? `Trage o carte. ${deck.length} cărți în pachet.` : "Reciclează cărțile din teancul activ");
  $("journey-title").textContent = endless ? "DINCOLO DE CELE ZECE NIVELURI" : "DRUMUL CĂTRE MĂIESTRIE";
  $("journey-note").textContent = endless ? "Aceeași dificultate. O nouă masă, de fiecare dată." : "10 niveluri · 15.000 de puncte posibile";
  $("level-track").replaceChildren(...Progression.levels.map((config) => {
    const item = document.createElement("li");
    const complete = config.number <= profile.completedLevels;
    item.className = `level-step${complete ? " completed" : ""}${!endless && config.number === level && !complete ? " current" : ""}`;
    item.innerHTML = `<span>${complete ? "✓" : String(config.number).padStart(2, "0")}</span><small>${config.number === 10 ? "LEGENDĂ" : `NIVEL ${config.number}`}</small>`;
    item.title = `${config.name}: ${limit(config.moves)} mutări, ${limit(config.redeals)} reciclări, ${limit(config.mistakes)} greșeli`;
    item.setAttribute("aria-label", `Nivel ${config.number}, ${config.name}${complete ? ", terminat" : config.number === level ? ", curent" : ", blocat"}`);
    if (!endless && config.number === level) item.setAttribute("aria-current", "step");
    return item;
  }));
  updateTimer();
}

function animate(element, frames, options = {}) {
  if (reducedMotion.matches || !element.isConnected) return Promise.resolve();
  const animation = element.animate(frames, { duration: 250, easing: "cubic-bezier(.2,.7,.25,1)", ...options });
  animations.add(animation);
  return animation.finished.catch(() => {}).finally(() => { animations.delete(animation); });
}

async function flyCard(card, origin, options = {}) {
  const target = card.getBoundingClientRect();
  card.classList.add("is-animating");
  await animate(card, [
    { transform: `translate(${origin.left - target.left}px, ${origin.top - target.top}px) rotate(-3deg)`, opacity: 1 },
    { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
  ], options);
  card.classList.remove("is-animating");
}

async function animateShuffle(generation) {
  if (reducedMotion.matches) return;
  const stock = $("stock").getBoundingClientRect();
  const table = $("game-table").getBoundingClientRect();
  const stage = document.createElement("div");
  stage.className = "shuffle-stage";
  stage.style.left = `${Math.max(stock.left, Math.min(table.left + table.width / 2 - stock.width / 2, innerWidth - stock.width - 20))}px`;
  stage.style.top = `${stock.top + 10}px`;
  stage.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 6; i++) {
    const back = document.createElement("div");
    back.className = "playing-card face-down";
    stage.appendChild(back);
  }
  document.body.appendChild(stage);
  try {
    await Promise.all([...stage.children].map((card, index) => animate(card, [
      { transform: `translate(${stock.left - parseFloat(stage.style.left)}px, -10px) rotate(0deg)` },
      { transform: `translate(${index % 2 ? 68 : -68}px, ${index * -3}px) rotate(${index % 2 ? 13 : -13}deg)`, offset: .33 },
      { transform: `translate(${index % 2 ? -46 : 46}px, ${index * -2}px) rotate(${index % 2 ? -9 : 9}deg)`, offset: .66 },
      { transform: `translate(${stock.left - parseFloat(stage.style.left)}px, -10px) rotate(0deg)` },
    ], { duration: 670, delay: index * 16 })));
  } finally { stage.remove(); }
  return generation === dealGeneration;
}

function createDeck() {
  const deck = [];

  for (const suit of suits) {
    for (let i = 0; i < values.length; i++) {
      deck.push({
        suit: suit,
        value: values[i],
        rank: i + 1,
        color: suit === "♥" || suit === "♦" ? "red" : "black"
      });
    }
  }

  return deck;
}

function shuffleDeck(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const randomIndex = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[randomIndex]] = [deck[randomIndex], deck[i]];
  }

  return deck;
}

function renderCard(card, faceUp = true, columnNumber = null, source = "tableau") {
  const cardElement = document.createElement("div");
  cardElement.classList.add("playing-card");

  cardElement.dataset.source = source;
  cardElement.dataset.value = card.value;
  cardElement.dataset.suit = card.suit;
  cardElement.dataset.rank = card.rank;
  cardElement.dataset.color = card.color;
  cardElement.dataset.faceUp = String(faceUp);
  cardElement.dataset.column = columnNumber ?? "";
  cardElement.setAttribute("aria-label", faceUp ? `${card.value} ${card.suit}` : "Carte cu fața în jos");

  if (!faceUp) {
    cardElement.classList.add("face-down");
    return cardElement;
  }

  if (card.color === "red") {
    cardElement.classList.add("red");
  }

  const topLeft = document.createElement("div");
  topLeft.classList.add("card-corner", "top-left");
  topLeft.innerHTML = `<span>${card.value}</span><span>${card.suit}</span>`;

  const bottomRight = document.createElement("div");
  bottomRight.classList.add("card-corner", "bottom-right");
  bottomRight.innerHTML = `<span>${card.value}</span><span>${card.suit}</span>`;

  const center = document.createElement("div");
  center.classList.add("card-center");
  if (card.rank === 1) {
    center.classList.add("ace");
    center.textContent = card.suit;
  } else if (card.rank > 10) {
    center.classList.add("court");
    center.innerHTML = `<span class="court-crown">♛</span><span class="court-letter">${card.value}</span><span class="court-suit">${card.suit}</span>`;
  } else {
    const positions = {
      2: [[50, 8], [50, 92]],
      3: [[50, 8], [50, 50], [50, 92]],
      4: [[20, 8], [80, 8], [20, 92], [80, 92]],
      5: [[20, 8], [80, 8], [50, 50], [20, 92], [80, 92]],
      6: [[20, 8], [80, 8], [20, 50], [80, 50], [20, 92], [80, 92]],
      7: [[20, 8], [80, 8], [50, 29], [20, 50], [80, 50], [20, 92], [80, 92]],
      8: [[20, 8], [80, 8], [50, 29], [20, 50], [80, 50], [50, 71], [20, 92], [80, 92]],
      9: [[20, 8], [80, 8], [20, 36], [80, 36], [50, 50], [20, 64], [80, 64], [20, 92], [80, 92]],
      10: [[20, 8], [80, 8], [50, 22], [20, 36], [80, 36], [20, 64], [80, 64], [50, 78], [20, 92], [80, 92]],
    };
    for (const [x, y] of positions[card.rank]) {
      const pip = document.createElement("span");
      pip.className = `pip${y > 50 ? " inverted" : ""}`;
      pip.style.left = `${x}%`;
      pip.style.top = `${y}%`;
      pip.textContent = card.suit;
      center.appendChild(pip);
    }
  }

  cardElement.appendChild(topLeft);
  cardElement.appendChild(center);
  cardElement.appendChild(bottomRight);

  cardElement.setAttribute("role", "button");
  cardElement.tabIndex = 0;
  for (const child of cardElement.children) child.setAttribute("aria-hidden", "true");

  cardElement.addEventListener("pointerdown", pointerDragStart);
  cardElement.addEventListener("click", event => {
    // Pointer clicks are handled on pointerup; detail 0 also supports assistive activation.
    if (event.detail === 0) autoMoveCard(cardElement);
  });
  cardElement.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      autoMoveCard(cardElement);
    }
  });

  return cardElement;
}

function dealTableau(deck) {
  const dealt = [];
  for (let columnNumber = 1; columnNumber <= 7; columnNumber++) {
    const columnElement = document.getElementById(`column-${columnNumber}`);
    columnElement.innerHTML = "";

    for (let cardIndex = 0; cardIndex < columnNumber; cardIndex++) {
      const card = deck.pop();
      const isLastCard = cardIndex === columnNumber - 1;
      const cardElement = renderCard(card, isLastCard, columnNumber, "tableau");
      columnElement.appendChild(cardElement);
      dealt.push(cardElement);
    }
  }
  return dealt;
}

function renderStock() {
  const stockElement = document.getElementById("stock");
  stockElement.innerHTML = "";

  const cardBack = document.createElement("div");
  cardBack.classList.add("playing-card", "face-down");

  if (deck.length === 0) {
    cardBack.classList.add("stock-empty");
    cardBack.textContent = "↻";
  }

  stockElement.appendChild(cardBack);
}

function renderWaste() {
  const wasteElement = document.getElementById("waste");
  wasteElement.innerHTML = "";

  if (waste.length > 0) {
    const topCard = waste[waste.length - 1];
    const cardElement = renderCard(topCard, true, null, "waste");
    wasteElement.appendChild(cardElement);
  } else {
    wasteElement.innerHTML = '<span class="slot-symbol" aria-hidden="true">↗</span>';
  }
}

async function drawCard({ automatic = false } = {}) {
  if (gameStatus !== "playing" || (busy && !(automatic && autoCompleting)) || draggedCard || $("help-dialog").open) return;
  const generation = dealGeneration;
  if (deck.length === 0) {
    if (waste.length === 0) return;
    if (remainingRedeals() === 0) { showToast("Nu mai ai reciclări. Caută o mutare pe tablă."); return; }
    busy = true;
    const origin = $("waste").getBoundingClientRect();
    deck = waste.reverse();
    waste = [];
    redealsUsed++;
    moves++;
    renderStock();
    renderWaste();
    updateUI();
    await flyCard($("stock").firstElementChild, origin, automatic ? { duration: 150 } : {});
    if (generation !== dealGeneration) return;
    busy = autoCompleting;
    afterAction({ allowAutoComplete: !automatic });
    return;
  }
  busy = true;
  const origin = $("stock").getBoundingClientRect();
  const card = deck.pop();
  waste.push(card);
  moves++;
  renderStock();
  renderWaste();
  updateUI();
  await flyCard($("waste").firstElementChild, origin, automatic ? { duration: 150 } : {});
  if (generation !== dealGeneration) return;
  busy = autoCompleting;
  afterAction({ allowAutoComplete: !automatic });
}

function isValidStack(stack) {
  if (stack.length <= 1) return true;

  for (let i = 0; i < stack.length - 1; i++) {
    const currentCard = stack[i];
    const nextCard = stack[i + 1];

    if (currentCard.dataset.faceUp !== "true" || nextCard.dataset.faceUp !== "true") return false;
    const currentColor = currentCard.dataset.color;
    const nextColor = nextCard.dataset.color;

    const currentRank = parseInt(currentCard.dataset.rank, 10);
    const nextRank = parseInt(nextCard.dataset.rank, 10);

    const oppositeColors = currentColor !== nextColor;
    const descendingOrder = nextRank === currentRank - 1;

    if (!oppositeColors || !descendingOrder) {
      return false;
    }
  }

  return true;
}

function isValidMove(cardToMove, targetColumn) {
  if (!cardToMove || cardToMove.dataset.faceUp !== "true" || cardToMove.parentElement === targetColumn) return false;
  const cardsInColumn = targetColumn.querySelectorAll(".playing-card");

  if (cardsInColumn.length === 0) {
    return cardToMove.dataset.value === "K";
  }

  const topCard = cardsInColumn[cardsInColumn.length - 1];

  if (topCard.dataset.faceUp !== "true") {
    return false;
  }

  const draggedColor = cardToMove.dataset.color;
  const targetColor = topCard.dataset.color;

  const draggedRank = parseInt(cardToMove.dataset.rank, 10);
  const targetRank = parseInt(topCard.dataset.rank, 10);

  const isOppositeColor = draggedColor !== targetColor;
  const isOneLower = draggedRank === targetRank - 1;

  return isOppositeColor && isOneLower;
}

function isValidFoundationMove(cardToMove, foundationElement, stackLength = draggedStack.length) {
  if (!cardToMove || cardToMove.dataset.faceUp !== "true" || stackLength !== 1 || cardToMove.parentElement === foundationElement) {
    return false;
  }

  const cardsInFoundation = foundationElement.querySelectorAll(".playing-card");

  if (cardsInFoundation.length === 0) {
    return cardToMove.dataset.rank === "1";
  }

  const topCard = cardsInFoundation[cardsInFoundation.length - 1];

  const sameSuit = cardToMove.dataset.suit === topCard.dataset.suit;
  const draggedRank = parseInt(cardToMove.dataset.rank, 10);
  const topRank = parseInt(topCard.dataset.rank, 10);

  return sameSuit && draggedRank === topRank + 1;
}

function revealLastFaceDownCardInColumn(columnElement, columnNumber) {
  const cards = columnElement.querySelectorAll(".playing-card");

  if (cards.length === 0) return;

  const lastCard = cards[cards.length - 1];

  if (lastCard.dataset.faceUp === "false") {
    const cardData = {
      value: lastCard.dataset.value,
      suit: lastCard.dataset.suit,
      rank: parseInt(lastCard.dataset.rank, 10),
      color: lastCard.dataset.color
    };

    const newFaceUpCard = renderCard(cardData, true, columnNumber, "tableau");
    columnElement.removeChild(lastCard);
    columnElement.appendChild(newFaceUpCard);
    animate(newFaceUpCard, [{ transform: "perspective(500px) rotateY(-90deg)" }, { transform: "perspective(500px) rotateY(0deg)" }], { duration: 230 });
  }
}

function getMovableStack(card) {
  if (!card?.isConnected || card.dataset.faceUp !== "true") return [];
  const parent = card.parentElement;
  if (parent.classList.contains("tableau-column")) {
    const cards = [...parent.querySelectorAll(".playing-card")];
    const stack = cards.slice(cards.indexOf(card));
    return isValidStack(stack) ? stack : [];
  }
  if ((parent.id === "waste" || parent.classList.contains("foundation")) && card === parent.lastElementChild) return [card];
  return [];
}

function pointerDragStart(event) {
  if (busy || gameStatus !== "playing" || $("help-dialog").open) return;
  if (event.button !== 0 || event.isPrimary === false || draggedCard) return;

  const card = event.currentTarget;
  const possibleStack = getMovableStack(card);
  if (!possibleStack.length) return;

  draggedCard = card;
  draggedStack = possibleStack;
  activePointerId = event.pointerId;

  const rect = card.getBoundingClientRect();
  dragOffsetX = event.clientX - rect.left;
  dragOffsetY = event.clientY - rect.top;
  dragStartX = event.clientX;
  dragStartY = event.clientY;

  document.body.setPointerCapture(activePointerId);
  document.addEventListener("pointermove", pointerDragMove);
  document.addEventListener("pointerup", pointerDragEnd);
  document.addEventListener("pointercancel", cancelDrag);
  document.addEventListener("lostpointercapture", cancelDrag);
  window.addEventListener("blur", cancelDrag);
}

function createDragGhost() {
  dragGhost = document.createElement("div");
  dragGhost.classList.add("drag-stack");
  dragGhost.setAttribute("aria-hidden", "true");
  dragGhost.inert = true;

  draggedStack.forEach((stackCard) => {
    const clone = stackCard.cloneNode(true);
    clone.style.pointerEvents = "none";
    dragGhost.appendChild(clone);
    stackCard.style.visibility = "hidden";
  });

  document.body.appendChild(dragGhost);
}

function pointerDragMove(event) {
  if (!draggedCard || event.pointerId !== activePointerId) return;
  if (!dragGhost) {
    if (Math.hypot(event.clientX - dragStartX, event.clientY - dragStartY) < 6) return;
    createDragGhost();
  }

  moveDragGhost(event.clientX, event.clientY);

  const column = getColumnUnderPointer(event.clientX, event.clientY);
  const foundation = getFoundationUnderPointer(event.clientX, event.clientY);

  updateDropHighlight(column, foundation);
}

function moveDragGhost(clientX, clientY) {
  dragGhost.style.transform = `translate(${clientX - dragOffsetX}px, ${clientY - dragOffsetY}px)`;
}

function getColumnUnderPointer(x, y) {
  const element = document.elementFromPoint(x, y);
  if (!element) return null;

  return element.closest(".tableau-column");
}

function getFoundationUnderPointer(x, y) {
  const element = document.elementFromPoint(x, y);
  if (!element) return null;

  return element.closest(".foundation");
}

function updateDropHighlight(column, foundation) {
  for (let i = 1; i <= 7; i++) {
    document.getElementById(`column-${i}`).classList.remove("drop-highlight");
  }

  for (let i = 1; i <= 4; i++) {
    document.getElementById(`foundation-${i}`).classList.remove("drop-highlight");
  }

  currentDropColumn = null;
  currentDropFoundation = null;

  if (column && draggedCard && isValidMove(draggedCard, column)) {
    column.classList.add("drop-highlight");
    currentDropColumn = column;
    return;
  }

  if (foundation && draggedCard && isValidFoundationMove(draggedCard, foundation)) {
    foundation.classList.add("drop-highlight");
    currentDropFoundation = foundation;
  }
}

async function pointerDragEnd(event) {
  if (!draggedCard || event.pointerId !== activePointerId) return;
  pointerDragMove(event);
  if (!dragGhost) {
    const card = draggedCard;
    cleanupDrag();
    await autoMoveCard(card);
    return;
  }
  const generation = dealGeneration;
  const cards = [...draggedStack];
  const origins = [...dragGhost.children].map(card => card.getBoundingClientRect());
  const source = draggedCard.parentElement;
  const destination = currentDropColumn || currentDropFoundation;
  const attemptedTarget = getColumnUnderPointer(event.clientX, event.clientY) || getFoundationUnderPointer(event.clientX, event.clientY);
  const invalidAttempt = !destination && attemptedTarget && attemptedTarget !== source;
  cleanupDrag();
  if (destination) { await commitMove(cards, destination, origins); return; }
  busy = true;
  if (invalidAttempt) {
    mistakes++;
    if (rules().mistakes === null || mistakes < rules().mistakes) showToast("Plasare invalidă. Alternează culorile și păstrează ordinea cărților.");
  }

  updateUI();
  await Promise.all(cards.map((card, index) => flyCard(card, origins[index])));
  if (generation !== dealGeneration) return;
  busy = false;
  if (invalidAttempt) afterAction();
  else updateUI();
}

async function commitMove(cards, destination, origins, { automatic = false } = {}) {
  if (gameStatus !== "playing" || (busy && !(automatic && autoCompleting))) return false;
  const stack = getMovableStack(cards[0]);
  if (stack.length !== cards.length || stack.some((card, index) => card !== cards[index])) return false;
  const toFoundation = destination.classList.contains("foundation");
  if (toFoundation ? !isValidFoundationMove(cards[0], destination, cards.length) : !destination.classList.contains("tableau-column") || !isValidMove(cards[0], destination)) return false;
  const generation = dealGeneration;
  const source = cards[0].parentElement;
  const positions = origins || cards.map(card => card.getBoundingClientRect());
  busy = true;
  if (source.id === "waste") { waste.pop(); renderWaste(); }
  for (const card of cards) {
    card.dataset.source = toFoundation ? "foundation" : "tableau";
    card.dataset.column = toFoundation ? "" : destination.id.replace("column-", "");
    destination.appendChild(card);
  }
  moves++;
  if (source.classList.contains("tableau-column")) revealLastFaceDownCardInColumn(source, parseInt(source.id.replace("column-", ""), 10));
  updateUI();
  await Promise.all(cards.map((card, index) => flyCard(card, positions[index], automatic ? { duration: 150 } : {})));
  if (generation !== dealGeneration) return false;
  busy = autoCompleting;
  afterAction({ allowAutoComplete: !automatic });
  return true;
}

async function autoMoveCard(card) {
  if (busy || gameStatus !== "playing" || draggedCard || $("help-dialog").open) return false;
  const cards = getMovableStack(card);
  if (!cards.length) return false;
  const source = card.parentElement;
  if (source.classList.contains("foundation")) return false;
  const foundation = [...document.querySelectorAll(".foundation")].find(target => isValidFoundationMove(card, target, cards.length));
  const columns = [...document.querySelectorAll(".tableau-column")]
    .filter(target => isValidMove(card, target))
    .filter(target => !(source.classList.contains("tableau-column") && source.firstElementChild === card && target.children.length === 0))
    .sort((a, b) => Number(b.children.length > 0) - Number(a.children.length > 0));
  const destination = foundation || columns[0];
  if (!destination) { showToast("Cartea nu are momentan o destinație validă."); return false; }
  return commitMove(cards, destination);
}

function cancelDrag(event) {
  if (event.type !== "blur" && event.pointerId !== activePointerId) return;
  cleanupDrag();
}

function cleanupDrag() {
  draggedStack.forEach((card) => {
    card.style.visibility = "visible";
  });

  if (dragGhost) {
    dragGhost.remove();
    dragGhost = null;
  }

  for (let i = 1; i <= 7; i++) {
    document.getElementById(`column-${i}`).classList.remove("drop-highlight");
  }

  for (let i = 1; i <= 4; i++) {
    document.getElementById(`foundation-${i}`).classList.remove("drop-highlight");
  }

  draggedCard = null;
  draggedStack = [];
  currentDropColumn = null;
  currentDropFoundation = null;

  document.removeEventListener("pointermove", pointerDragMove);
  document.removeEventListener("pointerup", pointerDragEnd);
  document.removeEventListener("pointercancel", cancelDrag);
  document.removeEventListener("lostpointercapture", cancelDrag);
  window.removeEventListener("blur", cancelDrag);

  if (activePointerId !== null && document.body.hasPointerCapture(activePointerId)) {
    document.body.releasePointerCapture(activePointerId);
  }
  activePointerId = null;
  dragStartX = 0;
  dragStartY = 0;
}

async function startGame(restart = false) {
  const generation = ++dealGeneration;
  autoCompleting = false;
  autoCompletePromise = Promise.resolve(false);
  cleanupDrag();
  for (const animation of animations) animation.cancel();
  document.querySelectorAll(".shuffle-stage").forEach(stage => stage.remove());
  $("result-dialog").close();
  clearTimeout(toastTimeout);
  $("toast").classList.add("hidden");
  gameStatus = "dealing";
  busy = true;
  moves = 0;
  mistakes = 0;
  redealsUsed = 0;
  elapsed = 0;
  startedAt = 0;

  if (!restart || initialDeck.length === 0) {
    initialDeck = shuffleDeck(createDeck());
  }

  deck = initialDeck.slice();
  waste = [];

  for (let i = 1; i <= 4; i++) {
    document.getElementById(`foundation-${i}`).innerHTML = "";
  }
  document.querySelectorAll(".tableau-column").forEach(column => column.replaceChildren());
  renderStock();
  renderWaste();
  $("deal-status").textContent = restart ? "Se reface aceeași împărțire…" : "Se amestecă pachetul…";
  updateUI();
  await animateShuffle(generation);
  if (generation !== dealGeneration) return;
  const origin = $("stock").getBoundingClientRect();
  const dealt = dealTableau(deck);
  renderStock();
  $("deal-status").textContent = "Se împart cărțile…";
  updateUI();
  await Promise.all(dealt.map((card, index) => {
    const target = card.getBoundingClientRect();
    card.classList.add("is-animating");
    card.style.zIndex = 100 + index;
    return animate(card, [
      { transform: `translate(${origin.left - target.left}px, ${origin.top - target.top}px) rotate(-8deg)`, opacity: 0 },
      { opacity: 1, offset: .12 },
      { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
    ], { duration: 300, delay: index * 48, fill: "backwards" }).finally(() => {
      card.classList.remove("is-animating");
      card.style.removeProperty("z-index");
    });
  }));
  if (generation !== dealGeneration) return;
  gameStatus = "playing";
  busy = false;
  startedAt = Date.now();
  $("deal-status").textContent = "Masa e a ta. Alege următoarea mutare.";
  updateUI();
}

function checkWin() {
  if (gameStatus !== "playing" || foundationCount() !== 52) return false;
  updateTimer();
  gameStatus = "won";
  const reward = Progression.reward({ moves, mistakes, redeals: redealsUsed });
  if (mode === "endless") {
    endlessScore += reward;
    profile.bestEndless = Math.max(profile.bestEndless, endlessScore);
  } else if (profile.completedLevels < level) {
    profile.completedLevels = level;
    profile.campaignScore = Math.min(15000, profile.campaignScore + reward);
    profile.bestCampaign = Math.max(profile.bestCampaign, profile.campaignScore);
    profile.endlessUnlocked = level === 10;
  }
  Progression.writeProfile(storage, profile);
  updateUI();
  showResult("won", reward);
  return true;
}

function showResult(status, reward = 0, reason = "") {
  const won = status === "won";
  const finalLevel = mode === "campaign" && profile.completedLevels === 10;
  $("result-symbol").textContent = won ? "♠" : "◇";
  $("result-kicker").textContent = won ? mode === "endless" ? `RUNDA ${endlessRound} ÎNCHEIATĂ` : finalLevel ? "CAMPANIE ÎNCHEIATĂ" : `NIVELUL ${String(level).padStart(2, "0")} ÎNCHEIAT` : "MASA TE AȘTEAPTĂ DIN NOU";
  $("result-title").textContent = !won ? "De data asta, masa a câștigat." : finalLevel ? "Felicitări, ai cucerit toate cele 10 niveluri!" : mode === "endless" ? "Felicitări! Încă o masă cucerită." : "Felicitări, poți trece la următorul nivel!";
  $("result-description").textContent = !won ? reason : finalLevel ? "Ai ajuns la capătul campaniei. Mai departe, joacă fără sfârșit, cu aceeași dificultate medie la fiecare rundă." : mode === "endless" ? "Următoarea rundă păstrează exact aceleași reguli. Provocarea continuă." : `Urmează nivelul ${level + 1}: ${Progression.levels[level].name}. Mai puțin loc pentru ezitare.`;
  $("result-score").textContent = won ? reward ? `+${numberFormat.format(reward)} puncte` : `${numberFormat.format(profile.campaignScore)} / 15.000` : "Progresul câștigat rămâne salvat.";
  $("next-level-btn").classList.toggle("hidden", !won || finalLevel);
  $("next-level-btn").textContent = mode === "endless" ? "Următoarea rundă →" : "Următorul nivel →";
  $("endless-btn").classList.toggle("hidden", !won || !finalLevel);
  $("retry-btn").classList.toggle("hidden", won);
  $("fresh-deal-btn").classList.toggle("hidden", won);
  $("campaign-reset-btn").classList.toggle("hidden", !won || !finalLevel);
  if (!$("result-dialog").open) $("result-dialog").showModal();
}

function loseLevel(reason) {
  if (gameStatus !== "playing") return;
  updateTimer();
  gameStatus = "lost";
  busy = false;
  $("deal-status").textContent = "Rundă încheiată. Poți încerca din nou.";
  updateUI();
  showResult("lost", 0, reason);
}

function buildAutoCompletePlan() {
  if (foundationCount() < AUTO_COMPLETE_THRESHOLD || document.querySelector('.tableau-column [data-face-up="false"]')) return null;
  const data = element => ({ suit: element.dataset.suit, rank: Number(element.dataset.rank) });
  const foundations = [...document.querySelectorAll(".foundation")].map(pile => [...pile.querySelectorAll(".playing-card")].map(data));
  const columns = [...document.querySelectorAll(".tableau-column")].map(pile => ({ id: pile.id, cards: [...pile.querySelectorAll(".playing-card")].map(data) }));
  let stock = deck.map(card => ({ ...card }));
  let activeWaste = waste.map(card => ({ ...card }));
  const allCards = [...foundations.flat(), ...columns.flatMap(column => column.cards), ...stock, ...activeWaste];
  // Preflight the complete remaining position rather than guessing that a high score is a win.
  if (allCards.length !== 52 || new Set(allCards.map(card => `${card.suit}:${card.rank}`)).size !== 52) return null;
  if (allCards.some(card => !suits.includes(card.suit) || !Number.isInteger(card.rank) || card.rank < 1 || card.rank > 13)) return null;
  if (foundations.some(pile => pile.some((card, index) => card.rank !== index + 1 || card.suit !== pile[0].suit))) return null;
  let redeals = remainingRedeals();
  let completed = foundations.reduce((total, pile) => total + pile.length, 0);
  const plan = [];
  const visited = new Set();
  while (completed < 52 && plan.length < 200) {
    const state = JSON.stringify([foundations, columns, stock, activeWaste]);
    if (visited.has(state)) return null;
    visited.add(state);
    let placed = false;
    for (const source of [...columns, { id: "waste", cards: activeWaste }]) {
      const card = source.cards.at(-1);
      if (!card) continue;
      const target = foundations.findIndex(pile => pile.length === 0 ? card.rank === 1 : pile.at(-1).suit === card.suit && pile.at(-1).rank + 1 === card.rank);
      if (target === -1) continue;
      source.cards.pop();
      foundations[target].push(card);
      completed++;
      plan.push({ kind: "move", source: source.id, target: `foundation-${target + 1}`, suit: card.suit, rank: card.rank });
      placed = true;
      break;
    }
    if (!placed) {
      if (stock.length) {
        activeWaste.push(stock.pop());
        plan.push({ kind: "draw" });
      } else if (activeWaste.length && redeals !== 0) {
        stock = activeWaste.reverse();
        activeWaste = [];
        if (redeals !== null) redeals--;
        plan.push({ kind: "draw" });
      } else return null;
    }
    if (rules().moves !== null && moves + plan.length > rules().moves) return null;
  }
  return completed === 52 && plan.length ? plan : null;
}

async function autoComplete() {
  if (busy || autoCompleting || draggedCard || gameStatus !== "playing" || $("help-dialog").open) return false;
  const plan = buildAutoCompletePlan();
  if (!plan) return false;
  const generation = dealGeneration;
  autoCompleting = true;
  busy = true;
  $("deal-status").textContent = "Se completează automat masa…";
  updateUI();
  try {
    for (const step of plan) {
      if (generation !== dealGeneration || gameStatus !== "playing") return false;
      if (step.kind === "draw") {
        await drawCard({ automatic: true });
      } else {
        const card = $(step.source).querySelector(".playing-card:last-child");
        if (!card || card.dataset.suit !== step.suit || Number(card.dataset.rank) !== step.rank) return false;
        if (!await commitMove([card], $(step.target), undefined, { automatic: true })) return false;
      }
    }
    return gameStatus === "won";
  } finally {
    if (generation === dealGeneration) {
      autoCompleting = false;
      busy = false;
      updateUI();
      if (gameStatus === "playing") afterAction({ allowAutoComplete: false });
    }
  }
}

function hasAvailableMove() {
  if (deck.length || (waste.length && remainingRedeals() !== 0)) return true;
  const columns = [...document.querySelectorAll(".tableau-column")];
  const foundations = [...document.querySelectorAll(".foundation")];
  const sources = [...columns, ...foundations, $("waste")];
  for (const source of sources) {
    const cards = [...source.querySelectorAll(".playing-card")];
    const tableau = source.classList.contains("tableau-column");
    for (let index = tableau ? 0 : cards.length - 1; index < cards.length; index++) {
      const card = cards[index];
      if (!card || card.dataset.faceUp !== "true") continue;
      const stack = tableau ? cards.slice(index) : [card];
      if (!isValidStack(stack)) continue;
      if (!source.classList.contains("foundation") && foundations.some(target => isValidFoundationMove(card, target, stack.length))) return true;
      if (columns.some(target => {
        // Moving an entire king stack between empty columns only renames the same position.
        if (tableau && index === 0 && target.children.length === 0) return false;
        return isValidMove(card, target);
      })) return true;
    }
  }
  return false;
}

function afterAction({ allowAutoComplete = true } = {}) {
  if (checkWin()) return;
  const config = rules();
  if (config.mistakes !== null && mistakes >= config.mistakes) {
    loseLevel(config.mistakes === 1 ? "La acest nivel, prima plasare invalidă încheie runda. Reîncearcă aceeași împărțire sau cere o masă nouă." : `Ai folosit toate cele ${config.mistakes} greșeli permise în această rundă.`);
  } else if (config.moves !== null && moves >= config.moves) {
    loseLevel(`Ai atins limita de ${config.moves} mutări înainte de a termina fundațiile.`);
  } else if (!hasAvailableMove()) {
    loseLevel("Nu mai există mutări disponibile, iar pachetul nu mai poate fi reciclat. O nouă împărțire îți oferă altă șansă.");
  } else {
    $("deal-status").textContent = autoCompleting ? `Se completează automat masa… ${foundationCount()} / 52` : `${foundationCount()} / 52 de cărți în fundații · Fiecare mutare contează.`;
    updateUI();
    if (allowAutoComplete) autoCompletePromise = autoComplete();
  }
}

function advanceLevel() {
  if (gameStatus !== "won") return;
  if (mode === "endless") endlessRound++;
  else if (level < 10 && profile.completedLevels >= level) level++;
  else return;
  gameReady = startGame();
}

function startEndless() {
  if (!profile.endlessUnlocked) return;
  mode = "endless";
  endlessRound = 1;
  endlessScore = 0;
  gameReady = startGame();
}

$("stock").addEventListener("click", drawCard);
$("new-game-btn").addEventListener("click", () => { if (!busy && gameStatus !== "won") gameReady = startGame(); });
$("restart-btn").addEventListener("click", () => { if (!busy && gameStatus !== "won") gameReady = startGame(true); });
$("next-level-btn").addEventListener("click", advanceLevel);
$("endless-btn").addEventListener("click", startEndless);
$("retry-btn").addEventListener("click", () => { gameReady = startGame(true); });
$("fresh-deal-btn").addEventListener("click", () => { gameReady = startGame(); });
$("campaign-reset-btn").addEventListener("click", () => {
  profile = { ...Progression.freshProfile(), bestCampaign: profile.bestCampaign, bestEndless: profile.bestEndless };
  Progression.writeProfile(storage, profile);
  mode = "campaign"; level = 1;
  gameReady = startGame();
});
$("help-btn").addEventListener("click", () => { cleanupDrag(); $("help-dialog").showModal(); });
$("close-help-btn").addEventListener("click", () => $("help-dialog").close());
$("resume-btn").addEventListener("click", () => $("help-dialog").close());
$("result-dialog").addEventListener("cancel", event => event.preventDefault());
window.addEventListener("keydown", event => { if (event.key === "Escape" && draggedCard) cleanupDrag(); });
setInterval(updateTimer, 1000);

if (profile.completedLevels === 10) {
  gameStatus = "won";
  updateUI();
  showResult("won");
  gameReady = Promise.resolve();
} else {
  gameReady = startGame();
}
