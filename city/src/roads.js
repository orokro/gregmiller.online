/*
	roads.js
	--------

	Builds the lane graph from the city plan. Pure data, page coordinates (y down).

	- Lane: one direction of one street between two intersections (or between an
	  intersection and the edge of the city). Cars drive on the right. Streets can have
	  different widths (the layout solver widens or narrows them); a street is always
	  2 lanes, so its lanes are half its width.
	- Intersection: where an avenue (vertical) crosses a street (horizontal). Its box is the
	  crossing plus the stop-line setback on every side, split into 4 quadrant cells.
	- Movement: a path through an intersection from one incoming lane to one outgoing lane
	  (straight, right or left; no U-turns). Turns are quarter ellipses tangent to both lanes
	  (circles when both streets are the same width), so a turn always meets both lanes
	  exactly. Each movement knows which cells it sweeps (with the car's width) and over what
	  stretch of its length; that's what the traffic sim reserves.
*/

import { CFG } from './config.js';

const TAB_N = 24;


/**
 * Makes a straight segment (lane or straight movement).
 */
function straight(ax, ay, bx, by) {
	const dx = bx - ax, dy = by - ay;
	const len = Math.hypot(dx, dy) || 1e-6;
	return { shape: 'line', ax, ay, bx, by, dx: dx / len, dy: dy / len, len };
}


/**
 * Quarter-ellipse turn from P (heading dIn) to Q (heading dOut).
 * With Q - P = a*dIn + b*dOut, centre O = P + b*dOut and
 *   point(t) = O - b*dOut*cos(t) + a*dIn*sin(t),  t in [0, pi/2]
 */
function turn(P, dIn, Q, dOut) {
	const qx = Q.x - P.x, qy = Q.y - P.y;
	const a = qx * dIn.x + qy * dIn.y;
	const b = qx * dOut.x + qy * dOut.y;
	const seg = {
		shape: 'ell',
		ax: P.x, ay: P.y, bx: Q.x, by: Q.y,
		a, b,
		dInX: dIn.x, dInY: dIn.y, dOutX: dOut.x, dOutY: dOut.y,
		ox: P.x + b * dOut.x, oy: P.y + b * dOut.y,
	};
	// arc-length table so cars move at an even speed along it
	const tab = new Float32Array(TAB_N + 1);
	let px = P.x, py = P.y, acc = 0;
	const p = { x: 0, y: 0, hx: 0, hy: 0 };
	for (let i = 1; i <= TAB_N; i++) {
		ellAt(seg, (i / TAB_N) * Math.PI / 2, p);
		acc += Math.hypot(p.x - px, p.y - py);
		tab[i] = acc;
		px = p.x; py = p.y;
	}
	seg.tab = tab;
	seg.len = acc;
	seg.rmin = Math.min(a * a / b, b * b / a);
	return seg;
}


function ellAt(seg, t, out) {
	const c = Math.cos(t), s = Math.sin(t);
	out.x = seg.ox - seg.b * seg.dOutX * c + seg.a * seg.dInX * s;
	out.y = seg.oy - seg.b * seg.dOutY * c + seg.a * seg.dInY * s;
	const hx = seg.b * seg.dOutX * s + seg.a * seg.dInX * c;
	const hy = seg.b * seg.dOutY * s + seg.a * seg.dInY * c;
	const l = Math.hypot(hx, hy) || 1;
	out.hx = hx / l;
	out.hy = hy / l;
	return out;
}


/**
 * Point and heading at distance s along a segment.
 *
 * @param {Object} seg - lane or movement
 * @param {number} s - distance from the start (clamped)
 * @param {{x:number,y:number,hx:number,hy:number}} out
 */
export function pointAt(seg, s, out) {

	const d = Math.min(Math.max(s, 0), seg.len);
	if (seg.shape === 'line') {
		out.x = seg.ax + seg.dx * d;
		out.y = seg.ay + seg.dy * d;
		out.hx = seg.dx;
		out.hy = seg.dy;
		return out;
	}

	// invert the arc-length table
	const tab = seg.tab;
	let lo = 0, hi = TAB_N;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (tab[mid] < d) lo = mid; else hi = mid;
	}
	const span = tab[hi] - tab[lo] || 1;
	const f = lo + (d - tab[lo]) / span;
	return ellAt(seg, (f / TAB_N) * Math.PI / 2, out);
}


/**
 * Builds the lane graph.
 *
 * @param {ReturnType<import('./layout.js').computeLayout>} layout
 * @param {Object} [opts]
 * @param {Object} [opts.cfg] - scaled config (defaults to layout.cfg)
 * @param {number} [opts.carLen] - longest car, px
 * @param {number} [opts.carWid] - widest car, px
 */
export function buildNetwork(layout, { cfg = layout.cfg || CFG, carLen = 0, carWid = 0 } = {}) {

	// the biggest car the reservations have to cover
	const car = {
		halfL: (carLen || cfg.lane * 1.5) / 2 + 1,
		halfW: (carWid || cfg.lane * 0.6) / 2 + 1,
	};

	const { bounds, hStreets, vStreets, span } = layout;
	const sb = cfg.setback;

	const lanes = [];
	const inters = [];
	const movements = [];

	const addLane = (ax, ay, bx, by, from, to, w) => {
		const lane = straight(ax, ay, bx, by);
		Object.assign(lane, {
			id: lanes.length, kind: 'lane', w,
			from, to,				// intersections (null = city edge)
			cars: [],
			outMovs: [],			// movements leaving from this lane's end
			incoming: 0,			// length reserved by cars granted a movement into this lane
		});
		lanes.push(lane);
		return lane;
	};

	const inSpan = k => k >= span[0] && k <= span[1];

	// ---- intersections ----
	const interAt = {};
	vStreets.forEach((av, c) => {
		hStreets.forEach((st, k) => {
			if (!inSpan(k)) return;
			const it = {
				id: inters.length,
				cx: av.x, cy: st.y,
				hx: av.w / 2 + sb,			// half extents incl. setback
				hy: st.w / 2 + sb,
				inLanes: [],
				holders: [new Map(), new Map(), new Map(), new Map()],	// car -> movement it holds the cell for
				movements: [],
			};
			inters.push(it);
			interAt[`${k},${c}`] = it;
		});
	});

	// ---- streets (horizontal) ----
	hStreets.forEach((st, k) => {
		const Lw = st.w / 2;
		const stops = [{ x: bounds.x0, it: null }];
		if (inSpan(k)) {
			vStreets.forEach((av, c) => {
				const it = interAt[`${k},${c}`];
				stops.push({ x: av.x - it.hx, it });
				stops.push({ x: av.x + it.hx, it });
			});
		}
		stops.push({ x: bounds.x1, it: null });

		for (let i = 0; i < stops.length; i += 2) {
			const a = stops[i], b = stops[i + 1];
			if (b.x - a.x < 2) continue;
			// eastbound (+x) on the south side (+y, page coords), westbound on the north side
			addLane(a.x, st.y + Lw / 2, b.x, st.y + Lw / 2, a.it, b.it, Lw);
			addLane(b.x, st.y - Lw / 2, a.x, st.y - Lw / 2, b.it, a.it, Lw);
		}
	});

	// ---- avenues (vertical), between consecutive streets in the span ----
	vStreets.forEach((av, c) => {
		const Lw = av.w / 2;
		for (let k = span[0]; k < span[1]; k++) {
			const top = interAt[`${k},${c}`];
			const bot = interAt[`${k + 1},${c}`];
			const y0 = top.cy + top.hy;
			const y1 = bot.cy - bot.hy;
			if (y1 - y0 < 2) continue;
			// southbound (+y) on the west side, northbound on the east side
			addLane(av.x - Lw / 2, y0, av.x - Lw / 2, y1, top, bot, Lw);
			addLane(av.x + Lw / 2, y1, av.x + Lw / 2, y0, bot, top, Lw);
		}
	});

	// ---- movements ----
	for (const lane of lanes)
		if (lane.to) lane.to.inLanes.push(lane);

	for (const it of inters) {
		const outLanes = lanes.filter(l => l.from === it);
		for (const inL of it.inLanes) {
			for (const outL of outLanes) {

				if (inL.dx === -outL.dx && inL.dy === -outL.dy)
					continue;		// no U-turns

				const cross = inL.dx * outL.dy - inL.dy * outL.dx;		// > 0: right turn (y down)
				const type = Math.abs(cross) < 1e-6 ? 'straight' : (cross > 0 ? 'right' : 'left');

				let mv;
				if (type === 'straight') {
					// lanes on either side line up only if the street width doesn't change across
					mv = straight(inL.bx, inL.by, outL.ax, outL.ay);
				} else {
					mv = turn(
						{ x: inL.bx, y: inL.by }, { x: inL.dx, y: inL.dy },
						{ x: outL.ax, y: outL.ay }, { x: outL.dx, y: outL.dy },
					);
				}

				Object.assign(mv, {
					id: movements.length, kind: 'mov', type,
					inter: it, inLane: inL, outLane: outL,
					cars: [],
					vmax: mv.shape === 'ell' ? Math.sqrt(cfg.latAccel * mv.rmin) : Infinity,
				});
				mv.cells = sweepCells(mv, it, car.halfW, car.halfL);
				movements.push(mv);
				it.movements.push(mv);
				inL.outMovs.push(mv);
			}
		}
	}

	return { lanes, inters, movements, sources: lanes.filter(l => !l.from), cfg };
}


/**
 * Works out which quadrant cells of the intersection a car on this movement covers, and for
 * which stretch of the car's (centre) progress along the movement. The whole body is swept:
 * front to rear, full width, including while it's still half on the approach lane or already
 * half on the exit lane, because a car can be longer than a cell.
 *
 * @param {Object} mv
 * @param {Object} it
 * @param {number} halfW - half the widest car's width
 * @param {number} halfL - half the longest car's length
 * @returns {Array<{cell:number, enter:number, exit:number}>}
 */
function sweepCells(mv, it, halfW, halfL) {

	const p = { x: 0, y: 0, hx: 0, hy: 0 };
	const span = new Map();
	const step = 2;
	const along = [-1, -0.5, 0, 0.5, 1].map(f => f * halfL);
	const across = [-halfW, 0, halfW];

	for (let s = -halfL; s <= mv.len + halfL + 0.001; s += step) {

		// centre point, extended straight along the lanes before/after the movement
		if (s < 0) {
			p.x = mv.ax + mv.inLane.dx * s; p.y = mv.ay + mv.inLane.dy * s;
			p.hx = mv.inLane.dx; p.hy = mv.inLane.dy;
		} else if (s > mv.len) {
			const o = s - mv.len;
			p.x = mv.bx + mv.outLane.dx * o; p.y = mv.by + mv.outLane.dy * o;
			p.hx = mv.outLane.dx; p.hy = mv.outLane.dy;
		} else {
			pointAt(mv, s, p);
		}

		for (const a of along) {
			for (const c of across) {
				const x = p.x + p.hx * a - p.hy * c;
				const y = p.y + p.hy * a + p.hx * c;
				const lx = x - it.cx, ly = y - it.cy;
				if (Math.abs(lx) > it.hx || Math.abs(ly) > it.hy)
					continue;
				const cell = (lx < 0 ? 0 : 1) + (ly < 0 ? 0 : 2);
				const e = span.get(cell);
				if (e) e.exit = s;
				else span.set(cell, { enter: s, exit: s });
			}
		}
	}

	return [...span.entries()].map(([cell, e]) => ({ cell, enter: e.enter, exit: e.exit }));
}
