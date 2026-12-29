// The stream: the logo jumps the language barrier and picks up flags. It plays by itself until
// someone takes over. Heights are measured up from the ground.
{
  const canvas = $('play');
  const how = $('how');
  const stage = $('game');
  const bits = sparks();
  const visitors = PEOPLE.filter(({ code }) => code !== 'en');
  const player = { height: 0, speed: 0, held: false, squashed: 0, hurt: 0 };
  const hint = matchMedia('(pointer: coarse)').matches ? 'Tap to jump' : 'Press space to jump';
  const GROUND = 60; // the strip under the game, in pixels of the screen
  let view;
  let ground;
  let playerX;
  let far = 0;
  let nextWall = 70;
  let walls = [];
  let flags = [];
  let tick = 0;
  let shake = 0;
  let cleared = 0;
  let streak = 0;
  let best = 0;
  let lastPress = -Infinity;
  let played = false;
  let paused = false;
  let inView = true;

  function measure() {
    const words = stage.querySelector('.words');
    // The highest jump stays under the words.
    const room = stage.clientHeight - words.offsetTop - words.offsetHeight - GROUND;
    view = fit(canvas, Math.max(2, Math.min(innerWidth <= 680 ? 3 : 6, Math.floor(room / 78), Math.floor(stage.clientWidth / 130))));
    ground = view.h - Math.round(GROUND / view.scale);
    playerX = Math.max(8, Math.round(view.w * .13));
  }

  function tell(text, asks = false) {
    how.textContent = text;
    how.classList.toggle('blink', asks);
  }
  function setPaused(on) {
    paused = on;
    $('pause').textContent = on ? 'Play' : 'Pause';
    $('live').textContent = on ? 'Paused' : 'Live';
    $('live').classList.toggle('off', on);
  }
  function jump() {
    if (player.height > 0) return;
    Object.assign(player, { speed: 4.15, height: .01, held: true, squashed: 6 });
    tone(260, 620, .13);
  }
  function press() {
    if (paused) return setPaused(false);
    lastPress = performance.now();
    if (!played) tell('Go!');
    played = true;
    jump();
  }
  const release = () => { player.held = false; };

  addEventListener('keydown', (event) => {
    if (event.code !== 'Space' && event.code !== 'ArrowUp') return;
    if (!inView || paused || event.ctrlKey || event.altKey || event.metaKey || event.target.closest('button, a, textarea, input, [role=button]')) return;
    event.preventDefault();
    if (!event.repeat) press();
  });
  addEventListener('keyup', release);
  addEventListener('pointerup', release);
  canvas.addEventListener('pointerdown', press);
  $('pause').addEventListener('click', () => setPaused(!paused));
  $('sound').addEventListener('click', () => {
    const on = !audio;
    if (on) {
      audio = new AudioContext();
      tone(520, 780, .12);
    } else {
      audio.close();
      audio = null;
    }
    setOn($('sound'), on);
    $('sound').textContent = on ? 'Sound on' : 'Sound off';
  });
  new IntersectionObserver((entries) => { inView = entries.at(-1).intersectionRatio > .4; }, { threshold: [0, .4, .8] }).observe(stage);

  // Flags of people who haven't joined come first.
  function nextVisitor() {
    const missing = visitors.filter((person) => !met.has(person.code) && !flags.some((flag) => flag.person === person));
    return pick(missing.length ? missing : visitors);
  }
  function addWall(speed) {
    const tall = Math.random() < .34;
    // A window made narrower would otherwise bring this one too close to the last.
    const x = Math.max(far + view.w + 20, (walls.at(-1)?.x ?? 0) + 118);
    const gap = (118 + Math.random() * 60) * speed / 1.55;
    walls.push({ x, w: tall ? 11 : pick([11, 22]), h: tall ? 26 : 17 });
    flags.push({ x: x - 6, y: tall ? 56 : 47, person: nextVisitor() });
    flags.push({ x: x + gap / 2 + 4, y: 9, person: nextVisitor() });
    nextWall = far + gap;
  }

  function hit(wall, alone) {
    wall.gone = true;
    player.hurt = 50;
    shake = 9;
    streak = 0;
    bits.add(playerX + 20, ground - wall.h / 2, ['#d9532c', '#b83f1e', '#f3b18f'], 26);
    crowd(LAUGHS, 4);
    tone(180, 50, .3);
    if (!alone) tell('Ouch! Go again');
  }
  function clear(wall, alone) {
    wall.passed = true;
    cleared++;
    if (alone) {
      if (cleared % 3 === 0) crowd(CHEERS, 3);
      return;
    }
    streak++;
    best = Math.max(best, streak);
    const record = best > streak && innerWidth > 1000 ? `. Best: ${best}` : '';
    tell(streak === 1 ? '1 wall jumped' : `${streak} in a row${record}`);
    crowd(CHEERS, streak % 3 === 1 ? 5 : 2);
  }
  function grab(flag) {
    flag.gone = true;
    const before = met.size;
    join(flag.person);
    bits.add(flag.x - far + 12, ground - flag.y - 8, flagColours(flag.person.code), 16);
    tone(660, 660, .07);
    tone(990, 990, .12, .07);
    if (before === PEOPLE.length || met.size < PEOPLE.length) return;
    tell(`All ${PEOPLE.length} languages!`);
    for (let i = 1; i < 8; i++) bits.add(view.w * i / 8, 20, CONFETTI, 24);
    crowd(CHEERS, 12);
  }

  function step() {
    if (paused) return;
    const alone = performance.now() - lastPress > 9000;
    const speed = 1.55 + (alone ? 0 : Math.min(streak, 15) * .035);
    tick++;
    far += speed;
    if (alone && played) {
      played = false;
      streak = 0;
      tell(hint, true);
    }
    if (far > nextWall) addWall(speed);
    if (alone && player.height <= 0) {
      const ahead = walls.find((wall) => wall.x - far > playerX - 4);
      if (ahead && ahead.x - far - playerX < 36 + speed * 4) jump();
    }

    if (player.height > 0 || player.speed > 0) {
      // Holding the button jumps further.
      player.speed -= player.speed <= 0 ? .27 : player.held ? .155 : .2;
      player.height += player.speed;
      if (player.height <= 0) Object.assign(player, { height: 0, speed: 0, squashed: 6 });
    }
    if (player.squashed) player.squashed--;
    if (player.hurt) player.hurt--;
    if (shake) shake--;

    for (const wall of walls) {
      const left = wall.x - far;
      if (wall.passed) continue;
      if (left < playerX + 19 && left + wall.w > playerX + 5 && player.height < wall.h - 3) hit(wall, alone);
      else if (left + wall.w < playerX + 2) clear(wall, alone);
    }
    for (const flag of flags) {
      if (Math.abs(flag.x - far - playerX) < 21 && Math.abs(flag.y - 4 - player.height) < 19) grab(flag);
    }
    walls = walls.filter((wall) => wall.x - far > -40 && !wall.gone);
    flags = flags.filter((flag) => flag.x - far > -40 && !flag.gone);
    bits.step(ground, speed * .4);
  }

  function draw() {
    const { g, w, h } = view;
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (shake) g.translate(shake % 2 ? 1 : -1, 0);
    sky(g, w, h, ground, far);
    soil(g, w, h, ground, far);
    for (const wall of walls) {
      const x = Math.round(wall.x - far);
      box(g, INK, x - 1, ground - wall.h - 1, wall.w + 2, wall.h + 1);
      bricks(g, x, ground - wall.h, wall.w, wall.h);
    }
    for (const flag of flags) {
      const y = ground - flag.y - 16 + Math.sin(tick / 16 + flag.x) * 1.5;
      wavingFlag(g, flagPicture(flag.person.code), Math.round(flag.x - far), Math.round(y), tick);
    }
    bits.draw(g);
    if (player.hurt && player.hurt % 8 < 3) return;
    hero(g, playerX, Math.round(ground - player.height - 22 + (player.squashed > 3 ? 1 : 0)), Math.floor(far / 6) % 2 + 1, player.height > 0);
  }

  // The words set how much room there is, so their typeface comes first.
  document.fonts.load('16px Jersey').catch(() => {}).then(() => {
    measure();
    tell(hint, true);
    if (calm) {
      // Moves the first wall into view, then waits.
      for (let i = 0; i < 95; i++) step();
      setPaused(true);
      tell('Press Play to start');
    }
    onSize(stage, () => { measure(); draw(); });
    run(stage, step, draw);
  });
}
