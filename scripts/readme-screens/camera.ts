/**
 * Driving Valence for a photograph: the smoke test's headless browser
 * (../smoke/browser.ts), plus what a picture needs that a check does not — a
 * camera aimed by the chemistry, a wait for the surface to be drawn, and a
 * JPEG of the scene alone or of the whole window.
 *
 * It needs the dev server, not a build: the live camera is caught through the
 * page's own copy of three.js, which only the dev server serves by name.
 */
import { writeFileSync } from 'node:fs';
import { launchBrowser, sleep, type Browser } from '../smoke/browser';

export { sleep, type Browser };

/** Twice the page's pixels, so the pictures stay sharp on a laptop's screen. */
export const start = (width: number, height: number) => launchBrowser(width, height, 2);

const NO_TOOLTIP = '#tooltip { display: none !important }';
const OVERLAYS = '#molecule-info, #model-views, #canvas-actions, #settings-btn, #projector-btn, #orbital-legend, #structure-card, #axis-legend';

/**
 * Load the app afresh and catch its camera and scene. Steering by dragging is
 * not repeatable: the trackball keeps turning after a drag (NOTES.md,
 * 2026-10-07).
 */
export async function open(b: Browser, url: string) {
  await b.open(url);
  await b.run(`
    const three = performance.getEntriesByType('resource').map((r) => r.name).find((name) => /deps\\/three\\.js/.test(name));
    if (!three) throw new Error('three.js not found on the page: this needs the dev server');
    window.shot = { THREE: await import(three) };
    const Object3D = window.shot.THREE.Object3D;
    const updateMatrixWorld = Object3D.prototype.updateMatrixWorld;
    Object3D.prototype.updateMatrixWorld = function (...args) {
      if (this.isPerspectiveCamera) window.shot.camera = this;
      if (this.isScene) window.shot.scene = this;
      return updateMatrixWorld.apply(this, args);
    };
    // each atom's place in the scene, by its index
    window.shot.atoms = () => {
      const at = {};
      window.shot.scene.updateMatrixWorld(true);
      window.shot.scene.traverse((o) => {
        if (o.userData.lobeType === 'atom' && !at[o.userData.atomIndex]) at[o.userData.atomIndex] = o.getWorldPosition(new window.shot.THREE.Vector3());
      });
      return at;
    };
    const style = document.createElement('style');
    style.id = 'shot-style';
    style.textContent = ${JSON.stringify(NO_TOOLTIP)};
    document.head.append(style);`);
}

/** Wait until `condition` (JavaScript, in the page) holds; a shot of what never came is no shot. */
export async function until(b: Browser, condition: string, limit = 60_000) {
  for (let waited = 0; waited < limit; waited += 250) {
    if (await b.run(`return !!(${condition});`)) return;
    await sleep(250);
  }
  throw new Error(`waited ${limit / 1000} s for ${condition.slice(0, 100)}`);
}

async function settle(b: Browser, extra: number) {
  await until(b, `document.getElementById('loading-overlay').classList.contains('hidden')`, 90_000);
  await sleep(extra);
}

/** Load the example whose name starts so. */
export async function example(b: Browser, name: string) {
  await b.run(`
    const list = document.getElementById('examples-dropdown');
    list.value = [...list.options].find((o) => o.textContent.startsWith(${JSON.stringify(name)})).value;
    list.dispatchEvent(new Event('change'));`);
  await settle(b, 1200);
}

/** Sketch a SMILES and build it: fetched if PubChem has it, or here with GFN2-xTB. */
export async function build(b: Browser, smiles: string, where: 'fetched' | 'locally') {
  await b.run(`
    const local = document.getElementById('ctrl-force-fallback');
    if (local.checked !== ${where === 'locally'}) local.click();
    window.jsmeApplet.readGenericMolecularInput(${JSON.stringify(smiles)});`);
  await until(b, `window.jsmeApplet.smiles()`, 10_000);
  await sleep(400);
  await b.run(`document.getElementById('render-btn').click();`);
  await sleep(800);
  await settle(b, 1200);
}

export async function view(b: Browser, model: string) {
  await b.run(`document.querySelector('[data-model="${model}"]').click();`);
  await settle(b, 700);
  if (model === 'localized' || model === 'delocalized') {
    await until(b, `!/^Computing/.test(document.getElementById('mo-note').textContent) && document.querySelector('#mo-list button.orb-item')`);
  }
}

/** Choose exactly these rows of an orbital or element list, by their text. */
export async function pick(b: Browser, wanted: RegExp[], list = '#mo-list') {
  await b.run(`
    // each click redraws the list, so look again for the next one drawn
    for (let row; (row = document.querySelector('${list} button.orb-item.selected')); ) {
      row.click();
      await new Promise((done) => setTimeout(done, 60));
    }`);
  for (const name of wanted) {
    const found = await b.run(`
      const row = [...document.querySelectorAll('${list} button.orb-item')].find((r) => ${name}.test(r.textContent.trim().replace(/\\s+/g, ' ')));
      row?.click();
      return !!row;`);
    if (!found) throw new Error(`no row ${name} in ${list}`);
    await sleep(300);
  }
}

/** Wait for an orbital's or the ESP's surface: it comes seconds after its view. */
export async function surface(b: Browser, kind: 'orbital' | 'esp', count = 1) {
  await until(b, `(() => { let n = 0; window.shot.scene.traverse((o) => { if (o.userData.lobeType === '${kind}') n++; }); return n >= ${count}; })()`);
  await frame(b);
}

/** Frames are drawn on demand, and any input event asks for one. */
export async function frame(b: Browser) {
  for (let k = 0; k < 3; k++) {
    await b.run(`document.body.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));`);
    await sleep(120);
  }
  await sleep(300);
}

/**
 * Aim the camera by three atoms, counted from 0. The axes are e1, from the
 * first atom to the second; n, normal to the plane of the three; and
 * e2 = n × e1. `from` and `up` are in those axes, so the picture is the same
 * whatever frame the structure arrived in. Three atoms in a line have no
 * plane; for a diatomic, give two.
 */
export async function aim(b: Browser, atoms: number[], from: number[], up: number[], zoom: number) {
  await b.run(`
    const { THREE, camera } = window.shot;
    const at = window.shot.atoms();
    const [first, second, third] = ${JSON.stringify(atoms)}.map((i) => at[i]);
    const e1 = second.clone().sub(first).normalize();
    // for two atoms, any direction off their line will do
    const n = e1.clone().cross(third ? third.clone().sub(first) : new THREE.Vector3(0.31, 0.2, 0.93));
    if (n.length() < 0.05) throw new Error('the three atoms are in a line');
    n.normalize();
    const e2 = n.clone().cross(e1);
    const along = (c) => new THREE.Vector3().addScaledVector(e1, c[0]).addScaledVector(e2, c[1]).addScaledVector(n, c[2]).normalize();
    // every zoom is counted from the distance the app chose for this molecule
    window.shot.distance ??= camera.position.length();
    camera.position.copy(along(${JSON.stringify(from)}).multiplyScalar(window.shot.distance / ${zoom}));
    camera.up.copy(along(${JSON.stringify(up)}));
    camera.lookAt(0, 0, 0);`);
  await frame(b);
}

/** Closer, along the line the app chose. */
export async function closer(b: Browser, zoom: number) {
  await b.run(`window.shot.camera.position.multiplyScalar(1 / ${zoom});`);
  await frame(b);
}

/** Click an atom, or, given two, the middle of the bond between them. */
export async function clickAtoms(b: Browser, atoms: number[]) {
  const p = await b.run(`
    const at = window.shot.atoms();
    const middle = new window.shot.THREE.Vector3();
    for (const i of ${JSON.stringify(atoms)}) middle.add(at[i]);
    middle.divideScalar(${atoms.length}).project(window.shot.camera);
    const box = document.querySelector('#canvas-container canvas').getBoundingClientRect();
    return { x: box.x + (middle.x + 1) / 2 * box.width, y: box.y + (1 - middle.y) / 2 * box.height };`);
  await b.moveTo(p.x, p.y);
  await b.click(p.x, p.y);
  await sleep(600);
}

/** Make the drawing fill the sketcher. After the build: reading a SMILES puts JSME's own scale back. */
export async function enlargeSketch(b: Browser) {
  await b.run(`window.jsmeApplet.setMolecularAreaScale(4.5); window.jsmeApplet.repaint();`);
  await sleep(400);
}

export async function foldSketcher(b: Browser) {
  await b.run(`document.getElementById('jsme-collapse').click();`);
  await sleep(500);
}

type Box = { x: number; y: number; width: number; height: number };

/** JPEG, encoded by the page itself: far smaller than the PNG. */
async function save(b: Browser, file: string, box: Box) {
  const png = await b.capture(box);
  const jpeg: string = await b.run(`
    const image = new Image();
    image.src = ${JSON.stringify(png)};
    await image.decode();
    const copy = document.createElement('canvas');
    copy.width = image.width; copy.height = image.height;
    copy.getContext('2d').drawImage(image, 0, 0);
    return copy.toDataURL('image/jpeg', 0.86);`);
  writeFileSync(file, Buffer.from(jpeg.split(',')[1], 'base64'));
}

/** The whole window. */
export async function saveWindow(b: Browser, file: string) {
  await frame(b);
  await save(b, file, await b.run(`return { x: 0, y: 0, width: innerWidth, height: innerHeight };`));
}

/** The scene and the inspector, without the folded sketcher's rail. */
export async function saveWithPanel(b: Browser, file: string) {
  await frame(b);
  await save(b, file, await b.run(`
    const x = Math.round(document.getElementById('canvas-container').getBoundingClientRect().x);
    return { x, y: 0, width: innerWidth - x, height: innerHeight };`));
}

/** The molecule alone: a square from the middle of the scene, its buttons hidden. */
export async function saveScene(b: Browser, file: string) {
  const size = 700;
  const style = (css: string) => b.run(`document.getElementById('shot-style').textContent = ${JSON.stringify(css)};`);
  await style(`${NO_TOOLTIP} ${OVERLAYS} { visibility: hidden !important }`);
  await frame(b);
  await save(b, file, await b.run(`
    const box = document.getElementById('canvas-container').getBoundingClientRect();
    return { x: Math.round(box.x + (box.width - ${size}) / 2), y: Math.round(box.y + (box.height - ${size}) / 2), width: ${size}, height: ${size} };`));
  await style(NO_TOOLTIP);
}
