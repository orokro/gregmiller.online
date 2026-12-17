/*
	KoiPondTheme.js
	---------------

	Makes a koi pond!
*/

// three
import * as THREE from 'three';
import { ThreeManager } from '../utils/ThreeManager';
import { LilyGroup } from './includes/LilyGroup';
import { PondElements } from './includes/PondElements';
import { RegionLightRig } from './includes/RegionLightRig';
import { PondFloor } from './includes/PondFloor';
import { Post } from './includes/PostFX.js';
import { tuneLook, applyLookShaders } from './includes/MaterialLook.js';

const SETTINGS_KEY = 'gm-koi-settings';

// colour grade (post pipeline): clear, slightly cool water, warm sun glints
const GRADE = {
	exposure: 0.95,
	bloom: 0.18,
	bloomThreshold: 1.3,
	saturation: 0.9,
	lift: [0.0, 0.006, 0.01],
	gain: [0.99, 1.0, 1.0],
	vignette: 0.34,
	grain: 0.012,
};

// calmer, wetter model materials (see includes/MaterialLook.js)
const LOOK = [
	[/lillyflower/i, { roughness: 0.55, tint: 0.85, saturation: 0.85 }],
	[/lilypad/i, { roughness: 0.45, tint: [0.62, 0.7, 0.58], saturation: 0.8 }],
	[/default/i, { roughness: 0.85, tint: 0.72, saturation: 0.6 }],		// pond rocks
];
const POND_ENV = 0.35;

// our app
import { KoiSystem } from './includes/KoiSystem';


// main money
export class KoiPondTheme {

	// whether to show side items (decorations on the left/right of the content)
	static showSideItems = false;

	// the pond floor sits at real depth (parallax) under the water, so things lying on it
	// (pebbles, eelgrass, leaves) stay put on it
	static backgroundDepthParallax = true;

	// static theme colors for UI elements, etc. (not used by theme code directly)
	static themeColors = {
		primaryColor: '#4da83bff',
		secondaryColor: '#30a6aaff',
		accentColor: '#b0ec6b',
		bgAccent1: '#eaf8ffff',
		bgAccent2: '#d9e3f0ff',
		colorScroll: '#ffffff',
		textColor: '#ffffff',
	};

	// other CSS vars not specifically colors
	static themeStyles = {
		contentFrameShadow: 'inset 0px 0px 20px 5px rgba(0, 0, 0, 1.25)',
		contentHeaderTextColor: '#FFFFFF',
		contentHeaderBGColor: 'rgba(54, 150, 102, 0.8)',
		contentBoxBGColor: 'rgba(54, 150, 102, 0.8)',
		contentBoxBGBlur: '5px',
		tagBoxColor: '#83da4aff',
		tagBoxHoverColor: '#FFFFFF',
		tagTextColor: '#FFFFFF',
		tagTextHoverColor: '#83da4aff',
	};


	/**
	 * Constructs the theme, initializing properties and default materials.
	 */
	constructor() {

		// true when the theme is ready
		this.isReady = false;

		// our lights (key + rims, follow the render region)
		this.lightRig = null;

		// reference to our water plane once it's created
		this.waterPlane = null;

		// our koi system once we're ready to initialize it
		this.koiSystem = null;

		// our pond elements on the sides
		this.pondElements = null;

		// store our extra models on this
		this.models = {};

		// console settings ('koi' command)
		this.settings = KoiPondTheme.loadSettings();

		// build our materials once on load
		this.buildMaterials();

		// promise for loading the model, so we don't try to build boxes before it's ready
		this._loadPromise = null;
	}


	/**
	 * Builds materials used by the theme, such as the glass material. This is called once during initialization.
	 */
	buildMaterials() {

		// make our glass material
		this.glassMaterial = new THREE.MeshPhysicalMaterial({
			color: 0xffffff,
			emissive: 0x00AABAE,
			emissiveIntensity: 0.15,

			transmission: 1.0,
			transparent: true,
			opacity: 1.0,

			ior: 1.45,
			thickness: 0.6,

			roughness: 0.05,
			metalness: 0.1,

			clearcoat: 1.0,
			clearcoatRoughness: 0.02,

			envMapIntensity: 20.5,

			attenuationColor: new THREE.Color(0xfaffff),
			attenuationDistance: 0.08,

			side: THREE.DoubleSide
		});

		// make our water material
		this.waterMaterial = new THREE.ShaderMaterial({
			uniforms: {
				foamColor: { value: new THREE.Color(0xEFEFEF) },
				waterColor: { value: new THREE.Color(0x88AAAA) },
				blendDepth: { value: 30.0 },
				rimUV: { value: new THREE.Vector2(0.002, 0.002) },	// wet-rim radius in screen UV (set per render)
				rimStrength: { value: 0.5 },
				tDepth: { value: null },
				tDiffuse: { value: null },
				cameraNear: { value: 0.1 },
				cameraFar: { value: 10000.0 },
				time: { value: 0 },

				// Primary Wave
				waveSize: { value: 0.00015 },
				waveIntensity: { value: 2 }, //12.5 },
				waveSpeed: { value: 0.001 },

				// Secondary Wave (Break up pattern)
				waveSize2: { value: 0.00002 },
				waveIntensity2: { value: 6.0 },
				waveSpeed2: { value: 0.0007 },

				distortIntensity: { value: 20.0 },
				waterDirX: { value: 1.0 },
				waterDirY: { value: 1.0 },
				scrollY: { value: 0.0 },
				isOrtho: { value: 0.0 },
				envMap: { value: null },
				envMapIntensity: { value: 0.1 },
				sunColor: { value: new THREE.Color(1.0, 0.93, 0.8).multiplyScalar(2.2) },
				sunDirection: { value: new THREE.Vector3(-0.45, 0.55, 0.7).normalize() },

				// light absorbed per px of water (red goes first), and the colour deep water turns
				absorb: { value: new THREE.Vector3(0.0105, 0.0052, 0.0062) },
				deepColor: { value: new THREE.Color(0.012, 0.055, 0.05) },
				skyColor: { value: new THREE.Color(0.55, 0.68, 0.76) },
				causticScale: { value: 1 / 75 },
				causticStrength: { value: 1.8 },
			},
			vertexShader,
			fragmentShader,
			transparent: true,
			depthWrite: false
		});

		// Prepare reusable materials/geometries
		this.boxMaterial = new THREE.MeshBasicMaterial({
			color: 0xff0000,
			wireframe: true
		});

		// box line material
		this.customLineMaterial = new THREE.LineBasicMaterial({
			color: 0x00ffff
		});
	}


	/**
	 * Builds the lighting setup for the theme, including environment maps and scene lights. Called during initialization.
	 *
	 * @param {ThreeManager} manager - ThreeManager instance
	 */
	buildThemeLighting(manager) {

		// set our environment map for this theme (the pond's own models only take a little
		// of it, see POND_ENV; the glass titles keep it all)
		manager.setEnvironmentTexture('/env/brown_photostudio_02_1k.hdr', 0.65);

		// enable or disable the mouse-light feature
		manager.enableMouseLight(false);

		// configure scene lighting
		manager.renderer.physicallyCorrectLights = true;
		manager.renderer.toneMapping = THREE.ACESFilmicToneMapping;
		manager.renderer.toneMappingExposure = 1.0;

		// key + rim lights that follow the region being rendered (see RegionLightRig)
		// warm sun from the upper left (matches the water's sun glints), cooler, softer rims
		this.lightRig = new RegionLightRig(manager, {
			keyIntensity: 3.2,
			keyOffset: new THREE.Vector3(-380, 470, 600),
			rimLights: true,
			rimIntensity: 2200,
			radius: 3,
		});
		this.lightRig.key.color.set(0xfff0d8);
		this.lightRig.rimL?.color.set(0xbfe3ff);
		this.lightRig.rimR?.color.set(0xbfe3ff);

		// sky fill from above, dark water-green from below
		this.sky = new THREE.HemisphereLight(0xcfe6ff, 0x1d3a33, 0.7);
		this.sky.position.set(0, 0, 1);
		manager.scene.add(this.sky);

		// Ensure renderer settings are correct
		manager.renderer.shadowMap.enabled = true;
		manager.renderer.shadowMap.type = THREE.PCFShadowMap; // THREE.PCFSoftShadowMap;
	}


	/**
	 * Builds the animated water plane for the Koi pond
	 *
	 * @param {ThreeManager} manager - reference to the ThreeManager instance
	 */
	buildWater(manager) {

		// Create Geometry & water mesh (unit plane, sized to the page in _sizeWater)
		const geometry = new THREE.PlaneGeometry(1, 1);
		this.waterPlane = new THREE.Mesh(geometry, this.waterMaterial);
		this.waterPlane.renderOrder = 100; // Render after everything else so we can read depth

		// the pond is in page space: it covers the whole background cover, so it scrolls with
		// the page for free (it used to hang off the screen-fixed main_frame_ref)
		const data = manager.getRegisteredElementByName('app-cover-bg');
		if (!data)
			return;

		data.empties.center.add(this.waterPlane);
		this._sizeWater(manager);
	}


	/**
	 * Sizes the water plane to the background cover (+ padding so edges never show).
	 *
	 * @param {ThreeManager} manager - reference to the ThreeManager instance
	 */
	_sizeWater(manager) {

		if (!this.waterPlane)
			return;

		const data = manager.getRegisteredElementByName('app-cover-bg');
		if (!data || !data.rect)
			return;

		const pad = 400;
		this.waterPlane.scale.set(data.rect.width + pad * 2, data.rect.height + pad * 2, 1);
		this.waterPlane.position.set(0, 0, -70);

		// the floor gets the same footprint
		this.pondFloor?.build(data.rect.width + pad * 2, data.rect.height + pad * 2);
	}


	/**
	 * Called by ThemeManager when the theme is initialized. Sets up environment, lighting, and starts loading the model.
	 *
	 * @param {ThreeManager} manager - The ThreeManager Instance
	 */
	init(manager) {

		// this theme will render actively with a rAF loop, so set the frame mode to 'active' (instead of 'demand' or 'manual')
		manager.setFrameMode('active');

		// set the background texture for our built-in bg plane
		const bgTexture = manager.loadPBR('rocky-rugged-terrain', true, false, false, {}, false, { ALBEDO: 'jpg' });
		manager.setBackground(bgTexture, 200, 0.5, true);

		// set up our lighting
		this.buildThemeLighting(manager);

		// colour grade / tilt-shift pipeline (renderRegion)
		this.post = new Post(manager.renderer);
		this._applyGrade();

		// scene pre-pass target for the water (depth for foam + color for fake refraction);
		// created/sized in prepareView to match whatever region is being rendered
		this.sceneTarget = null;

		// keep a reference for onResize (the manager calls it without arguments)
		this.manager = manager;

		// load our glass slice model used for boxes
		this._loadModels(manager);
	}


	/**
	 * Cleans up theme before another one is loaded
	 *
	 * @param {ThreeManager} manager - ThreeManager instance reference
	 */
	destroy(manager) {

		// clean lights
		if (this.lightRig) {
			this.lightRig.destroy(manager);
			this.lightRig = null;
		}
		if (this.sky) {
			manager.scene.remove(this.sky);
			this.sky.dispose();
			this.sky = null;
		}

		// post pipeline + pond floor
		if (this.post) {
			const post = this.post;
			this.post = null;
			post.dispose();
		}
		if (this.pondFloor) {
			this.pondFloor.destroy();
			this.pondFloor = null;
		}

		// dispose the water pre-pass target
		if (this.sceneTarget) {
			this.sceneTarget.depthTexture.dispose();
			this.sceneTarget.dispose();
			this.sceneTarget = null;
		}

		// clear and reset references
		this.isReady = false;
		this._didCopyMaps = false;

		// clean up koi system
		if (this.koiSystem) {
			this.koiSystem.destroy();
			this.koiSystem = null;
		}

		// remove water plane
		if (this.waterPlane) {
			this.waterPlane.geometry.dispose();
			this.waterPlane.material.dispose();
			this.waterPlane.parent.remove(this.waterPlane);
			this.waterPlane = null;
		}

		// clean pond elements
		if (this.pondElements) {
			this.pondElements.destroy();
			this.pondElements = null;
		}

		// clean lilies
		// calling this on all our registered elements will cause them to rebuild with our new glass slices
		// we just loaded & processed above
		manager.registeredElements.forEach((data) => {

			// if there's a lily group, destroy it
			if(data.lilyGroup){
				data.lilyGroup.destroy();
				data.empties.center.remove(data.lilyGroup);
				data.lilyGroup = null;
				delete data.lilyGroup;
			}
		});

	}


	/**
	 * Loads the glass slice model used for boxes
	 *
	 * @param {ThreeManager} manager - ThreeManager instances
	 */
	async _loadModels(manager) {

		// load the GLB model using our ThreeManager's asset loading system, which will cache it for future use and ensure it's loaded before we try to build boxes with it
		const [lilyPad, lilyFlower, pondRock, leaves] = await manager.assetsReady([
			'/models/Lily_Pad.glb',
			'/models/Lily_Flower.glb',
			'/models/Pond_Rock.glb',
			'/models/Leaves.glb',
		]);

		// theme switched away while loading
		if (manager.currentTheme !== this)
			return;

		// calmer, less plastic materials
		[lilyPad, lilyFlower, pondRock].forEach(m => tuneLook(m, LOOK, { envMapIntensity: POND_ENV }));

		// if we got nothing, GTFO
		if (!lilyPad || !lilyFlower || !pondRock) {
			console.error("KoiPondTheme: Failed to load models.");
			return;
		}

		// break out the models from their scenes & save them
		this.models = {};
		this.models.lily_pad = lilyPad.children[0];
		this.models.lily_flower = lilyFlower.children[0];
		this.models.pond_rock = pondRock.children[0];

		// enable the shadow casting/receiving for the whole model, since we'll be cloning pieces of it to make our boxes, and we want them all to cast/receive shadows. We can be more selective if we want later, but this is easier.
		manager.setShadows(this.models.lily_pad, true);
		manager.setShadows(this.models.pond_rock, true);

		// we have everything we need to start building boxes
		this.isReady = true;

		// calling this on all our registered elements will cause them to rebuild with our new glass slices
		// we just loaded & processed above
		manager.registeredElements.forEach((data) => {
			manager.buildRegisteredElement(data, false);
		});

		// initialize our pond elements on the sides
		const empties = manager.getRegisteredElementByName('app-cover-bg').empties;
		this.pondElements = new PondElements(empties, this.models.pond_rock, this.models.lily_flower, "rocks");

		applyLookShaders(empties.center);

		// pebbles, eelgrass and sunken leaves on the bottom
		this.pondFloor = new PondFloor({ leafScene: leaves, seed: 'koi_pond_floor' });
		empties.center.add(this.pondFloor);

		// init our fish
		this.koiSystem = new KoiSystem(manager);

		// builds the animated water layer
		this.buildWater(manager);

		// trigger relayout & rerender just to prevent any misalignment or glitches
		manager.onResize();
		manager.requestRender();
	}


	/**
	 * Called by the ThreeManager when a box needs to be built
	 *
	 * @param {ThreeManager} manager - reference to our ThreeManager instance
	 * @param {Object} data - info about the box we're building from the ThreeManagers registered element system
	 buildBox(manager, data) {

	 	// gtfo if not ready yet
	 	if (!this.isReady)
	 		return false;

	 	if(!data.lilyGroup){
	 		data.lilyGroup = new LilyGroup(manager, this.models);
	 		data.lilyGroup.buildLilyGroup(data);
	 	}else
	 	{
	 		data.lilyGroup.updateLilyGroup(data);
	 	}

	 	// ensure it's added to the scene (in case it was removed by manager cleanup during rebuild)
	 	data.empties.center.add(data.lilyGroup);
		applyLookShaders(data.lilyGroup);

	 	return true;
	 }
		// // We'll scale it in updateBox
		// const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.boxMaterial);
		// cube.name = "debug_cube";
		// data.empties.center.add(cube);


	}


	/**
	 * Updates a box when the themes scroll/resize/reflow events occur and the box's dimensions may have changed
	 *
	 * @param {ThreeManager} manager - ThreeManager reference
	 * @param {Object} data - info about the box we're updating from the ThreeManagers registered element system
	 * @param {Object} rect - info about the size and position of the element
	 */
	updateBox(manager, data, rect) {

		// gtfo if not ready yet
		if (!this.isReady)
			return;

		if(!data.lilyGroup){
			data.lilyGroup = new LilyGroup(manager, this.models);
			data.lilyGroup.buildLilyGroup(data);
		}else
		{
			data.lilyGroup.updateLilyGroup(data);
		}

		// ensure it's added to the scene (in case it was removed by manager cleanup during rebuild)
		data.empties.center.add(data.lilyGroup);
		applyLookShaders(data.lilyGroup);

		// // Resize the center cube to match the div size
		// const cube = data.empties.center.getObjectByName("debug_cube");

		// if (cube) {
		// 	const depth = 100; // Arbitrary depth for the debug box

		// 	// 1. Scale
		// 	cube.scale.set(rect.width, rect.height, depth);

		// 	// 2. Position Shift
		// 	// By default, a box is centered at (0,0,0).
		// 	// We want the front face to be at Z = 0.
		// 	// Since the box is 'depth' thick, it extends from +depth/2 to -depth/2.
		// 	// We need to move it back by depth/2 so it extends from 0 to -depth.
		// 	cube.position.z = -depth / 2;
		// }
	}


	/**
	 * Called by the ThreeManager when a custom box needs to be built
	 * @param {ThreeManager} manager - reference to our ThreeManager instance
	 * @param {Object} data - info about the custom box we're building from the ThreeManagers registered element system
	 */
	buildCustomBox(manager, data) {

		// gtfo if not ready yet
		if (!this.isReady)
			return false;

		// A simple cyan wireframe outline (no corner cubes)
		const lines = new THREE.LineSegments(this.customEdgesGeometry, this.customLineMaterial);
		lines.name = "debug_custom_outline";
		data.empties.center.add(lines);

		return true;
	}


	/**
	 * Updates a custom box when the themes scroll/resize/reflow events occur and the box's dimensions may have changed
	 *
	 * @param {ThreeManager} manager - ThreeManager reference
	 * @param {Object} data - info about the custom box we're updating from the ThreeManagers registered element system
	 * @param {Object} rect - info about the size and position of the element
	 */
	updateCustomBox(manager, data, rect) {

		const lines = data.empties.center.getObjectByName("debug_custom_outline");

		if (lines) {

			// Keep it thinner than the normal debug box so it's visually distinct
			const depth = this.customDepth;

			lines.scale.set(rect.width, rect.height, depth);
			lines.position.z = -depth / 2;
		}
	}


	/**
	 * Called when the window is resized.
	 */
	onResize(){

		// make sure pond elements reposition themselves
		if (this.pondElements) {
			this.pondElements.update();
		}

		// the page size may have changed
		if (this.manager)
			this._sizeWater(this.manager);

	}


	/**
	 * Called when the page is scrolled.
	 *
	 * @param {number} scrollX - The current horizontal scroll position.
	 * @param {number} scrollY - The current vertical scroll position.
	 */
	onScroll(scrollX, scrollY){

	}


	/**
	 * Used for frame adjustments on themes that are "active" (rendered in a rAF loop).
	 * Moves the fish; the water's pre-pass happens in prepareView, per render.
	 *
	 * @param {ThreeManager} manager - reference to our ThreeManager instance
	 * @param {Number} time - current performance.now() timestamp
	 */
	onTick(manager, time) {

		if (!this.isReady)
			return;

		if (this.koiSystem)
			this.koiSystem.update(time);

		if (this.pondFloor)
			this.pondFloor.update(time / 1000);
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
	 * Creates / resizes the pre-pass target to match the canvas. Full resolution with MSAA
	 * on desktop - the foam edge and refraction trace object silhouettes, so anything less
	 * shows up as jagged rings around the lily pads and rocks. Mobile (halfResRefraction)
	 * gets 0.75x without MSAA; the high-DPI screen hides most of the stair-stepping.
	 *
	 * @param {ThreeManager} manager - ThreeManager instance
	 * @returns {THREE.WebGLRenderTarget}
	 */
	_ensureSceneTarget(manager) {

		const size = manager.renderer.getSize(new THREE.Vector2());
		const lite = !!manager.opts.halfResRefraction;
		const scale = lite ? 0.75 : 1.0;
		const w = Math.max(1, Math.floor(size.x * scale));
		const h = Math.max(1, Math.floor(size.y * scale));

		if (!this.sceneTarget) {
			this.sceneTarget = new THREE.WebGLRenderTarget(w, h, {
				format: THREE.RGBAFormat,
				type: THREE.HalfFloatType,		// linear HDR: 8-bit bands badly in the deep water
				samples: lite ? 0 : 4,
			});
			this.sceneTarget.depthTexture = new THREE.DepthTexture(w, h);
		} else if (this.sceneTarget.width !== w || this.sceneTarget.height !== h) {
			this.sceneTarget.setSize(w, h);
		}

		return this.sceneTarget;
	}


	/**
	 * Offscreen targets the manager should pre-compile shaders for (see ThreeManager._frame),
	 * so the first water pre-pass doesn't stall on shader compiles.
	 *
	 * @param {ThreeManager} manager - ThreeManager instance
	 * @returns {THREE.WebGLRenderTarget[]}
	 */
	getPrewarmTargets(manager) {
		const t = this.waterPlane ? [this._ensureSceneTarget(manager)] : [];
		if (this.post && this.settings.grade) t.push(this.post.rtScene);
		return t;
	}


	/**
	 * Saved console settings ('koi' command).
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
		return `Koi pond theme. Colour grade ${this.settings.grade ? 'ON' : 'OFF'}, tilt-shift ${this.settings.tilt ? 'ON' : 'OFF'}.`;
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


	/**
	 * Right before every render (strip, tile, or underlay): render the scene without the
	 * water into one target - its color feeds the fake refraction and its depth the foam.
	 * Uses the manager's camera, already aimed at this region, so the water lines up with
	 * whatever is being drawn. (This used to be two separate full-screen passes every frame.)
	 *
	 * @param {ThreeManager} manager - ThreeManager instance
	 * @param {Object} view - { perspective, cameraZ, region }
	 */
	prepareView(manager, view) {

		if (!this.waterPlane || !this.isReady)
			return;

		const renderer = manager.renderer;
		this._ensureSceneTarget(manager);

		// render the scene without the water
		const wasVisible = this.waterPlane.visible;
		this.waterPlane.visible = false;

		renderer.setRenderTarget(this.sceneTarget);
		renderer.render(manager.scene, manager.camera);
		renderer.setRenderTarget(null);

		this.waterPlane.visible = wasVisible;

		// uniforms
		const u = this.waterMaterial.uniforms;
		u.tDepth.value = this.sceneTarget.depthTexture;
		u.tDiffuse.value = this.sceneTarget.texture;

		// wet rim ~3.5 CSS px wide, whatever resolution this render is at (strip, tile, underlay)
		const region = view && view.region;
		if (region && region.w > 0 && region.h > 0)
			u.rimUV.value.set(3.5 / region.w, 3.5 / region.h);
		u.cameraNear.value = manager.camera.near;
		u.cameraFar.value = manager.camera.far;
		u.isOrtho.value = manager.camera.isOrthographicCamera ? 1.0 : 0.0;
		u.time.value = performance.now();
		u.scrollY.value = 0.0; // the water is in page space now, waves are already locked to it

		if (manager.scene.environment && !u.envMap.value)
			u.envMap.value = manager.scene.environment;
	}

}

const vertexShader = `
	varying vec2 vUv;
	varying vec4 vViewPosition;
	varying vec4 vScreenPos;
	varying vec3 vWorldPosition;

	void main() {
		vUv = uv;
		vec4 worldPosition = modelMatrix * vec4(position, 1.0);
		vWorldPosition = worldPosition.xyz;
		vec4 mvPosition = viewMatrix * worldPosition;
		vViewPosition = mvPosition;
		vScreenPos = projectionMatrix * mvPosition;
		gl_Position = vScreenPos;
	}
`;

const fragmentShader = `
	#include <packing>

	varying vec2 vUv;
	varying vec4 vViewPosition;
	varying vec4 vScreenPos;
	varying vec3 vWorldPosition;

	uniform vec3 foamColor;
	uniform vec3 waterColor;
	uniform float blendDepth;
	uniform vec2 rimUV;
	uniform float rimStrength;
	uniform sampler2D tDepth;
	uniform sampler2D tDiffuse;
	uniform float cameraNear;
	uniform float cameraFar;
	uniform float isOrtho;

	uniform float time;

	uniform float waveSize;
	uniform float waveIntensity;
	uniform float waveSpeed;

	uniform float waveSize2;
	uniform float waveIntensity2;
	uniform float waveSpeed2;

	uniform float distortIntensity;
	uniform float waterDirX;
	uniform float waterDirY;
	uniform float scrollY;
	uniform sampler2D envMap;


	uniform float envMapIntensity;
	uniform vec3 sunColor;
	uniform vec3 sunDirection;
	uniform vec3 absorb;
	uniform vec3 deepColor;
	uniform vec3 skyColor;
	uniform float causticScale;
	uniform float causticStrength;

	// caustics: bright edges of two drifting Voronoi layers
	vec2 cHash(vec2 p) {
		p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
		return fract(sin(p) * 43758.5453);
	}
	float voroEdge(vec2 p, float t) {
		vec2 i = floor(p), f = fract(p);
		float d1 = 8.0, d2 = 8.0;
		for (int y = -1; y <= 1; y++)
		for (int x = -1; x <= 1; x++) {
			vec2 g = vec2(float(x), float(y));
			vec2 o = cHash(i + g);
			o = 0.5 + 0.42 * sin(t + 6.2831 * o);
			float d = length(g + o - f);
			if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
		}
		return d2 - d1;
	}
	float caustic(vec2 p, float t) {
		float a = voroEdge(p, t);
		float b = voroEdge(p * 1.7 + vec2(3.1, 7.7), t * 1.3 + 2.0);
		return exp(-a * 9.0) * 0.75 + exp(-b * 11.0) * 0.45;
	}

	// Equirectangular mapping function
	vec2 equirectUv(vec3 v) {
		vec2 uv = vec2(atan(v.z, v.x), asin(v.y));
		uv *= vec2(0.15915494309, 0.31830988618); // 1/(2*PI), 1/PI
		uv += 0.5;
		return uv;
	}

	// Primary wave function
	float getWave1(vec2 p) {
		vec2 flow = vec2(waterDirX, waterDirY) * time * waveSpeed;

		// Rotate coords slightly to break alignment
		float c = cos(0.2);
		float s = sin(0.2);
		vec2 pRot = vec2(p.x * c - p.y * s, p.x * s + p.y * c);

		vec2 p1 = pRot * 100.0 * waveSize + flow;
		vec2 p2 = pRot * 120.0 * waveSize - flow * 0.8;
		vec2 p3 = (pRot.x + pRot.y) * 80.0 * waveSize + flow * 1.2;

		float w = sin(p1.x + p1.y) * 0.5;
		w += sin(p2.x - p2.y) * 0.5;
		w += sin(p3.x + p3.y) * 0.5;
		return w * waveIntensity;
	}

	// Secondary wave function (different scale/speed)
	float getWave2(vec2 p) {
		vec2 flow = vec2(waterDirX, waterDirY) * time * waveSpeed2;

		// Different rotation
		float c = cos(-0.5);
		float s = sin(-0.5);
		vec2 pRot = vec2(p.x * c - p.y * s, p.x * s + p.y * c);

		vec2 p1 = pRot * 150.0 * waveSize2 + flow * 1.5;
		vec2 p2 = pRot * 90.0 * waveSize2 - flow * 0.5;

		float w = sin(p1.x) * 0.5;
		w += sin(p2.y) * 0.5;
		w += sin((p1.x + p2.y) * 0.7) * 0.5;
		return w * waveIntensity2;
	}

	// Combined wave function
	float getCombinedWave(vec2 p) {
		return getWave1(p) + getWave2(p);
	}

					void main() {
						vec2 screenUV = vScreenPos.xy / vScreenPos.w * 0.5 + 0.5;

						// Offset world position by scroll to lock waves to the content
						vec2 wavePos = vWorldPosition.xy;
						wavePos.y -= scrollY;

						// Calculate normals from combined wave gradient
						float delta = 0.5; // Larger delta for smoother derivatives
						float w = getCombinedWave(wavePos);
						float wX = getCombinedWave(wavePos + vec2(delta, 0.0));
						float wY = getCombinedWave(wavePos + vec2(0.0, delta));

						vec3 normal = normalize(vec3(w - wX, w - wY, delta));
								// Distort screen UV for fake refraction
		vec2 distortedUV = screenUV + normal.xy * (distortIntensity / 1000.0);

		float fragmentViewZ = vViewPosition.z;

		// Sample depth and color with distortion
		float depthZ = texture2D(tDepth, distortedUV).x;
		float sceneViewZ = isOrtho > 0.5
			? orthographicDepthToViewZ(depthZ, cameraNear, cameraFar)
			: perspectiveDepthToViewZ(depthZ, cameraNear, cameraFar);

		// Difference in depth (> 0: the scene is below the water surface)
		float depthDiff = fragmentViewZ - sceneViewZ;

		// Next to an object above the water (lily pad, rock top) the distorted sample can land
		// on the object itself: the refraction would pick up its colour and the foam would go
		// solid white, which shows up as a jagged dark/white ring. Use the straight sample there.
		vec2 sampleUV = distortedUV;
		if (depthDiff < 0.0) {
			sampleUV = screenUV;
			depthZ = texture2D(tDepth, sampleUV).x;
			sceneViewZ = isOrtho > 0.5
				? orthographicDepthToViewZ(depthZ, cameraNear, cameraFar)
				: perspectiveDepthToViewZ(depthZ, cameraNear, cameraFar);
			depthDiff = fragmentViewZ - sceneViewZ;
		}
		vec3 sceneColor = texture2D(tDiffuse, sampleUV).rgb;

		// Foam where things meet the water from below; nothing where the sample is still
		// something in front of the water (a silhouette edge, not an intersection)
		float foam = depthDiff < 0.0 ? 0.0 : 1.0 - clamp(depthDiff / blendDepth, 0.0, 1.0);
		foam = smoothstep(0.0, 1.0, foam);

		// Wet rim around anything sitting above the water (lily pads, rocks): the share of a
		// small ring of samples that land on such an object. Coverage changes smoothly with
		// distance to the edge, so the rim is soft instead of a 1px stair-step, and centring
		// it on the distorted UV makes it lap with the waves.
		float rim = 0.0;
		for (int i = 0; i < 8; i++) {
			float a = float(i) * 0.7853982;
			vec2 tapUV = distortedUV + vec2(cos(a), sin(a)) * rimUV;
			float tapZ = texture2D(tDepth, tapUV).x;
			float tapViewZ = isOrtho > 0.5
				? orthographicDepthToViewZ(tapZ, cameraNear, cameraFar)
				: perspectiveDepthToViewZ(tapZ, cameraNear, cameraFar);
			rim += step(fragmentViewZ, tapViewZ) * 0.125;	// tap is in front of the water
		}
		// uneven and drifting, so it laps at the edges instead of drawing an outline
		float lap = 0.5 + 0.5 * sin(dot(wavePos, vec2(0.045, 0.031)) + time * 0.0012 + w * 4.0);
		lap = mix(0.25, 1.0, lap);
		foam = max(foam, smoothstep(0.0, 0.45, rim) * rimStrength * lap);

		// Lighting
		vec3 viewDir = normalize(-vViewPosition.xyz);
		vec3 worldNormal = normalize(normal);
		vec3 worldViewDir = normalize(cameraPosition - vWorldPosition);

		// Fresnel effect
		float fresnel = pow(1.0 - max(dot(worldNormal, worldViewDir), 0.0), 4.0);
		fresnel = clamp(fresnel, 0.0, 1.0);

		// Specular (Sun)
		vec3 halfDir = normalize(sunDirection + worldViewDir);
		float spec = pow(max(dot(worldNormal, halfDir), 0.0), 420.0);	// tight sun reflection
		vec3 specular = sunColor * spec;

		// Environment Reflection (Equirectangular)
		vec3 reflectDir = reflect(-worldViewDir, worldNormal);
		vec2 envUv = equirectUv(reflectDir);

		// Offset env UVs slightly by wave normal to "wobble" the reflection
		envUv += normal.xy * 0.05;

		vec3 reflection = texture2D(envMap, envUv).rgb * envMapIntensity;

		// What's under the water: caustics on it (stronger in the shallows), then light
		// absorbed on the way through (red first), fading into the deep-water colour
		float d = max(depthDiff, 0.0);
		// sunlight goes down to it and back up again, so roughly twice the depth
		vec3 trans = exp(-absorb * d * 1.9);
		vec2 cp = (wavePos + normal.xy * d * 0.8) * causticScale;
		float ca = caustic(cp, time * 0.0006) * smoothstep(4.0, 40.0, d);
		// multiplied light on what's there, plus a little added light so they still show on
		// the dark algae-covered floor
		vec3 lit = sceneColor * (1.0 + ca * causticStrength * (0.4 + 0.6 * trans.g))
			+ vec3(0.9, 1.0, 0.85) * ca * causticStrength * 0.05;
		vec3 baseWater = lit * trans + deepColor * (1.0 - trans);

		// sky / env reflection, mostly at grazing angles
		reflection = mix(skyColor * 0.35, reflection, 0.4);
		vec3 finalColor = mix(baseWater, reflection, fresnel * 0.8 + 0.03);

		// Add foam
		finalColor = mix(finalColor, foamColor * 0.75, foam * 0.85);

		// sun glints: a soft sheen plus sharp sparkles where the waves face the sun
		float glint = pow(max(dot(worldNormal, halfDir), 0.0), 900.0);
		finalColor += specular * 0.18 + sunColor * glint * 3.0;

		gl_FragColor = vec4(finalColor, 1.0);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	}
`;
