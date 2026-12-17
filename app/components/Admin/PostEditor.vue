<!--
	PostEditor.vue
	---------------

	Admin post editor window (the rich text / raw HTML body + action buttons).

	All post state lives in the shared admin store (useAdminStore), so this window
	can be open more than once and every copy edits the same draft.
	The post's settings (title, slug, tags, ...) live in PostSettings.vue.

	The actual rich text editing is handled by a child component (PostRichEditor.vue).
-->
<script setup>

// vue
import { inject, watch, onMounted, onBeforeUnmount } from 'vue';

// components
import PostRichEditor from './PostRichEditor.vue';

// shared admin state
import { useAdminStore } from '~/composables/useAdminStore';

const store = useAdminStore();
const {
	draft, editorMode, loadingPost, saving, dirty, ok, err,
	save, publish, unpublish, preview, deletePost,
} = store.posts;

// when hosted in vue-win-mgr, name the tab after the post being edited
const windowCtx = inject('windowCtx', null);

watch(() => draft.value?.title, (title) => {
	if (!windowCtx?.setTitle)
		return;
	windowCtx.setTitle(draft.value ? `Editing: ${title || '(untitled)'}` : 'Post Editor');
}, { immediate: true });

// Ctrl+S saves (one shared listener no matter how many editors are open)
let releaseSaveShortcut = null;

onMounted(() => {
	releaseSaveShortcut = store.useSaveShortcut();
});

onBeforeUnmount(() => {
	releaseSaveShortcut?.();
});

</script>
<template>

	<div class="post-editor">

		<div v-if="err" class="notice error">{{ err }}</div>
		<div v-if="ok" class="notice ok">{{ ok }}</div>

		<div v-if="!draft" class="adm-empty">
			{{ loadingPost ? 'Loading selected post…' : 'Select a post to edit from the Posts window, or create a new one.' }}
		</div>

		<template v-else>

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

			<div class="adm-bar actions">

				<button class="btn primary" type="button" title="Save (Ctrl+S)" @click="save" :disabled="saving">
					{{ saving ? 'Saving…' : 'Save Draft' }}
				</button>

				<button class="btn" type="button" @click="preview" :disabled="!draft.slug">
					Preview ↗
				</button>

				<button
					v-if="(draft.status || 'published') !== 'published'"
					class="btn"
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

				<span v-if="dirty" class="dirty">● Unsaved changes</span>

				<span class="adm-gap"></span>

				<button class="btn danger" type="button" @click="deletePost">
					Delete
				</button>

			</div>

		</template>

	</div>

</template>
<style lang="scss" scoped>

.post-editor {

	position: absolute;
	inset: 0;

	display: flex;
	flex-direction: column;

	// where the editor lives (rich text, or the raw html fallback)
	.editor-body {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;

		.rich-editor-instance {
			width: 100%;
			height: 100%;
		}

		// raw html fallback for posts that aren't converted to rich text yet
		.textarea {
			flex: 1;
			width: 100%;
			min-height: 0;
			resize: none;
			padding: 12px;
			border: 0;
			background: var(--adm-bg-deep);
			color: var(--adm-text);
			font-family: Consolas, 'Cascadia Mono', monospace;
			font-size: 12px;
			line-height: 1.5;

			&:focus {
				outline: none;
			}
		}
	}

	.actions {
		flex-wrap: wrap;
	}
}

</style>
