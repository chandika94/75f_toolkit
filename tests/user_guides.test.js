const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const guidesDir = path.join(root, 'guides');
const toolsDir = path.join(root, 'tools');
const tools = fs.readdirSync(toolsDir).filter(file => file.endsWith('.html')).sort();
const read = file => fs.readFileSync(file, 'utf8');
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const tags = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map(match => match[0]);

function loadGuide(theme = 'dark') {
  class Element {
    constructor() {
      this.listeners = new Map();
      this.attributes = new Map();
      this.children = [];
      this.dataset = {};
      this.style = { setProperty: (key, value) => this.attributes.set(key, value) };
      this.classList = {
        add: name => this.attributes.set(name, true),
        remove: name => this.attributes.delete(name)
      };
    }
    setAttribute(key, value) { this.attributes.set(key, value); }
    getAttribute(key) { return this.attributes.get(key); }
    removeAttribute(key) { this.attributes.delete(key); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    fire(name, event = {}) { this.listeners.get(name)?.(event); }
    append(...children) { this.children.push(...children); }
    focus() { document.activeElement = this; }
    showModal() { this.open = true; }
    close() { this.open = false; this.fire('close'); }
    closest() { return trigger; }
    querySelector() { return image; }
  }
  const image = new Element();
  for (const [dimension, rendered] of [['width', 720], ['height', 450]]) {
    Object.defineProperty(image, dimension, {
      get: () => rendered,
      set: value => image.setAttribute(dimension, String(value))
    });
  }
  image.dataset = {
    darkSrc: 'dark.webp', darkWidth: '1440', darkHeight: '900',
    lightSrc: 'light.webp', lightWidth: '1440', lightHeight: '920'
  };
  image.alt = 'Demo screenshot';
  const root = new Element(), toggle = new Element(), trigger = new Element(), nav = new Element();
  nav.offsetHeight = 68;
  const document = {
    documentElement: root,
    body: new Element(),
    getElementById: () => toggle,
    querySelectorAll: selector => selector === '.guide-image-trigger' ? [trigger] : [image],
    querySelector: () => nav,
    addEventListener(name, callback) { this[name] = callback; },
    createElement: () => new Element()
  };
  const saved = new Map([['75f_theme', theme]]);
  const events = new Map();
  vm.runInNewContext(read(path.join(guidesDir, 'guide.js')), {
    document,
    localStorage: { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    window: { addEventListener: (name, callback) => events.set(name, callback) },
    ResizeObserver: class { observe() {} }
  });
  document.DOMContentLoaded();
  const dialog = document.body.children[0];
  return { document, root, toggle, trigger, image, saved, events, dialog };
}

test('guide theme follows saved preference, toggle and cross-tab changes including screenshots', () => {
  const guide = loadGuide('light');
  assert.equal(guide.root.getAttribute('data-theme'), 'light');
  assert.equal(guide.image.src, 'light.webp');
  assert.equal(guide.image.getAttribute('height'), '920');
  assert.equal(guide.root.attributes.get('--guide-nav-height'), '68px');
  guide.toggle.fire('click');
  assert.equal(guide.image.src, 'dark.webp');
  assert.equal(guide.image.getAttribute('height'), '900');
  assert.equal(guide.saved.get('75f_theme'), 'dark');
  guide.saved.set('75f_theme', 'light');
  guide.events.get('storage')({ key: '75f_theme' });
  assert.equal(guide.image.src, 'light.webp');
  guide.saved.set('75f_theme', 'dark');
  guide.events.get('storage')({ key: '75f_theme' });
  assert.equal(guide.image.src, 'dark.webp');
  guide.saved.clear();
  guide.events.get('storage')({ key: null });
  assert.equal(guide.image.src, 'light.webp', 'light is the default');
});

test('image zoom stays in-page at original size, follows the theme and restores focus on dismissal', () => {
  const { trigger, dialog, document, toggle } = loadGuide();
  const [close, viewport] = dialog.children;
  const zoom = viewport.children[0];
  assert.equal(document.querySelectorAll('figure img')[0].width, 720, 'inline screenshot is scaled down');
  trigger.fire('click');
  assert.equal(dialog.open, true);
  assert.equal(zoom.src, 'dark.webp');
  assert.equal(zoom.width, 1440);
  assert.equal(zoom.height, 900);
  assert.equal(document.activeElement, close);
  toggle.fire('click');
  assert.equal(zoom.src, 'light.webp');
  assert.equal(zoom.height, 920);
  assert.equal(zoom.title, 'Click to zoom out and return to the guide');
  zoom.fire('click');
  assert.equal(dialog.open, false, 'clicking the full-resolution image returns to the guide');
  assert.equal(document.activeElement, trigger);
  trigger.fire('click');
  dialog.fire('click', { target: dialog });
  assert.equal(dialog.open, false);
  assert.equal(document.activeElement, trigger);
  assert.equal(document.body.attributes.has('guide-zoom-open'), false);
  trigger.fire('click');
  close.fire('click');
  assert.equal(dialog.open, false);
  trigger.fire('click');
  dialog.fire('click', { target: viewport });
  assert.equal(dialog.open, true, 'using the image scrollbar does not dismiss the viewer');
  close.fire('click');
  assert.equal(dialog.open, false);
});

function webpSize(file) {
  const data = fs.readFileSync(file);
  assert.equal(data.toString('ascii', 0, 4), 'RIFF', file);
  assert.equal(data.toString('ascii', 8, 12), 'WEBP', file);
  const chunk = data.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
  if (chunk === 'VP8 ') return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = data.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  throw new Error(`Unsupported WebP chunk ${chunk} in ${file}`);
}

test('every tool links to its own user guide in a new tab', () => {
  for (const tool of tools) {
    const html = read(path.join(toolsDir, tool));
    const nav = html.match(/<nav class="suite-nav-bar"[\s\S]*?<\/nav>/)?.[0];
    assert.ok(nav, `${tool}: navigation bar`);
    const links = tags(nav, 'a').filter(tag => attr(tag, 'class') === 'suite-guide-link');
    assert.equal(links.length, 1, `${tool}: one User Guide link`);
    assert.equal(attr(links[0], 'href'), `../guides/${tool}`, tool);
    assert.equal(attr(links[0], 'target'), '_blank', tool);
    assert.match(attr(links[0], 'rel'), /\bnoopener\b/, tool);
    assert.ok(fs.existsSync(path.join(guidesDir, tool)), `${tool}: guide file`);
  }
});

test('the guides index lists every guide and tool', () => {
  const html = read(path.join(guidesDir, 'index.html'));
  const hrefs = tags(html, 'a').map(tag => attr(tag, 'href'));
  for (const tool of tools) {
    assert.ok(hrefs.includes(`./${tool}`), `index links guide ${tool}`);
    assert.ok(hrefs.includes(`../tools/${tool}`), `index links tool ${tool}`);
  }
});

test('guides use shared assets, valid anchors and correctly sized local screenshots', () => {
  const referencedImages = new Set();
  for (const page of fs.readdirSync(guidesDir).filter(file => file.endsWith('.html'))) {
    const file = path.join(guidesDir, page);
    const html = read(file);
    assert.match(html, /<link rel="stylesheet" href="\.\/guide\.css">/, page);
    assert.match(html, /<script src="\.\/guide\.js"><\/script>/, page);
    assert.doesNotMatch(html, /<style\b/i, `${page}: use guide.css instead of inline styles`);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i, `${page}: no inline scripts`);
    const nav = html.match(/<nav class="suite-nav-bar"[\s\S]*?<\/nav>/)?.[0];
    assert.ok(nav, `${page}: shared suite navigation`);
    assert.match(nav, /id="guide-theme"/, `${page}: theme toggle in navigation`);
    for (const tool of tools) {
      assert.ok(tags(nav, 'a').some(tag => attr(tag, 'href') === `./${tool}`), `${page}: navigation links ${tool}`);
    }
    if (page !== 'index.html') {
      const current = tags(nav, 'a').filter(tag => attr(tag, 'aria-current') === 'page');
      assert.equal(current.length, nav.includes('class="suite-nav-current"') ? 2 : 1,
        `${page}: current guide highlighted in each navigation location`);
      for (const link of current) assert.equal(attr(link, 'href'), `./${page}`, page);
    }
    assert.doesNotMatch(html, /<a\b[^>]*href="[^"]+\.webp"/i, `${page}: screenshots must not open in a new tab`);
    assert.equal(tags(html, 'button').filter(tag => attr(tag, 'class') === 'guide-image-trigger').length,
      tags(html, 'img').length, `${page}: keyboard-accessible zoom controls`);
    const ids = tags(html, '[a-z0-9]+').map(tag => attr(tag, 'id')).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length, `${page}: unique ids`);
    for (const tag of tags(html, 'a')) {
      const href = attr(tag, 'href');
      assert.ok(href, `${page}: link without href`);
      if (href.startsWith('#')) {
        assert.ok(ids.includes(href.slice(1)), `${page}: missing anchor ${href}`);
      } else if (!/^(https?:|mailto:)/.test(href)) {
        const target = path.resolve(guidesDir, href.split('#')[0]);
        assert.ok(fs.existsSync(target), `${page}: broken link ${href}`);
        if (tools.includes(path.relative(toolsDir, target))) {
          assert.equal(attr(tag, 'target'), '_blank', `${page}: tool links open in a new tab`);
        }
      }
      if (attr(tag, 'target') === '_blank') assert.match(attr(tag, 'rel') || '', /\bnoopener\b/, `${page}: ${href}`);
    }
    for (const tag of tags(html, 'img')) {
      const src = attr(tag, 'src');
      assert.ok(attr(tag, 'alt')?.trim(), `${page}: ${src} needs alt text`);
      const image = path.resolve(guidesDir, src);
      assert.ok(image.startsWith(path.join(guidesDir, 'images') + path.sep), `${page}: ${src} outside guides/images`);
      assert.ok(fs.existsSync(image), `${page}: missing ${src}`);
      const size = webpSize(image);
      assert.equal(Number(attr(tag, 'width')), size.width, `${page}: ${src} width`);
      assert.equal(Number(attr(tag, 'height')), size.height, `${page}: ${src} height`);
      referencedImages.add(image);
      assert.equal(attr(tag, 'data-dark-src'), src, `${page}: default dark screenshot`);
      for (const theme of ['dark', 'light']) {
        const themedSrc = attr(tag, `data-${theme}-src`);
        assert.ok(themedSrc, `${page}: ${src} needs a ${theme} screenshot`);
        const themedImage = path.resolve(guidesDir, themedSrc);
        const themedSize = webpSize(themedImage);
        assert.equal(Number(attr(tag, `data-${theme}-width`)), themedSize.width, `${page}: ${themedSrc} width`);
        assert.equal(Number(attr(tag, `data-${theme}-height`)), themedSize.height, `${page}: ${themedSrc} height`);
        referencedImages.add(themedImage);
      }
      assert.notEqual(attr(tag, 'data-dark-src'), attr(tag, 'data-light-src'), `${page}: separate theme captures`);
    }
  }
  const allImages = fs.readdirSync(path.join(guidesDir, 'images'), { recursive: true })
    .map(file => path.join(guidesDir, 'images', file)).filter(file => fs.statSync(file).isFile());
  for (const image of allImages) {
    assert.ok(referencedImages.has(image), `Unused guide image ${path.relative(root, image)}`);
  }
});

test('comparison and JSON guides use the standard sidebar layout and illustrated workflows', () => {
  for (const page of ['ccu_logs_comparison.html', 'json_data_explorer.html']) {
    const html = read(path.join(guidesDir, page));
    assert.match(html, /<div class="guide-layout">\s*<nav class="guide-toc"[\s\S]*?<\/nav>\s*<main>/, page);
    assert.match(html, /class="guide-title-row"/, page);
    assert.match(html, /class="guide-actions"/, page);
    assert.match(html, /class="guide-image-trigger"/, page);
  }
  const json = read(path.join(guidesDir, 'json_data_explorer.html'));
  for (const section of ['load', 'table', 'document']) {
    assert.match(json, new RegExp(`<section id="${section}"[\\s\\S]*?<figure>[\\s\\S]*?</figure>[\\s\\S]*?</section>`));
  }
  assert.equal((json.match(/class="guide-step"/g) || []).length, 3);
});
