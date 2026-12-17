/*
	cars.js
	-------

	Draws the traffic sim's cars with instancing: one InstancedMesh per (car model, part), so
	the whole fleet is ~40 draw calls no matter how many cars there are. Also feeds head/tail
	light sprites into the glow batch. Only cars near the visible part of the page are drawn.
*/

import * as THREE from 'three';
import { toFloatGeometry } from './geom.js';
import { GLOW_CONE } from './glow.js';

// headlight colours: warm halogen (most), plain white, cool LED/xenon, yellowed old ones
const HEADLIGHTS = [
	[1.0, 0.86, 0.62], [1.0, 0.84, 0.58], [1.0, 0.9, 0.7], [1.0, 0.86, 0.62],
	[0.95, 0.95, 0.92], [0.92, 0.95, 1.0],
	[0.8, 0.9, 1.1], [0.78, 0.88, 1.12],
	[1.0, 0.78, 0.42],
];

export class CarRenderer {

	/**
	 * @param {THREE.Object3D} gltfScene - loaded cars.glb scene
	 * @param {Object} cfg
	 * @param {number} capacity - max cars drawn per model
	 */
	constructor(gltfScene, cfg, capacity) {

		this.cfg = cfg;
		this.group = new THREE.Group();
		this.types = [];			// [{len, wid, parts:[InstancedMesh]}]

		// model space (Y up, nose towards -Z, metres) -> world (Z up, nose towards +Y, px)
		const base = new THREE.Matrix4()
			.makeScale(cfg.carScale, cfg.carScale, cfg.carScale)
			.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));

		gltfScene.updateMatrixWorld(true);
		const invRoot = new THREE.Matrix4().copy(gltfScene.matrixWorld).invert();

		for (const node of gltfScene.children) {

			const meshes = [];
			node.traverse(o => { if (o.isMesh) meshes.push(o); });
			if (!meshes.length) continue;

			// footprint from the model's bounding box
			const box = new THREE.Box3().setFromObject(node);
			const size = box.getSize(new THREE.Vector3());
			const centre = box.getCenter(new THREE.Vector3());

			const parts = [];
			for (const m of meshes) {
				const g = toFloatGeometry(m.geometry);
				g.userData.cityOwned = true;
				const rel = new THREE.Matrix4().multiplyMatrices(invRoot, m.matrixWorld);
				// centre the car on its footprint, wheels on the ground
				rel.premultiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
				g.applyMatrix4(rel);
				g.applyMatrix4(base);

				const mat = m.material.clone();
				mat.userData.cityOwned = true;
				if (mat.transparent) {
					// glass: keep it dark and glossy, opaque reads better from above
					mat.transparent = false;
					mat.opacity = 1;
					mat.color.setRGB(0.02, 0.025, 0.03);
					mat.roughness = 0.08;
					mat.metalness = 0.6;
				}
				const im = new THREE.InstancedMesh(g, mat, capacity);
				im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
				im.castShadow = true;
				im.receiveShadow = false;
				im.frustumCulled = false;
				im.count = 0;
				parts.push(im);
				this.group.add(im);
			}

			this.types.push({
				name: node.name,
				len: size.z * cfg.carScale,
				wid: size.x * cfg.carScale,
				parts,
			});
		}

		this._m = new THREE.Matrix4();
		this._counts = new Int32Array(this.types.length);
	}


	/**
	 * Footprints for the traffic sim.
	 */
	get footprints() {
		return this.types.map(t => ({ len: t.len, wid: t.wid }));
	}


	/**
	 * Writes instance matrices for the visible cars and adds their lights.
	 *
	 * @param {Array} cars - traffic sim cars (poses already updated, page coords)
	 * @param {{x:number,y:number,w:number,h:number}} rect - visible page rect
	 * @param {import('./glow.js').Glow} glow
	 * @param {number} lights - 0..1, how lit the head/tail lights are (night = 1)
	 * @param {number} [k] - global layout scale
	 */
	update(cars, rect, glow, lights, k = 1) {

		const counts = this._counts;
		counts.fill(0);
		const pad = 80 * k;
		const y0 = rect.y - pad, y1 = rect.y + rect.h + pad;
		const m = this._m.elements;

		for (const car of cars) {
			if (car.y < y0 || car.y > y1) continue;
			const t = this.types[car.type];
			const i = counts[car.type]++;

			// heading in world (y flipped)
			const hx = car.hx, hy = -car.hy;
			const wx = car.x, wy = -car.y;

			// rotation about Z taking +Y to (hx, hy)
			m[0] = hy * k; m[1] = -hx * k; m[2] = 0; m[3] = 0;
			m[4] = hx * k; m[5] = hy * k; m[6] = 0; m[7] = 0;
			m[8] = 0; m[9] = 0; m[10] = k; m[11] = 0;
			m[12] = wx; m[13] = wy; m[14] = 0; m[15] = 1;
			for (const p of t.parts)
				p.setMatrixAt(i, this._m);

			if (lights > 0.01) {
				const fl = car.len * 0.5, sw = car.wid * 0.32;
				const sx = -hy, sy = hx;			// sideways (perpendicular to heading)
				const tint = HEADLIGHTS[car.id % HEADLIGHTS.length];
				const pw = 0.85 + ((car.id * 2654435761) >>> 0) % 1000 / 1000 * 0.35;	// per-car strength
				const hl = 2.2 * lights * pw, tl = (car.braking ? 3.0 : 1.1) * Math.max(lights, 0.25);
				const z = 6 * k, hs = 8 * k, ts = 7 * k;
				// headlights
				glow.add(wx + hx * fl + sx * sw, wy + hy * fl + sy * sw, z, hs, hs, 1, 0, tint[0] * hl, tint[1] * hl, tint[2] * hl);
				glow.add(wx + hx * fl - sx * sw, wy + hy * fl - sy * sw, z, hs, hs, 1, 0, tint[0] * hl, tint[1] * hl, tint[2] * hl);
				// beam on the road: a cone from the nose, widening and fading
				const bl = 104 * k, bw = 74 * k, bi = 0.42 * lights * pw;
				glow.add(wx + hx * (fl - 4 * k + bl / 2), wy + hy * (fl - 4 * k + bl / 2), 1, bl, bw, hx, hy,
					tint[0] * bi, tint[1] * bi, tint[2] * bi, GLOW_CONE);
				// tail lights
				glow.add(wx - hx * fl + sx * sw, wy - hy * fl + sy * sw, z, ts, ts, 1, 0, 1.6 * tl, 0.08 * tl, 0.05 * tl);
				glow.add(wx - hx * fl - sx * sw, wy - hy * fl - sy * sw, z, ts, ts, 1, 0, 1.6 * tl, 0.08 * tl, 0.05 * tl);
			}
		}

		this.types.forEach((t, k) => {
			for (const p of t.parts) {
				p.count = counts[k];
				p.instanceMatrix.needsUpdate = true;
			}
		});
	}
}
