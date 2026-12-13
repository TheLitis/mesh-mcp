import { copyFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const dir = 'output/launch/www/';
mkdirSync(dir, { recursive: true });
const { version } = JSON.parse(readFileSync('package.json'));
const page = readFileSync('site/index.html', 'utf8').replaceAll('0.12.0', version);
writeFileSync(dir + 'index.html', page);
for (const [name, path] of Object.entries({
  'brand.png': 'extension/icons/brand.png',
  'icon.png': 'extension/icons/icon128.png',
  'sky.png': 'extension/sky.png',
  'diary.png': 'assets/motion/diary.png',
  'cover.png': 'docs/media/banner-mobile.png',
  'tabs.mp4': 'output/motion12/tabs.mp4',
  'diary.mp4': 'output/motion12/diary.mp4',
  'homework.mp4': 'output/motion12/homework.mp4',
}))
  copyFileSync(path, dir + name);
writeFileSync(dir + '.nojekyll', '');
writeFileSync(
  dir + 'sitemap.xml',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://thelitis.github.io/mesh-mcp/</loc></url></urlset>',
);
