<!--
	AdminSidebar.vue
	----------------

	Admin sidebar component for the admin layout
-->
<script setup>

// vue
import { computed, onBeforeUnmount } from 'vue';

// components
import PanelTitleBar from './PanelTitleBar.vue';

// shared admin state (so multiple post lists stay in sync)
import { useAdminStore } from '~/composables/useAdminStore';

const { list: posts, search, selectedId, refreshPosts, selectPost, createDraft } = useAdminStore().posts;


// vars
let refreshPostsTimer = null;


// filter the shared post list by the shared search query
const filteredPosts = computed(() => {

	const q = (search.value || '').trim().toLowerCase();

	if (!q)
		return posts.value;

	return posts.value.filter(p => {
		return String(p.title || '').toLowerCase().includes(q) || String(p.slug || '').toLowerCase().includes(q);
	});
});


/**
 * Help format a date string
 *
 * @param d - date string
 * @returns formatted date string
 */
function formatDate(d) {
	try {
		return new Date(d).toLocaleDateString();
	} catch {
		return '';
	}
}


/**
 * Debounced refresh posts list
 */
function refreshPostsDebounced(e) {

	search.value = e.target.value;

	if (refreshPostsTimer)
		clearTimeout(refreshPostsTimer);

	refreshPostsTimer = setTimeout(() => {
		refreshPosts();
	}, 200);
}


onBeforeUnmount(() => {
	if (refreshPostsTimer)
		clearTimeout(refreshPostsTimer);
});

</script>
<template>

	<aside class="left-column">

		<PanelTitleBar>Posts</PanelTitleBar>

		<div class="row controls">
			<input
				:value="search"
				class="input"
				type="text"
				placeholder="Search posts…"
				@input="refreshPostsDebounced"
			/>
			<button class="btn" type="button" @click="createDraft">
				New
			</button>
		</div>

		<div class="list">
			<div
				v-for="p in filteredPosts"
				:key="p._id"
				class="list-item post-row"
				:class="{ active: p._id === selectedId }"
				@click="selectPost(p._id)"
			>
				<div class="li-title">{{ p.title || '(Untitled)' }}</div>
				<div class="li-meta">
					<span class="pill">{{ p.status || 'published' }}</span>

					<span v-if="p.date" class="muted">{{ formatDate(p.date) }}</span>
				</div>
			</div>

			<div v-if="!posts.length" class="empty">
				No posts found.
			</div>
		</div>


	</aside>

</template>
<style lang="scss" scoped>

$primary: #00ABAE;
$secondary: #7561AA;
$bg: #f6f8fb;
$text: #101828;
$border: rgba(16, 24, 40, 0.12);
$shadow: 0 10px 26px rgba(16, 24, 40, 0.08);

/* ====== LEFT COLUMN ====== */
.left-column {

	// allow nothing to escape
	overflow: hidden;

	// box settings
	position: relative;

	// row in the left column
	.row{

		// lay out
		display: flex;
		gap: 10px;
		margin-bottom: 10px;

	}// .row

	// row with the search box & new button
	.controls {

		// box settings
		padding: 10px;
		border-bottom: 1px solid $border;
		background: #fff;

		// the search text box
		input {
			width: 160px;
			border-radius: 8px;
			padding: 4px;
		}// input


		// the "new" button
		button {

			// box styles
			background: $primary;
			border-radius: 100px;
			border: 2px solid white;
			padding: 6px 14px;

			// text styles
			color: white;
			font-weight: bolder;

			// cursor styles
			cursor: pointer;

			// hover effect
			&:hover{
				background: white;
				color: $primary;
			}// &:hover

		}// button

	}// .controls

	// list of posts
	.list{

		// position fixed
		position: absolute;
		top: 74px;
		bottom: 0px;
		left: 0px;
		right: 0px;

		// allow scrolling
		overflow: auto;
		// padding-right: 4px;

		// one of the rows in the list
		.post-row{

			// box styles
			background: white;
			padding: 8px 10px;
			margin-bottom: 2px;

			// text styles
			color: $secondary;
			font-weight: bold;

			// cursor styles
			cursor: pointer;

			// for animation
			transition: .15s;

			&:hover{
				border-color: $primary;

				background: $secondary;
				color: white;
			}// &:hover

			&.active{
				background: $primary;
				color: white;
			}// &.active

			.pill, .muted {

				// box styles
				margin-right: 5px;

				// text styles
				font-weight: normal;
				font-size: 12px;
				font-style: italic;

			}// .pill, .muted

		}// .post-row

	}// .list

}// .left-column

</style>
