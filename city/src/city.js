/*
	city.js
	-------

	Builds everything static: ground, lane markings, buildings, street lamps, signal positions.

	Buildings come from the kit (kit.glb): one modular building, 2 units wide, 3.27 deep
	(including its sidewalk), 4.63 tall, facing +Z, with swappable parts (4 facades, 3 window
	sets, 5 shop fronts, 3 cornices, 4 awnings, fire escapes, window AC units, roof clutter).
	Each building is a seeded mix of those parts, laid along every block side that faces a
	street. Every (part, material) pair is ONE InstancedMesh, so the whole city is a few dozen
	draw calls regardless of size.
*/

import * as THREE from 'three';
import { toFloatGeometry } from './geom.js';
import { rng } from './traffic.js';

const KIT_W = 2.0, KIT_D = 3.27, KIT_H = 4.63;

/**
 * Marks a geometry / material / texture as created by this city build (so it's freed when
 * the city is rebuilt). Kit and model materials/geometries are shared between builds and
 * are never marked.
 */
const own = (x) => { x.userData.cityOwned = true; return x; };
const SIDEWALK = 0.73;		// depth of the kit's sidewalk, kit units

const ROOF_ITEMS = ['Big_Vent', 'Chimney', 'Duct', 'Roof_AC', 'RoofExit', 'Skylight', 'Vent_01', 'Vent_02', 'Vent_03', 'WaterTank'];
const CORNICES = ['Cornice_01', 'Cornice_02', 'Cornice_03'];
const AWNINGS = ['Box_Awning_01', 'Box_Awning_02', 'Box_Awning_03', 'Box_Awning_04'];
const FIRE = ['FE_A', 'FE_B'];

// warm, slightly faded tints for facades and cornices
const TINTS = [0xffffff, 0xf2e6d8, 0xe8d5c0, 0xd9c7b8, 0xf5efe6, 0xcfc2b5, 0xe6d0c8, 0xd6d0c4].map(c => new THREE.Color(c));

// roof tones: light and dark greys, tar, cool blue-greys, warm sandy, a hint of green
const ROOF_TINTS = [
	0xffffff, 0xd9d9d9, 0xa9a9a9, 0x8a8784, 0x5d5a57, 0x3f3d3c,	// greys -> tar
	0xb7c3d4, 0x98a8bf, 0x7f8fa6,								// blue-grey
	0xe8d2b0, 0xd5b48e, 0xc9a07c,								// warm
	0xc6cdb8,													// green-grey
].map(c => new THREE.Color(c));


/**
 * Pulls the kit apart into reusable pieces (geometry baked into kit space + material).
 */
export class Kit {

	constructor(gltfScene) {

		const root = gltfScene.getObjectByName('Building_Base') || gltfScene;
		gltfScene.updateMatrixWorld(true);
		this.inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
		this.root = root;

		// every material in the kit, by name (incl. the MTL_Refs swatches)
		this.materials = {};
		root.traverse(o => {
			if (!o.isMesh) return;
			const mats = Array.isArray(o.material) ? o.material : [o.material];
			for (const m of mats) this.materials[m.name] = m;
		});

		this._pieces = {};

		// roof area from the A..D corner markers (kit space)
		const pts = ['A', 'B', 'C', 'D']
			.map(n => root.getObjectByName(n))
			.filter(Boolean)
			.map(o => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(this.inv));
		if (pts.length === 4) {
			this.roof = {
				x0: Math.min(...pts.map(p => p.x)), x1: Math.max(...pts.map(p => p.x)),
				z0: Math.min(...pts.map(p => p.z)), z1: Math.max(...pts.map(p => p.z)),
				y: Math.max(...pts.map(p => p.y)),
			};
		} else {
			this.roof = { x0: -0.85, x1: 0.85, z0: 0.15, z1: 2.4, y: 4.63 };
		}
	}


	/**
	 * Pieces of a named part: [{geom, mat}] in kit space.
	 */
	pieces(name) {
		if (this._pieces[name]) return this._pieces[name];
		const node = this.root.getObjectByName(name);
		const out = [];
		if (node) {
			node.traverse(o => {
				if (!o.isMesh) return;
				const g = toFloatGeometry(o.geometry);
				g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(this.inv, o.matrixWorld));
				g.computeBoundingBox();
				out.push({ geom: g, mat: o.material });
			});
		}
		this._pieces[name] = out;
		return out;
	}


	/**
	 * Kit-space bounding box of a part.
	 */
	bounds(name) {
		const box = new THREE.Box3();
		for (const p of this.pieces(name)) box.union(p.geom.boundingBox);
		return box;
	}
}


/**
 * Collects instances per (piece, material) and turns them into InstancedMeshes.
 */
class Batcher {

	constructor() {
		this.batches = new Map();
	}

	add(geom, mat, matrix, color = null) {
		const key = geom.uuid + '|' + mat.uuid;
		let b = this.batches.get(key);
		if (!b) {
			b = { geom, mat, matrices: [], colors: [], tinted: false };
			this.batches.set(key, b);
		}
		b.matrices.push(matrix);
		b.colors.push(color);
		if (color) b.tinted = true;
	}

	addPieces(pieces, matrix, color = null, matOverride = null) {
		for (const p of pieces) this.add(p.geom, matOverride || p.mat, matrix, color);
	}

	build(group, { cast = true, receive = true } = {}) {
		const white = new THREE.Color(1, 1, 1);
		for (const b of this.batches.values()) {
			const im = new THREE.InstancedMesh(b.geom, b.mat, b.matrices.length);
			b.matrices.forEach((m, i) => im.setMatrixAt(i, m));
			if (b.tinted) b.colors.forEach((c, i) => im.setColorAt(i, c || white));
			im.castShadow = cast;
			im.receiveShadow = receive;
			im.computeBoundingSphere();
			group.add(im);
		}
		return this.batches.size;
	}
}


/**
 * Procedural asphalt (no download).
 */
function asphaltTexture() {
	const c = document.createElement('canvas');
	c.width = c.height = 256;
	const g = c.getContext('2d');
	g.fillStyle = '#3b3d40';
	g.fillRect(0, 0, 256, 256);
	const img = g.getImageData(0, 0, 256, 256);
	const r = rng(7);
	for (let i = 0; i < img.data.length; i += 4) {
		const n = (r() - 0.5) * 26 + (r() < 0.02 ? 18 : 0);
		img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
	}
	g.putImageData(img, 0, 0);
	const t = own(new THREE.CanvasTexture(c));
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 4;
	return t;
}


/**
 * Builds the static city.
 *
 * @param {ReturnType<import('./layout.js').computeLayout>} layout
 * @param {ReturnType<import('./roads.js').buildNetwork>} net
 * @param {Kit} kit
 * @param {THREE.Object3D|null} lampScene - street_light.glb scene
 * @param {Object} cfg
 * @param {number} seed
 * @param {THREE.Object3D|null} [signalScene] - signal.glb scene
 */
export function buildCity(layout, net, kit, lampScene, cfg, seed = 1, signalScene = null) {

	const group = new THREE.Group();
	const S = cfg.kitScale;
	const DFULL = KIT_D * S;
	const { bounds } = layout;

	// ---------------------------------------------------------------- materials

	const winLit = [], winDark = [], storeLit = [];
	for (let i = 1; i <= 3; i++) {
		const base = kit.materials[`Windows_0${i}`];
		if (!base) continue;
		const lit = own(base.clone());
		lit.emissive = new THREE.Color(1.0, 0.78, 0.5);
		lit.emissiveMap = base.map;
		lit.emissiveIntensity = 1.0;
		winLit.push(lit);
		const dark = own(base.clone());
		dark.color = new THREE.Color(0.55, 0.6, 0.7);
		winDark.push(dark);
	}
	for (let i = 1; i <= 5; i++) {
		const base = kit.materials[`Store_Windows_0${i}`];
		if (!base) continue;
		const lit = own(base.clone());
		lit.emissive = new THREE.Color(1.0, 0.85, 0.65);
		lit.emissiveMap = base.map;
		lit.emissiveIntensity = 1.0;
		storeLit.push(lit);
	}
	const facades = [1, 2, 3, 4].map(i => kit.materials[`Facade_0${i}`]).filter(Boolean);
	const emissiveMats = winLit.map(m => ({ m, k: 2.2 }));

	// ---------------------------------------------------------------- ground

	const tex = asphaltTexture();
	const gw = bounds.x1 - bounds.x0, gh = bounds.y1 - bounds.y0;
	tex.repeat.set(gw / 256, gh / 256);
	const ground = new THREE.Mesh(
		own(new THREE.PlaneGeometry(gw, gh)),
		own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 })),
	);
	ground.position.set(bounds.x0 + gw / 2, -(bounds.y0 + gh / 2), 0);
	ground.receiveShadow = true;
	group.add(ground);

	// ---------------------------------------------------------------- lane markings

	const marks = [];			// {x, y, w, h, c} page coords, axis-aligned
	const yellow = new THREE.Color(1.0, 0.78, 0.2), white = new THREE.Color(0.9, 0.9, 0.88);
	const lw = 1.6 * (cfg.k || 1), gap = 2.2 * (cfg.k || 1);
	for (const lane of net.lanes) {
		// double yellow centre line, drawn once per street segment (from the +x / +y lane)
		if (lane.dx > 0.5) {
			const cy = lane.ay - lane.w / 2;
			const x0 = Math.min(lane.ax, lane.bx), x1 = Math.max(lane.ax, lane.bx);
			marks.push({ x: (x0 + x1) / 2, y: cy - gap, w: x1 - x0, h: lw, c: yellow });
			marks.push({ x: (x0 + x1) / 2, y: cy + gap, w: x1 - x0, h: lw, c: yellow });
		} else if (lane.dy > 0.5) {
			const cx = lane.ax + lane.w / 2;
			const y0 = Math.min(lane.ay, lane.by), y1 = Math.max(lane.ay, lane.by);
			marks.push({ x: cx - gap, y: (y0 + y1) / 2, w: lw, h: y1 - y0, c: yellow });
			marks.push({ x: cx + gap, y: (y0 + y1) / 2, w: lw, h: y1 - y0, c: yellow });
		}
		// stop line
		if (lane.to) {
			if (lane.dy === 0) marks.push({ x: lane.bx - lane.dx * 1.5, y: lane.by, w: 2.5, h: lane.w - 4, c: white });
			else marks.push({ x: lane.bx, y: lane.by - lane.dy * 1.5, w: lane.w - 4, h: 2.5, c: white });
		}
	}
	if (marks.length) {
		const im = new THREE.InstancedMesh(
			own(new THREE.PlaneGeometry(1, 1)),
			own(new THREE.MeshStandardMaterial({ roughness: 0.7, emissive: 0xffffff, emissiveIntensity: 0.02 })),
			marks.length,
		);
		const m = new THREE.Matrix4();
		marks.forEach((mk, i) => {
			m.makeScale(mk.w, mk.h, 1).setPosition(mk.x, -mk.y, 0.4);
			im.setMatrixAt(i, m);
			im.setColorAt(i, mk.c);
		});
		im.receiveShadow = true;
		group.add(im);
	}

	// ---------------------------------------------------------------- buildings

	const bat = new Batcher();
	const rand = rng(seed * 9973 + 17);
	const pick = arr => arr[Math.floor(rand() * arr.length)];

	const roofBounds = Object.fromEntries(ROOF_ITEMS.map(n => [n, kit.bounds(n)]));
	const roofItemY = {};
	ROOF_ITEMS.forEach(n => { roofItemY[n] = roofBounds[n].min.y; });
	const acSlots = [1, 2, 3, 4, 5, 6].map(i => ({
		a: kit.pieces(`AC_A_0${i}`), b: kit.pieces(`AC_B_0${i}`),
	}));
	const base = kit.pieces('Building');
	const facade = kit.pieces('Facade');
	const windows = kit.pieces('Windows');
	const decor = kit.pieces('Window_Decor');
	const store = kit.pieces('Store_Windows');

	const units = [];
	const endWalks = [];		// sidewalk strips at the ends of side columns
	const stores = [];			// shop fronts (own batch: mirror + hue shift per building)
	const roofs = [];			// roof instances (own batch: per-building tint + UV)
	const fills = [];

	/**
	 * Places one building. (px, py) = page point at the back-centre of its footprint;
	 * (fx, fy) = page direction it faces; w = width along the street; d = depth.
	 */
	const placeUnit = (px, py, fx, fy, w, d) => {

		const h = cfg.heightJitter[0] + rand() * (cfg.heightJitter[1] - cfg.heightJitter[0]);

		// world axes: front F = (fx, -fy), along A = Z x F, up = Z
		const Fx = fx, Fy = -fy;
		const Ax = -Fy, Ay = Fx;
		const sx = w / KIT_W, sy = S * h, sz = d / KIT_D;
		const M = new THREE.Matrix4().set(
			Ax * sx, 0, Fx * sz, px,
			Ay * sx, 0, Fy * sz, -py,
			0, sy, 0, 0,
			0, 0, 0, 1,
		);

		const tint = pick(TINTS);
		for (const pc of base) {
			if (pc.mat.name === 'Roof') {
				roofs.push({
					M,
					color: ROOF_TINTS[Math.floor(rand() * ROOF_TINTS.length)],
					// texture scale + offset
					uv: [0.55 + rand() * 1.3, 0.55 + rand() * 1.3, rand(), rand()],
				});
			} else bat.add(pc.geom, pc.mat, M);
		}
		bat.addPieces(facade, M, tint, pick(facades));
		const lit = rand() < 0.55;
		const wi = Math.floor(rand() * winLit.length);
		bat.addPieces(windows, M, null, lit ? winLit[wi] : winDark[wi]);
		bat.addPieces(decor, M);
		stores.push({
			M,
			mat: Math.floor(rand() * storeLit.length),
			flip: rand() < 0.5 ? 1 : 0,
			hue: rand() < 0.45 ? 0 : (rand() * 2 - 1) * Math.PI,
		});
		bat.addPieces(kit.pieces(pick(CORNICES)), M, pick(TINTS));
		if (rand() < 0.6) bat.addPieces(kit.pieces(pick(AWNINGS)), M);
		if (rand() < 0.3) bat.addPieces(kit.pieces(pick(FIRE)), M);
		for (const slot of acSlots)
			if (rand() < 0.22) bat.addPieces(rand() < 0.5 ? slot.a : slot.b, M);

		// roof clutter: a few items, no overlaps, inside the roof corners
		const roof = kit.roof;
		const placed = [];
		const nItems = 1 + Math.floor(rand() * 3);
		for (let k = 0, tries = 0; k < nItems && tries < 12; tries++) {
			const name = pick(ROOF_ITEMS);
			const bb = roofBounds[name];
			const rot = Math.floor(rand() * 4) * Math.PI / 2;
			const swap = Math.abs(Math.sin(rot)) > 0.5;
			const hx = (swap ? bb.max.z - bb.min.z : bb.max.x - bb.min.x) / 2;
			const hz = (swap ? bb.max.x - bb.min.x : bb.max.z - bb.min.z) / 2;
			if (roof.x1 - roof.x0 < hx * 2 || roof.z1 - roof.z0 < hz * 2) continue;
			const cx = roof.x0 + hx + rand() * (roof.x1 - roof.x0 - hx * 2);
			const cz = roof.z0 + hz + rand() * (roof.z1 - roof.z0 - hz * 2);
			if (placed.some(p => Math.abs(p.cx - cx) < p.hx + hx + 0.05 && Math.abs(p.cz - cz) < p.hz + hz + 0.05))
				continue;
			placed.push({ cx, cz, hx, hz });
			// move the item from where it was modelled to (cx, cz), rotated about its centre
			const bcx = (bb.min.x + bb.max.x) / 2, bcz = (bb.min.z + bb.max.z) / 2;
			const local = new THREE.Matrix4()
				.makeTranslation(cx, 0, cz)
				.multiply(new THREE.Matrix4().makeRotationY(rot))
				.multiply(new THREE.Matrix4().makeTranslation(-bcx, 0, -bcz));
			bat.addPieces(kit.pieces(name), M.clone().multiply(local));
			k++;
		}

		units.push({ px, py, fx, fy, w, d });
	};

	/**
	 * Lays a row of buildings along one side of a block.
	 * The row runs from (ax, ay) to (bx, by) along the street edge, facing (fx, fy).
	 */
	const row = (ax, ay, bx, by, fx, fy, d) => {
		const len = Math.hypot(bx - ax, by - ay);
		const target = KIT_W * S * cfg.widthTarget;
		if (len < target * 0.5 || d < S) return;
		const n = Math.max(1, Math.round(len / target));
		const w = len / n;
		const ux = (bx - ax) / len, uy = (by - ay) / len;
		for (let i = 0; i < n; i++) {
			const t = (i + 0.5) * w;
			const ex = ax + ux * t, ey = ay + uy * t;		// point on the street edge
			placeUnit(ex - fx * d, ey - fy * d, fx, fy, w, d);
		}
	};

	for (const b of layout.blocks) {
		const { x0, y0, x1, y1 } = b.rect;
		const f = b.faces;
		const dv = Math.min(DFULL, (y1 - y0) / (f.up && f.down ? 2 : 1));
		const dh = Math.min(DFULL, (x1 - x0) / (f.left && f.right ? 2 : 1));

		if (f.up) row(x0, y0, x1, y0, 0, -1, dv);
		if (f.down) row(x0, y1, x1, y1, 0, 1, dv);
		let ry0 = y0 + (f.up ? dv : 0), ry1 = y1 - (f.down ? dv : 0);

		// side columns only face their avenue; give their ends a short sidewalk onto the
		// crossing streets so those streets get curbs and lamps too
		if (b.kind === 'column' && !f.up && !f.down) {
			const sw = Math.min(SIDEWALK * S, (y1 - y0) / 4);
			endWalks.push({ x0, x1, y0, y1: y0 + sw, faces: 'up' });
			endWalks.push({ x0, x1, y0: y1 - sw, y1, faces: 'down' });
			ry0 += sw;
			ry1 -= sw;
		}

		if (f.left) row(x0, ry0, x0, ry1, -1, 0, dh);
		if (f.right) row(x1, ry0, x1, ry1, 1, 0, dh);

		// whatever is left inside the block: flat roofs
		const ix0 = x0 + (f.left ? dh : 0), ix1 = x1 - (f.right ? dh : 0);
		const iy0 = y0 + (f.up ? dv : 0), iy1 = y1 - (f.down ? dv : 0);
		if (ix1 - ix0 > 2 && iy1 - iy0 > 2)
			fills.push({ x0: ix0, y0: iy0, x1: ix1, y1: iy1 });
	}

	const drawCalls = bat.build(group);
	const roofCtl = buildRoofs(group, base.find(pc => pc.mat.name === 'Roof'), roofs, cfg);
	for (const m of buildStores(group, store[0], storeLit, stores)) emissiveMats.push({ m, k: 1.6 });

	if (fills.length) {
		const roofMat = own(new THREE.MeshStandardMaterial({ color: 0x55504a, roughness: 0.95 }));
		const g = own(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5));
		const im = new THREE.InstancedMesh(g, roofMat, fills.length);
		const m = new THREE.Matrix4();
		const fh = KIT_H * S * 0.92;
		fills.forEach((r, i) => {
			m.makeScale(r.x1 - r.x0, r.y1 - r.y0, fh).setPosition((r.x0 + r.x1) / 2, -(r.y0 + r.y1) / 2, 0);
			im.setMatrixAt(i, m);
		});
		im.castShadow = im.receiveShadow = true;
		group.add(im);
	}

	if (endWalks.length) {
		const swPiece = base.find(pc => pc.mat.name === 'Sidewalk');
		const h = swPiece ? Math.max(0.5, swPiece.geom.boundingBox.max.y * S) : 3;
		const mat = own(new THREE.MeshStandardMaterial({ color: 0x77777a, roughness: 0.9 }));
		const g = own(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5));
		const im = new THREE.InstancedMesh(g, mat, endWalks.length);
		const m = new THREE.Matrix4();
		endWalks.forEach((r, i) => {
			m.makeScale(r.x1 - r.x0, r.y1 - r.y0, h).setPosition((r.x0 + r.x1) / 2, -(r.y0 + r.y1) / 2, 0);
			im.setMatrixAt(i, m);
		});
		im.receiveShadow = true;
		group.add(im);
	}

	// ---------------------------------------------------------------- street lamps

	// On every sidewalk (block side facing a street), on a page-wide grid. Sides facing
	// up/left sit half a step off from sides facing down/right, so the two sides of a street
	// alternate instead of standing arm-to-arm.
	const lamps = [];
	const spacing = 230 * (cfg.k || 1);
	const endPad = 40 * (cfg.k || 1);
	const curbIn = 7 * (cfg.k || 1);
	for (const b of layout.blocks) {
		const { x0, y0, x1, y1 } = b.rect;
		const f = b.faces;
		const sides = [];
		if (f.up) sides.push({ axis: 'x', a: x0, b: x1, at: y0, fx: 0, fy: -1, phase: 0.5 });
		if (f.down) sides.push({ axis: 'x', a: x0, b: x1, at: y1, fx: 0, fy: 1, phase: 0 });
		if (f.left) sides.push({ axis: 'y', a: y0, b: y1, at: x0, fx: -1, fy: 0, phase: 0.5 });
		if (f.right) sides.push({ axis: 'y', a: y0, b: y1, at: x1, fx: 1, fy: 0, phase: 0 });
		for (const sd of sides) {
			const first = Math.ceil((sd.a + endPad) / spacing - sd.phase);
			for (let i = first; (i + sd.phase) * spacing <= sd.b - endPad; i++) {
				const t = (i + sd.phase) * spacing;
				lamps.push(sd.axis === 'x'
					? { x: t, y: sd.at - sd.fy * curbIn, fx: sd.fx, fy: sd.fy }
					: { x: sd.at - sd.fx * curbIn, y: t, fx: sd.fx, fy: sd.fy });
			}
		}
	}

	for (const w of endWalks) {
		if (w.x1 - w.x0 < 40 * (cfg.k || 1)) continue;
		const t = w.faces === 'up' ? 0.3 : 0.7;
		lamps.push({
			x: w.x0 + (w.x1 - w.x0) * t,
			y: w.faces === 'up' ? w.y0 + curbIn : w.y1 - curbIn,
			fx: 0, fy: w.faces === 'up' ? -1 : 1,
		});
	}

	// every lamp is a slightly different bulb: warmth, strength, and a few old flickering ones
	const lr = rng(seed * 7919 + 3);
	const BULBS = [
		[1.0, 0.6, 0.26], [1.0, 0.66, 0.32],		// sodium-ish
		[1.0, 0.76, 0.46], [1.0, 0.8, 0.52],		// warm white
		[1.0, 0.88, 0.7],							// neutral
		[0.84, 0.92, 1.0],							// newer LED
	];
	const BULB_W = [0.16, 0.16, 0.22, 0.2, 0.16, 0.1];
	for (const l of lamps) {
		let r = lr(), i = 0;
		while (i < BULBS.length - 1 && (r -= BULB_W[i]) > 0) i++;
		l.col = BULBS[i];
		l.int = 0.65 + lr() * 0.55;
		l.flicker = lr() < 0.05 ? lr() * 100 : -1;		// phase, or -1 for a steady bulb
	}

	if (lampScene && lamps.length) {
		let mesh = null;
		lampScene.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
		if (mesh) {
			lampScene.updateMatrixWorld(true);
			const g = own(toFloatGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld));
			const ls = 19 * (cfg.k || 1);		// px per lamp-model unit (~70px tall)
			// model: Y up, arm along +X  ->  world: Z up, arm along the facing direction
			const im = new THREE.InstancedMesh(g, mesh.material, lamps.length);
			lamps.forEach((l, i) => {
				const Fx = l.fx, Fy = -l.fy;
				const m = new THREE.Matrix4().set(
					Fx * ls, 0, Fy * ls, l.x,
					Fy * ls, 0, -Fx * ls, -l.y,
					0, ls, 0, 0,
					0, 0, 0, 1,
				);
				im.setMatrixAt(i, m);
				l.headX = l.x + l.fx * 1.9 * ls;
				l.headY = l.y + l.fy * 1.9 * ls;
				l.headZ = 3.5 * ls;
			});
			im.castShadow = true;
			group.add(im);
		}
	}

	// ---------------------------------------------------------------- signals

	// one per approach: a mast-arm signal on the curb to the right of the stop line, its arm
	// reaching over the lane; the glow (red/green) sits on its head
	const signals = [];
	for (const lane of net.lanes) {
		if (!lane.to) continue;
		const rx = -lane.dy, ry = lane.dx;		// right-hand side (page coords, y down)
		signals.push({
			lane,
			x: lane.bx + rx * (lane.w / 2 + 6) - lane.dx * 2,
			y: lane.by + ry * (lane.w / 2 + 6) - lane.dy * 2,
			dx: -rx, dy: -ry,						// towards the lane
		});
	}
	placeSignals(group, signalScene, signals, cfg);

	return {
		group,
		lamps,
		signals,
		drawCalls,
		units: units.length,
		setMood(night) {
			for (const { m, k } of emissiveMats) m.emissiveIntensity = night * k;
		},
		setRoofOptions(opts) {
			roofCtl?.set(opts);
		},
	};
}


/**
 * Roofs get their own InstancedMesh so each building can have its own roof tone and,
 * optionally, its own texture scale/offset (breaks up the repetition from above).
 */
function buildRoofs(group, piece, roofs, cfg) {

	if (!piece || !roofs.length) return null;

	const mat = own(piece.mat.clone());
	if (mat.map) {
		mat.map = own(mat.map.clone());
		mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping;
		mat.map.needsUpdate = true;
	}
	const uRoofUv = { value: cfg.roofUvJitter ? 1 : 0 };
	mat.onBeforeCompile = (shader) => {
		shader.uniforms.uRoofUv = uRoofUv;
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', '#include <common>\nattribute vec4 aRoofUv;\nuniform float uRoofUv;')
			.replace('#include <uv_vertex>', `#include <uv_vertex>
				#ifdef USE_MAP
					vMapUv = vMapUv * mix(vec2(1.0), aRoofUv.xy, uRoofUv) + aRoofUv.zw * uRoofUv;
				#endif`);
	};
	mat.customProgramCacheKey = () => 'city-roof';

	const geom = own(piece.geom.clone());
	const uv = new Float32Array(roofs.length * 4);
	roofs.forEach((r, i) => uv.set(r.uv, i * 4));
	geom.setAttribute('aRoofUv', new THREE.InstancedBufferAttribute(uv, 4));

	const im = new THREE.InstancedMesh(geom, mat, roofs.length);
	roofs.forEach((r, i) => im.setMatrixAt(i, r.M));
	const white = new THREE.Color(1, 1, 1);
	const tmp = new THREE.Color();
	let tintOn = cfg.roofTint, sat = cfg.roofSaturation ?? 0.5;
	// tone stays, colourfulness scales with sat (0 = grey of the same brightness)
	const apply = () => {
		roofs.forEach((r, i) => {
			if (!tintOn) { im.setColorAt(i, white); return; }
			const l = r.color.r * 0.2126 + r.color.g * 0.7152 + r.color.b * 0.0722;
			tmp.setRGB(l, l, l).lerp(r.color, sat);
			im.setColorAt(i, tmp);
		});
		im.instanceColor.needsUpdate = true;
	};
	apply();
	im.castShadow = im.receiveShadow = true;
	im.computeBoundingSphere();
	group.add(im);

	return {
		set({ tint, uv: uvOn, saturation }) {
			if (tint !== undefined) tintOn = tint;
			if (saturation !== undefined) sat = saturation;
			if (tint !== undefined || saturation !== undefined) apply();
			if (uvOn !== undefined) uRoofUv.value = uvOn ? 1 : 0;
		},
	};
}


/**
 * Shop fronts: the kit only has 5, so each building's is randomly mirrored and/or
 * hue-shifted (both the lit colour and the base colour) to stretch the variety.
 */
function buildStores(group, piece, mats, stores) {

	const out = [];
	if (!piece || !stores.length) return out;

	mats.forEach((base, mi) => {
		const list = stores.filter(st => st.mat === mi);
		if (!list.length) return;

		const mat = own(base.clone());
		mat.onBeforeCompile = (shader) => {
			shader.vertexShader = shader.vertexShader
				.replace('#include <common>', '#include <common>\nattribute vec2 aStore;\nvarying float vStoreHue;')
				.replace('#include <uv_vertex>', `#include <uv_vertex>
					vStoreHue = aStore.y;
					#ifdef USE_MAP
						vMapUv.x = mix(vMapUv.x, 1.0 - vMapUv.x, aStore.x);
					#endif
					#ifdef USE_EMISSIVEMAP
						vEmissiveMapUv.x = mix(vEmissiveMapUv.x, 1.0 - vEmissiveMapUv.x, aStore.x);
					#endif`);
			shader.fragmentShader = shader.fragmentShader
				.replace('#include <common>', `#include <common>
					varying float vStoreHue;
					vec3 hueRotate(vec3 c, float a) {
						const vec3 k = vec3(0.57735);
						float ca = cos(a);
						return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
					}`)
				.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = max(hueRotate(diffuseColor.rgb, vStoreHue), 0.0);')
				.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = max(hueRotate(totalEmissiveRadiance, vStoreHue), 0.0);');
		};
		mat.customProgramCacheKey = () => 'city-store';
		out.push(mat);

		const geom = own(piece.geom.clone());
		const attr = new Float32Array(list.length * 2);
		list.forEach((st, i) => { attr[i * 2] = st.flip; attr[i * 2 + 1] = st.hue; });
		geom.setAttribute('aStore', new THREE.InstancedBufferAttribute(attr, 2));

		const im = new THREE.InstancedMesh(geom, mat, list.length);
		list.forEach((st, i) => im.setMatrixAt(i, st.M));
		im.castShadow = im.receiveShadow = true;
		im.computeBoundingSphere();
		group.add(im);
	});
	return out;
}


/**
 * Traffic signals: bakes the model once, measures where its arm/head is, then instances
 * it at every approach, rotated so the arm reaches over the lane. Sets each signal's
 * glow position (gx, gy, gz) at the head; without a model the glow sits on the curb.
 */
function placeSignals(group, scene, signals, cfg) {

	const k = cfg.k || 1;
	for (const sg of signals) { sg.gx = sg.x; sg.gy = sg.y; sg.gz = 20 * k; }
	if (!scene || !signals.length) return;

	scene.updateMatrixWorld(true);
	const pieces = [];
	let head = null;
	scene.traverse((o) => {
		if (!o.isMesh) return;
		const g = own(toFloatGeometry(o.geometry).applyMatrix4(o.matrixWorld));
		g.computeBoundingBox();
		pieces.push({ geom: g, mat: o.material });
	});
	// the head: the highest piece's centre (the lenses / housing hang off the arm)
	const lens = scene.getObjectByName('StopLight003') || scene.getObjectByName('StopLight.003') || scene.getObjectByName('StopLight001');
	if (lens) {
		const box = new THREE.Box3().setFromObject(lens);
		head = box.getCenter(new THREE.Vector3());
	} else {
		const box = new THREE.Box3();
		for (const p of pieces) box.union(p.geom.boundingBox);
		head = new THREE.Vector3(box.max.x * 0.85, box.max.y * 0.75, box.max.z * 0.85);
	}

	// model: Y up, arm somewhere in XZ  ->  world: Z up, arm towards the lane
	const ls = 8 * k;							// px per model unit (~40px tall pole)
	const toWorld = new THREE.Matrix4().makeRotationX(Math.PI / 2);	// (x,y,z) -> (x,-z,y)
	const armW = new THREE.Vector3(head.x, 0, head.z).applyMatrix4(toWorld);
	const armAngle = Math.atan2(armW.y, armW.x);
	const reach = Math.hypot(head.x, head.z) * ls;

	const ims = pieces.map(p => {
		const im = new THREE.InstancedMesh(p.geom, p.mat, signals.length);
		im.castShadow = true;
		im.receiveShadow = false;
		group.add(im);
		return im;
	});
	const m = new THREE.Matrix4(), rz = new THREE.Matrix4(), sc = new THREE.Matrix4().makeScale(ls, ls, ls);
	signals.forEach((sg, i) => {
		// direction to the lane in world coords (y flipped)
		const ang = Math.atan2(-sg.dy, sg.dx);
		rz.makeRotationZ(ang - armAngle);
		m.makeTranslation(sg.x, -sg.y, 0).multiply(rz).multiply(sc).multiply(toWorld);
		for (const im of ims) im.setMatrixAt(i, m);
		sg.gx = sg.x + sg.dx * reach;
		sg.gy = sg.y + sg.dy * reach;
		sg.gz = head.y * ls;
	});
	ims.forEach(im => im.computeBoundingSphere());
}
