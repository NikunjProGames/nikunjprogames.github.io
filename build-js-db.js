const fs = require('fs');
const categoryTaxonomy = require('./game-category-taxonomy.js');
const vm = require('vm');

const FEED_FILE = 'feed.json';
const HOMEPAGE_CATALOG_FILE = 'homepage-games.js';

function generateJsDatabase() {
  const gamesData = fs.readFileSync(FEED_FILE, 'utf8');
  const games = JSON.parse(gamesData);
  const catalogSource = fs.readFileSync(HOMEPAGE_CATALOG_FILE, 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(catalogSource, sandbox);
  const existing = Array.isArray(sandbox.window.PLEYZ_GAMES) ? sandbox.window.PLEYZ_GAMES : [];
  const seenNames = new Set(existing.map(game => String(game.name || '').trim().toLowerCase()));
  const seenUrls = new Set(existing.map(game => String(game.iframeUrl || '').trim()));
  let startingId = existing.reduce((highest, game) => Math.max(highest, Number(game.id) || 0), 0) + 1;
  const merged = [...existing];
  const existingCount = existing.length;

  games.forEach(game => {
    const slug = game.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
    const categories = categoryTaxonomy.normalizeGameCategories(game);
    const iframeUrl = `/games/${slug}.html`;
    const nameKey = String(game.title || '').trim().toLowerCase();
    if (seenNames.has(nameKey) || seenUrls.has(iframeUrl)) return;
    merged.push({
      id: startingId,
      name: game.title,
      cat: categories[0],
      color: '#0057B8', // Default color for auto-generated games
      gradient: 'linear-gradient(135deg,#001530,#003080)',
      players: '0',
      imageUrl: game.thumb,
      width: game.width,
      height: game.height,
      description: game.description,
      instructions: game.instructions,
      categories,
      tags: game.tags,
      iframeUrl,
      fullscreen: true,
      videoUrl: game.videoUrl || game.video_url || game.video || ''
    });
    seenNames.add(nameKey);
    seenUrls.add(iframeUrl);
    startingId += 1;
  });

  fs.writeFileSync(HOMEPAGE_CATALOG_FILE, `window.PLEYZ_GAMES = ${JSON.stringify(merged)};\n`);
  fs.writeFileSync('generated-games-db.js',
    `const NEW_GAMES = ${JSON.stringify(merged.slice(existingCount))};\n`);
  console.log(`Success! Catalog now contains ${merged.length} games (${merged.length - existing.length} added from feed.json).`);
}

generateJsDatabase();