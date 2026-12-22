<?php
/**
 * URL Assessor check: checks a clean, static, descriptive URL.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Url_Static extends Tf_Assess_Check {

	public $name  = 'Clean, static URL';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$p     = parse_url( $ctx->url() );
		$path  = isset( $p['path'] ) ? $p['path'] : '/';
		$query = isset( $p['query'] ) ? $p['query'] : '';
		$found = Tf_Assess_Context::cut( $path . ( $query ? '?' . $query : '' ), 100 );
		$issues = array();
		$bad    = false;
		if ( preg_match( '/(^|&)(sid|sessionid|jsessionid|phpsessid|session)=/i', $query ) || preg_match( '/;jsessionid=/i', $path ) ) {
			$issues[] = 'a session ID in the URL';
			$bad      = true;
		} elseif ( '' !== $query ) {
			$issues[] = 'query parameters (' . Tf_Assess_Context::cut( $query, 40 ) . ')';
		}
		if ( preg_match( '/[A-Z]/', $path ) ) {
			$issues[] = 'capital letters';
		}
		if ( false !== strpos( $path, '_' ) ) {
			$issues[] = 'underscores rather than hyphens';
		}
		if ( preg_match( '/\.(php|aspx?|jsp|cfm)$/i', $path ) ) {
			$issues[] = 'a technology file extension';
		}
		$segments = array_values( array_filter( explode( '/', $path ), 'strlen' ) );
		$last     = $segments ? end( $segments ) : '';
		if ( '' !== $last && preg_match( '/^[\d_-]+$/', $last ) ) {
			$issues[] = 'an ID with no words';
		}
		if ( strlen( $path ) > 115 ) {
			$issues[] = 'more than 115 characters';
		}
		if ( $bad ) {
			return self::r( 'fail', $found, 'The URL has ' . implode( ', ', $issues ) . '. Use one stable URL per page.' );
		}
		if ( $issues ) {
			return self::r( 'warn', $found, 'The URL has ' . implode( ', ', $issues ) . '. Short, lower-case words separated by hyphens are easiest to read and share.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
