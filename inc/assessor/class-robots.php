<?php
/**
 * URL Assessor: a robots.txt parser that follows RFC 9309 (Robots Exclusion Protocol)
 * as Google documents it: groups by user agent, the most specific matching
 * user-agent group wins (falling back to "*"), and the longest matching rule
 * wins, with "allow" winning a tie. Supports "*" and "$" in paths.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Robots {

	/** @var array<string, array> user-agent token (lower case) => rules [[type, path]]. */
	private $groups = array();
	/** @var string[] Sitemap URLs. */
	public $sitemaps = array();

	public function __construct( $body ) {
		$body    = preg_replace( '/^\xEF\xBB\xBF/', '', (string) $body );
		$agents  = array();
		$in_rules = false;
		foreach ( preg_split( '/\r\n|\r|\n/', $body ) as $line ) {
			$line = trim( preg_replace( '/#.*$/', '', $line ) );
			if ( '' === $line || false === strpos( $line, ':' ) ) {
				continue;
			}
			list( $key, $value ) = array_map( 'trim', explode( ':', $line, 2 ) );
			$key = strtolower( $key );
			if ( 'user-agent' === $key ) {
				if ( $in_rules ) {
					$agents   = array();
					$in_rules = false;
				}
				$token          = strtolower( $value );
				$agents[]       = $token;
				if ( ! isset( $this->groups[ $token ] ) ) {
					$this->groups[ $token ] = array();
				}
			} elseif ( 'allow' === $key || 'disallow' === $key ) {
				$in_rules = true;
				foreach ( $agents as $a ) {
					$this->groups[ $a ][] = array( $key, $value );
				}
			} elseif ( 'sitemap' === $key && '' !== $value ) {
				$this->sitemaps[] = $value;
			}
		}
	}

	/** The group token used for $agent ('*' fallback), or null when none applies. */
	public function group_for( $agent ) {
		$agent = strtolower( $agent );
		if ( isset( $this->groups[ $agent ] ) ) {
			return $agent;
		}
		return isset( $this->groups['*'] ) ? '*' : null;
	}

	/**
	 * Is $path allowed for $agent?
	 *
	 * @return array [ bool allowed, string|null matched rule, string|null group ]
	 */
	public function check( $agent, $path ) {
		$group = $this->group_for( $agent );
		if ( null === $group ) {
			return array( true, null, null );
		}
		$best     = null;
		$best_len = -1;
		$allowed  = true;
		foreach ( $this->groups[ $group ] as $rule ) {
			list( $type, $pattern ) = $rule;
			if ( '' === $pattern ) {
				continue; // "Disallow:" with no path allows everything.
			}
			if ( self::matches( $pattern, $path ) ) {
				$len = strlen( $pattern );
				if ( $len > $best_len || ( $len === $best_len && 'allow' === $type ) ) {
					$best_len = $len;
					$best     = ucfirst( $type ) . ': ' . $pattern;
					$allowed  = 'allow' === $type;
				}
			}
		}
		return array( $allowed, $best, $group );
	}

	public static function matches( $pattern, $path ) {
		$anchored = '$' === substr( $pattern, -1 );
		if ( $anchored ) {
			$pattern = substr( $pattern, 0, -1 );
		}
		$regex = '';
		foreach ( explode( '*', $pattern ) as $i => $part ) {
			$regex .= ( $i ? '.*' : '' ) . preg_quote( self::norm( $part ), '#' );
		}
		return (bool) preg_match( '#^' . $regex . ( $anchored ? '$' : '' ) . '#', self::norm( $path ) );
	}

	/** Normalise percent-encoding so "/caf%C3%A9" and "/café" compare equal. */
	private static function norm( $s ) {
		return preg_replace_callback( '/[^\x21-\x7E]/', function ( $m ) {
			return rawurlencode( $m[0] );
		}, rawurldecode( $s ) );
	}

	public function has_rules() {
		return ! empty( $this->groups );
	}
}
