// Topo com gravidade: as peças caem, empilham e podem ser arrastadas. Usa o Matter.js (js/vendor).
const STEP = 1000 / 60;

export function gravity(stage) {
  const M = window.Matter;
  if (!M || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { Engine, Bodies, Body, Composite, Constraint, Sleeping } = M;
  const pieces = [...stage.querySelectorAll('.piece')];
  let engine, items = [], grip = null, width = 0, height = 0, visible = false, frame = 0, last = 0, debt = 0;

  function build() {
    release();
    stage.classList.add('physics');
    width = stage.clientWidth;
    height = stage.clientHeight;
    engine = Engine.create({ enableSleeping: true });
    const wall = (x, y, w, h) => Bodies.rectangle(x, y, w, h, { isStatic: true, friction: .6 });
    const T = 400, tall = height * 6;
    Composite.add(engine.world, [
      wall(width / 2, height + T / 2, width + T * 2, T),
      wall(-T / 2, height - tall / 2, T, tall),
      wall(width + T / 2, height - tall / 2, T, tall)
    ]);
    // Cada peça nasce acima da tela, sobre o ponto dado em data-x (0 = esquerda, 1 = direita).
    let above = 0;
    items = pieces.map(el => {
      const w = el.offsetWidth, h = el.offsetHeight;
      above += h + 80;
      const x = Math.max(w / 2 + 4, Math.min(width - w / 2 - 4, width * Number(el.dataset.x)));
      const body = Bodies.rectangle(x, -above, w, h, { restitution: .35, friction: .5, frictionAir: .012, density: .001 });
      Body.setAngle(body, Number(el.dataset.tilt) || 0);
      Composite.add(engine.world, body);
      return { el, body, w, h };
    });
    paint();
    wake();
  }

  function paint() {
    for (const { el, body, w, h } of items)
      el.style.transform = `translate(${body.position.x - w / 2}px,${body.position.y - h / 2}px) rotate(${body.angle}rad)`;
  }

  function tick(now) {
    frame = 0;
    debt = Math.min(debt + now - last, 100);
    last = now;
    while (debt >= STEP) { Engine.update(engine, STEP); debt -= STEP; }
    paint();
    // Para de gastar bateria quando tudo assentou ou o topo saiu da tela.
    if (visible && (grip || items.some(i => !i.body.isSleeping))) frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (frame || !visible) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  const point = e => {
    const box = stage.getBoundingClientRect();
    return { x: Math.max(0, Math.min(width, e.clientX - box.left)), y: Math.max(0, Math.min(height, e.clientY - box.top)) };
  };
  function release() {
    if (!grip) return;
    Composite.remove(engine.world, grip.link);
    grip = null;
  }
  stage.addEventListener('pointerdown', e => {
    const item = items.find(i => i.el === e.target.closest('.piece'));
    if (!item || grip || e.button) return;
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
