/*
	config.js
	---------

	Every size and tuning knob for the city demo, in one place.

	Units are CSS pixels of the page (1 world unit = 1 px), so the city lines up with the DOM.
	The building kit and the car models are authored in their own units and scaled by
	kitScale / carScale below. All pixel sizes here are at scale 1; the layout solver may pick
	a global scale (lever 4) and everything is multiplied by it (see scaledConfig).
*/

export const CFG = {

	// ---- buildings (kit is 2 units wide, 3.27 deep incl. sidewalk, 4.63 tall) ----
	kitScale: 40,			// px per kit unit -> a building is 80px wide, ~131px deep, ~185px tall
	heightJitter: [0.62, 1.05],	// random height scale per building
	widthTarget: 1.0,		// building width multiplier before fitting a row exactly

	// ---- streets ----
	lane: 36,				// default lane width (streets are 2 lanes: one each way)
	setback: 8,				// stop lines sit this far back from the crossing street (wider turns)
	overscan: 320,			// streets run this far past the frame edges (cars enter/leave there)

	// ---- responsive layout levers (fractions of a building's depth D, or of the default street) ----
	// lever 1: building count per row changes freely with row length
	// lever 2: street / avenue width
	streetRange: [0.8, 1.5],		// x default street width
	// lever 3: how far the buildings around a post stick out past it (0.2..0.8 of the roof)
	marginRange: [0.2, 0.8],
	marginDefault: 0.4,
	// where the frame edge cuts the edge rows (how much of their depth is on screen)
	edgeRange: [0.2, 0.92],
	edgeDefault: 0.55,
	// extra back-to-back building columns/rows on wide or tall screens can be squeezed this much
	doubleRange: [0.72, 1.0],
	// lever 4: global scale, last resort
	scaleRange: [0.75, 1.3],

	// ---- roofs ----
	roofTint: true,			// vary roof colour per building
	roofSaturation: 0.5,	// how colourful the roof tones are (0 = greys only, 1 = full palette)
	roofUvJitter: true,		// vary roof texture scale/offset per building

	// ---- cars ----
	carScale: 10.6,			// px per metre (car models are in metres) -> a sedan is ~46px long
	maxCars: 160,			// hard cap
	density: 1.4,			// cars per 1000px of lane
	speed: 140,				// desired cruising speed, px/s (each car gets +-15%)

	// ---- driving model (IDM) ----
	accel: 270,				// comfortable acceleration, px/s^2
	brake: 430,				// comfortable braking, px/s^2
	minGap: 8,				// bumper-to-bumper gap when stopped, px
	headway: 0.7,			// time gap when following, s
	latAccel: 350,			// max sideways acceleration in turns (sets turn speed), px/s^2
	requestDist: 200,		// cars ask an intersection for a slot this far before the stop line, px

	// ---- turn choice at intersections (relative weights) ----
	turnWeights: { straight: 0.5, right: 0.28, left: 0.22 },

	// ---- rendering ----
	cameraZ: 1900,			// eye height above the page plane; lower = stronger parallax
	shadowMapSize: 2048,
	dprCap: 2,
};


/**
 * Config with every pixel size multiplied by the layout's global scale k.
 *
 * @param {Object} cfg
 * @param {number} k
 * @returns {Object}
 */
export function scaledConfig(cfg, k) {
	const px = ['kitScale', 'lane', 'setback', 'overscan', 'carScale', 'speed', 'accel', 'brake', 'minGap', 'latAccel', 'requestDist'];
	const out = { ...cfg, k };
	for (const key of px) out[key] = cfg[key] * k;
	return out;
}
