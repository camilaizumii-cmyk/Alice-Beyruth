# Portfólio — Alice Beyruth

**Site no ar: https://camilaizumii-cmyk.github.io/Alice-Beyruth/**

Site estático, sem build: HTML, CSS e JavaScript puros. O conteúdo fica em arquivos JSON.

| O que mudar | Onde |
|---|---|
| Projetos, capas, blocos de cada case, ficha técnica | `projetos.json` |
| Nome, contatos, texto e fotos do "Sobre" | `content/site.json` |
| Imagens e vídeos | `assets/uploads/` |
| Visual | `css/style.css` |
| Páginas e navegação | `js/app.js` |
| Gravidade do topo | `js/hero.js` |
| Player dos vídeos com som | `js/player.js` |

## Trocar uma cor por uma mídia

Todo espaço com o caminho vazio (`"capa": ""`, `"url": ""`, `"foto": ""`, `"retrato": ""`) mostra uma cor.
Suba o arquivo em `assets/uploads/` e escreva o caminho, por exemplo `"url": "assets/uploads/filme.mp4"`.
Em `url` também funciona link do YouTube ou do Vimeo.

O texto do case (opcional) fica em `texto`, ao lado do título, e os prêmios em `reconhecimentos`, em cinza logo abaixo dele. O time fica em `ficha`, com `funcao` e `nomes`. `"visivel": false` esconde o projeto.

Cada case é uma lista de `blocos`, na ordem em que aparecem:

- `"tipo": "midia"`: `largura` pode ser `inteira`, `metade`, `terco` ou `dois-tercos`; `proporcao` é algo como `16:9`, ou `auto` para usar a da própria imagem.
  Opcionais: `"som": true` (vídeo com o player do site; sem isso, roda mudo em loop), `"descricao"` (texto alternativo) e `"cor"` (cor do espaço sem mídia).
- `"tipo": "texto"`: um parágrafo entre as mídias (opcional).

## Painel

Com o site publicado, `/admin/` abre um editor visual (Sveltia CMS) para esses mesmos arquivos. Entre com a conta do GitHub que tem acesso ao repositório.

## Rodar no computador

```
python3 -m http.server 8000
```

Depois abra http://localhost:8000.
