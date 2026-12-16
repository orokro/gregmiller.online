/*
	lorem.js
	--------

	Dummy posts of random length for the demo page.
*/

import { rng } from './traffic.js';

const WORDS = ('lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt in culpa qui officia deserunt mollit anim id est laborum').split(' ');

const TITLES = ['Night shift on 4th Street', 'Notes from the rooftop', 'Traffic, explained badly', 'A city in 4,348 triangles', 'Signals and noise', 'The long way home', 'Small cars, big plans', 'Under the streetlights', 'Grid locked (not anymore)', 'Cornices of note', 'Water tanks I have known', 'Detour'];

/**
 * Fills a container with n posts of random length.
 *
 * @param {HTMLElement} el
 * @param {number} n
 * @param {number} seed
 */
export function makePosts(el, n, seed = 1) {

	const r = rng(seed * 31 + 5);
	const sentence = () => {
		const len = 8 + Math.floor(r() * 14);
		const w = [];
		for (let i = 0; i < len; i++) w.push(WORDS[Math.floor(r() * WORDS.length)]);
		const s = w.join(' ');
		return s[0].toUpperCase() + s.slice(1) + '.';
	};
	const para = () => {
		const n = 2 + Math.floor(r() * 5);
		return Array.from({ length: n }, sentence).join(' ');
	};

	el.innerHTML = '';
	for (let i = 0; i < n; i++) {
		const art = document.createElement('article');
		art.className = 'post';
		const paras = 1 + Math.floor(r() * 5);
		const date = new Date(2026, 11, 16 - i * 4).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
		art.innerHTML = `
			<header><h2>${TITLES[(i + seed) % TITLES.length]}</h2><time>${date}</time></header>
			${Array.from({ length: paras }, () => `<p>${para()}</p>`).join('')}
		`;
		el.appendChild(art);
	}
}
