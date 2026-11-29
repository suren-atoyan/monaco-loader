// Packs the package exactly as `npm publish` would, installs the tarball into an empty
// project and loads it the way consumers do. Run after `npm run build`.
//
// It guards against two things that have gone wrong before:
// - a tarball that misses files its entry points need (1.6.0 could not be `require`d)
// - a tarball that carries files nobody needs (the playground, configs, the sources)

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'monaco-loader-pack-'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(command, args, cwd) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

function fail(message) {
  console.error(`pack-smoke: ${message}`);
  process.exitCode = 1;
}

try {
  // 1) what is in the tarball
  const [packed] = JSON.parse(run(npm, ['pack', '--json', '--ignore-scripts', '--pack-destination', work], root));
  const files = packed.files.map(file => file.path);

  const allowed = file => file.startsWith('lib/') || ['package.json', 'README.md', 'LICENSE'].includes(file);
  const unexpected = files.filter(file => !allowed(file));
  if (unexpected.length) fail(`unexpected files in the tarball: ${unexpected.join(', ')}`);

  const stale = files.filter(file => /(^|\/)(spec|[^/]*\.spec)\.js$/.test(file));
  if (stale.length) fail(`test files in the tarball: ${stale.join(', ')}`);

  for (const field of ['main', 'module', 'unpkg', 'jsdelivr', 'types']) {
    if (!files.includes(manifest[field])) fail(`"${field}" points to ${manifest[field]}, which is not in the tarball`);
  }

  if (manifest.dependencies && Object.keys(manifest.dependencies).length) {
    fail(`the package is expected to have no dependencies, found: ${Object.keys(manifest.dependencies).join(', ')}`);
  }

  // 2) install it into an empty project
  const consumer = join(work, 'consumer');
  mkdirSync(consumer);
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({ name: 'consumer', private: true }));
  run(npm, ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', join(work, packed.filename)], consumer);

  if (!existsSync(join(consumer, 'node_modules', '@monaco-editor', 'loader', manifest.main))) {
    fail('the installed package misses its "main" file');
  }

  // 3) load it with `require` and with `import`, and use it outside of a browser:
  //    `init` has to reject (there is nothing to download with), the rejection has to be
  //    an Error, a handled rejection must not surface as an unhandled one,
  //    and the next `init` has to work once an instance is provided
  const check = `
    const unhandled = [];
    process.on('unhandledRejection', reason => unhandled.push(reason));

    async function check(loader, label) {
      for (const method of ['config', 'init', '__getMonacoInstance']) {
        if (typeof loader[method] !== 'function') throw new Error(label + ': loader.' + method + ' is not a function');
      }

      const reasons = await Promise.all([loader.init(), loader.init(), loader.init()].map(p => p.catch(reason => reason)));
      if (!reasons.every(reason => reason instanceof Error)) throw new Error(label + ': init() outside of a browser has to reject with an Error');

      const canceled = loader.init();
      canceled.cancel();
      await canceled.catch(() => {});

      await new Promise(resolve => setTimeout(resolve, 50));
      if (unhandled.length) throw new Error(label + ': ' + unhandled.length + ' unhandled rejection(s) for failures that were handled');

      const monaco = { editor: {} };
      loader.config({ monaco });
      if (await loader.init() !== monaco) throw new Error(label + ': init() has to resolve with the provided instance after a failure');
      if (loader.__getMonacoInstance() !== monaco) throw new Error(label + ': __getMonacoInstance() has to return the instance');
    }
  `;

  writeFileSync(join(consumer, 'check.cjs'), `${check}
    const required = require('@monaco-editor/loader');
    check(required.default, 'require').then(() => console.log('require: ok'), error => { console.error(error); process.exit(1); });
  `);

  // A known limit, shown as it is. Without an "exports" map, Node resolves a native \`import\`
  // to the CommonJS build, so \`import loader from '@monaco-editor/loader'\` gets the module
  // object of that build: \`loader.init\` is undefined, the loader is \`loader.default\`.
  // (Bundlers are not affected: they take the "module" entry.) Fixing it needs an "exports"
  // map, which changes how the package resolves for everybody: planned for 2.0.
  // The shape is asserted exactly, so that it cannot change in either direction unnoticed.
  writeFileSync(join(consumer, 'check.mjs'), `${check}
    const imported = await import('@monaco-editor/loader');
    const direct = imported.default;

    if (direct && typeof direct.init === 'function') {
      console.error('import: the default export of a native Node import is the loader itself now. That is the shape everybody expects, but it is a change for those who wrote \\'loader.default\\': update this check together with the changelog.');
      process.exit(1);
    }
    if (!direct || !direct.default || typeof direct.default.init !== 'function') {
      console.error('import: the loader is neither the default export nor its \\'default\\' property');
      process.exit(1);
    }

    check(direct.default, 'import').then(
      () => console.log('import: default export is nested (known; needs an exports map, planned for 2.0)'),
      error => { console.error(error); process.exit(1); },
    );
  `);

  const required = run('node', ['check.cjs'], consumer);
  process.stdout.write(required);
  if (required.trim() !== 'require: ok') fail('`require` did not load the package as expected');

  process.stdout.write(run('node', ['check.mjs'], consumer));

  if (!process.exitCode) {
    console.log(`pack-smoke: ok (${packed.filename}, ${files.length} files, ${packed.size} bytes)`);
  }
} catch (error) {
  fail(error.message);
} finally {
  rmSync(work, { recursive: true, force: true });
}
