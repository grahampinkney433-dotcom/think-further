<?php
/**
 * URL Assessor check: checks search and AI crawler access in robots.txt.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Robots_Ai extends Tf_Assess_Check {

	public $name  = 'Search and AI crawler access';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$robots = $ctx->robots();
		$code   = $ctx->robots_status();
		if ( ! $robots ) {
			return self::r( 'warn', 'robots.txt: ' . ( $code ? 'HTTP ' . $code : 'not reachable' ), 'We couldn\'t read robots.txt. If it keeps failing with a server error, Google treats the whole site as blocked.' );
		}
		if ( ! $robots->has_rules() ) {
			return self::r( 'pass', ( $code >= 400 ? 'No robots.txt (HTTP ' . $code . ')' : 'robots.txt has no rules' ) . ': every crawler may crawl this URL', 'That is a valid choice, but decide on purpose which AI crawlers you allow.' );
		}
		$path    = $ctx->robots_path();
		$blocked = array();
		$parts   = array();
		foreach ( tf_assess_agents() as $token => $info ) {
			list( $ok, $rule, $group ) = $robots->check( $token, $path );
			$parts[] = $token . ' ' . ( $ok ? 'allowed' : 'blocked' );
			if ( ! $ok ) {
				$blocked[ $info[1] ][] = $token;
			}
		}
		$found = implode( ' · ', $parts );
		if ( ! empty( $blocked['search'] ) ) {
			return self::r( 'fail', $found, implode( ' and ', $blocked['search'] ) . ' can\'t crawl this URL, so it can\'t rank in their results or in answers built on them.' );
		}
		if ( ! empty( $blocked['ai-search'] ) ) {
			return self::r( 'warn', $found, implode( ', ', $blocked['ai-search'] ) . ' can\'t crawl this URL, so it is unlikely to be cited in those AI search results. Check that this is deliberate.' );
		}
		$msg = ! empty( $blocked['training'] ) ? 'Training crawlers (' . implode( ', ', $blocked['training'] ) . ') are blocked: that doesn\'t affect search, and is your choice.' : '';
		return self::r( 'pass', $found, $msg );
	}
}
