// Topo com gravidade: as peças e os confetes caem, empilham e podem ser arrastados. Usa o Matter.js (js/vendor).
const STEP = 1000 / 60;
// Confetes podem se sobrepor em até 25% do diâmetro: o corpo de cada um é um círculo com 75% do tamanho.
// Por isso eles têm paredes próprias, mais para dentro, e aparecem inteiros nas bordas da tela.
const SOLID = .75;
const PIECE = { wall: 2, ceiling: 4 }, CONFETTI = { wall: 8, ceiling: 16 };

export function gravity(stage) {
  const M = window.Matter;
  if (!M) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { Engine, Bodies, Body, Composite, Constraint, Sleeping } = M;
  const pieces = [...stage.querySelectorAll('.piece')];
  let engine, items = [], grip = null, width = 0, height = 0, top = 0, visible = false, frame = 0, last = 0, debt = 0;

  function build() {
    release();
    stage.classList.add('physics');
    width = stage.clientWidth;
    height = stage.clientHeight;
    top = parseFloat(getComputedStyle(stage).paddingTop); // onde o menu acaba
    engine = Engine.create({ enableSleeping: true, positionIterations: 14, velocityIterations: 8 });
    const T = 400, tall = height * 6;
    const box = (kind, inset) => {
      const wall = (x, y, w, h, category = kind.wall) => Bodies.rectangle(x, y, w, h, { isStatic: true, friction: .6, collisionFilter: { category } });
      Composite.add(engine.world, [
        wall(width / 2, height - inset + T / 2, width + T * 2, T),
        wall(inset - T / 2, height - tall / 2, T, tall),
        wall(width - inset + T / 2, height - tall / 2, T, tall),
        wall(width / 2, top + inset - T / 2, width + T * 2, T, kind.ceiling)
      ]);
    };
    const dot = pieces.find(el => el.matches('.confetti'));
    box(PIECE, 0);
    if (dot) box(CONFETTI, dot.offsetWidth / 2 * (1 - SOLID));
    // Cada peça nasce acima da tela, sobre o ponto dado em data-x (0 = esquerda, 1 = direita).
    // Os confetes vêm depois, para o nome cair reto no chão.
    let above = 0;
    items = pieces.map(el => {
      const w = el.offsetWidth, h = el.offsetHeight;
      const round = el.matches('.confetti'), kind = round ? CONFETTI : PIECE;
      above += h + (round ? 12 : 80);
      const x = Math.max(w / 2 + 4, Math.min(width - w / 2 - 4, width * Number(el.dataset.x)));
      const options = { restitution: .35, friction: .5, frictionAir: .012, density: .001, collisionFilter: { category: 1, mask: 1 | kind.wall } };
      const body = round ? Bodies.circle(x, -above, w / 2 * SOLID + .6, options) : Bodies.rectangle(x, -above, w, h, options);
      // Em tela estreita o nome cai reto, senão "Alice" pode parar de pé.
      Body.setAngle(body, width > 640 ? Number(el.dataset.tilt) || 0 : 0);
      Composite.add(engine.world, body);
      return { el, body, w, h, ceiling: kind.ceiling, inset: round ? w / 2 * (1 - SOLID) : 0 };
    });
    // Com "reduzir movimento" ligado no aparelho, tudo já aparece assentado.
    if (still) for (let i = 0; i < 900; i++) { Engine.update(engine, STEP); limit(); }
    paint();
    wake();
  }

  function paint() {
    for (const { el, body, w, h } of items)
      el.style.transform = `translate(${body.position.x - w / 2}px,${body.position.y - h / 2}px) rotate(${body.angle}rad)`;
  }

  // As peças nascem acima da tela, então o teto só passa a valer para cada uma depois que ela entra.
  function limit() {
    for (const { body, ceiling, inset } of items) {
      const line = top + inset;
      if (!(body.collisionFilter.mask & ceiling)) { if (body.bounds.min.y > line) body.collisionFilter.mask |= ceiling; }
      // Puxada com força contra o teto, a peça para na linha do menu em vez de entrar por baixo dele.
      else if (body.bounds.min.y < line) {
        Body.translate(body, { x: 0, y: line - body.bounds.min.y });
        Body.setVelocity(body, { x: body.velocity.x, y: Math.max(0, body.velocity.y) });
      }
      // Arremesso muito forte não atravessa as paredes.
      if (body.speed > 60) Body.setSpeed(body, 60);
    }
  }

  function tick(now) {
    frame = 0;
    debt = Math.min(debt + now - last, 100);
    last = now;
    while (debt >= STEP) { Engine.update(engine, STEP); limit(); debt -= STEP; }
    paint();
    // Para de gastar bateria quando tudo assentou ou o topo saiu da tela.
    if (visible && (grip || items.some(i => !i.body.isSleeping))) frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (frame || !visible || still) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  const point = e => {
    const box = stage.getBoundingClientRect();
    return { x: Math.max(0, Math.min(width, e.clientX - box.left)), y: Math.max(top, Math.min(height, e.clientY - box.top)) };
  };
  function release() {
    if (!grip) return;
    Composite.remove(engine.world, grip.link);
    grip = null;
  }
  stage.addEventListener('pointerdown', e => {
    const item = items.find(i => i.el === e.target.closest('.piece'));
    if (!item || grip || e.button || still) return;
    e.preventDefault();
    item.el.setPointerCapture(e.pointerId);
    items.forEach(i => Sleeping.set(i.body, false));
    const at = point(e), { body } = item;
    const link = Constraint.create({
      pointA: at, bodyB: body, pointB: { x: at.x - body.position.x, y: at.y - body.position.y },
      length: 0, stiffness: .12, damping: .1
    });
    grip = { link, id: e.pointerId, body };
    Composite.add(engine.world, link);
    wake();
  });
  stage.addEventListener('pointermove', e => {
    if (grip?.id !== e.pointerId) return;
    grip.link.pointA = point(e);
    Sleeping.set(grip.body, false);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type =>
    stage.addEventListener(type, e => { if (grip?.id === e.pointerId) release(); }));

  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(stage);
  let timer;
  new ResizeObserver(() => {
    // Ao esconder a home (dentro de um case) a largura vira 0: não é uma mudança de tela.
    if (!stage.clientWidth || (stage.clientWidth === width && stage.clientHeight === height)) return;
    clearTimeout(timer);
    timer = setTimeout(build, width ? 200 : 0);
  }).observe(stage);
}
