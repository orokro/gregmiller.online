<!--
	AdminSidebar.vue
	----------------

	Admin sidebar component for the admin layout
-->
<script setup>

// vue
import { computed, onBeforeUnmount } from 'vue';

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

	<aside class="post-list">

		<div class="adm-bar">
			<input
				:value="search"
				class="input"
				type="text"
				placeholder="Search posts…"
				@input="refreshPostsDebounced"
			/>
			<button class="btn primary" type="button" title="Create a new draft post" @click="createDraft">
				+ New
			</button>
		</div>

		<div class="list">
			<div
				v-for="p in filteredPosts"
				:key="p._id"
				class="post-row"
				:class="{ active: p._id === selectedId }"
				@click="selectPost(p._id)"
			>
				<div class="li-title">{{ p.title || '(Untitled)' }}</div>
				<div class="li-meta">
					<span class="pill" :class="p.status || 'published'">{{ p.status || 'published' }}</span>
					<span v-if="p.date" class="muted">{{ formatDate(p.date) }}</span>
				</div>
			</div>

			<div v-if="!posts.length" class="adm-empty">
				No posts found.
			</div>
		</div>

	</aside>

</template>
<style lang="scss" scoped>

.post-list {

	position: absolute;
	inset: 0;

	display: flex;
	flex-direction: column;

	.adm-bar .input {
		flex: 1;
		min-width: 0;
	}

	// list of posts
	.list {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 2px 0;
	}

	// one post
	.post-row {

		padding: 5px 10px 6px;
		border-left: 2px solid transparent;
		cursor: pointer;

		.li-title {
			color: var(--adm-text);
			font-weight: 600;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}

		.li-meta {
			display: flex;
			align-items: center;
			gap: 6px;
			margin-top: 1px;
			color: var(--adm-text-faint);
			font-size: 11px;
		}

		.pill {
			padding: 0 5px;
			border-radius: 3px;
			background: var(--adm-surface-2);
			font-size: 10px;
			text-transform: uppercase;
			letter-spacing: 0.4px;
			color: #e8b34a;

			&.published {
				color: var(--adm-accent-hi);
			}
		}

		&:hover {
			background: var(--adm-surface-3);
		}

		&.active {
			background: var(--adm-accent-soft);
			border-left-color: var(--adm-accent-hi);

			.li-title {
				color: #fff;
			}
		}
	}

}// .post-list

</style>
