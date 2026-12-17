/*
	adminWindows.js
	---------------

	The admin's window kinds and default layout for vue-win-mgr.

	Every window here is safe to open more than once: they all share state
	through useAdminStore, so copies stay in sync instead of fighting.
*/

// vue-win-mgr
import { FRAME_STYLE } from 'vue-win-mgr';

// components
import AdminSidebar from '../components/Admin/AdminSidebar.vue';
import PostEditor from '../components/Admin/PostEditor.vue';
import PostSettings from '../components/Admin/PostSettings.vue';
import CarouselEditor from '../components/Admin/CarouselEditor.vue';
import AssetBrowser from '../components/Admin/AssetBrowser.vue';


/**
 * Make a small teal line icon as an SVG data url
 *
 * @param {string} body - svg path markup (24x24 box)
 * @returns {string} data url
 */
function icon(body) {
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#00b3a8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
	return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const ICONS = {
	posts: icon('<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>'),
	editor: icon('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>'),
	settings: icon('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
	carousel: icon('<rect x="6" y="5" width="12" height="14" rx="1.5"/><path d="M3 8v8M21 8v8"/><path d="M6 15l3.5-3.5L13 15l2-2 3 3"/>'),
	assets: icon('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>'),
};


/**
 * Window kinds the admin offers
 */
export const ADMIN_WINDOWS = [
	{ window: AdminSidebar, title: 'Posts', slug: 'posts', icon: ICONS.posts },
	{ window: PostEditor, title: 'Post Editor', slug: 'post-editor', icon: ICONS.editor },
	{ window: PostSettings, title: 'Post Settings', slug: 'post-settings', icon: ICONS.settings },
	{ window: CarouselEditor, title: 'Carousel Editor', slug: 'carousel', icon: ICONS.carousel },
	{ window: AssetBrowser, title: 'Asset Browser', slug: 'assets', icon: ICONS.assets },
];


/**
 * Default layout (in a hypothetical 1920x1080 space, scaled to the screen):
 *
 *   +-------+------------------------------+----------+
 *   |       | Post Editor | Carousel       | Post     |
 *   | Posts |                              | Settings |
 *   |       +------------------------------+----------+
 *   |       | Asset Browser                           |
 *   +-------+-----------------------------------------+
 */
export const DEFAULT_ADMIN_LAYOUT = [
	{
		name: 'window',
		top: 0,
		left: 0,
		bottom: 1080,
		right: 1920,
	},
	{
		name: 'posts',
		windows: [ 'posts' ],
		style: FRAME_STYLE.TABBED,
		left: 0,
		right: 270,
		top: 0,
		bottom: [ 'ref', 'window.bottom' ],
	},
	{
		name: 'main',
		windows: [ 'post-editor', 'carousel' ],
		style: FRAME_STYLE.TABBED,
		left: [ 'ref', 'posts.right' ],
		right: [ 'ref', 'window.right-310' ],
		top: 0,
		bottom: [ 'ref', 'window.bottom-360' ],
	},
	{
		name: 'settings',
		windows: [ 'post-settings' ],
		style: FRAME_STYLE.TABBED,
		left: [ 'ref', 'main.right' ],
		right: [ 'ref', 'window.right' ],
		top: 0,
		bottom: [ 'ref', 'main.bottom' ],
	},
	{
		name: 'assets',
		windows: [ 'assets' ],
		style: FRAME_STYLE.TABBED,
		left: [ 'ref', 'posts.right' ],
		right: [ 'ref', 'window.right' ],
		top: [ 'ref', 'main.bottom' ],
		bottom: [ 'ref', 'window.bottom' ],
	},
];


/**
 * vue-win-mgr theme: Mozart's chrome (window edge, lit tab and toolbars are one surface)
 */
export const ADMIN_THEME = {
	systemBGColor: '#101013',
	topBarBGColor: '#101013',
	statusBarBGColor: '#101013',
	frameBGColor: '#31313B',
	frameHeaderColor: '#31313B',
	frameTabsHeaderColor: '#1C1C21',
	frameTabsColor: '#26262C',
	frameTabsActiveColor: '#31313B',
	windowBGColor: '#1b1b20',
	mwiBGColor: '#16161b',
	windowTitleTextColor: '#d6d6de',
	tabTextColor: '#8a8a96',
	activeTabTextColor: '#d6d6de',
	menuBGColor: 'rgba(22, 22, 27, 0.92)',
	menuActiveBGColor: '#00978E',
	menuTextColor: '#d6d6de',
	menuActiveTextColor: '#ffffff',
	menuDisabledTextColor: '#6a6a76',
};
