<!--
	AdminStatusBar.vue
	------------------

	The admin's status bar, drawn inside vue-win-mgr's status-bar slot.

	Shows what's open and whether it has unsaved changes, plus the last
	save / error message from the post or carousel editors.
-->
<script setup>

// vue
import { computed } from 'vue';

// shared admin state
import { useAdminStore } from '~/composables/useAdminStore';

const { posts, carousel } = useAdminStore();

const { draft, dirty: postDirty, saving: postSaving, ok: postOk, err: postErr } = posts;
const { dirty: carouselDirty, ok: carouselOk, err: carouselErr } = carousel;

// newest message wins: errors first
const message = computed(() => {
	if (postErr.value) return { kind: 'error', text: postErr.value };
	if (carouselErr.value) return { kind: 'error', text: carouselErr.value };
	if (postOk.value) return { kind: 'ok', text: postOk.value };
	if (carouselOk.value) return { kind: 'ok', text: carouselOk.value };
	return null;
});

</script>
<template>

	<div class="adm-statusbar">

		<span v-if="draft" class="item">
			<span class="label">Post:</span> {{ draft.title || '(untitled)' }}
			<span class="pill" :class="draft.status || 'published'">{{ draft.status || 'published' }}</span>
		</span>
		<span v-else class="item faint">No post open</span>

		<span v-if="postSaving" class="item faint">Saving…</span>
		<span v-else-if="postDirty" class="item dirty">● Post has unsaved changes</span>

		<span v-if="carouselDirty" class="item dirty">● Carousel has unsaved changes</span>

		<span v-if="message" class="item msg" :class="message.kind">{{ message.text }}</span>

		<span class="adm-gap"></span>

		<span class="item faint">Ctrl+S saves the post</span>

	</div>

</template>
<style lang="scss" scoped>

.adm-statusbar {

	position: absolute;
	inset: 0;
	padding: 0 10px;

	display: flex;
	align-items: center;
	gap: 14px;

	color: var(--adm-text-dim);
	font: var(--adm-font);
	font-size: 11px;
	white-space: nowrap;
	overflow: hidden;

	.item {
		display: flex;
		align-items: center;
		gap: 5px;
	}

	.label {
		color: var(--adm-text-faint);
	}

	.faint {
		color: var(--adm-text-faint);
	}

	.pill {
		padding: 0 5px;
		border-radius: 3px;
		background: var(--adm-surface);
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.4px;

		&.published {
			color: var(--adm-accent-hi);
		}
	}

	.msg.ok {
		color: var(--adm-ok);
	}

	.msg.error {
		color: var(--adm-danger);
	}
}

</style>
