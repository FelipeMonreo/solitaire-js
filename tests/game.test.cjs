const assert = require('node:assert/strict');
const { test, before, after, beforeEach, afterEach } = require('node:test');
const { launchBrowser } = require('./browser.cjs');

let browser;
before(async () => { browser = await launchBrowser(); });
after(async () => { await browser?.close(); });
beforeEach(async () => { await browser.reset(); });
afterEach(() => { assert.deepEqual(browser.errors, [], 'No script, console, or resource errors'); });

async function point(selector) {
  return browser.evaluate(`(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + 12 };
  })()`);
}

async function mouse(type, coordinates) {
  await browser.send('Input.dispatchMouseEvent', {
    type, ...coordinates, button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  });
  await browser.evaluate('new Promise(resolve => requestAnimationFrame(() => resolve()))');
}

async function drag(from, to) {
  await mouse('mousePressed', await point(from));
  await mouse('mouseMoved', await point(to));
  await mouse('mouseReleased', await point(to));
}

async function clickCard(selector) {
  const coordinates = await point(selector);
  await mouse('mousePressed', coordinates);
  await mouse('mouseReleased', coordinates);
}

// Arrange known cards so move checks are independent of the shuffled deal.
async function arrange(expression) {
  await browser.evaluate(`(() => {
    cleanupDrag();
    document.querySelectorAll('.tableau-column, .foundation').forEach(pile => pile.innerHTML = '');
    waste = []; renderWaste();
    const card = (rank, suit = '♠', faceUp = true) => renderCard({
      value: values[rank - 1], rank, suit, color: ['♥', '♦'].includes(suit) ? 'red' : 'black'
    }, faceUp, 1, 'tableau');
    const column = number => document.getElementById('column-' + number);
    const foundation = number => document.getElementById('foundation-' + number);
    ${expression}
  })()`);
}

test('loads case-sensitive assets, the Noir design, and all 52 unique cards', async () => {
  const state = await browser.evaluate(`(() => ({
    stock: deck.length, waste: waste.length,
    columns: [...document.querySelectorAll('.tableau-column')].map(column => column.children.length),
    faceUp: document.querySelectorAll('.tableau-column [data-face-up="true"]').length,
    unique: new Set([...deck.map(card => card.suit + card.value),
      ...[...document.querySelectorAll('.tableau-column .playing-card')].map(card => card.dataset.suit + card.dataset.value)]).size,
    background: getComputedStyle(document.body).backgroundColor,
    language: document.documentElement.lang,
    openWin: document.getElementById('result-dialog').open
  }))()`);
  assert.deepEqual(state, {
    stock: 24, waste: 0, columns: [1, 2, 3, 4, 5, 6, 7], faceUp: 7, unique: 52,
    background: 'rgb(16, 21, 19)', language: 'ro', openWin: false,
  });
});

test('draws one card and recycles waste in the original order', async () => {
  const order = await browser.evaluate('deck.map(card => card.suit + card.value).reverse()');
  const stock = await point('#stock');
  for (let index = 0; index < 24; index++) {
    await mouse('mousePressed', stock);
    await mouse('mouseReleased', stock);
    assert.equal(await browser.evaluate('waste.at(-1).suit + waste.at(-1).value'), order[index]);
  }
  assert.equal(await browser.evaluate('deck.length'), 0);
  assert.equal(await browser.evaluate('getComputedStyle(document.querySelector("#stock .playing-card"), "::after").content'), 'none');
  await mouse('mousePressed', stock);
  await mouse('mouseReleased', stock);
  assert.deepEqual(await browser.evaluate('[deck.length, waste.length]'), [24, 0]);
  await mouse('mousePressed', stock);
  await mouse('mouseReleased', stock);
  assert.equal(await browser.evaluate('waste.at(-1).suit + waste.at(-1).value'), order[0]);
});

test('moves a valid alternating stack and reveals the card beneath it', async () => {
  await arrange(`column(1).append(card(9, '♣', false), card(7, '♥'), card(6, '♠')); column(2).append(card(8, '♣'));`);
  await mouse('mousePressed', await point('#column-1 [data-rank="7"]'));
  assert.deepEqual(await browser.evaluate('draggedStack.map(card => card.dataset.rank)'), ['7', '6']);
  await mouse('mouseMoved', await point('#column-2 .playing-card'));
  assert.equal(await browser.evaluate('currentDropColumn?.id'), 'column-2');
  await mouse('mouseReleased', await point('#column-2 .playing-card'));
  assert.deepEqual(await browser.evaluate(`[
    [...document.querySelectorAll('#column-1 .playing-card')].map(card => card.dataset.rank),
    [...document.querySelectorAll('#column-2 .playing-card')].map(card => card.dataset.rank)
  ]`), [['9'], ['8', '7', '6']]);
  assert.deepEqual(await browser.evaluate(`[
    [...document.querySelectorAll('#column-2 .playing-card')].map(card => card.dataset.rank),
    document.querySelector('#column-1 .playing-card').dataset.faceUp,
    document.querySelector('#column-2 [data-rank="6"]').dataset.column,
    document.querySelectorAll('.drag-stack').length
  ]`), [['8', '7', '6'], 'true', '2', 0]);
});

test('rejects invalid tableau moves and restores dragged cards', async () => {
  await arrange(`column(1).append(card(7, '♥')); column(2).append(card(8, '♦'));`);
  await drag('#column-1 .playing-card', '#column-2 .playing-card');
  await drag('#column-1 .playing-card', '#column-3');
  assert.deepEqual(await browser.evaluate(`[
    document.getElementById('column-1').children.length,
    document.getElementById('column-2').children.length,
    document.getElementById('column-3').children.length,
    getComputedStyle(document.querySelector('#column-1 .playing-card')).visibility
  ]`), [1, 1, 0, 'visible']);
});

test('accepts a king in an empty tableau column', async () => {
  await arrange(`column(1).append(card(13));`);
  await drag('#column-1 .playing-card', '#column-2');
  assert.equal(await browser.evaluate('document.querySelector("#column-2 .playing-card").dataset.value'), 'K');
});

test('rejects malformed stacks and face-down cards', async () => {
  await arrange(`column(1).append(card(7, '♥'), card(6, '♦')); column(2).append(card(8, '♠')); column(3).append(card(13, '♣', false));`);
  await mouse('mousePressed', await point('#column-1 [data-rank="7"]'));
  assert.equal(await browser.evaluate('draggedCard'), null);
  await mouse('mouseReleased', await point('#column-1 [data-rank="7"]'));
  await drag('#column-3 .playing-card', '#column-4');
  assert.equal(await browser.evaluate('document.getElementById("column-4").children.length'), 0);
});

test('moves the waste card to the tableau without losing the next waste card', async () => {
  await arrange(`column(2).append(card(8, '♣'));
    waste = [{ value: 'K', rank: 13, suit: '♠', color: 'black' },
      { value: '7', rank: 7, suit: '♥', color: 'red' }]; renderWaste();`);
  await drag('#waste .playing-card', '#column-2 .playing-card');
  assert.deepEqual(await browser.evaluate(`[
    waste.length, document.querySelector('#waste .playing-card').dataset.value,
    document.querySelector('#column-2 .playing-card:last-child').dataset.source
  ]`), [1, 'K', 'tableau']);
});

test('foundation accepts aces, then ascending cards of the same suit', async () => {
  await arrange(`column(1).append(card(1)); column(2).append(card(2)); column(3).append(card(3, '♥')); column(4).append(card(4));`);
  await drag('#column-2 .playing-card', '#foundation-1');
  assert.equal(await browser.evaluate('document.getElementById("foundation-1").children.length'), 0);
  await drag('#column-1 .playing-card', '#foundation-1');
  await drag('#column-2 .playing-card', '#foundation-1');
  await drag('#column-3 .playing-card', '#foundation-1');
  await drag('#column-4 .playing-card', '#foundation-1');
  assert.deepEqual(await browser.evaluate(`[
    document.getElementById('foundation-1').children.length,
    getComputedStyle(document.querySelector('#foundation-1 .playing-card')).display,
    document.querySelector('#foundation-1 .playing-card:last-child').dataset.rank
  ]`), [2, 'none', '2']);
});

test('foundation rejects a stack and supports moving its top card back to the tableau', async () => {
  await arrange(`column(1).append(card(2, '♥'), card(1)); column(2).append(card(3, '♥'));
    const ace = card(1); ace.dataset.source = 'foundation';
    const two = card(2); two.dataset.source = 'foundation'; foundation(1).append(ace, two);`);
  await drag('#column-1 [data-rank="2"]', '#foundation-2');
  assert.equal(await browser.evaluate('document.getElementById("foundation-2").children.length'), 0);
  await drag('#foundation-1 .playing-card:last-child', '#column-2 .playing-card');
  assert.deepEqual(await browser.evaluate(`[
    document.getElementById('foundation-1').children.length,
    getComputedStyle(document.querySelector('#foundation-1 .playing-card')).display,
    document.querySelector('#column-2 .playing-card:last-child').dataset.rank
  ]`), [1, 'block', '2']);
});

for (const interruption of ['pointercancel', 'lostpointercapture', 'blur']) {
  test(`restores the card after ${interruption}`, async () => {
    const origin = await point('#column-1 .playing-card');
    await mouse('mousePressed', origin);
    await mouse('mouseMoved', { x: origin.x + 12, y: origin.y });
    assert.equal(await browser.evaluate('document.querySelectorAll(".drag-stack").length'), 1);
    await browser.evaluate(interruption === 'blur'
      ? `window.dispatchEvent(new Event('blur'))`
      : `document.dispatchEvent(new PointerEvent('${interruption}', { pointerId: activePointerId }))`);
    assert.deepEqual(await browser.evaluate(`[
      document.querySelectorAll('.drag-stack').length,
      getComputedStyle(document.querySelector('#column-1 .playing-card')).visibility,
      activePointerId
    ]`), [0, 'visible', null]);
    await mouse('mouseReleased', await point('#column-1 .playing-card'));
  });
}

test('restart restores the same deal and clears foundations, waste, and win state', async () => {
  const snapshot = `JSON.stringify({ deck, columns: [...document.querySelectorAll('.tableau-column')].map(column => column.innerHTML) })`;
  const initial = await browser.evaluate(snapshot);
  await browser.evaluate(`(async () => { await drawCard();
    document.getElementById('foundation-1').append(document.querySelector('#column-1 .playing-card'));
    document.getElementById('result-dialog').showModal();
    document.getElementById('restart-btn').click(); await gameReady; })()`);
  assert.equal(await browser.evaluate(snapshot), initial);
  assert.deepEqual(await browser.evaluate(`[
    waste.length, document.querySelectorAll('.foundation .playing-card').length,
    document.getElementById('result-dialog').open
  ]`), [0, 0, false]);
});

test('new game shuffles a fresh deal and cancels an active drag', async () => {
  const initial = await browser.evaluate('JSON.stringify(initialDeck)');
  await mouse('mousePressed', await point('#column-1 .playing-card'));
  await browser.evaluate(`document.getElementById('new-game-btn').click()`);
  await mouse('mouseReleased', { x: 10, y: 10 });
  assert.notEqual(await browser.evaluate('JSON.stringify(initialDeck)'), initial);
  assert.deepEqual(await browser.evaluate(`[
    deck.length, waste.length, document.querySelectorAll('.drag-stack').length,
    document.querySelectorAll('.tableau-column .playing-card').length
  ]`), [24, 0, 0, 28]);
});

test('winning displays congratulations and advances to the next level', async () => {
  await arrange(`for (let suit = 0; suit < 4; suit++) {
    for (let rank = 1; rank <= 13; rank++) {
      if (suit === 3 && rank === 13) continue;
      const element = card(rank, suits[suit]); element.dataset.source = 'foundation';
      foundation(suit + 1).append(element);
    }
  }
  column(1).append(card(13, suits[3]));`);
  await drag('#column-1 .playing-card', '#foundation-4');
  assert.equal(await browser.evaluate('document.getElementById("result-dialog").open'), true);
  const button = await point('#next-level-btn');
  await mouse('mousePressed', button);
  await mouse('mouseReleased', button);
  assert.deepEqual(await browser.evaluate(`[
    deck.length, document.querySelectorAll('.foundation .playing-card').length,
    document.getElementById('result-dialog').open, level
  ]`), [24, 0, false, 2]);
});

async function prepareLastCard() {
  await arrange(`for (let suit = 0; suit < 4; suit++) {
    for (let rank = 1; rank <= 13; rank++) {
      if (suit === 3 && rank === 13) continue;
      const element = card(rank, suits[suit]); element.dataset.source = 'foundation';
      foundation(suit + 1).append(element);
    }
  } column(1).append(card(13, suits[3]));`);
}

test('level ten loses on one invalid pile placement but not on an outside drop', async () => {
  await browser.evaluate(`(async () => { level = 10; await startGame(); })()`);
  await arrange(`column(1).append(card(7, '♥')); column(2).append(card(8, '♦'));`);
  await mouse('mousePressed', await point('#column-1 .playing-card'));
  await mouse('mouseMoved', { x: 10, y: 10 });
  await mouse('mouseReleased', { x: 10, y: 10 });
  assert.deepEqual(await browser.evaluate('[mistakes, gameStatus]'), [0, 'playing']);
  await drag('#column-1 .playing-card', '#column-2 .playing-card');
  assert.deepEqual(await browser.evaluate('[mistakes, gameStatus, profile.completedLevels, document.getElementById("result-dialog").open]'), [1, 'lost', 0, true]);
  await browser.evaluate(`document.getElementById('retry-btn').click(); gameReady`);
  assert.deepEqual(await browser.evaluate('[mistakes, moves, level, gameStatus]'), [0, 0, 10, 'playing']);
});

test('a level cannot continue after its move allowance is exhausted', async () => {
  await browser.evaluate(`(async () => { level = 10; await startGame(); moves = 109; })()`);
  await arrange(`column(1).append(card(13));`);
  await drag('#column-1 .playing-card', '#column-2');
  assert.deepEqual(await browser.evaluate('[moves, gameStatus]'), [110, 'lost']);
});

test('zero redeals cannot be bypassed by clicking the empty stock', async () => {
  await browser.evaluate(`(async () => { level = 10; await startGame();
    deck = []; waste = [{value:'A',rank:1,suit:'♠',color:'black'}]; renderStock(); renderWaste(); updateUI(); await drawCard(); })()`);
  assert.deepEqual(await browser.evaluate('[deck.length, waste.length, redealsUsed, moves, document.getElementById("stock").disabled]'), [0, 1, 0, 0, true]);
});

test('no legal moves and no remaining stock or redeals loses the round', async () => {
  await browser.evaluate(`(async () => { level = 10; await startGame(); })()`);
  await arrange(`column(1).append(card(7, '♥')); column(2).append(card(9, '♦')); deck = []; waste = []; renderStock(); afterAction();`);
  assert.equal(await browser.evaluate('gameStatus'), 'lost');
  assert.match(await browser.evaluate('document.getElementById("result-description").textContent'), /Nu mai există mutări/);
});

test('a win on the last allowed move is scored once and unlocks Endless', async () => {
  await browser.evaluate(`(async () => { profile.completedLevels=9; profile.campaignScore=13500; level=10; await startGame(); moves=109; })()`);
  await prepareLastCard();
  await drag('#column-1 .playing-card', '#foundation-4');
  const firstScore = await browser.evaluate('profile.campaignScore');
  assert.deepEqual(await browser.evaluate('[gameStatus, moves, profile.completedLevels, profile.endlessUnlocked]'), ['won', 110, 10, true]);
  assert.equal(firstScore, 14960);
  await browser.evaluate('checkWin(); checkWin(); advanceLevel();');
  assert.equal(await browser.evaluate('profile.campaignScore'), firstScore);
  assert.equal(await browser.evaluate('level'), 10);
  const button = await point('#endless-btn');
  await mouse('mousePressed', button);
  await mouse('mouseReleased', button);
  assert.deepEqual(await browser.evaluate('[mode, endlessRound, rules().moves, rules().redeals, rules().mistakes, profile.campaignScore]'), ['endless', 1, 180, 3, 6, 14960]);
});

test('perfect campaign completion reaches exactly 15,000 points', async () => {
  await browser.evaluate(`(async () => { profile.completedLevels=9; profile.campaignScore=13500; level=10; await startGame(); })()`);
  await prepareLastCard();
  await drag('#column-1 .playing-card', '#foundation-4');
  assert.equal(await browser.evaluate('profile.campaignScore'), 15000);
  await browser.reset({ clearStorage: false });
  assert.deepEqual(await browser.evaluate('[profile.campaignScore, profile.completedLevels, document.getElementById("result-dialog").open]'), [15000, 10, true]);
});

test('progress survives navigation and resumes at the next unlocked level', async () => {
  await prepareLastCard();
  await drag('#column-1 .playing-card', '#foundation-4');
  await browser.reset({ clearStorage: false });
  assert.deepEqual(await browser.evaluate('[level, profile.completedLevels, profile.campaignScore, gameStatus]'), [2, 1, 1500, 'playing']);
});

test('Endless stays locked until campaign completion', async () => {
  await browser.evaluate('startEndless()');
  assert.equal(await browser.evaluate('mode'), 'campaign');
});

test('Endless keeps its difficulty fixed and scores separately across rounds', async () => {
  await browser.evaluate(`(async () => { profile.completedLevels=10; profile.campaignScore=15000; profile.endlessUnlocked=true; startEndless(); await gameReady; })()`);
  await prepareLastCard();
  await drag('#column-1 .playing-card', '#foundation-4');
  await browser.evaluate('advanceLevel(); gameReady');
  assert.deepEqual(await browser.evaluate('[endlessRound, endlessScore, profile.campaignScore, rules().moves, rules().redeals, rules().mistakes]'), [2, 1500, 15000, 180, 3, 6]);
  await prepareLastCard();
  await drag('#column-1 .playing-card', '#foundation-4');
  assert.deepEqual(await browser.evaluate('[endlessScore, profile.bestEndless, profile.campaignScore]'), [3000, 3000, 15000]);
});

test('mobile layout confines horizontal scrolling to the game table', async () => {
  try {
    for (const width of [304, 390]) {
      await browser.send('Emulation.setDeviceMetricsOverride', { width, height:844, deviceScaleFactor:1, mobile:false });
      await browser.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      assert.deepEqual(await browser.evaluate(`[
        document.documentElement.scrollWidth <= innerWidth,
        document.querySelector('.table-scroll').scrollWidth > document.querySelector('.table-scroll').clientWidth,
        document.querySelectorAll('.tableau-column').length
      ]`), [true, true, 7], `Viewport width: ${width}`);
    }
  } finally {
    await browser.send('Emulation.setDeviceMetricsOverride', { width:1280, height:1000, deviceScaleFactor:1, mobile:false });
  }
});

test('shuffle, staggered deal, and card flight animate while blocking conflicting input', async () => {
  await browser.send('Emulation.setEmulatedMedia', { features:[{name:'prefers-reduced-motion',value:'no-preference'}] });
  try {
    await browser.evaluate('gameReady = startGame(); void 0');
    assert.deepEqual(await browser.evaluate('[gameStatus, busy, document.getElementById("new-game-btn").disabled, document.querySelectorAll(".shuffle-stage").length]'), ['dealing', true, true, 1]);
    await browser.evaluate('drawCard()');
    assert.equal(await browser.evaluate('waste.length'), 0);
    await browser.evaluate('gameReady');
    assert.deepEqual(await browser.evaluate('[gameStatus, busy, deck.length, document.querySelectorAll(".shuffle-stage").length, document.getAnimations().length]'), ['playing', false, 24, 0, 0]);
    await browser.evaluate('window.pendingDraw = drawCard(); void 0');
    assert.equal(await browser.evaluate('busy && document.getAnimations().length > 0'), true);
    await browser.evaluate('window.pendingDraw');
    assert.deepEqual(await browser.evaluate('[busy, waste.length, document.getAnimations().length]'), [false, 1, 0]);
  } finally {
    await browser.send('Emulation.setEmulatedMedia', { features:[{name:'prefers-reduced-motion',value:'reduce'}] });
  }
});

test('covered card corners stay behind newer cards and the visible index fits the exposed strip', async () => {
  await arrange(`for (let rank = 12; rank >= 6; rank--) column(1).append(card(rank, rank % 2 ? '♦' : '♣'));`);
  assert.deepEqual(await browser.evaluate(`(() => {
    const cards = [...document.querySelectorAll('#column-1 .playing-card')];
    return cards.slice(0, -1).map((card, index) => {
      const rect = card.getBoundingClientRect();
      const x = rect.right - 12, y = rect.bottom - 12;
      const expected = cards.filter(candidate => {
        const bounds = candidate.getBoundingClientRect();
        return bounds.left <= x && bounds.right >= x && bounds.top <= y && bounds.bottom >= y;
      }).at(-1);
      return [document.elementFromPoint(x,y).closest('.playing-card') === expected,
        card.querySelector('.top-left').getBoundingClientRect().bottom <= cards[index+1].getBoundingClientRect().top,
        getComputedStyle(card.querySelector('.card-center')).visibility === 'hidden'];
    });
  })()`), Array.from({length:6}, () => [true,true,true]));
});

test('one click moves an ace to a foundation and reveals the hidden card', async () => {
  await arrange(`column(1).append(card(9, '♣', false), card(1, '♥')); window.originalAce=column(1).lastElementChild;`);
  await clickCard('#column-1 [data-rank="1"]');
  assert.deepEqual(await browser.evaluate(`[
    document.getElementById('foundation-1').lastElementChild === window.originalAce,
    document.querySelector('#column-1 .playing-card').dataset.faceUp,
    moves, mistakes, document.querySelectorAll('.drag-stack').length
  ]`), [true,'true',1,0,0]);
});

test('one click moves a waste card to a valid tableau column', async () => {
  await arrange(`column(2).append(card(8, '♣')); waste=[{value:'K',rank:13,suit:'♠',color:'black'},{value:'7',rank:7,suit:'♥',color:'red'}]; renderWaste();`);
  await clickCard('#waste .playing-card');
  assert.deepEqual(await browser.evaluate(`[
    document.querySelector('#column-2 .playing-card:last-child').dataset.rank,
    document.querySelector('#waste .playing-card').dataset.value, waste.length, moves, mistakes
  ]`), ['7','K',1,1,0]);
});

test('one click moves a whole valid stack and pointer jitter still counts as a click', async () => {
  await arrange(`column(1).append(card(9, '♣', false),card(7,'♥'),card(6,'♠')); column(2).append(card(8,'♣'));`);
  const start = await point('#column-1 [data-rank="7"]');
  await mouse('mousePressed',start);
  await mouse('mouseMoved',{x:start.x+2,y:start.y+1});
  await mouse('mouseReleased',{x:start.x+2,y:start.y+1});
  assert.deepEqual(await browser.evaluate(`[
    [...document.querySelectorAll('#column-2 .playing-card')].map(card => card.dataset.rank),
    document.querySelector('#column-1 .playing-card').dataset.faceUp, moves, mistakes
  ]`), [['8','7','6'],'true',1,0]);
});

test('a click without a legal destination does not penalize level ten', async () => {
  await browser.evaluate(`(async () => {level=10; await startGame();})()`);
  await arrange(`column(1).append(card(7,'♥'));`);
  await clickCard('#column-1 .playing-card');
  assert.deepEqual(await browser.evaluate('[moves,mistakes,gameStatus,document.getElementById("column-1").children.length]'),[0,0,'playing',1]);
});

test('one click leaves an already placed foundation card in its foundation', async () => {
  await arrange(`const ace=card(1,'♠'); ace.dataset.source='foundation'; foundation(1).append(ace); column(2).append(card(2,'♥'));`);
  await clickCard('#foundation-1 .playing-card');
  assert.deepEqual(await browser.evaluate('[foundationCount(),moves,mistakes,document.getElementById("column-2").children.length]'),[1,0,0,1]);
});

test('keyboard Enter activates the same move once', async () => {
  await arrange(`column(1).append(card(1,'♦')); document.querySelector('#column-1 .playing-card').focus();`);
  await browser.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  assert.deepEqual(await browser.evaluate('[foundationCount(),moves,mistakes]'),[1,1,0]);
});

async function prepareLateGame(progress = 42) {
  await arrange(`
    deck=[];
    const heights=[11,${progress===41?10:11},10,10];
    for(let suit=0;suit<4;suit++) for(let rank=1;rank<=heights[suit];rank++) {
      const element=card(rank,suits[suit]); element.dataset.source='foundation'; foundation(suit+1).append(element);
    }
    column(1).append(card(13,'♠'),card(12,'♥'));
    column(2).append(card(13,'♥'),card(12,'♠'));
    column(3).append(card(13,'♦'),card(12,'♣'));
    column(4).append(card(13,'♣'),card(12,'♦'));
    column(5).append(card(11,'♦')); column(6).append(card(11,'♣'));
    ${progress===41?"column(2).append(card(11,'♥'));":""}
    renderStock(); renderWaste(); updateUI();
  `);
}

test('auto-finish starts after the click that reaches 42 foundations and moves all real cards', async () => {
  await prepareLateGame(41);
  assert.equal(await browser.evaluate('buildAutoCompletePlan()'),null);
  await browser.evaluate('afterAction(); autoCompletePromise');
  assert.equal(await browser.evaluate('foundationCount()'),41);
  await clickCard('#column-2 [data-rank="11"]');
  await browser.evaluate('autoCompletePromise');
  assert.deepEqual(await browser.evaluate(`[
    gameStatus, foundationCount(), moves, mistakes, busy, autoCompleting,
    profile.campaignScore, document.querySelectorAll('.tableau-column .playing-card').length,
    new Set([...document.querySelectorAll('.foundation .playing-card')].map(card=>card.dataset.suit+card.dataset.rank)).size
  ]`),['won',52,11,0,false,false,1500,0,52]);
});

test('auto-finish also draws remaining stock cards and counts those moves', async () => {
  await prepareLateGame();
  await browser.evaluate(`document.querySelector('#column-5 .playing-card').remove();
    deck=[createDeck().find(card=>card.suit==='♦'&&card.rank===11)]; renderStock();`);
  assert.equal(await browser.evaluate('buildAutoCompletePlan().filter(step=>step.kind==="draw").length'),1);
  await browser.evaluate('afterAction(); autoCompletePromise');
  assert.deepEqual(await browser.evaluate('[gameStatus,foundationCount(),moves,deck.length,waste.length]'),['won',52,11,0,0]);
});

test('auto-finish recycles waste only when the current level permits it', async () => {
  await prepareLateGame();
  await browser.evaluate(`for(const card of document.querySelectorAll('.tableau-column [data-suit="♦"]'))card.remove();
    waste=createDeck().filter(card=>card.suit==='♦'&&card.rank>=11); renderWaste();
    level=10;`);
  assert.equal(await browser.evaluate('buildAutoCompletePlan()'),null);
  assert.equal(await browser.evaluate('autoComplete()'),false);
  assert.deepEqual(await browser.evaluate('[foundationCount(),moves,redealsUsed,gameStatus]'),[42,0,0,'playing']);
  await browser.evaluate('level=1; afterAction(); autoCompletePromise');
  assert.deepEqual(await browser.evaluate('[gameStatus,foundationCount(),moves,redealsUsed,waste.length]'),['won',52,14,1,0]);
});

test('auto-finish waits for revealed tableau cards and enough remaining moves', async () => {
  await prepareLateGame();
  await browser.evaluate(`document.querySelector('#column-1 .playing-card').replaceWith(renderCard(createDeck().find(card=>card.suit==='♠'&&card.rank===13),false,1));`);
  assert.equal(await browser.evaluate('buildAutoCompletePlan()'),null);
  await prepareLateGame();
  await browser.evaluate('level=10; moves=101');
  assert.equal(await browser.evaluate('autoComplete()'),false);
  assert.deepEqual(await browser.evaluate('[foundationCount(),moves,gameStatus]'),[42,101,'playing']);
});

test('auto-finish can win exactly on the final allowed move without duplicating the reward', async () => {
  await prepareLateGame();
  await browser.evaluate('level=10; profile.completedLevels=9; profile.campaignScore=13500; moves=100; afterAction(); autoCompletePromise');
  assert.deepEqual(await browser.evaluate('[gameStatus,moves,profile.completedLevels,profile.campaignScore]'),['won',110,10,14960]);
  await browser.evaluate('afterAction(); checkWin();');
  assert.equal(await browser.evaluate('profile.campaignScore'),14960);
});

test('primary controls retain their gold background during hover and level transitions', async () => {
  await prepareLastCard();
  await drag('#column-1 .playing-card','#foundation-4');
  const next=await point('#next-level-btn');
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',...next,button:'none',buttons:0});
  const gold = await browser.evaluate(`(() => {const css=getComputedStyle(document.getElementById('next-level-btn'));return [css.backgroundColor,css.backgroundImage];})()`);
  assert.match(gold[1],/linear-gradient/);
  await browser.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  try {
    await mouse('mousePressed',next); await mouse('mouseReleased',next);
    const frames = await browser.evaluate(`(async () => {
      const frames=[];
      for(let index=0;index<10;index++) {
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const css=getComputedStyle(document.getElementById('new-game-btn'));
        frames.push([css.backgroundColor,css.backgroundImage,css.opacity]);
      }
      return frames;
    })()`);
    for(const frame of frames) assert.deepEqual(frame,[...gold,'1']);
    await browser.evaluate('gameReady');
    assert.deepEqual(await browser.evaluate(`(() => {const css=getComputedStyle(document.getElementById('new-game-btn'));return [level,css.backgroundColor,css.backgroundImage,css.opacity];})()`),[2,...gold,'1']);
  } finally {
    await browser.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  }
});
