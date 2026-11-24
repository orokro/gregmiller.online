/*
	RegionLightRig.js
	-----------------

	Shared "screen-relative" lighting for themes on the document-anchored ThreeManager.

	The old engine kept lights fixed relative to the screen. Now the page is rendered in
	page space, one region (live strip / tile / underlay) at a time, so the rig is moved to
	the region being rendered:

		- the key light is a directional light, so its shadows only depend on its direction,
		  not where the rig sits. It's snapped to a coarse grid (with slack in the shadow
		  frustum), and a new shadow pass is only requested when the region leaves the
		  current cell. While scrolling that skips the shadow pass on most frames.
		- optional rim point lights follow the region exactly (cheap, no shadows).

	Usage (in a theme):
		init:          this.lightRig = new RegionLightRig(manager, { ... });
		prepareRegion: return this.lightRig.prepare(region);
		invalidateShadows: this.lightRig.invalidate();
		destroy:       this.lightRig.destroy(manager);
*/

// three
import * as THREE from 'three';


/**
 * Light rig that follows the render region.
 */
export class RegionLightRig {

	/**
	 * @param {ThreeManager} manager - ThreeManager instance
	 * @param {Object} opts - options
	 * @param {number} [opts.keyIntensity=3] - key light intensity
	 * @param {THREE.Vector3} [opts.keyOffset] - key light position relative to its target
	 * @param {boolean} [opts.rimLights=true] - add the two rim point lights
	 * @param {THREE.Vector3} [opts.rimOffsetL] - left rim light offset from region center
	 * @param {THREE.Vector3} [opts.rimOffsetR] - right rim light offset from region center
	 * @param {number} [opts.rimIntensity=5000] - rim light intensity
	 * @param {number} [opts.mapSize=2048] - shadow map size
	 * @param {number} [opts.radius=4] - PCF shadow radius
	 * @param {number} [opts.normalBias=0.05] - shadow normal bias
	 */
	constructor(manager, opts = {}) {

		this.opts = Object.assign({
			keyIntensity: 3.0,
			keyOffset: new THREE.Vector3(200, 100, 500),
			rimLights: true,
			rimOffsetL: new THREE.Vector3(-180, 10, 0),
			rimOffsetR: new THREE.Vector3(280, 50, 0),
			rimIntensity: 5000,
			mapSize: 2048,
			radius: 4,
			normalBias: 0.05,
		}, opts);

		// key light / shadow caster
		this.key = new THREE.DirectionalLight(0xffffff, this.opts.keyIntensity);
		this.key.castShadow = true;
		this.key.shadow.camera.near = 1;
		this.key.shadow.camera.far = 3000;
		this.key.shadow.bias = 0;
		this.key.shadow.normalBias = this.opts.normalBias;
		this.key.shadow.radius = this.opts.radius;
		this.key.shadow.mapSize.set(this.opts.mapSize, this.opts.mapSize);
		manager.scene.add(this.key);
		manager.scene.add(this.key.target);

		// rim lights
		this.rimL = null;
		this.rimR = null;
		if (this.opts.rimLights) {
			this.rimL = new THREE.PointLight(0xffffff, this.opts.rimIntensity, 4000);
			this.rimR = new THREE.PointLight(0xffffff, this.opts.rimIntensity, 4000);
			manager.scene.add(this.rimL);
			manager.scene.add(this.rimR);
		}

		// last shadow cell
		this._key = null;
	}


	/**
	 * Moves the rig to a region about to be rendered.
	 *
	 * @param {{x:number,y:number,w:number,h:number}} region - page-space region (px)
	 * @returns {boolean} true if the shadow map must be re-rendered
	 */
	prepare(region) {

		const cx = region.x + region.w / 2;
		const cy = -(region.y + region.h / 2);

		if (this.rimL) {
			this.rimL.position.set(cx, cy, 0).add(this.opts.rimOffsetL);
			this.rimR.position.set(cx, cy, 0).add(this.opts.rimOffsetR);
		}

		// key light rig snapped to a grid
		const step = 600;
		const ax = Math.round(cx / step) * step;
		const ay = Math.round(cy / step) * step;
		const half = Math.ceil((Math.max(region.w, region.h) / 2 + 300 + step) / 100) * 100;

		const key = `${ax},${ay},${half}`;
		if (key === this._key)
			return false;
		this._key = key;

		this.key.target.position.set(ax, ay, 0);
		this.key.position.set(ax, ay, 0).add(this.opts.keyOffset);
		this.key.target.updateMatrixWorld();

		const sc = this.key.shadow.camera;
		sc.left = -half;
		sc.right = half;
		sc.top = half;
		sc.bottom = -half;
		sc.updateProjectionMatrix();

		return true;
	}


	/**
	 * Forces the next render to redo the shadow map.
	 */
	invalidate() {
		this._key = null;
	}


	/**
	 * Removes the lights from the scene.
	 *
	 * @param {ThreeManager} manager - ThreeManager instance
	 */
	destroy(manager) {

		for (const light of [this.key, this.rimL, this.rimR]) {
			if (!light)
				continue;
			manager.scene.remove(light);
			if (light.target)
				manager.scene.remove(light.target);
			if (light.shadow && light.shadow.map)
				light.shadow.map.dispose();
		}

		this.key = this.rimL = this.rimR = null;
	}

}
