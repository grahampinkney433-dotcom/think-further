<?php
/**
 * URL Assessor check: checks the XML sitemap is reachable and lists the URL.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Sitemap_Contains extends Tf_Assess_Check {

	public $name  = 'Listed in the XML sitemap';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$s = $ctx->sitemap();
		$checked = count( (array) $s['checked'] );
		if ( ! $checked ) {
			return self::r( 'warn', 'No sitemap found' . ( $s['error'] ? ' (' . $s['error'] . ')' : '' ), 'List a sitemap in robots.txt (Sitemap: https://…) and submit it in Search Console and Bing Webmaster Tools.' );
		}
		$found = self::plural( $checked, 'sitemap' ) . ' checked';
		if ( true === $s['found'] ) {
			return self::r( 'pass', $found . ' · URL listed', '' );
		}
		if ( null === $s['found'] ) {
			return self::r( 'info', $found . ' · couldn\'t check every child sitemap', 'Large sitemap index: we only read the first few sitemaps.' );
		}
		return self::r( 'warn', $found . ' · URL not listed', 'Add this URL to your XML sitemap (use the canonical URL).' );
	}
}
