const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { tools } = require('../scripts/toolkit_navigation.js');
const { buildThemeStyle, updateTheme } = require('../scripts/build_toolkit_updates.js');

const root = path.join(__dirname, '..');
const scripts = path.join(root, 'scripts');
const css = fs.readFileSync(path.join(scripts, 'toolkit_theme.css'), 'utf8');
const style = buildThemeStyle(css, path.join(scripts, 'fonts'));
const read = file => fs.readFileSync(path.join(root, 'tools', file), 'utf8');
const block = (text, selector) => {
  const start = text.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `missing ${selector}`);
  return text.slice(start, text.indexOf('}', start));
};

test('the 75F palette defines both modes from the Light/Dark Mode Figma file', () => {
  const light = block(css, ':is(:root, body)[data-theme="light"]');
  const dark = block(css, ':is(:root, body)[data-theme="dark"]');
  for (const [name, value] of [['surface', '#FFFFFF'], ['text', '#333333'], ['text-2', '#666666'],
    ['border', '#CCCCCC'], ['divider', '#DDDDDD'], ['row-alt', '#F9F9F9'], ['row-hover', '#EBECED']]) {
    assert.match(light, new RegExp(`--kit-${name}: ${value};`), `light ${name}`);
  }
  for (const [name, value] of [['surface', '#232323'], ['text', '#F9F9F9'], ['text-2', '#CCCCCC'],
    ['border', '#474747'], ['table-head', '#3C3C3C'], ['row-alt', '#282828'], ['row-hover', '#2B2B2B']]) {
    assert.match(dark, new RegExp(`--kit-${name}: ${value};`), `dark ${name}`);
  }
  assert.match(css, /--kit-primary: #E5561A;/);
  assert.match(css, /:is\(:root, body\)\[data-theme\], body\.light-theme \{\r?\n(?:.*\r?\n){0,2}  --bg-primary: var\(--kit-surface\);/, 'tool tokens are mapped on <body class="light-theme"> too');
  for (const token of ['--bg-primary', '--text-primary', '--accent-blue', '--accent-primary', '--bg-input', '--panel', '--text']) {
    assert.match(css, new RegExp(`\\n  ${token}: var\\(--kit-`), token);
  }
});

test('the theme block embeds Lato offline', () => {
  assert.doesNotMatch(style, /url\("fonts\//);
  assert.equal(style.match(/url\(data:font\/woff2;base64,d09GMg/g).length, 2);
  assert.ok(fs.existsSync(path.join(scripts, 'fonts', 'OFL-Lato.txt')));
});

test('every tool embeds the current theme after its own styles', () => {
  for (const [file] of tools) {
    const html = read(file);
    assert.equal(updateTheme(html, style), html, `${file}: rerun node scripts/build_toolkit_updates.js`);
    assert.equal(html.split('<style id="toolkit-theme-style">').length, 2, file);
    const at = html.indexOf('<style id="toolkit-theme-style">');
    assert.ok(at > html.indexOf('<style id="toolkit-navigation-style">'), `${file}: theme follows navigation styles`);
    assert.ok(at < html.search(/<\/head>/i), `${file}: theme loads in the head`);
    const lastOwnStyle = [...html.slice(0, html.search(/<\/head>/i)).matchAll(/<style>/g)].pop();
    assert.ok(lastOwnStyle.index < at, `${file}: theme follows the tool's own styles`);
  }
});

test('updateTheme inserts once and replaces in place', () => {
  const html = '<head><style>a{}</style><style id="toolkit-navigation-style">n{}</style></head><body></body>';
  const once = updateTheme(html, style);
  assert.equal(updateTheme(once, style), once);
  assert.ok(once.indexOf('toolkit-theme-style') > once.indexOf('toolkit-navigation-style'));
  assert.equal(updateTheme(once, '<style id="toolkit-theme-style">x</style>').match(/toolkit-theme-style/g).length, 1);
});

test('every tool starts in light mode and exposes its mode as data-theme', () => {
  for (const [file] of tools) {
    const html = read(file);
    assert.match(html, /<(html|body)\b[^>]*data-theme="light"/, `${file}: light default before scripts run`);
    // A missing, unreadable or cleared preference means light; only a saved 'dark' gives dark.
    assert.doesNotMatch(html, /\|\| 'dark'|return 'dark'|PREF_KEYS\.THEME, 'dark'|newValue === 'light'/, `${file}: no dark fallback`);
    assert.doesNotMatch(html, /id="theme-?icon">🌙/i, `${file}: icon matches the default`);
  }
  assert.match(read('remote_ccu_logs_analyzer.html'), /document\.documentElement\.dataset\.theme = isLight \? 'light' : 'dark';/);
  assert.match(read('json_data_explorer.html'), /document\.documentElement\.dataset\.theme = savedTheme === 'dark' \? 'dark' : 'light';/);
});
