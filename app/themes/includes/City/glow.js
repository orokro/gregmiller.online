/*
	glow.js
	-------

	One instanced batch of soft additive "light" sprites: head/tail lights, headlight beams,
	light pools on the road, traffic signals. Each sprite is a flat quad with an HDR colour
	(values > 1 feed the bloom) and a shape:

	  0 = round glow (radial falloff)
	  1 = headlight cone: starts as a small rounded spot at the quad's -X end and fans out
	      towards +X, fading as it widens and gets further away

	Size and direction come from the sprite's matrix (scale x/y, local X = forward).
*/

import * as THREE from 'three';

const VERT = /* glsl */`
	attribute float aShape;
	varying vec2 vUv;
	varying vec3 vColor;
	varying float vShape;
	void main() {
		vUv = uv * 2.0 - 1.0;
		vShape = aShape;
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
	varying float vShape;

	void main() {
		float a;
		if (vShape < 0.5) {
			float d = dot(vUv, vUv);
			if (d > 1.0) discard;
			a = pow(1.0 - d, 2.2);
		} else {
			// t: 0 at the lamp, 1 at the far end; y: -1..1 across
			float t = clamp(vUv.x * 0.5 + 0.5, 0.0, 1.0);	// clamp: pow() of a tiny negative is NaN
			float y = vUv.y;
			float halfW = 0.16 + 0.84 * t;					// the cone widens
			float side = 1.0 - smoothstep(halfW * 0.35, halfW, abs(y));
			float along = pow(1.0 - t, 1.7);				// and fades with distance
			// rounded start: a soft spot where the beam leaves the lamp
			vec2 q = vec2((t - 0.05) * 6.0, y * 2.4);
			float cap = exp(-dot(q, q) * 5.0);
			a = side * along * smoothstep(0.0, 0.05, t) + cap * 0.55;
			if (a < 0.002) discard;
		}
		gl_FragColor = vec4(vColor * a * intensity, 1.0);
	}
`;

export const GLOW_ROUND = 0;
export const GLOW_CONE = 1;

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

		const geom = new THREE.PlaneGeometry(1, 1);
		this._shape = new Float32Array(capacity);
		const shapeAttr = new THREE.InstancedBufferAttribute(this._shape, 1);
		shapeAttr.setUsage(THREE.DynamicDrawUsage);
		geom.setAttribute('aShape', shapeAttr);
		this._shapeAttr = shapeAttr;

		this.mesh = new THREE.InstancedMesh(geom, this.material, capacity);
		this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
		this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = 10;
		this.mesh.count = 0;
		this.capacity = capacity;

		this._arr = this.mesh.instanceMatrix.array;
		this._col = this.mesh.instanceColor.array;
	}


	begin() {
		this.mesh.count = 0;
	}


	/**
	 * Adds a sprite.
	 *
	 * @param {number} x - world x of the sprite's centre
	 * @param {number} y - world y
	 * @param {number} z - world z
	 * @param {number} sx - size along the sprite's local x (forward)
	 * @param {number} sy - size along local y
	 * @param {number} ax - local x axis direction (unit, in the ground plane)
	 * @param {number} ay
	 * @param {number} r - HDR colour
	 * @param {number} g
	 * @param {number} b
	 * @param {number} [shape] - GLOW_ROUND or GLOW_CONE
	 */
	add(x, y, z, sx, sy, ax, ay, r, g, b, shape = GLOW_ROUND) {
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
		this._shape[i] = shape;
		this.mesh.count = i + 1;
	}


	end() {
		this.mesh.instanceMatrix.needsUpdate = true;
		this.mesh.instanceColor.needsUpdate = true;
		this._shapeAttr.needsUpdate = true;
		this.mesh.instanceMatrix.clearUpdateRanges?.();
		this.mesh.instanceColor.clearUpdateRanges?.();
		this._shapeAttr.clearUpdateRanges?.();
	}
}
