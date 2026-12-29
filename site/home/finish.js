// The end: one last wall, then the flag goes up.
{
  const canvas = $('goal');
  const bits = sparks();
  const player = { x: -30, height: 0, speed: 0 };
  const flag = Object.assign(make('canvas'), { width: 24, height: 16 });
  let view;
  let ground;
  let wall;
  let pole;
  let stop;
  let raised = 0;
  let tick = 0;

  const f = flag.getContext('2d');
  box(f, PINK, 0, 0, 24, 16);
  letterG(f, 5, 4);
  letterG(f, 13, 4);

  function measure() {
    view = fit(canvas, sceneScale(canvas.clientWidth));
    ground = view.h - 6;
    wall = Math.round(view.w * .42);
    pole = Math.round(view.w * .74);
    stop = pole - 40;
    if (!calm) return;
    player.x = stop;
    raised = 1;
  }
  function jump() {
    if (player.height > 0) return;
    Object.assign(player, { speed: 3.7, height: .01 });
    tone(260, 620, .13);
  }
  canvas.addEventListener('pointerdown', jump);

  function step() {
    if (calm) return;
    tick++;
    if (player.x < stop) {
      player.x += 1.55;
      if (wall > player.x && wall - player.x < 40) jump();
    } else if (raised < 1) {
      raised = Math.min(1, raised + .016);
      if (raised === 1) {
        bits.add(pole + 12, ground - 52, [...CONFETTI, '#7fb2ff'], 46);
        jump();
        [523, 659, 784].forEach((note, i) => tone(note, note, .12, i * .1));
      }
    }
    if (player.height > 0) {
      player.speed -= .17;
      player.height = Math.max(0, player.height + player.speed);
    }
    bits.step(ground);
  }
  function draw() {
    const { g, w, h } = view;
    sky(g, w, h, ground, tick * .15);
    box(g, INK, wall - 1, ground - 18, 13, 18);
    bricks(g, wall, ground - 17, 11, 17);
    box(g, INK, pole - 2, ground - 62, 3, 62);
    box(g, INK, pole - 3, ground - 65, 5, 4);
    wavingFlag(g, flag, pole + 1, Math.round(ground - 22 - raised * 36), tick);
    soil(g, w, h, ground, 0);
    hero(g, Math.round(player.x), Math.round(ground - player.height - 22), player.x < stop ? Math.floor(player.x / 6) % 2 + 1 : 0, player.height > 0);
    bits.draw(g);
  }

  measure();
  onSize(canvas, () => { measure(); draw(); });
  run(canvas, step, draw);
}
