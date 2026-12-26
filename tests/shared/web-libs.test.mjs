import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const lib = new URL('../../web/lib/', import.meta.url);
const npm = new URL('../../scripts/web-libs/', import.meta.url);
const files = {
  'epub.min.js': ['epubjs/dist/epub.min.js', '06eae15745107b4aa508c95538275251f69bfb9f1175621fc458d9f42ed082d4'],
  'jszip.min.js': ['jszip/dist/jszip.min.js', 'acc7e41455a80765b5fd9c7ee1b8078a6d160bbbca455aeae854de65c947d59e'],
  'mammoth.min.js': ['mammoth/mammoth.browser.min.js', '596ef52239e52d8ee3cee10b2ee4a72596abf900d0e4f468593f956e9f1809b0'],
  'pdf.min.js': ['pdfjs-dist/build/pdf.min.js', '5b5799e6f8c680663207ac5b42ee14eed2a406fa7af48f50c154f0c0b1566946'],
  'pdf.worker.min.js': ['pdfjs-dist/build/pdf.worker.min.js', 'feabdf309770ed24bba31a5467836cdc8cf639c705af27d52b585b041bb8527b'],
};

test('Web libraries match pinned versions and SHA-256 digests', () => {
  const { devDependencies } = JSON.parse(readFileSync(new URL('package.json', npm)));
  const { packages } = JSON.parse(readFileSync(new URL('package-lock.json', npm)));
  assert.deepEqual(readdirSync(lib).filter(f => f.endsWith('.js')).sort(), Object.keys(files).sort());
  for (const [name, [source, expected]] of Object.entries(files)) {
    const [pkg] = source.split('/');
    assert.equal(packages[`node_modules/${pkg}`].version, devDependencies[pkg], pkg);
    const data = readFileSync(new URL(name, lib));
    assert.equal(createHash('sha256').update(data).digest('hex'), expected, name);
    if (existsSync(new URL('node_modules/', npm))) {
      assert.ok(data.equals(readFileSync(new URL('node_modules/' + source, npm))), source);
    }
  }
});
