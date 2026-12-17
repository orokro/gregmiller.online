/*
	CityTheme.js
	------------

	Top-down night city (GTA 2 style) under the page. Ported from the standalone demo in
	/city (npm run city) - see city/README.md for how the layout, traffic and rendering work.

	- The content boxes (Container3D) sit on city blocks: buildings stick out around each
	  post, streets run between posts, avenues left and right, more back-to-back blocks on
	  wide screens. Top/bottom rows and the outer columns are cut by the page edges so the
	  city reads as continuing off the page. Everything is re-solved whenever the page
	  layout changes (layout.js).
	- Traffic is simulated (traffic.js): it never collides or gridlocks, and cars only
	  appear off screen. It animates in parallax mode; flat mode is a still frame.
	- The theme renders its regions itself (renderRegion) through a small post pipeline:
	  bloom, ACES, grade, vignette and tilt-shift (post.js).

	Settings (mood, tilt-shift, traffic, roof colour...) live in localStorage
	('gm-city-settings') and can be changed from the debug console: `city`.
*/

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import { CFG } from './includes/City/config.js';
import { computeLayout } from './includes/City/layout.js';
import { buildNetwork, pointAt } from './includes/City/roads.js';
import { Traffic } from './includes/City/traffic.js';
import { Kit, buildCity } from './includes/City/city.js';
import { CarRenderer } from './includes/City/cars.js';
import { Glow } from './includes/City/glow.js';
import { Post } from './includes/City/post.js';

const SETTINGS_KEY = 'gm-city-settings';
const FLOAT_GLOW = 0.18;		// cool glow on floating glass at night
const SHARP_LAYER = 7;		// floating custom 3D elements: tilt-shift leaves these sharp

const MOODS = {
	night: {
		hemi: [0x26324d, 0x0a0c10, 0.42], sun: [0x9fb2ff, 0.55], env: 0.07, windows: 1, lights: 1,
		exposure: 1.0, bloom: 1.0, sat: 1.0, lift: [0.01, 0.018, 0.04], gain: [0.92, 0.93, 0.98], vignette: 0.55,
		bg: 0x07080b,
	},
	dusk: {
		hemi: [0x8a6f80, 0x1a1410, 0.7], sun: [0xffa66b, 1.5], env: 0.4, windows: 0.6, lights: 0.6,
		exposure: 1.05, bloom: 0.6, sat: 1.1, lift: [0.02, 0.01, 0.04], gain: [1.04, 0.96, 0.9], vignette: 0.4,
		bg: 0x120d10,
	},
	day: {
		hemi: [0xa9c2e0, 0x4a4030, 1.2], sun: [0xfff1dd, 2.6], env: 0.7, windows: 0, lights: 0,
		exposure: 1.0, bloom: 0.12, sat: 1.05, lift: [0, 0, 0], gain: [1.02, 1.0, 0.97], vignette: 0.3,
		bg: 0x8a8f96,
	},
};

const SUN_DIR = new THREE.Vector3(-0.45, 0.55, 1).normalize();


/**
 * Old-bulb flicker: mostly steady with a faint buzz, now and then a stutter of dips.
 */
function lampFlicker(t) {
	const burst = Math.sin(t * 0.7) * Math.sin(t * 1.13 + 1.7);
	if (burst < 0.55) return 0.94 + 0.06 * Math.sin(t * 47);
	const n = Math.sin(t * 23.0) * Math.sin(t * 37.0 + 0.5);
	return n > 0.15 ? 0.25 + 0.2 * n : 0.9;
}


/**
 * Frees what a city build created under an object: its own geometries, materials and
 * textures (marked userData.cityOwned) and every InstancedMesh's instance buffers. Shared
 * kit / model resources are left alone - the next build reuses them.
 */
function disposeTree(root) {
	const seen = new Set();
	const free = (x) => {
		if (x && x.userData && x.userData.cityOwned && !seen.has(x)) {
			seen.add(x);
			x.dispose();
		}
	};
	root.traverse((o) => {
		if (o.isInstancedMesh) o.dispose();
		free(o.geometry);
		const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
		for (const m of mats) {
			for (const k of ['map', 'emissiveMap', 'normalMap']) free(m[k]);
			free(m);
		}
	});
}


/**
 * Disposes once the manager isn't compiling shaders in the background any more: three
 * polls the programs of every material it's compiling, and freeing one mid-poll breaks it.
 */
function disposeWhenIdle(manager, fn, tries = 0) {
	if (manager && manager._compiling && tries < 40) {
		setTimeout(() => disposeWhenIdle(manager, fn, tries + 1), 250);
		return;
	}
	try { fn(); } catch (e) { console.warn('CityTheme: dispose failed', e); }
}


export class CityTheme {

	// no side decorations: the city is the decoration
	static showSideItems = false;

	// static theme colors for UI elements
	static themeColors = {
		primaryColor: '#1d2430',		// window frame, sidebar, box borders: dark slate
		secondaryColor: '#e8b64c',		// icons, sidebar text, post titles: street-lamp amber
		accentColor: '#ffcf6b',
		bgAccent1: '#283142',			// link rows, social icons
		bgAccent2: '#151a22',			// sidebar panels, search
		textColor: '#e3e7ee',
		hoverColor: '#ffffff',
		scrollColor: '#e8b64c',
		fallbackBg: '#0b0d12',
		fallbackBgImage: 'none',
	};

	// other CSS vars not specifically colors
	static themeStyles = {
		contentFrameShadow: 'inset 0px 0px 20px 5px rgba(0, 0, 0, 0.6)',
		contentHeaderBGColor: 'rgba(14, 16, 22, 0.85)',
		contentBoxBGColor: 'rgba(14, 16, 22, 0.82)',
		contentHeaderTextColor: '#ffcf6b',
		contentBoxBGBlur: '4px',
		tagBoxColor: '#3f8fb3',
		tagBoxHoverColor: '#ffcf6b',
		tagTextColor: '#ffffff',
		tagTextHoverColor: '#141821',
		// streets + buildings need room between the content boxes
		spacer3dHeight: '160px',
		linkTextColor: '#d6dbe4',
		cardBgColor: '#1a1f2a',
		textHeadingColor: '#e8b64c',
	};


	constructor() {
		this.isReady = false;
		this.settings = CityTheme.loadSettings();
		this.cfg = { ...CFG, density: this.settings.density };
		this._sig = '';
		this._rebuildTimer = 0;
		this._lastTick = 0;
		this._lightKey = '';
		this._shadowStale = true;
		this.group = null;
		this.city = null;
		this.traffic = null;
		this.net = null;
		this.layout = null;
	}


	/**
	 * Saved settings (also used by the debug console).
	 */
	static loadSettings() {
		const defaults = { mood: 'night', tilt: true, density: CFG.density, roofTint: true, roofSat: CFG.roofSaturation, roofUv: true, paused: false, lanes: false };
		try {
			return { ...defaults, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}) };
		} catch {
			return defaults;
		}
	}


	/* ==========================================================================
	   LIFECYCLE
	   ========================================================================== */

	/**
	 * @param {import('../utils/ThreeManager').ThreeManager} manager
	 */
	init(manager) {

		this.manager = manager;

		// traffic animates (only in parallax mode; flat mode is a still frame)
		manager.setFrameMode('active');

		// a higher eye: flatter, more top-down parallax than the other themes
		this._prevCameraZ = manager.config.cameraZ;
		manager.config.cameraZ = CFG.cameraZ;

		// remember the scene / renderer state we change, so other themes get it back
		this._prevState = {
			envIntensity: manager.scene.environmentIntensity,
			background: manager.scene.background,
			toneMapping: manager.renderer.toneMapping,
			exposure: manager.renderer.toneMappingExposure,
		};

		// our own tone mapping / grade happens in the post pipeline
		manager.clearEnvironmentTexture();
		manager.renderer.toneMapping = THREE.NoToneMapping;
		manager.renderer.toneMappingExposure = 1.0;
		manager.renderer.shadowMap.enabled = true;
		manager.renderer.shadowMap.type = THREE.PCFShadowMap;

		const pmrem = new THREE.PMREMGenerator(manager.renderer);
		this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
		pmrem.dispose();
		manager.scene.environment = this.envTex;

		// no paper background: the city has its own ground
		this.hiddenBg = new THREE.MeshBasicMaterial({ visible: false });
		manager.setBackground(this.hiddenBg, 100, 1, false);

		// lights
		this.hemi = new THREE.HemisphereLight(0x26324d, 0x0a0c10, 0.42);
		this.sun = new THREE.DirectionalLight(0x9fb2ff, 0.55);
		this.sun.castShadow = true;
		this.sun.shadow.mapSize.set(CFG.shadowMapSize, CFG.shadowMapSize);
		this.sun.shadow.bias = -0.0004;
		this.sun.shadow.normalBias = 0.6;
		this.sun.shadow.camera.near = 10;
		this.sun.shadow.camera.far = 4000;
		manager.scene.add(this.hemi, this.sun, this.sun.target);

		this.post = new Post(manager.renderer);
		this.glow = new Glow(6000);
		manager.scene.add(this.glow.mesh);

		this._loadPromise = this._load(manager);
	}


	async _load(manager) {

		const [carsScene, kitScene, lampScene, signalScene] = await manager.assetsReady([
			'/models/city/cars.glb',
			'/models/city/kit.glb',
			'/models/city/street_light.glb',
			'/models/city/signal.glb',
		]);

		// theme switched away while loading
		if (manager.currentTheme !== this)
			return;

		this.cars = new CarRenderer(carsScene, CFG, CFG.maxCars);
		// moving cars would need a shadow pass every frame; the city's shadows stay static
		this.cars.group.traverse((o) => { if (o.isMesh) o.castShadow = false; });
		manager.scene.add(this.cars.group);
		this.kit = new Kit(kitScene);
		this.lampScene = lampScene;
		this.signalScene = signalScene;

		this.isReady = true;
		this._rebuild(true);
	}


	destroy(manager) {

		clearTimeout(this._rebuildTimer);
		this.isReady = false;

		// take everything out of the scene now, free it once any background compile is done
		const trash = [];
		if (this.group) { manager.scene.remove(this.group); trash.push(this.group); this.group = null; }
		if (this.debugLines) { manager.scene.remove(this.debugLines); trash.push(this.debugLines); this.debugLines = null; }
		if (this.cars) { manager.scene.remove(this.cars.group); trash.push(this.cars.group); this.cars = null; }
		const glow = this.glow, post = this.post, env = this.envTex, bg = this.hiddenBg, sun = this.sun;
		if (glow) manager.scene.remove(glow.mesh);
		manager.scene.remove(this.hemi, this.sun, this.sun.target);
		this.glow = null;
		this.post = null;

		if (manager.scene.environment === env)
			manager.scene.environment = null;

		// hand back the scene / renderer state (night mood dims the environment light and
		// sets a dark background, which the glass materials' transmission also picks up)
		const prev = this._prevState;
		if (prev) {
			manager.scene.environmentIntensity = prev.envIntensity ?? 1;
			manager.scene.background = prev.background ?? null;
			manager.renderer.toneMapping = prev.toneMapping;
			manager.renderer.toneMappingExposure = prev.exposure ?? 1;
		}

		// custom 3D elements (title text etc.) back down to the page plane
		this._liftCustomBoxes(manager, 0, true);

		disposeWhenIdle(manager, () => {
			for (const t of trash) {
				disposeTree(t);
				if (t.isLineSegments) { t.geometry.dispose(); t.material.dispose(); }
			}
			if (glow) { glow.mesh.geometry.dispose(); glow.material.dispose(); }
			sun.shadow.map?.dispose();
			post?.dispose();
			env?.dispose();
			bg?.dispose();
		});

		manager.config.cameraZ = this._prevCameraZ ?? 1000;
		manager.setFrameMode('lazy');
		this.manager = null;
	}


	/* ==========================================================================
	   REGISTERED ELEMENTS
	   The city is built from all the content boxes together, so per-box hooks just
	   schedule a rebuild (it's skipped if nothing actually moved).
	   ========================================================================== */

	buildBox() { this._scheduleRebuild(); return true; }
	updateBox() { this._scheduleRebuild(); }
	buildCustomBox() { return true; }
	updateCustomBox() { }
	onResize() { this._scheduleRebuild(); }


	_scheduleRebuild() {
		clearTimeout(this._rebuildTimer);
		this._rebuildTimer = setTimeout(() => this._rebuild(), 80);
	}


	/**
	 * The frame the city has to fill and the content boxes in it (page coords).
	 */
	_readPage() {

		const m = this.manager;
		const sidebar = document.querySelector('.app-sidebar');
		let x0 = 0;
		if (sidebar && window.matchMedia('(min-width: 900px)').matches) {
			const r = sidebar.getBoundingClientRect();
			if (r.right > 0 && r.width > 0) x0 = r.right;
		}
		const frame = { x0, y0: 0, x1: m.docW || document.documentElement.clientWidth, y1: m.docH || document.documentElement.scrollHeight };

		// content boxes; boxes side by side (or overlapping vertically) count as one block
		const raw = [];
		m.registeredElements.forEach((data) => {
			if (data.type !== 'box' || !data.rect || !data.group.visible) return;
			const r = data.rect;
			if (r.width < 20 || r.height < 20) return;
			raw.push({ x: r.left, y: r.top, w: r.width, h: r.height });
		});
		raw.sort((a, b) => a.y - b.y);
		const boxes = [];
		for (const b of raw) {
			const last = boxes[boxes.length - 1];
			if (last && b.y < last.y + last.h + 24) {
				const x0b = Math.min(last.x, b.x), y0b = Math.min(last.y, b.y);
				const x1b = Math.max(last.x + last.w, b.x + b.w), y1b = Math.max(last.y + last.h, b.y + b.h);
				Object.assign(last, { x: x0b, y: y0b, w: x1b - x0b, h: y1b - y0b });
			} else boxes.push({ ...b });
		}

		return { frame, boxes };
	}


	/**
	 * Rebuilds the city if the page layout changed.
	 *
	 * @param {boolean} force
	 */
	_rebuild(force = false) {

		const m = this.manager;
		if (!this.isReady || !m) return;

		const page = this._readPage();
		const sig = JSON.stringify([page.frame, page.boxes].map(o => JSON.stringify(o, (k, v) => (typeof v === 'number' ? Math.round(v) : v))));
		if (!force && sig === this._sig) return;
		this._sig = sig;

		if (this.group) {
			const old = this.group;
			m.scene.remove(old);
			disposeWhenIdle(m, () => disposeTree(old));
			this.group = null;
		}

		const layout = computeLayout(page, this.cfg);
		const k = layout.k;
		const prints = this.cars.footprints.map(f => ({ len: f.len * k, wid: f.wid * k }));
		const net = buildNetwork(layout, {
			carLen: Math.max(...prints.map(f => f.len)),
			carWid: Math.max(...prints.map(f => f.wid)),
		});
		const traffic = new Traffic(net, prints, { seed: 1, cfg: layout.cfg });
		traffic.populate();
		const city = buildCity(layout, net, this.kit, this.lampScene, layout.cfg, 1, this.signalScene);

		this.layout = layout;
		this.net = net;
		this.traffic = traffic;
		this.city = city;
		this.group = city.group;
		m.scene.add(this.group);

		// custom 3D elements (title text) float a little above the tallest roof
		const top = new THREE.Box3().setFromObject(this.group).max.z;
		this._liftZ = Number.isFinite(top) ? top + 40 * k : 0;

		this._applySettings();
		this._buildDebugLines();
		this._shadowStale = true;
		m.requestRender(true);
	}


	/* ==========================================================================
	   SETTINGS (debug console: `city`)
	   ========================================================================== */

	/**
	 * Changes a setting and saves it.
	 *
	 * @param {string} key - mood | tilt | density | roofTint | roofSat | roofUv | paused | lanes
	 * @param {*} value
	 */
	setOption(key, value) {
		this.settings[key] = value;
		try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { }
		if (key === 'density') {
			this.cfg.density = value;
			this._rebuild(true);
			return;
		}
		if (key === 'lanes') this._buildDebugLines();
		this._applySettings();
		this.manager?.requestRender(true);
	}


	_applySettings() {

		const m = this.manager;
		const s = this.settings;
		const mood = MOODS[s.mood] || MOODS.night;
		this.mood = mood;

		this.hemi.color.set(mood.hemi[0]);
		this.hemi.groundColor.set(mood.hemi[1]);
		this.hemi.intensity = mood.hemi[2];
		this.sun.color.set(mood.sun[0]);
		this.sun.intensity = mood.sun[1];
		m.scene.environmentIntensity = mood.env;
		m.scene.background = new THREE.Color(mood.bg);

		const u = this.post.compMat.uniforms;
		u.exposure.value = mood.exposure;
		u.bloomStrength.value = mood.bloom;
		u.saturation.value = mood.sat + (s.tilt ? 0.18 : 0);
		u.lift.value.set(...mood.lift);
		u.gain.value.set(...mood.gain);
		u.vignette.value = mood.vignette + (s.tilt ? 0.15 : 0);
		u.tilt.value = s.tilt ? 1 : 0;

		this.city?.setMood(mood.windows);
		this.city?.setRoofOptions({ tint: s.roofTint, uv: s.roofUv, saturation: s.roofSat });
	}


	_buildDebugLines() {

		const m = this.manager;
		if (this.debugLines) {
			const old = this.debugLines;
			m.scene.remove(old);
			disposeWhenIdle(m, () => { old.geometry.dispose(); old.material.dispose(); });
			this.debugLines = null;
		}
		if (!this.settings.lanes || !this.net) return;

		const pts = [], cols = [];
		const p = { x: 0, y: 0, hx: 0, hy: 0 };
		const seg = (sg, c) => {
			const n = sg.shape === 'line' ? 1 : 12;
			for (let i = 0; i < n; i++) {
				pointAt(sg, sg.len * i / n, p); pts.push(p.x, -p.y, 3);
				pointAt(sg, sg.len * (i + 1) / n, p); pts.push(p.x, -p.y, 3);
				cols.push(...c, ...c);
			}
		};
		this.net.lanes.forEach(l => seg(l, l.from ? [0.2, 0.8, 1] : [1, 0.4, 0.8]));
		this.net.movements.forEach(mv => seg(mv, mv.type === 'straight' ? [0.3, 1, 0.3] : mv.type === 'right' ? [1, 1, 0.2] : [1, 0.5, 0.1]));
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
		g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
		this.debugLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
		this.debugLines.frustumCulled = false;
		m.scene.add(this.debugLines);
	}


	/* ==========================================================================
	   PER FRAME / PER REGION
	   ========================================================================== */

	/**
	 * Steps the traffic (parallax mode only; the manager doesn't tick in flat mode).
	 */
	onTick(manager, now) {
		const dt = this._lastTick ? Math.min(0.1, (now - this._lastTick) / 1000) : 0;
		this._lastTick = now;
		if (!this.traffic || this.settings.paused) return;
		const v = manager._getView();
		this.traffic.view = { y0: v.top, y1: v.top + v.height };
		this.traffic.step(dt);
	}


	/**
	 * Moves the moonlight's shadow frustum over the region being rendered. Snapped to a
	 * grid so scrolling only needs a new shadow pass now and then.
	 *
	 * @returns {boolean} whether the shadow map must be re-rendered
	 */
	prepareRegion(manager, region) {

		const grid = 400;
		const R = Math.max(region.w, region.h) * 0.5 + grid + 260;
		const cx = Math.round((region.x + region.w / 2) / grid) * grid;
		const cy = Math.round((region.y + region.h / 2) / grid) * grid;
		const key = `${cx},${cy},${Math.round(R)}`;
		const stale = this._shadowStale || key !== this._lightKey;
		if (!stale) return false;

		this._lightKey = key;
		this._shadowStale = false;
		const cam = this.sun.shadow.camera;
		cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R;
		cam.updateProjectionMatrix();
		this.sun.target.position.set(cx, -cy, 0);
		this.sun.position.copy(SUN_DIR).multiplyScalar(2000).add(this.sun.target.position);
		this.sun.target.updateMatrixWorld();
		this.sun.updateMatrixWorld();
		return true;
	}


	invalidateShadows() {
		this._shadowStale = true;
	}


	/**
	 * The other themes put custom 3D elements (the 3D title text) just under the page
	 * plane; here that's under the streets. Lift them above the rooftops, scaled down so
	 * they keep the size they'd have on the page plane (the parallax still moves them,
	 * which is what makes them read as floating). The engine re-measures elements back to
	 * z = 0, so this runs every view.
	 *
	 * @param {ThreeManager} manager
	 * @param {number} z - lift above the page plane
	 * @param {boolean} [reset] - restore z = 0, scale 1
	 * @param {boolean} [perspective] - false for flat (orthographic) renders: no size change
	 */
	/**
	 * Night moods turn the environment light right down, which leaves glass and other
	 * reflective floating elements nearly black. They get their own boost (and the glass a
	 * faint cool glow, like a sign over the city); the original values come back on reset.
	 *
	 * @param {THREE.Material} m
	 * @param {boolean} reset
	 */
	_litFloating(m, reset) {
		if (!m || m.envMapIntensity === undefined) return;
		const prev = m.userData.cityPrev;
		if (reset) {
			if (prev) {
				m.envMapIntensity = prev.env;
				if (m.emissive) { m.emissive.copy(prev.emissive); m.emissiveIntensity = prev.emissiveIntensity; }
				delete m.userData.cityPrev;
			}
			return;
		}
		if (!prev)
			m.userData.cityPrev = { env: m.envMapIntensity, emissive: m.emissive?.clone(), emissiveIntensity: m.emissiveIntensity };
		const base = m.userData.cityPrev;
		const envLevel = this.mood?.env ?? 1;
		m.envMapIntensity = base.env * Math.min(12, Math.max(1, 0.9 / Math.max(envLevel, 0.01)));
		if (m.emissive && m.transmission > 0) {
			const glow = Math.max(0, 1 - envLevel) * FLOAT_GLOW;
			m.emissive.copy(m.color).multiplyScalar(glow);
			m.emissiveIntensity = 1;
		}
	}


	_liftCustomBoxes(manager, z, reset = false, perspective = true) {
		const camZ = manager.config.cameraZ || CFG.cameraZ;
		const s = reset || !perspective ? 1 : Math.max(0.2, (camZ - z) / camZ);
		manager.registeredElements?.forEach((data) => {
			// not the page background or screen-fixed frames, just floating content
			if (data.type !== 'customBox' || !data.group || data.fixed) return;
			if (data.options?.name === 'app-cover-bg') return;
			data.group.position.z = reset ? 0 : z;
			data.group.scale.setScalar(s);
			// on the sharp layer, so tilt-shift doesn't blur them
			data.group.traverse((o) => {
				if (!o.isMesh) return;
				if (reset) o.layers.disable(SHARP_LAYER);
				else o.layers.enable(SHARP_LAYER);
				for (const m of Array.isArray(o.material) ? o.material : [o.material])
					this._litFloating(m, reset);
			});
		});
	}


	/**
	 * Before each region render: cars and lights for what's in (or near) the region.
	 */
	prepareView(manager, view) {

		if (!this.traffic || !this.cars) return;
		this._liftCustomBoxes(manager, this._liftZ || 0, false, view.perspective);
		const r = view.region;
		const rect = { x: r.x, y: r.y, w: r.w, h: r.h };
		const k = this.layout.k;
		const mood = this.mood || MOODS.night;
		const glow = this.glow;
		const now = performance.now();

		this.traffic.updatePoses();
		glow.begin();
		this.cars.update(this.traffic.cars, rect, glow, mood.lights, k);

		if (mood.lights > 0.01) {
			const yA = r.y - 200, yB = r.y + r.h + 200;
			for (const l of this.city.lamps) {
				if (l.y < yA || l.y > yB || l.headX === undefined) continue;
				let i = mood.lights * l.int;
				if (l.flicker >= 0) i *= lampFlicker(now / 1000 + l.flicker);
				const c = l.col;
				glow.add(l.headX + l.fx * 16 * k, -(l.headY + l.fy * 16 * k), 0.6, 110 * k, 110 * k, 1, 0, 0.17 * i * c[0], 0.17 * i * c[1], 0.17 * i * c[2]);
				glow.add(l.headX, -l.headY, l.headZ, 11 * k, 11 * k, 1, 0, 3.3 * i * c[0], 3.3 * i * c[1], 3.3 * i * c[2]);
			}
		}

		const sigK = 0.35 + mood.lights * 0.9;
		const rq = this.layout.cfg.requestDist;
		for (const sg of this.city.signals) {
			if (sg.y < r.y - 100 || sg.y > r.y + r.h + 100) continue;
			const lane = sg.lane;
			const front = lane.cars[lane.cars.length - 1];
			const waiting = front && front.next && !front.granted && lane.len - front.s < rq;
			const ss = 9 * k;
			if (waiting) glow.add(sg.gx, -sg.gy, sg.gz, ss, ss, 1, 0, 3.0 * sigK, 0.15 * sigK, 0.1 * sigK);
			else glow.add(sg.gx, -sg.gy, sg.gz, ss, ss, 1, 0, 0.15 * sigK, 2.4 * sigK, 0.8 * sigK);
		}
		glow.end();
	}


	/**
	 * Renders the region through the post pipeline (the manager calls this instead of a
	 * plain render).
	 */
	renderRegion(manager, view) {

		const r = view.region;
		let screen = { centerV: 0.5, scaleV: 1, on: false };

		// screen effects (tilt-shift, vignette) only on the live strip, anchored to the screen
		if (view.perspective && r.h > 0) {
			const v = manager._getView();
			const centerY = v.top + v.height / 2;
			screen = {
				centerV: 1 - (centerY - r.y) / r.h,
				scaleV: v.height / r.h,
				on: true,
			};
		}
		this.post.render(manager.scene, manager.camera, performance.now() / 1000, screen, SHARP_LAYER);
	}


	/**
	 * Offscreen targets the manager should pre-compile shaders for (our HDR scene target).
	 */
	getPrewarmTargets() {
		return this.post ? [this.post.rtScene] : [];
	}


	/**
	 * For the debug console.
	 */
	describe() {
		const L = this.layout;
		if (!L) return 'City: loading...';
		const side = s => s.narrow ? 'block runs off edge' : s.cropped ? 'avenue runs off edge' : `${s.n + 1} avenue(s) ${Math.round(s.vals.A)}px, edge ${Math.round(s.vals.e / L.D * 100)}%`;
		return [
			`City: scale ${L.k.toFixed(2)}${L.err > 1 ? ` (misfit ${L.err.toFixed(0)}px)` : ''}, ${this.city.units} buildings, ${this.net.lanes.length} lanes, ${this.net.inters.length} junctions`,
			`  left: ${side(L.solve.left)} | right: ${side(L.solve.right)}`,
			`  traffic: ${this.traffic.cars.length} cars (target ${this.traffic.target})${this.settings.paused ? ', paused' : ''}`,
			`  settings: ${Object.entries(this.settings).map(([k, v]) => `${k}=${typeof v === 'number' ? +v.toFixed(2) : v}`).join(' ')}`,
		].join('\n');
	}
}
