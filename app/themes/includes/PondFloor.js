/*
	PondFloor.js
	------------

	Things on the bottom of the koi pond, under the water:

	  - pebbles: one instanced, noise-dented rock shape in clusters, with per-stone colour
	  - eelgrass: long ribbons streaming along a slow current, rising a little off the
	    floor and undulating (vertex shader), in clumps
	  - sunken leaves: the garden's leaf models, darkened, lying on the bottom

	Everything is generated from a seed over the page area, in page space (a child of the
	background cover's center empty, like the water plane). Rebuilt when the page size
	changes (update()). The water shader does the rest: absorption with depth, caustics.
*/

import * as THREE from 'three';
import PRNG from '../../utils/PRNG.js';


// pond floor palette (linear-ish, before the water tints it)
const PEBBLE_COLORS = [
	[0.14, 0.13, 0.12], [0.10, 0.095, 0.09], [0.19, 0.16, 0.12], [0.08, 0.08, 0.08],
	[0.18, 0.13, 0.08], [0.12, 0.10, 0.08], [0.24, 0.22, 0.19], [0.15, 0.10, 0.07],
];

const DEFAULTS = {
	floorZ: -200,			// the pond floor (background plane depth)
	pebblesPerPx: 1 / 2600,	// before clustering
	maxPebbles: 9000,
	pebbleSize: [6, 26],
	clumpsPerPx: 1 / 90000,
	maxClumps: 260,
	bladesPerClump: [5, 12],
	bladeLength: [90, 230],
	bladeWidth: [5, 9],
	bladeRise: [25, 85],		// how far off the floor the tips float
	current: [0.85, -0.5],		// direction the grass streams
	leavesPerPx: 1 / 160000,
	maxLeaves: 120,
	leafScale: [6, 10],
};


export class PondFloor extends THREE.Group {

	/**
	 * @param {Object} opts
	 * @param {THREE.Object3D} [opts.leafScene] - Leaves.glb scene (optional)
	 * @param {string} [opts.seed]
	 */
	constructor(opts = {}) {
		super();
		this.name = 'pond_floor';
		this.opts = { ...DEFAULTS, ...opts };
		this.seed = opts.seed || 'pond_floor';
		this.leafScene = opts.leafScene || null;
		this._size = '';
		this.time = { value: 0 };

		this.pebbleGeom = makePebbleGeometry();
		this.pebbleMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, envMapIntensity: 0.3 });
		this.grassMat = makeGrassMaterial(this.time, this.opts);
		this.leafMats = new Map();		// source material -> darkened copy
	}


	/**
	 * Lays everything out for a w x h page area (centered on 0,0). Skipped if unchanged.
	 */
	build(w, h) {

		const key = `${Math.round(w)}x${Math.round(h)}`;
		if (key === this._size) return;
		this._size = key;
		this._clear();

		const o = this.opts;
		const area = w * h;
		const rnd = new PRNG(this.seed);
		const r = (a, b) => a + rnd.random() * (b - a);
		const pick = (arr) => arr[Math.floor(rnd.random() * arr.length) % arr.length];
		const z0 = o.floorZ;

		// ---- pebbles, clustered with a cheap value-noise mask
		{
			const tries = Math.min(o.maxPebbles * 3, Math.round(area * o.pebblesPerPx * 2));
			const mats = [], cols = [];
			const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s3 = new THREE.Vector3(), p3 = new THREE.Vector3();
			for (let i = 0; i < tries && mats.length < o.maxPebbles; i++) {
				const x = r(-w / 2, w / 2), y = r(-h / 2, h / 2);
				const cl = clusterNoise(x * 0.004, y * 0.004, this.seed);
				if (rnd.random() > cl * cl * 1.6) continue;
				const sz = r(o.pebbleSize[0], o.pebbleSize[1]) * (0.6 + cl * 0.6);
				e.set(r(-0.25, 0.25), r(-0.25, 0.25), r(0, Math.PI * 2));
				q.setFromEuler(e);
				s3.set(sz * r(0.8, 1.3), sz * r(0.7, 1.0), sz * r(0.35, 0.55));
				p3.set(x, y, z0 + s3.z * 0.25);
				m4.compose(p3, q, s3);
				mats.push(m4.clone());
				const c = pick(PEBBLE_COLORS), v = r(0.85, 1.15);
				cols.push(c[0] * v, c[1] * v, c[2] * v);
			}
			if (mats.length) {
				const im = new THREE.InstancedMesh(this.pebbleGeom, this.pebbleMat, mats.length);
				mats.forEach((m, i) => im.setMatrixAt(i, m));
				im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cols), 3);
				im.receiveShadow = true;
				im.computeBoundingSphere();
				this.add(im);
			}
		}

		// ---- eelgrass clumps, in bands so off-screen bands get culled
		{
			const clumps = Math.min(o.maxClumps, Math.round(area * o.clumpsPerPx));
			const blades = [];
			const cur = new THREE.Vector2(...o.current).normalize();
			for (let c = 0; c < clumps; c++) {
				// favour the edges of the page, where the content boxes don't cover the floor
				let x = r(-w / 2, w / 2);
				if (rnd.random() < 0.55) x = Math.sign(x || 1) * r(w * 0.3, w / 2);
				const y = r(-h / 2, h / 2);
				const n = Math.round(r(o.bladesPerClump[0], o.bladesPerClump[1]));
				for (let b = 0; b < n; b++) {
					const a = Math.atan2(cur.y, cur.x) + r(-0.45, 0.45);
					blades.push({
						x: x + r(-18, 18), y: y + r(-18, 18),
						dx: Math.cos(a), dy: Math.sin(a),
						len: r(o.bladeLength[0], o.bladeLength[1]),
						wid: r(o.bladeWidth[0], o.bladeWidth[1]),
						rise: r(o.bladeRise[0], o.bladeRise[1]),
						phase: r(0, Math.PI * 2),
						shade: r(0, 1),
					});
				}
			}
			this._addGrassBands(blades, h, z0);
		}

		// ---- sunken leaves
		if (this.leafScene) {
			const sources = [];
			this.leafScene.traverse((m) => { if (m.isMesh && m.geometry) sources.push(m); });
			const count = Math.min(o.maxLeaves, Math.round(area * o.leavesPerPx));
			if (sources.length && count) {
				const per = new Map();
				for (let i = 0; i < count; i++) {
					const src = pick(sources);
					if (!per.has(src)) per.set(src, []);
					const e = new THREE.Euler(Math.PI / 2 + r(-0.15, 0.15), r(-0.15, 0.15), r(0, Math.PI * 2), 'ZXY');
					const sc = r(o.leafScale[0], o.leafScale[1]);
					per.get(src).push(new THREE.Matrix4().compose(
						new THREE.Vector3(r(-w / 2, w / 2), r(-h / 2, h / 2), z0 + 2),
						new THREE.Quaternion().setFromEuler(e),
						new THREE.Vector3(sc, sc, sc)
					));
				}
				for (const [src, list] of per) {
					const im = new THREE.InstancedMesh(src.geometry, this._leafMaterial(src.material), list.length);
					list.forEach((m, i) => im.setMatrixAt(i, m));
					im.receiveShadow = true;
					im.computeBoundingSphere();
					this.add(im);
				}
			}
		}
	}


	/**
	 * Animates the eelgrass.
	 *
	 * @param {number} t - seconds
	 */
	update(t) {
		this.time.value = t;
	}


	destroy() {
		this._clear();
		this.pebbleGeom.dispose();
		this.pebbleMat.dispose();
		this.grassMat.dispose();
		this.leafMats.forEach(m => m.dispose());
		this.leafMats.clear();
		this.removeFromParent();
	}


	// ------------------------------------------------------------------------------------

	_clear() {
		for (const c of [...this.children]) {
			this.remove(c);
			if (c.userData.ownGeometry) c.geometry.dispose();
			if (c.isInstancedMesh) c.dispose();
		}
	}


	/** Darkened, desaturated-looking, alpha-tested copy of a leaf material (shared per source). */
	_leafMaterial(src) {
		if (this.leafMats.has(src)) return this.leafMats.get(src);
		const m = src.clone();
		m.color = (m.color || new THREE.Color(1, 1, 1)).clone().multiply(new THREE.Color(0.5, 0.45, 0.38));
		m.roughness = 0.9;
		m.metalness = 0;
		m.envMapIntensity = 0.2;
		m.transparent = false;
		m.alphaTest = 0.45;
		m.depthWrite = true;
		this.leafMats.set(src, m);
		return m;
	}


	/**
	 * One ribbon mesh per 1200px band of blades (bounding sphere per band, so culling works).
	 */
	_addGrassBands(blades, h, z0) {

		const SEG = 10;
		const base = new THREE.PlaneGeometry(1, 1, 1, SEG);		// x: across, y: along (-0.5..0.5)
		base.translate(0, 0.5, 0);

		const bandH = 1200;
		const bands = new Map();
		for (const b of blades) {
			const k = Math.floor((b.y + h / 2) / bandH);
			if (!bands.has(k)) bands.set(k, []);
			bands.get(k).push(b);
		}

		for (const [, list] of bands) {
			const g = new THREE.InstancedBufferGeometry();
			g.index = base.index;
			g.setAttribute('position', base.attributes.position);
			g.setAttribute('uv', base.attributes.uv);
			g.setAttribute('normal', base.attributes.normal);
			const n = list.length;
			const aRoot = new Float32Array(n * 3), aDir = new Float32Array(n * 2), aShape = new Float32Array(n * 4);
			let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
			list.forEach((b, i) => {
				aRoot.set([b.x, b.y, z0], i * 3);
				aDir.set([b.dx, b.dy], i * 2);
				aShape.set([b.len, b.wid, b.rise, b.phase + b.shade * 0.001], i * 4);
				minX = Math.min(minX, b.x); maxX = Math.max(maxX, b.x);
				minY = Math.min(minY, b.y); maxY = Math.max(maxY, b.y);
			});
			g.setAttribute('aRoot', new THREE.InstancedBufferAttribute(aRoot, 3));
			g.setAttribute('aDir', new THREE.InstancedBufferAttribute(aDir, 2));
			g.setAttribute('aShape', new THREE.InstancedBufferAttribute(aShape, 4));
			g.setAttribute('aShade', new THREE.InstancedBufferAttribute(new Float32Array(list.map(b => b.shade)), 1));
			g.instanceCount = n;
			const pad = this.opts.bladeLength[1] + 40;
			const c = new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, z0);
			g.boundingSphere = new THREE.Sphere(c, Math.hypot(maxX - minX, maxY - minY) / 2 + pad);
			const mesh = new THREE.Mesh(g, this.grassMat);
			mesh.userData.ownGeometry = true;
			mesh.receiveShadow = true;
			this.add(mesh);
		}
		// the shared base attributes are referenced by every band; nothing to free here
	}
}


// ----------------------------------------------------------------------------------------

/** Smooth-ish 2D value noise in 0..1 for clustering. */
function clusterNoise(x, y, seed) {
	const s = seed.length * 13.37;
	const h = (i, j) => {
		const v = Math.sin(i * 127.1 + j * 311.7 + s) * 43758.5453;
		return v - Math.floor(v);
	};
	const xi = Math.floor(x), yi = Math.floor(y);
	let fx = x - xi, fy = y - yi;
	fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
	const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
	return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}


/** A unit pebble: dented icosahedron. */
function makePebbleGeometry() {
	// low detail + strong dents = a chipped, faceted stone rather than a smooth bead
	const g = new THREE.IcosahedronGeometry(0.5, 1);		// already non-indexed
	const p = g.attributes.position;
	const v = new THREE.Vector3();
	const dent = (x, y, z) => Math.sin(x * 9.1 + y * 3.3) * Math.sin(y * 7.3 - z * 4.1) * Math.sin(z * 6.7 + x * 2.9)
		+ 0.5 * Math.sin(x * 15.3 - z * 11.1) * Math.sin(y * 13.7 + x * 5.5);
	for (let i = 0; i < p.count; i++) {
		v.fromBufferAttribute(p, i);
		v.multiplyScalar(1 + dent(v.x, v.y, v.z) * 0.22);
		v.z = Math.max(v.z, -0.2);					// flat-ish bottom, sits on the floor
		p.setXYZ(i, v.x, v.y, v.z);
	}
	g.computeVertexNormals();						// non-indexed: faceted
	return g;
}


/** Eelgrass ribbon material: MeshStandard + vertex-shader shape and sway. */
function makeGrassMaterial(time, opts) {

	// fully rough: with a dark albedo, any sheen from the sun outweighs the colour
	const m = new THREE.MeshStandardMaterial({
		color: 0xffffff,
		roughness: 1,
		metalness: 0,
		envMapIntensity: 0.25,
		side: THREE.DoubleSide,
	});

	m.onBeforeCompile = (shader) => {
		shader.uniforms.uTime = time;
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', `#include <common>
			uniform float uTime;
			attribute vec3 aRoot;
			attribute vec2 aDir;
			attribute vec4 aShape;		// length, width, rise, phase
			attribute float aShade;
			varying float vAlong;
			varying float vShade;`)
			.replace('#include <beginnormal_vertex>', `
			vec3 objectNormal = vec3(0.0, 0.0, 1.0);
			#ifdef USE_TANGENT
			vec3 objectTangent = vec3(1.0, 0.0, 0.0);
			#endif`)
			.replace('#include <begin_vertex>', `
			float s = position.y;							// 0 root .. 1 tip
			vAlong = s;
			vShade = aShade;
			float len = aShape.x, wid = aShape.y, rise = aShape.z, ph = aShape.w;
			vec2 dir = aDir;
			vec2 perp = vec2(-dir.y, dir.x);
			// undulation travelling down the ribbon, growing towards the tip
			float wave = sin(s * 5.0 - uTime * 1.3 + ph) * (12.0 + len * 0.06) * s;
			float sway = sin(uTime * 0.45 + ph * 1.7) * 10.0 * s * s;
			vec2 along = aRoot.xy + dir * len * s + perp * (wave + sway);
			float w = wid * (1.0 - 0.65 * s) * (0.6 + 0.4 * smoothstep(0.0, 0.08, s));
			vec3 transformed = vec3(along + perp * position.x * w, aRoot.z + rise * pow(s, 0.8) + 1.0);`);

		shader.fragmentShader = shader.fragmentShader
			.replace('#include <common>', `#include <common>
			varying float vAlong;
			varying float vShade;`)
			.replace('#include <color_fragment>', `#include <color_fragment>
			vec3 root = vec3(0.02, 0.045, 0.015);
			vec3 tipA = vec3(0.06, 0.14, 0.035);
			vec3 tipB = vec3(0.11, 0.15, 0.04);
			diffuseColor.rgb = mix(root, mix(tipA, tipB, vShade), smoothstep(0.0, 0.6, vAlong));`);
	};
	m.customProgramCacheKey = () => 'pond-eelgrass';
	return m;
}
