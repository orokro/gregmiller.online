/*
	layout.js
	---------

	Turns the page (document size + content boxes) into a city plan: streets and blocks.
	Pure data, page coordinates (x right, y down, CSS px). No three.js in here.

	        DDDDDDDDDDDDDDD      <- top row, faces down onto the first street
	        ===============      <- horizontal street
	        R | UUUUUUU | L
	        R | L [ ] R | L      <- side blocks face the vertical streets, the block
	        R | DDDDDDD | L         under the post faces outward on all 4 sides
	        ===============
	        ...
	        UUUUUUUUUUUUUUU      <- bottom row, faces up

	Horizontal streets run the full width and leave the document on both sides (that's
	where cars enter and leave). Vertical streets run between horizontal streets, left and
	right of the post column. On narrow screens there's no room for side blocks, so the
	vertical streets are dropped and every row of blocks spans the full width.
*/

import { CFG } from './config.js';

/**
 * @typedef {Object} Rect
 * @property {number} x0
 * @property {number} y0
 * @property {number} x1
 * @property {number} y1
 */

/**
 * @typedef {Object} Block
 * @property {Rect} rect
 * @property {{up:boolean, down:boolean, left:boolean, right:boolean}} faces - sides that face a street
 * @property {'top'|'bottom'|'post'|'side'|'row'} kind
 */

/**
 * Builds the city plan.
 *
 * @param {Object} page
 * @param {number} page.docW - document width
 * @param {number} page.docH - document height
 * @param {Array<{x:number,y:number,w:number,h:number}>} page.boxes - content boxes, page coords
 * @param {Object} [cfg]
 * @returns {{
 *   bounds: Rect,
 *   street: number,
 *   hStreets: number[],				// y of each horizontal street's centre line, top to bottom
 *   vStreets: number[],				// x of each vertical street's centre line (0 or 2 of them)
 *   blocks: Block[],
 * }}
 */
export function computeLayout({ docW, docH, boxes }, cfg = CFG) {

	const street = cfg.lane * 2;
	const half = street / 2;
	const m = cfg.blockMargin;

	const sorted = [...boxes].sort((a, b) => a.y - b.y);

	// ---- horizontal streets: above the first post, between posts, below the last ----
	const hStreets = [];
	if (sorted.length === 0) {
		hStreets.push(docH * 0.5);
	} else {
		hStreets.push(sorted[0].y - m - half);
		for (let i = 1; i < sorted.length; i++) {
			const prevBottom = sorted[i - 1].y + sorted[i - 1].h;
			hStreets.push((prevBottom + sorted[i].y) / 2);
		}
		const last = sorted[sorted.length - 1];
		hStreets.push(last.y + last.h + m + half);
	}

	// ---- the post column, and whether there's room for vertical streets ----
	let colX0 = docW * 0.3, colX1 = docW * 0.7;
	if (sorted.length) {
		colX0 = Math.min(...sorted.map(b => b.x)) - m;
		colX1 = Math.max(...sorted.map(b => b.x + b.w)) + m;
	}
	const roomLeft = colX0 - street;
	const roomRight = docW - (colX1 + street);
	const hasV = roomLeft >= cfg.minSideBlock && roomRight >= cfg.minSideBlock;
	const vStreets = hasV ? [colX0 - half, colX1 + half] : [];

	// ---- city bounds (past the document so nothing ends on screen) ----
	const rowDepth = 3.27 * cfg.kitScale;
	const bounds = {
		x0: -cfg.overscan,
		x1: docW + cfg.overscan,
		y0: Math.min(0, hStreets[0] - half - rowDepth) - cfg.overscan,
		y1: Math.max(docH, hStreets[hStreets.length - 1] + half + rowDepth) + cfg.overscan,
	};

	const blocks = [];

	// top row: everything above the first street, facing down onto it
	blocks.push({
		kind: 'top',
		rect: { x0: bounds.x0, y0: bounds.y0, x1: bounds.x1, y1: hStreets[0] - half },
		faces: { up: false, down: true, left: false, right: false },
	});

	// rows between streets
	for (let k = 0; k < hStreets.length - 1; k++) {

		const y0 = hStreets[k] + half;
		const y1 = hStreets[k + 1] - half;
		if (y1 - y0 < 4)
			continue;

		if (hasV) {
			blocks.push({
				kind: 'side',
				rect: { x0: bounds.x0, y0, x1: vStreets[0] - half, y1 },
				faces: { up: true, down: true, left: false, right: true },
			});
			blocks.push({
				kind: 'post',
				rect: { x0: vStreets[0] + half, y0, x1: vStreets[1] - half, y1 },
				faces: { up: true, down: true, left: true, right: true },
			});
			blocks.push({
				kind: 'side',
				rect: { x0: vStreets[1] + half, y0, x1: bounds.x1, y1 },
				faces: { up: true, down: true, left: true, right: false },
			});
		} else {
			blocks.push({
				kind: 'row',
				rect: { x0: bounds.x0, y0, x1: bounds.x1, y1 },
				faces: { up: true, down: true, left: false, right: false },
			});
		}
	}

	// bottom row: everything below the last street, facing up onto it
	blocks.push({
		kind: 'bottom',
		rect: { x0: bounds.x0, y0: hStreets[hStreets.length - 1] + half, x1: bounds.x1, y1: bounds.y1 },
		faces: { up: true, down: false, left: false, right: false },
	});

	return { bounds, street, hStreets, vStreets, blocks };
}
