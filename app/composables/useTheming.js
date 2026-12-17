/*
	useTheming.js
	-------------

	Provides access to the current theme and theming utilities.
*/

// vue
import { computed, nextTick, ref, shallowRef } from 'vue';

// app imports
import { useThree } from './useThree';

// theme imports
import { DebugTheme } from '../themes/DebugTheme';
import { GlassTheme } from '../themes/GlassTheme';
import { KoiPondTheme } from '../themes/KoiPondTheme';
import { GardenTheme } from '../themes/GardenTheme';
import { CityTheme } from '../themes/CityTheme';

// our current theme
const currentTheme = shallowRef(null);

// whether to show side items (decorations on the left/right of the content)
const showSideItems = ref(false);

// whether page titles are 3D letters (false: plain DOM text, for themes the 3D titles don't suit)
const use3DTitles = ref(true);

// get object with default theme colors
function getThemeColorsDefaults() {
	return {
		primaryColor: '#00ABAE',
		secondaryColor: '#7561AA',
		accentColor: '#b0ec6bff',
		bgAccent1: '#E1EEF5',
		bgAccent2: '#EFF4F7',
		textColor: '#3a414bff',
		hoverColor: '#FFFFFF',
		scrollColor:  '#FFFFFF',
		fallbackBg: '#E1EEF5',
		fallbackBgImage: 'url(/textures/bg_graph_paper_ALBEDO.png)',
	}
}

// get object with defaults for current theme
function getThemeDefaults() {
	return {
		contentFrameShadow: 'inset 0px 0px 20px 5px rgba(0, 0, 0, 1.25)',
		contentHeaderTextColor: themeColors.value.primaryColor,
		contentHeaderBGColor: 'rgba(255, 255, 255, 0.8)',
		contentBoxBGColor: 'rgba(255, 255, 255, 0.8)',
		contentBoxBGBlur: '0px',
		tagBoxColor: themeColors.value.secondaryColor,
		tagBoxHoverColor: themeColors.value.primaryColor,
		tagTextColor: themeColors.value.hoverColor,
		tagTextHoverColor: themeColors.value.hoverColor,
		spacer3dHeight: '100px',
		linkTextColor: themeColors.value.primaryColor,
		cardBgColor: 'rgba(255, 255, 255, 1)',
		textHeadingColor: themeColors.value.primaryColor,
		searchIconColor: themeColors.value.primaryColor,
		sidebarCategoryColor: '#333',
		domTitleColor: themeColors.value.primaryColor,
		domTitleShadow: 'none',
	};
}

// create a reactive theme object
const themeColors = ref(getThemeColorsDefaults());

// other CSS vars not specifically colors
const themeStyles = ref(getThemeDefaults());



// make computed CSS vars string based on theme
const themeCSSVars = computed(() => {
	return `
		--color-primary: ${themeColors.value.primaryColor};
		--color-secondary: ${themeColors.value.secondaryColor};
		--color-accent: ${themeColors.value.accentColor};
		--color-bg-accent-1: ${themeColors.value.bgAccent1};
		--color-bg-accent-2: ${themeColors.value.bgAccent2};
		--color-text: ${themeColors.value.textColor};
		--color-hover: ${themeColors.value.hoverColor};
		--color-scroll: ${themeColors.value.scrollColor};
		--fallback-bg: ${themeColors.value.fallbackBg};
		--fallback-bg-image: ${themeColors.value.fallbackBgImage};
		--content-frame-shadow: ${themeStyles.value.contentFrameShadow};
		--content-header-text-color: ${themeStyles.value.contentHeaderTextColor};
		--content-header-bg-color: ${themeStyles.value.contentHeaderBGColor};
		--content-box-bg-color: ${themeStyles.value.contentBoxBGColor};
		--content-box-bg-blur: ${themeStyles.value.contentBoxBGBlur};
		--tag-box-color: ${themeStyles.value.tagBoxColor};
		--tag-box-hover-color: ${themeStyles.value.tagBoxHoverColor};
		--tag-text-color: ${themeStyles.value.tagTextColor};
		--tag-text-hover-color: ${themeStyles.value.tagTextHoverColor};
		--spacer-3d-height: ${themeStyles.value.spacer3dHeight};
		--link-text-color: ${themeStyles.value.linkTextColor};
		--card-bg-color: ${themeStyles.value.cardBgColor};
		--text-heading-color: ${themeStyles.value.textHeadingColor};
		--search-icon-color: ${themeStyles.value.searchIconColor};
		--sidebar-category-color: ${themeStyles.value.sidebarCategoryColor};
		--dom-title-color: ${themeStyles.value.domTitleColor};
		--dom-title-shadow: ${themeStyles.value.domTitleShadow};
	`;
});

// global list of themes available
const themes = shallowRef([]);


/**
 * Adds a theme to the global list of themes.
 *
 * @param {String} name - name to show in UI
 * @param {Constructor} themeClass - class for theme
 */
const addTheme = (name, themeClass) => {

	// Check if theme with the same name already exists
	if (themes.value.some(t => t.name === name)) {
		console.warn(`Theme with name "${name}" already exists. Skipping.`);
		return;
	}

	// add to global list
	themes.value = [...themes.value, { name, themeClass }];
}


/**
 * Changes the site's global theme
 *
 * @param {String|Constructor} theme - theme name or constructor name
 */
const setTheme = (theme) => {

	// if it's a string, find by name otherwise, find by class
	const themeEntry = themes.value.find(t => t.name === theme || t.themeClass.name === theme);

	if (!themeEntry) {
		console.error(`Theme "${theme}" not found.`);
		return;
	}

	// save current theme
	currentTheme.value = themeEntry;

	// set side items visibility based on theme default (defaults to false if not specified)
	showSideItems.value = !!themeEntry.themeClass.showSideItems;

	// 3D page titles unless the theme opts out
	use3DTitles.value = themeEntry.themeClass.use3DTitles !== false;

	// check for URL override (?sideitems=true or #sideitems)
	if (process.client) {
		const params = new URLSearchParams(window.location.search);
		const hash = window.location.hash;
		if (params.get('sideitems') === 'true' || params.get('sideitems') === '1' || hash.includes('sideitems')) {
			showSideItems.value = true;
		}
	}

	// make sure CSS vars are updated
	const themeColors = { ...getThemeColorsDefaults(), ...currentTheme.value.themeClass.themeColors };
	setThemeColors(themeColors);

	// mix in defaults if theme doesn't provide all styles
	const themeSettings = {...getThemeDefaults(), ...currentTheme.value.themeClass.themeStyles};
	setThemeStyles(themeSettings);

	// tell ThreeManager to switch themes (calls init/unload on themes as needed)
	const { getThree } = useThree();
	getThree().then(threeManager => {
		if (threeManager) {
			threeManager.setTheme(currentTheme.value.themeClass);
			nextTick(() => {
				threeManager.requestRender();
			});
		}
	});
};


/**
 * Set theme properties by passing an object with any of the following
 * @param {Object} newTheme - object containing theme properties
 */
const setThemeColors = (newTheme) => {
	themeColors.value = { ...themeColors.value, ...newTheme };
};


/**
 * Set additional theme styles (non-color CSS vars)
 *
 * @param {Object} newStyles - object containing theme style properties
 */
const setThemeStyles = (newStyles) => {
	themeStyles.value = { ...themeStyles.value, ...newStyles };
}


// add our initial themes (all ported to the document-anchored ThreeManager;
// GlassThemeOld is left out - it targets the old screen-space engine)
addTheme('Debug Theme', DebugTheme);
addTheme('Glass Theme', GlassTheme);
addTheme('Koi Pond Theme', KoiPondTheme);
addTheme('Garden Theme', GardenTheme);
addTheme('City Theme', CityTheme);


// save our initial theme
const defaultTheme = themes.value.find(t => t.name === 'Glass Theme') || themes.value[0];
if (defaultTheme) {
	setTheme(defaultTheme.name);
}

/**
 * Exports theme data and utilities for use in components.
 *
 * @returns exports
 */
export function useTheming() {

	return {
		// theme data
		currentTheme,
		themes,
		themeColors,
		themeCSSVars,
		showSideItems,
		use3DTitles,

		// theme utilities
		addTheme,
		setTheme,
		setThemeColors
	};
}
