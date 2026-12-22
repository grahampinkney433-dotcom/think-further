<?php
/**
 * URL Assessor check: checks HTTPS, status code, redirects and response time.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Https_Status extends Tf_Assess_Check {

	public $name  = 'HTTPS, status and redirects';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$status = $ctx->status();
		$https  = 0 === stripos( $ctx->url(), 'https://' );
		$hops   = count( $ctx->bundle['redirects'] );
		$ms     = (int) $ctx->bundle['time_ms'];
		$found  = $status . ( $https ? ' over HTTPS' : ' over plain HTTP' ) . ' · ' . self::plural( $hops, 'redirect' ) . ' · ' . number_format( $ms ) . ' ms';
		if ( $hops ) {
			$chain = array();
			foreach ( $ctx->bundle['redirects'] as $r ) {
				$chain[] = $r['status'];
			}
			$found .= ' (' . implode( ' → ', $chain ) . ' → ' . $status . ')';
		}
		if ( 200 !== $status ) {
			return self::r( 'fail', $found, 'The page should answer 200 OK. Search engines and AI crawlers drop pages that return errors.' );
		}
		if ( ! $https ) {
			return self::r( 'fail', $found, 'Serve the page over HTTPS and redirect HTTP to it.' );
		}
		if ( $hops > 1 ) {
			return self::r( 'warn', $found, 'Link straight to the final URL: each extra redirect slows crawlers and visitors.' );
		}
		if ( $ms > 1500 ) {
			return self::r( 'warn', $found, 'The server took over 1.5 seconds to send the page. Check hosting and caching.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
