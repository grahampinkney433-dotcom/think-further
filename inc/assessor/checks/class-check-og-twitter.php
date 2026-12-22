<?php
/**
 * URL Assessor check: checks Open Graph and Twitter card tags.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Og_Twitter extends Tf_Assess_Check {

	public $name  = 'Open Graph and Twitter cards';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$want    = array( 'og:title', 'og:description', 'og:image', 'og:url', 'og:type', 'twitter:card' );
		$missing = array();
		foreach ( $want as $w ) {
			if ( null === $ctx->meta( $w ) || '' === $ctx->meta( $w ) ) {
				$missing[] = $w;
			}
		}
		$have  = count( $want ) - count( $missing );
		$found = $have . ' of ' . count( $want ) . ' tags' . ( $missing ? ' · missing ' . implode( ', ', $missing ) : '' );
		if ( ! $have ) {
			return self::r( 'fail', $found, 'Add Open Graph tags so links shared in chats, social apps and some AI tools show a proper title, image and summary.' );
		}
		if ( $missing ) {
			return self::r( 'warn', $found, 'Add the missing tags.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
