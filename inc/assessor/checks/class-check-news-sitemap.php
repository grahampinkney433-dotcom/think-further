<?php
/**
 * URL Assessor check: checks a stable URL listed in a news sitemap.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_News_Sitemap extends Tf_Assess_Check {

	public $name  = 'News sitemap';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$s = $ctx->sitemap();
		$url = self::run_check( 'url-static', $xp, $ctx );
		if ( ! empty( $s['news'] ) ) {
			return self::r( 'fail' === $url['status'] ? 'warn' : 'pass', 'News sitemap found · ' . $url['found'] . ( true === $s['found'] ? ' · URL listed' : '' ), '' );
		}
		if ( true === $s['found'] ) {
			return self::r( 'warn', 'URL in a regular sitemap, no news sitemap · ' . $url['found'], 'Publishers should add a Google News sitemap with articles from the last two days.' );
		}
		return self::r( 'fail', 'No news sitemap found · ' . $url['found'], 'Add a Google News sitemap and list it in robots.txt.' );
	}
}
