// Names attached to points of the 3D picture.
import { number, t } from '../i18n.js';
import { LABELS } from '../story/content.js';

const REACH = [22, -19]; // where the words sit, seen from the point, in pixels
const ORDERS = [(a, b) => a.x - b.x, (a, b) => b.x - a.x, (a, b) => a.y - b.y, (a, b) => b.y - a.y, (a, b) => b.far - a.far];

const turnOf = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 0;
/** Do two lines [x0, y0, x1, y1] cross? */
const cross = ([a, b, c, d], [e, f, g, h]) => turnOf(a, b, c, d, e, f) !== turnOf(a, b, c, d, g, h) && turnOf(e, f, g, h, a, b) !== turnOf(e, f, g, h, c, d);
/** Does the line of one name go through the words of another? */
const through = ({ line: [a, b, c, d] }, r) => [0.1, 0.4, 0.7, 1].some((k) => { const x = a + (c - a) * k, y = b + (d - b) * k; return x > r.left && x < r.right && y > r.top && y < r.bottom; });
/** Are two rectangles less than m pixels apart? */
const near = (a, b, m) => a.left < b.right + m && a.right > b.left - m && a.top < b.bottom + m && a.bottom > b.top - m;

export class Labels {
  constructor(root) { this.root = root; this.pool = new Map(); this.point = {}; this.placed = []; this.rest = 0; this.top = 56; /* pixels kept free at the top */ }

  element(scene, id) {
    const key = `${scene}.${id}`;
    if (this.pool.has(key)) return this.pool.get(key);
    const given = LABELS[scene]?.[id], words = typeof given === 'string' ? { fr: given, en: given } : given;
    let label = null;
    if (words) {
      const sub = words.ly ? t({ fr: `${number(words.ly)} années-lumière`, en: `${number(words.ly)} light-years` }) : t(words.sub);
      const el = document.createElement('div'), [dx, dy] = words.reach ? words.reach.map((v) => v * (innerWidth < 760 ? 0.66 : 1)) : REACH;
      el.className = 'label';
      el.innerHTML = `<i></i><span>${t(words)}${sub ? `<small>${sub}</small>` : ''}</span>`;
      this.root.append(el);
      label = { el, dx, dy, side: -1, k: 0, goal: 0, line: el.firstChild, box: el.lastChild, w: el.lastChild.offsetWidth, h: el.lastChild.offsetHeight };
      label.line.style.width = `${Math.hypot(dx, dy)}px`;
    }
    this.pool.set(key, label);
    return label;
  }

  /** Puts the words on one side of the point: 0 right, 1 left, 2 and 3 the same but mirrored up and down. A reach of [0, y] centres them above it. */
  turn(l, side) {
    if (l.side === side) return;
    l.side = side;
    const [x, y] = this.reach(l, side), [left, top] = this.corner(l, x, y);
    l.line.style.transform = `rotate(${Math.atan2(y, x)}rad)`;
    l.box.style.transform = `translate(${left}px, ${top}px)`;
    l.box.style.textAlign = x > 0 ? 'left' : x < 0 ? 'right' : 'center';
  }

  /** Top left corner of the words, for a line that ends at (x, y). */
  corner(l, x, y) { return x ? [x > 0 ? x + 4 : x - 4 - l.w, y - l.h / 2] : [-l.w / 2, y < 0 ? y - l.h - 2 : y + 2]; }

  reach(l, side) { return [side % 2 ? -l.dx : l.dx, side > 1 ? -l.dy : l.dy]; }

  /**
   * Finds a side for every name, one after the other. A name without room costs 3, a line that crosses another name 1, a name that moves 0.1.
   * Modes: 0, names stay where they are as long as there is room; 1, they also move to untangle the lines; 2, all start afresh, away from the others.
   */
  lay(points, busy, w, h, mode) {
    const boxes = [], middle = points.reduce((s, q) => s + q.x, 0) / points.length;
    let cost = 0;
    for (const { l, id, x, y, show } of points) {
      const sides = mode === 2 ? (x < middle ? [1, 3, 0, 2] : [0, 2, 1, 3]) : l.side < 0 ? [0, 1, 2, 3] : [l.side, 0, 1, 2, 3];
      let found = null, clean = false;
      for (const side of sides) {
        const [dx, dy] = this.reach(l, side), at = this.corner(l, dx, dy), left = x + at[0], top = y + at[1];
        const box = { l, id, show, side, left, right: left + l.w, top, bottom: top + l.h, line: [x, y, x + dx, y + dy] };
        if (box.left < 6 || box.right > w - 6 || box.top < this.top || box.bottom > h - 56 || busy.some((r) => near(box, r, 14)) || boxes.some((r) => near(box, r, 3))) continue;
        clean = !boxes.some((r) => through(r, box) || through(box, r) || cross(r.line, box.line));
        if (clean || !found) found = box;
        if (clean || (mode === 0 && l.side >= 0)) break;
      }
      if (found) boxes.push(found);
      cost += found ? (clean ? 0 : 1) + (l.side >= 0 && found.side !== l.side ? 0.1 : 0) : 3;
    }
    return { boxes, cost };
  }

  /** `busy` lists the rectangles of the texts on screen: labels stay out of them. */
  update(engine, busy, visible = 1) {
    for (const l of this.pool.values()) if (l) l.goal = 0;
    const w = engine.width, h = engine.height, points = [];
    for (const a of engine.anchors()) {
      const l = a.show * visible > 0.01 && this.element(engine.frontId, a.id);
      if (!l) continue;
      const { x, y, front } = engine.project(a.at, this.point);
      if (!front || x < 8 || x > w - 8 || y < this.top + 8 || y > h - 60) continue;
      l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      points.push({ l, id: a.id, x, y, show: a.show * visible, far: Math.abs(x - w / 2) });
    }
    let best = this.lay(points, busy, w, h, 0);
    const now = performance.now();
    if (best.cost >= 1 && points.length > 1 && now > this.rest) { // look for a better layout, but not too often: names have to stay calm
      this.rest = now + 1500;
      for (const order of ORDERS) for (const mode of [1, 2]) {
        const other = this.lay([...points].sort(order), busy, w, h, mode);
        if (other.cost < best.cost) best = other;
      }
    }
    this.placed = best.boxes;
    for (const b of best.boxes) { this.turn(b.l, b.side); b.l.goal = b.show; }
    for (const l of this.pool.values()) {
      if (!l) continue;
      if (l.k === 0 && l.goal === 0) { l.side = -1; continue; } // out of sight: free to come back on any side
      l.k += (l.goal - l.k) * 0.2;
      if (Math.abs(l.goal - l.k) < 0.004) l.k = l.goal;
      l.el.style.opacity = Math.min(l.k, visible).toFixed(3);
    }
  }

  /** New words for one label, for instance the name of the visitor's star. */
  rename(scene, id, words) { LABELS[scene][id] = words; const key = `${scene}.${id}`; this.pool.get(key)?.el.remove(); this.pool.delete(key); }

  clear() { this.root.replaceChildren(); this.pool.clear(); }
}
