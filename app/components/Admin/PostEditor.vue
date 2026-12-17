<!--
	PostEditor.vue
	---------------

	Admin post editor panel (the rich text / raw HTML body + action buttons).

	All post state lives in the shared admin store (useAdminStore), so this panel
	can be mounted more than once and every copy edits the same draft.
	The post's settings (title, slug, tags, ...) live in PostSettings.vue.

	The actual rich text editing is handled by a child component (PostRichEditor.vue).
-->
<script setup>

// vue
import { onMounted, onBeforeUnmount } from 'vue';

// components
import PanelTitleBar from './PanelTitleBar.vue';
import PostRichEditor from './PostRichEditor.vue';

// shared admin state
import { useAdminStore } from '~/composables/useAdminStore';

const store = useAdminStore();
const {
	post, draft, editorMode, loadingPost, saving, dirty, ok, err,
	save, publish, unpublish, preview, deletePost,
} = store.posts;

// Ctrl+S saves (one shared listener no matter how many panels are open)
let releaseSaveShortcut = null;

onMounted(() => {
	releaseSaveShortcut = store.useSaveShortcut();
});

onBeforeUnmount(() => {
	releaseSaveShortcut?.();
});

</script>
<template>

	<div class="post-editor-wrapper">

		<div v-if="err" class="notice error">{{ err }}</div>
		<div v-if="ok" class="notice ok">{{ ok }}</div>

		<div v-if="!draft" class="editor">
			<div class="post-edit-area">
				<PanelTitleBar>
					Post Editor
				</PanelTitleBar>
				<div class="status">
					{{ loadingPost ? 'Loading selected post…' : 'Select a post to edit from the post list, or create a new post.' }}
				</div>
			</div>
		</div>

		<div v-else class="editor">

			<div class="post-edit-area">

				<PanelTitleBar>
					Editing Post: {{ draft.title || '(untitled)' }}
				</PanelTitleBar>

				<!-- EDITOR TABS -->
				<div class="tabs">
					<button class="tab" :class="{ active: editorMode === 'rich' }" type="button" @click="editorMode = 'rich'">
						Rich Text
					</button>
					<button class="tab" :class="{ active: editorMode === 'html' }" type="button" @click="editorMode = 'html'">
						Raw HTML
					</button>
				</div>

				<div class="editor-body">

					<!-- keyed by post so switching posts always starts a fresh editor -->
					<PostRichEditor
						v-if="editorMode === 'rich'"
						:key="draft._id"
						class="rich-editor-instance"
						v-model="draft.postData"
						:legacy-html="draft.content"
					/>

					<textarea
						v-else
						v-model="draft.content"
						class="textarea"
						placeholder="Edit raw HTML…"
					/>

				</div>

				<div class="post-buttons-area">
					<div class="row wrap">

						<button class="btn" type="button" @click="save" :disabled="saving">
							{{ saving ? 'Saving…' : 'Save Draft' }}
						</button>

						<button class="btn" type="button" @click="preview" :disabled="!draft.slug">
							Preview
						</button>

						<button
							v-if="(draft.status || 'published') !== 'published'"
							class="btn primary"
							type="button"
							@click="publish"
						>
							Publish
						</button>

						<button
							v-else
							class="btn"
							type="button"
							@click="unpublish"
						>
							Unpublish
						</button>

						<button class="btn danger" type="button" @click="deletePost">
							Delete
						</button>

						<span v-if="dirty" class="dirty">
							● Unsaved changes
						</span>

					</div>
				</div>

			</div>

		<!-- /editor -->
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


// main wrapper for the post editor page
.post-editor-wrapper{

	// box settings
	height: 100%;
	display: flex;
	flex-direction: column;

	padding-left: 3px;

	/* ====== EDITOR ====== */
	.editor{

		// box settings
		flex: 1;
		width: 100%;
		overflow: hidden;

		// Flex Row: [ Main Content | Settings ]
		display: flex;
		flex-direction: row;

		// area with the main post editing textarea
		.post-edit-area {

			// box settings
			position: relative;
			padding: 0;

			// sizing
			min-width: 0; // Prevent flex blowout
			height: 100%;

			// layout
			flex: 1;
			display: flex;
			flex-direction: column;

			// tabs at the top - now deprecated
			.tabs {

				// box settings
				padding: 10px;

				// layout
				flex: 0 0 auto;
				display: flex;
				gap: 8px;

				// deprecated
				display: none;

				// an individual tab
				.tab {

					// box settings
					padding: 6px 10px;
					border-radius: 10px;
					border: 1px solid $border;

					// appear clickable
					cursor: pointer;

					// text settings
					font-size: 13px;

					// when active
					&.active {
						border-color: $secondary;
						color: $secondary;
						box-shadow: 0 0 0 3px rgba($secondary, .12);

					}// &.active

				}// .tab

			} // .tabs

			// where the main body of the editor lives (textarea or rich editor)
			.editor-body {

				// box settings
				position: relative;
				// Removed padding as flexbox handles separation now
				padding: 0;
				box-sizing: border-box;


				// sizing
				min-height: 0; // Allow shrinking
				width: 100%;

				// layout
				flex: 1;
				display: flex;
				flex-direction: column;

				// Rich Editor Component
				.rich-editor-instance {
					width: 100%;
					height: 100%;
				}// .rich-editor-instance

				// text area box
				// which is the fall back for posts that aren't converted to Rich Text yet
				.textarea {

					// sizing
					width: 100%;
					height: 100%;
					min-height: 0;
					resize: none;

					// box settings
					border-radius: 12px;
					border: 1px solid $border;
					overflow: auto;
					box-sizing: border-box;

					// text settings
					padding: 12px;
					font-family: monospace;
					font-size: 13px;
					line-height: 1.5;

					&:focus {
						outline: none;
						border-color: $primary;

					}// &:focus

				}// .textarea

			}// .editor-body

			// shown when no post is selected
			.status {
				padding: 20px;
				color: rgba($text, 0.6);
				font-size: 14px;
			}

		}// .post-edit-area

		// area with post action buttons
		.post-buttons-area {

			// layout & positioning
			// Stacked at bottom of Main Content column
			flex: 0 0 auto;
			z-index: 10;

			// box settings
			background: #fff;
			padding: 8px 12px;
			border-top: 1px solid $border;

		}// .post-buttons-area

	}// .editor

}// .post-editor-wrapper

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
