// Topo com gravidade: as peças e os confetes caem, empilham e podem ser arrastados. Usa o Matter.js (js/vendor).
const STEP = 1000 / 60;
// Confetes podem se sobrepor em até 25% do diâmetro: o corpo de cada um é um círculo com 75% do tamanho.
// Por isso eles têm paredes próprias, mais para dentro, e aparecem inteiros nas bordas da tela.
const SOLID = .75;
// Confete é leve: cai com menos da metade da gravidade, freado pelo ar e balançando um pouco para os lados.
const LIGHT = .5, SWAY = .00006;
const PIECE = { body: 1, wall: 2, ceiling: 4 }, CONFETTI = { body: 32, wall: 8, ceiling: 16 };

export function gravity(stage) {
  const M = window.Matter;
  if (!M) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { Engine, Bodies, Body, Composite, Constraint, Sleeping } = M;
  const pieces = [...stage.querySelectorAll('.piece')];
  let engine, walls = [], items = [], grip = null, width = 0, height = 0, top = 0, visible = false, frame = 0, last = 0, debt = 0;

  // Chão, paredes e teto do tamanho atual do topo.
  function fence() {
    Composite.remove(engine.world, walls);
    const T = 400, tall = height * 6;
    const box = (kind, inset) => {
      const wall = (x, y, w, h, category = kind.wall) => Bodies.rectangle(x, y, w, h, { isStatic: true, friction: .6, collisionFilter: { category } });
      return [
        wall(width / 2, height - inset + T / 2, width + T * 2, T),
        wall(inset - T / 2, height - tall / 2, T, tall),
        wall(width - inset + T / 2, height - tall / 2, T, tall),
        wall(width / 2, top + inset - T / 2, width + T * 2, T, kind.ceiling)
      ];
    };
    const dot = pieces.find(el => el.matches('.confetti'));
    walls = [...box(PIECE, 0), ...(dot ? box(CONFETTI, dot.offsetWidth / 2 * (1 - SOLID)) : [])];
    Composite.add(engine.world, walls);
  }

  // A tela mudou de tamanho: as peças ficam onde estão, só acompanham o chão, as paredes e a nova escala.
  // Uma mudança grande é feita aos poucos, para as peças se empurrarem em vez de se atravessarem.
  function resize() {
    release();
    const from = { width, height }, to = { width: stage.clientWidth, height: stage.clientHeight };
    const sizes = items.map(i => ({ from: i.w, to: i.el.offsetWidth }));
    const parts = Math.max(1, Math.ceil(Math.max(Math.abs(to.width - from.width), Math.abs(to.height - from.height)) / 12));
    top = parseFloat(getComputedStyle(stage).paddingTop);
    for (let n = 1; n <= parts; n++) {
      const mix = (a, b) => a + (b - a) * n / parts, before = { width, height };
      width = mix(from.width, to.width);
      height = mix(from.height, to.height);
      items.forEach((item, k) => {
        const { body } = item, scale = mix(sizes[k].from, sizes[k].to) / item.w;
        Body.scale(body, scale, scale);
        Body.setPosition(body, { x: body.position.x * width / before.width, y: height - (before.height - body.position.y) * scale });
        item.w *= scale;
        item.h *= scale;
        item.inset *= scale;
        Sleeping.set(body, false);
      });
      fence();
      step();
    }
    untangle();
    items.forEach(item => { item.w = item.el.offsetWidth; item.h = item.el.offsetHeight; });
    if (still) for (let i = 0; i < 600; i++) step();
    paint();
    wake();
  }

  // Quando a tela fica estreita demais para tudo caber lado a lado, quem ficou espremido sobe para cima dos outros e assenta.
  function untangle() {
    const lift = (body, line) => {
      Body.translate(body, { x: 0, y: line - body.bounds.max.y - 1 });
      Body.setVelocity(body, { x: 0, y: 0 });
    };
    const depth = (a, b) => M.Collision.collides(a, b)?.depth || 0;
    const names = items.filter(i => !i.round).map(i => i.body), dots = items.filter(i => i.round);
    names.forEach((body, k) => {
      for (const other of names.slice(0, k)) if (depth(body, other) > 6) lift(body, other.bounds.min.y);
    });
    dots.forEach(({ body, w }, k) => {
      if (!(body.collisionFilter.mask & PIECE.body)) return;
      const stuck = names.some(n => depth(body, n) > w * .2) || dots.slice(0, k).some(d => depth(body, d.body) > w * .12);
      if (stuck) lift(body, Math.min(...items.filter(i => i.body !== body && i.body.bounds.max.x > body.bounds.min.x && i.body.bounds.min.x < body.bounds.max.x).map(i => i.body.bounds.min.y), height));
    });
  }

  function build() {
    release();
    stage.classList.add('physics');
    width = stage.clientWidth;
    height = stage.clientHeight;
    top = parseFloat(getComputedStyle(stage).paddingTop); // onde o menu acaba
    engine = Engine.create({ enableSleeping: true, positionIterations: 10, velocityIterations: 8 });
    fence();
    // Cada peça nasce acima da tela, sobre o ponto dado em data-x (0 = esquerda, 1 = direita).
    // Os confetes começam logo acima da tela, junto com o nome, que passa por eles e cai reto no chão (ver limit).
    let above = 0, cloud = 0;
    items = pieces.map(el => {
      const w = el.offsetWidth, h = el.offsetHeight;
      const round = el.matches('.confetti'), kind = round ? CONFETTI : PIECE;
      if (round) cloud += h * .6; else above += h + 80;
      const y = round ? -cloud : -above;
      const x = Math.max(w / 2 + 4, Math.min(width - w / 2 - 4, width * Number(el.dataset.x)));
      const options = { ...(round ? { restitution: .1, friction: .3, frictionAir: .02, density: .0003, sleepThreshold: 20 } : { restitution: .35, friction: .5, frictionAir: .012, density: .001 }), collisionFilter: { category: kind.body, mask: kind.wall | CONFETTI.body | (round ? 0 : PIECE.body) } };
      const body = round ? Bodies.circle(x, y, w / 2 * SOLID + .6, options) : Bodies.rectangle(x, y, w, h, options);
      // Em tela estreita o nome cai reto, senão "Alice" pode parar de pé.
      Body.setAngle(body, width > 640 ? Number(el.dataset.tilt) || 0 : 0);
      Composite.add(engine.world, body);
      return { el, body, w, h, round, phase: Math.random() * 6.28, x: body.position.x, y: body.position.y, angle: body.angle, ceiling: kind.ceiling, inset: round ? w / 2 * (1 - SOLID) : 0 };
    });
    // Com "reduzir movimento" ligado no aparelho, tudo já aparece assentado.
    if (still) for (let i = 0; i < 1500; i++) step();
    paint();
    wake();
  }

  // A simulação anda em passos fixos e a tela não: desenha o ponto entre o passo anterior (x, y, angle) e o atual,
  // para o movimento sair liso em qualquer monitor.
  function paint(part = 1) {
    const mix = (from, to) => from + (to - from) * part;
    for (const { el, body, w, h, x, y, angle } of items)
      el.style.transform = `translate(${mix(x, body.position.x) - w / 2}px,${mix(y, body.position.y) - h / 2}px) rotate(${mix(angle, body.angle)}rad)`;
  }

  function step() {
    for (const item of items) {
      const { body, round } = item;
      Object.assign(item, { x: body.position.x, y: body.position.y, angle: body.angle });
      if (!round || body.isSleeping) continue;
      // Mexe na posição anterior (é dela que o Matter tira a velocidade): uma força manteria o confete sempre acordado.
      body.positionPrev.y += engine.gravity.scale * (1 - LIGHT) * STEP * STEP;
      if (body.velocity.y > 1.5) body.positionPrev.x -= SWAY * Math.sin(engine.timing.timestamp / 350 + item.phase) * STEP * STEP;
    }
    Engine.update(engine, STEP);
    limit();
  }

  // As peças nascem acima da tela, então o teto só passa a valer para cada uma depois que ela entra.
  function limit() {
    const names = items.filter(i => !i.round), landed = names.every(i => i.body.speed < .5 && i.body.bounds.min.y > top);
    for (const { body, round } of items) {
      // O confete só passa a bater no nome e na foto depois que eles passaram por ele.
      if (round && !(body.collisionFilter.mask & PIECE.body) && (landed || names.every(i => i.body.bounds.min.y > body.bounds.max.y)))
        body.collisionFilter.mask |= PIECE.body;
    }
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
      // Rede de segurança: nada fica preso fora da tela.
      const { min, max } = body.bounds, x = Math.max(inset - min.x, 0) || Math.min(width - inset - max.x, 0), y = Math.min(height - inset - max.y, 0);
      if (Math.abs(x) > 8 || y < -8) Body.translate(body, { x, y });
    }
  }

  function tick(now) {
    frame = 0;
    debt = Math.min(debt + now - last, 100);
    last = now;
    while (debt >= STEP) { step(); debt -= STEP; }
    paint(debt / STEP);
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
  new ResizeObserver(() => {
    // Ao esconder a home (dentro de um case) a largura vira 0: não é uma mudança de tela.
    if (!stage.clientWidth || (stage.clientWidth === width && stage.clientHeight === height)) return;
    if (engine) resize(); else build();
  }).observe(stage);
}
