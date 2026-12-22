<?php
/**
 * URL Assessor: base class for checks.
 *
 * A check has an id (matching its file, checks/class-check-{id}.php), the
 * page types it applies to, and run() returning
 * [ 'status' => pass|warn|fail|info|manual|error, 'found' => string, 'message' => string ].
 *
 * "pass" is only returned for something the check actually verified in the
 * fetched HTML or files. When it can't tell, it returns "info" or "warn".
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

abstract class Tf_Assess_Check {

	/** @var string */
	public $id = '';
	/** @var string Short name, used when the check runs as a technical check. */
	public $name = '';
	/** @var string[] Page keys ("ecommerce-product"), page types ("product") or "*". */
	public $applies_to = array( '*' );
	/** @var string Badge used when the check runs as a technical check, not tied to a label. */
	public $badge = 'practice';

	/**
	 * @return array{status:string,found:string,message:string}
	 */
	abstract public function run( DOMXPath $xp, Tf_Assess_Context $ctx );

	public function applies( Tf_Assess_Context $ctx ) {
		return in_array( '*', $this->applies_to, true )
			|| in_array( $ctx->page_type, $this->applies_to, true )
			|| in_array( $ctx->page_key, $this->applies_to, true );
	}

	protected static function r( $status, $found, $message ) {
		return array(
			'status'  => $status,
			'found'   => (string) $found,
			'message' => (string) $message,
		);
	}

	/** Worst of several statuses (fail > warn > pass > info). */
	protected static function worst( array $statuses ) {
		foreach ( array( 'error', 'fail', 'warn', 'pass', 'info', 'manual' ) as $s ) {
			if ( in_array( $s, $statuses, true ) ) {
				return $s;
			}
		}
		return 'info';
	}

	/** Combine results from other checks into one. */
	protected static function combine( array $results ) {
		$statuses = array_column( $results, 'status' );
		$found    = array_filter( array_column( $results, 'found' ), 'strlen' );
		$messages = array_filter( array_column( $results, 'message' ), 'strlen' );
		return self::r( self::worst( $statuses ), implode( ' · ', $found ), implode( ' ', $messages ) );
	}

	protected static function q( $s, $max = 90 ) {
		return '"' . Tf_Assess_Context::cut( $s, $max ) . '"';
	}

	protected static function plural( $n, $one, $many = null ) {
		return number_format( $n ) . ' ' . ( 1 === (int) $n ? $one : ( $many ? $many : $one . 's' ) );
	}

	/** Regex test against the page's visible text. */
	protected static function text_has( Tf_Assess_Context $ctx, $regex ) {
		return (bool) preg_match( $regex, $ctx->text() );
	}

	/** Visible text snippet around the first match of $regex. */
	protected static function snippet( Tf_Assess_Context $ctx, $regex, $max = 80 ) {
		if ( preg_match( $regex, $ctx->text(), $m, PREG_OFFSET_CAPTURE ) ) {
			$text  = $ctx->text();
			$start = max( 0, $m[0][1] - 24 );
			if ( $start > 0 ) {
				$space = strpos( $text, ' ', $start );
				$start = false !== $space && $space < $m[0][1] ? $space + 1 : $m[0][1];
			}
			return Tf_Assess_Context::cut( substr( $text, $start, 240 ), $max );
		}
		return '';
	}

	/** Regex for a price: "£59", "59,00 €", "$1,299.00", "USD 49". */
	protected static function price_regex() {
		return '/(?:[£$€¥₹]|\b(?:GBP|USD|EUR|AUD|CAD|CHF|JPY|SEK|NOK|DKK|INR)\b)\s?\d[\d.,]*|\d[\d.,]*\s?(?:[£$€]|\b(?:GBP|USD|EUR)\b)/u';
	}

	/** Load another check by id and run it (used by combined checks). */
	protected static function run_check( $id, DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$check = Tf_Assess_Registry::get( $id );
		return $check ? $check->run( $xp, $ctx ) : self::r( 'error', '', 'Missing check ' . $id . '.' );
	}
}

/**
 * Base for structured-data checks: list the types you expect and their
 * required and recommended properties.
 */
abstract class Tf_Assess_Schema_Check extends Tf_Assess_Check {

	public $badge = 'google-guidance';

	/**
	 * @return array[] Each: [ 'label' => 'Product', 'types' => [...], 'required' => [...], 'recommended' => [...] ].
	 *                Property names may use dots ("offers.price") and "a|b" for alternatives.
	 */
	abstract protected function expect( Tf_Assess_Context $ctx );

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$invalid = count( array_filter( $ctx->jsonld_blocks(), function ( $b ) {
			return ! $b['ok'];
		} ) );
		$statuses = array();
		$found    = array();
		$messages = array();
		foreach ( $this->expect( $ctx ) as $e ) {
			$nodes = $ctx->nodes_of( $e['types'] );
			if ( ! $nodes ) {
				$statuses[] = isset( $e['missing'] ) ? $e['missing'] : 'fail';
				$found[]    = $e['label'] . ': not found';
				$messages[] = 'Add ' . $e['label'] . ' markup in JSON-LD.';
				continue;
			}
			// Use the most complete node of that type.
			$best     = null;
			$best_gap = PHP_INT_MAX;
			foreach ( $nodes as $n ) {
				$gap = count( self::missing( $n, $e['required'], $ctx ) ) * 10 + count( self::missing( $n, isset( $e['recommended'] ) ? $e['recommended'] : array(), $ctx ) );
				if ( $gap < $best_gap ) {
					$best_gap = $gap;
					$best     = $n;
				}
			}
			$req = self::missing( $best, $e['required'], $ctx );
			$rec = self::missing( $best, isset( $e['recommended'] ) ? $e['recommended'] : array(), $ctx );
			$t   = implode( '/', Tf_Assess_Context::types_of( $best ) );
			if ( $req ) {
				$statuses[] = 'warn';
				$found[]    = $t . ' missing ' . implode( ', ', $req );
				$messages[] = $e['label'] . ' needs ' . implode( ', ', $req ) . '.';
			} else {
				$statuses[] = 'pass';
				$found[]    = $t . ( $rec ? ' (no ' . implode( ', ', $rec ) . ')' : ' with all checked properties' );
				if ( $rec ) {
					$messages[] = 'Consider adding ' . implode( ', ', $rec ) . ' to ' . $e['label'] . '.';
				}
			}
			if ( isset( $e['extra'] ) && is_callable( $e['extra'] ) ) {
				$x = call_user_func( $e['extra'], $best, $ctx );
				if ( $x ) {
					$statuses[] = $x['status'];
					if ( '' !== $x['found'] ) {
						$found[] = $x['found'];
					}
					if ( '' !== $x['message'] ) {
						$messages[] = $x['message'];
					}
				}
			}
		}
		if ( $invalid ) {
			$statuses[] = 'warn';
			$found[]    = self::plural( $invalid, 'JSON-LD block' ) . ' could not be parsed';
			$messages[] = 'Fix the invalid JSON-LD: search engines ignore blocks they cannot parse.';
		}
		return self::r( self::worst( $statuses ), implode( ' · ', $found ), implode( ' ', $messages ) );
	}

	/** Property paths missing from a node. */
	public static function missing( $node, array $props, Tf_Assess_Context $ctx ) {
		$out = array();
		foreach ( $props as $p ) {
			$ok = false;
			foreach ( explode( '|', $p ) as $alt ) {
				if ( self::has_path( $node, explode( '.', $alt ), $ctx ) ) {
					$ok = true;
					break;
				}
			}
			if ( ! $ok ) {
				$out[] = str_replace( '|', ' or ', $p );
			}
		}
		return $out;
	}

	/** Follows a dotted path through objects, arrays of objects and @id references. */
	public static function has_path( $v, array $path, Tf_Assess_Context $ctx ) {
		if ( ! $path ) {
			return null !== $v && '' !== $v && array() !== $v;
		}
		if ( ! is_array( $v ) ) {
			return false;
		}
		if ( isset( $v['@id'] ) && count( $v ) === 1 ) {
			$v = self::resolve( $v['@id'], $ctx );
			if ( ! $v ) {
				return false;
			}
		}
		if ( array_keys( $v ) === range( 0, count( $v ) - 1 ) ) {
			foreach ( $v as $item ) {
				if ( self::has_path( $item, $path, $ctx ) ) {
					return true;
				}
			}
			return false;
		}
		$key = array_shift( $path );
		return array_key_exists( $key, $v ) && self::has_path( $v[ $key ], $path, $ctx );
	}

	public static function resolve( $id, Tf_Assess_Context $ctx ) {
		foreach ( $ctx->nodes() as $n ) {
			if ( isset( $n['@id'] ) && $n['@id'] === $id ) {
				return $n;
			}
		}
		return null;
	}

	/** Organisation types Google accepts for site-level markup. */
	public static function org_types() {
		return array( 'Organization', 'Corporation', 'OnlineStore', 'OnlineBusiness', 'NewsMediaOrganization', 'LocalBusiness', 'Store', 'ClothingStore', 'EducationalOrganization', 'NGO', 'SportsOrganization', 'MedicalOrganization' );
	}

	public static function article_types() {
		return array( 'Article', 'NewsArticle', 'BlogPosting', 'TechArticle', 'Report', 'ScholarlyArticle', 'AnalysisNewsArticle', 'ReportageNewsArticle', 'OpinionNewsArticle', 'ReviewNewsArticle', 'LiveBlogPosting', 'SocialMediaPosting' );
	}

	public static function software_types() {
		return array( 'SoftwareApplication', 'WebApplication', 'MobileApplication' );
	}
}
