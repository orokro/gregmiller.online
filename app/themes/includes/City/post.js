/*
	post.js
	-------

	(City theme copy of city/src/post.js, with screen-anchored tilt-shift/vignette for the
	site's live strip, output to the bound target, and dispose().)

	Small hand-rolled post pipeline (cheaper than EffectComposer, and it does exactly what
	the city needs):

	  scene -> HDR target (MSAA)
	  bloom:  bright-pass + downsample to 1/2, then 1/4, 1/8, 1/16 (dual-filter downsample),
	          then back up 1/8, 1/4, 1/2 with a tent filter, adding each level on the way
	  tilt:   same chain without the bright-pass, upsampled back without adding (a smooth,
	          wide blur), only when tilt-shift is on
	  composite: tilt-shift mix, bloom, exposure, ACES, colour grade, vignette, grain -> screen

	Downsampling in steps (each tap averaging several source pixels) is what keeps small bright
	things (signals, headlights) from turning into flickering blocks. The bright-pass also
	weights samples by 1/(1+luma) (Karis average) so single hot pixels don't sparkle.
*/

import * as THREE from 'three';

const VERT = /* glsl */`
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = vec4(position.xy, 0.0, 1.0);
	}
`;

// dual-filter downsample: centre + 4 diagonal half-texel taps (each bilinear = 4 texels)
const DOWN = /* glsl */`
	uniform sampler2D tSrc;
	uniform vec2 texel;			// source texel size
	uniform float threshold;	// < 0: no bright-pass
	uniform float knee;
	varying vec2 vUv;

	vec3 bright(vec3 c) {
		if (threshold < 0.0) return c;
		float l = max(max(c.r, c.g), c.b);
		// soft knee
		float rq = clamp(l - threshold + knee, 0.0, 2.0 * knee);
		rq = rq * rq / (4.0 * knee + 1e-4);
		float w = max(rq, l - threshold) / max(l, 1e-4);
		return c * w;
	}

	vec3 tap(vec2 uv, out float w) {
		vec3 c = texture2D(tSrc, uv).rgb;
		// one NaN/inf pixel would otherwise be smeared into a big dark blob by the chain
		if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
		c = bright(c);
		// Karis average on the first (bright-pass) level only
		w = threshold >= 0.0 ? 1.0 / (1.0 + max(max(c.r, c.g), c.b)) : 1.0;
		return c * w;
	}

	void main() {
		vec2 h = texel * 0.5;
		float w0, w1, w2, w3, w4;
		vec3 c = tap(vUv, w0) * 4.0;
		c += tap(vUv + vec2(-h.x, -h.y), w1);
		c += tap(vUv + vec2( h.x, -h.y), w2);
		c += tap(vUv + vec2(-h.x,  h.y), w3);
		c += tap(vUv + vec2( h.x,  h.y), w4);
		float wsum = w0 * 4.0 + w1 + w2 + w3 + w4;
		gl_FragColor = vec4(c / wsum, 1.0);
	}
`;

// dual-filter upsample (tent) of the smaller level, plus the same-size level scaled by addCur
const UP = /* glsl */`
	uniform sampler2D tLow;
	uniform sampler2D tCur;
	uniform vec2 texel;			// tLow texel size
	uniform float addCur;
	varying vec2 vUv;

	void main() {
		vec2 h = texel * 0.5;
		vec3 c = texture2D(tLow, vUv + vec2(-h.x * 2.0, 0.0)).rgb;
		c += texture2D(tLow, vUv + vec2(-h.x, h.y)).rgb * 2.0;
		c += texture2D(tLow, vUv + vec2(0.0, h.y * 2.0)).rgb;
		c += texture2D(tLow, vUv + vec2(h.x, h.y)).rgb * 2.0;
		c += texture2D(tLow, vUv + vec2(h.x * 2.0, 0.0)).rgb;
		c += texture2D(tLow, vUv + vec2(h.x, -h.y)).rgb * 2.0;
		c += texture2D(tLow, vUv + vec2(0.0, -h.y * 2.0)).rgb;
		c += texture2D(tLow, vUv + vec2(-h.x, -h.y)).rgb * 2.0;
		c /= 12.0;
		if (addCur > 0.0) c += texture2D(tCur, vUv).rgb * addCur;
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
	uniform sampler2D tMask;	// things that float above the city stay sharp (r = 1)
	uniform float useMask;
	uniform float saturation;
	uniform vec3 lift;
	uniform vec3 gain;
	uniform float vignette;
	uniform float grain;
	uniform float time;
	uniform vec3 screenMap;		// (screen-centre v in this render, screen height / render height, 1 = screen effects on)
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

		// position on the actual screen: the rendered region (the site's live strip) is
		// taller than the viewport, so tilt-shift and vignette are anchored to the screen
		float sy = (vUv.y - screenMap.x) / max(screenMap.y, 1e-4);	// -0.5..0.5 on screen
		float fx = screenMap.z;

		// tilt-shift: blur away from a horizontal band through the middle of the screen
		if (tilt * fx > 0.0) {
			float d = abs(sy) * 2.0;
			float m = smoothstep(tiltFocus, tiltFocus + tiltFeather, d) * tilt;
			m *= 1.0 - useMask * texture2D(tMask, vUv).r;
			col = mix(sharp, texture2D(tBlur, vUv).rgb, m);
		}

		col += texture2D(tBloom, vUv).rgb * (bloomStrength * 0.25);	// 4 levels summed
		col = aces(col * exposure);

		// grade: lift shadows / tint highlights, then saturation
		col = col * gain + lift * (1.0 - col);
		float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
		col = mix(vec3(l), col, saturation);

		// vignette
		vec2 q = vec2(vUv.x - 0.5, sy);
		col *= 1.0 - vignette * fx * dot(q, q) * 2.0;

		col = toSRGB(clamp(col, 0.0, 1.0));
		col += (hash(vUv * 1024.0 + time) - 0.5) * grain;
		gl_FragColor = vec4(col, 1.0);
	}
`;

const LEVELS = 4;		// 1/2, 1/4, 1/8, 1/16

export class Post {

	/**
	 * @param {THREE.WebGLRenderer} renderer
	 */
	constructor(renderer) {

		this.renderer = renderer;

		const mk = (samples = 0) => {
			const t = new THREE.WebGLRenderTarget(1, 1, {
				type: THREE.HalfFloatType,
				samples,
				depthBuffer: samples > 0,
			});
			t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter;
			return t;
		};
		this.rtScene = mk(4);
		this.down = Array.from({ length: LEVELS }, () => mk());		// bloom chain, down
		this.up = Array.from({ length: LEVELS - 1 }, () => mk());		// bloom chain, up
		this.tDown = Array.from({ length: 3 }, () => mk());			// tilt chain (1/2, 1/4, 1/8)
		this.tUp = Array.from({ length: 2 }, () => mk());

		// sharp mask (half res, 8-bit): what's on the mask layer, drawn plain white
		this.rtMask = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
		this.rtMask.texture.minFilter = this.rtMask.texture.magFilter = THREE.LinearFilter;
		this.maskMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
		this._black = new THREE.Color(0x000000);

		const mat = (frag, uniforms) => new THREE.ShaderMaterial({
			vertexShader: VERT, fragmentShader: frag, uniforms,
			depthTest: false, depthWrite: false,
		});
		this.downMat = mat(DOWN, {
			tSrc: { value: null }, texel: { value: new THREE.Vector2() },
			threshold: { value: -1 }, knee: { value: 0.5 },
		});
		this.upMat = mat(UP, {
			tLow: { value: null }, tCur: { value: null },
			texel: { value: new THREE.Vector2() }, addCur: { value: 1 },
		});
		this.compMat = mat(COMPOSITE, {
			tScene: { value: this.rtScene.texture },
			tBlur: { value: this.tUp[1].texture },
			tBloom: { value: this.up[LEVELS - 2].texture },
			exposure: { value: 1.0 },
			bloomStrength: { value: 0.8 },
			bloomThreshold: { value: 1.0 },
			tilt: { value: 0.0 },
			tiltFocus: { value: 0.22 },
			tiltFeather: { value: 0.45 },
			tMask: { value: this.rtMask.texture },
			useMask: { value: 0 },
			saturation: { value: 1.0 },
			lift: { value: new THREE.Vector3(0, 0, 0) },
			gain: { value: new THREE.Vector3(1, 1, 1) },
			vignette: { value: 0.35 },
			grain: { value: 0.02 },
			time: { value: 0 },
			screenMap: { value: new THREE.Vector3(0.5, 1, 1) },
		});

		this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.downMat);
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
		const sz = i => [Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))];
		this.down.forEach((t, i) => t.setSize(...sz(i)));
		this.up.forEach((t, i) => t.setSize(...sz(i)));			// up[i] matches down[i]
		this.tDown.forEach((t, i) => t.setSize(...sz(i)));
		this.tUp.forEach((t, i) => t.setSize(...sz(i)));
		this.rtMask.setSize(...sz(0));
	}


	_pass(mat, target) {
		this.quad.material = mat;
		this.renderer.setRenderTarget(target);
		this.renderer.render(this.quadScene, this.quadCam);
	}


	_down(src, dst, threshold) {
		const u = this.downMat.uniforms;
		u.tSrc.value = src.texture;
		u.texel.value.set(1 / src.width, 1 / src.height);
		u.threshold.value = threshold;
		this._pass(this.downMat, dst);
	}


	_up(low, cur, dst, addCur) {
		const u = this.upMat.uniforms;
		u.tLow.value = low.texture;
		u.tCur.value = cur ? cur.texture : low.texture;
		u.texel.value.set(1 / low.width, 1 / low.height);
		u.addCur.value = addCur;
		this._pass(this.upMat, dst);
	}


	/**
	 * Renders the scene through the pipeline into whatever target is bound (the canvas).
	 *
	 * @param {THREE.Scene} scene
	 * @param {THREE.Camera} camera
	 * @param {number} time - seconds
	 * @param {{centerV:number, scaleV:number, on:boolean}} [screen] - where the screen sits in
	 *        this render (v of its centre, its height as a fraction of the render), and whether
	 *        screen-anchored effects (tilt-shift, vignette) apply at all (not for flat tiles or
	 *        the underlay: they'd show seams)
	 * @param {number} [maskLayer] - layer whose objects tilt-shift leaves sharp (-1 = none)
	 */
	render(scene, camera, time, screen = { centerV: 0.5, scaleV: 1, on: true }, maskLayer = -1) {

		const r = this.renderer;
		const out = r.getRenderTarget();
		const buf = new THREE.Vector2();
		if (out) buf.set(out.width, out.height);
		else r.getDrawingBufferSize(buf);
		this.setSize(buf.x, buf.y);

		r.setRenderTarget(this.rtScene);
		r.render(scene, camera);

		const u = this.compMat.uniforms;

		// bloom: down 1/2 (bright-pass) .. 1/16, then up to 1/2 adding each level
		if (u.bloomStrength.value > 0) {
			const D = this.down, U = this.up;
			this._down(this.rtScene, D[0], u.bloomThreshold.value);
			for (let i = 1; i < LEVELS; i++) this._down(D[i - 1], D[i], -1);
			this._up(D[LEVELS - 1], D[LEVELS - 2], U[LEVELS - 2], 1);
			for (let i = LEVELS - 3; i >= 0; i--) this._up(U[i + 1], D[i], U[i], 1);
			u.tBloom.value = U[0].texture;
		}

		u.screenMap.value.set(screen.centerV, screen.scaleV, screen.on ? 1 : 0);

		// tilt-shift blur: down to 1/8 and back up to 1/2, no adding
		if (u.tilt.value > 0 && screen.on) {
			const D = this.tDown, U = this.tUp;
			this._down(this.rtScene, D[0], -1);
			this._down(D[0], D[1], -1);
			this._down(D[1], D[2], -1);
			this._up(D[2], null, U[1], 0);
			this._up(U[1], null, U[0], 0);
			u.tBlur.value = U[0].texture;
			u.useMask.value = maskLayer >= 0 ? this._renderMask(scene, camera, maskLayer) : 0;
		}

		u.time.value = time % 100;
		this._pass(this.compMat, out);
	}


	/**
	 * Draws the mask layer's objects in plain white into rtMask.
	 *
	 * @returns {number} 1 if anything is on that layer (else the mask is skipped)
	 */
	_renderMask(scene, camera, layer) {
		let any = false;
		scene.traverseVisible((o) => { if (!any && o.isMesh && o.layers.isEnabled(layer)) any = true; });
		if (!any) return 0;

		const r = this.renderer;
		const layers = camera.layers.mask, bg = scene.background, ov = scene.overrideMaterial;
		const clear = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
		camera.layers.set(layer);
		scene.background = null;
		scene.overrideMaterial = this.maskMat;
		r.setClearColor(this._black, 1);
		r.setRenderTarget(this.rtMask);
		r.clear();
		r.render(scene, camera);
		camera.layers.mask = layers;
		scene.background = bg;
		scene.overrideMaterial = ov;
		r.setClearColor(clear, alpha);
		return 1;
	}


	/**
	 * Frees every render target and material.
	 */
	dispose() {
		this.rtScene.dispose();
		this.rtMask.dispose();
		this.maskMat.dispose();
		for (const t of [...this.down, ...this.up, ...this.tDown, ...this.tUp]) t.dispose();
		this.downMat.dispose();
		this.upMat.dispose();
		this.compMat.dispose();
		this.quad.geometry.dispose();
	}
}
