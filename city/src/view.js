/*
	view.js
	-------

	A fixed full-window canvas behind the page, with an off-axis perspective camera that keeps
	the ground plane (z = 0) locked to the document: a point at page (x, y) on the ground always
	renders exactly under the DOM pixel at (x, y), whatever the scroll. Anything with height
	(buildings, cars) gets real parallax as you scroll.

	World space: x = page x, y = -page y, z = up, 1 unit = 1 CSS px.
*/

import * as THREE from 'three';

export class View {

	/**
	 * @param {HTMLCanvasElement} canvas
	 * @param {Object} cfg
	 */
	constructor(canvas, cfg) {

		this.cfg = cfg;
		this.canvas = canvas;

		this.renderer = new THREE.WebGLRenderer({
			canvas,
			antialias: false,				// MSAA happens on the post pipeline's scene target
			powerPreference: 'high-performance',
			stencil: false,
		});
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
		this.renderer.outputColorSpace = THREE.SRGBColorSpace;

		this.camera = new THREE.PerspectiveCamera();
		this.camera.matrixAutoUpdate = true;

		this.width = 0;
		this.height = 0;
		this.dpr = 1;

		// what the camera currently shows, in page coords
		this.rect = { x: 0, y: 0, w: 1, h: 1 };
		this.resize();
	}


	resize() {
		this.dpr = Math.min(window.devicePixelRatio || 1, this.cfg.dprCap);
		this.width = window.innerWidth;
		this.height = window.innerHeight;
		this.renderer.setPixelRatio(this.dpr);
		this.renderer.setSize(this.width, this.height, false);
	}


	/**
	 * Aims the camera at the current scroll position.
	 *
	 * @param {number} cx - page x the eye stays centred on horizontally (the city frame's centre)
	 */
	sync(cx) {

		const D = this.cfg.cameraZ;
		const left = window.scrollX, top = window.scrollY;
		const w = this.width, h = this.height;
		this.rect = { x: left, y: top, w, h };

		const ex = cx;
		const ey = -(top + h / 2);

		const near = 40, far = D + 400;
		const k = near / D;
		const cam = this.camera;
		cam.position.set(ex, ey, D);
		cam.quaternion.identity();
		cam.near = near;
		cam.far = far;
		cam.updateMatrixWorld(true);
		cam.projectionMatrix.makePerspective(
			(left - ex) * k,
			(left + w - ex) * k,
			(h / 2) * k,
			(-h / 2) * k,
			near, far,
		);
		cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
	}
}
