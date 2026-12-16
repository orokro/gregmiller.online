/*
	hud.js
	------

	Settings / stats panel (lives in the sidebar).
*/

export class Hud {

	/**
	 * @param {HTMLElement} el
	 * @param {Object} settings - mutated in place
	 * @param {{onChange:(key:string)=>void}} hooks
	 */
	constructor(el, settings, { onChange }) {

		this.stats = {};
		el.innerHTML = `
			<h3>City settings</h3>
			<label>Mood
				<select data-key="mood">
					<option value="night">Night</option>
					<option value="dusk">Dusk</option>
					<option value="day">Day</option>
				</select>
			</label>
			<label><span>Tilt-shift</span><input type="checkbox" data-key="tilt"></label>
			<label><span>Roof tones</span><input type="checkbox" data-key="roofTint"></label>
			<label>Roof colour <input type="range" data-key="roofSat" min="0" max="1" step="0.05"></label>
			<label><span>Roof UV variety</span><input type="checkbox" data-key="roofUv"></label>
			<label><span>Show lanes</span><input type="checkbox" data-key="debug"></label>
			<label><span>Pause traffic</span><input type="checkbox" data-key="paused"></label>
			<label>Traffic <input type="range" data-key="density" min="0.3" max="4" step="0.1"></label>
			<label>Posts <input type="number" data-key="posts" min="1" max="30" step="1"></label>
			<label>Seed <input type="number" data-key="seed" min="1" step="1"></label>
			<div class="hud-stats"></div>
		`;

		for (const input of el.querySelectorAll('[data-key]')) {
			const key = input.dataset.key;
			if (input.type === 'checkbox') input.checked = !!settings[key];
			else input.value = settings[key];
			input.addEventListener(input.dataset.key === 'roofSat' ? 'input' : 'change', () => {
				settings[key] = input.type === 'checkbox' ? input.checked
					: (input.type === 'range' || input.type === 'number') ? +input.value : input.value;
				onChange(key);
			});
		}
		this.statsEl = el.querySelector('.hud-stats');
	}


	set(key, value) {
		this.stats[key] = value;
		this.statsEl.innerHTML = Object.entries(this.stats).map(([k, v]) => `<div><span>${k}</span> ${v}</div>`).join('');
	}
}
