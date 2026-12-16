/*
	soak.mjs
	--------

	Headless traffic soak test: runs the sim for a long stretch of simulated time and
	checks that cars never overlap and nothing stays stuck.

	node city/test/soak.mjs [minutes=10] [docW=1400] [posts=6] [seed=1]
*/

import { computeLayout } from '../src/layout.js';
import { buildNetwork } from '../src/roads.js';
import { Traffic } from '../src/traffic.js';
import { CFG } from '../src/config.js';

const minutes = +(process.argv[2] || 10);
const docW = +(process.argv[3] || 1400);
const posts = +(process.argv[4] || 6);
const seed = +(process.argv[5] || 1);
const density = process.argv[6] ? +process.argv[6] : CFG.density;
const cfg = { ...CFG, density, maxCars: 400 };

// dummy page: a centred column of posts with random heights
let y = 260;
const boxes = [];
for (let i = 0; i < posts; i++) {
	const h = 200 + ((i * 7919 + seed * 104729) % 500);
	const w = Math.min(680, docW - 40);
	boxes.push({ x: (docW - w) / 2, y, w, h });
	y += h + 170;
}
const docH = y + 100;

const layout = computeLayout({ docW, docH, boxes }, cfg);
const net = buildNetwork(layout, cfg);
const carTypes = [26, 31, 33, 35, 36, 38, 40].map(len => ({ len, wid: 15 }));
const tr = new Traffic(net, carTypes, { seed, cfg });
tr.populate();

console.log(`doc ${docW}x${docH}, lanes ${net.lanes.length}, inters ${net.inters.length}, movements ${net.movements.length}, target ${tr.target}, start ${tr.cars.length}`);

// oriented-rectangle overlap (SAT)
function corners(c) {
	tr._p; const hx = c.hx, hy = c.hy, nx = -hy, ny = hx;
	const l = c.len / 2 - 0.5, w = c.wid / 2 - 0.5;
	return [
		[c.x + hx * l + nx * w, c.y + hy * l + ny * w],
		[c.x + hx * l - nx * w, c.y + hy * l - ny * w],
		[c.x - hx * l - nx * w, c.y - hy * l - ny * w],
		[c.x - hx * l + nx * w, c.y - hy * l + ny * w],
	];
}
function overlap(a, b) {
	const A = corners(a), B = corners(b);
	for (const P of [A, B]) {
		for (let i = 0; i < 4; i++) {
			const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % 4];
			const nx = y2 - y1, ny = x1 - x2;
			let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
			for (const [x, y] of A) { const d = x * nx + y * ny; amin = Math.min(amin, d); amax = Math.max(amax, d); }
			for (const [x, y] of B) { const d = x * nx + y * ny; bmin = Math.min(bmin, d); bmax = Math.max(bmax, d); }
			if (amax < bmin || bmax < amin) return false;
		}
	}
	return true;
}

const dt = 1 / 60;
const steps = Math.round(minutes * 60 / dt);
const still = new Map();		// car id -> seconds stationary
let overlaps = 0, worstStill = 0, worstStillCar = null;
const firstOverlaps = [];
let countSum = 0, countN = 0;
const t0 = Date.now();

for (let i = 0; i < steps; i++) {
	tr.step(dt);

	for (const c of tr.cars) {
		const t = c.v < 1 ? (still.get(c.id) || 0) + dt : 0;
		still.set(c.id, t);
		if (t > worstStill) { worstStill = t; worstStillCar = c; }
	}

	// collision check twice a second
	if (i % 30 === 0) {
		tr.updatePoses();
		const cs = tr.cars;
		for (let a = 0; a < cs.length; a++)
			for (let b = a + 1; b < cs.length; b++) {
				const A = cs[a], B = cs[b];
				if (Math.abs(A.x - B.x) > 45 || Math.abs(A.y - B.y) > 45) continue;
				if (overlap(A, B)) {
					overlaps++;
					if (firstOverlaps.length < 5) firstOverlaps.push(`t=${tr.time.toFixed(1)} #${A.id} ${A.seg.kind}${A.seg.id}(${A.seg.type || ''}) s=${A.s.toFixed(1)} vs #${B.id} ${B.seg.kind}${B.seg.id}(${B.seg.type || ''}) s=${B.s.toFixed(1)}`);
				}
			}
		countSum += cs.length; countN++;
	}

	if (i % (60 * 60) === 0 && i) {
		const stuck = [...still.values()].filter(t => t > 15).length;
		console.log(`  t=${(tr.time / 60).toFixed(0)}min cars=${tr.cars.length} spawned=${tr.stats.spawned} left=${tr.stats.despawned} rerouted=${tr.stats.rerouted} stuck>15s=${stuck} overlaps=${overlaps}`);
	}
}

const ms = Date.now() - t0;
console.log(`done: ${minutes} sim-min in ${ms} ms (${(ms / steps * 1000).toFixed(1)} us/step, avg ${(countSum / countN).toFixed(0)} cars)`);
console.log(`overlaps: ${overlaps}`);
firstOverlaps.forEach(s => console.log('   ', s));
console.log(`longest stationary: ${worstStill.toFixed(1)}s (car #${worstStillCar?.id} on ${worstStillCar?.seg?.kind} ${worstStillCar?.seg?.id})`);
const stuckNow = tr.cars.filter(c => (still.get(c.id) || 0) > 15);
console.log(`stuck >15s at end: ${stuckNow.length}`);
process.exit(overlaps || stuckNow.length ? 1 : 0);
