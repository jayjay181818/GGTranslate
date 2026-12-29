// The one barrier that stays up: chat only crosses it after someone agrees.
{
  const canvas = $('wall');
  const under = $('engines');
  const footing = $('footing');
  const bits = sparks();
  const TALL = 58;
  const WIDE = 14;
  const VIEWERS = ['#ff9d5c', '#5cd6a9', '#7fb2ff', '#f7d154'];
  let view;
  let ground;
  let at; // where each thing stands
  let open = false;
  let down = 0; // how far the wall has sunk, from 0 to 1
  let shake = 0;
  let tick = 0;
  let sent = 0;
  let messages = [];
  let screen = [true, false, true, false]; // which lines on the screen have a translation

  function measure() {
    const scale = sceneScale(canvas.clientWidth);
    view = fit(canvas, scale);
    ground = view.h - 6;
    under.style.setProperty('--wall', `${WIDE * scale}px`);
    under.style.setProperty('--dot', `${scale}px`);
    const start = canvas.getBoundingClientRect().left;
    const left = (element) => Math.round((element.getBoundingClientRect().left - start) / scale);
    const me = left($('here'));
    // On a phone the engines are listed one under another, so nothing has to line up with them.
    at = footing.clientWidth ? { me, server: left($('own')), wall: left(footing), cloud: left($('cloud')) + 6 }
      : { me, server: view.w * .37, wall: Math.round(view.w * .62), cloud: view.w * .7 + 4 };
    if (!footing.clientWidth) return;
    const foot = fit(footing, scale);
    bricks(foot.g, 0, 0, foot.w, foot.h);
  }

  function describe() {
    $('state').textContent = open ? 'The wall is down. Messages can go to the online services you’ve picked.' : 'The wall is up. Chat stays on your computer or your own AI server.';
    setOn($('agree'), open);
    setOn($('refuse'), !open);
  }
  function answer(yes) {
    if (yes === open) return;
    open = yes;
    describe();
    tone(yes ? 160 : 60, yes ? 60 : 160, .4);
    if (calm) {
      down = yes ? 1 : 0;
      draw();
      return;
    }
    shake = 26;
    if (yes) return;
    for (const message of messages) if (message.to === 'cloud') bits.add(message.x, message.y, ['#fff', PINK], 10);
    messages = messages.filter((message) => message.to !== 'cloud');
  }
  $('agree').addEventListener('click', () => answer(true));
  $('refuse').addEventListener('click', () => answer(false));

  // Each message goes out, waits for its translation and comes back pink.
  function moveMessage(message) {
    const from = { x: at.me + 13, y: ground - 46 };
    const to = {
      here: { x: at.me + 13, y: ground - 60 }, server: { x: at.server + 4, y: ground - 46 }, cloud: { x: at.cloud + 16, y: ground - 56 }
    }[message.to];
    message.t += message.stage === 'waits' ? .035 : { here: .03, server: .015, cloud: .011 }[message.to];
    if (message.t >= 1) {
      message.t = 0;
      message.stage = { out: 'waits', waits: 'back', back: 'done' }[message.stage];
      if (message.stage === 'back') bits.add(to.x + 6, to.y + 4, [PINK, '#ffc4e0'], 6);
      if (message.stage === 'done') screen = [...screen.slice(1), true];
    }
    const t = { out: message.t, waits: 1, back: 1 - message.t, done: 0 }[message.stage];
    message.x = from.x + (to.x - from.x) * t;
    message.y = from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * (message.to === 'here' ? 0 : 16);
  }
  function step() {
    if (calm) return;
    tick++;
    if (shake) shake--;
    if (down !== Number(open)) {
      down = Math.max(0, Math.min(1, down + (open ? .025 : -.025)));
      if (tick % 3 === 0) bits.add(at.wall + Math.random() * WIDE, ground, ['#d9532c', '#f3b18f', '#76492f'], 2);
    }
    if (tick % 74 === 1) {
      const places = open && down === 1 ? ['cloud', 'here', 'cloud', 'server'] : ['here', 'server'];
      messages.push({ to: places[sent++ % places.length], t: 0, stage: 'out' });
    }
    messages.forEach(moveMessage);
    messages = messages.filter((message) => message.stage !== 'done');
    bits.step(ground);
  }

  function drawComputer(g) {
    const x = at.me;
    const y = ground - 35;
    box(g, INK, x, y, 40, 27);
    box(g, '#3b3145', x + 2, y + 2, 36, 23);
    box(g, INK, x + 17, y + 27, 6, 6);
    box(g, INK, x + 10, y + 32, 20, 3);
    screen.forEach((translated, i) => {
      box(g, VIEWERS[i], x + 5, y + 5 + i * 5, 5, 2);
      box(g, '#e2d9e8', x + 12, y + 5 + i * 5, 10, 2);
      if (translated) box(g, PINK, x + 24, y + 5 + i * 5, 11, 2);
    });
  }
  function drawServer(g, blinks) {
    const x = Math.round(at.server);
    const y = ground - 32;
    const busy = messages.some((message) => message.to === 'server' && message.stage === 'waits');
    box(g, INK, x, y, 24, 32);
    box(g, '#5c4c6b', x + 2, y + 2, 20, 28);
    box(g, INK, x + 4, y + 5, 16, 10);
    for (const eye of [8, 14]) box(g, '#9be3ff', x + eye, y + (blinks ? 10 : 8), 2, blinks ? 1 : 4);
    for (let i = 0; i < 3; i++) box(g, INK, x + 5, y + 19 + i * 3, 14, 1);
    box(g, busy ? PINK : '#5cd6a9', x + 17, y + 26, 3, 2);
  }
  function drawCloud(g, blinks) {
    const x = Math.round(at.cloud);
    const y = ground - 44 + Math.round(Math.sin(tick / 30) * 2);
    const puffs = [[0, 9, 46, 13], [6, 3, 16, 10], [18, 0, 19, 12]];
    for (const [left, top, w, h] of puffs) box(g, INK, x + left - 2, y + top - 2, w + 4, h + 4);
    for (const [left, top, w, h] of puffs) box(g, '#fff', x + left, y + top, w, h);
    for (const eye of [17, 27]) box(g, INK, x + eye, y + (blinks ? 11 : 9), 2, blinks ? 1 : 4);
  }
  function drawMessage(g, message) {
    const x = Math.round(message.x);
    const y = Math.round(message.y);
    const colour = message.stage === 'back' ? PINK : '#fff';
    box(g, INK, x + 1, y, 12, 10);
    box(g, INK, x, y + 1, 14, 8);
    box(g, INK, x + 2, y + 10, 3, 2);
    box(g, colour, x + 1, y + 1, 12, 8);
    box(g, colour, x + 3, y + 8, 1, 2);
    box(g, INK, x + 3, y + 3, 8, 1);
    box(g, INK, x + 3, y + 6, 5, 1);
  }
  function draw() {
    const { g, w, h } = view;
    const blinks = !calm && tick % 190 < 7;
    sky(g, w, h, ground, tick * .3);
    drawComputer(g);
    drawServer(g, blinks);
    drawCloud(g, blinks);
    // The wall sinks into the ground.
    if (down < 1) {
      const x = at.wall + (shake && shake % 4 < 2 ? 1 : 0);
      const top = ground - Math.round(TALL * (1 - down));
      box(g, INK, x - 1, top - 1, WIDE + 2, h);
      bricks(g, x, top, WIDE, 72);
    }
    for (const message of messages) drawMessage(g, message);
    soil(g, w, h, ground, 0);
    box(g, INK, at.wall - 1, ground + (down < 1 ? 0 : 5), WIDE + 2, h);
    if (down < 1) bricks(g, at.wall, ground, WIDE, 24);
    bits.draw(g);
  }

  describe();
  document.fonts.ready.then(() => {
    measure();
    onSize(under, () => { measure(); draw(); });
    run(canvas, step, draw);
  });
}
