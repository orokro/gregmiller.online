<!--
	AssetBrowser.vue
	----------------

	Admin component for browsing and selecting assets

	Uses VueFinder to provide a full-featured file browser interface, with a custom context menu item for moving files to a new location.

	Safe to mount more than once:
	- each copy gets its own VueFinder id (VueFinder keeps a global registry by id,
	  so two finders with the same id overwrite each other and unmounting one breaks the other)
	- each copy browses its own folder, like two Explorer windows
	- when one copy changes files (upload, delete, rename, move, ...) the others reload
-->
<script setup>

// imports
import { RemoteDriver, contextMenuItems } from 'vuefinder';
import { ref, watch, onMounted, onBeforeUnmount, useId } from 'vue';

// components
import PanelTitleBar from './PanelTitleBar.vue';
import AssetDestinationPickerModal from './AssetDestinationPickerModal.vue';

// shared admin state
import { useAdminStore } from '~/composables/useAdminStore';

const assets = useAdminStore().assets;

// unique id for this browser's VueFinder instance
const finderId = `gm_asset_manager_${useId()}`;

// folder this browser is showing (starts where the user last was)
const currentPath = ref(assets.getLastPath());

// folder the finder opens in when it (re)mounts
const startPath = ref(currentPath.value);

// bumping this remounts the finder (used to reload after another browser changed files)
const finderKey = ref(0);

// custom move modal implementation vars
const moveModalOpen = ref(false);
const moveStartPath = ref('local://');
const itemsToMove = ref([]);
const rootRef = ref(null);
let vfInstance = null;

// provide emits
const emit = defineEmits([ 'pick' ]);

// build our VueFinder remote driver
const driver = new RemoteDriver({
	baseURL: '/api/admin/vuefinder',
	url: {
		list: '/',
		upload: '/upload',
		delete: '/delete',
		rename: '/rename',
		createFolder: '/create-folder',
		preview: '/preview',
		download: '/download',
		move: '/move',
		copy: '/copy',
		search: '/search',
	},
});

// tell the other asset browsers whenever this one changes files
for (const method of [ 'delete', 'rename', 'copy', 'move', 'archive', 'unarchive', 'createFile', 'createFolder', 'save' ]) {

	if (typeof driver[method] !== 'function')
		continue;

	const original = driver[method].bind(driver);
	driver[method] = async (...args) => {
		const result = await original(...args);
		assets.notifyChanged(finderId);
		return result;
	};
}

// define a custom context menu item for "Move to…"
const myContextMenuItems = [
	...contextMenuItems,
	{
		id: 'move_to',
		title: () => 'Move to…',
		action: (vf, selection) => {
			vfInstance = vf;
			itemsToMove.value = selection;
			moveStartPath.value = vf.fs.path.get().path;
			moveModalOpen.value = true;
		},
		show: (vf, { items }) => {
			return items.length > 0;
		},
		order: 100,
	}
];


/**
 * Track the folder this browser is in
 *
 * @param {string} path - vuefinder path
 */
function onPathChange(path) {
	if (!path)
		return;
	currentPath.value = path;
	assets.setLastPath(path);
}


/**
 * Reload this browser (stays in the same folder)
 */
function refreshAssets() {
	startPath.value = currentPath.value;
	finderKey.value++;
}


// another browser changed files -> reload this one
watch(assets.revision, () => {
	if (assets.lastChangedBy.value !== finderId)
		refreshAssets();
});


/**
 * Handle when the move modal picks a destination
 *
 * @param {string} destination - destination path
 */
async function onMovePicked(destination) {

	if (!itemsToMove.value.length)
		return;

	try {
		await $fetch('/api/admin/vuefinder/move', {
			method: 'POST',
			body: {
				path: vfInstance?.fs?.path?.get()?.path || currentPath.value || 'local://',
				sources: itemsToMove.value.map(i => i.path),
				destination: destination,
			}
		});

		moveModalOpen.value = false;
		itemsToMove.value = [];

		// reload every asset browser, this one included
		assets.notifyChanged();

	} catch (err) {
		console.error('Failed to move files:', err);
		alert('Failed to move files: ' + (err.data?.statusMessage || err.message));
	}
}


/**
 * Handle dragstart events within the asset browser
 *
 * @param {DragEvent} e - drag event
 */
function handleDragStart(e) {

	let target = e.target;
	let path = null;

	// Check if target has data-key (VueFinder items usually do)
	if (target.dataset?.key) {

		path = target.dataset.key;

	} else if (target.closest) {

		// Try to find ancestor with data-key
		const item = target.closest('[data-key]');
		if (item) {
			path = item.dataset.key;
		}
	}

	if (path) {
		if (path.startsWith('local://')) {
			const relPath = path.replace(/^local:\/\//, '');
			const finalUrl = 'storage/' + relPath;

			e.dataTransfer.setData('text/plain', finalUrl);
			e.dataTransfer.setData('application/x-gm-asset', finalUrl);
			e.dataTransfer.effectAllowed = 'copy';
			e.stopPropagation();
			return;
		}
	}
}

// setup dragstart listener
onMounted(() => {
	if (rootRef.value) {
		rootRef.value.addEventListener('dragstart', handleDragStart, true);
	}
});


// cleanup listener
onBeforeUnmount(() => {
	if (rootRef.value) {
		rootRef.value.removeEventListener('dragstart', handleDragStart, true);
	}
});


// provide refreshAssets method to parent components
defineExpose({
	refreshAssets,
});

</script>
<template>

	<div class="asset-manager" ref="rootRef">

		<PanelTitleBar>Asset Browser</PanelTitleBar>

		<!-- use our vue-finder library to provide a full-featured file browser interface -->
		<vue-finder
			:key="finderKey"
			:id="finderId"
			:driver="driver"
			:context-menu-items="myContextMenuItems"
			@path-change="onPathChange"
			@upload-complete="assets.notifyChanged(finderId)"
			@delete-complete="assets.notifyChanged(finderId)"
			:config="{
				initialPath: startPath,
				persist: false,
				showMenuBar: false,
				maxFileSize: '100mb',
			}"
			:features="{
				preview: true,
				rename: true,
				upload: true,
				delete: true,
				newfolder: true,
				download: true,
				move: true,
				copy: true,
				paste: true,
				search: true,
				fullscreen: true,

				archive: false,
				unarchive: false,
				language: false,
				history: false,
				theme: false,
				pinned: false,
				statusbar: false,
			}"
		/>

		<!-- modal for picking a destination when moving files -->
		<AssetDestinationPickerModal
			:show="moveModalOpen"
			:driver="driver"
			:startPath="moveStartPath"
			title="Move to…"
			@close="moveModalOpen = false"
			@picked="onMovePicked"
		/>
	</div>

</template>
<style scoped lang="scss">

	// main outer-wrapper
	.asset-manager{

		// box model and sizing
		height: 100%;
		min-height: 0;
		padding-left: 3px;

		// layout
		display: flex;
		flex-direction: column;

		// Make VueFinder fill the remaining space
		:deep(#gm_asset_manager) {
			flex: 1;
			min-height: 0;
			height: 100% !important; // Force it to respect flex container

			.vf-main {
				height: 100%; // Ensure internal container fills
			}// .vf-main

		}// :deep(#gm_asset_manager)

	}// .asset-manager

	// prevent dragging of images from the asset browser (since we handle it with custom logic)
	// and the browsers default drag is to move the image file itself, which is not what we want
	:deep(.vf-item img),
	:deep(img){
		-webkit-user-drag: none;
		user-select: none;
	}// :deep(.vf-item img), :deep(img)

</style>
