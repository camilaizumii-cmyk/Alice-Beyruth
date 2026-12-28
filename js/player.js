// Player do site para vídeos com som: do YouTube ou de arquivo.
// No YouTube, o quadro é três vezes mais alto que a área visível. O vídeo continua do mesmo tamanho, no meio,
// e título, canal, logo e sugestões, que ficam nas pontas do quadro, caem fora da área visível.
const PLAY = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2.2v9.6L11.6 7z"/></svg>';
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let api;
const youtube = () => api ||= new Promise((done, fail) => {
  if (window.YT?.Player) return done(window.YT);
  window.onYouTubeIframeAPIReady = () => done(window.YT);
  const script = Object.assign(document.createElement('script'), { src: 'https://www.youtube.com/iframe_api' });
  script.onerror = () => { api = null; fail(new Error('YouTube')); };
  document.head.append(script);
});

export const playerHTML = (size, attrs, ratio, label) => `<div class="player ${size}" ${attrs}>
    <div class="stage" style="--ratio:${ratio}"><div class="screen media"><div class="film"></div>
      <button class="cover" type="button" aria-label="Assistir: ${label}">${PLAY}</button></div></div>
    <div class="bar">
      <button class="btn toggle" type="button">Assistir</button>
      <input class="seek" type="range" min="0" max="1000" value="0" step="1" aria-label="Posição do vídeo">
      <span class="time">0:00</span>
      <button class="btn sound" type="button" aria-pressed="true">Som</button>
      <button class="btn full" type="button">Tela cheia</button>
    </div></div>`;

export function startPlayers(view) {
  view.querySelectorAll('.player').forEach(root => setup(root).catch(() => {
    // Sem a API do YouTube, vale mais o player comum do que nenhum.
    const id = root.dataset.youtube;
    root.querySelector('.bar').remove();
    root.querySelector('.screen').innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${id}?rel=0" title="Vídeo" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
  }));
}

async function setup(root) {
  const $ = s => root.querySelector(s);
  const film = $('.film'), toggle = $('.toggle'), seek = $('.seek'), time = $('.time'), sound = $('.sound'), full = $('.full');
  const { youtube: id, file } = root.dataset;
  let playing = false, timer = 0, rescue = 0, dragging = false, media;

  const show = () => {
    const now = media?.time() || 0, all = media?.length() || 0;
    if (!dragging) seek.value = all ? now / all * 1000 : 0;
    seek.style.setProperty('--at', `${seek.value / 10}%`);
    seek.setAttribute('aria-valuetext', `${clock(now)} de ${clock(all)}`);
    time.textContent = all ? `${clock(now)} / ${clock(all)}` : '0:00';
  };
  const state = on => {
    playing = on;
    if (on) { clearTimeout(rescue); root.classList.add('started'); root.classList.remove('direct'); }
    root.classList.toggle('playing', on);
    toggle.textContent = on ? 'Pausar' : 'Assistir';
    clearInterval(timer);
    if (on) timer = setInterval(() => {
      if (!root.isConnected) return clearInterval(timer);
      show();
      // Para um instante antes do fim, para o YouTube não mostrar as sugestões.
      if (id && media.length() && media.length() - media.time() < .35) finish();
    }, 100);
    show();
  };
  const finish = () => { media.pause(); media.seek(0); state(false); root.classList.remove('started'); };

  if (id) {
    film.innerHTML = '<div></div>';
    // Nem todo vídeo tem a capa grande: quando falta, o YouTube manda uma imagem cinza de 120px.
    const poster = (size, ...rest) => {
      const image = new Image();
      image.onload = image.onerror = () => {
        if (image.naturalWidth > 120) $('.cover')?.style.setProperty('background-image', `url(${image.src})`);
        else if (rest.length) poster(...rest);
      };
      image.src = `https://i.ytimg.com/vi/${id}/${size}.jpg`;
    };
    poster('maxresdefault', 'sddefault', 'hqdefault');
    const YT = await youtube();
    if (!root.isConnected) return;
    await new Promise(ready => {
      const yt = new YT.Player(film.firstElementChild, {
        host: 'https://www.youtube-nocookie.com', videoId: id, width: '100%', height: '100%',
        playerVars: { controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0, origin: location.origin },
        events: {
          onReady: ready,
          onStateChange: e => {
            if (e.data === YT.PlayerState.PLAYING) state(true);
            else if (e.data === YT.PlayerState.PAUSED) state(false);
            else if (e.data === YT.PlayerState.ENDED) finish();
          }
        }
      });
      media = {
        play() {
          // Alguns celulares só aceitam o toque dentro do próprio YouTube: nesse caso, libera o toque direto.
          clearTimeout(rescue);
          rescue = setTimeout(() => { if (!playing && yt.getPlayerState() !== YT.PlayerState.BUFFERING) root.classList.add('direct'); }, 2500);
          yt.playVideo();
        },
        pause: () => yt.pauseVideo(), seek: s => yt.seekTo(s, true),
        time: () => yt.getCurrentTime?.() || 0, length: () => yt.getDuration?.() || 0,
        muted: () => yt.isMuted(), mute: on => on ? yt.mute() : yt.unMute()
      };
    });
  } else {
    film.innerHTML = '<video disablepictureinpicture playsinline preload="metadata"></video>';
    const video = film.firstElementChild;
    video.src = `${file}#t=0.1`;
    video.onplay = () => state(true);
    video.onpause = () => state(false);
    video.onended = () => finish();
    video.onloadedmetadata = show;
    media = {
      play: () => video.play(), pause: () => video.pause(), seek: s => { video.currentTime = s; },
      time: () => video.currentTime, length: () => video.duration || 0,
      muted: () => video.muted, mute: on => { video.muted = on; }
    };
  }

  const flip = () => playing ? media.pause() : media.play();
  root.classList.add('ready');
  toggle.onclick = flip;
  $('.cover').onclick = flip;
  show();
  seek.oninput = () => { dragging = true; media.seek(seek.value / 1000 * media.length()); root.classList.add('started'); show(); };
  seek.onchange = () => { dragging = false; };
  sound.onclick = () => {
    const mute = !media.muted();
    media.mute(mute);
    sound.setAttribute('aria-pressed', String(!mute));
  };
  // O iPhone não abre páginas em tela cheia, só vídeos de arquivo.
  const video = film.querySelector('video');
  if (document.fullscreenEnabled) {
    full.onclick = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen();
    root.onfullscreenchange = () => { full.textContent = document.fullscreenElement ? 'Sair' : 'Tela cheia'; };
  } else if (video?.webkitEnterFullscreen) full.onclick = () => video.webkitEnterFullscreen();
  else full.hidden = true;
}
