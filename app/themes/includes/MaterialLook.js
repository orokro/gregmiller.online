/*
	MaterialLook.js
	---------------

	Shared helper for themes that need to calm down glTF models' materials: realistic
	roughness, a colour multiplier (darker / tinted), a saturation pull (texture included),
	less studio-HDR reflection, and blended alpha turned into alpha-tested cutouts.

	Rules are [name pattern, { roughness, tint, saturation }]:
	  roughness:  minimum roughness (several models shipped glossy)
	  tint:       number (brightness) or [r, g, b] multiplier on the base colour
	  saturation: 1 = unchanged, 0 = grey (done in the shader, so textures follow)

	The colour / roughness changes are made once on the source material and carried along
	when a theme clones it. The saturation shader is not (three.js doesn't copy
	onBeforeCompile), but the value is kept in material.userData, which clones do copy:
	call applyLookShaders() on cloned objects to hook it back up.
*/

import * as THREE from 'three';

const tuned = new WeakSet();


/**
 * Tunes every material under root by the first matching rule.
 *
 * @param {THREE.Object3D} root
 * @param {Array} rules - [[RegExp, { roughness, tint, saturation }], ...]
 * @param {Object} [opts]
 * @param {number} [opts.envMapIntensity] - studio env reflection for these materials
 * @param {boolean} [opts.cutouts=true] - blended textures -> alpha-tested cutouts
 */
export function tuneLook(root, rules, opts = {}) {

	const cutouts = opts.cutouts !== false;

	root?.traverse?.((o) => {
		if (!o.isMesh) return;
		for (const m of Array.isArray(o.material) ? o.material : [o.material]) {

			if (!m || tuned.has(m)) continue;
			tuned.add(m);

			const rule = rules.find(([re]) => re.test(m.name || ''));
			const look = rule ? rule[1] : {};

			if (look.roughness !== undefined && m.roughness !== undefined) {
				m.roughness = Math.max(m.roughness, look.roughness);
				m.metalness = 0;
			}
			if (look.tint !== undefined && m.color) {
				if (Array.isArray(look.tint)) m.color.multiply(new THREE.Color(...look.tint));
				else m.color.multiplyScalar(look.tint);
			}
			if (look.saturation !== undefined && look.saturation < 0.999) {
				m.userData.lookSat = look.saturation;
				hookSaturation(m);
			}
			if (opts.envMapIntensity !== undefined && m.envMapIntensity !== undefined)
				m.envMapIntensity = opts.envMapIntensity;
			if (cutouts && m.transparent && m.map) {
				m.transparent = false;
				m.alphaTest = 0.45;
				m.depthWrite = true;
			}
			m.needsUpdate = true;
		}
	});
}


/**
 * Re-attaches the saturation shader on cloned materials (see header).
 *
 * @param {THREE.Object3D} root
 */
export function applyLookShaders(root) {
	root?.traverse?.((o) => {
		if (!o.isMesh) return;
		for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
			// a clone has the value but not the hook (onBeforeCompile isn't an own property)
			if (m && m.userData.lookSat !== undefined && !Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile'))
				hookSaturation(m);
		}
	});
}


/**
 * Pulls a material's colour (texture included) towards grey.
 *
 * @param {THREE.Material} m - with userData.lookSat set
 */
function hookSaturation(m) {
	const k = Number(m.userData.lookSat).toFixed(3);
	m.onBeforeCompile = (shader) => {
		shader.fragmentShader = shader.fragmentShader.replace(
			'#include <map_fragment>',
			`#include <map_fragment>
			diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, ${k});`
		);
	};
	m.customProgramCacheKey = () => `look-sat-${k}`;
	m.needsUpdate = true;
}
