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

// components
import PanelTitleBar from './PanelTitleBar.vue';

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

			<PanelTitleBar>
				Post Settings
			</PanelTitleBar>

			<div v-if="!draft" class="status">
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

$primary: #00ABAE;
$secondary: #7561AA;
$bg: #f6f8fb;
$text: #101828;
$border: rgba(16, 24, 40, 0.12);
$shadow: 0 10px 26px rgba(16, 24, 40, 0.08);


// wrapper so notices sit above the list
.post-settings-wrapper {
	height: 100%;
	display: flex;
	flex-direction: column;
	padding-left: 3px;

	.status {
		padding: 20px;
		color: rgba($text, 0.6);
		font-size: 14px;
	}
}

// area with post settings like categories, tags, etc
// (i.e. the right column of the post editor)
.post-settings-area {

	// layout
	flex: 1;
	display: flex;
	flex-direction: column;

	// sizing
	width: 100%;
	min-height: 0;
	height: 100%;

	// box settings
	
	background: #fff;
	overflow-x: hidden;

	// header for the settings area
	.settings-header {

		// box settings
		padding: 12px 14px;
		border-bottom: 1px solid $border;
		background: #fafafa;

		h3 {
			margin: 0;
			font-size: 14px;
			font-weight: 600;
			color: $text;
		}// h3

	}// .settings-header

	// list of settings
	.settings-list {
		flex: 1;
		overflow-y: auto;
		overflow-x: hidden;
		padding: 14px;

		// item in the category list
		.category-item {
			display: flex;
			gap: 6px;
			margin-bottom: 6px;
			align-items: center;
		}

		// row in the list of settings
		.setting-row {
			margin-bottom: 16px;

			// label for the row
			.label {
				display: block;
				font-size: 12px;
				font-weight: 500;
				margin-bottom: 4px;
				color: rgba($text, 0.7);
			}// .label

			&.centered {
				display: flex;
				flex-direction: column;
				align-items: center;
				text-align: center;
			}// .centered

		}// .setting-row

	}// .settings-list


	// thumbnail selection area
	.thumb-box-mini {

		// box settings
		width: 80px;
		height: 80px;
		border: 1px solid $border;
		background: #f0f0f0;
		overflow: hidden;
		padding: 0;

		// appear clickable
		cursor: pointer;

		// layout
		display: flex;
		align-items: center;
		justify-content: center;

		&:hover {
			border-color: $primary;
		}

		img {
			width: 100%;
			height: 100%;
			object-fit: cover;
		}

		.thumb-placeholder-text {

			// text settings
			font-size: 11px;
			color: $secondary;
			font-weight: 600;
		}// .thumb-placeholder-text

		// file path renderer for thumbnail
		.mini-path {

			// box settings
			margin-top: 4px;
			max-width: 100%;
			overflow: hidden;

			// text settings
			font-size: 10px;
			color: #999;
			text-overflow: ellipsis;
			white-space: nowrap;

		}// .mini-path

	}// .thumb-box-mini


	// for extra tall bois
	.tall-input {
		height: 54px;
		resize: none;
		font-family: inherit;

	}// .tall-input

}// .post-settings-area

// broadly style our controls
.input{

	// box settings
	border: 1px solid $border;
	border-radius: 12px;
	padding: 8px 10px;
	background: #fff;
	width: 100%;
	box-sizing: border-box;

	// text settings
	font-size: 14px;
	color: $text;

	&:focus{
		outline: none;
		border-color: $primary;
		box-shadow: 0 0 0 3px rgba($primary, .12);
	}
}// input

.row{
	display: flex;
	gap: 10px;
	align-items: center;
}// .row

// wrap utility for rows that might need to break on smaller screens
.wrap{
	flex-wrap: wrap;
}

// broadly style buttons
.btn{

	// box settings
	border-radius: 12px;
	padding: 8px 12px;
	border: 1px solid rgba($primary, .4);
	background: #fff;

	// text settings
	color: $text;
	font-size: 14px;

	// appear clickable
	cursor: pointer;

	&:hover{
		box-shadow: 0 0 0 3px rgba($primary, .1);
	}

	&.danger{
		border-color: #e54848;
		color: #e54848;
	}

	&.mini {
		padding: 4px 8px;
		font-size: 11px;
		border-radius: 8px;
		margin-top: 4px;
	}
}// .btn

.btn-icon {
	background: transparent;
	border: none;
	padding: 4px;
	cursor: pointer;
	border-radius: 4px;
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: 14px;
	line-height: 1;
	opacity: 0.6;
	transition: opacity 0.2s, background-color 0.2s;

	&:hover {
		opacity: 1;
		background: rgba(0, 0, 0, 0.05);
	}

	&.danger {
		color: #e54848;
		&:hover {
			background: rgba(#e54848, 0.1);
		}
	}
}

</style>
