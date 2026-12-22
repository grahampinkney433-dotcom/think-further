<?php
/**
 * URL Assessor check: checks the site name, set with WebSite markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Site_Name extends Tf_Assess_Check {

	public $name  = 'Site name';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$name = '';
		foreach ( $ctx->nodes_of( array( 'WebSite' ) ) as $w ) {
			if ( ! empty( $w['name'] ) && is_string( $w['name'] ) ) {
				$name = $w['name'];
				break;
			}
		}
		$og    = (string) $ctx->meta( 'og:site_name' );
		$found = 'WebSite name: ' . ( $name ? self::q( $name, 40 ) : 'missing' ) . ' · og:site_name: ' . ( $og ? self::q( $og, 40 ) : 'missing' );
		if ( $name ) {
			return self::r( $og && strcasecmp( $og, $name ) ? 'warn' : 'pass', $found, $og && strcasecmp( $og, $name ) ? 'Use the same site name everywhere.' : '' );
		}
		return self::r( $og ? 'warn' : 'fail', $found, 'Add WebSite markup with your preferred site name on the home page.' );
	}
}
