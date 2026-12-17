/*
	useAdminStore.js
	----------------

	Shared state for the admin editor.

	Every admin panel (post list, post editor, post settings, carousel editor,
	asset browser) reads and writes through this store instead of keeping its own
	copy of the data. That way the same panel can be mounted more than once
	(e.g. two Post Settings windows in vue-win-mgr) and every copy shows and edits
	the same post, the same carousel slides, etc. - nothing fights.

	One store per Nuxt app (so it's SSR-safe), created lazily on first use.
*/

// vue
import { ref, watch, nextTick, toRaw, effectScope } from 'vue';

// nuxt
import { useNuxtApp } from '#imports';


/**
 * Slugify a string
 *
 * @param {string} s - string to slugify
 * @returns {string} - slugified string
 */
function slugify(s) {
	return String(s || '')
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}


/**
 * JSON.stringify with object keys sorted, so two equal objects always give the
 * same string (the rich editor doesn't keep the server's key order)
 *
 * @param {*} value - JSON-safe value
 * @returns {string}
 */
function canonicalStringify(value) {
	return JSON.stringify(value, (key, v) => {
		if (v && typeof v === 'object' && !Array.isArray(v)) {
			const sorted = {};
			for (const k of Object.keys(v).sort())
				sorted[k] = v[k];
			return sorted;
		}
		return v;
	});
}


/**
 * Build the posts part of the store
 *
 * @returns {Object} posts state & actions
 */
function createPostsStore() {

	// list of posts (sidebar) + current search
	const list = ref([]);
	const search = ref('');

	// currently selected post id, the server copy, and the working draft
	const selectedId = ref('');
	const post = ref(null);
	const draft = ref(null);

	// form-ish fields edited separately from the draft
	const tagsText = ref('');
	const categoryList = ref([]);

	// known categories (for the datalist)
	const categories = ref([]);

	// 'rich' (postData is canonical) or 'html' (legacy raw HTML)
	const editorMode = ref('rich');

	// status flags & notices
	const loadingPost = ref(false);
	const saving = ref(false);
	const dirty = ref(false);
	const ok = ref('');
	const err = ref('');

	// internal: suppress dirty/slug watchers while we load a post into the draft
	let ignoreChanges = false;

	// internal: the saved version of the draft (as a payload string), to compare against
	let savedSnapshot = '';
	let slugCheckTimer = null;
	let selectToken = 0;
	let categoriesLoaded = false;


	/**
	 * Clear notices
	 */
	function clearNotices() {
		ok.value = '';
		err.value = '';
	}


	/**
	 * Load a post object (from the server) into the draft
	 *
	 * @param {Object|null} p - post data
	 */
	function loadIntoDraft(p) {

		ignoreChanges = true;
		post.value = p;

		if (p) {
			draft.value = structuredClone(toRaw(p));
			tagsText.value = Array.isArray(p.tags) ? p.tags.join(', ') : '';
			categoryList.value = Array.isArray(p.categories) ? [ ...p.categories ] : [];
		} else {
			draft.value = null;
			tagsText.value = '';
			categoryList.value = [];
		}

		savedSnapshot = p ? snapshot() : '';

		nextTick(() => {
			dirty.value = false;
			ignoreChanges = false;
		});
	}


	/**
	 * The draft as it would be saved, as a string (for "unsaved changes" checks)
	 *
	 * @returns {string}
	 */
	function snapshot() {
		try {
			return draft.value ? canonicalStringify(computeDraftPayload()) : '';
		} catch {
			return '';
		}
	}


	/**
	 * Refresh the list of posts from the server
	 *
	 * @param {string|null} q - search query (null keeps the current one)
	 */
	async function refreshPosts(q = null) {

		if (q !== null)
			search.value = q;

		try {
			const res = await $fetch('/api/admin/posts', {
				params: { q: search.value },
				credentials: 'include',
			});
			list.value = Array.isArray(res) ? res : [];

		} catch (e) {
			// failed to load posts
		}
	}


	/**
	 * Select (and load) a post by id
	 *
	 * @param {string} id - post id
	 */
	async function selectPost(id) {

		if (!id)
			return;

		clearNotices();
		selectedId.value = id;
		loadingPost.value = true;
		loadIntoDraft(null);

		// ignore responses for posts we've since navigated away from
		const token = ++selectToken;

		try {
			const p = await $fetch(`/api/admin/posts/${id}`, { credentials: 'include' });
			if (token !== selectToken)
				return;
			loadIntoDraft(p);

		} catch (e) {
			if (token === selectToken)
				err.value = 'Failed to load post';

		} finally {
			if (token === selectToken)
				loadingPost.value = false;
		}
	}


	/**
	 * Select a post by slug (searches the server if it isn't in the list yet)
	 *
	 * @param {string} slug - post slug
	 */
	async function selectBySlug(slug) {

		if (!slug)
			return;

		let found = list.value.find(p => p.slug === slug);

		if (!found) {
			try {
				const res = await $fetch('/api/admin/posts', {
					params: { slug, limit: 1 },
					credentials: 'include',
				});
				if (res && res.length) {
					list.value.unshift(res[0]);
					found = res[0];
				}
			} catch (e) {
				console.error('Failed to search for slug', e);
			}
		}

		if (found)
			await selectPost(found._id);
	}


	/**
	 * Create a new draft post & select it
	 */
	async function createDraft() {

		try {
			const created = await $fetch('/api/admin/posts', {
				method: 'POST',
				body: { title: 'Untitled' },
				credentials: 'include',
			});

			// clear search to ensure the new post is visible
			await refreshPosts('');
			selectedId.value = created._id;
			clearNotices();
			loadIntoDraft(created);

		} catch (e) {
			console.error('Failed to create draft', e);
		}
	}


	/**
	 * Load the list of categories from the server (once)
	 *
	 * @param {boolean} force - reload even if already loaded
	 */
	async function loadCategories(force = false) {

		if (categoriesLoaded && !force)
			return;
		categoriesLoaded = true;

		try {
			const res = await $fetch('/api/admin/categories', { credentials: 'include' });
			categories.value = Array.isArray(res) ? res : [];
		} catch {
			categories.value = [];
			categoriesLoaded = false;
		}
	}


	/**
	 * Compute the payload to send to the server for saving the draft
	 *
	 * @returns payload object
	 */
	function computeDraftPayload() {

		const d = draft.value;
		const payload = {
			title: String(d.title || ''),
			slug: String(d.slug || ''),
			flickrSetId: d.flickrSetId ? String(d.flickrSetId) : null,
			featuredImage: String(d.featuredImage || ''),
			status: String(d.status || 'published'),
			date: d.date || null,
		};

		// If using rich editor, postData is canonical and server will generate HTML content.
		if (editorMode.value === 'rich') {
			payload.postData = d.postData || null;
		} else {
			// Raw HTML tab = legacy/manual mode
			payload.content = String(d.content || '');
			payload.postData = null;
		}

		payload.tags = tagsText.value
			.split(',')
			.map(s => s.trim())
			.filter(Boolean);

		payload.categories = categoryList.value
			.map(c => c.trim())
			.filter(Boolean);

		return payload;
	}


	/**
	 * Save the current draft to the server
	 */
	async function save() {

		if (!draft.value || !post.value?._id || saving.value)
			return;

		clearNotices();
		saving.value = true;

		try {
			const updated = await $fetch(`/api/admin/posts/${post.value._id}`, {
				method: 'PUT',
				body: computeDraftPayload(),
				credentials: 'include',
			});

			loadIntoDraft(updated);
			ok.value = 'Saved';
			refreshPosts();

		} catch (e) {
			err.value = 'Save failed';

		} finally {
			saving.value = false;
		}
	}


	/**
	 * Publish / unpublish helper
	 *
	 * @param {'publish'|'unpublish'} action - which endpoint
	 * @param {string} doneMsg - message on success
	 */
	async function setPublished(action, doneMsg) {

		if (!post.value?._id)
			return;

		clearNotices();

		try {
			const updated = await $fetch(`/api/admin/${post.value._id}/${action}`, {
				method: 'POST',
				credentials: 'include',
			});

			loadIntoDraft(updated);
			ok.value = doneMsg;
			refreshPosts();

		} catch (e) {
			err.value = action === 'publish' ? 'Publish failed' : 'Unpublish failed';
		}
	}

	const publish = () => setPublished('publish', 'Published');
	const unpublish = () => setPublished('unpublish', 'Unpublished');


	/**
	 * Preview the current draft in a new tab
	 */
	function preview() {

		if (!draft.value?.slug)
			return;
		window.open(`/posts/${draft.value.slug}`, '_blank');
	}


	/**
	 * Delete the current post
	 */
	async function deletePost() {

		if (!post.value?._id)
			return;

		clearNotices();

		const sure = window.confirm('Delete this post? This cannot be undone.');
		if (!sure)
			return;

		try {
			await $fetch(`/api/admin/posts/${post.value._id}`, {
				method: 'DELETE',
				credentials: 'include',
			});

			// the post is gone, so stop editing it
			selectedId.value = '';
			loadIntoDraft(null);
			ok.value = 'Deleted';
			refreshPosts();

		} catch (e) {
			err.value = 'Delete failed';
		}
	}


	/**
	 * Upload a new featured image for the current draft
	 *
	 * @param {File} file - picked image file
	 */
	async function uploadFeatured(file) {

		if (!file || !draft.value)
			return;

		clearNotices();

		try {
			const form = new FormData();
			form.append('path', 'featured-images');
			form.append('file', file, file.name);

			const res = await $fetch('/api/admin/assets/upload', {
				method: 'POST',
				body: form,
				credentials: 'include',
			});

			const saved = res?.saved?.[0];
			if (saved?.url && draft.value) {
				draft.value.featuredImage = saved.url;
				ok.value = 'Thumbnail uploaded';
			} else {
				err.value = 'Thumbnail upload failed';
			}

		} catch {
			err.value = 'Thumbnail upload failed';
		}
	}


	/**
	 * Check if a slug is available and append a number if not
	 *
	 * @param {string} baseSlug - the slug to check
	 */
	async function ensureUniqueSlug(baseSlug) {

		if (!baseSlug || !draft.value)
			return;

		const postId = post.value?._id;
		const check = (slug) => $fetch('/api/admin/posts/check-slug', {
			params: { slug, exclude: postId },
			credentials: 'include',
		});

		try {
			let slug = baseSlug;
			let res = await check(slug);

			for (let i = 2; !res.available && i < 100; i++) {
				slug = `${baseSlug}-${i}`;
				res = await check(slug);
			}

			// only apply if we're still editing the same post
			if (draft.value && post.value?._id === postId)
				draft.value.slug = slug;

		} catch (e) {
			console.error('Failed to check slug availability', e);
		}
	}


	/*
		Watchers live here (once) rather than in each panel,
		so two mounted panels don't double-fire them.
	*/

	// mark the draft dirty when it differs from what's saved
	// (comparing content, not just "something was written": the rich editor
	// re-emits an identical doc when it starts, which isn't a real change)
	watch([ draft, tagsText, categoryList, editorMode ], () => {

		if (!draft.value || ignoreChanges)
			return;
		dirty.value = snapshot() !== savedSnapshot;

	}, { deep: true });

	// auto-update slug when the title changes
	watch(() => draft.value?.title, (newTitle, oldTitle) => {

		if (!draft.value || ignoreChanges || loadingPost.value)
			return;
		if (newTitle === oldTitle)
			return;

		const newSlug = slugify(newTitle);
		if (!newSlug)
			return;

		if (slugCheckTimer)
			clearTimeout(slugCheckTimer);
		slugCheckTimer = setTimeout(() => ensureUniqueSlug(newSlug), 500);
	});


	return {
		list, search, selectedId, post, draft,
		tagsText, categoryList, categories, editorMode,
		loadingPost, saving, dirty, ok, err,
		clearNotices, refreshPosts, selectPost, selectBySlug, createDraft,
		loadCategories, save, publish, unpublish, preview, deletePost, uploadFeatured,
	};
}


/**
 * Build the hero carousel part of the store
 *
 * @returns {Object} carousel state & actions
 */
function createCarouselStore() {

	const slides = ref([]);
	const loaded = ref(false);
	const loading = ref(false);
	const saving = ref(false);
	const dirty = ref(false);
	const err = ref('');
	const ok = ref('');

	let ignoreChanges = false;


	/**
	 * Replace the slide list without marking it dirty
	 *
	 * @param {Array} arr - slides
	 */
	function setSlides(arr) {
		ignoreChanges = true;
		slides.value = Array.isArray(arr) ? arr : [];
		nextTick(() => {
			dirty.value = false;
			ignoreChanges = false;
		});
	}


	/**
	 * Fetch all slides from the server
	 *
	 * @param {boolean} force - refetch even if already loaded (discards unsaved edits)
	 */
	async function fetchSlides(force = false) {

		if ((loaded.value || loading.value) && !force)
			return;

		loading.value = true;
		err.value = '';

		try {
			const res = await $fetch('/api/admin/carousel', { credentials: 'include' });
			setSlides(res);
			loaded.value = true;
		} catch (e) {
			err.value = 'Failed to load slides';
		} finally {
			loading.value = false;
		}
	}


	/**
	 * Save all slides to the server
	 */
	async function save() {

		if (saving.value)
			return;

		saving.value = true;
		err.value = '';
		ok.value = '';

		try {
			const res = await $fetch('/api/admin/carousel', {
				method: 'POST',
				body: { slides: slides.value },
				credentials: 'include',
			});
			setSlides(res);
			ok.value = 'Carousel saved';
		} catch (e) {
			err.value = 'Failed to save carousel';
		} finally {
			saving.value = false;
		}
	}


	/**
	 * Add a slide for an asset url
	 *
	 * @param {string} imageUrl - storage/... url
	 */
	function addSlide(imageUrl) {
		slides.value.push({ imageUrl, link: '', duration: 2000 });
	}


	/**
	 * Remove a slide
	 *
	 * @param {number} index - slide index
	 */
	function removeSlide(index) {
		slides.value.splice(index, 1);
	}


	/**
	 * Move a slide from one index to another
	 *
	 * @param {number} from - source index
	 * @param {number} to - destination index
	 */
	function moveSlide(from, to) {
		if (from === to || from < 0 || from >= slides.value.length)
			return;
		const item = slides.value.splice(from, 1)[0];
		slides.value.splice(to, 0, item);
	}

	watch(slides, () => {
		if (!ignoreChanges)
			dirty.value = true;
	}, { deep: true });

	return {
		slides, loaded, loading, saving, dirty, err, ok,
		fetchSlides, save, addSlide, removeSlide, moveSlide,
	};
}


/**
 * Build the asset browser part of the store
 *
 * Each asset browser keeps its own folder (like two Explorer windows), but they
 * share a "revision" so when one changes files, the others reload.
 *
 * @returns {Object} assets state & actions
 */
function createAssetsStore() {

	const LAST_PATH_KEY = 'gm_admin_asset_path';

	// bumps whenever files change on the server
	const revision = ref(0);

	// id of the browser that caused the last change (it refreshes itself)
	const lastChangedBy = ref('');

	// folder a newly opened asset browser starts in
	let lastPath = 'local://';
	try {
		lastPath = (typeof localStorage !== 'undefined' && localStorage.getItem(LAST_PATH_KEY)) || 'local://';
	} catch { }


	/**
	 * Tell every asset browser that files changed
	 *
	 * @param {string} sourceId - id of the browser that made the change ('' = everyone reloads)
	 */
	function notifyChanged(sourceId = '') {
		lastChangedBy.value = sourceId;
		revision.value++;
	}


	/**
	 * Remember the folder the user is browsing
	 *
	 * @param {string} path - vuefinder path (local://...)
	 */
	function setLastPath(path) {
		if (!path)
			return;
		lastPath = path;
		try {
			localStorage.setItem(LAST_PATH_KEY, path);
		} catch { }
	}

	return {
		revision, lastChangedBy,
		notifyChanged, setLastPath,
		getLastPath: () => lastPath,
	};
}


/**
 * Create the whole admin store
 */
function createAdminStore() {

	// detached scope so the store's watchers outlive any one component
	const scope = effectScope(true);

	const store = scope.run(() => ({
		posts: createPostsStore(),
		carousel: createCarouselStore(),
		assets: createAssetsStore(),
	}));


	// ---- Ctrl+S: one listener, no matter how many editor panels are mounted ----

	let saveShortcutUsers = 0;

	function onKeydown(e) {
		if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
			if (store.posts.post.value) {
				e.preventDefault();
				store.posts.save();
			}
		}
	}

	/**
	 * Called by panels that want Ctrl+S to save the post.
	 * Returns a release function to call on unmount.
	 */
	store.useSaveShortcut = () => {

		if (typeof window === 'undefined')
			return () => { };

		if (saveShortcutUsers++ === 0)
			window.addEventListener('keydown', onKeydown);

		let released = false;
		return () => {
			if (released)
				return;
			released = true;
			if (--saveShortcutUsers === 0)
				window.removeEventListener('keydown', onKeydown);
		};
	};

	return store;
}


/**
 * Get the (shared) admin store
 *
 * @returns {{ posts, carousel, assets, useSaveShortcut }}
 */
export function useAdminStore() {

	const nuxtApp = useNuxtApp();
	if (!nuxtApp._gmAdminStore)
		nuxtApp._gmAdminStore = createAdminStore();
	return nuxtApp._gmAdminStore;
}
