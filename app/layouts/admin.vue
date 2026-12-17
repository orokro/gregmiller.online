<!--
	admin.vue
	---------

	Admin layout shell.

	The editor page fills the whole screen with vue-win-mgr (which draws its own top
	and status bars), so this layout is just the dark backdrop + the shared admin
	theme: CSS variables and the common control styles (.btn, .input, ...) that every
	admin panel uses. Everything lives under .gm-admin so none of it leaks onto the
	public site after you leave the admin.

	Palette borrowed from Mozart: #31313B bars, #1b1b20 window bodies, teal accent.
-->
<script setup>

// styles for the asset browser & window manager
import 'vuefinder/dist/style.css';
import 'vue-win-mgr/dist/style.css';

</script>
<template>

	<div class="gm-admin">
		<slot />
	</div>

</template>
<style lang="scss">

/* the admin is a full-screen app: no page scroll (only while it's showing) */
html:has(.gm-admin),
body:has(.gm-admin) {
	margin: 0;
	padding: 0;
	overflow: hidden;
	height: 100%;
	background: #101013;
}

/* theme tokens - on :root so teleported things (modals) get them too */
:root {
	--adm-app-bg: #101013;
	--adm-bg: #1b1b20;
	--adm-bg-deep: #16161b;
	--adm-surface: #31313B;
	--adm-surface-2: #26262C;
	--adm-surface-3: #2a2a33;
	--adm-line: #3a3a46;
	--adm-text: #d6d6de;
	--adm-text-dim: #9a9aa6;
	--adm-text-faint: #7a7a88;
	--adm-accent: #00978E;
	--adm-accent-hi: #00b3a8;
	--adm-accent-soft: rgba(0, 151, 142, 0.18);
	--adm-danger: #e5676b;
	--adm-ok: #3ccf8e;
	--adm-font: 12px/1.5 "Segoe UI", system-ui, sans-serif;
}

/* vue-win-mgr's menus are drawn on <body>, outside .gm-admin, so give them the admin font here */
.mx-context-menu.vue-win-mgr-theme {
	font: 12px/1.5 "Segoe UI", system-ui, sans-serif;
}

/*
	VueFinder (asset browser) in the admin palette.
	Its themes set these variables on .vuefinder__themer[data-theme=...]; the doubled class
	out-ranks that. Not under .gm-admin because VueFinder floats some menus outside its root.
*/
.vuefinder__themer.vuefinder__themer[data-theme],
.selection-area-container.selection-area-container[data-theme] {
	--vf-selection-bg: rgba(0, 151, 142, 0.18);
	--vf-selection-border: #00978E;
	--vf-bg-primary: #1b1b20;
	--vf-bg-secondary: #16161b;
	--vf-bg-tertiary: #26262C;
	--vf-bg-hover: #2a2a33;
	--vf-bg-selected: rgba(0, 151, 142, 0.28);
	--vf-bg-disabled: #26262C;
	--vf-text-primary: #d6d6de;
	--vf-text-secondary: #9a9aa6;
	--vf-text-tertiary: #7a7a88;
	--vf-text-disabled: #5a5a66;
	--vf-text-inverse: #101013;
	--vf-border-primary: #3a3a46;
	--vf-border-secondary: #2a2a33;
	--vf-border-focus: #00978E;
	--vf-border-error: #e5676b;
	--vf-accent-primary: #00978E;
	--vf-accent-secondary: #00b3a8;
	--vf-accent-success: #3ccf8e;
	--vf-accent-warning: #e8b34a;
	--vf-accent-error: #e5676b;
	--vf-interactive-hover: #2a2a33;
	--vf-interactive-active: #3a3a46;
	--vf-interactive-focus: rgba(0, 151, 142, 0.25);
	--vf-shadow-sm: #0006;
	--vf-shadow-md: #00000080;
	--vf-shadow-lg: #0009;
	--vf-shadow-modal: #00000099;
	--vf-overlay-bg: rgba(16, 16, 19, 0.7);
	--vf-overlay-border: #3a3a46;
	--vf-overlay-text: #9a9aa6;
	--vf-dropdown-bg: #26262C;
	--vf-dropdown-border: #3a3a46;
	--vf-dropdown-text: #d6d6de;
	--vf-dropdown-hover: #31313B;
	--vf-scrollbar-handle: #4a4a5866;
	--vf-scrollbar-handle-hover: #4a4a58aa;
	--vf-scrollbar-handle-active: #4a4a58;
}

.gm-admin {

	position: fixed;
	inset: 0;
	background: var(--adm-app-bg);
	color: var(--adm-text);
	font: var(--adm-font);
	color-scheme: dark;

	/* ---- common controls, used by every panel ---- */

	.btn {
		box-sizing: border-box;
		height: 24px;
		padding: 0 10px;
		border: 1px solid var(--adm-line);
		border-radius: 4px;
		background: var(--adm-surface);
		color: var(--adm-text);
		font: var(--adm-font);
		cursor: pointer;
		white-space: nowrap;

		&:hover:not(:disabled) {
			background: #3a3a46;
			border-color: #4a4a58;
		}

		&:disabled {
			opacity: 0.4;
			cursor: default;
		}

		&.primary {
			background: var(--adm-accent);
			border-color: var(--adm-accent);
			color: #fff;

			&:hover:not(:disabled) {
				background: var(--adm-accent-hi);
				border-color: var(--adm-accent-hi);
			}
		}

		&.danger {
			color: var(--adm-danger);

			&:hover:not(:disabled) {
				background: rgba(229, 103, 107, 0.15);
				border-color: var(--adm-danger);
			}
		}

		&.mini {
			height: 20px;
			padding: 0 8px;
			font-size: 11px;
		}
	}

	.btn-icon {
		width: 22px;
		height: 22px;
		flex: 0 0 auto;
		padding: 0;
		border: 0;
		border-radius: 4px;
		background: transparent;
		color: var(--adm-text-dim);
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 12px;

		&:hover {
			background: var(--adm-surface);
			color: var(--adm-text);
		}

		&.danger:hover {
			background: rgba(229, 103, 107, 0.15);
			color: var(--adm-danger);
		}
	}

	.input {
		box-sizing: border-box;
		width: 100%;
		min-height: 24px;
		padding: 3px 8px;
		border: 1px solid var(--adm-line);
		border-radius: 4px;
		background: var(--adm-bg-deep);
		color: var(--adm-text);
		font: var(--adm-font);

		&::placeholder {
			color: var(--adm-text-faint);
		}

		&:focus {
			outline: none;
			border-color: var(--adm-accent);
			box-shadow: 0 0 0 2px var(--adm-accent-soft);
		}

		&:disabled {
			color: var(--adm-text-faint);
			background: var(--adm-surface-2);
		}
	}

	/* a 30px toolbar strip at the top/bottom of a window, Mozart's bar */
	.adm-bar {
		box-sizing: border-box;
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 30px;
		padding: 3px 6px;
		background: var(--adm-surface);
	}

	/* push the rest of a bar to the right */
	.adm-gap {
		flex: 1 1 auto;
	}

	/* "nothing selected" style messages */
	.adm-empty {
		padding: 16px;
		color: var(--adm-text-faint);
	}

	/* inline notices */
	.notice {
		flex: 0 0 auto;
		padding: 4px 10px;
		font-size: 12px;

		&.ok {
			background: rgba(60, 207, 142, 0.12);
			color: var(--adm-ok);
		}

		&.error {
			background: rgba(229, 103, 107, 0.14);
			color: var(--adm-danger);
		}
	}

	.dirty {
		color: #e8b34a;
		white-space: nowrap;
	}

	/* dark scrollbars */
	* {
		scrollbar-width: thin;
		scrollbar-color: #4a4a58 transparent;
	}
}

</style>
