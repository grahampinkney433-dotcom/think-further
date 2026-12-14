<?php
/**
 * Optimised Page Examples — core XML sitemap provider (/wp-sitemap-examples-1.xml).
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Register the provider once core sitemaps are available.
 */
function tf_ex_register_sitemap() {
	if ( ! function_exists( 'wp_register_sitemap_provider' ) || ! class_exists( 'WP_Sitemaps_Provider' ) ) {
		return;
	}
	if ( ! class_exists( 'TF_Examples_Sitemap_Provider' ) ) {
		/**
		 * Lists the hub, sector pages, example pages and the assessor.
		 */
		class TF_Examples_Sitemap_Provider extends WP_Sitemaps_Provider {
			/** Constructor. */
			public function __construct() {
				$this->name        = 'examples';
				$this->object_type = 'examples';
			}

			/**
			 * URL list.
			 *
			 * @param int    $page_num       Page.
			 * @param string $object_subtype Unused.
			 * @return array
			 */
			public function get_url_list( $page_num, $object_subtype = '' ) {
				if ( $page_num > 1 ) {
					return array();
				}
				$lastmod = gmdate( 'c', (int) @filemtime( tf_ex_data_dir() . '/index.json' ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
				$urls    = array(
					array( 'loc' => tf_ex_url(), 'lastmod' => $lastmod ),
					array( 'loc' => tf_ex_assess_url() ),
				);
				foreach ( tf_ex_sectors() as $s ) {
					$urls[] = array( 'loc' => tf_ex_url( $s['id'] ), 'lastmod' => $lastmod );
					foreach ( $s['pages'] as $p ) {
						$urls[] = array( 'loc' => tf_ex_url( $s['id'], $p['slug'] ), 'lastmod' => $lastmod );
					}
				}
				return $urls;
			}

			/**
			 * Max pages.
			 *
			 * @param string $object_subtype Unused.
			 * @return int
			 */
			public function get_max_num_pages( $object_subtype = '' ) {
				return 1;
			}
		}
	}
	wp_register_sitemap_provider( 'examples', new TF_Examples_Sitemap_Provider() );
}
add_action( 'init', 'tf_ex_register_sitemap' );
