<?php
/**
 * URL Assessor check: checks filter links that don't create crawl traps.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Facet_Links extends Tf_Assess_Check {

	public $name  = 'Filter links';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$param = array();
		$nofollow = 0;
		foreach ( $ctx->internal_links() as $l ) {
			$q = (string) parse_url( $l['abs'], PHP_URL_QUERY );
			if ( '' !== $q && ! preg_match( '/^(page|p|pg)=\d+$/i', $q ) ) {
				$param[ $l['abs'] ] = true;
				if ( false !== strpos( $l['rel'], 'nofollow' ) ) {
					$nofollow++;
				}
			}
		}
		$n      = count( $param );
		$robots = $ctx->robots();
		$blocks = false;
		if ( $robots && $n ) {
			$sample = array_keys( $param )[0];
			list( $ok ) = $robots->check( 'Googlebot', parse_url( $sample, PHP_URL_PATH ) . '?' . parse_url( $sample, PHP_URL_QUERY ) );
			$blocks     = ! $ok;
		}
		$found = self::plural( $n, 'crawlable parameter link' ) . ( $nofollow ? ' (' . $nofollow . ' nofollow)' : '' ) . ( $n ? ' · ' . ( $blocks ? 'blocked in robots.txt' : 'crawlable in robots.txt' ) : '' );
		if ( ! $n ) {
			return self::r( 'pass', $found, 'Filters don\'t produce crawlable parameter URLs here.' );
		}
		if ( $n > 15 && ! $blocks && $nofollow < $n / 2 ) {
			return self::r( 'warn', $found, 'Many filter combinations are crawlable. Keep only valuable combinations as static, indexable pages; block or canonicalise the rest.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
