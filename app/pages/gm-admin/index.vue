<!--
	index.vue
	---------

	Admin landing page
-->
<script setup>

// vue
import { onMounted } from 'vue';

// components
import AdminSidebar from '../../components/Admin/AdminSidebar.vue';
import AssetBrowser from '../../components/Admin/AssetBrowser.vue';
import PostEditor from '../../components/Admin/PostEditor.vue';
import PostSettings from '../../components/Admin/PostSettings.vue';
import CarouselEditor from '../../components/Admin/CarouselEditor.vue';
import { useAdminTab } from '~/composables/useAdmin';
import { useAdminStore } from '~/composables/useAdminStore';


// Page metadata
definePageMeta({
	layout: 'admin',
	middleware: [ 'admin' ],
});


// active tab state
const activeTab = useAdminTab();

// shared admin state (posts, carousel, assets) - the panels read it directly
const { posts } = useAdminStore();

const route = useRoute();


/**
 * When the page mounts, load the post list (and auto-select ?slug=...)
 */
onMounted(async () => {

	await posts.refreshPosts();

	const slug = route.query.slug;
	if (slug)
		await posts.selectBySlug(String(slug));
});

</script>
<template>

	<div class="admin" :class="{ 'carousel-mode': activeTab === 'carousel' }">

		<div v-if="activeTab === 'posts'" class="left-column">
			<AdminSidebar />
		</div>

		<section class="main-area">

			<div v-if="activeTab === 'posts'" class="post-columns">
				<PostEditor class="post-editor-col" />
				<PostSettings class="post-settings-col" />
			</div>

			<template v-else-if="activeTab === 'carousel'">
				<CarouselEditor />
			</template>

		</section>

		<div class="asset-tray">
			<AssetBrowser />
		</div>

	</div>
</template>
<style lang="scss">

$primary: #00ABAE;
$secondary: #7561AA;
$bg: #f6f8fb;
$text: #101828;
$border: rgba(16, 24, 40, 0.12);
$shadow: 0 10px 26px rgba(16, 24, 40, 0.08);

$topBarHeight: 56px;
$leftColWidth: 250px;
$assetTrayHeight: 350px;

// main admin page wrapper
.admin{

	color: $text;
	font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;

	&.carousel-mode {
		.main-area {
			left: 16px !important;
		}
		.asset-tray {
			left: 16px !important;
		}
	}

	// left column fixed sidebar
	.left-column {

		// position
		position: fixed;
		inset: $topBarHeight auto 0px 0px;

		// box settings
		width: $leftColWidth;
		border-right: 3px solid white;

	}// .left-column

	// main area fills right of sidebar
	.main-area {

		// position
		position: fixed;
		inset: $topBarHeight 0px $assetTrayHeight $leftColWidth;

		// box settings
		border-bottom: 3px solid white;
		transition: left 0.3s ease;

		// post editor + its settings column, side by side
		.post-columns {
			display: flex;
			height: 100%;

			.post-editor-col {
				flex: 1;
				min-width: 0;
			}

			.post-settings-col {
				flex: 0 0 280px;
				border-left: 3px solid white;
				background: #fff;
			}
		}// .post-columns
	}// .main-area

	// asset drawer on bottom right
	.asset-tray{

		// position
		position: fixed;
		inset: auto 0px 0px $leftColWidth;

		// box settings
		height: $assetTrayHeight;
		transition: left 0.3s ease;

	}// .asset-tray

}// .admin

</style>
