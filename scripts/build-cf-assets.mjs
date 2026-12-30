import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const ROOT = resolve(decodeURIComponent(new URL('..', import.meta.url).pathname));
const OUT_DIR = join(ROOT, 'dist-cf');

const ENTRY_FILES = ['index.html', 'styles.css'];
const ENTRY_DIRS = ['src', 'shared', 'vendor'];

const RUNTIME_EXTENSIONS = new Set([
  '.html', '.css', '.js', '.mjs', '.json',
  '.svg', '.png', '.jpg', '.jpeg', '.webp',
  '.wasm', '.woff', '.woff2',
]);

const IGNORED_NAMES = new Set([
  '.DS_Store', 'Thumbs.db', 'desktop.ini',
]);

function isRuntimeFile(name) {
  if (!name || name.startsWith('.') || IGNORED_NAMES.has(name)) return false;
  return RUNTIME_EXTENSIONS.has(extname(name).toLowerCase());
}

async function copyRuntimeFile(srcPath, destPath, stats) {
  const info = await stat(srcPath);
  await copyFile(srcPath, destPath);
  stats.files += 1;
  stats.bytes += info.size;
}

async function copyRuntimeDir(srcDir, destDir, stats, recursive = true) {
  const entries = await readdir(srcDir, { withFileTypes: true });
  let dirCreated = false;

  for (const entry of entries) {
    if (entry.name.startsWith('.') || IGNORED_NAMES.has(entry.name)) continue;
    const srcPath = join(srcDir, entry.name);
    const destPath = join(destDir, entry.name);

    if (entry.isDirectory()) {
      if (recursive) await copyRuntimeDir(srcPath, destPath, stats);
    } else if (entry.isFile() && isRuntimeFile(entry.name)) {
      if (!dirCreated) {
        await mkdir(destDir, { recursive: true });
        dirCreated = true;
      }
      await copyRuntimeFile(srcPath, destPath, stats);
    }
  }
}

async function build() {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  const stats = { files: 0, bytes: 0 };

  for (const file of ENTRY_FILES) {
    await copyRuntimeFile(join(ROOT, file), join(OUT_DIR, file), stats);
  }

  for (const dir of ENTRY_DIRS) {
    await copyRuntimeDir(join(ROOT, dir), join(OUT_DIR, dir), stats, dir !== 'vendor');
  }

  console.log(`dist-cf 构建完成: ${stats.files} 个文件，共 ${stats.bytes} 字节`);
}

await build();
