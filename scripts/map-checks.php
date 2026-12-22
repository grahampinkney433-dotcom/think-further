<?php
/**
 * Map example labels to URL Assessor checks.
 *
 * Sets `assessable` and `check_id` on each label in data/examples/{sector}/{page}.json.
 * Labels not listed here stay `assessable: false` and show as "Manual check".
 * Re-run after re-importing the examples:  php scripts/map-checks.php
 *
 * @package ThinkFurther
 */

$root = dirname( __DIR__ );
$dir  = $root . '/data/examples';

// "sector/slug" => [ label number => check id ].
$map = array(
	'ecommerce/home-page'            => array( 1 => 'https-status', 2 => 'title-meta', 4 => 'nav-links', 6 => 'link-text', 7 => 'raw-html-content', 8 => 'delivery-returns-text', 12 => 'footer-policies', 13 => 'schema-org-website', 14 => 'robots-ai' ),
	'ecommerce/category-page'        => array( 1 => 'url-static', 2 => 'raw-html-content', 3 => 'title-meta-h1', 4 => 'breadcrumbs', 7 => 'facet-links', 9 => 'pagination', 13 => 'controls-accessible' ),
	'ecommerce/facet-page'           => array( 1 => 'url-static', 2 => 'breadcrumbs', 3 => 'title-h1', 10 => 'canonical-sitemap' ),
	'ecommerce/brand-page'           => array( 9 => 'schema-product-brand' ),
	'ecommerce/product-page'         => array( 1 => 'url-static', 2 => 'indexable', 3 => 'title-meta', 4 => 'headings', 5 => 'breadcrumbs', 6 => 'images', 7 => 'video', 8 => 'price-text', 9 => 'delivery-returns-text', 13 => 'data-table', 18 => 'rating-summary', 23 => 'controls-accessible', 24 => 'schema-product-consistency', 25 => 'performance-basics', 26 => 'footer-policies', 27 => 'toc-jump-links', 29 => 'hreflang' ),
	'ecommerce/buying-guide'         => array( 1 => 'url-static', 2 => 'title', 3 => 'byline-dates', 6 => 'numbered-steps', 7 => 'data-table', 11 => 'schema-article' ),
	'ecommerce/delivery-and-returns' => array( 1 => 'raw-html-content', 2 => 'last-updated', 4 => 'numbered-steps', 5 => 'data-table', 9 => 'schema-return-policy' ),
	'ecommerce/checkout-page'        => array( 1 => 'noindex-expected', 3 => 'controls-accessible' ),
	'saas/home-page'                 => array( 1 => 'https-status', 2 => 'title-meta', 3 => 'h1', 4 => 'nav-links', 5 => 'images', 9 => 'pricing-mention', 12 => 'schema-org-software', 13 => 'robots-ai' ),
	'saas/feature-page'              => array( 1 => 'url-static', 2 => 'raw-html-content', 3 => 'breadcrumbs', 4 => 'h1', 6 => 'numbered-steps', 11 => 'last-updated', 12 => 'schema-breadcrumb-software' ),
	'saas/solution-page'             => array( 1 => 'url-static', 2 => 'h1', 11 => 'indexable' ),
	'saas/audience-page'             => array( 1 => 'url-static', 2 => 'h1' ),
	'saas/integration-page'          => array( 1 => 'url-static', 3 => 'numbered-steps' ),
	'saas/pricing-page'              => array( 1 => 'indexable', 2 => 'pricing-in-html', 4 => 'currency-tax', 5 => 'data-table', 11 => 'last-updated', 12 => 'schema-offers-match' ),
	'saas/comparison-page'           => array( 1 => 'url-static', 2 => 'h1', 3 => 'byline-dates', 5 => 'data-table' ),
	'saas/case-study'                => array( 1 => 'url-static', 2 => 'h1', 9 => 'indexable' ),
	'saas/help-article'              => array( 1 => 'indexable', 2 => 'breadcrumbs', 3 => 'title', 4 => 'last-updated', 6 => 'numbered-steps', 7 => 'code-text' ),
	'publisher/home-page'            => array( 1 => 'site-name', 2 => 'nav-links', 8 => 'raw-html-content', 9 => 'schema-organization' ),
	'publisher/topic-hub-page'       => array( 1 => 'url-static', 2 => 'h1', 9 => 'pagination', 10 => 'schema-breadcrumb-collection' ),
	'publisher/article-page'         => array( 1 => 'url-static', 2 => 'indexable', 3 => 'breadcrumbs', 4 => 'headline-match', 5 => 'byline', 6 => 'dates', 7 => 'affiliate-disclosure', 9 => 'toc-jump-links', 11 => 'images', 15 => 'schema-article' ),
	'publisher/news-article'         => array( 1 => 'news-sitemap', 2 => 'headline-match', 3 => 'dates-timezone', 4 => 'byline', 10 => 'schema-newsarticle' ),
	'publisher/how-to-guide'         => array( 1 => 'url-static', 2 => 'title', 3 => 'byline', 6 => 'numbered-steps', 8 => 'video', 10 => 'schema-howto' ),
	'publisher/review-roundup'       => array( 1 => 'url-static', 4 => 'affiliate-disclosure', 8 => 'data-table', 12 => 'schema-review' ),
	'publisher/author-page'          => array( 1 => 'url-static', 4 => 'profile-links', 9 => 'last-updated', 10 => 'schema-profilepage' ),
);

$errors = 0;
$total  = 0;
foreach ( $map as $page => $labels ) {
	$file = $dir . '/' . $page . '.json';
	$data = json_decode( file_get_contents( $file ), true );
	$nums = array();
	foreach ( $data['labels'] as &$l ) {
		$nums[] = $l['number'];
		if ( isset( $labels[ $l['number'] ] ) ) {
			$id = $labels[ $l['number'] ];
			if ( ! is_file( $root . '/inc/assessor/checks/class-check-' . $id . '.php' ) ) {
				fwrite( STDERR, "$page #{$l['number']}: no check '$id'\n" );
				$errors++;
			}
			$l['assessable'] = true;
			$l['check_id']   = $id;
			$total++;
		} else {
			$l['assessable'] = false;
			$l['check_id']   = null;
		}
	}
	unset( $l );
	foreach ( array_keys( $labels ) as $n ) {
		if ( ! in_array( $n, $nums, true ) ) {
			fwrite( STDERR, "$page: no label #$n\n" );
			$errors++;
		}
	}
	file_put_contents( $file, json_encode( $data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . "\n" );
}
echo "Mapped $total labels to checks" . ( $errors ? ", $errors errors" : '' ) . ".\n";
exit( $errors ? 1 : 0 );
