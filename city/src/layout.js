/*
	layout.js
	---------

	Turns the page (the city's frame + the content boxes) into a city plan: streets and blocks.
	Pure data, page coordinates (x right, y down, CSS px). No three.js in here.

	The rules:
	- The buildings around each post stick out past it by 20-80% of their roof depth
	  (never fully hidden, never far enough out to show their backs).
	- The top row, bottom row and the outermost left/right columns are cut by the frame
	  edges, so their backs are never on screen and the city reads as continuing past the page.
	- The outer columns only have buildings facing their avenue (no corner rows), and the top
	  and bottom rows only face their street.

	          top row (cropped by the page top), faces down
	  =====================================================   street
	  R  |  L R  |  UUUUUUUUUUUUU  |  L R  |  L               <- edge column (cropped), extra
	  R  |  L R  |  L [ post ] R   |  L R  |  L                  back-to-back columns on wide
	  R  |  L R  |  DDDDDDDDDDDDD  |  L R  |  L                  screens, the post's block
	  =====================================================
	          ...                                bottom row (cropped by the page bottom), faces up

	Every gap (post -> frame edge, post -> post) is a run of pieces whose sizes are solved to
	fill it exactly, sharing any difference from the default sizes between:
	  1. where the frame edge cuts the edge row (edgeRange)
	  2. street / avenue widths (streetRange)                       - lever 2
	  3. depth of extra back-to-back columns/rows (doubleRange)
	  4. how far the post's buildings stick out (marginRange)       - lever 3
	Extra back-to-back columns/rows are added when a gap is too big. If nothing fits, a global
	scale for everything is tried (scaleRange)                       - lever 4
	Building counts per row just follow from the lengths                - lever 1
	On a side too narrow for an avenue (phones), the post's block simply runs past the edge.
*/

import { CFG, scaledConfig } from './config.js';

const KIT_D = 3.27;


/**
 * Solver ranges at a given (scaled) config.
 */
function params(cfg) {
	const D = KIT_D * cfg.kitScale;
	const S = 2 * cfg.lane;
	const r = (def, [lo, hi]) => ({ def, min: lo, max: hi });
	return {
		D,
		S: r(S, cfg.streetRange.map(v => v * S)),
		m: r(D * cfg.marginDefault, cfg.marginRange.map(v => v * D)),
		e: r(D * cfg.edgeDefault, cfg.edgeRange.map(v => v * D)),
		d2: r(2 * D, cfg.doubleRange.map(v => v * 2 * D)),
	};
}


/**
 * Fills length G with the given pieces, each staying within its range. The difference from
 * the defaults is shared out in proportion to how much room each piece has in that direction
 * (weighted, so streets give a bit more than margins), which keeps every piece as close to
 * its default as it can and both sides of the page looking alike.
 *
 * @param {number} G
 * @param {Array<{key:string, def:number, min:number, max:number, count:number, weight?:number}>} vars
 * @returns {{vals:Object, err:number, cost:number}}
 */
function distribute(G, vars) {

	const vals = {};
	for (const v of vars) vals[v.key] = v.def;
	let delta = G;
	for (const v of vars) delta -= v.def * v.count;

	// a few passes: share delta by remaining room until it's used up or everything is pinned
	for (let pass = 0; pass < 4 && Math.abs(delta) > 0.01; pass++) {
		let room = 0;
		for (const v of vars) {
			if (!v.count) continue;
			const r = delta > 0 ? v.max - vals[v.key] : vals[v.key] - v.min;
			room += Math.max(0, r) * v.count * (v.weight || 1);
		}
		if (room <= 1e-6) break;
		const f = Math.min(1, Math.abs(delta) / room);
		let used = 0;
		for (const v of vars) {
			if (!v.count) continue;
			const r = delta > 0 ? v.max - vals[v.key] : vals[v.key] - v.min;
			const take = Math.max(0, r) * f * (v.weight || 1);
			const t = Math.min(Math.max(0, r), take);
			vals[v.key] += Math.sign(delta) * t;
			used += t * v.count;
		}
		delta -= Math.sign(delta) * used;
	}

	let cost = 0;
	for (const v of vars)
		if (v.count) cost += v.count * Math.abs(vals[v.key] - v.def) / Math.max(1, v.max - v.min);
	return { vals, err: Math.abs(delta), cost };
}


/**
 * Solves one gap.
 *
 * 'edge':    post | m | S | (d2 | S) x n | e  | frame edge
 * 'between': post | m | S | (d2 | S) x n | m  | post
 */
function solveGap(G, P, kind, all = null) {

	let best = null;
	for (let n = 0; n <= 12; n++) {

		const vars = kind === 'edge'
			? [
				{ key: 'e', ...P.e, count: 1, weight: 1.2 },
				{ key: 'S', ...P.S, count: n + 1, weight: 1 },
				{ key: 'd2', ...P.d2, count: n, weight: 0.6 },
				{ key: 'm', ...P.m, count: 1, weight: 0.5 },
			]
			: [
				{ key: 'S', ...P.S, count: n + 1, weight: 1 },
				{ key: 'd2', ...P.d2, count: n, weight: 0.6 },
				{ key: 'm', ...P.m, count: 2, weight: 0.5 },
			];

		const r = distribute(G, vars);
		r.n = n;
		if (all) all.push(r);
		const ok = r.err < 0.5;
		if (ok && (!best || best.err >= 0.5 || r.cost + n * 0.05 < best.cost + best.n * 0.05)) best = r;
		else if (!ok && (!best || (best.err >= 0.5 && r.err < best.err))) best = r;

		// past this n everything only gets longer
		const minLen = vars.reduce((a, v) => a + v.min * v.count, 0);
		if (minLen > G) break;
	}
	return best;
}


/**
 * Narrow side: post block margin, then an avenue that runs off the frame edge (no buildings
 * beyond it). If there isn't even room to see a decent strip of avenue, returns null and the
 * post's block just runs past the edge.
 */
function cropped(G, P) {
	const S = P.S.def;
	if (G - P.m.min < 0.35 * S) return null;
	const m = Math.min(P.m.def, Math.max(P.m.min, G - S * 0.8));
	return { cropped: true, err: 0, n: 0, vals: { m, S, A: S, e: 0 } };
}


/**
 * Solves the left and right gaps together so both sides get the same number of avenues when
 * that works (otherwise each side just takes its own best).
 */
function solveSides(GL, GR, P, narrowMin) {
	const out = { left: null, right: null };
	const candL = [], candR = [];
	if (GL >= narrowMin) out.left = solveGap(GL, P, 'edge', candL);
	if (GR >= narrowMin) out.right = solveGap(GR, P, 'edge', candR);
	// a side too narrow for avenue + edge column: on both sides (symmetry), skip the side
	// buildings and let the avenue run off the edge of the frame
	if (!out.left || !out.right) return { left: cropped(GL, P), right: cropped(GR, P) };

	let best = null;
	for (const l of candL) {
		if (l.err >= 0.5) continue;
		const r = candR.find(c => c.n === l.n && c.err < 0.5);
		if (!r) continue;
		const cost = l.cost + r.cost + l.n * 0.1;
		if (!best || cost < best.cost) best = { cost, l, r };
	}
	if (best) { out.left = best.l; out.right = best.r; }
	return out;
}


/**
 * Builds the city plan.
 *
 * @param {Object} page
 * @param {{x0:number,y0:number,x1:number,y1:number}} page.frame - the area the city fills (page coords)
 * @param {Array<{x:number,y:number,w:number,h:number}>} page.boxes - content boxes, page coords
 * @param {Object} [baseCfg]
 */
export function computeLayout({ frame, boxes }, baseCfg = CFG) {

	let sorted = [...boxes].filter(b => b.w > 0 && b.h > 0).sort((a, b) => a.y - b.y);
	if (!sorted.length) {
		const cx = (frame.x0 + frame.x1) / 2, cy = (frame.y0 + frame.y1) / 2;
		sorted = [{ x: cx - 100, y: cy - 100, w: 200, h: 200 }];
	}

	const px0 = Math.min(...sorted.map(b => b.x));
	const px1 = Math.max(...sorted.map(b => b.x + b.w));
	const last = sorted[sorted.length - 1];

	const gaps = {
		left: px0 - frame.x0,
		right: frame.x1 - px1,
		top: sorted[0].y - frame.y0,
		bottom: frame.y1 - (last.y + last.h),
		between: sorted.slice(1).map((b, i) => b.y - (sorted[i].y + sorted[i].h)),
	};

	// ---- solve every gap at a given scale ----
	const solveAll = (k) => {
		const cfg = scaledConfig(baseCfg, k);
		const P = params(cfg);
		const narrowMin = P.m.min + P.S.min + P.e.min;
		const narrow = { narrow: true, err: 0, n: 0, vals: { m: 0 } };
		const sides = solveSides(gaps.left, gaps.right, P, narrowMin);
		const sol = {
			left: sides.left || narrow,
			right: sides.right || narrow,
			top: solveGap(gaps.top, P, 'edge'),
			bottom: solveGap(gaps.bottom, P, 'edge'),
			between: gaps.between.map(G => solveGap(G, P, 'between')),
		};
		const err = [sol.left, sol.right, sol.top, sol.bottom, ...sol.between].reduce((a, s) => a + s.err, 0);
		return { k, cfg, P, sol, err };
	};

	// lever 4: prefer scale 1, then the closest scale that makes everything fit
	const [kMin, kMax] = baseCfg.scaleRange;
	const ks = [1];
	for (let d = 0.05; d <= 0.6; d += 0.05) {
		if (1 - d >= kMin - 1e-6) ks.push(+(1 - d).toFixed(2));
		if (1 + d <= kMax + 1e-6) ks.push(+(1 + d).toFixed(2));
	}
	let pick = null;
	for (const k of ks) {
		const r = solveAll(k);
		if (r.err < 1) { pick = r; break; }
		if (!pick || r.err < pick.err) pick = r;
	}

	const { k, cfg, P, sol } = pick;
	const D = P.D;

	// ---------------------------------------------------------------- horizontal streets

	const hStreets = [];			// {y, w}, top to bottom
	const rows = [];				// full-width rows outside the avenue span: {y0, y1, faces}

	// top: walk up from the first post
	{
		const s = sol.top, v = s.vals;
		let cur = sorted[0].y - v.m;
		const st = [];
		for (let j = 0; j <= s.n; j++) {
			st.push({ y: cur - v.S / 2, w: v.S });
			cur -= v.S;
			if (j < s.n) {
				rows.push({ y0: cur - v.d2, y1: cur, faces: { up: true, down: true, left: false, right: false } });
				cur -= v.d2;
			}
		}
		rows.push({ y0: cur - D, y1: cur, faces: { up: false, down: true, left: false, right: false } });
		hStreets.push(...st.reverse());
	}
	const spanTop = hStreets.length - 1;

	// between posts: walk down from each post
	const postBand = [];
	sol.between.forEach((s, i) => {
		const v = s.vals;
		let cur = sorted[i].y + sorted[i].h + v.m;
		for (let j = 0; j <= s.n; j++) {
			hStreets.push({ y: cur + v.S / 2, w: v.S });
			cur += v.S;
			if (j < s.n) cur += v.d2;
		}
	});

	// bottom: walk down from the last post
	{
		const s = sol.bottom, v = s.vals;
		let cur = last.y + last.h + v.m;
		const spanBotIdx = hStreets.length;
		for (let j = 0; j <= s.n; j++) {
			hStreets.push({ y: cur + v.S / 2, w: v.S });
			cur += v.S;
			if (j < s.n) {
				rows.push({ y0: cur, y1: cur + v.d2, faces: { up: true, down: true, left: false, right: false } });
				cur += v.d2;
			}
		}
		rows.push({ y0: cur, y1: cur + D, faces: { up: true, down: false, left: false, right: false } });
		postBand.spanBot = spanBotIdx;
	}
	const spanBot = postBand.spanBot;

	// ---------------------------------------------------------------- avenues + columns

	const vStreets = [];			// {x, w}
	const cols = [];				// {x0, x1, faces}

	const sideCols = (s, dir) => {
		// dir -1: left side (walk left from the posts), +1: right side
		const out = [];
		if (s.narrow) return { out, inner: dir < 0 ? frame.x0 - 0.08 * D : frame.x1 + 0.08 * D };
		const v = s.vals;
		const inner = dir < 0 ? px0 - v.m : px1 + v.m;
		if (s.cropped) {
			vStreets.push({ x: inner + dir * v.A / 2, w: v.A });
			return { out, inner };
		}
		let cur = inner;
		for (let j = 0; j <= s.n; j++) {
			vStreets.push({ x: cur + dir * v.A / 2, w: v.A });
			cur += dir * v.A;
			if (j < s.n) {
				const a = cur, b = cur + dir * v.d2;
				out.push({ x0: Math.min(a, b), x1: Math.max(a, b), faces: { up: false, down: false, left: true, right: true } });
				cur = b;
			}
		}
		const a = cur, b = cur + dir * D;
		out.push({
			x0: Math.min(a, b), x1: Math.max(a, b),
			faces: { up: false, down: false, left: dir > 0, right: dir < 0 },
		});
		return { out, inner };
	};
	// the side solves call the street width S; on the sides it's an avenue
	for (const s of [sol.left, sol.right]) if (!s.narrow && !s.cropped) s.vals.A = s.vals.S;

	const L = sideCols(sol.left, -1);
	const R = sideCols(sol.right, 1);
	cols.push(...L.out.reverse());
	cols.push({ x0: L.inner, x1: R.inner, faces: { up: true, down: true, left: true, right: true }, center: true });
	cols.push(...R.out);
	vStreets.sort((a, b) => a.x - b.x);

	// ---------------------------------------------------------------- blocks

	const blocks = [];
	const wide = { x0: frame.x0 - D, x1: frame.x1 + D };

	for (const r of rows)
		blocks.push({ kind: 'row', rect: { x0: wide.x0, x1: wide.x1, y0: r.y0, y1: r.y1 }, faces: r.faces });

	for (let k2 = spanTop; k2 < spanBot; k2++) {
		const a = hStreets[k2], b = hStreets[k2 + 1];
		const y0 = a.y + a.w / 2, y1 = b.y - b.w / 2;
		if (y1 - y0 < 4) continue;
		for (const c of cols) {
			blocks.push({
				kind: c.center ? 'post' : 'column',
				rect: { x0: c.x0, x1: c.x1, y0, y1 },
				faces: c.faces,
			});
		}
	}

	const overscan = cfg.overscan;
	const yTop = Math.min(frame.y0, ...rows.map(r => r.y0));
	const yBot = Math.max(frame.y1, ...rows.map(r => r.y1));
	const bounds = { x0: frame.x0 - overscan, x1: frame.x1 + overscan, y0: yTop - 40, y1: yBot + 40 };

	return {
		k, cfg, D, frame, bounds,
		hStreets, vStreets,
		span: [spanTop, spanBot],
		blocks,
		solve: sol,
		err: pick.err,
	};
}
