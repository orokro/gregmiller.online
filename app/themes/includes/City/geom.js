/*
	geom.js
	-------

	Geometry helpers.
*/

import * as THREE from 'three';

/**
 * Clones a geometry with every attribute as plain Float32 (non-interleaved, not normalized).
 * meshopt / quantized glTF stores positions as normalized int16; baking a transform into
 * those clamps everything to [-1, 1], so convert first.
 *
 * @param {THREE.BufferGeometry} src
 * @returns {THREE.BufferGeometry}
 */
export function toFloatGeometry(src) {
	const g = new THREE.BufferGeometry();
	for (const [name, attr] of Object.entries(src.attributes)) {
		const n = attr.count, size = attr.itemSize;
		const arr = new Float32Array(n * size);
		for (let i = 0; i < n; i++) {
			arr[i * size] = attr.getX(i);
			if (size > 1) arr[i * size + 1] = attr.getY(i);
			if (size > 2) arr[i * size + 2] = attr.getZ(i);
			if (size > 3) arr[i * size + 3] = attr.getW(i);
		}
		g.setAttribute(name, new THREE.BufferAttribute(arr, size));
	}
	if (src.index) g.setIndex(src.index.clone());
	for (const grp of src.groups) g.addGroup(grp.start, grp.count, grp.materialIndex);
	return g;
}
