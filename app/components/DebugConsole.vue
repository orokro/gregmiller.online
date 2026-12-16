<!-- app/components/DebugConsole.vue -->
<script setup>

import * as THREE from 'three';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useDeviceContext } from '~/composables/useDeviceContext';
import { useDebugging } from '~/composables/useDebugging';
import { useThree } from '~/composables/useThree';
import { useTheming } from '~/composables/useTheming';
import { clearCachedTier, TIER_THRESHOLDS } from '~/utils/RenderCapability';

const { isMobile, has3DCapability, detectedIsMobile, detectedHas3D, forcedIsMobile, forcedHas3D, setMobileOverride, set3DOverride, refresh,
	renderTier, renderTierReason, renderTierForced, hardwareInfo, setRenderTier } = useDeviceContext();
const { getThree } = useThree();
const { themes, setTheme, showSideItems } = useTheming();
const { debugVars, logEntries, log, clearLog, setDebugVar } = useDebugging();

const isOpen = ref(false);
const inputEl = ref(null);
const inputValue = ref('');

const history = ref([]);
const historyIndex = ref(-1);

const logWrapEl = ref(null);

const parseToken = (t) => {
	if (typeof t !== 'string')
		return t;

	const s = t.trim();

	// boolean
	if (/^(true|false)$/i.test(s))
		return s.toLowerCase() === 'true';

	// null
	if (/^(null)$/i.test(s))
		return null;

	// number (parseFloat)
	const n = parseFloat(s);
	if (!Number.isNaN(n) && String(n) !== 'NaN') {
		// Ensure token is actually numeric-like (avoid "123abc" becoming 123)
		if (/^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(s))
			return n;
	}

	return s;
};

const focusInput = async () => {
	await nextTick();
	if (inputEl.value)
		inputEl.value.focus();
};

const scrollLogToBottom = async () => {
	await nextTick();
	if (!logWrapEl.value)
		return;
	logWrapEl.value.scrollTop = logWrapEl.value.scrollHeight;
};

watch(isOpen, async (open) => {
	if (open) {
		await focusInput();
		await scrollLogToBottom();
	}
});

watch(logEntries, async () => {
	if (isOpen.value)
		await scrollLogToBottom();
}, { deep: true });

const describeMobileStatus = () => {
	const real = detectedIsMobile.value ? 'mobile device' : 'non-mobile device';
	const forced = forcedIsMobile.value === null ? 'no override' : `forced=${forcedIsMobile.value}`;
	const effective = isMobile.value ? 'mobile enabled' : 'desktop enabled';
	return `Mobile: ${effective} (${real}, ${forced}).`;
};

const describe3DStatus = () => {
	const real = detectedHas3D.value ? '3D capable' : '3D NOT capable';
	const forced = forcedHas3D.value === null ? 'no override' : `forced=${forcedHas3D.value}`;
	const effective = has3DCapability.value ? '3D enabled' : '3D disabled';
	return `3D: ${effective} (${real}, ${forced}). Tier: ${renderTier.value || 'undecided'}${renderTierReason.value ? ` (${renderTierReason.value})` : ''}.`;
};

const findKeyInsensitive = (obj, wantedKey) => {
	if (!obj || !wantedKey)
		return null;

	const want = String(wantedKey).toLowerCase();
	for (const k of Object.keys(obj)) {
		if (String(k).toLowerCase() === want)
			return k;
	}

	return null;
};

const commands = computed(() => {

	const findBgPlane = (manager) => {
		const data = manager.getRegisteredElementByName('app-cover-bg');
		if (!data || !data.empties || !data.empties.center) return null;
		let plane = null;
		data.empties.center.traverse(child => {
			if (child.isMesh) {
				if (!plane || child.name.includes('plane')) plane = child;
			}
		});
		return plane;
	};

	return {

	edit: () => {
		const route = useRoute();
		const slug = route.params.slug;
		if (slug) {
			navigateTo(`/gm-admin?slug=${slug}`);
			log(`Redirecting to admin for post: ${slug}`);
		} else {
			navigateTo('/gm-admin');
			log('Not on a post page. Redirecting to admin dashboard.');
		}
	},

	mobile: (...args) => {
		if (args.length < 1) {
			log(describeMobileStatus());
			return;
		}

		const v = args[0];
		if (v !== true && v !== false) {
			log(`mobile expects true/false. Example: mobile true`);
			log(describeMobileStatus());
			return;
		}

		const before = isMobile.value;
		setMobileOverride(v);
		const after = isMobile.value;

		if (before === after) {
			log(`Mobile override set to ${v}, but effective mode did not change.`);
		} else {
			log(`Mobile effective mode changed: ${before ? 'mobile' : 'desktop'} -> ${after ? 'mobile' : 'desktop'}.`);
		}

		log(describeMobileStatus());
	},

	'3don': (...args) => {
		if (args.length < 1) {
			log(describe3DStatus());
			return;
		}

		const v = args[0];
		if (v !== true && v !== false) {
			log(`3don expects true/false. Example: 3don true`);
			log(describe3DStatus());
			return;
		}

		const before = has3DCapability.value;
		set3DOverride(v);
		const after = has3DCapability.value;

		if (before === after) {
			log(`3D override set to ${v}, but effective mode did not change.`);
		} else {
			log(`3D effective mode changed: ${before ? 'on' : 'off'} -> ${after ? 'on' : 'off'}.`);
			log(`Forcing reload to ensure 3D system re-initializes...`);
			setTimeout(() => {
				window.location.reload();
			}, 1000);
		}

		log(describe3DStatus());
	},

	mouselight: async (...args) => {
		const manager = await getThree();
		if (!manager) {
			log("ThreeManager not available.");
			return;
		}

		// If no args, toggle
		if (args.length < 1) {
			const newState = !manager.mouseLightEnabled;
			manager.enableMouseLight(newState, true); // true = isManual
			log(`Mouse light toggled ${newState ? 'ON' : 'OFF'}.`);
			return;
		}

		const v = args[0];
		if (v !== true && v !== false) {
			log(`mouselight expects true/false (or nothing to toggle). Example: mouselight true`);
			log(`Current status: ${manager.mouseLightEnabled ? 'ON' : 'OFF'}`);
			return;
		}

		manager.enableMouseLight(v, true); // true = isManual
		log(`Mouse light set to ${v ? 'ON' : 'OFF'}.`);
	},

	bg: async (...args) => {
		const manager = await getThree();
		if (!manager) {
			log("ThreeManager not available.");
			return;
		}

		const plane = findBgPlane(manager);
		if (!plane) {
			log("Background plane mesh not found.");
			return;
		}

		// Handle parameters
		if (args.length > 0 && (args[0] === true || args[0] === false)) {
			plane.visible = args[0];
			log(`Background plane visibility set to ${args[0]}.`);
		} else {
			plane.visible = !plane.visible;
			log(`Background plane visibility toggled ${plane.visible ? 'ON' : 'OFF'}.`);
		}
		
		manager.requestRender();
	},

	'bg-color': async (...args) => {
		const manager = await getThree();
		if (!manager) return;

		const plane = findBgPlane(manager);
		if (!plane) {
			log("Background plane mesh not found.");
			return;
		}

		const colorStr = args[0] || '#FFFFFF';
		const color = new THREE.Color(colorStr);

		// If not already a replacement, replace it with standard (lit) material
		if (!plane.material.userData?.isReplacement) {
			const newMat = new THREE.MeshStandardMaterial({
				color: color,
				roughness: 1,
				metalness: 0,
				envMapIntensity: 0
			});
			newMat.userData.isReplacement = true;
			plane.material = newMat;
		} else {
			plane.material.color.copy(color);
		}

		log(`Background color set to ${colorStr}.`);
		manager.requestRender();
	},

	'bg-shadows': async (...args) => {
		const manager = await getThree();
		if (!manager) return;

		const plane = findBgPlane(manager);
		if (!plane) {
			log("Background plane mesh not found.");
			return;
		}

		if (args.length > 0 && (args[0] === true || args[0] === false)) {
			plane.receiveShadow = args[0];
		} else {
			plane.receiveShadow = !plane.receiveShadow;
		}

		log(`Background shadow receiving: ${plane.receiveShadow ? 'ON' : 'OFF'}.`);
		manager.requestRender();
	},

	'bg-lighting': async (...args) => {
		const manager = await getThree();
		if (!manager) return;

		const plane = findBgPlane(manager);
		if (!plane) {
			log("Background plane mesh not found.");
			return;
		}

		const isLit = !(plane.material instanceof THREE.MeshBasicMaterial);
		const nextLit = (args.length > 0 && (args[0] === true || args[0] === false)) ? args[0] : !isLit;

		const color = plane.material.color.clone();
		let newMat;

		if (nextLit) {
			newMat = new THREE.MeshStandardMaterial({
				color: color,
				roughness: 1,
				metalness: 0,
				envMapIntensity: 0
			});
		} else {
			newMat = new THREE.MeshBasicMaterial({
				color: color
			});
		}

		newMat.userData.isReplacement = true;
		plane.material = newMat;

		log(`Background lighting set to ${nextLit ? 'ON' : 'OFF'} (${nextLit ? 'MeshStandard' : 'MeshBasic'}).`);
		manager.requestRender();
	},

	tonemapping: async (...args) => {
		const manager = await getThree();
		if (!manager || !manager.renderer) return;

		const types = {
			none: THREE.NoToneMapping,
			linear: THREE.LinearToneMapping,
			reinhard: THREE.ReinhardToneMapping,
			cineon: THREE.CineonToneMapping,
			aces: THREE.ACESFilmicToneMapping
		};

		if (args.length > 0) {
			const val = String(args[0]).toLowerCase();
			if (types[val] !== undefined) {
				manager.renderer.toneMapping = types[val];
			} else if (args[0] === false || args[0] === 'false') {
				manager.renderer.toneMapping = THREE.NoToneMapping;
			}
		} else {
			// Toggle between None and ACES
			manager.renderer.toneMapping = (manager.renderer.toneMapping === THREE.NoToneMapping) 
				? THREE.ACESFilmicToneMapping 
				: THREE.NoToneMapping;
		}
		
		const current = Object.keys(types).find(k => types[k] === manager.renderer.toneMapping) || manager.renderer.toneMapping;
		log(`Tone mapping: ${current} (${manager.renderer.toneMapping})`);
		manager.requestRender();
	},

	exposure: async (...args) => {
		const manager = await getThree();
		if (!manager || !manager.renderer) return;

		if (args.length > 0 && typeof args[0] === 'number') {
			manager.renderer.toneMappingExposure = args[0];
		}
		log(`Exposure: ${manager.renderer.toneMappingExposure.toFixed(2)}`);
		manager.requestRender();
	},

	snapshot: async () => {
		const manager = await getThree();
		if (!manager || !manager.renderer || !manager.canvas) {
			log("ThreeManager or Renderer not available.");
			return;
		}

		try {
			// FORCE RENDER to ensure the drawing buffer is fresh for capture
			// (Otherwise the canvas might be blank or old depending on preserveDrawingBuffer setting)
			manager.renderer.render(manager.scene, manager.camera);
			
			const dataUrl = manager.canvas.toDataURL('image/png');
			
			const newWindow = window.open();
			if (newWindow) {
				newWindow.document.write(`<img src="${dataUrl}" alt="3D Snapshot" style="max-width:100%; height:auto;" />`);
				newWindow.document.title = "3D Scene Snapshot";
				log("Snapshot opened in new tab.");
			} else {
				log("Failed to open new tab. Check your popup blocker.");
			}
		} catch (e) {
			log(`Snapshot error: ${String(e)}`);
		}
	},

	wireframe: async (...args) => {
		const manager = await getThree();
		if (!manager) {
			log("ThreeManager not available.");
			return;
		}

		let target = (args.length > 0) ? args[0] : null;
		
		manager.scene.traverse(node => {
			if (node.isMesh && node.material) {
				const materials = Array.isArray(node.material) ? node.material : [node.material];
				materials.forEach(mat => {
					if (target === true || target === false) {
						mat.wireframe = target;
					} else {
						mat.wireframe = !mat.wireframe;
					}
				});
			}
		});

		log(`Wireframe mode toggled/set.`);
		manager.requestRender();
	},

	list: async () => {
		const manager = await getThree();
		if (!manager) {
			log("ThreeManager not available.");
			return;
		}

		if (manager.registeredElements.size === 0) {
			log("No registered elements found.");
			return;
		}

		log(`Registered Elements (${manager.registeredElements.size}):`);
		const vPos = new THREE.Vector3();
		manager.registeredElements.forEach((data, id) => {
			vPos.setFromMatrixPosition(data.group.matrixWorld);
			const name = data.options?.name || data.type || 'unknown';
			const pos = `pos:(${vPos.x.toFixed(0)}, ${vPos.y.toFixed(0)}, ${vPos.z.toFixed(0)})`;
			const scale = `scale:(${data.group.scale.x.toFixed(1)}, ${data.group.scale.y.toFixed(1)})`;
			log(`- [${id.substring(0, 8)}] ${name} | ${pos} | ${scale}`);
		});
	},

	theme: (...args) => {
		if (args.length === 0 || args[0] === 'list') {
			log("Available Themes:");
			themes.value.forEach((t, i) => {
				log(`${i}: ${t.name}`);
			});
			return;
		}

		const arg = args[0];
		
		// By index
		if (typeof arg === 'number') {
			const theme = themes.value[arg];
			if (theme) {
				setTheme(theme.name);
				log(`Switching to theme: ${theme.name}`);
			} else {
				log(`Invalid theme index: ${arg}`);
			}
			return;
		}

		// By name
		setTheme(arg);
		log(`Attempting to switch to theme: ${arg}`);
	},

	tier: async (...args) => {

		const arg = args.length ? String(args[0]).toLowerCase() : null;

		// show
		if (!arg) {
			log(`Render tier: ${renderTier.value || 'undecided'}${renderTierForced.value ? ' (forced)' : ''}`);
			log(`Reason: ${renderTierReason.value || '-'}`);
			log(`GPU: ${hardwareInfo.value.gpu || 'unknown'}  hardware check: ${hardwareInfo.value.ok ? 'ok' : hardwareInfo.value.reason}`);
			log(`Thresholds: parallax <= ${TIER_THRESHOLDS.parallaxMaxMs} ms, flat <= ${TIER_THRESHOLDS.flatMaxMs} ms, else 2d`);
			log('Usage: tier parallax | flat | 2d   (force for this session)');
			log('       tier rebench                (forget this device\'s result and reload)');
			return;
		}

		// forget the cached result and test again
		if (arg === 'rebench' || arg === 'auto') {
			clearCachedTier();
			log('Cleared the cached tier. Reloading to re-test...');
			setTimeout(() => {
				const url = new URL(window.location.href);
				url.searchParams.delete('tier');
				window.location.href = url.toString();
			}, 600);
			return;
		}

		if (!['parallax', 'flat', '2d'].includes(arg)) {
			log('tier expects parallax, flat, 2d, or rebench.');
			return;
		}

		setRenderTier(arg, 'forced from the debug console', true);
		const manager = await getThree();
		if (manager && arg !== '2d')
			manager.setParallax(arg === 'parallax');

		log(`Render tier forced to ${arg} for this session.`);
		if (arg !== '2d' && !manager)
			log('3D is currently off; use 3don true (or reload with ?tier=' + arg + ') to bring it back.');
	},

	render: async (...args) => {

		const manager = await getThree();
		if (!manager) {
			log('ThreeManager not available (2D theme).');
			return;
		}

		if (args.length && (args[0] === true || args[0] === false)) {
			manager.setParallax(args[0]);
			log(`Parallax ${args[0] ? 'ON' : 'OFF'} (flat mode when off).`);
			return;
		}

		const s = manager.stats;
		const fps = manager._liveTimes.filter((t) => performance.now() - t < 1000).length;
		log(`Mode: ${manager.opts.parallax ? 'parallax' : 'flat'}  dpr ${manager.dpr}  page ${manager.docW}x${manager.docH}`);
		log(`Live: ${s.liveRenders} renders, ${fps} in the last second, cpu avg ${s.avgLiveMs.toFixed(1)} ms (max ${s.maxLiveMs.toFixed(1)})`);
		log(`Tiles: ${s.tileRenders} renders, avg ${s.avgTileMs.toFixed(1)} ms (max ${s.maxTileMs.toFixed(1)})`);
		log(`Underlay ${s.underlayMs.toFixed(1)} ms, outrun frames ${s.outrunFrames}, reflows ${s.reflows}`);
		log(`Benchmark: ${manager.benchmarkMs === null ? 'not run this load' : manager.benchmarkMs.toFixed(1) + ' ms'}  watchdog median ${manager.watchdogMedianMs.toFixed(1)} ms`);
		log('Usage: render true|false  (parallax on/off)');
	},

	city: async (...args) => {
		const manager = await getThree();
		const theme = manager && manager.currentTheme;
		if (!theme || theme.constructor.name !== 'CityTheme' || typeof theme.setOption !== 'function') {
			log('The city command only works while the City Theme is active.');
			return;
		}

		const usage = () => {
			log('Usage: city                      (status)');
			log('       city tilt [true|false]    (tilt-shift, toggles with no value)');
			log('       city mood night|dusk|day');
			log('       city traffic <0.3-4>      (cars per 1000px of road)');
			log('       city roofs <0-1>          (roof colour saturation)');
			log('       city rooftones true|false   city roofuv true|false');
			log('       city pause [true|false]   city lanes [true|false]');
		};

		if (!args.length) {
			log(typeof theme.describe === 'function' ? theme.describe() : 'City theme active.');
			usage();
			return;
		}

		const sub = String(args[0]).toLowerCase();
		const val = args[1];
		const s = theme.settings;
		const toggle = (key, label) => {
			const v = (val === true || val === false) ? val : !s[key];
			theme.setOption(key, v);
			log(`${label} ${v ? 'ON' : 'OFF'}.`);
		};
		const num = (key, label, lo, hi) => {
			if (typeof val !== 'number' || !isFinite(val)) {
				log(`${label} is ${s[key]}. Give a number between ${lo} and ${hi}.`);
				return;
			}
			const v = Math.min(hi, Math.max(lo, val));
			theme.setOption(key, v);
			log(`${label} set to ${v}.`);
		};

		switch (sub) {
			case 'tilt': toggle('tilt', 'Tilt-shift'); break;
			case 'pause': toggle('paused', 'Traffic pause'); break;
			case 'lanes': toggle('lanes', 'Lane overlay'); break;
			case 'rooftones': toggle('roofTint', 'Roof tones'); break;
			case 'roofuv': toggle('roofUv', 'Roof UV variety'); break;
			case 'traffic': num('density', 'Traffic density', 0.3, 4); break;
			case 'roofs': num('roofSat', 'Roof colour', 0, 1); break;
			case 'mood':
				if (!['night', 'dusk', 'day'].includes(String(val))) { log(`Mood is ${s.mood}. Use night, dusk or day.`); break; }
				theme.setOption('mood', String(val));
				log(`Mood set to ${val}.`);
				break;
			default:
				log(`Unknown city option "${sub}".`);
				usage();
		}
	},

	cls: () => {
		clearLog();
	},

	clear: () => {
		clearLog();
	},

	status: () => {
		refresh();
		log(describeMobileStatus());
		log(describe3DStatus());
		log(`Side items: ${showSideItems.value ? 'ON' : 'OFF'}`);

		const keys = Object.keys(debugVars.value || {});
		log(`Debug vars: ${keys.length ? keys.join(', ') : '(none)'}`);
	},

	sideitems: (...args) => {
		if (args.length < 1) {
			showSideItems.value = !showSideItems.value;
			log(`Side items toggled ${showSideItems.value ? 'ON' : 'OFF'}.`);
			return;
		}

		const v = args[0];
		if (v !== true && v !== false) {
			log(`sideitems expects true/false. Example: sideitems true`);
			return;
		}

		showSideItems.value = v;
		log(`Side items set to ${v ? 'ON' : 'OFF'}.`);
	},

	commands: () => {
		const cmdKeys = Object.keys(commands.value);
		const varKeys = Object.keys(debugVars.value || {});
		log(`Available commands: ${cmdKeys.join(', ')}`);
		if (varKeys.length > 0) {
			log(`Available debug vars: ${varKeys.join(', ')}`);
		}
	},

} });

const runCommand = (rawLine) => {
	const fullLine = (rawLine || '').trim();
	if (!fullLine)
		return;

	// Add to history
	history.value.unshift(fullLine);
	historyIndex.value = -1;

	// Always log the entered command
	log(`> ${fullLine}`);

	const segments = fullLine.split(';').map(s => s.trim()).filter(Boolean);

	for (const line of segments) {

		// Command matching: tokenize on spaces
		const tokens = line.split(/\s+/).filter(Boolean);
		let head = (tokens[0] || '').toLowerCase();

		// 1) Match command functions
		const cmdMap = commands.value;
		if (head && cmdMap[head]) {
			const rawArgs = tokens.slice(1);
			const parsedArgs = rawArgs.map(parseToken);
			try {
				cmdMap[head].apply(null, parsedArgs);
			} catch (e) {
				log(`Command error: ${String(e)}`);
			}
			continue;
		}

		// 2) No command match -> try debug vars (split on first space rule)
		const vars = debugVars.value || {};

		// head is already lowercased for command lookup; for vars we resolve case-insensitively
		const realKey = findKeyInsensitive(vars, tokens[0] || '');

		if (realKey){

			// Rejoin tail exactly as you described
			const tail = tokens.slice(1).join(' ').trim();

			// Parse tail as boolean/number/null if possible; otherwise keep string
			const parsed = tail === '' ? true : parseToken(tail);

			const before = vars[realKey].value;
			const result = setDebugVar(realKey, parsed);

			if (result.ok) {
				log(`Set debug var "${realKey}" = ${String(parsed)} (was ${String(result.before)}).`);
			} else {
				log(`Failed to set debug var "${realKey}".`);
			}

			continue;
		}

		log(`Unknown command/var: "${head}". Try: status`);
	}
};

const onKeyDown = (e) => {

	// Toggle console with backquote key (`)
	// Works regardless of shift (i.e. ~ key with shift still produces code 'Backquote')
	if (e.code === 'Backquote') {
		e.preventDefault();
		isOpen.value = !isOpen.value;
		if (isOpen.value) {
			log('Debug console opened. Type "status" for info.');
			focusInput();
		}
		return;
	}

	if (!isOpen.value)
		return;

	// Input history navigation while console is open
	if (e.key === 'ArrowUp') {
		// only if focus is in the input
		if (document.activeElement !== inputEl.value)
			return;

		e.preventDefault();

		if (history.value.length === 0)
			return;

		const nextIndex = Math.min(historyIndex.value + 1, history.value.length - 1);
		historyIndex.value = nextIndex;
		inputValue.value = history.value[nextIndex] || '';
		return;
	}

	if (e.key === 'ArrowDown') {
		if (document.activeElement !== inputEl.value)
			return;

		e.preventDefault();

		if (history.value.length === 0)
			return;

		const nextIndex = historyIndex.value - 1;
		historyIndex.value = nextIndex;

		if (nextIndex < 0) {
			inputValue.value = '';
		} else {
			inputValue.value = history.value[nextIndex] || '';
		}

		return;
	}
};

const onSubmit = () => {
	const line = inputValue.value;
	inputValue.value = '';
	runCommand(line);
};

onMounted(() => {
	window.addEventListener('keydown', onKeyDown);
});

onUnmounted(() => {
	window.removeEventListener('keydown', onKeyDown);
});

</script>
<template>

	<div class="debug-console" :class="{ 'is-open': isOpen }">
		<div class="console-inner">

			<div ref="logWrapEl" class="log">
				<div v-for="entry in logEntries" :key="entry.id" class="log-row">
					{{ entry.text }}
				</div>
			</div>

			<form class="cmd" @submit.prevent="onSubmit">
				<span class="prompt">&gt;</span>
				<input
					ref="inputEl"
					v-model="inputValue"
					class="cmd-input"
					type="text"
					autocomplete="off"
					autocapitalize="off"
					spellcheck="false"
					placeholder="type a command... (try: status)"
				/>
			</form>

		</div>
	</div>

</template>
<style scoped lang="scss">

	.debug-console {

		position: fixed;
		left: 0;
		right: 0;
		top: 0;
		z-index: 9999;

		transform: translateY(-110%);
		transition: transform 220ms ease;

		pointer-events: none;

		&.is-open {
			transform: translateY(0%);
			pointer-events: auto;
		}

		.console-inner {

			margin: 0;
			padding: 10px 12px;

			background: rgba(0, 0, 0, 0.65);
			backdrop-filter: blur(6px);

			border-bottom: 1px solid rgba(255, 255, 255, 0.15);

			font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
			color: rgba(255, 255, 255, 0.92);

			max-height: min(52vh, 520px);
			display: flex;
			flex-direction: column;
			gap: 8px;
		}

		.log {

			flex: 1;
			min-height: 120px;

			overflow-y: auto;
			overflow-x: hidden;

			padding: 6px 6px;

			background: rgba(0, 0, 0, 0.25);
			border: 1px solid rgba(255, 255, 255, 0.08);
			border-radius: 8px;

			.log-row {
				font-size: 12px;
				line-height: 1.35;
				white-space: pre-wrap;
				word-break: break-word;
				padding: 2px 0;
			}

			scrollbar-width: auto;
			scrollbar-color: #FFFFFF rgba(0, 0, 0, 0.25);

			/* Chrome, Edge, and Safari */
			&::-webkit-scrollbar {
				width: 16px;
			}

			&::-webkit-scrollbar-track {
			background: var(--color-primary);
			}

			&::-webkit-scrollbar-thumb {
				background-color: var(--color-primary);
				border-radius: 10px;
				border: 3px solid var(--color-primary);
			}
				}

		.cmd {

			display: flex;
			align-items: center;
			gap: 8px;

			padding: 8px 10px;

			background: rgba(0, 0, 0, 0.30);
			border: 1px solid rgba(255, 255, 255, 0.10);
			border-radius: 8px;

			.prompt {
				opacity: 0.85;
				font-size: 13px;
			}

			.cmd-input {

				flex: 1;
				min-width: 0;

				background: transparent;
				border: none;
				outline: none;

				color: rgba(255, 255, 255, 0.95);
				font-size: 13px;

				&::placeholder {
					color: rgba(255, 255, 255, 0.45);
				}
			}
		}
	}
</style>
