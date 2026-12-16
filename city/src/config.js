/*
	config.js
	---------

	Every size and tuning knob for the city demo, in one place.

	Units are CSS pixels of the page (1 world unit = 1 px), so the city lines up with the DOM.
	The building kit and the car models are authored in their own units and scaled by
	kitScale / carScale below.
*/

export const CFG = {

	// ---- streets ----
	lane: 26,				// width of one lane (streets are 2 lanes: one each way)
	setback: 6,				// stop lines sit this far back from the crossing street, which widens turn radii
	overscan: 260,			// the city extends this far past the document edges (cars enter/leave there)

	// ---- blocks ----
	blockMargin: 34,		// how far the block under a post sticks out past the post on each side
	minSideBlock: 70,		// side blocks (left/right of the posts) need at least this much room, else no vertical streets

	// ---- buildings (kit is 2 units wide, 3.27 deep incl. sidewalk, 4.63 tall) ----
	kitScale: 28,			// px per kit unit -> a building is 56px wide, 92px deep, ~130px tall
	heightJitter: [0.6, 1.05],	// random height scale per building
	widthTarget: 1.0,		// building width multiplier before fitting a row exactly

	// ---- cars ----
	carScale: 7.6,			// px per metre (car models are in metres) -> a sedan is ~33px long
	maxCars: 140,			// hard cap
	density: 1.7,			// cars per 1000px of lane
	speed: 105,				// desired cruising speed, px/s (each car gets +-15%)

	// ---- driving model (IDM) ----
	accel: 200,				// comfortable acceleration, px/s^2
	brake: 320,				// comfortable braking, px/s^2
	minGap: 6,				// bumper-to-bumper gap when stopped, px
	headway: 0.7,			// time gap when following, s
	latAccel: 260,			// max sideways acceleration in turns (sets turn speed), px/s^2
	requestDist: 150,		// cars ask an intersection for a slot this far before the stop line, px

	// ---- turn choice at intersections (relative weights) ----
	turnWeights: { straight: 0.5, right: 0.28, left: 0.22 },

	// ---- rendering ----
	cameraZ: 1700,			// eye height above the page plane; lower = stronger parallax
	shadowMapSize: 2048,
	dprCap: 2,
};
