/*
	GardenTheme.js
	----------------

	Garden Theme - Procedural Garden Implementation
*/

import * as THREE from 'three';
import { GardenSystem } from './includes/Garden/GardenSystem';
import { RegionLightRig } from './includes/RegionLightRig';
import { Post } from './includes/PostFX.js';

const SETTINGS_KEY = 'gm-garden-settings';

// colour grade (post pipeline): warm late-morning sun, slightly cool shadows
const GRADE = {
	exposure: 0.48,
	bloom: 0.18,
	bloomThreshold: 1.1,
	saturation: 0.8,
	lift: [-0.001, 0.0, 0.003],		// (negative pulls the black point down, like levels)
	gain: [0.98, 1.0, 1.04],			// slightly cool, like the Photoshop hue pass
	vignette: 0.32,
	grain: 0.012,
};

// how much of the studio environment light the garden's own materials get
const GARDEN_ENV = 0.35;

// per material: roughness (several models shipped glossy, e.g. dandelions at 0), and a
// darker, less saturated look so nothing pops like plastic against the grass
//   [name pattern, roughness, brightness, saturation]
const LOOK = [
	[/dandilion_head|dandelion_head/i, 0.72, 0.66, 0.68],
	[/leaf_material|stalk/i, 0.72, 0.68, 0.78],		// dandelion leaves / stalks
	[/leaves/i, 0.72, 0.7, 0.72],						// fallen autumn leaves
	[/stone|path/i, 0.88, 0.68, 0.8],
	[/ground/i, 0.95, 0.85, 0.85],
	[/shell/i, 0.42, 0.78, 0.82],
	[/bly|butterfly|wing/i, 0.65, 0.85, 0.85],
	[/material\.001/i, 0.55, 0.78, 0.82],				// snail body
];

export class GardenTheme {

	// whether to show side items (decorations on the left/right of the content)
	static showSideItems = false;

	// the ground gets real depth (parallax) instead of being locked to the page:
	// grass and flowers are laid out on the ground plane, so it has to stay put
	static backgroundDepthParallax = true;

	// static theme colors for UI elements
	static themeColors = {
		primaryColor: '#4da83bff',
		secondaryColor: '#30a6aaff',
		accentColor: '#b0ec6b',
		bgAccent1: '#eaf8ffff',
		bgAccent2: '#d9e3f0ff',
		colorScroll: '#ffffff',
		fallbackBg: '#eaf8ff',
	};

	static themeStyles = {
		contentFrameShadow: 'inset 0px 0px 20px 5px rgba(0, 0, 0, 0.3)',
		contentHeaderBGColor: 'rgba(255, 255, 255, 0.5)',
		contentBoxBGColor: 'rgba(255, 255, 255, 0.5)',
		contentHeaderTextColor: '#30a6aaff',
		contentBoxBGBlur: '5px',
		tagBoxColor: '#83da4aff',
		tagBoxHoverColor: '#FFFFFF',
		tagTextColor: '#FFFFFF',
		tagTextHoverColor: '#83da4aff',
	};

	constructor() {
		this.isReady = false;
		this.gardenSystem = null;
		this.models = {};

		// Default Settings from our demo
		this.gardenSettings = {
			flowers: {
				density: 0.0005,
				minScale: 200.8,
				maxScale: 250.5,
				yOffset: 60,
				randomRotation: true,
				rotationAxis: "y",
				allowCenterColumnSpawning: false
			},
			leaves: { density: 0.005,
				minScale: 7,
				maxScale: 12,
				yOffset: 110,
				randomRotation: true,
				xRot: [70, 120],
				yRot: [-45, 45],
				zRot: [0, 360],
				allowCenterColumnSpawning: true
			},
			butterfly: {
				scale: 50,
				speed: 10,
				animationSpeed: 1,
				yOffset: 30,
				butterflyXOffset: 0,
				butterflyYOffset: 0,
				butterflyZOffset: 0,
				butterflyBodyScale: 1,
				baseRotation: [0, 0, 0],
				showDebugTarget: true
			}
		};

		this.blockSettings = {
			margin: 18,				// px the paver block sticks out past its content box
			blockScaleSize: 200,
			overScaleDepth: 1.1,
			centerScaler: 1.666666667,
			uvScale: 0.003,
			reprojectUVs: true,
			blockHasSnailsOdds: 0.7,
			maxSnails: 2,
			minSnailScale: 100,
			maxSnailScale: 160,
			snailXOffset: 0,
			snailYOffset: -0.02,
			snailZOffset: -0.1,
			debugSnails: false,
			snailAnimationSpeed: 1,
			snailRotationMultiplier: [0, 1, 0],
			snailRotationXOffset: 0,
			snailRotationYOffset: 0,
			snailRotationZOffset: 0
		};

		this.grassSettings = {
			density: 95000,			// fallback fixed count (areaDensity wins)
			areaDensity: 0.012,		// blades per px² of page
			maxBlades: 220000,
			minLength: 10,
			maxLength: 44,
			minWidth: 7,
			maxWidth: 15,
			minTipWidth: 0,
			maxTipWidth: 2.5,
			segments: 4,
			noiseScale: 20,
			windIntensity: 30,
			windX: 1,
			windY: 1,
			dirtColor: "#7a6e5f",		// darkens / cools the reddish dirt texture
			grassColor1: "#2e561d",		// tip greens (blended per blade)
			grassColor2: "#52722b",
			grassRootColor: "#172a0e",
			grassDryColor: "#8c8550",	// dry patches
			grassDryAmount: 0.28,
			dirtUVScale: 4.0,
			normalStrength: 1.6,
			envMapIntensity: GARDEN_ENV,
            grassRotation: [-30, 0, 0], // x, y, z in degrees
            grassOffset: [0, 0, 0]    // x, y, z
		};

		this.settings = GardenTheme.loadSettings();
		this.buildMaterials();
		this._loadPromise = null;
	}


	/**
	 * Saved console settings ('garden' command).
	 */
	static loadSettings() {
		const def = { grade: true, tilt: false };
		try { return { ...def, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; }
		catch { return def; }
	}


	/**
	 * Changes a console setting and saves it.
	 *
	 * @param {string} key - grade | tilt
	 * @param {*} value
	 */
	setOption(key, value) {
		this.settings[key] = value;
		try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { }
		if (this.post) this._applyGrade();
		this.manager?.requestRender(true);
	}


	describe() {
		return `Garden theme. Colour grade ${this.settings.grade ? 'ON' : 'OFF'}, tilt-shift ${this.settings.tilt ? 'ON' : 'OFF'}.`;
	}

	buildMaterials() {
		this.boxMaterial = new THREE.MeshStandardMaterial({
			color: 0x83da4a,
			roughness: 0.7,
			metalness: 0.2
		});
	}

	buildThemeLighting(manager) {

		// the studio HDR only adds soft reflections to the garden's own materials (see
		// GARDEN_ENV); the sky and sun do the lighting. The page's glass 3D titles keep it all.
		manager.setEnvironmentTexture('/env/brown_photostudio_02_1k.hdr', 1.0);
		manager.enableMouseLight(false);
		manager.renderer.physicallyCorrectLights = true;
		manager.renderer.toneMapping = THREE.ACESFilmicToneMapping;
		manager.renderer.toneMappingExposure = 1.0;

		// sun: warm key light that follows the region being rendered (see RegionLightRig)
		this.lightRig = new RegionLightRig(manager, {
			keyIntensity: 3.0,
			keyOffset: new THREE.Vector3(-380, 520, 640),
			rimLights: false,
			radius: 3,
		});
		this.lightRig.key.color.set(0xffe9c9);

		// sky fill: blue from above, warm earth bounce from below
		this.sky = new THREE.HemisphereLight(0xcfe3ff, 0x5a4630, 0.85);
		this.sky.position.set(0, 0, 1);
		manager.scene.add(this.sky);

		manager.renderer.shadowMap.enabled = true;
		manager.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	}

	init(manager) {
		this.manager = manager;
		manager.setFrameMode('active');
		this.post = new Post(manager.renderer);
		this._applyGrade();

		// page titles in weathered corten steel instead of glass
		this.titleMat = makeCortenMaterial();
		manager.setTitleMaterial(this.titleMat);

		// Set the background texture
		const bgTexture = manager.loadPBR('bg_graph_paper', true, false, false, {});
		manager.setBackground(bgTexture, 100, 1, true);

		this.buildThemeLighting(manager);
		this._loadPromise = this._loadModels(manager);
	}

	async _loadModels(manager) {
		const assets = await manager.assetsReady([
			'/models/GardenBlock.glb',
			'/models/Snail.glb',
			'/models/Sunflower.glb',
			'/models/Leaves.glb',
			'/models/Butterfly.glb'
		]);

		if (!assets || assets.length < 5) {
			console.error("GardenTheme: Failed to load models.");
			return;
		}

		// theme switched away while loading
		if (manager.currentTheme !== this)
			return;

		assets.forEach(a => tuneMaterials(a));

		this.models = {
			block: assets[0],
			snail: assets[1],
			sunflower: assets[2],
			leaves: assets[3],
			butterfly: { scene: assets[4], animations: assets[4].animations }
		};

		// Find the background plane mesh
		const bgData = manager.getRegisteredElementByName('app-cover-bg');
		let bgPlaneMesh = null;
		if (bgData && bgData.group) {
			bgData.group.traverse(child => {
				if (child.isMesh && child.name.includes('plane')) {
					bgPlaneMesh = child;
				}
			});
			// Fallback: search by type if name check fails
			if (!bgPlaneMesh) {
				bgData.group.traverse(child => {
					if (child.isMesh) bgPlaneMesh = child;
				});
			}
		}

		if (!bgPlaneMesh) {
			console.warn("GardenTheme: Could not find background plane mesh.");
		}

		// Initialize GardenSystem
		// Note: we'll update prisms in the first tick
		this.gardenSystem = new GardenSystem(
			manager, // Pass manager
			this.models,
			bgData, // Pass bgData instead of just the mesh
			[],
			this.gardenSettings,
			this.blockSettings,
			this.grassSettings,
			"garden_theme_seed",
			manager.camera
		);

		manager.scene.add(this.gardenSystem);
		this.isReady = true;

		// Force rebuild of existing elements
		manager.registeredElements.forEach((data) => {
			manager.buildRegisteredElement(data, false);
		});

		manager.onResize();
		manager.requestRender();
	}

	buildBox(manager, data) {
		// Use an invisible material so the box doesn't render, but set visible=true so children DO render
		const cube = new THREE.Mesh(
			new THREE.BoxGeometry(1, 1, 1),
			new THREE.MeshBasicMaterial({ visible: false })
		);
		cube.name = "garden_prism";
		// cube.visible = true; // Default is true
		data.empties.center.add(cube);
	}

	updateBox(manager, data, rect) {
		const cube = data.empties.center.getObjectByName("garden_prism");
		if (cube) {
			// the paver block sticks out a little past the content box
			const depth = 100;
			const m = this.blockSettings.margin || 0;
			cube.scale.set(rect.width + m * 2, rect.height + m * 2, depth);
			cube.position.z = -depth / 2;
		}
	}

	onTick(manager, time) {
		if (!this.isReady || !this.gardenSystem) return;

		// 1. Gather current prisms
		const prisms = [];
		manager.registeredElements.forEach(data => {
			if (data.type === 'box') {
				const cube = data.empties.center.getObjectByName("garden_prism");
				if (cube) prisms.push(cube);
			}
		});

		// 2. Update System
		this.gardenSystem.update(prisms);

		// 3. Animation
		// Need dt for butterflies
		const now = performance.now();
		const dt = this._lastTime ? (now - this._lastTime) / 1000 : 0.016;
		this._lastTime = now;

		this.gardenSystem.updateAnimation(time / 1000, dt);
	}

	destroy(manager) {
		if (this.lightRig) {
			this.lightRig.destroy(manager);
			this.lightRig = null;
		}
		if (this.sky) {
			manager.scene.remove(this.sky);
			this.sky.dispose();
			this.sky = null;
		}
		if (this.post) {
			const post = this.post;
			this.post = null;
			post.dispose();
		}
		manager.setTitleMaterial(null);
		this.titleMat?.dispose();
		this.titleMat = null;
		this.manager = null;
		if (this.gardenSystem) {
			this.gardenSystem.destroy();
			manager.scene.remove(this.gardenSystem);
			this.gardenSystem = null;
		}
		this.isReady = false;
	}

	/**
	 * Moves the light rig to the region about to be rendered.
	 *
	 * @param {ThreeManager} manager - ThreeManager instance
	 * @param {{x:number,y:number,w:number,h:number}} region - page-space region (px)
	 * @returns {boolean} true if the shadow map must be re-rendered
	 */
	prepareRegion(manager, region) {
		return this.lightRig ? this.lightRig.prepare(region) : true;
	}


	/**
	 * Forces the next render to redo the shadow map.
	 */
	invalidateShadows() {
		if (this.lightRig)
			this.lightRig.invalidate();
	}


	/**
	 * Sets the post pipeline's colour grade (and tilt-shift, off by default).
	 */
	_applyGrade() {
		const u = this.post.compMat.uniforms;
		u.exposure.value = GRADE.exposure;
		u.bloomStrength.value = GRADE.bloom;
		u.bloomThreshold.value = GRADE.bloomThreshold;
		u.saturation.value = GRADE.saturation;
		u.lift.value.set(...GRADE.lift);
		u.gain.value.set(...GRADE.gain);
		u.vignette.value = GRADE.vignette + (this.settings.tilt ? 0.12 : 0);
		u.grain.value = GRADE.grain;
		u.tilt.value = this.settings.tilt ? 1 : 0;
	}


	/**
	 * Renders a region through the colour-grade pipeline (or plainly, with the grade off).
	 */
	renderRegion(manager, view) {

		if (!this.post || !this.settings.grade) {
			manager.renderer.render(manager.scene, manager.camera);
			return;
		}

		const r = view.region;
		let screen = { centerV: 0.5, scaleV: 1, on: false };

		// vignette / tilt-shift only on the live strip, anchored to the screen
		if (view.perspective && r.h > 0) {
			const v = manager._getView();
			const centerY = v.top + v.height / 2;
			screen = {
				centerV: 1 - (centerY - r.y) / r.h,
				scaleV: v.height / r.h,
				on: true,
			};
		}
		this.post.render(manager.scene, manager.camera, performance.now() / 1000, screen);
	}


	getPrewarmTargets() {
		return this.post && this.settings.grade ? [this.post.rtScene] : [];
	}


	onResize() {}
	onScroll() {}
}


/**
 * Gives the garden models believable roughness, and turns their blended alpha into
 * alpha-tested cutouts (no sorting problems, and the shadows get the leaf shapes).
 *
 * @param {THREE.Object3D} root
 */
function tuneMaterials(root) {
	root?.traverse?.((o) => {
		if (!o.isMesh) return;
		for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
			if (!m || m.userData.gardenTuned) continue;
			m.userData.gardenTuned = true;
			const look = LOOK.find(([re]) => re.test(m.name || ''));
			if (look) {
				const [, rough, bright, sat] = look;
				if (m.roughness !== undefined) {
					m.roughness = Math.max(m.roughness, rough);
					m.metalness = 0;
				}
				if (m.color) m.color.multiplyScalar(bright);
				desaturate(m, sat);
			}
			if (m.envMapIntensity !== undefined) m.envMapIntensity = GARDEN_ENV;
			if (m.transparent && m.map) {
				m.transparent = false;
				m.alphaTest = 0.45;
				m.depthWrite = true;
			}
			m.needsUpdate = true;
		}
	});
}


/**
 * Pulls a material's colour (texture included) towards grey.
 *
 * @param {THREE.Material} m
 * @param {number} sat - 1 = unchanged, 0 = grey
 */
function desaturate(m, sat) {
	if (sat >= 0.999) return;
	const k = sat.toFixed(3);
	m.onBeforeCompile = (shader) => {
		shader.fragmentShader = shader.fragmentShader.replace(
			'#include <map_fragment>',
			`#include <map_fragment>
			diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, ${k});`
		);
	};
	m.customProgramCacheKey = () => `garden-sat-${k}`;
}


/**
 * Weathered corten steel (the rusty garden-sign kind): orange-brown rust with darker,
 * smoother patches, a little bare metal showing, and a pitted bump. All procedural,
 * from world-space noise, so each letter gets its own pattern.
 *
 * @returns {THREE.MeshStandardMaterial}
 */
function makeCortenMaterial() {

	const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.1 });

	m.onBeforeCompile = (shader) => {

		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', `#include <common>
			varying vec3 vRustPos;`)
			.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
			vRustPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);

		shader.fragmentShader = shader.fragmentShader
			.replace('#include <common>', `#include <common>
			varying vec3 vRustPos;
			float rHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
			float rNoise(vec3 x) {
				vec3 i = floor(x), f = fract(x);
				f = f * f * (3.0 - 2.0 * f);
				return mix(mix(mix(rHash(i), rHash(i + vec3(1,0,0)), f.x), mix(rHash(i + vec3(0,1,0)), rHash(i + vec3(1,1,0)), f.x), f.y),
				           mix(mix(rHash(i + vec3(0,0,1)), rHash(i + vec3(1,0,1)), f.x), mix(rHash(i + vec3(0,1,1)), rHash(i + vec3(1,1,1)), f.x), f.y), f.z);
			}
			float rFbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * rNoise(p); p *= 2.03; a *= 0.5; } return s; }
			float gRust, gPit;`)
			.replace('#include <color_fragment>', `#include <color_fragment>
			vec3 rp = vRustPos * 0.05;
			gRust = rFbm(rp);								// large rust / patina variation
			gPit = rFbm(rp * 5.0);							// fine pitting
			// rust runs: noise stretched down the page (world y)
			float streak = rFbm(vec3(vRustPos.x * 0.12, vRustPos.y * 0.012, vRustPos.z * 0.12));
			vec3 rustBlack = vec3(0.045, 0.022, 0.012);
			vec3 rustDeep  = vec3(0.11, 0.04, 0.016);
			vec3 rustMid   = vec3(0.24, 0.085, 0.03);
			vec3 rustHi    = vec3(0.40, 0.17, 0.06);
			vec3 metal     = vec3(0.09, 0.085, 0.08);
			vec3 c = mix(rustBlack, rustDeep, smoothstep(0.2, 0.42, gRust));
			c = mix(c, rustMid, smoothstep(0.38, 0.6, gRust));
			c = mix(c, rustHi, smoothstep(0.58, 0.8, gRust) * 0.75);
			c = mix(c, rustDeep * 0.7, smoothstep(0.55, 0.75, streak) * 0.65);	// darker runs
			float bare = smoothstep(0.74, 0.82, gRust + gPit * 0.15);		// worn-through spots
			c = mix(c, metal, bare * 0.8);
			c *= 0.7 + 0.6 * gPit;
			diffuseColor.rgb = c;`)
			.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
			roughnessFactor = mix(0.92, 0.5, smoothstep(0.74, 0.82, gRust + gPit * 0.15)) - gPit * 0.08;`)
			.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
			metalnessFactor = mix(0.05, 0.75, smoothstep(0.74, 0.82, gRust + gPit * 0.15));`)
			.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
			{
				// bump from the pitting noise (screen-space derivatives)
				vec3 dpdx = dFdx(-vViewPosition), dpdy = dFdy(-vViewPosition);
				float h = gPit * 0.7 + gRust * 0.3;
				float dhdx = dFdx(h), dhdy = dFdy(h);
				vec3 r1 = cross(dpdy, normal), r2 = cross(normal, dpdx);
				float det = dot(dpdx, r1);
				vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
				normal = normalize(abs(det) * normal - grad * 1.2);
			}`);
	};
	m.customProgramCacheKey = () => 'garden-corten';
	return m;
}
