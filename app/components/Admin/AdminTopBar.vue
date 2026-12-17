<!--
	AdminTopBar.vue
	---------------

	The admin's top bar, drawn inside vue-win-mgr's top-bar slot.

	Brand on the left; quick "open a window" buttons; layout reset, view site and
	log out on the right.
-->
<script setup>

// vue
import { ref } from 'vue';

// props
const props = defineProps({

	// window kinds to offer as quick-open buttons: [{ slug, title, icon }]
	windows: {
		type: Array,
		default: () => [],
	},
});

// emits
const emit = defineEmits([ 'open-window', 'reset-layout' ]);

const err = ref('');


/**
 * Log out the current admin user
 */
async function logout() {

	err.value = '';

	try {
		await $fetch('/api/admin/logout', { method: 'POST', credentials: 'include' });
		await navigateTo('/gm-admin/login');
	} catch {
		err.value = 'Logout failed';
	}
}


/**
 * Reset the window layout, after checking
 */
function resetLayout() {
	if (window.confirm('Reset the window layout to the default?'))
		emit('reset-layout');
}

</script>
<template>

	<div class="adm-topbar">

		<NuxtLink to="/gm-admin" class="brand">
			<span class="mark">GM</span> Admin
		</NuxtLink>

		<div class="sep"></div>

		<!-- quick-open: shows that window (opens one if there isn't one); shift+click always opens another -->
		<button
			v-for="w in windows"
			:key="w.slug"
			class="tb-btn"
			type="button"
			:title="`Show the ${w.title} window (Shift+click opens another one)`"
			@click="emit('open-window', w.slug, $event.shiftKey)"
		>
			<img :src="w.icon" alt="" />
			<span>{{ w.title }}</span>
		</button>

		<div class="adm-gap"></div>

		<span v-if="err" class="err">{{ err }}</span>

		<button class="tb-btn" type="button" title="Reset the window layout" @click="resetLayout">
			Reset Layout
		</button>

		<a class="tb-btn" href="/" target="_blank" title="Open the site in a new tab">
			View Site ↗
		</a>

		<button class="tb-btn" type="button" @click="logout">
			Log Out
		</button>

	</div>

</template>
<style lang="scss" scoped>

.adm-topbar {

	position: absolute;
	inset: 0;
	padding: 0 6px 0 10px;

	display: flex;
	align-items: center;
	gap: 2px;

	color: var(--adm-text);
	font: var(--adm-font);

	.brand {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-right: 4px;

		color: var(--adm-text);
		font-weight: 600;
		font-size: 13px;
		text-decoration: none;

		.mark {
			padding: 0 5px;
			border-radius: 3px;
			background: var(--adm-accent);
			color: #fff;
			font-size: 11px;
			font-weight: 700;
			letter-spacing: 0.5px;
		}
	}

	.sep {
		width: 1px;
		height: 16px;
		margin: 0 6px;
		background: var(--adm-line);
	}

	.tb-btn {
		height: 24px;
		padding: 0 8px;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: #b4b4c0;
		font: var(--adm-font);
		text-decoration: none;
		cursor: pointer;

		display: flex;
		align-items: center;
		gap: 5px;

		img {
			width: 16px;
			height: 16px;
		}

		&:hover {
			background: var(--adm-surface);
			color: var(--adm-text);
		}
	}

	.err {
		color: var(--adm-danger);
		margin-right: 6px;
	}
}

</style>
