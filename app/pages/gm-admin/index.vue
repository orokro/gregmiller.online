<!--
	index.vue
	---------

	Admin editor page.

	The whole screen is a vue-win-mgr WindowManager: posts list, post editor, post
	settings, carousel editor and asset browser are all windows you can dock, tab,
	split and duplicate. They share state through useAdminStore, so two copies of
	the same window show and edit the same thing.

	The arrangement is saved to localStorage and restored next time.
-->
<script setup>

// vue
import { ref, onMounted, onBeforeUnmount } from 'vue';

// vue-win-mgr
import { WindowManager } from 'vue-win-mgr';

// components
import AdminTopBar from '../../components/Admin/AdminTopBar.vue';
import AdminStatusBar from '../../components/Admin/AdminStatusBar.vue';

// window kinds, default layout & theme
import { ADMIN_WINDOWS, DEFAULT_ADMIN_LAYOUT, ADMIN_THEME } from '~/admin/adminWindows';

// shared admin state
import { useAdminStore } from '~/composables/useAdminStore';


// Page metadata
definePageMeta({
	layout: 'admin',
	middleware: [ 'admin' ],
});

// bump this if the window kinds change in a way that makes old saved layouts invalid
const LAYOUT_KEY = 'gm_admin_layout_v1';

const { posts } = useAdminStore();
const route = useRoute();

// the window manager component
const managerRef = ref(null);

// quick-open buttons for the top bar
const quickWindows = ADMIN_WINDOWS.map(({ slug, title, icon }) => ({ slug, title, icon }));


/**
 * Get the window manager's context (or null before it's mounted)
 */
function ctx() {
	return managerRef.value?.getContext?.() ?? null;
}


/**
 * Save the current window arrangement
 */
function saveLayout() {

	const c = ctx();
	if (!c)
		return;

	try {
		localStorage.setItem(LAYOUT_KEY, JSON.stringify(c.getLayoutDetails()));
	} catch (e) {
		// not fatal - we just won't remember the layout
	}
}


/**
 * Restore the saved window arrangement, if there is one
 */
function restoreLayout() {

	const c = ctx();
	if (!c)
		return;

	let saved = null;
	try {
		saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null');
	} catch { }

	if (!Array.isArray(saved) || !saved.length)
		return;

	try {
		c.loadLayout(saved);
	} catch (e) {
		// a saved layout that no longer loads: forget it and use the default
		console.warn('Admin: saved layout failed to load, using the default', e);
		localStorage.removeItem(LAYOUT_KEY);
		c.resetLayout();
	}
}


/**
 * Reset to the default arrangement (and forget the saved one)
 */
function resetLayout() {

	try {
		localStorage.removeItem(LAYOUT_KEY);
	} catch { }
	ctx()?.resetLayout();
}


/**
 * Top bar quick-open: show a window of that kind, or open one if there isn't one
 * (shift+click always opens another copy, next to the focused window)
 *
 * @param {string} slug - window kind
 * @param {boolean} another - open a new copy even if one exists
 */
function openWindow(slug, another = false) {

	const c = ctx();
	if (!c)
		return;

	if (!another && c.revealWindow(slug))
		return;

	// prefer the frame of the window the user last focused, then the biggest frame
	const frames = c.getFrames();
	const focusedFrame = c.getFocusedWindow()?.frame;
	const byArea = [ ...frames ].sort((a, b) => (b.width * b.height) - (a.width * a.height));
	const candidates = [ frames.find(f => f.id == focusedFrame), ...byArea ].filter(Boolean);

	for (const frame of candidates) {
		if (c.openWindowIn(frame.id, slug))
			return;
	}
}


// save the layout whenever the user lets go of something (drags, resizes, splits)
// and when leaving - debounced so a burst of clicks is one write
let saveTimer = null;
function queueSave() {
	if (saveTimer)
		clearTimeout(saveTimer);
	saveTimer = setTimeout(saveLayout, 400);
}


onMounted(async () => {

	restoreLayout();

	window.addEventListener('pointerup', queueSave, true);
	window.addEventListener('beforeunload', saveLayout);

	// load the post list (and auto-select ?slug=...)
	await posts.refreshPosts();

	const slug = route.query.slug;
	if (slug)
		await posts.selectBySlug(String(slug));
});


onBeforeUnmount(() => {

	saveLayout();
	if (saveTimer)
		clearTimeout(saveTimer);

	window.removeEventListener('pointerup', queueSave, true);
	window.removeEventListener('beforeunload', saveLayout);
});

</script>
<template>

	<div class="admin-desk">

		<WindowManager
			ref="managerRef"
			:availableWindows="ADMIN_WINDOWS"
			:defaultLayout="DEFAULT_ADMIN_LAYOUT"
			:showTopBar="true"
			:topBarHeight="32"
			:showStatusBar="true"
			:splitMergeHandles="true"
			:keepEmptyFrames="true"
			:showMergeButtons="true"
			:showNewTabButton="true"
			:mwiTaskBar="true"
			:mwiStartMenu="true"
			splitFillMode="clone"
			:theme="ADMIN_THEME"
		>
			<template #topBar>
				<AdminTopBar
					:windows="quickWindows"
					@open-window="openWindow"
					@reset-layout="resetLayout"
				/>
			</template>

			<template #statusBar>
				<AdminStatusBar />
			</template>
		</WindowManager>

	</div>

</template>
<style lang="scss" scoped>

// the window manager fills the screen
.admin-desk {
	position: absolute;
	inset: 0;
}

</style>
