// A flag for every language falls in, then they line up as the list. Matter.js does the falling. It
// is only loaded when someone scrolls near, and without it the page shows its plain list.
{
  const area = $('languages');
  const canvas = $('pile');
  const button = $('sort');
  const words = area.querySelector('.words');
  const bubbleText = $('say');
  const g = canvas.getContext('2d');
  let width;
  let height;
  let sharpness;
  let scale; // of a falling flag. Each one is 26 by 18, with a tail of 4.
  let grid;
  let engine;
  let flags = [];
  let started = false;
  let droppedAt = 0;
  let touched = false;
  let sorted = calm;
  let sortedAt = 0;
  let held;
  let pressed;
  let reading = -1; // the flag last reached with the arrow keys
  let speaking;

  // A flag in the shape of the logo's speech bubble.
  function sprite(code) {
    const picture = Object.assign(make('canvas'), { width: 26, height: 22 });
    const p = picture.getContext('2d');
    const flag = flagPicture(code);
    p.imageSmoothingEnabled = false;
    bubble(p, 0, 0);
    p.drawImage(flag, 1, 1);
    p.drawImage(flag, 1, 15, 4, 1, 2, 17, 4, 2);
    p.drawImage(flag, 1, 15, 2, 1, 2, 19, 2, 1);
    return picture;
  }

  function measure() {
    sharpness = Math.min(devicePixelRatio || 1, 2);
    width = area.clientWidth;
    height = area.clientHeight;
    canvas.width = width * sharpness;
    canvas.height = height * sharpness;
    const whole = (size) => Math.floor(size * sharpness) / sharpness;
    scale = Math.max(2, whole(Math.min(4.4, Math.sqrt(width * height * .23 / PEOPLE.length / 468)) + .5 / sharpness));
    const top = words.offsetTop + words.offsetHeight + 26;
    const left = words.querySelector('h2').offsetLeft;
    const columns = width < 600 ? 5 : 9;
    const cellWidth = (width - 2 * left + 10) / columns;
    const cellHeight = (height - top - 26) / Math.ceil(PEOPLE.length / columns);
    grid = { top, left, columns, cellWidth, cellHeight, scale: Math.max(1.5, whole(Math.min((cellWidth - 14) / 26, (cellHeight - 34) / 22, 4.5))) };
  }

  function flagBody() {
    const [w, h, tail] = [26 * scale, 18 * scale, 4 * scale];
    const corner = [{ x: -w * .46, y: h / 2 }, { x: -w * .22, y: h / 2 }, { x: -w * .46, y: h / 2 + tail }];
    const middle = (axis) => corner.reduce((sum, point) => sum + point[axis], 0) / 3;
    return Matter.Body.create({
      parts: [Matter.Bodies.rectangle(0, 0, w, h), Matter.Bodies.fromVertices(middle('x'), middle('y'), [corner])],
      friction: .45, frictionAir: .012, restitution: .32, density: .001
    });
  }
  function drop() {
    const { Engine, Bodies, Body, Composite } = Matter;
    const w = 26 * scale;
    const h = 18 * scale;
    const edge = (x, y, across, down) => Bodies.rectangle(x, y, across, down, { isStatic: true, friction: .6 });
    engine = Engine.create({ enableSleeping: true });
    engine.gravity.y = 1.15;
    const order = PEOPLE.map((_, i) => i).sort(() => Math.random() - .5);
    flags = PEOPLE.map((person, i) => {
      const body = flagBody();
      // The tail moves a body's centre away from the middle of the flag.
      const offset = { x: -body.position.x, y: -body.position.y };
      Body.setPosition(body, { x: w + Math.random() * (width - 2 * w), y: -h - order[i] * h * .7 });
      Body.setAngle(body, (Math.random() - .5) * 2.4);
      Body.setAngularVelocity(body, (Math.random() - .5) * .12);
      return { person, body, offset, picture: sprite(person.code), x: 0, y: 0, angle: 0, scale };
    });
    Composite.add(engine.world, [
      edge(width / 2, height + 60, width + 400, 120), edge(-60, height / 2 - 1500, 120, height + 4400), edge(width + 60, height / 2 - 1500, 120, height + 4400),
      ...flags.map(({ body }) => body)
    ]);
    droppedAt = performance.now();
    started = true;
  }

  function setSorted(on) {
    sorted = on;
    sortedAt = performance.now();
    button.textContent = on ? 'Drop them again' : 'Line them up';
    hush();
    for (const flag of flags) {
      flag.from = { x: flag.x, y: flag.y, angle: Math.atan2(Math.sin(flag.angle), Math.cos(flag.angle)), scale: flag.scale };
      if (on) continue;
      const { Body, Sleeping } = Matter;
      Sleeping.set(flag.body, false);
      Body.setPosition(flag.body, { x: flag.x, y: flag.y });
      Body.setAngle(flag.body, flag.angle);
      Body.setVelocity(flag.body, { x: (Math.random() - .5) * 14, y: -Math.random() * 13 });
      Body.setAngularVelocity(flag.body, (Math.random() - .5) * .3);
    }
  }

  function hush() {
    speaking = null;
    bubbleText.classList.remove('on');
  }
  function speak(flag) {
    const now = { flag, since: performance.now() };
    const [language, text, meaning] = bubbleText.children;
    hush();
    speaking = now;
    language.textContent = flag.person.language;
    text.textContent = flag.person.text;
    text.lang = flag.person.code;
    meaning.textContent = calm ? flag.person.meaning : '';
    if (!sorted) {
      Matter.Sleeping.set(flag.body, false);
      Matter.Body.setVelocity(flag.body, { x: (Math.random() - .5) * 3, y: -7 });
      Matter.Body.setAngularVelocity(flag.body, -flag.body.angle * .05);
    }
    tone(500, 760, .1);
    setTimeout(() => { if (speaking === now) bubbleText.classList.add('on'); }, 50);
    setTimeout(() => { if (speaking === now) meaning.textContent = flag.person.meaning; }, 750);
  }

  const step = () => { if (started && !sorted) Matter.Engine.update(engine, 1000 / 60); };
  const ease = (t) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 4;

  // Moves a flag to its place, and returns how far its name has faded in.
  function place(flag, i, now) {
    if (!sorted) {
      const { position, angle } = flag.body;
      flag.x = position.x + flag.offset.x * Math.cos(angle) - flag.offset.y * Math.sin(angle);
      flag.y = position.y + flag.offset.x * Math.sin(angle) + flag.offset.y * Math.cos(angle);
      flag.angle = angle;
      flag.scale += (scale - flag.scale) * .12;
      return 0;
    }
    const goal = {
      x: grid.left + grid.cellWidth * (i % grid.columns) + 13 * grid.scale,
      y: grid.top + grid.cellHeight * Math.floor(i / grid.columns) + 9 * grid.scale,
      angle: 0, scale: grid.scale
    };
    const from = flag.from || goal;
    const t = calm ? 1 : ease((now - sortedAt - i * 9) / 750);
    for (const key of ['x', 'y', 'angle', 'scale']) flag[key] = from[key] + (goal[key] - from[key]) * t;
    return Math.max(0, t * 3 - 2);
  }
  function draw() {
    if (!started) return;
    const now = performance.now();
    // They line up by themselves the first time, unless someone is playing with them.
    if (!sorted && !touched && now - droppedAt > 4600) {
      touched = true;
      setSorted(true);
    }
    g.setTransform(sharpness, 0, 0, sharpness, 0, 0);
    g.clearRect(0, 0, width, height);
    g.imageSmoothingEnabled = false;
    const nameSize = Math.max(12, Math.min(16, grid.cellWidth * .13));
    g.font = `600 ${nameSize}px Onest, sans-serif`;
    g.fillStyle = INK;
    const top = speaking?.flag;
    for (const flag of top ? [...flags.filter((other) => other !== top), top] : flags) {
      const named = place(flag, flags.indexOf(flag), now);
      // Still flags sit on whole pixels, so they look sharp.
      const settle = (at, half) => (named === 1 ? Math.round((at - half) * sharpness) / sharpness + half : at);
      const x = settle(flag.x, 13 * flag.scale);
      const y = settle(flag.y, 9 * flag.scale);
      g.save();
      g.translate(x, y);
      if (flag.angle) g.rotate(flag.angle);
      g.drawImage(flag.picture, -13 * flag.scale, -9 * flag.scale, 26 * flag.scale, 22 * flag.scale);
      g.restore();
      if (!named) continue;
      g.globalAlpha = named;
      g.fillText(flag.person.language.replace('Norwegian ', ''), x - 13 * flag.scale, y + 13 * flag.scale + nameSize + 2, grid.cellWidth - 6);
      g.globalAlpha = 1;
    }
    if (speaking) moveBubble(now);
  }
  function moveBubble(now) {
    const { flag, since } = speaking;
    const w = bubbleText.offsetWidth;
    const x = Math.max(14, Math.min(width - w - 14, flag.x - 40));
    const y = Math.max(10, flag.y - 11 * flag.scale - bubbleText.offsetHeight - 14);
    bubbleText.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    bubbleText.style.setProperty('--tail', `${Math.max(18, Math.min(w - 18, flag.x - x))}px`);
    if (now - since > 4200 && !held) hush();
  }

  // Press a flag to hear it, or drag it to throw it.
  const pointAt = (event) => {
    const edge = canvas.getBoundingClientRect();
    return { x: event.clientX - edge.left, y: event.clientY - edge.top };
  };
  function flagAt({ x, y }) {
    if (!started) return null;
    if (sorted) return flags.find((flag) => Math.abs(flag.x - x) < 15 * flag.scale && y > flag.y - 10 * flag.scale && y < flag.y + 13 * flag.scale + 20);
    const body = Matter.Query.point(flags.map((flag) => flag.body), { x, y })[0];
    return flags.find((flag) => flag.body === body);
  }
  canvas.addEventListener('pointerdown', (event) => {
    const point = pointAt(event);
    const flag = flagAt(point);
    if (!flag) return;
    touched = true;
    pressed = { flag, point, at: performance.now() };
    canvas.setPointerCapture(event.pointerId);
    if (sorted) return;
    const { body } = flag;
    Matter.Sleeping.set(body, false);
    held = Matter.Constraint.create({
      pointA: { ...point }, bodyB: body, pointB: { x: point.x - body.position.x, y: point.y - body.position.y }, length: 0, stiffness: .12, damping: .06
    });
    held.angleB = body.angle;
    Matter.Composite.add(engine.world, held);
  });
  canvas.addEventListener('pointermove', (event) => {
    const point = pointAt(event);
    if (held) {
      Object.assign(held.pointA, point);
      for (const { body, x, y } of flags) if (body.isSleeping && Math.hypot(x - point.x, y - point.y) < 78 * scale) Matter.Sleeping.set(body, false);
    }
    canvas.style.cursor = held ? 'grabbing' : flagAt(point) ? (sorted ? 'pointer' : 'grab') : '';
  });
  function release(event) {
    if (held) Matter.Composite.remove(engine.world, held);
    held = null;
    if (pressed && event.type === 'pointerup') {
      const point = pointAt(event);
      if (Math.hypot(point.x - pressed.point.x, point.y - pressed.point.y) < 7 && performance.now() - pressed.at < 400) speak(pressed.flag);
    }
    pressed = null;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('keydown', (event) => {
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!move || !started) return;
    event.preventDefault();
    touched = true;
    reading = reading < 0 && move < 0 ? flags.length - 1 : (reading + move + flags.length) % flags.length;
    speak(flags[reading]);
  });
  button.addEventListener('click', () => {
    if (!started) return;
    touched = true;
    setSorted(!sorted);
  });

  const load = () => new Promise((loaded, failed) => {
    document.head.append(Object.assign(make('script'), { src: 'home/matter.min.js', onload: loaded, onerror: failed }));
  });
  const whenSeen = (options) => new Promise((seen) => {
    new IntersectionObserver((entries, observer) => {
      if (!entries.at(-1).isIntersecting) return;
      observer.disconnect();
      seen();
    }, options).observe(area);
  });
  area.classList.add('drawn');
  if (calm) {
    button.hidden = true;
    words.querySelector('p').textContent = 'Click one to hear what they’re saying.';
  }
  whenSeen({ rootMargin: '1200px 0px' }).then(load).then(() => whenSeen({ threshold: .3 })).then(() => {
    onSize(area, () => { measure(); drop(); });
    run(area, step, draw);
  }).catch(() => area.classList.remove('drawn'));
}
