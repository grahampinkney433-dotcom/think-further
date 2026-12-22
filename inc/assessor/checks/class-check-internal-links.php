<?php
/**
 * URL Assessor check: checks internal links.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Internal_Links extends Tf_Assess_Check {

	public $name  = 'Internal links';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$all   = $ctx->internal_links();
		$crawl = 0;
		$js    = 0;
		$nf    = 0;
		$uniq  = array();
		foreach ( $all as $l ) {
			if ( $l['crawlable'] ) {
				$crawl++;
				$uniq[ preg_replace( '/#.*$/', '', $l['abs'] ) ] = true;
				if ( false !== strpos( $l['rel'], 'nofollow' ) ) {
					$nf++;
				}
			}
		}
		foreach ( $ctx->links() as $l ) {
			if ( '' === $l['href'] || '#' === $l['href'] || preg_match( '#^javascript:#i', $l['href'] ) ) {
				$js++;
			}
		}
		$found = self::plural( count( $uniq ), 'unique internal link' ) . ( $nf ? ' · ' . $nf . ' nofollow' : '' ) . ( $js ? ' · ' . self::plural( $js, 'link' ) . ' with no real href' : '' );
		if ( count( $uniq ) < 5 ) {
			return self::r( 'fail', $found, 'Very few crawlable internal links. Link to related pages with <a href>.' );
		}
		if ( $nf > $crawl / 4 || $js > $crawl / 4 ) {
			return self::r( 'warn', $found, 'Avoid nofollow and JavaScript-only links between your own pages.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
