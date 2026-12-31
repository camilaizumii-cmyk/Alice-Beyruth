// Painel do site: lê e grava o projetos.json, o content/site.json e as mídias direto no GitHub.
// Nada vai para o site até clicar em Publicar, que junta tudo em um commit só.
const REPO = 'camilaizumii-cmyk/Alice-Beyruth', BRANCH = 'main';
const FILES = { projetos: 'projetos.json', site: 'content/site.json' };
// Cada projeto visível tem um arquivo nesta pasta: é ele que cria a página /projeto/endereço/ e a põe no mapa do site
const PAGES = '_projetos/';
const KEY = 'painel-alice-chave';
const NEW_TOKEN = 'https://github.com/settings/personal-access-tokens/new?name=Painel%20do%20site&contents=write&expires_in=366';

const FIX_KEY = `<a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener">Abra a chave no GitHub</a>, clique em <b>Edit</b>, marque o repositório <b>Alice-Beyruth</b> e deixe <b>Contents</b> em <b>Read and write</b>. Depois de salvar lá, tente de novo aqui.`;

const COLORS = ['#71db99', '#fd4a4a', '#ff23be', '#ffc12d', '#5bbec5', '#94e1f8', '#fe6623', '#fbf96c'];
const CATEGORIES = ['Agência', 'Fotografia', 'Outros'];
const WIDTHS = [['inteira', 'Linha inteira', '100%'], ['dois-tercos', 'Dois terços', '66%'], ['metade', 'Metade', '50%'], ['terco', 'Um terço', '33%'], ['quarto', 'Um quarto', '25%']];
const SHAPES = [['auto', 'Original'], ['16:9', '16:9'], ['3:2', '3:2'], ['1:1', 'Quadrado'], ['4:5', '4:5'], ['2:3', '2:3'], ['9:16', '9:16'], ['25:18', 'Caderno aberto'], ['25:36', 'Página de caderno']];
const MB = 1024 * 1024, LIMIT = 1024 * MB;  // o GitHub Pages aceita sites de até 1 GB

const $ = s => document.querySelector(s);
const app = $('#app'), header = $('#header'), tray = $('#tray'), toast = $('#toast'), dialog = $('#dialog'), picker = $('#picker');
const esc = (s = '') => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const list = v => Array.isArray(v) ? v : [];
const slugify = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const isVideo = p => /\.(mp4|webm|mov|m4v|ogv)$/i.test(p);
const isLink = p => /^https?:/i.test(p || '');
const youtube = u => (u || '').match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/))([\w-]{11})/)?.[1];
const color = c => CSS.supports('color', c || '') ? c : '#9e9e9e';
const json = v => JSON.stringify(v, null, 2) + '\n';

let token = localStorage.getItem(KEY) || '';
let data = null;            // o que está sendo editado
let base = null;            // o que está publicado (texto dos dois arquivos)
let head = '';              // commit em que a edição começou
let paths = new Map();      // arquivos que já existem no repositório: caminho -> tamanho
const uploads = new Map();  // mídias novas: caminho -> { blob, url, keep, sha }. keep = enviada pela tela Mídias, vai mesmo sem uso
const removed = new Set();  // mídias do repositório que saem na próxima publicação
const chosen = new Set();   // mídias marcadas na tela Mídias
let more = false, selected = -1, filter = '', undo = null, state = '', busy = false, toastTimer = 0, watch = 0;

/* ---------- GitHub ---------- */
class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
async function api(path, { body, raw, method = body ? 'POST' : 'GET' } = {}) {
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
      method, cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${token}`, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' }
    });
  } catch { throw new ApiError(0, 'Sem conexão com o GitHub. Confira a internet e tente de novo.'); }
  if (r.ok) return raw ? r.text() : r.json();
  if (r.status === 401) throw new ApiError(401, 'A chave não funciona mais: ela venceu ou foi apagada. Crie outra para continuar.');
  if (r.status === 429 || r.headers.has('retry-after') || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) throw new ApiError(429, 'O GitHub pediu uma pausa. Espere alguns minutos e tente de novo.');
  if (r.status === 403 || r.status === 404) throw new ApiError(403, 'A chave não tem permissão para publicar neste site.');
  throw new ApiError(r.status, `O GitHub não aceitou o pedido (erro ${r.status}). Tente de novo em alguns minutos.`);
}
// O repositório é público, então qualquer chave consegue ler. Só um envio mostra se ela também grava:
// este cria um texto solto, sempre o mesmo, que não entra no site.
const checkWrite = () => api('/git/blobs', { body: { content: 'painel', encoding: 'utf-8' } });
const sizes = tree => new Map(tree.tree.filter(t => t.type === 'blob').map(t => [t.path, t.size || 0]));
const getHead = async () => (await api(`/git/ref/heads/${BRANCH}`)).object.sha;
const getFiles = async sha => Object.fromEntries(await Promise.all(Object.entries(FILES).map(async ([k, f]) => [k, await api(`/contents/${f}?ref=${sha}`, { raw: true })])));

async function load() {
  const sha = await getHead();
  const [files, tree] = await Promise.all([getFiles(sha), api(`/git/trees/${sha}?recursive=1`)]);
  let next;
  try { next = { projetos: JSON.parse(files.projetos), site: JSON.parse(files.site) }; }
  catch { throw new ApiError(0, 'O arquivo de projetos está com um erro de digitação no GitHub. Ele precisa ser corrigido lá antes de abrir o painel.'); }
  next.projetos.projetos = list(next.projetos.projetos);
  for (const k of ['site', 'sobre']) next.site[k] ||= {};
  data = next; base = files; head = sha; state = ''; undo = null;
  removed.clear(); chosen.clear();
  for (const path of uploads.keys()) if (!paths.has(path)) uploads.delete(path);
  paths = sizes(tree);
}

const media = text => new Set(text.match(/assets\/uploads\/[^"\\]+/g) || []);
const text = () => ({ projetos: json(data.projetos), site: json(data.site) });
// Compara o conteúdo, não a formatação do arquivo
const waiting = () => [...uploads].filter(([path, u]) => u.keep && !paths.has(path)).length;
const dirty = () => !!data && (removed.size > 0 || waiting() > 0 || Object.entries(text()).some(([k, t]) => t !== json(JSON.parse(base[k]))));

function changes() {
  const before = JSON.parse(base.projetos).projetos || [], after = data.projetos.projetos;
  const old = new Map(before.map(p => [p.slug, p])), now = new Set(after.map(p => p.slug));
  // Só o endereço mudou: é o mesmo projeto
  const renamed = new Map();
  for (const p of after) if (!old.has(p.slug)) { const was = before.find(b => !now.has(b.slug) && b.titulo === p.titulo && ![...renamed.values()].includes(b)); if (was) renamed.set(p, was); }
  const gone = new Set([...renamed.values()]);
  const name = p => p.titulo || 'Sem título', out = [];
  for (const p of after) {
    const was = old.get(p.slug) || renamed.get(p);
    if (!was) out.push(['Novo', name(p)]);
    else if (JSON.stringify(was) !== JSON.stringify(p)) out.push([p.visivel === false && was.visivel !== false ? 'Escondido' : 'Alterado', name(p)]);
  }
  for (const p of before) if (!now.has(p.slug) && !gone.has(p)) out.push(['Apagado', name(p)]);
  const order = (a, keep) => a.map(p => p.slug).filter(s => keep.has(s)).join();
  if (order(before, now) !== order(after, new Set(old.keys()))) out.push(['Alterado', 'Ordem da galeria']);
  if (json(JSON.parse(base.site)) !== json(data.site)) out.push(['Alterado', 'Sobre e contato']);
  if (waiting()) out.push(['Enviar', count(waiting())]);
  if (removed.size) out.push(['Apagar', count(removed.size)]);
  return out;
}
const count = n => `${n} ${n === 1 ? 'mídia' : 'mídias'}`;

const base64 = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.split(',')[1]);
  r.onerror = () => no(new Error('Não consegui ler uma das mídias.'));
  r.readAsDataURL(blob);
});

async function publish(force) {
  if (busy) return;
  // Ninguém fica sem endereço nem com endereço repetido
  const seen = new Set();
  for (const p of data.projetos.projetos) {
    const root = slugify(p.slug) || slugify(p.titulo) || 'projeto';
    let slug = root, n = 2;
    while (seen.has(slug)) slug = `${root}-${n++}`;
    seen.add(slug);
    if (p.slug !== slug) p.slug = slug;
  }
  const next = text(), summary = changes();
  busy = true; setState('Publicando…');
  try {
    const now = await getHead();
    let remote = base;
    if (now !== head) {
      remote = await getFiles(now);
      if (!force && Object.keys(FILES).some(k => remote[k] !== base[k])) { busy = false; setState(''); return conflict(); }
    }
    const used = media(next.projetos + next.site), tree = [];
    for (const [k, path] of Object.entries(FILES)) if (next[k] !== remote[k]) tree.push({ path, mode: '100644', type: 'blob', content: next[k] });
    const fresh = [...uploads].filter(([path, u]) => (used.has(path) || u.keep) && !paths.has(path));
    let n = 0;
    for (const [path, item] of fresh) {
      setState(`Enviando mídia ${++n} de ${fresh.length}…`);
      // Guarda o que já foi: se a publicação parar no meio, a próxima continua daqui
      item.sha ||= (await api('/git/blobs', { body: { content: await base64(item.blob), encoding: 'base64' } })).sha;
      tree.push({ path, mode: '100644', type: 'blob', sha: item.sha });
    }
    const current = sizes(await api(`/git/trees/${now}?recursive=1`));
    // Só sai do repositório o que foi apagado na tela Mídias (continua no histórico do GitHub)
    for (const path of removed) if (!used.has(path) && current.has(path)) { tree.push({ path, mode: '100644', type: 'blob', sha: null }); current.delete(path); }
    const pages = new Set(data.projetos.projetos.filter(p => p.visivel !== false).map(p => `${PAGES}${p.slug}.md`));
    for (const path of pages) if (!current.has(path)) { tree.push({ path, mode: '100644', type: 'blob', content: '---\n---\n' }); current.set(path, 8); }
    for (const path of [...current.keys()]) if (path.startsWith(PAGES) && !pages.has(path)) { tree.push({ path, mode: '100644', type: 'blob', sha: null }); current.delete(path); }
    setState('Publicando…');
    const made = await api('/git/trees', { body: { base_tree: now, tree } });
    const message = `Painel: ${summary.map(([what, name]) => `${what.toLowerCase()} ${name}`).join(', ') || 'atualiza o conteúdo'}`;
    const commit = await api('/git/commits', { body: { message: message.length > 200 ? `${message.slice(0, 199)}…` : message, tree: made.sha, parents: [now] } });
    await api(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: commit.sha } });
    fresh.forEach(([path, { blob }]) => current.set(path, blob.size));
    head = commit.sha; base = next; paths = current; undo = null;
    removed.forEach(path => uploads.delete(path)); removed.clear(); chosen.clear();
    hideToast();
    busy = false;
    if (view().name === 'midias') render();
    setState('Publicado. Chega ao site em 1 ou 2 minutos');
    waitLive(next);
  } catch (e) {
    busy = false; setState('');
    if (e.status === 401) { logout(e.message); return; }
    if (e.status === 403) return ask({ title: 'Não foi publicado', body: `<p>${esc(e.message)} ${FIX_KEY}</p><p class="hint">Suas alterações continuam aqui no painel. Não feche esta aba.</p>`, actions: [['other-key', 'Usar outra chave'], ['publish-now', 'Tentar de novo', true]] });
    ask({ title: 'Não foi publicado', body: `<p>${esc(e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.')}</p><p class="hint">Suas alterações continuam aqui no painel.</p>`, actions: [['close', 'Entendi', true]] });
  }
}

// Confere no próprio site quando a publicação chegou
function waitLive(files) {
  clearInterval(watch);
  let tries = 0;
  watch = setInterval(async () => {
    if (++tries > 40) return clearInterval(watch);
    try {
      const live = await Promise.all(Object.values(FILES).map(f => fetch(`../${f}?${Date.now()}`, { cache: 'no-store' }).then(r => r.text())));
      if (live[0] !== files.projetos || live[1] !== files.site) return;
      clearInterval(watch);
      if (!busy && !dirty()) setState('Já está no ar');
    } catch { /* tenta de novo na próxima volta */ }
  }, 10000);
}

/* ---------- Mídias ---------- */
async function shrink(file) {
  if (file.type === 'image/webp' && file.size <= 500 * 1024) return file;
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error(`Não consegui abrir "${file.name}". Exporte a foto em JPG ou PNG e tente de novo.`); }
  let scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height)), out;
  const canvas = document.createElement('canvas');
  for (let round = 0; round < 4; round++, scale *= .8) {
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [.88, .76]) {
      const make = type => new Promise(ok => canvas.toBlob(ok, type, quality));
      out = await make('image/webp');
      // O Safari não grava webp: vai em jpg
      if (out?.type !== 'image/webp') out = await make('image/jpeg');
      if (out && out.size <= 500 * 1024) return out;
    }
  }
  return out;
}

async function addFile(file, folder) {
  let blob = file;
  if (/^video\/(mp4|webm)$/.test(file.type)) {
    if (file.size > 20 * MB) throw new Error(`"${file.name}" é pesado demais (${Math.round(file.size / MB)} MB, o máximo é 20). Suba no YouTube e cole o link.`);
  } else if (file.type === 'image/gif') {
    if (file.size > 5 * MB) throw new Error(`O GIF "${file.name}" é pesado demais. Exporte como vídeo MP4, que fica bem menor.`);
  } else if (file.type.startsWith('image/') && file.type !== 'image/svg+xml') blob = await shrink(file);
  else throw new Error(`O site não mostra arquivos como "${file.name}". Use JPG, PNG, WebP, GIF ou MP4.`);
  if (usage().total + blob.size > LIMIT) throw new Error(`"${file.name}" não cabe: o site chegou perto de 1 GB. Veja em Mídias o que ocupa mais espaço.`);
  const ext = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm' }[blob.type];
  const root = `assets/uploads/${folder}/${slugify(file.name.replace(/\.[^.]+$/, '')) || 'midia'}`;
  let path = `${root}.${ext}`, n = 2;
  while (paths.has(path) || uploads.has(path)) path = `${root}-${n++}.${ext}`;
  uploads.set(path, { blob, url: URL.createObjectURL(blob) });
  return path;
}

// folder pode ser um nome fixo ou uma função que escolhe a pasta de cada arquivo
async function addFiles(files, folder) {
  files = files.filter(f => !/^(\.|Thumbs\.db$|desktop\.ini$)/i.test(f.name));
  const done = [], errors = [];
  busy = true;
  for (const [i, f] of [...files].entries()) {
    setState(`Preparando ${i + 1} de ${files.length}…`);
    try { done.push(await addFile(f, typeof folder === 'function' ? folder(f) : folder)); } catch (e) { errors.push(e.message); }
  }
  busy = false; setState('');
  if (errors.length) ask({ title: 'Algumas mídias ficaram de fora', body: errors.slice(0, 5).map(e => `<p>${esc(e)}</p>`).join('') + (errors.length > 5 ? `<p>E mais ${errors.length - 5}.</p>` : ''), actions: [['close', 'Entendi', true]] });
  return done;
}

function pick(use, { multiple = false, video = true, dir = false } = {}) {
  picker.webkitdirectory = dir;
  picker.accept = dir ? '' : `image/*${video ? ',video/mp4,video/webm' : ''}`;
  picker.multiple = multiple; picker.value = '';
  picker.onchange = () => picker.files.length && use([...picker.files]);
  picker.click();
}

// Arquivos soltos na página: entra nas pastas e guarda de onde cada um veio
const origin = new WeakMap();
async function dropped(transfer) {
  const entries = [...transfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean), out = [];
  if (!entries.length) return [...transfer.files];
  const walk = async (entry, dir) => {
    if (entry.isFile) { const f = await new Promise((ok, no) => entry.file(ok, no)); origin.set(f, dir + f.name); return void out.push(f); }
    const reader = entry.createReader();
    // O navegador entrega a pasta em partes, até vir uma vazia
    for (;;) {
      const part = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!part.length) break;
      for (const e of part) await walk(e, `${dir}${entry.name}/`);
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}
const place = f => origin.get(f) || f.webkitRelativePath || f.name;
const inOrder = files => files.sort((a, b) => place(a).localeCompare(place(b), 'pt-BR', { numeric: true }));
async function addToLibrary(files, folder) {
  const done = await addFiles(inOrder(files), f => [folder, ...place(f).split('/').slice(0, -1).map(d => slugify(d) || 'pasta')].filter(Boolean).join('/') || 'geral');
  done.forEach(path => { uploads.get(path).keep = true; });
  render();
}

const url = p => { const path = String(p).replace(/^\//, ''); return uploads.get(path)?.url || (isLink(path) ? path : `../${path}`); };
function thumb(p, alt = '') {
  if (!p) return '';
  const yt = youtube(p);
  if (yt) return `<img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="${esc(alt)}" draggable="false"><span class="badge">YouTube</span>`;
  if (isLink(p)) return `<span class="badge">${/vimeo/.test(p) ? 'Vimeo' : 'Link'}</span>`;
  return isVideo(p) ? `<video src="${esc(url(p))}" autoplay muted loop playsinline aria-label="${esc(alt)}"></video>` : `<img src="${esc(url(p))}" alt="${esc(alt)}" loading="lazy" draggable="false">`;
}

/* ---------- Telas ---------- */
const btn = (act, label, attrs = '', cls = '') => `<button type="button" class="btn ${cls}" data-act="${act}" ${attrs}>${label}</button>`;
const options = (name, value, all) => all.map(([v, label, width]) => btn('set', (width ? `<i class="size" style="--w:${width}"></i>` : '') + esc(label), `data-name="${name}" data-value="${esc(v)}" aria-pressed="${v === value}"`)).join('');
const group = (label, body) => `<div class="group" role="group" aria-label="${label}"><span>${label}</span><div class="options">${body}</div></div>`;
const field = (path, label, value, { area, cls = '', hint = '', ...attrs } = {}) => {
  const all = `data-path="${path}" class="${cls}" ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}`;
  return `<label class="field"><span>${label}</span>${area ? `<textarea rows="1" ${all}>${esc(value)}</textarea>` : `<input ${all} value="${esc(value)}">`}${hint ? `<small>${hint}</small>` : ''}</label>`;
};
const swatches = (path, value) => `<div class="group"><span>Cor de fundo</span><small class="hint">Aparece onde ainda falta foto.</small><div class="swatches">${COLORS.map(c => `<button type="button" data-act="color" data-name="${path}" data-value="${c}" style="background:${c}" aria-label="Cor ${c}" aria-pressed="${c === value}"></button>`).join('')}<input type="color" data-color="${path}" value="${/^#[\da-f]{6}$/i.test(value || '') ? value : '#9e9e9e'}" aria-label="Outra cor" title="Outra cor"></div></div>`;

const view = () => {
  if (!data) return { name: 'login' };
  const i = location.hash.match(/^#\/projeto\/(\d+)$/)?.[1];
  if (i && data.projetos.projetos[i]) return { name: 'projeto', i: +i, p: data.projetos.projetos[i] };
  const folder = location.hash.match(/^#\/midias\/(.+)$/)?.[1];
  if (folder) return { name: 'midias', folder };
  return { name: { '#/sobre': 'sobre', '#/midias': 'midias' }[location.hash] || 'projetos' };
};

function setState(message) { state = message; renderHeader(); }
function renderHeader() {
  const v = view(), changed = dirty();
  if (v.name === 'login') return void (header.innerHTML = '<p><b>Painel do site</b></p>', header.dataset.html = '');
  const message = busy ? state : changed ? 'Alterações não publicadas' : state || 'Tudo publicado';
  const html = `<nav aria-label="Painel">
      <a class="btn plain" href="#/" ${/^projeto/.test(v.name) ? 'aria-current="true"' : ''}>Projetos</a>
      <a class="btn plain" href="#/sobre" ${v.name === 'sobre' ? 'aria-current="true"' : ''}>Sobre e contato</a>
      <a class="btn plain" href="#/midias" ${v.name === 'midias' ? 'aria-current="true"' : ''}>Mídias</a>
    </nav>
    <p class="state ${changed && !busy ? 'changed' : ''}" role="status">${esc(message)}</p>
    ${changed && !busy ? btn('discard', 'Descartar', '', 'plain') : ''}
    <button type="button" class="solid go" data-act="publish" ${changed && !busy ? '' : 'disabled'}>Publicar</button>`;
  if (header.dataset.html !== html) { header.innerHTML = html; header.dataset.html = html; }
}

function projectsPage() {
  const all = data.projetos.projetos;
  const cats = [...new Set(all.map(p => p.categoria).filter(Boolean))];
  if (filter && !cats.includes(filter)) filter = '';
  const card = (p, i) => `<a class="card ${p.visivel === false ? 'off' : ''}" href="#/projeto/${i}" draggable="true" data-drag="${i}">
    <div class="media" style="${p.capa ? '' : `background:${esc(color(p.cor))}`}">${thumb(p.capa)}${p.capa ? '' : '<span class="badge">Sem capa</span>'}</div>
    <div><h3>${esc(p.titulo || 'Sem título')}</h3><p>${esc([p.cliente, p.ano].filter(Boolean).join(', '))}</p>${p.visivel === false ? '<span class="tag">Escondido do site</span>' : ''}</div></a>`;
  return `<div class="page"><div class="page-head"><div class="options" role="group" aria-label="Mostrar">${[['', 'Todos'], ...cats.map(c => [c, c])].map(([v, l]) => btn('filter', esc(l), `data-value="${esc(v)}" aria-pressed="${v === filter}"`)).join('')}</div>
      <button type="button" class="solid" data-act="new">Novo projeto</button></div>
    <p class="hint">${all.length ? 'Clique em um projeto para editar. Arraste para mudar a ordem em que aparecem no site.' : 'Nenhum projeto ainda. Comece em Novo projeto.'}</p>
    <div class="cards" data-list="projetos">${all.map((p, i) => !filter || p.categoria === filter ? card(p, i) : '').join('')}</div>
    <div class="row foot"><a class="btn" href="../" target="_blank">Abrir o site</a>${btn('logout', 'Sair do painel', '', 'plain')}</div></div>`;
}

function block(p, b, i) {
  const on = i === selected ? 'on' : '', size = b.largura && b.largura !== 'inteira' ? b.largura : '';
  if (b.tipo === 'texto') return `<div class="text ${on}" data-drag="${i}" data-block="${i}">${field(`blocos.${i}.texto`, 'Texto entre as mídias', b.texto, { area: true })}</div>`;
  const natural = b.proporcao === 'auto' && b.url && !isLink(b.url);
  const [w, h] = String(b.proporcao || '').split(':').map(Number);
  const what = !b.url ? 'Espaço sem mídia' : isLink(b.url) || isVideo(b.url) ? 'Vídeo' : 'Foto';
  return `<div class="media ${size} ${natural ? 'natural' : ''} ${on}" draggable="true" data-drag="${i}" data-block="${i}" role="button" tabindex="0" aria-pressed="${!!on}" aria-label="${what} ${i + 1}"
    style="${natural ? '' : `aspect-ratio:${w || 16}/${h || 9};`}${b.url && !(isLink(b.url) && !youtube(b.url)) ? '' : `background:${esc(color(b.cor || p.cor))}`}">${b.url ? thumb(b.url, b.descricao) : '<span class="badge">Sem mídia</span>'}</div>`;
}

function projectPage({ p, i }) {
  const n = data.projetos.projetos.length, cats = [...new Set([...CATEGORIES, p.categoria].filter(Boolean))], some = list(p.blocos).length;
  return `<div class="crumbs"><a class="btn plain" href="#/">← Projetos</a><h1 data-mirror="titulo">${esc(p.titulo || 'Sem título')}</h1>${btn('preview', 'Ver como fica')}</div>
  <div class="editor">
    <div class="work">
      <section class="panel"><h2>Informações</h2>
        ${field('titulo', 'Título', p.titulo, { placeholder: 'Nome do projeto' })}
        <div class="two">${field('cliente', 'Cliente ou câmera', p.cliente, { placeholder: 'Burger King, Olympus Trip 35…' })}${field('ano', 'Ano ou data', p.ano, { placeholder: '2025, JUL 26…' })}</div>
        ${group('Categoria', options('categoria', p.categoria, cats.map(c => [c, c])))}
        ${field('texto', 'Texto', p.texto, { area: true, placeholder: 'Conte sobre o projeto (opcional)' })}
        ${field('reconhecimentos', 'Prêmios', p.reconhecimentos, { area: true, placeholder: 'Aparecem em cinza, abaixo do texto (opcional)' })}
      </section>
      <section class="panel"><h2>Fotos e vídeos</h2>
        ${some ? '<p class="hint">Clique em uma foto para mudar o tamanho, trocar ou tirar. Arraste para mudar a ordem.</p>' : ''}
        <div class="blocks" data-list="blocos" ${some ? '' : 'hidden'}>${list(p.blocos).map((b, k) => block(p, b, k)).join('')}</div>
        <div class="drop">
          <p>Arraste arquivos para cá ou escolha o que adicionar</p>
          <div class="row"><button type="button" class="solid" data-act="add-files">Fotos ou vídeos</button>${btn('from-media', 'Das Mídias')}${btn('add-link', 'Link do YouTube')}${btn('add-text', 'Texto')}</div>
        </div>
      </section>
      <section class="panel"><h2>Ficha técnica</h2>
        ${list(p.ficha).map((c, k) => `<div class="credit">${field(`ficha.${k}.funcao`, 'Função', c.funcao, { placeholder: 'Direção' })}${field(`ficha.${k}.nomes`, 'Nomes', c.nomes, { area: true })}<div class="row">${btn('move-person', '↑', `data-i="${k}" aria-label="Subir" title="Subir" ${k ? '' : 'disabled'}`)}${btn('delete-person', 'Tirar', `data-i="${k}"`)}</div></div>`).join('')}
        <div class="row">${btn('add-person', 'Adicionar função')}</div>
      </section>
    </div>
    <aside class="side">
      <section class="panel"><h2>Capa</h2>
        <div class="media cover" data-cover style="${p.capa ? '' : `background:${esc(color(p.cor))}`}">${thumb(p.capa)}${p.capa ? '' : '<span class="badge">Sem capa</span>'}</div>
        <div class="row">${btn('cover', p.capa ? 'Trocar capa' : 'Escolher capa')}${p.capa ? btn('no-cover', 'Tirar', '', 'plain') : ''}</div></section>
      <section class="panel">
        <label class="check"><input type="checkbox" data-visible ${p.visivel === false ? '' : 'checked'}> Aparece no site</label>
        <div class="group"><span>Posição na galeria: ${i + 1} de ${n}</span><div class="options">${btn('move-project', '← Antes', `data-by="-1" ${i ? '' : 'disabled'}`)}${btn('move-project', 'Depois →', `data-by="1" ${i < n - 1 ? '' : 'disabled'}`)}</div></div></section>
      <details class="panel" ${more ? 'open' : ''}><summary>Mais opções</summary>
        ${swatches('cor', p.cor)}
        ${field('slug', 'Endereço da página', p.slug, { hint: 'É o final do link. Se já divulgou, não mude.', spellcheck: 'false', autocapitalize: 'off' })}
        <div class="row">${btn('delete-project', 'Apagar projeto', '', 'danger')}</div></details>
    </aside></div>`;
}

function trayHTML(p) {
  const b = p.blocos?.[selected];
  if (!b) return '';
  const n = p.blocos.length, clip = b.url && (youtube(b.url) || isVideo(b.url));
  const actions = `<div class="row">
      ${btn('move-block', '← Antes', `data-by="-1" ${selected ? '' : 'disabled'}`)}${btn('move-block', 'Depois →', `data-by="1" ${selected < n - 1 ? '' : 'disabled'}`)}
      ${b.tipo === 'texto' ? '' : btn('swap', b.url ? 'Trocar arquivo' : 'Escolher arquivo') + (b.url && !isLink(b.url) && b.url !== p.capa ? btn('as-cover', 'Usar como capa') : '')}
      ${btn('delete-block', 'Tirar', '', 'danger')}</div>`;
  const top = `<header><p>${b.tipo === 'texto' ? 'Texto' : !b.url ? 'Sem mídia' : clip || isLink(b.url) ? 'Vídeo' : 'Foto'} ${selected + 1} de ${n}</p>${btn('deselect', 'Pronto', '', 'plain')}</header>`;
  if (b.tipo === 'texto') return `<section class="tray" aria-label="Texto escolhido">${top}${actions}</section>`;
  return `<section class="tray" aria-label="Mídia escolhida">${top}
    ${group('Largura', options('largura', b.largura || 'inteira', WIDTHS))}
    ${isLink(b.url) ? '' : group('Formato', options('proporcao', b.proporcao || '16:9', SHAPES))}
    ${clip ? group('Vídeo', options('som', String(b.som === true), [['false', 'Mudo, em repetição'], ['true', 'Com som']])) : ''}
    ${!b.url || isLink(b.url) ? field(`blocos.${selected}.url`, 'Link do YouTube ou Vimeo', b.url, { placeholder: 'https://', type: 'url', 'data-link': '' }) : field(`blocos.${selected}.descricao`, 'Descrição da imagem', b.descricao, { placeholder: 'Para quem não enxerga e para o Google' })}
    ${actions}</section>`;
}

function sitePage() {
  const { site, sobre } = data.site;
  const photo = (path, label, value, fill) => `<div class="photo-field"><div class="media" style="${value ? '' : `background:${esc(color(fill))}`}">${thumb(value)}</div>
    <div class="group"><span>${label}</span><div class="options">${btn('photo', value ? 'Trocar foto' : 'Escolher foto', `data-name="${path}"`)}</div></div></div>`;
  return `<div class="page"><div class="sheet">
    <div class="page-head" style="margin:0"><h1>Sobre e contato</h1>${btn('preview', 'Ver como fica')}</div>
    <section class="panel"><h2>Sobre</h2>
      ${field('sobre.texto', 'Texto', sobre.texto, { area: true })}
      ${photo('sobre.retrato', 'Foto do Sobre', sobre.retrato, sobre.retrato_cor)}</section>
    <section class="panel"><h2>Contato</h2>
      ${field('site.email', 'E-mail', site.email, { type: 'email' })}
      ${list(sobre.links).map((l, k) => `<div class="link-row">${field(`sobre.links.${k}.nome`, 'Nome', l.nome)}${field(`sobre.links.${k}.url`, 'Link', l.url, { type: 'url', placeholder: 'https://' })}${btn('delete-link', 'Tirar', `data-i="${k}"`)}</div>`).join('')}
      <div class="row">${btn('new-link', 'Adicionar link')}</div></section>
    <section class="panel"><h2>Topo do site</h2>
      <div class="two">${field('site.nome', 'Nome', site.nome)}${field('site.cidade', 'Cidade ao lado do relógio', site.cidade)}</div>
      ${photo('site.foto', 'Foto que cai junto com o nome', site.foto, site.foto_cor)}</section>
    <section class="panel"><h2>Google</h2>
      ${field('site.descricao', 'Frase que aparece na busca', site.descricao, { area: true })}</section></div></div>`;
}

// Tudo o que ocupa espaço: o que está no repositório, mais o que já foi escolhido e ainda não foi publicado
function usage() {
  const used = new Map(), add = (part, label, href) => media(JSON.stringify(part)).forEach(path => used.set(path, [...used.get(path) || [], { label, href }]));
  data.projetos.projetos.forEach((p, i) => add(p, p.titulo || 'Sem título', `#/projeto/${i}`));
  add(data.site, 'Sobre e contato', '#/sobre');
  const files = [];
  let code = 0;
  for (const [path, size] of paths) {
    if (!path.startsWith('assets/uploads/')) code += size;
    else if (!removed.has(path)) files.push({ path, size, uses: used.get(path) || [] });
  }
  for (const [path, { blob, keep }] of uploads) if ((used.has(path) || keep) && !paths.has(path)) files.push({ path, size: blob.size, uses: used.get(path) || [], fresh: true });
  files.sort((a, b) => b.size - a.size);
  return { files, code, total: code + files.reduce((n, f) => n + f.size, 0) };
}
const number = (n, digits = 1) => n.toLocaleString('pt-BR', { maximumFractionDigits: digits });
const weight = bytes => bytes < MB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : bytes < LIMIT ? `${number(bytes / MB)} MB` : `${number(bytes / LIMIT, 2)} GB`;

const folderOf = path => path.split('/').slice(2, -1).join('/') || 'geral';
let kind = '', target = null;
function mediaPage({ folder }) {
  const { files, code, total } = usage(), part = total / LIMIT * 100;
  const sum = a => weight(a.reduce((n, f) => n + f.size, 0)), loose = files.filter(f => !f.uses.length);
  const byName = (a, b) => a.path.localeCompare(b.path, 'pt-BR', { numeric: true });
  const image = f => isVideo(f.path) ? `<video src="${esc(url(f.path))}#t=0.1" preload="metadata" muted playsinline></video>` : thumb(f.path);
  const item = f => `<div class="card pick ${chosen.has(f.path) ? 'on' : ''}">
      <label class="media">${image(f)}${isVideo(f.path) ? '<span class="badge">Vídeo</span>' : ''}<input type="checkbox" class="tick" data-pick="${esc(f.path)}" aria-label="Selecionar ${esc(f.path.split('/').pop())}" ${chosen.has(f.path) ? 'checked' : ''}></label>
      <div><h3>${esc(f.path.split('/').pop())}</h3><p>${weight(f.size)}</p>
        ${f.uses.length ? `<p>Em ${f.uses.map(u => `<a class="to" href="${u.href}">${esc(u.label)}</a>`).join(', ')}</p>` : '<span class="tag light">Sem uso</span>'}${f.fresh ? '<span class="tag">Ainda não publicada</span>' : ''}</div></div>`;
  const grid = a => `<div class="cards small">${a.map(item).join('')}</div>`;
  const buttons = `<div class="row">${btn('up-files', 'Subir arquivos')}<button type="button" class="solid" data-act="up-folder">Subir pasta</button></div>`;
  const goal = target && data.projetos.projetos.includes(target) ? `<p class="hint">Marque as mídias que você quer adicionar a <b>${esc(target.titulo || 'Sem título')}</b>.</p>` : '';

  if (folder) {
    const inside = files.filter(f => folderOf(f.path) === folder).sort(byName);
    return `<div class="crumbs"><a class="btn plain" href="#/midias">← Pastas</a><h1>${esc(folder.replaceAll('/', ' / '))}</h1></div>
      <div class="page"><div class="page-head"><p>${count(inside.length)}, ${sum(inside)}</p>${buttons}</div>
      ${goal || '<p class="hint">Clique nas mídias para selecionar. Segure Shift para pegar várias em sequência.</p>'}
      ${inside.length ? grid(inside) : '<p>Esta pasta está vazia. Suba arquivos ou arraste para cá.</p>'}</div>`;
  }

  if (kind === 'soltas' && !loose.length) kind = '';
  const folders = new Map();
  for (const f of [...files].sort(byName)) { const d = folderOf(f.path); folders.set(d, [...folders.get(d) || [], f]); }
  const tile = ([name, a]) => `<div class="card folder">
      <a href="#/midias/${esc(name)}"><div class="media mosaic">${a.slice(0, 4).map(f => `<div class="media">${image(f)}</div>`).join('')}</div>
      <div><h3>${esc(name.replaceAll('/', ' / '))}</h3><p>${count(a.length)}, ${sum(a)}</p></div></a>
      <input type="checkbox" class="tick" data-folder="${esc(name)}" aria-label="Selecionar a pasta ${esc(name)}" ${a.every(f => chosen.has(f.path)) ? 'checked' : ''}></div>`;
  return `<div class="page">
    <section class="panel space ${part > 90 ? 'full' : ''}"><h1>${weight(total)} de 1 GB</h1>
      <div class="gauge" role="meter" aria-label="Espaço usado" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(part)}"><i style="width:${Math.max(part, .5).toFixed(2)}%"></i></div>
      <p class="hint">${number(part)}% usado, ainda cabem ${weight(Math.max(0, LIMIT - total))}. Vídeos do YouTube não ocupam espaço.</p></section>
    <div class="page-head"><div class="options" role="group" aria-label="Mostrar">${[['', `Pastas (${folders.size})`], ['todas', `Mais pesadas (${files.length})`], ...loose.length ? [['soltas', `Sem uso (${loose.length})`]] : []].map(([v, l]) => btn('kind', l, `data-value="${v}" aria-pressed="${v === kind}"`)).join('')}</div>${buttons}</div>
    ${goal || `<p class="hint">${kind === 'soltas' ? 'Estas mídias não aparecem em nenhum projeto.' : kind ? 'Clique nas mídias para selecionar.' : 'Clique em uma pasta para abrir. Você também pode arrastar pastas inteiras do computador para cá.'}</p>`}
    ${kind ? grid(kind === 'soltas' ? loose : files) : `<div class="cards">${[...folders].map(tile).join('')}</div>`}</div>`;
}

function mediaTray() {
  const picked = usage().files.filter(f => chosen.has(f.path));
  if (!picked.length) return '';
  const goal = target && data.projetos.projetos.includes(target);
  return `<section class="tray" aria-label="Mídias selecionadas"><header><p>${count(picked.length)}, ${weight(picked.reduce((n, f) => n + f.size, 0))}</p>${btn('unpick', 'Limpar seleção', '', 'plain')}</header>
    <div class="row">${goal ? `<button type="button" class="solid" data-act="use-in" data-i="${data.projetos.projetos.indexOf(target)}">Adicionar a ${esc(target.titulo || 'Sem título')}</button>` : btn('use', 'Usar em um projeto')}${app.querySelector('[data-pick]') ? btn('pick-all', 'Selecionar todas desta tela') : ''}${btn('delete-media', 'Apagar', '', 'danger')}</div></section>`;
}
// Atualiza as marcas sem redesenhar a página, para as fotos não piscarem
function syncPicks() {
  app.querySelectorAll('[data-pick]').forEach(t => { t.checked = chosen.has(t.dataset.pick); t.closest('.card').classList.toggle('on', t.checked); });
  const files = usage().files;
  app.querySelectorAll('[data-folder]').forEach(t => {
    const inside = files.filter(f => folderOf(f.path) === t.dataset.folder), n = inside.filter(f => chosen.has(f.path)).length;
    t.checked = n > 0 && n === inside.length; t.indeterminate = n > 0 && n < inside.length;
  });
  renderTray();
}
function deleteMedia() {
  const gone = new Set(chosen), hit = p => gone.has(String(p || '').replace(/^\//, ''));
  removing(`${count(gone.size)} ${gone.size === 1 ? 'apagada' : 'apagadas'}. Sai do site quando você publicar`, () => {
    for (const p of data.projetos.projetos) {
      if (hit(p.capa)) delete p.capa;
      if (list(p.blocos).some(b => hit(b.url))) p.blocos = p.blocos.filter(b => !hit(b.url));
    }
    const { site, sobre } = data.site;
    if (hit(site.foto)) site.foto = '';
    if (hit(sobre.retrato)) sobre.retrato = '';
    for (const path of gone) if (paths.has(path)) removed.add(path); else uploads.get(path).keep = false;
    chosen.clear();
  });
}

let loginError = '', keepKey = false;
const loginPage = () => `<div class="login"><h1>Entrar no painel</h1>
  <ol>
    <li><a href="${NEW_TOKEN}" target="_blank" rel="noopener">Crie uma chave no GitHub</a>, com a conta dona do site.</li>
    <li>Em <b>Repository access</b>, escolha <b>Only select repositories</b> e marque <b>Alice-Beyruth</b>. Em <b>Permissions</b>, <b>Contents</b> precisa estar em <b>Read and write</b>.</li>
    <li>Gere a chave, copie e cole aqui.</li>
  </ol>
  <form id="login">
    <label class="field"><span>Chave de acesso</span><input name="token" type="password" required autocomplete="current-password" spellcheck="false" placeholder="github_pat_…" value="${keepKey ? esc(token) : ''}"></label>
    ${loginError ? `<p class="error" role="alert">${esc(loginError)}${keepKey ? ` ${FIX_KEY}` : ''}</p>` : ''}
    <button class="solid">Entrar</button>
  </form>
  <p class="hint">A chave fica guardada só neste navegador, então você faz isso uma vez. Ela é uma senha: não mande para ninguém.</p></div>`;

function grow(root = document) {
  if (!CSS.supports('field-sizing', 'content')) root.querySelectorAll('textarea').forEach(t => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 1}px`; });
}
function renderTray() {
  const v = view();
  tray.innerHTML = v.name === 'projeto' ? trayHTML(v.p) : v.name === 'midias' ? mediaTray() : '';
  document.documentElement.style.setProperty('--tray', `${tray.firstElementChild?.offsetHeight || 0}px`);
}
let shown = '';
function render() {
  const v = view(), key = v.name + (v.i ?? v.folder ?? ''), y = scrollY, same = key === shown;
  if (!same) selected = -1;
  app.innerHTML = { login: loginPage, projetos: projectsPage, projeto: () => projectPage(v), sobre: sitePage, midias: () => mediaPage(v) }[v.name]();
  renderHeader(); renderTray(); if (v.name === 'midias') syncPicks(); grow();
  scrollTo({ top: same ? y : 0, behavior: 'instant' });
  shown = key;
  document.title = `${v.name === 'projeto' ? v.p.titulo || 'Sem título' : 'Painel'} — Alice Beyruth`;
}
function select(i, focus) {
  selected = i;
  app.querySelectorAll('[data-block]').forEach(el => {
    const on = +el.dataset.block === i;
    el.classList.toggle('on', on);
    if (el.hasAttribute('aria-pressed')) el.setAttribute('aria-pressed', on);
    if (on && focus) el.focus({ preventScroll: true });
  });
  renderTray();
  // A peça escolhida não pode ficar escondida atrás da bandeja
  const el = app.querySelector('.blocks>.on'), room = innerHeight - (tray.firstElementChild?.offsetHeight || 0);
  if (el) { const r = el.getBoundingClientRect(); if (r.bottom > room - 8) scrollBy({ top: Math.min(r.bottom - room + 16, r.top - parseInt(getComputedStyle(app).paddingTop) - 68), behavior: 'instant' }); }
}

/* ---------- Avisos e janelas ---------- */
function hideToast() { clearTimeout(toastTimer); toast.hidden = true; }
function say(message) {
  toast.innerHTML = `<span>${esc(message)}</span><button type="button" data-act="undo">Desfazer</button>`;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 10000);
}
const remember = () => { undo = { data: JSON.stringify(data), hash: location.hash, removed: [...removed], kept: [...uploads].filter(([, u]) => u.keep).map(([path]) => path), target: data.projetos.projetos.indexOf(target) }; };
function removing(message, change) { remember(); change(); render(); say(message); }

function ask({ title, body, actions, cls = '' }) {
  dialog.className = cls;
  dialog.innerHTML = `<h2>${title}</h2>${body}<div class="actions">${actions.map(([id, label, main, danger]) => `<button type="button" class="${main ? 'solid' : 'btn'} ${danger ? 'danger' : ''}" data-act="${id}">${label}</button>`).join('')}</div>`;
  if (!dialog.open) dialog.showModal();
}
const conflict = () => ask({ title: 'O site mudou enquanto você editava', body: '<p>Alguém publicou outra versão depois que você abriu o painel. Escolha qual fica.</p>', actions: [['reload', 'Usar a versão do site e perder a minha'], ['force', 'Publicar a minha', true]] });

function preview() {
  const v = view(), copy = JSON.parse(JSON.stringify(data));
  // Mídia nova ainda não está no site: a prévia usa a cópia do navegador. O final do endereço diz se é vídeo.
  const local = o => { for (const k in o) typeof o[k] === 'object' && o[k] ? local(o[k]) : typeof o[k] === 'string' && uploads.has(o[k]) && (o[k] = `${uploads.get(o[k]).url}#${o[k].split('/').pop()}`); };
  local(copy);
  let hash = '#/';
  if (v.name === 'projeto') {
    const p = copy.projetos.projetos[v.i];
    p.visivel = true;
    p.slug = 'previa-deste-projeto';
    hash = `#/projeto/${p.slug}`;
  }
  window.previa = { [FILES.projetos]: copy.projetos, [FILES.site]: copy.site };
  dialog.className = 'preview';
  dialog.innerHTML = `<div class="bar"><div class="row">${btn('size', 'Computador', 'data-value="" aria-pressed="true"')}${btn('size', 'Celular', 'data-value="phone" aria-pressed="false"')}</div><p class="hint">Ainda não publicado</p>${btn('close', 'Fechar')}</div><iframe src="../?previa${hash}" title="Prévia do site"></iframe>`;
  dialog.showModal();
}

function logout(message = '') {
  keepKey = false; token = ''; localStorage.removeItem(KEY); loginError = message;
  // Se a chave venceu no meio da edição, o conteúdo fica guardado e volta depois de entrar de novo.
  if (message && data) logout.kept = data;
  data = null; shown = '';
  render();
}
async function enter() {
  try {
    await checkWrite();
    if (logout.kept) { data = logout.kept; logout.kept = null; }
    else await load();
    localStorage.setItem(KEY, token);
    loginError = ''; keepKey = false;
  } catch (e) {
    loginError = e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.';
    // Sem permissão, a chave continua no campo: dá para consertar no GitHub e entrar com a mesma
    keepKey = e.status === 403;
    if (e.status === 401) { token = ''; localStorage.removeItem(KEY); }
  }
  render();
}

/* ---------- Edição ---------- */
const root = () => { const v = view(); return v.name === 'projeto' ? v.p : data.site; };
function put(path, value) {
  const keys = path.split('.'), last = keys.pop();
  const target = keys.reduce((o, k) => o[k] ??= {}, root());
  // No projetos.json, campo vazio não é gravado
  if (value === '' && view().name === 'projeto') delete target[last]; else target[last] = value;
}
const move = (a, from, to) => a.splice(to, 0, ...a.splice(from, 1));
const folder = p => slugify(p.slug) || slugify(p.titulo) || 'projeto';

const newBlock = (path, many) => ({ tipo: 'midia', url: path, largura: many ? 'metade' : 'inteira', proporcao: isVideo(path) ? '16:9' : many ? '3:2' : 'auto' });
async function addMedia(files) {
  const { p } = view();
  const done = await addFiles(inOrder(files), folder(p));
  if (!done.length) return;
  p.blocos ||= [];
  const start = p.blocos.length;
  done.forEach(path => p.blocos.push(newBlock(path, done.length > 1)));
  render(); select(start, true);
}
async function setCover(files) {
  const { p } = view(), [path] = await addFiles(files.slice(0, 1), folder(p));
  if (path) { p.capa = path; render(); }
}

// Desfazer só vale logo depois: qualquer outra mudança encerra a oferta, para não levar junto o que veio depois.
const NEUTRAL = ['undo', 'filter', 'kind', 'unpick', 'pick-all', 'use', 'preview', 'size', 'close', 'deselect', 'publish', 'discard', 'logout'];
const forget = () => { undo = null; hideToast(); };
const actions = {
  filter: el => { filter = el.dataset.value; render(); },
  new: () => {
    const taken = data.projetos.projetos;
    taken.unshift({ titulo: '', visivel: true, ...(filter ? { categoria: filter } : {}), cor: COLORS[taken.length % COLORS.length], blocos: [] });
    location.hash = '#/projeto/0';
  },
  set: el => {
    const { name, value } = el.dataset, { p } = view(), b = p.blocos?.[selected];
    if (name === 'categoria') p.categoria = value;
    else if (name === 'som') { if (value === 'true') b.som = true; else delete b.som; }
    else b[name] = value;
    const back = `[data-act=set][data-name="${name}"][data-value="${CSS.escape(value)}"]`;
    render(); $(back)?.focus({ preventScroll: true });
  },
  color: el => { put(el.dataset.name, el.dataset.value); render(); },
  cover: () => pick(setCover),
  'no-cover': () => removing('Capa tirada', () => delete view().p.capa),
  'as-cover': () => { const { p } = view(); p.capa = p.blocos[selected].url; render(); },
  'move-project': el => {
    const { i } = view(), to = i + +el.dataset.by;
    move(data.projetos.projetos, i, to);
    shown = `projeto${to}`;
    history.replaceState(null, '', `#/projeto/${to}`);
    render(); $(`[data-act=move-project][data-by="${el.dataset.by}"]`)?.focus({ preventScroll: true });
  },
  'delete-project': () => {
    const { p, i } = view();
    remember();
    data.projetos.projetos.splice(i, 1);
    location.hash = '#/';
    say(`"${p.titulo || 'Sem título'}" apagado`);
  },
  'add-files': () => pick(addMedia, { multiple: true }),
  'add-link': () => { const { p } = view(); (p.blocos ||= []).push({ tipo: 'midia', url: '', largura: 'inteira', proporcao: '16:9', som: true }); render(); select(p.blocos.length - 1); tray.querySelector('[data-link]').focus(); },
  'add-text': () => { const { p } = view(); (p.blocos ||= []).push({ tipo: 'texto', texto: '' }); render(); select(p.blocos.length - 1); app.querySelector('.blocks>.on textarea').focus(); },
  swap: () => pick(async files => {
    const { p } = view(), b = p.blocos[selected], [path] = await addFiles(files.slice(0, 1), folder(p));
    if (!path) return;
    if (isLink(b.url) || !b.url) delete b.som;
    b.url = path; render();
  }),
  'move-block': el => { const { p } = view(), to = selected + +el.dataset.by; move(p.blocos, selected, to); selected = to; render(); tray.querySelector(`[data-by="${el.dataset.by}"]`)?.focus({ preventScroll: true }); },
  'delete-block': () => { const { p } = view(), at = selected; removing(p.blocos[at].tipo === 'texto' ? 'Texto tirado' : 'Mídia tirada', () => { p.blocos.splice(at, 1); selected = -1; }); },
  deselect: () => select(-1),
  'add-person': () => { const { p } = view(); (p.ficha ||= []).push({}); render(); [...app.querySelectorAll('.credit input')].at(-1).focus(); },
  'move-person': el => { move(view().p.ficha, +el.dataset.i, el.dataset.i - 1); render(); },
  'delete-person': el => removing('Item da ficha tirado', () => { const { p } = view(); p.ficha.splice(+el.dataset.i, 1); if (!p.ficha.length) delete p.ficha; }),
  photo: el => pick(async files => { const [path] = await addFiles(files.slice(0, 1), el.dataset.name === 'site.foto' ? 'inicio' : 'sobre'); if (path) { put(el.dataset.name, path); render(); } }, { video: false }),
  'new-link': () => { (data.site.sobre.links ||= []).push({ nome: '', url: '' }); render(); app.querySelector('.link-row:nth-last-child(2) input').focus(); },
  'delete-link': el => removing('Link tirado', () => data.site.sobre.links.splice(+el.dataset.i, 1)),
  preview,
  size: el => { dialog.classList.toggle('phone', el.dataset.value === 'phone'); dialog.querySelectorAll('[data-act=size]').forEach(b => b.setAttribute('aria-pressed', b === el)); },
  undo: () => {
    if (!undo) return;
    data = JSON.parse(undo.data); selected = -1; hideToast();
    target = data.projetos.projetos[undo.target] || null;
    removed.clear(); undo.removed.forEach(path => removed.add(path));
    uploads.forEach((u, path) => { u.keep = undo.kept.includes(path); });
    const { hash } = undo; undo = null;
    if (location.hash !== hash) location.hash = hash; else render();
  },
  publish: () => ask({ title: 'Publicar no site?', body: `<ul>${changes().map(([what, name]) => `<li><span>${what}</span> ${esc(name)}</li>`).join('') || '<li>Ajustes no conteúdo</li>'}</ul>`, actions: [['close', 'Continuar editando'], ['publish-now', 'Publicar', true]] }),
  'publish-now': () => { dialog.close(); publish(); },
  'other-key': () => { dialog.close(); logout('Suas alterações estão guardadas nesta aba. Entre com outra chave para continuar.'); },
  'up-files': () => pick(files => addToLibrary(files, view().folder), { multiple: true }),
  'up-folder': () => pick(files => addToLibrary(files, view().folder), { multiple: true, dir: true }),
  'from-media': () => { target = view().p; chosen.clear(); location.hash = '#/midias'; },
  unpick: () => { chosen.clear(); syncPicks(); },
  'pick-all': () => { app.querySelectorAll('[data-pick]').forEach(t => chosen.add(t.dataset.pick)); syncPicks(); },
  use: () => ask({ title: 'Adicionar a qual projeto?', body: `<div class="choices">${data.projetos.projetos.map((p, i) => btn('use-in', esc(p.titulo || 'Sem título'), `data-i="${i}"`)).join('')}</div>`, actions: [['close', 'Cancelar']] }),
  'use-in': el => {
    const p = data.projetos.projetos[el.dataset.i], many = chosen.size > 1;
    dialog.close();
    const start = (p.blocos ||= []).length;
    for (const { path } of usage().files.filter(f => chosen.has(f.path)).sort((a, b) => a.path.localeCompare(b.path, 'pt-BR', { numeric: true }))) p.blocos.push(newBlock(path, many));
    target = null; chosen.clear();
    location.hash = `#/projeto/${el.dataset.i}`;
    setTimeout(() => select(start, true), 50);
  },
  'delete-media': () => {
    const uses = new Map();
    let n = 0;
    for (const f of usage().files) if (chosen.has(f.path) && f.uses.length) { n++; f.uses.forEach(u => uses.set(u.href, u.label)); }
    if (!n) return deleteMedia();
    ask({ title: `Apagar ${count(chosen.size)}?`, body: `<p>${n === 1 ? 'Uma delas está em uso e também sai' : `${n} estão em uso e também saem`} destas páginas:</p><ul>${[...uses.values()].map(l => `<li>${esc(l)}</li>`).join('')}</ul><p class="hint">O site só muda quando você publicar.</p>`, actions: [['close', 'Cancelar'], ['delete-media-now', 'Apagar', true]] });
  },
  'delete-media-now': () => { dialog.close(); deleteMedia(); },
  kind: el => { kind = el.dataset.value; render(); },
  force: () => { dialog.close(); publish(true); },
  discard: () => ask({ title: 'Descartar as alterações?', body: '<p>O painel volta ao que está publicado. Isso não dá para desfazer.</p>', actions: [['close', 'Continuar editando', true], ['reload', 'Descartar tudo', false, true]] }),
  reload: async () => { dialog.close(); hideToast(); try { await load(); render(); } catch (e) { ask({ title: 'Não deu para recarregar', body: `<p>${esc(e.message)}</p>`, actions: [['close', 'Entendi', true]] }); } },
  close: () => dialog.close(),
  logout: () => dirty() ? ask({ title: 'Sair sem publicar?', body: '<p>As alterações que você não publicou vão se perder.</p>', actions: [['close', 'Continuar editando', true], ['logout-now', 'Sair mesmo assim', false, true]] }) : logout(),
  'logout-now': () => { dialog.close(); logout(); }
};

document.addEventListener('click', e => {
  const act = e.target.closest('[data-act]');
  if (act) {
    if (busy) return;
    if (!NEUTRAL.includes(act.dataset.act)) forget();
    return void actions[act.dataset.act](act);
  }
  const el = e.target.closest('[data-block]');
  if (el && +el.dataset.block !== selected) select(+el.dataset.block);
});
dialog.addEventListener('close', () => { dialog.innerHTML = ''; });
document.addEventListener('focusin', e => {
  const el = e.target.closest('.blocks>.text');
  if (el) { if (+el.dataset.block !== selected) select(+el.dataset.block); }
  // Foi para outro campo da página: a bandeja da foto sai do caminho
  else if (selected >= 0 && e.target.dataset.path && app.contains(e.target)) select(-1);
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id !== 'login') return;
  token = e.target.token.value.trim();
  const b = e.target.querySelector('button');
  b.disabled = true; b.textContent = 'Entrando…';
  await enter();
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.path || t.dataset.color) forget();
  if (t.dataset.path) {
    const { path } = t.dataset, v = view();
    if (v.name === 'projeto' && path === 'titulo') {
      // O endereço acompanha o título até a primeira publicação
      const old = new Set((JSON.parse(base.projetos).projetos || []).map(p => p.slug));
      if (!old.has(v.p.slug) && (!v.p.slug || v.p.slug === slugify(v.p.titulo))) {
        const slug = slugify(t.value);
        if (slug) v.p.slug = slug; else delete v.p.slug;
        app.querySelector('[data-path=slug]').value = slug;
      }
    }
    put(path, t.dataset.path === 'titulo' ? t.value.replace(/\n/g, ' ') : t.value);
    app.querySelectorAll(`[data-mirror="${path}"]`).forEach(m => m.textContent = t.value || (path === 'titulo' ? 'Sem título' : ''));
    grow(t.parentNode);
    renderHeader();
  } else if (t.dataset.color) { put(t.dataset.color, t.value); renderHeader(); }
});
let shift = false, last = '';
document.addEventListener('pointerdown', e => { shift = e.shiftKey; });
document.addEventListener('keydown', e => { shift = e.shiftKey; }, true);
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.pick || t.dataset.folder) {
    let some = [t.dataset.pick];
    if (t.dataset.folder) some = usage().files.map(f => f.path).filter(path => folderOf(path) === t.dataset.folder);
    else if (shift) {
      const all = [...app.querySelectorAll('[data-pick]')].map(x => x.dataset.pick), a = all.indexOf(last), b = all.indexOf(t.dataset.pick);
      if (a >= 0) some = all.slice(Math.min(a, b), Math.max(a, b) + 1);
    }
    some.forEach(path => t.checked ? chosen.add(path) : chosen.delete(path));
    if (t.dataset.pick) last = t.dataset.pick;
    return syncPicks();
  }
  if ('visible' in t.dataset) { forget(); view().p.visivel = t.checked; render(); $('[data-visible]').focus({ preventScroll: true }); }
  else if (t.dataset.color) render();
  else if (t.dataset.path === 'slug') { put('slug', slugify(t.value) || slugify(view().p.titulo)); render(); }
  else if ('link' in t.dataset) setTimeout(() => { render(); if (selected >= 0) select(selected); });  // depois do clique que tirou o foco do campo
});
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (data && dirty() && !busy && !dialog.open) { document.activeElement?.blur(); actions.publish(); } }
  if (e.key === 'Enter' && e.target.dataset?.path === 'titulo') e.preventDefault();
  if (dialog.open) return;
  if (e.key === 'Escape' && selected >= 0) select(-1);
  if (e.key === 'Escape' && chosen.size) { chosen.clear(); syncPicks(); }
  if (e.target.matches?.('.media[data-block]') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(+e.target.dataset.block); tray.querySelector('.options button')?.focus(); }
});

/* ---------- Arrastar ---------- */
let dragging = null;
const clear = () => app.querySelectorAll('.before,.after,.dragging,.over').forEach(el => el.classList.remove('before', 'after', 'wide', 'dragging', 'over'));
const hasFiles = e => [...e.dataTransfer?.types || []].includes('Files');
document.addEventListener('dragstart', e => {
  const el = e.target.closest?.('[data-drag]');
  if (!el || busy) return;
  dragging = { from: +el.dataset.drag, list: el.parentNode.dataset.list };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', '');
  setTimeout(() => el.classList.add('dragging'));
});
document.addEventListener('dragover', e => {
  if (!dragging) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    (app.querySelector('.drop') || (view().name === 'midias' && app.querySelector('.page')))?.classList.toggle('over', !e.target.closest('[data-cover]'));
    return;
  }
  const el = e.target.closest('[data-drag]');
  if (!el || el.parentNode.dataset.list !== dragging.list) return;
  e.preventDefault();
  const r = el.getBoundingClientRect(), wide = r.width > el.parentNode.clientWidth * .6;
  const after = wide ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
  app.querySelectorAll('.before,.after').forEach(x => x.classList.remove('before', 'after', 'wide'));
  if (+el.dataset.drag !== dragging.from) el.classList.add(after ? 'after' : 'before', ...wide ? ['wide'] : []);
  dragging.to = +el.dataset.drag + (after ? 1 : 0);
});
document.addEventListener('drop', e => {
  if (dragging) {
    e.preventDefault();
    let { from, to, list: name } = dragging;
    if (to === undefined) return;
    if (to > from) to--;
    if (to === from) return;
    const { p } = view();
    remember();
    move(name === 'blocos' ? p.blocos : data.projetos.projetos, from, to);
    if (name === 'blocos') selected = -1;
    dragging = null;
    render(); say('Ordem mudada');
  } else if (hasFiles(e)) {
    e.preventDefault();
    clear();
    const v = view();
    if (!['projeto', 'midias'].includes(v.name) || busy) return;
    const cover = e.target.closest('[data-cover]');
    forget();
    dropped(e.dataTransfer).then(files => v.name === 'midias' ? addToLibrary(files, v.folder) : cover ? setCover(files) : addMedia(files));
  }
});
document.addEventListener('dragend', () => { dragging = null; clear(); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) clear(); });

// Mídia recém-publicada pode levar um minuto para chegar ao site: até lá, vem direto do GitHub.
document.addEventListener('error', e => {
  const src = e.target.getAttribute?.('src');
  if (src?.startsWith('../assets/')) e.target.src = `https://raw.githubusercontent.com/${REPO}/${head}/${src.slice(3)}`;
}, true);

document.addEventListener('toggle', e => { if (e.target.matches('details') && e.target.isConnected) more = e.target.open; }, true);
addEventListener('hashchange', () => {
  if (!/^(midias)$/.test(view().name)) { target = null; chosen.clear(); }
  // Projeto novo que ficou em branco não vira um card vazio
  const all = data?.projetos.projetos, blank = p => !p.titulo && !p.slug && !p.capa && !p.texto && !list(p.blocos).length;
  if (all && view().name !== 'projeto') data.projetos.projetos = all.filter(p => !blank(p));
  render();
});
addEventListener('beforeunload', e => { if (busy || dirty() || logout.kept) e.preventDefault(); });

if (token) { app.innerHTML = '<p class="message">Abrindo…</p>'; enter(); } else render();
