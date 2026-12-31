import { gravity } from './hero.js?v=7';
import { playerHTML, startPlayers } from './player.js?v=5';

const app = document.getElementById('app');
const header = document.getElementById('header');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let data, homeView, homeScroll = 0, current = null, pendingSection = null, filter = '';

const esc = (s = '') => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const src = p => esc(/^[a-z]+:/i.test(p) ? p : `/${String(p).replace(/^\//, '')}`);
const path = slug => slug ? `/projeto/${slug}/` : '/';
const isVideo = p => /\.(mp4|webm|mov|m4v|ogv)$/i.test(p);
const safeUrl = u => /^(https?:|mailto:)/i.test(u || '') ? esc(u) : '';
const color = c => CSS.supports('color', c) ? c : '#9e9e9e';

// Os JSON são editados à mão ou pelo painel: todo campo é opcional e pode vir com o tipo errado.
const text = v => typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
const list = v => Array.isArray(v) ? v.filter(Boolean) : [];

// Link do YouTube / Vimeo -> endereço do player
function embed(url) {
  const yt = url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?v=|shorts\/|embed\/))([\w-]{11})/);
  if (yt) return { youtube: yt[1], url: `https://www.youtube-nocookie.com/embed/${yt[1]}`, loop: `autoplay=1&mute=1&loop=1&playlist=${yt[1]}&controls=0&playsinline=1` };
  const vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)(?:\/(\w+))?/);
  const hash = vm && (vm[2] || url.match(/[?&]h=(\w+)/)?.[1]);
  return vm && { url: `https://player.vimeo.com/video/${vm[1]}`, loop: `${hash ? `h=${hash}&` : ''}autoplay=1&muted=1&loop=1&controls=0&dnt=1`, base: hash ? `h=${hash}` : '' };
}

// Miolo de uma mídia. Vídeo com "som" ganha botões; sem "som", roda mudo em loop.
function inside(url, alt, sound, eager) {
  if (!url) return '';
  const player = embed(url), loop = !sound && !reduced.matches, lazy = eager ? 'eager' : 'lazy';
  if (player) {
    const query = loop ? player.loop : player.base || '';
    return `<iframe${loop ? ' class="loop" tabindex="-1"' : ''} src="${esc(player.url + (query && `?${query}`))}" title="${esc(alt || 'Vídeo')}" loading="${lazy}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
  }
  if (isVideo(url)) return `<video src="${src(url)}" ${loop ? 'autoplay muted loop' : 'controls controlslist="nodownload" preload="metadata"'} disablepictureinpicture playsinline aria-label="${esc(alt)}"></video>`;
  return `<img src="${src(url)}" alt="${esc(alt)}" loading="${lazy}" decoding="async">`;
}

// Tons da cor do projeto, para os espaços vazios de um case não virarem um bloco só.
const TONES = [null, ['#fff', 60], ['#000', 82], ['#fff', 35], ['#fff', 80]];
const tone = (base, i) => {
  const mix = TONES[i % TONES.length];
  return mix ? `color-mix(in srgb,${base} ${mix[1]}%,${mix[0]})` : base;
};

function normalize(raw) {
  const seen = new Set();
  return list(raw?.projetos).filter(p => typeof p === 'object' && p.visivel !== false).map((p, i) => {
    const title = text(p.titulo) || `Projeto ${i + 1}`;
    const base = (text(p.slug) || title).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'projeto';
    let slug = base, n = 2;
    while (seen.has(slug)) slug = `${base}-${n++}`;
    seen.add(slug);
    return {
      title, slug, client: text(p.cliente), year: text(p.ano), category: text(p.categoria),
      text: text(p.texto), awards: text(p.reconhecimentos),
      cover: text(p.capa), color: color(text(p.cor)),
      blocks: list(p.blocos).filter(b => typeof b === 'object'),
      credits: list(p.ficha).map(c => ({ role: text(c.funcao), names: text(c.nomes) })).filter(c => c.role || c.names)
    };
  });
}

const button = (label, attrs, tag = 'a') => `<li><${tag} class="btn" ${attrs}>${esc(label)}</${tag}></li>`;

function renderHeader(project) {
  header.classList.toggle('case-bar', !!project);
  header.innerHTML = `<div class="id">
      ${project ? '' : `<p class="place">${esc(text(data.site.cidade))} <time></time></p>`}
      <a class="name" href="/" data-section="topo">${esc(text(data.site.nome))}</a>
    </div>
    <nav aria-label="Menu"><ul>
      ${button('Galeria', 'href="/#galeria" data-section="galeria"')}
      ${button('Sobre', 'href="/#sobre" data-section="sobre"')}
    </ul></nav>`;
  tickClock();
}

const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
function tickClock() {
  const time = header.querySelector('time');
  if (time) time.textContent = clock.format(new Date());
}

const surface = (url, fill) => url ? '' : `background:${esc(fill)}`;

function card(p, i) {
  return `<a class="card" href="${path(p.slug)}" data-slug="${esc(p.slug)}" data-category="${esc(p.category)}">
    <div class="meta"><h3>${esc(p.title)}</h3><p class="grey">${esc(p.client)}</p></div>
    <div class="media" style="${surface(p.cover, p.color)}">${inside(p.cover, '', false, i < 3)}</div>
    <div class="meta grey"><p>${esc(p.year)}</p><p>${esc(p.category)}</p></div></a>`;
}

// Confetes do topo: cada cor aparece três vezes, espalhada pela largura da tela.
const CONFETTI = ['#71db99', '#fd4a4a', '#ff23be', '#ffc12d', '#5bbec5', '#94e1f8', '#fe6623', '#fbf96c'];
const confetti = () => Array.from({ length: CONFETTI.length * 3 }, (_, i) =>
  `<span class="piece confetti" data-x="${((i * .382 + (i >> 3) * .21 + Math.random() * .1) % 1).toFixed(3)}" style="background:${CONFETTI[i % CONFETTI.length]}" aria-hidden="true"></span>`).join('');

function home() {
  const { site, sobre } = data;
  const [first, ...rest] = site.nome.split(' ');
  const word = (w, x, tilt = 0) => w && `<span class="piece${/[gjpqyç]/.test(w) ? ' tail' : ''}" data-x="${x}" data-tilt="${tilt}">${esc(w)}</span> `;
  const categories = [...new Set(data.projects.map(p => p.category).filter(Boolean))];
  const foto = text(site.foto), retrato = text(sobre.retrato);
  return `
  <section class="hero">
    <h1>${word(first, .2, -.05)}${word(rest.join(' '), .55)}</h1>
    <div class="piece photo media" data-x=".87" style="${surface(foto, color(text(site.foto_cor)))}">${inside(foto, `Foto de ${site.nome}`, false, true)}</div>
    ${confetti()}
  </section>
  <section class="gallery" id="galeria" aria-label="Galeria">
    <div class="bar filters" role="group" aria-label="Filtrar projetos"><ul>
      ${button('Todos', 'type="button" data-filter="" aria-pressed="true"', 'button')}
      ${categories.map(c => button(c, `type="button" data-filter="${esc(c)}" aria-pressed="false"`, 'button')).join('')}
    </ul></div>
    <div class="cards">${data.projects.map(card).join('')}</div>
  </section>
  <section class="about" id="sobre" aria-label="Sobre">
    <p class="pre">${esc(sobre.texto)}</p>
    <div class="media portrait" style="${surface(retrato, color(text(sobre.retrato_cor)))}">${inside(retrato, `Retrato de ${site.nome}`)}</div>
    <footer class="contacts"><ul>
      ${button(site.email, `href="mailto:${esc(site.email)}"`)}
      ${list(sobre.links).filter(l => safeUrl(l.url)).map(l => button(text(l.nome), `href="${safeUrl(l.url)}" target="_blank" rel="noopener"`)).join('')}
    </ul></footer>
  </section>`;
}

const ARROW = '<svg class="arrow" viewBox="0 0 14 14" aria-hidden="true"><path d="M.6 7h12.8M8.4 2l5 5-5 5"/></svg>';
const SIZES = ['metade', 'terco', 'quarto', 'dois-tercos'];
function casePage(p) {
  let slot = 0;
  const blocks = p.blocks.map(b => {
    if (b.tipo === 'texto') return text(b.texto) && `<p class="text pre">${esc(text(b.texto))}</p>`;
    const url = text(b.url), alt = text(b.descricao) || p.title, i = slot++;
    const player = url && embed(url), natural = b.proporcao === 'auto' && url && !player;
    const [w, h] = text(b.proporcao).split(':').map(Number);
    const size = SIZES.includes(b.largura) ? b.largura : '';
    if (b.som === true && (player ? player.youtube : isVideo(url)))
      return playerHTML(size, player ? `data-youtube="${player.youtube}"` : `data-file="${src(url)}"`, `${w || 16}/${h || 9}`, esc(alt));
    const fill = text(b.cor) ? color(text(b.cor)) : tone(p.color, i);
    const style = `${natural ? '' : `aspect-ratio:${w || 16}/${h || 9};`}${surface(url, fill)}`;
    return `<div class="media ${size}${natural ? ' natural' : ''}" style="${style}">${inside(url, alt, b.som === true, i === 0)}</div>`;
  }).join('');
  const all = data.projects, at = all.indexOf(p), n = all.length;
  const prev = all[(at - 1 + n) % n], next = all[(at + 1) % n];
  return `<article class="case">
    <header><p>${[p.client, p.year].filter(Boolean).map(esc).join(' / ')}</p><h1>${esc(p.title)}</h1>
      ${p.text || p.awards ? `<div class="intro">${p.text ? `<p class="pre">${esc(p.text)}</p>` : ''}${p.awards ? `<p class="pre grey">${esc(p.awards)}</p>` : ''}</div>` : ''}</header>
    <div class="blocks">${blocks}</div>
    ${p.credits.length ? `<dl class="credits">${p.credits.map(c => `<div><dt class="grey">${esc(c.role)}</dt><dd class="pre">${esc(c.names)}</dd></div>`).join('')}</dl>` : ''}
    ${n > 1 ? `<nav class="bar pager" aria-label="Projetos">
      <a class="btn prev" href="${path(prev.slug)}" aria-label="Anterior: ${esc(prev.title)}">${ARROW}${esc(prev.title)}</a>
      <a class="btn next" href="${path(next.slug)}" aria-label="Próximo: ${esc(next.title)}">${esc(next.title)}${ARROW}</a></nav>` : ''}
  </article>`;
}

function setFilter(value) {
  filter = value;
  homeView.querySelectorAll('[data-filter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.filter === value));
  homeView.querySelectorAll('.card').forEach(c => c.hidden = !!value && c.dataset.category !== value);
  // A lista encurta: volta ao começo dela para não deixar a pessoa no meio do "Sobre".
  const top = document.getElementById('galeria').getBoundingClientRect().top;
  if (top < 0) goTo('galeria', false);
}

function goTo(id, smooth = true) {
  const behavior = smooth && !reduced.matches ? 'smooth' : 'instant';
  if (id === 'topo') scrollTo({ top: 0, behavior });
  else document.getElementById(id).scrollIntoView({ behavior });
}

// Depois do topo, o relógio dá lugar ao nome.
function spy() {
  if (current !== '') return;
  const top = id => document.getElementById(id).getBoundingClientRect().top;
  const edge = innerHeight * .4;
  header.classList.toggle('scrolled', top('galeria') < edge);
  const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const at = end || top('sobre') < edge ? 'sobre' : top('galeria') < edge ? 'galeria' : '';
  header.querySelectorAll('nav [data-section]').forEach(a => a.dataset.section === at ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
}

// Os mesmos títulos que o _layouts/site.html dá a cada página.
function title(project) {
  const nome = text(data.site.nome), cargo = text(data.site.descricao);
  if (project) return `${[project.title, project.client].filter(Boolean).join(', ')} | ${nome}`;
  return cargo && cargo.length <= 60 ? `${nome} | ${cargo}` : nome;
}

let caseView;
function navigate(url) {
  if (url !== location.pathname) history.pushState(null, '', url);
  route();
}
function route() {
  // Links antigos, com #/projeto/..., continuam valendo: viram o endereço novo.
  const old = location.hash.match(/^#\/(?:projeto\/([^/]+))?/);
  const slug = old ? old[1] : location.pathname.match(/^\/projeto\/([^/]+)/)?.[1];
  const project = slug && data.projects.find(p => p.slug === slug);
  const url = path(project?.slug);
  if (old || location.pathname !== url) history.replaceState(null, '', url);
  const from = current;
  if (from === '') homeScroll = scrollY;
  current = project ? project.slug : '';

  // A capa clicada vira a primeira mídia do case (e volta).
  const name = el => el && (el.style.viewTransitionName = 'hero');
  const cover = s => homeView?.querySelector(`.card[data-slug="${CSS.escape(s)}"] .media`);
  if (from === '' && current) name(cover(current));

  const update = () => {
    if (from === '' && current) cover(current).style.viewTransitionName = '';
    renderHeader(project);
    if (!project && !homeView) {
      homeView = app.appendChild(document.createElement('div'));
      homeView.innerHTML = home();
      gravity(homeView.querySelector('.hero'));
    }
    if (homeView) homeView.hidden = !!project;
    caseView?.remove();
    caseView = null;
    if (project) {
      caseView = app.appendChild(document.createElement('div'));
      caseView.innerHTML = casePage(project);
      startPlayers(caseView);
      name(caseView.querySelector('.media'));
      scrollTo({ top: 0, behavior: 'instant' });
    } else {
      if (pendingSection) goTo(pendingSection, false);
      else scrollTo({ top: homeScroll, behavior: 'instant' });
      if (from) name(cover(from));
      spy();
    }
    pendingSection = null;
    document.title = title(project);
    document.querySelector('link[rel=canonical]')?.setAttribute('href', `https://alicebeyruth.com${url}`);
    if (from !== null) app.focus({ preventScroll: true });
  };
  const clean = () => app.querySelectorAll('[style*="view-transition-name"]').forEach(el => el.style.viewTransitionName = '');
  if (from !== null && document.startViewTransition && !reduced.matches) document.startViewTransition(update).finished.finally(clean);
  else { update(); clean(); }
}

document.addEventListener('click', e => {
  // Sem os dados, ou para abrir em outra aba, o link funciona como um link comum.
  if (!data || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = e.target.closest('a[href^="/"]:not([data-section])');
  if (link) { e.preventDefault(); navigate(link.getAttribute('href')); }
  const section = e.target.closest('[data-section]');
  if (section) {
    e.preventDefault();
    if (current === '') goTo(section.dataset.section);
    else { pendingSection = section.dataset.section; navigate('/'); }
  }
  const pick = e.target.closest('[data-filter]');
  if (pick) setFilter(pick.dataset.filter === filter ? '' : pick.dataset.filter);
});
// Sem menu de "salvar imagem" nem arrastar para a mesa. Print e código-fonte continuam possíveis.
['contextmenu', 'dragstart'].forEach(type => document.addEventListener(type, e => {
  if (e.target.closest?.('.media,.player,.piece')) e.preventDefault();
}));
addEventListener('keydown', e => {
  if (!current || document.fullscreenElement || e.altKey || e.metaKey || e.ctrlKey || e.target.matches('video,input,textarea')) return;
  const sel = { ArrowLeft: '.prev', ArrowRight: '.next' }[e.key];
  if (sel) app.querySelector(sel)?.click();
  if (e.key === 'Escape') navigate('/');
});
let ticking = false;
addEventListener('scroll', () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => { ticking = false; spy(); });
}, { passive: true });

// Cursor: só com mouse ou trackpad.
if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const dot = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'dot' }));
  dot.setAttribute('aria-hidden', 'true');
  const show = on => { dot.classList.toggle('on', on); document.documentElement.classList.toggle('has-dot', on); };
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return show(false);
    dot.style.translate = `${e.clientX}px ${e.clientY}px`;
    // Dentro de um player de vídeo a página não enxerga o mouse: volta o cursor normal.
    show(!e.target.closest?.('iframe'));
  });
  addEventListener('pointerdown', () => dot.classList.add('down'));
  ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => dot.classList.remove('down')));
  document.documentElement.addEventListener('pointerleave', () => show(false));
  addEventListener('blur', () => show(false));
}

history.scrollRestoration = 'manual';
// Na prévia do painel (/admin), o conteúdo ainda não publicado vem da janela do painel.
const draft = location.search === '?previa' && parent !== window && parent.previa;
const load = async file => draft ? draft[file] : fetch(`/${file}`, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.json(); });
Promise.all([load('content/site.json'), load('projetos.json')]).then(([content, raw]) => {
  data = { site: content.site, sobre: content.sobre, projects: normalize(raw) };
  app.innerHTML = '';
  pendingSection = location.hash.match(/^#(galeria|sobre)$/)?.[1] || null;
  route();
  addEventListener('popstate', route);
  setInterval(tickClock, 1000);
}).catch(err => {
  console.error(err);
  // Mostra a página como ela veio do servidor, com os textos e as fotos.
  document.documentElement.classList.remove('js');
});
