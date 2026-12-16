/*
	post.js
	-------

	Small hand-rolled post pipeline (cheaper than EffectComposer, and it does exactly what
	the city needs):

	  scene  -> HDR target (MSAA)
	         -> half res, blurred            (for tilt-shift)
	         -> quarter res, bright, blurred (bloom: lit windows, head/tail lights, signals)
	  composite: tilt-shift mix, bloom, exposure, ACES, colour grade, vignette, grain -> screen
*/

import * as THREE from 'three';

const VERT = /* glsl */`
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = vec4(position.xy, 0.0, 1.0);
	}
`;

const BLUR = /* glsl */`
	uniform sampler2D tSrc;
	uniform vec2 dir;			// texel step * direction
	uniform float threshold;	// < 0: plain blur, else bright-pass first
	varying vec2 vUv;

	vec3 tap(vec2 uv) {
		vec3 c = texture2D(tSrc, uv).rgb;
		if (threshold >= 0.0) {
			float l = max(max(c.r, c.g), c.b);
			c *= smoothstep(threshold, threshold + 0.6, l);
		}
		return c;
	}

	void main() {
		// 9-tap gaussian using linear sampling (5 fetches)
		vec3 c = tap(vUv) * 0.2270270270;
		c += tap(vUv + dir * 1.3846153846) * 0.3162162162;
		c += tap(vUv - dir * 1.3846153846) * 0.3162162162;
		c += tap(vUv + dir * 3.2307692308) * 0.0702702703;
		c += tap(vUv - dir * 3.2307692308) * 0.0702702703;
		gl_FragColor = vec4(c, 1.0);
	}
`;

const COMPOSITE = /* glsl */`
	uniform sampler2D tScene;
	uniform sampler2D tBlur;
	uniform sampler2D tBloom;
	uniform float exposure;
	uniform float bloomStrength;
	uniform float tilt;			// 0 = off
	uniform float tiltFocus;	// half-height of the sharp band (0..1 of screen)
	uniform float tiltFeather;
	uniform float saturation;
	uniform vec3 lift;
	uniform vec3 gain;
	uniform float vignette;
	uniform float grain;
	uniform float time;
	varying vec2 vUv;

	vec3 aces(vec3 x) {
		const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
		return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
	}

	vec3 toSRGB(vec3 c) {
		return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
	}

	float hash(vec2 p) {
		return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
	}

	void main() {

		vec3 sharp = texture2D(tScene, vUv).rgb;
		vec3 col = sharp;

		// tilt-shift: blur away from a horizontal band through the middle
		if (tilt > 0.0) {
			float d = abs(vUv.y - 0.5) * 2.0;
			float m = smoothstep(tiltFocus, tiltFocus + tiltFeather, d) * tilt;
			col = mix(sharp, texture2D(tBlur, vUv).rgb, m);
		}

		col += texture2D(tBloom, vUv).rgb * bloomStrength;
		col = aces(col * exposure);

		// grade: lift shadows / tint highlights, then saturation
		col = col * gain + lift * (1.0 - col);
		float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
		col = mix(vec3(l), col, saturation);

		// vignette
		vec2 q = vUv - 0.5;
		col *= 1.0 - vignette * dot(q, q) * 2.0;

		col = toSRGB(clamp(col, 0.0, 1.0));
		col += (hash(vUv * 1024.0 + time) - 0.5) * grain;
		gl_FragColor = vec4(col, 1.0);
	}
`;

export class Post {

	/**
	 * @param {THREE.WebGLRenderer} renderer
	 */
	constructor(renderer) {

		this.renderer = renderer;
		this.enabled = true;

		const mk = (samples = 0) => new THREE.WebGLRenderTarget(1, 1, {
			type: THREE.HalfFloatType,
			samples,
			depthBuffer: samples > 0,
		});
		this.rtScene = mk(4);
		this.rtHalfA = mk();
		this.rtHalfB = mk();
		this.rtQuarterA = mk();
		this.rtQuarterB = mk();

		this.blurMat = new THREE.ShaderMaterial({
			vertexShader: VERT, fragmentShader: BLUR,
			uniforms: { tSrc: { value: null }, dir: { value: new THREE.Vector2() }, threshold: { value: -1 } },
			depthTest: false, depthWrite: false,
		});

		this.compMat = new THREE.ShaderMaterial({
			vertexShader: VERT, fragmentShader: COMPOSITE,
			uniforms: {
				tScene: { value: this.rtScene.texture },
				tBlur: { value: this.rtHalfA.texture },
				tBloom: { value: this.rtQuarterA.texture },
				exposure: { value: 1.0 },
				bloomStrength: { value: 0.8 },
				tilt: { value: 0.0 },
				tiltFocus: { value: 0.22 },
				tiltFeather: { value: 0.45 },
				saturation: { value: 1.0 },
				lift: { value: new THREE.Vector3(0, 0, 0) },
				gain: { value: new THREE.Vector3(1, 1, 1) },
				vignette: { value: 0.35 },
				grain: { value: 0.025 },
				time: { value: 0 },
			},
			depthTest: false, depthWrite: false,
		});

		this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurMat);
		this.quad.frustumCulled = false;
		this.quadScene = new THREE.Scene();
		this.quadScene.add(this.quad);
		this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

		this.size = { w: 0, h: 0 };
	}


	setSize(w, h) {
		if (w === this.size.w && h === this.size.h) return;
		this.size = { w, h };
		this.rtScene.setSize(w, h);
		const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
		this.rtHalfA.setSize(hw, hh);
		this.rtHalfB.setSize(hw, hh);
		const qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);
		this.rtQuarterA.setSize(qw, qh);
		this.rtQuarterB.setSize(qw, qh);
	}


	_pass(mat, target) {
		this.quad.material = mat;
		this.renderer.setRenderTarget(target);
		this.renderer.render(this.quadScene, this.quadCam);
	}


	_blur(src, tmp, dst, w, h, threshold, spread) {
		const u = this.blurMat.uniforms;
		u.tSrc.value = src.texture;
		u.threshold.value = threshold;
		u.dir.value.set(spread / w, 0);
		this._pass(this.blurMat, tmp);
		u.tSrc.value = tmp.texture;
		u.threshold.value = -1;
		u.dir.value.set(0, spread / h);
		this._pass(this.blurMat, dst);
	}


	/**
	 * Renders the scene through the pipeline to the screen.
	 */
	render(scene, camera, time) {

		const r = this.renderer;
		const buf = r.getDrawingBufferSize(new THREE.Vector2());
		this.setSize(buf.x, buf.y);

		r.setRenderTarget(this.rtScene);
		r.render(scene, camera);

		const { w, h } = this.size;
		const u = this.compMat.uniforms;

		// half-res blur for tilt-shift (only when it's on)
		if (u.tilt.value > 0) {
			this._blur(this.rtScene, this.rtHalfB, this.rtHalfA, w >> 1, h >> 1, -1, 1.2);
			this._blur(this.rtHalfA, this.rtHalfB, this.rtHalfA, w >> 1, h >> 1, -1, 2.4);
		}

		// quarter-res bloom from the bright parts, blurred twice for a wider glow
		if (u.bloomStrength.value > 0) {
			this._blur(this.rtScene, this.rtQuarterB, this.rtQuarterA, w >> 2, h >> 2, 1.0, 1.5);
			this._blur(this.rtQuarterA, this.rtQuarterB, this.rtQuarterA, w >> 2, h >> 2, -1, 2.5);
		}

		u.time.value = time % 100;
		this._pass(this.compMat, null);
	}
}
