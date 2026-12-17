<!--
	PostRichEditor.vue
	------------------

	Rich text editor component for admin post editing, using Tiptap (ProseMirror)
-->
<script setup>

// vue
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';

// props
const props = defineProps({

	// ProseMirror JSON doc (canonical)
	modelValue: {
		type: Object,
		required: false,
		default: null,
	},

	// Legacy HTML (for posts that haven't been upgraded yet)
	legacyHtml: {
		type: String,
		required: false,
		default: '',
	},
});

// emits
const emit = defineEmits([
	'update:modelValue',
]);

// editor instance and content component
const editor = ref(null);
const EditorContent = shallowRef(null);

let emitTimer = null;

// Prevent feedback loop:
// - editor updates -> emit JSON -> parent updates modelValue -> watcher runs -> setContent() -> caret jump
let isApplyingExternalContent = false;
let lastAppliedJson = '';


/**
 * Stable stringify that returns empty string on failure (e.g. circular structure)
 * We use this to compare incoming modelValue with current editor content without deep-watching or expensive comparisons.
 *
 * @param obj - object to stringify
 * @returns stable JSON string or empty string on failure
 */
function stableStringify(obj) {
	try {
		return JSON.stringify(obj);
	} catch (e) {
		return '';
	}
}


/**
 * scheduleEmitJson - schedule emitting the editor content as JSON after a short delay, to batch rapid updates and avoid emitting during external content application.
 *
 */
function scheduleEmitJson() {

	if (!editor.value)
		return;

	if (isApplyingExternalContent)
		return;

	if (emitTimer)
		clearTimeout(emitTimer);

	emitTimer = setTimeout(() => {
		const json = editor.value.getJSON();
		lastAppliedJson = stableStringify(json);
		emit('update:modelValue', json);
	}, 80);
}

function applyDoc(doc) {

	if (!editor.value || !doc)
		return;

	isApplyingExternalContent = true;

	editor.value.commands.setContent(doc, false);

	lastAppliedJson = stableStringify(editor.value.getJSON());

	isApplyingExternalContent = false;
}

function applyHtml(html) {

	if (!editor.value || !html)
		return;

	isApplyingExternalContent = true;

	editor.value.commands.setContent(html, false);

	const json = editor.value.getJSON();
	lastAppliedJson = stableStringify(json);

	// Immediately upgrade legacy posts by emitting JSON once
	emit('update:modelValue', json);

	isApplyingExternalContent = false;
}

const headingLevel = computed(() => {
	if (!editor.value) return 'p';
	if (editor.value.isActive('heading', { level: 2 })) return 'h2';
	if (editor.value.isActive('heading', { level: 3 })) return 'h3';
	return 'p';
});

function setHeading(level) {

	if (!editor.value) return;

	const chain = editor.value.chain().focus();

	if (level === 'p') chain.setParagraph().run();
	if (level === 'h2') chain.toggleHeading({ level: 2 }).run();
	if (level === 'h3') chain.toggleHeading({ level: 3 }).run();
}

function setLink() {

	if (!editor.value) return;

	const prev = editor.value.getAttributes('link')?.href || '';
	const href = window.prompt('Link URL:', prev);

	if (href === null)
		return;

	if (href.trim() === '') {
		editor.value.chain().focus().extendMarkRange('link').unsetLink().run();
		return;
	}

	editor.value.chain().focus().extendMarkRange('link').setLink({
		href: href.trim(),
		target: '_blank',
	}).run();
}

function setAlign(align) {

	if (!editor.value) return;

	// TextAlign extension provides setTextAlign
	editor.value.chain().focus().setTextAlign(align).run();
}

function clearAlign() {

	if (!editor.value) return;

	editor.value.chain().focus().unsetTextAlign().run();
}

function normalizeYouTubeEmbed(url) {

	if (!url) return '';

	const u = url.trim();

	// Already an embed URL
	const embedMatch = u.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]{6,})/);
	if (embedMatch) {
		return `https://www.youtube.com/embed/${embedMatch[1]}`;
	}

	// youtu.be/<id>
	const shortMatch = u.match(/youtu\.be\/([a-zA-Z0-9_-]{6,})/);
	if (shortMatch) {
		return `https://www.youtube.com/embed/${shortMatch[1]}`;
	}

	// youtube.com/watch?v=<id>
	const watchMatch = u.match(/[?&]v=([a-zA-Z0-9_-]{6,})/);
	if (watchMatch) {
		return `https://www.youtube.com/embed/${watchMatch[1]}`;
	}

	return '';
}

function insertIframe() {

	if (!editor.value) return;

	const url = window.prompt('Iframe URL:');
	if (!url) return;

	const height = window.prompt('Height (e.g. 500 or 500px):', '500');
	if (height === null) return;

	let finalHeight = height.trim();
	if (finalHeight && !isNaN(finalHeight)) {
		finalHeight = finalHeight + 'px';
	}

	editor.value.chain().focus().insertContent({
		type: 'iframe',
		attrs: {
			src: url.trim(),
			width: '100%',
			height: finalHeight || '500px',
		},
	}).run();
}

function insertYouTube() {

	if (!editor.value) return;

	const url = window.prompt('YouTube URL (watch/youtu.be/embed):');
	if (!url) return;

	const src = normalizeYouTubeEmbed(url);

	if (!src) {
		window.alert('Could not parse YouTube URL.');
		return;
	}

	editor.value.chain().focus().insertContent({
		type: 'iframe',
		attrs: {
			src,
			width: 560,
			height: 315,
			allowFullscreen: true,
			allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
		},
	}).run();
}

function insertTable() {
	if (!editor.value) return;
	editor.value.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
}

function addColBefore() { editor.value?.chain().focus().addColumnBefore().run(); }
function addColAfter() { editor.value?.chain().focus().addColumnAfter().run(); }
function delCol() { editor.value?.chain().focus().deleteColumn().run(); }
function addRowBefore() { editor.value?.chain().focus().addRowBefore().run(); }
function addRowAfter() { editor.value?.chain().focus().addRowAfter().run(); }
function delRow() { editor.value?.chain().focus().deleteRow().run(); }
function delTable() { editor.value?.chain().focus().deleteTable().run(); }



function insertImage() {

	if (!editor.value) return;

	const src = window.prompt('Image URL:');
	if (!src || !src.trim())
		return;

	editor.value.chain().focus().setImage({
		src: src.trim(),
		alt: '',
	}).run();
}

onMounted(async () => {

	const [
		VueMod,
		CoreMod,
		StarterKitMod,
		LinkMod,
		ImageMod,
		UnderlineMod,
		SuperscriptMod,
		TextAlignMod,
		TableMod,
		TableRowMod,
		TableCellMod,
		TableHeaderMod,
	] = await Promise.all([
		import('@tiptap/vue-3'),
		import('@tiptap/core'),
		import('@tiptap/starter-kit'),
		import('@tiptap/extension-link'),
		import('@tiptap/extension-image'),
		import('@tiptap/extension-underline'),
		import('@tiptap/extension-superscript'),
		import('@tiptap/extension-text-align'),
		import('@tiptap/extension-table'),
		import('@tiptap/extension-table-row'),
		import('@tiptap/extension-table-cell'),
		import('@tiptap/extension-table-header'),
	]);

	EditorContent.value = VueMod.EditorContent;

	const Node = CoreMod?.Node || CoreMod?.default?.Node;
	if (!Node) {
		throw new Error('PostRichEditor: Failed to load @tiptap/core Node');
	}

	function unwrapExt(mod) {

		if (!mod) return null;

		if (mod.default) return mod.default;

		if (typeof mod.configure === 'function') return mod;

		if (typeof mod === 'object') {
			for (const k of Object.keys(mod)) {
				const v = mod[k];
				if (v && typeof v.configure === 'function')
					return v;
			}
		}

		return null;
	}

	const StarterKit = unwrapExt(StarterKitMod);
	const Link = unwrapExt(LinkMod);
	const Image = unwrapExt(ImageMod);
	const Underline = unwrapExt(UnderlineMod);
	const Superscript = unwrapExt(SuperscriptMod);
	const TextAlign = unwrapExt(TextAlignMod);
	const Table = unwrapExt(TableMod);
	const TableRow = unwrapExt(TableRowMod);
	const TableCell = unwrapExt(TableCellMod);
	const TableHeader = unwrapExt(TableHeaderMod);

	const Iframe = Node.create({

		name: 'iframe',
		group: 'block',
		atom: true,

		addAttributes() {
			return {
				src: { default: null },
				width: { default: null },
				height: { default: null },
				allow: { default: null },
				allowFullscreen: { default: null },
				frameborder: { default: null },
				scrolling: { default: null },
			};
		},

		parseHTML() {
			return [ { tag: 'iframe' } ];
		},

		renderHTML({ HTMLAttributes }) {

			const attrs = { ...HTMLAttributes };

			if (attrs.allowFullscreen) {
				delete attrs.allowFullscreen;
				attrs.allowfullscreen = 'allowfullscreen';
			} else {
				delete attrs.allowFullscreen;
			}

			if (!attrs.src) {
				return [ 'div', { 'data-iframe-missing': '1' }, 'Missing iframe src' ];
			}

			return [ 'iframe', attrs ];
		},
	});

	const AudioNode = Node.create({

		name: 'audio',
		group: 'block',
		atom: true,

		addAttributes() {
			return {
				src: { default: null },
				controls: { default: true },
			};
		},

		parseHTML() {
			return [ { tag: 'audio' } ];
		},

		renderHTML({ HTMLAttributes }) {
			return [ 'audio', { ...HTMLAttributes, controls: 'controls' } ];
		},
	});

	const VideoNode = Node.create({

		name: 'video',
		group: 'block',
		atom: true,

		addAttributes() {
			return {
				src: { default: null },
				controls: { default: true },
				width: { default: '100%' },
			};
		},

		parseHTML() {
			return [ { tag: 'video' } ];
		},

		renderHTML({ HTMLAttributes }) {
			return [ 'video', { ...HTMLAttributes, controls: 'controls' } ];
		},
	});

	const extensions = [];

	// Prevent duplicate names: StarterKit can include link/underline depending on version.
	if (StarterKit && typeof StarterKit.configure === 'function') {
		extensions.push(StarterKit.configure({
			link: false,
			underline: false,
		}));
	} else if (StarterKit) {
		extensions.push(StarterKit);
	}

	if (Underline) extensions.push(Underline);
	if (Superscript) extensions.push(Superscript);

	if (Link && typeof Link.configure === 'function') {
		extensions.push(Link.configure({
			openOnClick: false,
			autolink: true,
			linkOnPaste: true,
			HTMLAttributes: {
				rel: 'noopener noreferrer',
			},
		}));
	}

	if (Image) extensions.push(Image);

	if (TextAlign && typeof TextAlign.configure === 'function') {
		extensions.push(TextAlign.configure({
			types: [ 'heading', 'paragraph' ],
		}));
	}

	if (Table && typeof Table.configure === 'function') {
		extensions.push(Table.configure({ resizable: true }));
		if (TableRow) extensions.push(TableRow);
		if (TableHeader) extensions.push(TableHeader);
		if (TableCell) extensions.push(TableCell);
	}

	extensions.push(Iframe);
	extensions.push(AudioNode);
	extensions.push(VideoNode);

	editor.value = new VueMod.Editor({
		extensions,
		content: { type: 'doc', content: [ { type: 'paragraph' } ] },
		editable: true,
		onUpdate: scheduleEmitJson,
		editorProps: {
			attributes: {
				spellcheck: 'true', // boolean or string usually works, but explicit string 'true' is standard for HTML
				autocorrect: 'on',
				autocapitalize: 'on',
			},
			handleDrop: (view, event, slice, moved) => {
				if (event.dataTransfer) {
					// Check for our custom type first
					let text = event.dataTransfer.getData('application/x-gm-asset');
					if (!text) {
						text = event.dataTransfer.getData('text/plain');
					}

					// Check if it looks like our file path (storage/...)
					if (text && text.startsWith('storage/')) {
						const { schema } = view.state;
						const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY });

						if (coordinates) {
							// Determine type based on extension
							const ext = text.split('.').pop().toLowerCase();
							const isAudio = ['mp3', 'wav', 'ogg', 'm4a', 'aac'].includes(ext);
							const isVideo = ['mp4', 'webm', 'mov', 'avi'].includes(ext);
							const isImage = ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(ext);

							let node;
							if (isAudio) {
								node = schema.nodes.audio.create({ src: '/' + text });
							} else if (isVideo) {
								node = schema.nodes.video.create({ src: '/' + text });
							} else if (isImage) {
								node = schema.nodes.image.create({ src: '/' + text });
							} else {
								// Generic file link
								const filename = text.split('/').pop();
								const link = schema.marks.link.create({ href: '/' + text });
								node = schema.text(filename, [link]);
							}

							const transaction = view.state.tr.insert(coordinates.pos, node);
							view.dispatch(transaction);
							event.preventDefault();
							return true;
						}
					}
				}
				return false;
			}
		}
	});

	editor.value.setEditable(true);

	// Initial load:
	// - Prefer modelValue (postData)
	// - Else legacy HTML -> parse into doc and emit (upgrade)
	if (props.modelValue && props.modelValue.type === 'doc') {
		applyDoc(props.modelValue);
	} else if (props.legacyHtml && props.legacyHtml.trim()) {
		applyHtml(props.legacyHtml);
	} else {
		lastAppliedJson = stableStringify(editor.value.getJSON());
		emit('update:modelValue', editor.value.getJSON());
	}

});

// Watch for external changes (switching posts).
// IMPORTANT: do NOT deep-watch and do NOT setContent() for same doc, or caret jumps.
watch(() => props.modelValue, (next) => {

	if (!editor.value) return;
	if (!next || next.type !== 'doc') return;

	const nextStr = stableStringify(next);

	if (nextStr && nextStr !== lastAppliedJson) {
		applyDoc(next);
	}

});

onBeforeUnmount(() => {

	if (emitTimer)
		clearTimeout(emitTimer);

	if (editor.value) {
		editor.value.destroy();
		editor.value = null;
	}
});

</script>

<template>

	<ClientOnly>
		<div class="tiptap-wrap" v-if="editor">

			<div class="toolbar">

				<select class="heading" :value="headingLevel" @change="setHeading($event.target.value)">
					<option value="p">Paragraph</option>
					<option value="h2">H2</option>
					<option value="h3">H3</option>
				</select>

				<button class="btn" :class="{ active: editor.isActive('bold') }" @click="editor.chain().focus().toggleBold().run()">B</button>
				<button class="btn" :class="{ active: editor.isActive('italic') }" @click="editor.chain().focus().toggleItalic().run()">I</button>
				<button class="btn" :class="{ active: editor.isActive('underline') }" @click="editor.chain().focus().toggleUnderline().run()">U</button>
				<button class="btn" :class="{ active: editor.isActive('strike') }" @click="editor.chain().focus().toggleStrike().run()">S</button>
				<button class="btn" :class="{ active: editor.isActive('superscript') }" @click="editor.chain().focus().toggleSuperscript().run()">Sup</button>

				<span class="sep"></span>

				<button class="btn" :class="{ active: editor.isActive({ textAlign: 'left' }) }" @click="setAlign('left')">⟸</button>
				<button class="btn" :class="{ active: editor.isActive({ textAlign: 'center' }) }" @click="setAlign('center')">≡</button>
				<button class="btn" :class="{ active: editor.isActive({ textAlign: 'right' }) }" @click="setAlign('right')">⟹</button>
				<button class="btn" @click="clearAlign()">Align ✕</button>

				<span class="sep"></span>

				<button class="btn" :class="{ active: editor.isActive('bulletList') }" @click="editor.chain().focus().toggleBulletList().run()">• List</button>
				<button class="btn" :class="{ active: editor.isActive('orderedList') }" @click="editor.chain().focus().toggleOrderedList().run()">1. List</button>
				<button class="btn" :class="{ active: editor.isActive('blockquote') }" @click="editor.chain().focus().toggleBlockquote().run()">Quote</button>

				<span class="sep"></span>

				<button class="btn" :class="{ active: editor.isActive('link') }" @click="setLink()">Link</button>
				<button class="btn" @click="insertImage()">Image</button>
				<button class="btn" @click="insertIframe()">Iframe</button>
				<button class="btn" @click="insertYouTube()">YouTube</button>

				<span class="sep"></span>

				<button class="btn" @click="editor.chain().focus().setHorizontalRule().run()">HR</button>

				<span class="sep"></span>

				<button class="btn" @click="insertTable()">Table</button>
				<button class="btn" :disabled="!editor.isActive('table')" @click="addRowBefore()">+Row↑</button>
				<button class="btn" :disabled="!editor.isActive('table')" @click="addRowAfter()">+Row↓</button>
				<button class="btn" :disabled="!editor.isActive('table')" @click="delRow()">-Row</button>
				<button class="btn" :disabled="!editor.isActive('table')" @click="addColBefore()">+Col←</button>
				<button class="btn" :disabled="!editor.isActive('table')" @click="addColAfter()">+Col→</button>
				<button class="btn" :disabled="!editor.isActive('table')" @click="delCol()">-Col</button>
				<button class="btn" :disabled="!editor.isActive('table')" @click="delTable()">DelTbl</button>

				<span class="sep"></span>

				<button class="btn" :disabled="!editor.can().undo()" @click="editor.chain().focus().undo().run()">Undo</button>
				<button class="btn" :disabled="!editor.can().redo()" @click="editor.chain().focus().redo().run()">Redo</button>

			</div>


			<component
				:is="EditorContent"
				v-if="EditorContent"
				:editor="editor"
				class="tiptap-body"
			/>

		</div>

		<template #fallback>
			<div class="tiptap-body">
				Loading editor…
			</div>
		</template>
	</ClientOnly>

</template>

<style lang="scss" scoped>

	.tiptap-wrap{
		display: flex;
		flex-direction: column;

		// fill whatever parent height you give this component
		height: 100%;
		background: var(--adm-bg);
	}// .tiptap-wrap

	// formatting buttons (a Mozart-style toolbar strip)
	.toolbar{
		flex: 0 0 auto;
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
		align-items: center;
		padding: 3px 6px;
		background: var(--adm-surface);
		border-bottom: 1px solid #26262C;

		.heading{
			height: 22px;
			margin-right: 4px;
			padding: 0 4px;
			border: 1px solid var(--adm-line);
			border-radius: 4px;
			background: var(--adm-bg-deep);
			color: var(--adm-text);
			font: var(--adm-font);
		}

		.btn{
			height: 22px;
			min-width: 22px;
			padding: 0 6px;
			border: 0;
			border-radius: 4px;
			background: transparent;
			color: #b4b4c0;
			font: var(--adm-font);
			cursor: pointer;

			&:hover:not(:disabled){
				background: #3a3a46;
				color: var(--adm-text);
			}

			&.active{
				background: var(--adm-accent-soft);
				color: var(--adm-accent-hi);
			}

			&:disabled{
				opacity: 0.3;
				cursor: default;
			}
		}

		.sep{
			width: 1px;
			height: 16px;
			background: var(--adm-line);
			margin: 0 4px;
		}
	}// .toolbar

	.tiptap-body {
		flex: 1 1 auto;
		min-height: 0; // IMPORTANT so the child can actually shrink and scroll
		overflow-y: auto;
		background: var(--adm-bg-deep);
		color: var(--adm-text);

		:deep(.ProseMirror){
			// Fill scroll area, but don't expand page
			min-height: 100%;
			max-width: 860px;
			margin: 0 auto;
			padding: 12px 20px 40px;
			outline: none;
			cursor: text;

			font-size: 14px;
			line-height: 1.6;
			user-select: text;
		}// .ProseMirror

		:deep(p){
			margin: 0.75rem 0;
		}

		:deep(h2), :deep(h3){
			color: #fff;
			margin: 1.4rem 0 0.6rem;
		}

		:deep(a){
			color: var(--adm-accent-hi);
		}

		:deep(img){
			max-width: 100%;
			height: auto;
			display: block;
			margin: 1rem auto;
		}

		:deep(img.ProseMirror-selectednode),
		:deep(.ProseMirror-selectednode){
			outline: 2px solid var(--adm-accent);
		}

		:deep(blockquote){
			margin: 1rem 0;
			padding: 0.5rem 1rem;
			border-left: 3px solid var(--adm-accent);
			background: var(--adm-surface-2);
		}

		:deep(hr){
			border: 0;
			border-top: 1px solid var(--adm-line);
			margin: 1.5rem 0;
		}

		:deep(table){
			border-collapse: collapse;
			margin: 1rem 0;

			td, th {
				border: 1px solid var(--adm-line);
				padding: 4px 8px;
			}

			th {
				background: var(--adm-surface-2);
			}
		}

		:deep(iframe),
		:deep(video),
		:deep(audio){
			max-width: 100%;
			display: block;
			margin: 1rem auto;
		}
	}// .tiptap-body

</style>
