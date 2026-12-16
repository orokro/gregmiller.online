/*
	roads.js
	--------

	Builds the lane graph from the city plan. Pure data, page coordinates (y down).

	- Lane: one direction of one street between two intersections (or between an
	  intersection and the edge of the city). Cars drive on the right.
	- Intersection: where a vertical street meets a horizontal one. Its box is the street
	  crossing plus the stop-line setback on every side, split into 4 quadrant cells.
	- Movement: a path through an intersection from one incoming lane to one outgoing lane
	  (straight, right or left; no U-turns). Turns are exact quarter circles tangent to both
	  lanes, so the turn radius always matches the lanes it joins. Each movement knows which
	  cells it sweeps (with the car's width) and over what stretch of its length, which is
	  what the traffic sim reserves.
*/

import { CFG } from './config.js';

const SQRT2 = Math.SQRT2;

/**
 * Makes a straight segment (lane or straight movement).
 */
function straight(ax, ay, bx, by) {
	const dx = bx - ax, dy = by - ay;
	const len = Math.hypot(dx, dy);
	return {
		shape: 'line',
		ax, ay, bx, by,
		dx: dx / len, dy: dy / len,
		len,
	};
}

/**
 * Point and heading at distance s along a segment.
 *
 * @param {Object} seg - lane or movement
 * @param {number} s - distance from the start (clamped)
 * @param {{x:number,y:number,hx:number,hy:number}} out
 */
export function pointAt(seg, s, out) {

	const t = Math.min(Math.max(s, 0), seg.len);
	if (seg.shape === 'line') {
		out.x = seg.ax + seg.dx * t;
		out.y = seg.ay + seg.dy * t;
		out.hx = seg.dx;
		out.hy = seg.dy;
		return out;
	}

	// quarter arc: start at P heading dIn, centre O = P + r*dOut
	const th = (t / seg.len) * (Math.PI / 2);
	const c = Math.cos(th), sn = Math.sin(th);
	out.x = seg.ox + seg.r * (-seg.dOutX * c + seg.dInX * sn);
	out.y = seg.oy + seg.r * (-seg.dOutY * c + seg.dInY * sn);
	out.hx = seg.dOutX * sn + seg.dInX * c;
	out.hy = seg.dOutY * sn + seg.dInY * c;
	return out;
}

/**
 * Builds the lane graph.
 *
 * @param {ReturnType<import('./layout.js').computeLayout>} layout
 * @param {Object} [cfg]
 */
export function buildNetwork(layout, cfg = CFG) {

	const { bounds, hStreets, vStreets } = layout;
	const L = cfg.lane;
	const h = L;						// half a street (2 lanes)
	const sb = cfg.setback;
	const edge = h + sb;				// distance from intersection centre to its stop lines

	const lanes = [];
	const inters = [];
	const movements = [];

	const addLane = (ax, ay, bx, by, from, to) => {
		const lane = straight(ax, ay, bx, by);
		Object.assign(lane, {
			id: lanes.length, kind: 'lane',
			from, to,				// intersections (null = city edge)
			cars: [],
			outMovs: [],			// movements leaving from this lane's end
			incoming: 0,			// length reserved by cars that were granted a movement into this lane
		});
		lanes.push(lane);
		return lane;
	};

	// ---- intersections ----
	const interAt = {};				// `${k},${c}` -> intersection
	vStreets.forEach((vx, c) => {
		hStreets.forEach((hy, k) => {
			const it = {
				id: inters.length,
				cx: vx, cy: hy,
				half: edge,
				inLanes: [],
				holders: [new Set(), new Set(), new Set(), new Set()],	// cars holding each quadrant
				movements: [],
				requests: [],
			};
			inters.push(it);
			interAt[`${k},${c}`] = it;
		});
	});

	// ---- horizontal streets ----
	hStreets.forEach((hy, k) => {

		// x stops: city edge, then the near and far stop lines of each intersection
		const stops = [{ x: bounds.x0, it: null }];
		vStreets.forEach((vx, c) => {
			stops.push({ x: vx - edge, it: interAt[`${k},${c}`] });
			stops.push({ x: vx + edge, it: interAt[`${k},${c}`] });
		});
		stops.push({ x: bounds.x1, it: null });

		// pairs (0,1), (2,3), ...: each pair is a stretch of road between two stops
		for (let i = 0; i < stops.length; i += 2) {
			const a = stops[i], b = stops[i + 1];
			// eastbound (heading +x) drives on the south side (+y, page coords)
			addLane(a.x, hy + L / 2, b.x, hy + L / 2, a.it, b.it);
			// westbound on the north side
			addLane(b.x, hy - L / 2, a.x, hy - L / 2, b.it, a.it);
		}
	});

	// ---- vertical streets (between consecutive horizontal streets) ----
	vStreets.forEach((vx, c) => {
		for (let k = 0; k < hStreets.length - 1; k++) {
			const top = interAt[`${k},${c}`];
			const bot = interAt[`${k + 1},${c}`];
			const y0 = hStreets[k] + edge;
			const y1 = hStreets[k + 1] - edge;
			if (y1 - y0 < 2)
				continue;
			// southbound (+y) drives on the west side
			addLane(vx - L / 2, y0, vx - L / 2, y1, top, bot);
			// northbound on the east side
			addLane(vx + L / 2, y1, vx + L / 2, y0, bot, top);
		}
	});

	// ---- movements ----
	for (const lane of lanes)
		if (lane.to)
			lane.to.inLanes.push(lane);

	for (const it of inters) {
		const outLanes = lanes.filter(l => l.from === it);
		for (const inL of it.inLanes) {
			for (const outL of outLanes) {

				// no U-turns
				if (inL.dx === -outL.dx && inL.dy === -outL.dy)
					continue;

				const cross = inL.dx * outL.dy - inL.dy * outL.dx;		// > 0: right turn (y down)
				const type = cross === 0 ? 'straight' : (cross > 0 ? 'right' : 'left');

				let mv;
				if (type === 'straight') {
					mv = straight(inL.bx, inL.by, outL.ax, outL.ay);
				} else {
					// quarter circle tangent to both lanes: Q - P = r (dIn + dOut)
					const qx = outL.ax - inL.bx, qy = outL.ay - inL.by;
					const r = Math.hypot(qx, qy) / SQRT2;
					mv = {
						shape: 'arc',
						ax: inL.bx, ay: inL.by, bx: outL.ax, by: outL.ay,
						r,
						dInX: inL.dx, dInY: inL.dy, dOutX: outL.dx, dOutY: outL.dy,
						ox: inL.bx + r * outL.dx, oy: inL.by + r * outL.dy,
						len: r * Math.PI / 2,
					};
				}

				Object.assign(mv, {
					id: movements.length, kind: 'mov', type,
					inter: it, inLane: inL, outLane: outL,
					cars: [],
					vmax: mv.shape === 'arc' ? Math.sqrt(cfg.latAccel * mv.r) : Infinity,
				});
				mv.cells = sweepCells(mv, it, cfg);
				movements.push(mv);
				it.movements.push(mv);
				inL.outMovs.push(mv);
			}
		}
	}

	return { lanes, inters, movements, sources: lanes.filter(l => !l.from), cfg };
}


/**
 * Works out which quadrant cells of the intersection a movement sweeps, and from where to
 * where along its length (car width included). Used to reserve and progressively release
 * the intersection.
 *
 * @returns {Array<{cell:number, enter:number, exit:number}>}
 */
function sweepCells(mv, it, cfg) {

	const halfW = cfg.lane * 0.36;			// ~ half a car width, plus a little
	const p = { x: 0, y: 0, hx: 0, hy: 0 };
	const span = new Map();					// cell -> {enter, exit}
	const step = 2;

	for (let s = 0; s <= mv.len + 0.001; s += step) {
		pointAt(mv, s, p);
		// sample across the car's width
		for (const off of [-halfW, 0, halfW]) {
			const x = p.x - p.hy * off;
			const y = p.y + p.hx * off;
			const lx = x - it.cx, ly = y - it.cy;
			if (Math.abs(lx) > it.half || Math.abs(ly) > it.half)
				continue;
			const cell = (lx < 0 ? 0 : 1) + (ly < 0 ? 0 : 2);
			const e = span.get(cell);
			if (e) { e.exit = s; }
			else span.set(cell, { enter: s, exit: s });
		}
	}

	return [...span.entries()].map(([cell, e]) => ({ cell, enter: e.enter, exit: e.exit }));
}
