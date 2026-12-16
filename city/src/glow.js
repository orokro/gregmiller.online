/*
	glow.js
	-------

	One instanced batch of soft additive "light" sprites: head/tail lights, light pools on the
	road, traffic signals. Each sprite is a flat quad with a radial falloff and an HDR colour
	(values > 1 feed the bloom). Shape is set per sprite via its matrix (scale x/y), so the
	same batch also draws stretched headlight beams.
*/

import * as THREE from 'three';

const VERT = /* glsl */`
	varying vec2 vUv;
	varying vec3 vColor;
	void main() {
		vUv = uv * 2.0 - 1.0;
		#ifdef USE_INSTANCING_COLOR
			vColor = instanceColor;
		#else
			vColor = vec3(1.0);
		#endif
		gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
	}
`;

const FRAG = /* glsl */`
	uniform float intensity;
	varying vec2 vUv;
	varying vec3 vColor;
	void main() {
		float d = dot(vUv, vUv);
		if (d > 1.0) discard;
		float a = pow(1.0 - d, 2.2);
		gl_FragColor = vec4(vColor * a * intensity, 1.0);
	}
`;

export class Glow {

	/**
	 * @param {number} capacity - max sprites
	 */
	constructor(capacity) {

		this.material = new THREE.ShaderMaterial({
			vertexShader: VERT,
			fragmentShader: FRAG,
			uniforms: { intensity: { value: 1.0 } },
			transparent: true,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
		});

		this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.material, capacity);
		this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
		this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = 10;
		this.mesh.count = 0;
		this.capacity = capacity;

		this._m = new THREE.Matrix4();
		this._arr = this.mesh.instanceMatrix.array;
		this._col = this.mesh.instanceColor.array;
	}


	begin() {
		this.mesh.count = 0;
	}


	/**
	 * Adds a sprite.
	 *
	 * @param {number} x - world x
	 * @param {number} y - world y
	 * @param {number} z - world z
	 * @param {number} sx - size along the sprite's local x
	 * @param {number} sy - size along local y
	 * @param {number} ax - local x axis direction (unit, in the ground plane)
	 * @param {number} ay
	 * @param {number} r - HDR colour
	 * @param {number} g
	 * @param {number} b
	 */
	add(x, y, z, sx, sy, ax, ay, r, g, b) {
		const i = this.mesh.count;
		if (i >= this.capacity) return;
		const o = i * 16, a = this._arr;
		// columns: X = (ax, ay) * sx, Y = (-ay, ax) * sy, Z = up, T = position
		a[o] = ax * sx; a[o + 1] = ay * sx; a[o + 2] = 0; a[o + 3] = 0;
		a[o + 4] = -ay * sy; a[o + 5] = ax * sy; a[o + 6] = 0; a[o + 7] = 0;
		a[o + 8] = 0; a[o + 9] = 0; a[o + 10] = 1; a[o + 11] = 0;
		a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
		const c = this._col, k = i * 3;
		c[k] = r; c[k + 1] = g; c[k + 2] = b;
		this.mesh.count = i + 1;
	}


	end() {
		this.mesh.instanceMatrix.needsUpdate = true;
		this.mesh.instanceColor.needsUpdate = true;
		this.mesh.instanceMatrix.clearUpdateRanges?.();
		this.mesh.instanceColor.clearUpdateRanges?.();
	}
}
