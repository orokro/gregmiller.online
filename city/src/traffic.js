/*
	traffic.js
	----------

	Traffic simulation on the lane graph from roads.js. Pure data, no three.js, so it can be
	soak-tested headless (see city/test/soak.mjs).

	How it avoids the old problems:

	- Following: cars use the Intelligent Driver Model (IDM) against whatever is ahead of
	  them along their own route (next car in the lane, through the intersection, into the
	  exit lane). The move per tick is also hard-clamped to the gap, so cars can never
	  overlap, even with a bad frame time.

	- Intersections: each intersection is 4 quadrant cells. A car near the stop line asks for
	  its movement; it's granted only when every cell its path sweeps is free (or held by a
	  car ahead of it on the exact same path) AND its exit lane has room for it. It then
	  holds those cells and gives each one back as its rear bumper leaves it. Nobody waits
	  while holding anything, so two cars can't block each other inside an intersection.

	- Fairness: requests are served oldest-first, and a waiting car's cells are off-limits
	  to newer requests, so nobody starves. Cars that can't get into a full exit lane for a
	  while pick a different way out.

	- No pop-in: new cars appear only past the edges of the document or on stretches of
	  road that are off screen.
*/

import { CFG } from './config.js';
import { pointAt } from './roads.js';

/**
 * Small seeded PRNG (mulberry32).
 */
export function rng(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6D2B79F5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export class Traffic {

	/**
	 * @param {ReturnType<import('./roads.js').buildNetwork>} net
	 * @param {Array<{len:number, wid:number}>} carTypes - footprint of each car model, px
	 * @param {Object} [opts]
	 * @param {number} [opts.seed]
	 * @param {Object} [opts.cfg]
	 */
	constructor(net, carTypes, { seed = 1, cfg = CFG } = {}) {

		this.net = net;
		this.cfg = cfg;
		this.carTypes = carTypes;
		this.rand = rng(seed);

		this.cars = [];
		this.time = 0;
		this.nextId = 1;
		this._spawnT = 0;

		// visible page band; spawning avoids it (set by the renderer)
		this.view = { y0: -1e9, y1: -1e9 + 1 };

		const totalLen = net.lanes.reduce((a, l) => a + l.len, 0);
		this.target = Math.min(cfg.maxCars, Math.round(totalLen / 1000 * cfg.density));

		// stats for the HUD / soak test
		this.stats = { spawned: 0, despawned: 0, rerouted: 0 };

		this._p = { x: 0, y: 0, hx: 0, hy: 0 };
	}


	// ------------------------------------------------------------------ spawning

	/**
	 * Fills the city up to the target count, anywhere (used once, at load).
	 */
	populate() {
		let tries = 0;
		while (this.cars.length < this.target && tries++ < this.target * 20) {
			const lane = this.net.lanes[Math.floor(this.rand() * this.net.lanes.length)];
			this._spawnInside(lane);
		}
	}


	/**
	 * Makes a car object (not placed yet).
	 */
	_newCar() {
		const t = Math.floor(this.rand() * this.carTypes.length);
		const ct = this.carTypes[t];
		return {
			id: this.nextId++,
			type: t,
			len: ct.len,
			wid: ct.wid,
			v0: this.cfg.speed * (0.85 + this.rand() * 0.3),
			v: 0,
			seg: null,
			s: 0,
			next: null,			// movement it will take at the end of its lane (null: leaving the city)
			granted: false,
			reqT: -1,
			waitT: 0,
			held: null,			// [{it, cell, exit, mov, start}] cells it holds (can span two intersections)
			odo: 0,				// total distance driven (cell release is measured against it)
			reserved: 0,		// length it reserved in its exit lane
			reservedLane: null,
			x: 0, y: 0, hx: 1, hy: 0,
		};
	}


	/**
	 * Spawns a car at the start of a lane that begins past the city edge.
	 */
	_spawnAtSource(lane) {
		const car = this._newCar();
		const tail = lane.cars[0];
		const free = tail ? tail.s - tail.len / 2 : lane.len;
		if (free < car.len + this.cfg.minGap + 30)
			return false;
		car.v = tail ? Math.min(car.v0, tail.v + 10) : car.v0;
		this._place(car, lane, car.len / 2 + 1);
		return true;
	}


	/**
	 * Spawns a car at a random free spot along a lane.
	 */
	_spawnInside(lane) {
		const car = this._newCar();
		const s = car.len / 2 + this.rand() * (lane.len - car.len);
		if (lane.len < car.len * 3)
			return false;

		// keep a comfortable gap to both neighbours
		const need = this.cfg.minGap + car.v0 * this.cfg.headway;
		for (const o of lane.cars) {
			const gap = Math.abs(o.s - s) - (o.len + car.len) / 2;
			if (gap < need)
				return false;
		}
		// don't start inside a stop-line queue zone
		if (lane.to && lane.len - s < this.cfg.requestDist)
			return false;
		// ...or in the space at the start of the lane that's promised to cars coming through
		// the intersection behind (they were let in because that space was free)
		if (lane.from && s - car.len / 2 < lane.incoming + car.len * 2 + this.cfg.minGap)
			return false;

		car.v = car.v0 * 0.8;
		this._place(car, lane, s);
		return true;
	}


	/**
	 * Puts a car on a lane at distance s and picks where it goes next.
	 */
	_place(car, lane, s) {
		car.seg = lane;
		car.s = s;
		this._insertSorted(lane.cars, car);
		this._chooseNext(car);
		this.cars.push(car);
		this.stats.spawned++;
	}


	_insertSorted(arr, car) {
		let i = arr.length;
		while (i > 0 && arr[i - 1].s > car.s) i--;
		arr.splice(i, 0, car);
	}


	_remove(arr, car) {
		const i = arr.indexOf(car);
		if (i >= 0) arr.splice(i, 1);
	}


	/**
	 * Picks the movement a car takes at the end of its lane.
	 *
	 * @param {Object} car
	 * @param {Object} [avoid] - movement to avoid (when rerouting)
	 */
	_chooseNext(car, avoid = null) {

		const lane = car.seg;
		if (!lane.to) {
			car.next = null;
			return;
		}

		const w = this.cfg.turnWeights;
		let opts = lane.outMovs.filter(m => m !== avoid);
		if (avoid)
			opts = opts.filter(m => this._laneFree(m.outLane) >= car.len + this.cfg.minGap + 2);
		if (!opts.length) {
			car.next = car.next || lane.outMovs[0];
			return;
		}

		let total = 0;
		for (const m of opts) total += w[m.type];
		let r = this.rand() * total;
		for (const m of opts) {
			r -= w[m.type];
			if (r <= 0) { car.next = m; return; }
		}
		car.next = opts[opts.length - 1];
	}


	/**
	 * Free length at the start of a lane, minus what's already promised to incoming cars.
	 */
	_laneFree(lane) {
		const tail = lane.cars[0];
		const rearFree = tail ? tail.s - tail.len / 2 : lane.len;
		return rearFree - lane.incoming;
	}


	_despawn(car) {
		this._remove(car.seg.cars, car);
		this._releaseAll(car);
		if (car.reservedLane) {
			car.reservedLane.incoming -= car.reserved;
			car.reservedLane = null;
		}
		this._remove(this.cars, car);
		this.stats.despawned++;
	}


	/**
	 * Keeps the car count near the target without popping cars in on screen.
	 */
	_maintain() {

		if (this.cars.length >= this.target)
			return;

		// mostly from the city edges
		const sources = this.net.sources;
		if (sources.length && this.rand() < 0.7) {
			this._spawnAtSource(sources[Math.floor(this.rand() * sources.length)]);
			return;
		}

		// otherwise somewhere off screen
		const lanes = this.net.lanes;
		const margin = 120;
		for (let tries = 0; tries < 6; tries++) {
			const lane = lanes[Math.floor(this.rand() * lanes.length)];
			const ly0 = Math.min(lane.ay, lane.by), ly1 = Math.max(lane.ay, lane.by);
			if (ly1 > this.view.y0 - margin && ly0 < this.view.y1 + margin)
				continue;
			if (this._spawnInside(lane))
				return;
		}
	}


	// ------------------------------------------------------------------ intersections

	/**
	 * Hands out intersection slots, oldest request first.
	 */
	_grant(it, dt) {

		const cfg = this.cfg;
		const reqs = [];
		for (const lane of it.inLanes) {
			const front = lane.cars[lane.cars.length - 1];
			if (!front || front.granted || !front.next)
				continue;
			if (lane.len - front.s > cfg.requestDist)
				continue;
			if (front.reqT < 0)
				front.reqT = this.time;
			reqs.push(front);
		}
		if (!reqs.length)
			return;

		reqs.sort((a, b) => a.reqT - b.reqT || a.id - b.id);

		const blocked = new Set();
		for (const car of reqs) {

			const mv = car.next;
			let cellsOk = true;
			for (const c of mv.cells) {
				if (blocked.has(c.cell)) { cellsOk = false; break; }
				for (const hm of it.holders[c.cell].values()) {
					// only share with cars ahead on the exact same path
					if (hm !== mv) { cellsOk = false; break; }
				}
				if (!cellsOk) break;
			}
			const room = this._laneFree(mv.outLane) >= car.len + cfg.minGap + 2;

			if (cellsOk && room) {
				car.granted = true;
				car.waitT = 0;
				// keep anything still held from the previous intersection (short blocks)
				const add = mv.cells.map(c => ({ it, cell: c.cell, exit: c.exit, mov: mv, start: null }));
				car.held = car.held ? car.held.concat(add) : add;
				for (const c of mv.cells) it.holders[c.cell].set(car, mv);
				car.reserved = car.len + cfg.minGap;
				car.reservedLane = mv.outLane;
				mv.outLane.incoming += car.reserved;
				continue;
			}

			for (const c of mv.cells) blocked.add(c.cell);

			// stuck behind a full exit lane for a while: try another way out
			if (!room) {
				car.waitT += dt;
				if (car.waitT > 2.5) {
					this._chooseNext(car, mv);
					car.waitT = 0;
					if (car.next !== mv) this.stats.rerouted++;
				}
			}
		}
	}


	_releaseAll(car) {
		if (!car.held) return;
		for (const h of car.held) if (!h.released) h.it.holders[h.cell].delete(car);
		car.held = null;
	}


	/**
	 * Gives back cells the car's body has left. Cell exits are measured as the car's centre
	 * progress along that movement (the whole body is swept, see roads.js).
	 */
	_release(car) {
		if (!car.held) return;
		let left = 0;
		for (const h of car.held) {
			if (h.released) continue;
			if (h.start !== null && car.odo - h.start > h.exit + 1) {
				// only drop it if this car is still the one registered for it
				if (h.it.holders[h.cell].get(car) === h.mov) h.it.holders[h.cell].delete(car);
				h.released = true;
			} else left++;
		}
		if (!left) car.held = null;
	}


	// ------------------------------------------------------------------ driving

	/**
	 * Gap (bumper to bumper) and speed of whatever is ahead along the car's route.
	 */
	_lookAhead(car) {

		const seg = car.seg;
		const cars = seg.cars;
		const i = cars.indexOf(car);
		if (i < cars.length - 1) {
			const lead = cars[i + 1];
			return { gap: lead.s - car.s - (lead.len + car.len) / 2, v: lead.v };
		}

		let best = { gap: Infinity, v: 0 };
		const consider = (gap, v) => { if (gap < best.gap) best = { gap, v }; };
		let dist = seg.len - car.s;

		let route;
		if (seg.kind === 'lane') {
			if (!car.next)
				return best;									// leaving the city: open road
			// anyone who just left this lane (their rear may still be over the stop line)
			for (const mv of seg.outMovs) {
				const c = mv.cars[0];
				if (c) consider(dist + c.s - (c.len + car.len) / 2, c.v);
			}
			if (!car.granted) {
				consider(dist - car.len / 2 - 1, 0);			// stop line
				return best;
			}
			route = [car.next, car.next.outLane];
		} else {
			route = [seg.outLane];
		}

		for (const sg of route) {
			const c = sg.cars[0];
			if (c) {
				consider(dist + c.s - (c.len + car.len) / 2, c.v);
				return best;
			}
			dist += sg.len;
			if (dist > 400) break;
		}
		return best;
	}


	/**
	 * Intelligent Driver Model acceleration.
	 */
	_accel(car, look) {

		const cfg = this.cfg;
		const seg = car.seg;
		let v0 = car.v0;

		if (seg.kind === 'mov') {
			v0 = Math.min(v0, seg.vmax);
		} else if (car.next && car.next.vmax < Infinity) {
			// brake ahead of a turn so we enter it at the turn's speed
			const d = Math.max(0, seg.len - car.s - car.len / 2);
			v0 = Math.min(v0, Math.sqrt(car.next.vmax ** 2 + 2 * cfg.brake * 0.6 * d));
		}

		const v = car.v;
		let a = cfg.accel * (1 - Math.pow(v / Math.max(v0, 1), 4));
		if (look.gap < Infinity) {
			const dv = v - look.v;
			const sStar = cfg.minGap + Math.max(0, v * cfg.headway + v * dv / (2 * Math.sqrt(cfg.accel * cfg.brake)));
			a -= cfg.accel * (sStar / Math.max(look.gap, 0.5)) ** 2;
		}
		return Math.max(-cfg.brake * 3, Math.min(cfg.accel, a));
	}


	/**
	 * Advances the simulation.
	 *
	 * @param {number} dt - seconds
	 */
	step(dt) {
		dt = Math.min(dt, 0.1);
		const n = Math.max(1, Math.ceil(dt / (1 / 60)));
		for (let i = 0; i < n; i++)
			this._substep(dt / n);
	}


	_substep(dt) {

		this.time += dt;

		for (const it of this.net.inters)
			this._grant(it, dt);

		// plan every car's move from the same snapshot
		const cars = this.cars;
		const moves = new Array(cars.length);
		for (let i = 0; i < cars.length; i++) {
			const car = cars[i];
			const look = this._lookAhead(car);
			const a = this._accel(car, look);
			const vNew = Math.max(0, car.v + a * dt);
			let ds = (car.v + vNew) * 0.5 * dt;
			// hard guarantee: never move into the car (or stop line) ahead
			if (look.gap < Infinity)
				ds = Math.min(ds, Math.max(0, look.gap - 0.25));
			moves[i] = { ds, v: ds <= 0 ? 0 : vNew };
			car.braking = a < -60 || (car.v < 2 && look.gap < 40);
		}

		// apply, front-to-back order doesn't matter: every gap was measured before moving
		const leaving = [];
		for (let i = 0; i < cars.length; i++) {
			const car = cars[i];
			const { ds, v } = moves[i];
			car.v = v;
			car.s += ds;
			car.odo += ds;

			while (car.s > car.seg.len) {
				const seg = car.seg;
				const over = car.s - seg.len;

				if (seg.kind === 'lane') {
					if (!car.next) { leaving.push(car); break; }
					if (!car.granted) { car.s = seg.len; car.v = 0; break; }
					this._remove(seg.cars, car);
					car.seg = car.next;
					car.s = over;
					// progress along this movement starts now
					if (car.held)
						for (const h of car.held)
							if (h.mov === car.seg && h.start === null) h.start = car.odo - over;
					this._insertSorted(car.seg.cars, car);
				} else {
					const out = seg.outLane;
					this._remove(seg.cars, car);
					car.seg = out;
					car.s = over;
					this._insertSorted(out.cars, car);
					if (car.reservedLane) {
						car.reservedLane.incoming -= car.reserved;
						car.reservedLane = null;
					}
					car.granted = false;
					car.reqT = -1;
					car.waitT = 0;
					this._chooseNext(car);
				}
			}

			this._release(car);
		}
		for (const car of leaving)
			this._despawn(car);

		// keep the population up
		this._spawnT -= dt;
		if (this._spawnT <= 0) {
			this._spawnT = 0.25;
			this._maintain();
		}
	}


	/**
	 * Updates every car's position and heading (page coords) for rendering.
	 */
	updatePoses() {
		const p = this._p;
		for (const car of this.cars) {
			pointAt(car.seg, car.s, p);
			car.x = p.x; car.y = p.y; car.hx = p.hx; car.hy = p.hy;
		}
	}
}
