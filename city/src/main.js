/*
	main.js
	-------

	City theme demo: a scrolling page of dummy posts with the city rendered underneath.
	Rebuilds the city from the posts' positions whenever the page layout changes.
*/

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { CFG } from './config.js';
import { computeLayout } from './layout.js';
import { buildNetwork, pointAt } from './roads.js';
import { Traffic } from './traffic.js';
import { View } from './view.js';
import { Post } from './post.js';
import { Glow } from './glow.js';
import { CarRenderer } from './cars.js';
import { Kit, buildCity } from './city.js';
import { makePosts } from './lorem.js';
import { Hud } from './hud.js';

const cfg = { ...CFG };

// ------------------------------------------------------------------ settings (persisted)

const SETTINGS_KEY = 'city-demo-settings';
const settings = Object.assign(
	{ mood: 'night', tilt: false, debug: false, paused: false, seed: 1, density: cfg.density, posts: 8, roofTint: cfg.roofTint, roofSat: cfg.roofSaturation, roofUv: cfg.roofUvJitter },
	(() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } })(),
);
const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { } };

const params = new URLSearchParams(location.search);
if (params.has('seed')) settings.seed = +params.get('seed');
if (params.has('tilt')) settings.tilt = params.get('tilt') !== '0';
if (params.has('mood')) settings.mood = params.get('mood');
if (params.has('posts')) settings.posts = +params.get('posts');
cfg.density = settings.density;

// ------------------------------------------------------------------ page content

const postsEl = document.getElementById('posts');
makePosts(postsEl, settings.posts || 8, settings.seed);

// sidebar drawer on small screens
const sidebarEl = document.getElementById('sidebar');
document.getElementById('menu').addEventListener('click', () => sidebarEl.classList.toggle('open'));
const sidebarPinned = () => window.matchMedia('(min-width: 900px)').matches;

// ------------------------------------------------------------------ three setup

const view = new View(document.getElementById('city'), cfg);
const renderer = view.renderer;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07080b);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const hemi = new THREE.HemisphereLight(0x2a3550, 0x0d0f14, 0.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xa8b8ff, 0.9);
sun.castShadow = true;
sun.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 3000;
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(-0.45, 0.55, 1).normalize();

const post = new Post(renderer);
const glow = new Glow(4000);
scene.add(glow.mesh);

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

let mood = MOODS[settings.mood] || MOODS.night;

function applyMood() {
	mood = MOODS[settings.mood] || MOODS.night;
	hemi.color.set(mood.hemi[0]); hemi.groundColor.set(mood.hemi[1]); hemi.intensity = mood.hemi[2];
	sun.color.set(mood.sun[0]); sun.intensity = mood.sun[1];
	scene.environmentIntensity = mood.env;
	scene.background.set(mood.bg);
	const u = post.compMat.uniforms;
	u.exposure.value = mood.exposure;
	u.bloomStrength.value = mood.bloom;
	u.saturation.value = mood.sat + (settings.tilt ? 0.18 : 0);
	u.lift.value.set(...mood.lift);
	u.gain.value.set(...mood.gain);
	u.vignette.value = mood.vignette + (settings.tilt ? 0.15 : 0);
	u.tilt.value = settings.tilt ? 1 : 0;
	city?.setMood(mood.windows);
	city?.setRoofOptions({ tint: settings.roofTint, uv: settings.roofUv, saturation: settings.roofSat });
	document.body.dataset.mood = settings.mood;
}

// ------------------------------------------------------------------ assets

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const load = url => new Promise((res, rej) => loader.load(url, g => res(g.scene), undefined, rej));

const t0 = performance.now();
const [carsScene, kitScene, lampScene, signalScene] = await Promise.all([
	load('./models/cars.glb'),
	load('./models/kit.glb'),
	load('./models/street_light.glb').catch(() => null),
	load('./models/signal.glb').catch(() => null),
]);
const loadMs = performance.now() - t0;

const cars = new CarRenderer(carsScene, cfg, cfg.maxCars);
scene.add(cars.group);
const kit = new Kit(kitScene);

// ------------------------------------------------------------------ city (re)build

let city = null, net = null, traffic = null, layout = null, frameCX = 0, debugLines = null;

/**
 * The city's frame (what it has to fill, page coords) and the content boxes.
 * Left edge: the sidebar's inner edge when it's pinned, else the viewport edge.
 */
function readPage() {
	const x0 = sidebarPinned() ? sidebarEl.getBoundingClientRect().right : 0;
	const x1 = document.documentElement.clientWidth;
	const y1 = document.documentElement.scrollHeight;
	frameCX = (x0 + x1) / 2;
	const boxes = [...postsEl.querySelectorAll('.post')].map(el => {
		const r = el.getBoundingClientRect();
		return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
	});
	return { frame: { x0, y0: 0, x1, y1 }, boxes };
}

function rebuild() {

	const tb = performance.now();
	const page = readPage();

	if (city) {
		scene.remove(city.group);
		city.group.traverse(o => { if (o.isInstancedMesh || o.isMesh) o.dispose?.(); });
	}

	layout = computeLayout(page, cfg);
	const k = layout.k;
	const prints = cars.footprints.map(f => ({ len: f.len * k, wid: f.wid * k }));
	net = buildNetwork(layout, {
		carLen: Math.max(...prints.map(f => f.len)),
		carWid: Math.max(...prints.map(f => f.wid)),
	});
	traffic = new Traffic(net, prints, { seed: settings.seed, cfg: layout.cfg });
	traffic.populate();
	city = buildCity(layout, net, kit, lampScene, layout.cfg, settings.seed, signalScene);
	scene.add(city.group);
	applyMood();
	buildDebug();

	hud.set('build', `${(performance.now() - tb).toFixed(0)} ms, ${city.units} buildings`);
	hud.set('net', `${net.lanes.length} lanes, ${net.inters.length} junctions`);
	const sv = layout.solve;
	const sideTxt = s => s.narrow ? 'narrow (block runs off edge)' : s.cropped ? 'avenue runs off edge' : `${s.n + 1} av ${Math.round(s.vals.A)}px, edge ${Math.round(s.vals.e / layout.D * 100)}%`;
	hud.set('scale', `${layout.k.toFixed(2)}${layout.err > 1 ? ` (misfit ${layout.err.toFixed(0)}px)` : ''}`);
	hud.set('left', sideTxt(sv.left));
	hud.set('right', sideTxt(sv.right));
	hud.set('top', `edge ${Math.round(sv.top.vals.e / layout.D * 100)}%, +${sv.top.n} rows`);
	hud.set('bottom', `edge ${Math.round(sv.bottom.vals.e / layout.D * 100)}%, +${sv.bottom.n} rows`);
}

function buildDebug() {
	if (debugLines) { scene.remove(debugLines); debugLines.geometry.dispose(); debugLines = null; }
	if (!settings.debug) return;
	const pts = [], cols = [];
	const p = { x: 0, y: 0, hx: 0, hy: 0 };
	const seg = (s, c) => {
		const n = s.shape === 'line' ? 1 : 12;
		for (let i = 0; i < n; i++) {
			pointAt(s, s.len * i / n, p); pts.push(p.x, -p.y, 2);
			pointAt(s, s.len * (i + 1) / n, p); pts.push(p.x, -p.y, 2);
			cols.push(...c, ...c);
		}
	};
	net.lanes.forEach(l => seg(l, l.from ? [0.2, 0.8, 1] : [1, 0.4, 0.8]));
	net.movements.forEach(m => seg(m, m.type === 'straight' ? [0.3, 1, 0.3] : m.type === 'right' ? [1, 1, 0.2] : [1, 0.5, 0.1]));
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
	g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
	debugLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }));
	debugLines.renderOrder = 20;
	scene.add(debugLines);
}

// ------------------------------------------------------------------ HUD

const hud = new Hud(document.getElementById('hud'), settings, {
	onChange(key) {
		saveSettings();
		if (key === 'mood' || key === 'tilt') applyMood();
		if (key === 'debug') buildDebug();
		if (key === 'density') { cfg.density = settings.density; rebuild(); }
		if (key === 'seed' || key === 'posts') { makePosts(postsEl, settings.posts || 8, settings.seed); scheduleRebuild(); }
		if (key === 'roofTint' || key === 'roofUv' || key === 'roofSat') city?.setRoofOptions({ tint: settings.roofTint, uv: settings.roofUv, saturation: settings.roofSat });
	},
});
hud.set('assets', `${loadMs.toFixed(0)} ms`);

// ------------------------------------------------------------------ layout changes

let rebuildTimer = 0;
const scheduleRebuild = () => {
	clearTimeout(rebuildTimer);
	rebuildTimer = setTimeout(() => { view.resize(); rebuild(); }, 150);
};
window.addEventListener('resize', scheduleRebuild);
new ResizeObserver(scheduleRebuild).observe(postsEl);
window.matchMedia('(min-width: 900px)').addEventListener('change', scheduleRebuild);

view.resize();
rebuild();
document.body.classList.add('ready');

// ------------------------------------------------------------------ frame loop

const tmp = new THREE.Vector3();

/**
 * Old-bulb flicker: mostly steady with a faint buzz, now and then a stutter of dips.
 */
function lampFlicker(t) {
	const burst = Math.sin(t * 0.7) * Math.sin(t * 1.13 + 1.7);		// slow: when it misbehaves
	if (burst < 0.55) return 0.94 + 0.06 * Math.sin(t * 47);
	const n = Math.sin(t * 23.0) * Math.sin(t * 37.0 + 0.5);
	return n > 0.15 ? 0.25 + 0.2 * n : 0.9;
}
let last = performance.now(), fpsT = 0, fpsN = 0;

function frame(now) {

	const dt = Math.min(0.1, (now - last) / 1000);
	last = now;
	renderer.info.reset();

	view.sync(frameCX);
	const rect = view.rect;

	if (!settings.paused) {
		traffic.view = { y0: rect.y, y1: rect.y + rect.h };
		traffic.step(dt);
	}
	traffic.updatePoses();

	// shadows follow the view (snapped to texels so they don't shimmer while scrolling)
	const R = Math.max(rect.w, rect.h) * 0.5 + 220;
	const cam = sun.shadow.camera;
	if (cam.right !== R) {
		cam.left = -R; cam.right = R; cam.top = R; cam.bottom = -R;
		cam.updateProjectionMatrix();
	}
	const texel = (2 * R) / cfg.shadowMapSize;
	const cx = Math.round((rect.x + rect.w / 2) / texel) * texel;
	const cy = -Math.round((rect.y + rect.h / 2) / texel) * texel;
	sun.target.position.set(cx, cy, 0);
	sun.position.copy(tmp.copy(SUN_DIR).multiplyScalar(1500)).add(sun.target.position);
	sun.target.updateMatrixWorld();

	// lights
	glow.begin();
	const k = layout.k;
	cars.update(traffic.cars, rect, glow, mood.lights, k);
	if (mood.lights > 0.01) {
		const yA = rect.y - 200, yB = rect.y + rect.h + 200;
		for (const l of city.lamps) {
			if (l.y < yA || l.y > yB || l.headX === undefined) continue;
			// each bulb has its own colour and strength; a few old ones flicker
			let i = mood.lights * l.int;
			if (l.flicker >= 0) i *= lampFlicker(now / 1000 + l.flicker);
			const c = l.col;
			glow.add(l.headX + l.fx * 16 * k, -(l.headY + l.fy * 16 * k), 0.6, 110 * k, 110 * k, 1, 0, 0.17 * i * c[0], 0.17 * i * c[1], 0.17 * i * c[2]);
			glow.add(l.headX, -l.headY, l.headZ, 11 * k, 11 * k, 1, 0, 3.3 * i * c[0], 3.3 * i * c[1], 3.3 * i * c[2]);
		}
	}
	const sigK = 0.35 + mood.lights * 0.9;
	for (const sg of city.signals) {
		if (sg.y < rect.y - 100 || sg.y > rect.y + rect.h + 100) continue;
		const lane = sg.lane;
		const front = lane.cars[lane.cars.length - 1];
		const waiting = front && front.next && !front.granted && lane.len - front.s < cfg.requestDist;
		const ss = 9 * k;
		if (waiting) glow.add(sg.gx, -sg.gy, sg.gz, ss, ss, 1, 0, 3.0 * sigK, 0.15 * sigK, 0.1 * sigK);
		else glow.add(sg.gx, -sg.gy, sg.gz, ss, ss, 1, 0, 0.15 * sigK, 2.4 * sigK, 0.8 * sigK);
	}
	glow.end();

	post.render(scene, view.camera, now / 1000);

	// stats
	fpsN++; fpsT += dt;
	if (fpsT > 0.5) {
		hud.set('fps', `${(fpsN / fpsT).toFixed(0)}`);
		hud.set('cars', `${traffic.cars.length} (${traffic.stats.rerouted} rerouted)`);
		hud.set('calls', `${renderer.info.render.calls}`);
		fpsN = 0; fpsT = 0;
	}

	requestAnimationFrame(frame);
}

renderer.info.autoReset = false;
requestAnimationFrame(frame);

// handy in the console
Object.assign(window, { cityDemo: { get traffic() { return traffic; }, get net() { return net; }, get layout() { return layout; }, cfg, renderer, scene, view, post } });
