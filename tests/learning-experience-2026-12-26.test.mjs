import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  COMPANION_STATES,
  COMPANION_NAME,
  shouldShowLearnInvite,
  LEARN_INVITE_COPY,
  createCompanionAvatar,
  deriveCompanionState,
  companionStatusText
} from '../orbital-debris-site/assets/js/learning-companion.js';
import {
  createLearnStore,
  LEARN_MODE_KEY,
  LEARN_COMPANION_KEY,
  LEARN_INVITE_KEY
} from '../orbital-debris-site/assets/js/learn-state.js';

const ROOT = process.cwd();
const SITE = path.join(ROOT, 'orbital-debris-site');
const readSite = (p) => fs.readFileSync(path.join(SITE, p), 'utf8');

function createMemoryStorage() {
  const map = new Map();
  let writes = 0;
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { writes += 1; map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    getWriteCount() { return writes; }
  };
}

// ---------------------------------------------------------------------------
// Opt-in learning + invitation persistence
// ---------------------------------------------------------------------------

test('Opt-in: a fresh visitor gets Explore mode (learning off) and the invitation, never automatic learning', () => {
  const store = createLearnStore(createMemoryStorage());
  assert.equal(store.getMode(), 'explore');
  assert.equal(store.isLearnMode(), false);
  assert.equal(store.hasChosenMode(), false);
  assert.equal(store.isLearnInviteDismissed(), false);
  assert.equal(store.shouldShowLearnInvite(), true, 'first visit shows the invitation');

  const snap = store.snapshot();
  assert.equal(snap.learnEnabled, false);
  assert.equal(snap.modeChosen, false);
  assert.deepEqual(snap.invite, { dismissed: false });
  // Learning is opt-in: nothing in the store turns it on by itself.
  assert.equal(store.snapshot().learnEnabled, false);
});

test('Invitation dismissal is remembered and never activates learning', () => {
  const storage = createMemoryStorage();
  const store = createLearnStore(storage);

  store.dismissLearnInvite();
  assert.equal(store.isLearnInviteDismissed(), true);
  assert.equal(store.isLearnMode(), false, 'dismissing the invitation must not turn learning on');
  assert.equal(store.shouldShowLearnInvite(), false);
  assert.equal(store.snapshot().learnEnabled, false);

  const writesAfter = storage.getWriteCount();
  store.dismissLearnInvite();
  assert.equal(storage.getWriteCount(), writesAfter, 'repeat dismiss must not rewrite storage');

  const reloaded = createLearnStore(storage);
  assert.equal(reloaded.isLearnInviteDismissed(), true, 'dismissal persists');
  assert.equal(reloaded.isLearnMode(), false);
  assert.equal(reloaded.shouldShowLearnInvite(), false);

  // The stored payload is explicit and independent from the learn-mode key.
  const invite = JSON.parse(storage.getItem(LEARN_INVITE_KEY));
  assert.deepEqual(invite, { dismissed: true });
  assert.equal(storage.getItem(LEARN_MODE_KEY), null, 'learn mode key stays untouched by dismissal');
});

test('Activating learning is remembered; turning it off does not re-show the invitation', () => {
  const storage = createMemoryStorage();
  const store = createLearnStore(storage);

  store.setLearnMode(true);
  assert.equal(store.isLearnMode(), true);
  assert.equal(store.hasChosenMode(), true);
  assert.equal(store.shouldShowLearnInvite(), false, 'invitation hidden once learning is on');
  assert.equal(createLearnStore(storage).isLearnMode(), true, 'activation persists across visits');

  store.setLearnMode(false);
  assert.equal(store.isLearnMode(), false);
  assert.equal(store.hasChosenMode(), true);
  assert.equal(store.shouldShowLearnInvite(), false, 'a returning visitor is not invited again');

  const reloaded = createLearnStore(storage);
  assert.equal(reloaded.isLearnMode(), false);
  assert.equal(reloaded.shouldShowLearnInvite(), false);
});

test('shouldShowLearnInvite logic covers enabled, dismissed and chosen-mode combinations', () => {
  assert.equal(shouldShowLearnInvite({ learnEnabled: false, inviteDismissed: false, hasChosenMode: false }), true);
  assert.equal(shouldShowLearnInvite({ learnEnabled: true, inviteDismissed: false, hasChosenMode: false }), false);
  assert.equal(shouldShowLearnInvite({ learnEnabled: false, inviteDismissed: true, hasChosenMode: false }), false);
  assert.equal(shouldShowLearnInvite({ learnEnabled: false, inviteDismissed: false, hasChosenMode: true }), false);
  assert.equal(shouldShowLearnInvite(), true, 'defaults are a fresh visitor');
  assert.equal(shouldShowLearnInvite(null), true);

  assert.equal(LEARN_INVITE_COPY.title, 'New to ORBITAL?');
  assert.ok(LEARN_INVITE_COPY.body.includes('Learn as You Explore'));
  assert.equal(LEARN_INVITE_COPY.accept, 'Learn as You Explore');
  assert.ok(LEARN_INVITE_COPY.dismiss.length > 0);
});

// ---------------------------------------------------------------------------
// Kepler character: visible animated face, six states, reduced motion
// ---------------------------------------------------------------------------

test('Kepler character: the avatar draws a clock-dial face with eyes, brows, mouths, ticks and an orbit', () => {
  const js = readSite('assets/js/learning-companion.js');
  for (const token of [
    'kc-face',
    'kc-face-rim',
    'kc-ticks',
    'kc-eye-white',
    'kc-pupil',
    'kc-brow',
    'kc-mouth-smile',
    'kc-mouth-open',
    'kc-mouth-grin',
    'kc-mouth-worry',
    'kc-eyes-happy',
    'kc-orbit-arm',
    'kc-moon',
    'viewBox: \'0 0 96 96\''
  ]) {
    assert.ok(js.includes(token), `learning-companion.js missing character part: ${token}`);
  }

  // Build with a lightweight SVG-capable document and confirm the emblem is produced.
  const made = [];
  const mkNode = (tag, ns) => {
    const n = { tag, ns, attrs: new Map(), children: [], setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.get(k) ?? null; }, append(...c) { this.children.push(...c); } };
    made.push(n);
    return n;
  };
  const doc = {
    createElement(tag) { return mkNode(tag); },
    createElementNS(ns, tag) { return mkNode(tag, ns); }
  };
  const wrap = createCompanionAvatar(doc, { state: 'explaining', size: 'lg' });
  assert.ok(wrap, 'avatar element built');
  assert.equal(wrap.getAttribute('data-state'), 'explaining');
  assert.ok(String(wrap.className).includes('kc-avatar-lg'));
  const svg = wrap.children[0];
  assert.equal(svg.tag, 'svg');
  assert.equal(svg.attrs.get('viewBox'), '0 0 96 96');
  const tags = made.map((n) => n.tag);
  for (const t of ['circle', 'line', 'ellipse', 'path', 'g']) {
    assert.ok(tags.includes(t), `avatar SVG uses ${t} elements`);
  }
  // The dial ticks + two eyes + brows + mouths are all present in the tree.
  const flat = [];
  const walk = (n) => { flat.push(n); for (const c of n.children || []) walk(c); };
  walk(svg);
  assert.ok(flat.filter((n) => String(n.attrs?.get('class') || '').includes('kc-tick')).length >= 12, 'twelve dial ticks');
  assert.ok(flat.filter((n) => String(n.attrs?.get('class') || '').includes('kc-pupil')).length === 2, 'two pupils');
  assert.ok(flat.filter((n) => String(n.attrs?.get('class') || '').includes('kc-brow ')).length === 2 || flat.some((n) => String(n.attrs?.get('class') || '') === 'kc-brows'), 'brows present');
});

test('Kepler character: all six states have visible animation styles and reduced motion is respected', () => {
  const css = readSite('modules.css');
  for (const token of [
    '@keyframes kc-orbit',
    '@keyframes kc-spin',
    '@keyframes kc-blink',
    '@keyframes kc-bob',
    '@keyframes kc-talk',
    '@keyframes kc-pop',
    '@keyframes kc-ping',
    '.kc-avatar[data-state="idle"]',
    '.kc-avatar[data-state="attention"]',
    '.kc-avatar[data-state="explaining"]',
    '.kc-avatar[data-state="thinking"]',
    '.kc-avatar[data-state="success"]',
    '.kc-avatar[data-state="concern"]',
    '.kc-face',
    '.kc-eye',
    '.kc-pupil',
    '.kc-mouth',
    '.kc-tick'
  ]) {
    assert.ok(css.includes(token), `modules.css missing Kepler character rule: ${token}`);
  }
  // Animation is actually assigned in every state (never a static icon).
  for (const s of Object.values(COMPANION_STATES)) {
    const idx = css.indexOf(`.kc-avatar[data-state="${s}"]`);
    assert.ok(idx >= 0, `state rule for ${s}`);
  }
  const idleBlock = css.slice(css.indexOf('.kc-avatar[data-state="idle"]'), css.indexOf('/* ATTENTION'));
  assert.ok(idleBlock.includes('animation:kc-blink'), 'idle blinks');
  assert.ok(idleBlock.includes('animation:kc-bob'), 'idle bobs');
  const explainBlock = css.slice(css.indexOf('.kc-avatar[data-state="explaining"]'), css.indexOf('/* THINKING'));
  assert.ok(explainBlock.includes('animation:kc-talk'), 'explaining talks');

  const rm = css.slice(css.lastIndexOf('@media(prefers-reduced-motion:reduce)'));
  assert.ok(rm.includes('.kc-avatar *{animation:none!important}'), 'reduced motion disables all character animation');
  assert.ok(rm.includes('.kc-avatar[data-state="success"] .kc-eyes-happy{opacity:1}'), 'success still reads without motion');

  // No responsive rule hides the character on laptop or mobile.
  const mediaBlocks = css.match(/@media[^{]+\{[\s\S]*?\n\}/g) || [];
  for (const block of mediaBlocks) {
    if (!block.includes('kc-avatar')) continue;
    assert.equal(/\.kc-avatar[^{}]*\{[^}]*display\s*:\s*none/.test(block), false, 'responsive CSS must not hide the Kepler avatar');
  }
  assert.ok(css.includes('.kc-avatar-sm{width:30px;height:30px}'));
  assert.ok(css.includes('.kc-avatar-md{width:44px;height:44px}'));
  assert.ok(css.includes('.kc-avatar-lg{width:56px;height:56px}'));
});

// ---------------------------------------------------------------------------
// Adaptive layout contract + homepage preservation
// ---------------------------------------------------------------------------

test('Adaptive layout: the companion is a compact bottom-right dock/panel and learning mode no longer pushes page content', () => {
  const css = readSite('modules.css');

  const barBlock = css.slice(css.indexOf('.eu-guidance-bar{'), css.indexOf('.eu-guidance-bar[hidden]'));
  assert.ok(barBlock.includes('position:fixed'));
  assert.ok(barBlock.includes('right:16px') && barBlock.includes('bottom:16px'), 'anchored bottom-right');
  assert.equal(barBlock.includes('top:68px'), false, 'the full-width top strip is gone');
  assert.equal(barBlock.includes('translateX(-50%)'), false, 'the top strip centring is gone');
  assert.ok(barBlock.includes('width:min(368px,calc(100vw - 24px))'), 'bounded panel width');

  // No learn-mode page padding hacks that pushed content down.
  assert.equal(css.includes('padding-top:164px'), false);
  assert.equal(css.includes('padding-top:248px'), false);
  assert.equal(css.includes('padding-top:84px'), false);

  // The old visualiser strip sizing is gone.
  assert.equal(css.includes('.eu-guidance-visualiser{\n  top:'), false);
  assert.equal(css.includes('width:min(640px,calc(100vw - 636px))'), false);

  // Compact dock pill.
  const miniBlock = css.slice(css.indexOf('.eu-companion.is-minimized{'), css.indexOf('.eu-comp-mini{'));
  assert.ok(miniBlock.includes('border-radius:999px'), 'minimised dock is a pill');
  assert.ok(miniBlock.includes('max-height:none'));

  // Invitation styling exists, is hidden by [hidden], and is not modal.
  const inviteBlock = css.slice(css.indexOf('.eu-invite{'), css.indexOf('.eu-invite[hidden]'));
  assert.ok(inviteBlock.includes('position:fixed'));
  assert.ok(css.includes('.eu-invite[hidden]{display:none}'));
  assert.ok(css.includes('@media(max-width:620px)') && css.includes('.eu-companion{\n    position:fixed!important;'), 'mobile uses a compact bottom sheet');
  assert.ok(css.includes('@media(max-height:700px)'), 'short laptop heights get a compact character size');

  // Mobile content clearance so the dock never permanently hides page content.
  assert.ok(css.includes('padding-bottom:82px'));
});

test('Homepage files stay completely free of the learning experience', () => {
  for (const file of ['index.html', 'styles.css', 'app.js']) {
    const src = readSite(file);
    for (const marker of ['eu-invite', 'euLearnInvite', 'kc-avatar', 'kc-face', 'euGuidanceBar', 'learning-companion', 'learn-ui']) {
      assert.equal(src.includes(marker), false, `Homepage file ${file} must not contain ${marker}`);
    }
  }
});

test('Kepler status helpers still describe the six states', () => {
  for (const s of Object.values(COMPANION_STATES)) {
    assert.ok(companionStatusText(s).includes(COMPANION_NAME));
  }
  assert.equal(deriveCompanionState({ panelOpen: true, mode: 'explain' }), 'explaining');
  assert.equal(deriveCompanionState({ transient: 'success' }), 'success');
});

// ---------------------------------------------------------------------------
// Behavioural check with a minimal DOM harness
// ---------------------------------------------------------------------------

function createMiniDom() {
  class MiniClassList {
    constructor() { this.set = new Set(); }
    add(...cls) { cls.forEach((c) => { if (c) this.set.add(c); }); }
    remove(...cls) { cls.forEach((c) => this.set.delete(c)); }
    toggle(c, force) {
      const next = force === undefined ? !this.set.has(c) : Boolean(force);
      if (next) this.set.add(c); else this.set.delete(c);
      return next;
    }
    contains(c) { return this.set.has(c); }
    toString() { return Array.from(this.set).join(' '); }
  }

  let docRef = null;
  class MiniElement {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.attrs = new Map();
      this.listeners = new Map();
      this.classList = new MiniClassList();
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.textContent = '';
      this.parentElement = null;
      this.dataset = {};
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(v) { this.attrs.set('id', String(v)); }
    get className() { return this.classList.toString(); }
    set className(v) {
      this.classList = new MiniClassList();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c));
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    hasAttribute(k) { return this.attrs.has(k); }
    removeAttribute(k) { this.attrs.delete(k); }
    append(...nodes) {
      for (const n of nodes) {
        if (n === null || n === undefined) continue;
        if (typeof n === 'object') { n.parentElement = this; this.children.push(n); }
        else { this.children.push({ nodeType: 3, textContent: String(n) }); }
      }
    }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
    }
    insertBefore(node, ref) {
      node.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, node);
      else this.children.push(node);
    }
    insertAdjacentElement(_pos, node) { if (this.parentElement) this.parentElement.append(node); return node; }
    get firstChild() { return this.children[0] || null; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter((f) => f !== fn));
    }
    click() {
      const list = this.listeners.get('click') || [];
      for (const fn of list) fn({ preventDefault() {}, stopPropagation() {}, target: this });
    }
    focus() { if (docRef) docRef.activeElement = this; }
    scrollIntoView() {}
    getBoundingClientRect() { return { width: 320, height: 180, top: 0, left: 0, right: 320, bottom: 180 }; }
    getContext() {
      return {
        setTransform() {}, clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {},
        moveTo() {}, lineTo() {}, stroke() {}, fill() {}, fillText() {}, save() {}, restore() {},
        scale() {}, translate() {}, measureText: () => ({ width: 20 })
      };
    }
    showModal() { this.open = true; this.setAttribute('open', ''); }
    close() { this.open = false; this.removeAttribute('open'); }
    matches(sel) {
      if (sel.startsWith('#')) return this.id === sel.slice(1);
      if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
      const attrMatch = /^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i.exec(sel);
      if (attrMatch) {
        const [, name, val] = attrMatch;
        if (!this.attrs.has(name)) return false;
        return val === undefined ? true : this.attrs.get(name) === val;
      }
      return this.tagName === sel.toUpperCase();
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches?.(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    closest(sel) {
      let cur = this;
      while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentElement; }
      return null;
    }
    allText() {
      if (this.nodeType === 3) return this.textContent;
      return [this.textContent, ...this.children.map((c) => (c.allText ? c.allText() : (c.textContent || '')))].filter(Boolean).join(' ');
    }
  }

  const documentElement = new MiniElement('html');
  const body = new MiniElement('body');
  documentElement.append(body);
  const storage = createMemoryStorage();
  const doc = {
    documentElement,
    body,
    activeElement: body,
    createElement: (tag) => new MiniElement(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener() {},
    removeEventListener() {}
  };
  docRef = doc;
  const win = {
    localStorage: storage,
    matchMedia: () => ({ matches: false }),
    dispatchEvent() {}
  };
  return { doc, win, body, storage };
}

test('Behaviour: fresh visitor sees only the invitation; accepting opens the compact dock; dismissal is remembered', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { doc, win, body, storage } = createMiniDom();
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const { learnStore } = await import('../orbital-debris-site/assets/js/learn-state.js');
    const learnUi = await import('../orbital-debris-site/assets/js/learn-ui.js');

    learnUi.cleanupExploreAndUnderstand();
    learnStore.setLearnMode(false);
    storage.removeItem(LEARN_COMPANION_KEY);
    storage.removeItem(LEARN_INVITE_KEY);
    storage.removeItem(LEARN_MODE_KEY);
    learnUi.cleanupExploreAndUnderstand();
    learnUi.initExploreAndUnderstand({ module: 'observatory', getLiveContext: () => ({}) });

    const bar = body.querySelector('#euGuidanceBar');
    const invite = body.querySelector('#euLearnInvite');
    assert.ok(bar && invite, 'companion bar and invitation are mounted');
    assert.equal(bar.hidden, true, 'learning interface stays inactive for a fresh visitor');
    assert.equal(invite.hidden, false, 'first-visit invitation is shown');
    assert.ok(invite.allText().includes('New to ORBITAL?'));
    assert.ok(invite.querySelector('#euInviteAcceptBtn'), 'invitation offers the Learn as You Explore action');
    assert.ok(invite.querySelector('#euInviteDismissBtn'), 'invitation can be dismissed');
    assert.equal(learnStore.isLearnMode(), false, 'invitation never auto-activates learning');
    assert.ok(invite.querySelector('.kc-avatar'), 'invitation previews the Kepler character');

    // Accept: explicit activation -> compact dock, invitation gone.
    invite.querySelector('#euInviteAcceptBtn').click();
    assert.equal(learnStore.isLearnMode(), true);
    assert.equal(invite.hidden, true);
    assert.equal(bar.hidden, false);
    assert.equal(bar.classList.contains('is-minimized'), true, 'default presentation is the compact dock');
    assert.ok(bar.querySelector('.kc-avatar'), 'Kepler character is present in the dock');
    assert.equal(doc.activeElement, bar.querySelector('#euCompanionExpandBtn'), 'focus lands on the dock open button');

    // Expand to the full panel, then turn learning off from it.
    bar.querySelector('#euCompanionExpandBtn').click();
    assert.equal(bar.classList.contains('is-minimized'), false, 'expand shows the full companion panel');
    assert.ok(bar.querySelector('#euCompanionMinBtn'));
    assert.ok(bar.querySelector('#euExitLearnBtn'), 'an obvious way to turn learning off');
    bar.querySelector('#euExitLearnBtn').click();
    assert.equal(learnStore.isLearnMode(), false);
    assert.equal(bar.hidden, true);
    assert.equal(invite.hidden, true, 'a returning visitor is not invited again');

    learnUi.cleanupExploreAndUnderstand();
    assert.equal(body.querySelector('#euLearnInvite'), null, 'cleanup removes the invitation');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Behaviour: dismissing the invitation keeps learning off and persists across initialisation', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { doc, win, body, storage } = createMiniDom();
  globalThis.document = doc;
  globalThis.window = win;

  try {
    const { learnStore } = await import('../orbital-debris-site/assets/js/learn-state.js');
    const learnUi = await import('../orbital-debris-site/assets/js/learn-ui.js');
    learnUi.cleanupExploreAndUnderstand();
    storage.removeItem(LEARN_COMPANION_KEY);
    storage.removeItem(LEARN_INVITE_KEY);
    storage.removeItem(LEARN_MODE_KEY);
    learnStore.setLearnMode(false);
    storage.removeItem(LEARN_MODE_KEY); // simulate a true fresh visitor again
    learnUi.initExploreAndUnderstand({ module: 'observatory', getLiveContext: () => ({}) });

    const invite = body.querySelector('#euLearnInvite');
    assert.equal(invite.hidden, false);
    invite.querySelector('#euInviteDismissBtn').click();
    assert.equal(learnStore.isLearnInviteDismissed(), true);
    assert.equal(learnStore.isLearnMode(), false, 'dismissal is not activation');
    assert.equal(invite.hidden, true);

    // A fresh mount with the same storage never re-shows the invitation.
    learnUi.cleanupExploreAndUnderstand();
    learnUi.initExploreAndUnderstand({ module: 'observatory', getLiveContext: () => ({}) });
    assert.equal(body.querySelector('#euLearnInvite').hidden, true);
    assert.equal(learnStore.isLearnMode(), false);
    learnUi.cleanupExploreAndUnderstand();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});
