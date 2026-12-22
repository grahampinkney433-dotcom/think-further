<?php
/**
 * URL Assessor check: checks crawlable pagination links.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Pagination extends Tf_Assess_Check {

	public $name  = 'Crawlable pagination';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$pages = 0;
		foreach ( $ctx->internal_links() as $l ) {
			if ( $l['crawlable'] && preg_match( '#[?&](page|p|pg)=\d+|/page/\d+|/p\d+/?$#i', $l['abs'] ) ) {
				$pages++;
			}
		}
		$navs   = $ctx->q( '//*[contains(translate(@aria-label,"PAGINATION","pagination"),"pagination") or contains(@class,"pagination") or contains(@class,"pager")]' )->length;
		$rel    = $ctx->q( '//link[@rel="next"]|//a[@rel="next"]' )->length;
		$more   = self::text_has( $ctx, '/\b(load more|show more|view more)\b/i' );
		$found  = self::plural( $pages, 'page link' ) . ( $navs ? ' · pagination block' : '' ) . ( $rel ? ' · rel="next"' : '' ) . ( $more ? ' · "load more" button' : '' );
		if ( $pages ) {
			return self::r( 'pass', $found, '' );
		}
		if ( $navs || $more ) {
			return self::r( 'warn', $found, 'Paging seems to rely on JavaScript. Link each page with <a href> (for example ?page=2) so crawlers reach deeper items.' );
		}
		return self::r( 'info', $found, 'No pagination found: fine if everything is on one page.' );
	}
}
