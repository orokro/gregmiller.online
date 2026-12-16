/*
	hud.js
	------

	Tiny settings / stats panel for the demo.
*/

export class Hud {

	/**
	 * @param {HTMLElement} el
	 * @param {Object} settings - mutated in place
	 * @param {{onChange:(key:string)=>void}} hooks
	 */
	constructor(el, settings, { onChange }) {

		this.el = el;
		this.stats = {};
		el.innerHTML = `
			<div class="hud-head"><b>City demo</b><button data-act="collapse" title="Hide">–</button></div>
			<div class="hud-body">
				<label>Mood
					<select data-key="mood">
						<option value="night">Night</option>
						<option value="dusk">Dusk</option>
						<option value="day">Day</option>
					</select>
				</label>
				<label><input type="checkbox" data-key="tilt"> Tilt-shift</label>
				<label><input type="checkbox" data-key="debug"> Show lanes</label>
				<label><input type="checkbox" data-key="paused"> Pause traffic</label>
				<label>Traffic <input type="range" data-key="density" min="0.3" max="4" step="0.1"></label>
				<label>Seed <input type="number" data-key="seed" min="1" step="1"></label>
				<div class="hud-stats"></div>
			</div>
		`;

		for (const input of el.querySelectorAll('[data-key]')) {
			const key = input.dataset.key;
			if (input.type === 'checkbox') input.checked = !!settings[key];
			else input.value = settings[key];
			const evt = input.type === 'range' ? 'change' : (input.tagName === 'SELECT' || input.type === 'checkbox' ? 'change' : 'change');
			input.addEventListener(evt, () => {
				settings[key] = input.type === 'checkbox' ? input.checked
					: (input.type === 'range' || input.type === 'number') ? +input.value : input.value;
				onChange(key);
			});
		}
		el.querySelector('[data-act="collapse"]').addEventListener('click', () => el.classList.toggle('collapsed'));
		this.statsEl = el.querySelector('.hud-stats');
		if (window.innerWidth < 600) el.classList.add('collapsed');
	}


	set(key, value) {
		this.stats[key] = value;
		this.statsEl.innerHTML = Object.entries(this.stats).map(([k, v]) => `<div><span>${k}</span> ${v}</div>`).join('');
	}
}
