<!--
	PostSettings.vue
	----------------

	Admin post settings panel (featured image, title, slug, date, tags, categories).

	Edits the shared draft in the admin store (useAdminStore), so it can be
	mounted more than once, or next to any number of PostEditor panels.
-->
<script setup>

// vue
import { ref, computed, onMounted, onBeforeUnmount, useId } from 'vue';

// shared admin state
import { useAdminStore } from '~/composables/useAdminStore';

const store = useAdminStore();
const {
	draft, tagsText, categoryList, categories, loadingPost,
	loadCategories, uploadFeatured,
} = store.posts;

// unique per panel, so two settings panels don't share one <datalist>
const categoryListId = `gm-category-options-${useId()}`;

// ref to our featured image file input
const featuredInputEl = ref(null);


// computed for formatting draft.date for datetime-local input
const formattedDate = computed({
	get() {
		if (!draft.value?.date) return '';
		const d = new Date(draft.value.date);
		if (isNaN(d.getTime())) return '';

		// Format as YYYY-MM-DDTHH:mm for datetime-local
		const year = d.getFullYear();
		const month = String(d.getMonth() + 1).padStart(2, '0');
		const day = String(d.getDate()).padStart(2, '0');
		const hours = String(d.getHours()).padStart(2, '0');
		const minutes = String(d.getMinutes()).padStart(2, '0');

		return `${year}-${month}-${day}T${hours}:${minutes}`;
	},
	set(val) {
		if (!draft.value) return;
		if (!val) {
			draft.value.date = null;
		} else {
			draft.value.date = new Date(val).toISOString();
		}
	}
});


/**
 * Add a new category input
 */
function addCategory() {
	categoryList.value.push('');
}


/**
 * Remove a category input
 *
 * @param {number} index - index to remove
 */
function removeCategory(index) {
	categoryList.value.splice(index, 1);
}


/**
 * Open file picker to select featured image
 */
function pickFeatured() {

	if (!featuredInputEl.value)
		return;
	featuredInputEl.value.value = '';
	featuredInputEl.value.click();
}


/**
 * Handle when a featured image file is picked
 *
 * @param {Event} e - file input change event
 */
function onFeaturedPicked(e) {
	uploadFeatured(e.target.files?.[0]);
}


// Ctrl+S saves (one shared listener no matter how many panels are open)
let releaseSaveShortcut = null;

onMounted(() => {
	releaseSaveShortcut = store.useSaveShortcut();
	loadCategories();
});

onBeforeUnmount(() => {
	releaseSaveShortcut?.();
});

</script>
<template>

	<div class="post-settings-wrapper">

		<div class="post-settings-area">

			<div v-if="!draft" class="adm-empty">
				{{ loadingPost ? 'Loading selected post…' : 'No post selected.' }}
			</div>

			<div v-else class="settings-list">

				<!-- 1. FEATURED IMAGE -->
				<div class="setting-row centered">
					<label class="label">Featured Image</label>
					<button class="thumb-box-mini" type="button" @click="pickFeatured">
						<img
							v-if="draft.featuredImage"
							:src="draft.featuredImage"
							alt="Featured"
						/>
						<div v-else class="thumb-placeholder-text">
							Upload
						</div>
					</button>
					<input
						ref="featuredInputEl"
						type="file"
						accept="image/*"
						class="hidden"
						style="display: none"
						@change="onFeaturedPicked"
					/>
					<div v-if="draft.featuredImage" class="mini-path" :title="draft.featuredImage">
						{{ draft.featuredImage.split('/').pop() }}
					</div>
				</div>

				<!-- 2. TITLE -->
				<div class="setting-row">
					<label class="label">Post Title</label>
					<input v-model="draft.title" class="input" type="text" />
				</div>

				<!-- 3. SLUG -->
				<div class="setting-row">
					<label class="label">Slug</label>
					<input v-model="draft.slug" class="input" type="text" />
				</div>

				<!-- 4. STATUS -->
				<div class="setting-row">
					<label class="label">Status</label>
					<input class="input" type="text" :value="draft.status || 'published'" disabled />
				</div>

				<!-- 4b. DATE -->
				<div class="setting-row">
					<label class="label">Original Date Published</label>
					<input
						v-if="(draft.status || 'published') === 'published'"
						v-model="formattedDate"
						class="input"
						type="datetime-local"
					/>
					<input
						v-else
						class="input"
						type="text"
						value="Unpublished"
						disabled
					/>
				</div>

				<!-- 5. TAGS -->
				<div class="setting-row">
					<label class="label">Tags (comma separated)</label>
					<textarea
						v-model="tagsText"
						class="input tall-input"
						placeholder="urbex, night, film"
					></textarea>
				</div>

				<!-- 6. CATEGORIES -->
				<div class="setting-row">
					<label class="label">Categories</label>
					<div v-for="(cat, index) in categoryList" :key="index" class="category-item">
						<input
							v-model="categoryList[index]"
							class="input"
							type="text"
							:list="categoryListId"
							placeholder="Category name…"
						/>
						<button class="btn-icon danger" type="button" @click="removeCategory(index)" title="Remove Category">
							✕
						</button>
					</div>
					<button class="btn mini" type="button" @click="addCategory">
						+ Add Category
					</button>
					<datalist :id="categoryListId">
						<option v-for="c in categories" :key="c" :value="c" />
					</datalist>
				</div>

			</div>

		<!-- /post-settings-area -->
		</div>

	</div>

</template>
<style lang="scss" scoped>

.post-settings-wrapper {

	position: absolute;
	inset: 0;

	.post-settings-area {
		height: 100%;
		display: flex;
		flex-direction: column;
	}

	// list of settings
	.settings-list {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overflow-x: hidden;
		padding: 10px 12px;
	}

	// one setting
	.setting-row {

		margin-bottom: 12px;

		.label {
			display: block;
			margin-bottom: 3px;
			color: var(--adm-text-dim);
			font-size: 11px;
		}

		&.centered {
			display: flex;
			flex-direction: column;
			align-items: center;
			text-align: center;
		}
	}

	// one category (input + remove)
	.category-item {
		display: flex;
		gap: 4px;
		margin-bottom: 4px;
		align-items: center;
	}

	.btn.mini {
		margin-top: 2px;
	}

	// featured image button
	.thumb-box-mini {

		width: 96px;
		height: 96px;
		padding: 0;
		border: 1px dashed var(--adm-line);
		border-radius: 4px;
		background: var(--adm-bg-deep);
		overflow: hidden;
		cursor: pointer;

		display: flex;
		align-items: center;
		justify-content: center;

		&:hover {
			border-color: var(--adm-accent);
		}

		img {
			width: 100%;
			height: 100%;
			object-fit: cover;
		}

		.thumb-placeholder-text {
			color: var(--adm-text-faint);
			font-size: 11px;
		}
	}

	// file name under the featured image
	.mini-path {
		max-width: 100%;
		margin-top: 4px;
		overflow: hidden;
		color: var(--adm-text-faint);
		font-size: 10px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tall-input {
		height: 54px;
		resize: none;
	}
}

</style>
