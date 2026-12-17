<script setup>

// vue
import { computed, ref, toRefs, watch } from 'vue';

// components
import ContainerCustom3D from '../ContainerCustom3D.vue';

// three
import * as THREE from 'three';

// composables
import { use3DLettering } from '@/composables/use3DLettering'; // Adjust path as needed
import { useDeviceContext } from '@/composables/useDeviceContext';
import { useTheming } from '@/composables/useTheming';
import { useThree } from '@/composables/useThree';

// define props
const props = defineProps({

	// The text to display in 3D. Default is "HELLO" for testing, but can be set to anything.
	text: {
		type: String,
		default: 'HELLO',
	},

	// optional scaler
	scale: {
		type: Number,
		default: 1.0,
	},

	// adjustable x-offset
	xOffset: {
		type: Number,
		default: 0.0,
	},

	// height max
	heightMax: {
		type: Number,
		default: -30,
	},

	// height min
	heightMin: {
		type: Number,
		default: -90,
	},

	// fallback image url
	fallbackImage: {
		type: String,
		default: '',
	},

	// fallback scale (background-size)
	fallbackScale: {
		type: String,
		default: 'contain',
	},


});

const { text } = toRefs(props);
const { loadAndMeasureLetters, assembleTextGroup } = use3DLettering();
const { has3DCapability } = useDeviceContext();
const { use3DTitles } = useTheming();
const { getThree } = useThree();

// some themes (City) want plain DOM text instead of the 3D letters; the letters stay built
// (theme switches don't rebuild custom boxes) and are just hidden
const domTitle = computed(() => has3DCapability.value && !use3DTitles.value);

// References
const el = ref(null);
let textGroup = null;
let glassMaterial = null;
let buildId = 0; // Track build versions to prevent race conditions

const fallbackStyle = computed(() => {
	// Show fallback if 3D is disabled OR if it's not ready yet
	const isReady = el.value?.is3DReady || false;
	if (!props.fallbackImage || (has3DCapability.value && isReady)) return {};

	let url = props.fallbackImage;
	if (url && !url.startsWith('/') && !url.startsWith('http')) {
		url = '/' + url;
	}

	return {
		backgroundImage: `url("${url}")`,
		backgroundSize: props.fallbackScale,
		backgroundPosition: 'center',
		backgroundRepeat: 'no-repeat',
	};
});


// --- DRY Helper for Transforms ---
// Applies the scale and position logic based on container width.
// Used in both build (initial) and update (resize).
function applyTransform(object3d, containerWidth) {

	if (!object3d)
		return;

	// Scale logic from original GmillerText.vue
	const baseScale = 200 * props.scale;
	const refWidth = 800;
	const scale = baseScale * (containerWidth / refWidth);

	object3d.scale.set(scale, scale, scale);

	// Position logic
	// Original: model.position.set(0, 30, (1 - scale/200) * -90);
	const zPos = props.heightMax + (1 - scale / baseScale) * (props.heightMin - props.heightMax);
	object3d.position.set(props.xOffset * (containerWidth / refWidth) , -10, zPos);
}


async function build(defaultBuild, customRoot, threeManager, rebuildCustom, setReady) {

	if (!rebuildCustom)
		return;

	// Increment build ID to invalidate any previous pending builds
	const myId = ++buildId;

	// 1. Create Material (Reused from GmillerText)
	glassMaterial = new THREE.MeshPhysicalMaterial({
		color: 0x99AAFF,
		transmission: 1.0,
		transparent: true,
		opacity: 1.0,
		ior: 1.45,
		thickness: 0.6,
		roughness: 0.05,
		metalness: 0.0,
		clearcoat: 1.0,
		clearcoatRoughness: 0.02,
		envMapIntensity: 2.5,
		attenuationDistance: 0.8,
		side: THREE.DoubleSide,
		depthWrite: true
	});

	// 2. Load & Cache Letters
	const letterData = await loadAndMeasureLetters(threeManager, text.value);

	// If a new build started while we were loading, or if the component was unmounted, abort
	if (myId !== buildId || !customRoot.group.parent)
		return;

	// 3. Assemble Group (with the theme's title material, if it has one; see
	// ThreeManager.setTitleMaterial)
	textGroup = assembleTextGroup(text.value, letterData, threeManager.titleMaterial || glassMaterial);
	textGroup.traverse((child) => {
		if (child.isMesh) {
			child.userData.titleText = true;
			child.userData.baseMaterial = glassMaterial;
		}
	});

	// 4. Set Initial Rotation (From GmillerText: 90 deg on X)
	textGroup.rotation.x = 90 * (Math.PI / 180);

	// 5. Initial Transform (avoids FOUC or jumping)
	if (el.value?.$el) {

		const rect = el.value.$el.getBoundingClientRect();
		applyTransform(textGroup, rect.width);
	} else {

		// Fallback if DOM isn't ready, use default ref width
		applyTransform(textGroup, 800);
	}

	// 6. Add to Scene (hidden while the theme wants DOM titles)
	textGroup.visible = !domTitle.value;
	const center = customRoot.empties.center;
	center.add(textGroup);

	// Register shadows for all children
	textGroup.traverse((child) => {
		if (child.isMesh) {
			threeManager.setShadows(child, true);
		}
	});

	if (setReady) setReady(true);
	threeManager.requestRender();
}


function update(defaultUpdate, customRoot, threeManager) {

	if (!el.value || !textGroup)
		return;

	const rect = el.value.$el.getBoundingClientRect();
	applyTransform(textGroup, rect.width);
}


function destroy(customRoot, threeManager) {

	// Cancel any pending builds
	buildId++;

	const center = customRoot.empties.center;

	if (textGroup) {
		center.remove(textGroup);

		// Cleanup geometry memory if strictly necessary,
		// though we are caching the raw assets in the composable.
		// We mostly need to clear the specific group structure here.
		textGroup.traverse((child) => {
			if (child.isMesh) {
				// Don't dispose geometry if we want to keep the cache valid!
				// Just un parent.
			}
		});
	}

	if (glassMaterial) {
		glassMaterial.dispose();
		glassMaterial = null;
	}

	textGroup = null;
	threeManager.requestRender();
}


watch(domTitle, (dom) => {
	if (!textGroup) return;
	textGroup.visible = !dom;
	getThree().then((mgr) => mgr?.requestRender(true));
});


function tick(root, LockManager, time) {
	// Optional: Add floating animation or similar here
}

</script>
<template>

	<ContainerCustom3D
		ref="el"
		class="dynamic-text-container"
		:buildFn="build"
		:updateFn="update"
		:clean="destroy"
		:tickFn="tick"
	>
		<!-- dedicated fallback image layer that won't affect container measurements -->
		<div
			v-if="!domTitle && (!has3DCapability || !el?.is3DReady) && fallbackImage"
			class="fallback-image-layer"
			:style="fallbackStyle"
		></div>

		<!-- plain text title, for themes that turn the 3D letters off -->
		<h1
			v-if="domTitle"
			class="dom-title"
			:style="{ '--title-scale': scale, '--title-x': `${xOffset / 8}%` }"
		>{{ text }}</h1>

		<slot />
	</ContainerCustom3D>

</template>
<style lang="scss" scoped>

	.dynamic-text-container {

		height: 150px;
		position: relative;

		.dom-title {
			position: absolute;
			inset: 0;
			margin: 0;
			display: flex;
			align-items: center;
			justify-content: center;
			transform: translateX(var(--title-x, 0));
			pointer-events: none;
			z-index: 0;

			font-family: "Alumni Sans", sans-serif;
			font-weight: 700;
			font-size: min(calc(170px * var(--title-scale, 0.7)), 15vw);
			line-height: 1;
			letter-spacing: 0.06em;
			text-transform: uppercase;
			white-space: nowrap;
			color: var(--dom-title-color, var(--color-primary));
			text-shadow: var(--dom-title-shadow, none);
		}

		.fallback-image-layer {
			position: absolute;
			inset: 0;
			pointer-events: none;
			transform: translateY(30%);
			z-index: 0;
		}

	}// .dynamic-text-container

</style>
