const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const siteOrigin = 'https://nikunjprogames.github.io';
const excludedPaths = new Set([
  '/account.html',
  '/article.html',
  '/category-template.html',
  '/catalog-submission-index-2026.html',
  '/crowd-rush.html',
  '/favicon-code.html',
  '/google57b19170d71224df .html',
  '/liked-games.html',
  '/NikunjProGame.html',
  '/offline.html',
  '/play.html',
  '/submission-success.html',
  '/template.html'
]);

function readAttribute(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? '';
}

function decodeHtml(value) {
  const namedEntities = {
    amp: '&',
    apos: "'",
    gt: '>',
    lt: '<',
    nbsp: ' ',
    quot: '"'
  };
  return String(value || '')
    .replace(/&([a-z]+);/gi, (entity, name) => namedEntities[name.toLowerCase()] ?? entity)
    .replace(/&#(\d+);/g, (entity, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (entity, code) => String.fromCodePoint(parseInt(code, 16)));
}

function extractGameTitle(html, fileName) {
  const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const title = decodeHtml(String(heading || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim());
  if (title) return title;
  return path.basename(fileName, '.html')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, character => character.toUpperCase());
}

function listHtmlFiles(directory, relativeDirectory = '') {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const fullPath = path.join(directory, entry.name);
    const relativePath = path.posix.join(relativeDirectory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') return [];
      return listHtmlFiles(fullPath, relativePath);
    }
    return entry.isFile() && entry.name.toLowerCase().endsWith('.html') ? [relativePath] : [];
  });
}

function getCanonicalUrl(relativePath, html) {
  const pathName = `/${relativePath.replace(/\\/g, '/')}`;
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  const canonicalTag = tags.find(tag => readAttribute(tag, 'rel').toLowerCase() === 'canonical');
  const canonicalHref = canonicalTag && readAttribute(canonicalTag, 'href');
  const defaultPath = pathName.endsWith('/index.html')
    ? pathName.slice(0, -'index.html'.length)
    : pathName;
  const candidate = canonicalHref ? new URL(canonicalHref, `${siteOrigin}/`) : new URL(defaultPath, siteOrigin);
  return candidate.origin === siteOrigin ? candidate.href : null;
}

function isNoIndex(html) {
  return (html.match(/<meta\b[^>]*>/gi) || []).some(tag => (
    readAttribute(tag, 'name').toLowerCase() === 'robots'
    && readAttribute(tag, 'content').toLowerCase().split(/[\s,]+/).includes('noindex')
  ));
}

const gameDirectory = path.join(root, 'games');
const games = fs.readdirSync(gameDirectory, { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.html'))
  .map(entry => {
    const relativePath = `/games/${entry.name}`;
    const html = fs.readFileSync(path.join(gameDirectory, entry.name), 'utf8');
    return { name: extractGameTitle(html, entry.name), path: relativePath };
  })
  .sort((left, right) => left.name.localeCompare(right.name) || left.path.localeCompare(right.path));

const gameCatalogSource = fs.readFileSync(path.join(root, 'homepage-games.js'), 'utf8');
const gameCatalogAssignment = gameCatalogSource.match(/window\.PLEYZ_GAMES\s*=\s*([\s\S]*);?\s*$/);
if (!gameCatalogAssignment) throw new Error('Could not find the homepage game catalog.');
const gameCatalog = JSON.parse(gameCatalogAssignment[1].replace(/;\s*$/, ''));
const usedGameIds = new Set();
let nextGameId = gameCatalog.reduce((highest, game) => Math.max(highest, Number(game.id) || 0), 0) + 1;
const normalizedGameCatalog = gameCatalog.map(game => {
  let id = Number.isSafeInteger(Number(game.id)) ? Number(game.id) : String(game.id);
  if (usedGameIds.has(String(id))) {
    while (usedGameIds.has(String(nextGameId))) nextGameId += 1;
    id = nextGameId++;
  }
  usedGameIds.add(String(id));
  return { ...game, id };
});
const randomGames = normalizedGameCatalog.flatMap(game => {
  const name = String(game.name || '').trim();
  const rawUrl = String(game.iframeUrl || game.href || game.url || '').trim();
  if (!name || !rawUrl || /^#|^javascript:|^mailto:|^tel:/i.test(rawUrl)
    || /placeholder|coming soon|tbd|soon/i.test(rawUrl)) return [];

  let target;
  try {
    target = new URL(rawUrl, siteOrigin);
  } catch {
    return [];
  }
  if (!['http:', 'https:'].includes(target.protocol)) return [];

  return [{
    id: game.id,
    name,
    imageUrl: String(game.imageUrl || ''),
    iframeUrl: rawUrl
  }];
});

const sitemapUrls = listHtmlFiles(root)
  .filter(relativePath => !excludedPaths.has(`/${relativePath}`))
  .flatMap(relativePath => {
    const html = fs.readFileSync(path.join(root, relativePath), 'utf8');
    if (isNoIndex(html)) return [];
    const url = getCanonicalUrl(relativePath, html);
    return url ? [url] : [];
  });
const uniqueSitemapUrls = [...new Set(sitemapUrls)].sort();
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...uniqueSitemapUrls.map(url => `  <url><loc>${url.replace(/&/g, '&amp;')}</loc></url>`),
  '</urlset>',
  ''
].join('\n');

fs.writeFileSync(path.join(root, 'catalog-submission-index.json'), `${JSON.stringify(games, null, 2)}\n`);
fs.writeFileSync(path.join(root, 'random-game-library.json'), `${JSON.stringify(randomGames)}\n`);
fs.writeFileSync(path.join(root, 'sitemap.xml'), sitemap);
console.log(`Generated catalog index for ${games.length} /games/ pages, random library with ${randomGames.length} games, and sitemap with ${uniqueSitemapUrls.length} canonical URLs.`);
