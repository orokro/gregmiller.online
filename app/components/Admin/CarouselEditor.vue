<!--
	CarouselEditor.vue
	------------------

	Admin component for managing the hero carousel slides.
	Supports drag-and-drop from the AssetBrowser to add new slides.
	Supports drag-and-drop reordering within the list.
-->
<script setup>

// vue
import { ref, onMounted } from 'vue';

// shared admin state (so multiple carousel editors edit the same slide list)
import { useAdminStore } from '~/composables/useAdminStore';

const {
	slides, loading, saving, dirty, err, ok,
	fetchSlides, save: saveSlides, addSlide, removeSlide: removeSlideAt, moveSlide,
} = useAdminStore().carousel;

// drag-and-drop sorting state (local: which row *this* panel is dragging)
const dragIndex = ref(null);


/**
 * Handle dropping an asset from the AssetBrowser
 *
 * @param {DragEvent} e - drop event
 */
function onDropAsset(e) {
	const assetUrl = e.dataTransfer.getData('application/x-gm-asset');
	if (assetUrl) {
		e.preventDefault();
		// Add a new slide to the end of the list
		addSlide(assetUrl);
	}
}


/**
 * Remove a slide from the list
 *
 * @param {number} index - index to remove
 */
function removeSlide(index) {
	if (confirm('Remove this slide?')) {
		removeSlideAt(index);
	}
}


/**
 * Handle internal drag start for reordering
 *
 * @param {DragEvent} e - drag event
 * @param {number} index - index of the item being dragged
 */
function onDragStart(e, index) {
	dragIndex.value = index;

	// some browsers won't start a drag without data
	try {
		e.dataTransfer.setData('application/x-gm-slide', String(index));
		e.dataTransfer.effectAllowed = 'move';
	} catch { }
}


/**
 * Handle internal drag over for reordering
 *
 * @param {DragEvent} e - drag event
 * @param {number} index - index of the item being dragged over
 */
function onDragOver(e, index) {
	if (dragIndex.value === null || dragIndex.value === index) return;
	e.preventDefault();

	// Reorder the (shared) slides array
	moveSlide(dragIndex.value, index);
	dragIndex.value = index;
}


/**
 * Handle internal drag end
 */
function onDragEnd() {
	dragIndex.value = null;
}

// loads once; other carousel panels reuse the same (possibly edited) list
onMounted(() => {
	fetchSlides();
});

</script>
<template>

	<div 
		class="carousel-editor"
		@dragover.prevent
		@drop="onDropAsset"
	>
		<div v-if="err" class="notice error">{{ err }}</div>
		<div v-if="ok" class="notice ok">{{ ok }}</div>

		<div class="editor-body">
			<div class="instructions">
				Drag images or videos from an Asset Browser window onto this window to add slides. Drag the handles (⠿) to reorder.
			</div>

			<div v-if="loading" class="adm-empty">Loading slides…</div>
			
			<div v-else class="slides-list">
				<div 
					v-for="(slide, index) in slides" 
					:key="slide._id || index"
					class="slide-row"
					:class="{ dragging: dragIndex === index }"
					draggable="true"
					@dragstart="onDragStart($event, index)"
					@dragover="onDragOver($event, index)"
					@dragend="onDragEnd"
				>
					<div class="drag-handle" title="Drag to reorder">⠿</div>
					
					<div class="slide-thumb">
						<video 
							v-if="slide.imageUrl.toLowerCase().endsWith('.mp4')"
							:src="'/' + slide.imageUrl" 
							muted
							class="slide-img"
						></video>
						<img v-else :src="'/' + slide.imageUrl" alt="Thumbnail" />
					</div>

					<div class="slide-fields">
						<div class="field-group">
							<label>Link URL</label>
							<input v-model="slide.link" type="text" placeholder="https://..." class="input" />
						</div>
						<div class="field-group duration">
							<label>Timer (ms)</label>
							<input v-model.number="slide.duration" type="number" step="500" min="500" class="input" />
						</div>
					</div>

					<button 
						class="btn-icon danger" 
						type="button" 
						@click="removeSlide(index)"
						title="Remove Slide"
					>
						✕
					</button>
				</div>

				<div v-if="!slides.length" class="adm-empty">
					No slides yet. Drag some images here!
				</div>
			</div>
		</div>

		<div class="adm-bar editor-footer">
			<span v-if="dirty" class="dirty">● Unsaved changes</span>
			<span class="adm-gap"></span>
			<button class="btn primary" @click="saveSlides" :disabled="saving">
				{{ saving ? 'Saving...' : 'Save Carousel' }}
			</button>
		</div>

	</div>

</template>
<style scoped lang="scss">

.carousel-editor {

	position: absolute;
	inset: 0;

	display: flex;
	flex-direction: column;

	.editor-body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 10px;

		.instructions {
			margin-bottom: 10px;
			color: var(--adm-text-faint);
		}
	}

	.slides-list {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	// one slide
	.slide-row {

		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 8px 6px 4px;
		border: 1px solid var(--adm-line);
		border-radius: 4px;
		background: var(--adm-surface-2);

		&.dragging {
			opacity: 0.45;
			border-color: var(--adm-accent);
		}

		.drag-handle {
			padding: 0 2px;
			color: var(--adm-text-faint);
			font-size: 18px;
			cursor: grab;
			user-select: none;

			&:hover {
				color: var(--adm-text);
			}
		}

		.slide-thumb {
			flex: 0 0 auto;
			width: 120px;
			height: 68px;
			border-radius: 3px;
			overflow: hidden;
			background: #000;

			img,
			video {
				width: 100%;
				height: 100%;
				object-fit: cover;
				display: block;
			}
		}

		.slide-fields {
			flex: 1;
			min-width: 0;
			display: flex;
			gap: 8px;

			.field-group {
				flex: 1;
				min-width: 0;
				display: flex;
				flex-direction: column;
				gap: 2px;

				label {
					color: var(--adm-text-dim);
					font-size: 11px;
				}

				&.duration {
					flex: 0 0 100px;
				}
			}
		}
	}
}

</style>
