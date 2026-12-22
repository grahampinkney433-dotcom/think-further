<?php
/**
 * URL Assessor: everything the checks know about one fetched page.
 *
 * Built from a "bundle" (the fetcher's output, or a test fixture). This class
 * is plain PHP with no WordPress calls, so the check library can be tested
 * on its own. Fetched HTML is only parsed with DOMDocument: it is never
 * rendered and its scripts are never run.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Context {

	/** @var array Raw bundle. */
	public $bundle;
	/** @var DOMDocument */
	public $doc;
	/** @var DOMXPath */
	public $xp;
	/** @var string Page key, e.g. "ecommerce-product". */
	public $page_key;
	/** @var string Page type, e.g. "product". */
	public $page_type;
	/** @var string Sector id. */
	public $sector;

	private $cache = array();

	public function __construct( array $bundle, $sector = '', $page_type = '' ) {
		$this->bundle    = $bundle + array(
			'url'       => '',
			'final_url' => '',
			'status'    => 0,
			'headers'   => array(),
			'redirects' => array(),
			'time_ms'   => 0,
			'body'      => '',
			'truncated' => false,
			'robots'    => array( 'status' => 0, 'body' => '' ),
			'llms'      => array( 'status' => 0, 'body' => '', 'type' => '' ),
			'sitemap'   => array( 'checked' => array(), 'found' => null, 'news' => false, 'error' => '' ),
		);
		if ( '' === $this->bundle['final_url'] ) {
			$this->bundle['final_url'] = $this->bundle['url'];
		}
		$this->sector    = $sector;
		$this->page_type = $page_type;
		$this->page_key  = $sector . '-' . $page_type;

		$this->doc = new DOMDocument();
		$html      = (string) $this->bundle['body'];
		$html      = $this->to_utf8( $html );
		$prev      = libxml_use_internal_errors( true );
		if ( '' !== trim( $html ) ) {
			$this->doc->loadHTML( '<?xml encoding="UTF-8">' . $html, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING | LIBXML_COMPACT );
		}
		libxml_clear_errors();
		libxml_use_internal_errors( $prev );
		$this->xp = new DOMXPath( $this->doc );
	}

	/* ------------------------------------------------------------------
	 * Response
	 * ---------------------------------------------------------------- */

	public function url() {
		return (string) $this->bundle['final_url'];
	}

	public function status() {
		return (int) $this->bundle['status'];
	}

	/** Lower-cased response header, or '' (multiple values joined with ", "). */
	public function header( $name ) {
		$name = strtolower( $name );
		foreach ( (array) $this->bundle['headers'] as $k => $v ) {
			if ( strtolower( $k ) === $name ) {
				return is_array( $v ) ? implode( ', ', $v ) : (string) $v;
			}
		}
		return '';
	}

	public function html_bytes() {
		return strlen( (string) $this->bundle['body'] );
	}

	private function to_utf8( $html ) {
		$charset = '';
		if ( preg_match( '/charset=["\']?([\w-]+)/i', $this->header( 'content-type' ), $m ) ) {
			$charset = $m[1];
		} elseif ( preg_match( '/<meta[^>]+charset=["\']?([\w-]+)/i', substr( $html, 0, 4096 ), $m ) ) {
			$charset = $m[1];
		}
		$charset = strtoupper( $charset );
		if ( $charset && 'UTF-8' !== $charset && 'UTF8' !== $charset && function_exists( 'mb_convert_encoding' ) ) {
			$converted = @mb_convert_encoding( $html, 'UTF-8', $charset ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			if ( false !== $converted ) {
				return $converted;
			}
		}
		return $html;
	}

	/* ------------------------------------------------------------------
	 * DOM helpers
	 * ---------------------------------------------------------------- */

	/** @return DOMNodeList */
	public function q( $xpath, $context = null ) {
		$r = $context ? $this->xp->query( $xpath, $context ) : $this->xp->query( $xpath );
		return $r ? $r : new DOMNodeList();
	}

	/** Collapse whitespace and trim. */
	public static function clean( $s ) {
		return trim( preg_replace( '/\s+/u', ' ', (string) $s ) );
	}

	public static function len( $s ) {
		return function_exists( 'mb_strlen' ) ? mb_strlen( $s, 'UTF-8' ) : strlen( $s );
	}

	public static function cut( $s, $max = 120 ) {
		$s = self::clean( $s );
		if ( self::len( $s ) <= $max ) {
			return $s;
		}
		return rtrim( function_exists( 'mb_substr' ) ? mb_substr( $s, 0, $max - 1, 'UTF-8' ) : substr( $s, 0, $max - 1 ) ) . '…';
	}

	public function title() {
		$n = $this->q( '//head/title' );
		if ( ! $n->length ) {
			$n = $this->q( '//title' );
		}
		return $n->length ? self::clean( $n->item( 0 )->textContent ) : null;
	}

	public function title_count() {
		return $this->q( '//title' )->length;
	}

	/** Content of <meta name|property=...>, or null. */
	public function meta( $name ) {
		$name = strtolower( $name );
		foreach ( $this->q( '//meta[@name or @property]' ) as $m ) {
			$k = strtolower( $m->getAttribute( 'name' ) ? $m->getAttribute( 'name' ) : $m->getAttribute( 'property' ) );
			if ( $k === $name ) {
				return self::clean( $m->getAttribute( 'content' ) );
			}
		}
		return null;
	}

	/** @return string[] Text of each H1..H6 of the given level. */
	public function headings( $level ) {
		$out = array();
		foreach ( $this->q( '//h' . (int) $level ) as $h ) {
			$out[] = self::clean( $h->textContent );
		}
		return $out;
	}

	/** Visible text of the body, without scripts, styles, templates or noscript. */
	public function text() {
		if ( isset( $this->cache['text'] ) ) {
			return $this->cache['text'];
		}
		$body = $this->q( '//body' );
		if ( ! $body->length ) {
			return $this->cache['text'] = '';
		}
		$parts = array();
		$this->collect_text( $body->item( 0 ), $parts );
		return $this->cache['text'] = self::clean( implode( '', $parts ) );
	}

	/** Walks the DOM, skipping hidden and non-content elements, with spaces around blocks. */
	private function collect_text( DOMNode $node, array &$parts ) {
		static $skip  = array( 'script' => 1, 'style' => 1, 'noscript' => 1, 'template' => 1, 'svg' => 1, 'iframe' => 1, 'head' => 1 );
		static $block = array( 'p' => 1, 'div' => 1, 'li' => 1, 'ul' => 1, 'ol' => 1, 'td' => 1, 'th' => 1, 'tr' => 1, 'table' => 1, 'section' => 1, 'article' => 1, 'header' => 1, 'footer' => 1, 'nav' => 1, 'aside' => 1, 'main' => 1, 'h1' => 1, 'h2' => 1, 'h3' => 1, 'h4' => 1, 'h5' => 1, 'h6' => 1, 'br' => 1, 'dt' => 1, 'dd' => 1, 'figcaption' => 1, 'blockquote' => 1, 'label' => 1, 'button' => 1, 'option' => 1, 'summary' => 1, 'details' => 1, 'form' => 1, 'fieldset' => 1, 'legend' => 1, 'pre' => 1, 'hr' => 1, 'span' => 0, 'a' => 0 );
		foreach ( $node->childNodes as $child ) {
			if ( XML_TEXT_NODE === $child->nodeType || XML_CDATA_SECTION_NODE === $child->nodeType ) {
				$parts[] = $child->nodeValue;
				continue;
			}
			if ( XML_ELEMENT_NODE !== $child->nodeType ) {
				continue;
			}
			$name = strtolower( $child->nodeName );
			if ( isset( $skip[ $name ] ) || $child->hasAttribute( 'hidden' ) || 'true' === $child->getAttribute( 'aria-hidden' ) ) {
				continue;
			}
			$is_block = ! empty( $block[ $name ] );
			if ( $is_block ) {
				$parts[] = ' ';
			}
			$this->collect_text( $child, $parts );
			if ( $is_block ) {
				$parts[] = ' ';
			}
		}
	}

	public function word_count() {
		$t = $this->text();
		if ( '' === $t ) {
			return 0;
		}
		return count( preg_split( '/\s+/u', $t ) );
	}

	/** Absolute URL for an href relative to the page (or <base>). */
	public function absolutise( $href ) {
		$href = trim( (string) $href );
		if ( '' === $href ) {
			return '';
		}
		if ( preg_match( '#^[a-z][a-z0-9+.-]*:#i', $href ) ) {
			return $href;
		}
		$base = $this->url();
		$b    = $this->q( '//base[@href]' );
		if ( $b->length ) {
			$bh = trim( $b->item( 0 )->getAttribute( 'href' ) );
			if ( preg_match( '#^https?://#i', $bh ) ) {
				$base = $bh;
			}
		}
		$p = parse_url( $base );
		if ( empty( $p['scheme'] ) || empty( $p['host'] ) ) {
			return $href;
		}
		$origin = $p['scheme'] . '://' . $p['host'] . ( isset( $p['port'] ) ? ':' . $p['port'] : '' );
		if ( 0 === strpos( $href, '//' ) ) {
			return $p['scheme'] . ':' . $href;
		}
		if ( '#' === $href[0] ) {
			return preg_replace( '/#.*$/', '', $base ) . $href;
		}
		if ( '?' === $href[0] ) {
			return $origin . ( isset( $p['path'] ) ? $p['path'] : '/' ) . $href;
		}
		if ( '/' === $href[0] ) {
			return $origin . self::remove_dots( $href );
		}
		$dir = isset( $p['path'] ) ? preg_replace( '#/[^/]*$#', '/', $p['path'] ) : '/';
		return $origin . self::remove_dots( $dir . $href );
	}

	private static function remove_dots( $path ) {
		$q    = '';
		$cut  = strcspn( $path, '?#' );
		$q    = substr( $path, $cut );
		$path = substr( $path, 0, $cut );
		$out  = array();
		foreach ( explode( '/', $path ) as $seg ) {
			if ( '..' === $seg ) {
				array_pop( $out );
			} elseif ( '.' !== $seg ) {
				$out[] = $seg;
			}
		}
		$r = implode( '/', $out );
		return ( '' === $r || '/' !== $r[0] ? '/' . ltrim( $r, '/' ) : $r ) . $q;
	}

	public function host() {
		return strtolower( (string) parse_url( $this->url(), PHP_URL_HOST ) );
	}

	/** Hosts count as the same site with or without "www.". */
	public function same_site( $url ) {
		$h = strtolower( (string) parse_url( $url, PHP_URL_HOST ) );
		return '' !== $h && preg_replace( '/^www\./', '', $h ) === preg_replace( '/^www\./', '', $this->host() );
	}

	/**
	 * Every <a> element as [href (raw), abs, text, rel, crawlable, internal, node].
	 * Crawlable means a real href that isn't javascript:, mailto: or a bare #.
	 */
	public function links() {
		if ( isset( $this->cache['links'] ) ) {
			return $this->cache['links'];
		}
		$out = array();
		foreach ( $this->q( '//body//a' ) as $a ) {
			$href = trim( $a->getAttribute( 'href' ) );
			$abs  = $this->absolutise( $href );
			$ok   = '' !== $href && '#' !== $href[0] && ! preg_match( '#^(javascript|mailto|tel|data):#i', $href );
			$text = self::clean( $a->textContent );
			if ( '' === $text ) {
				$text = self::clean( $a->getAttribute( 'aria-label' ) );
			}
			if ( '' === $text ) {
				foreach ( $this->q( './/img[@alt]', $a ) as $img ) {
					$text = self::clean( $img->getAttribute( 'alt' ) );
					break;
				}
			}
			$out[] = array(
				'href'      => $href,
				'abs'       => $abs,
				'text'      => $text,
				'rel'       => strtolower( $a->getAttribute( 'rel' ) ),
				'crawlable' => $ok && (bool) preg_match( '#^https?://#i', $abs ),
				'internal'  => $ok && $this->same_site( $abs ),
				'node'      => $a,
			);
		}
		return $this->cache['links'] = $out;
	}

	public function internal_links() {
		return array_values( array_filter( $this->links(), function ( $l ) {
			return $l['internal'];
		} ) );
	}

	/* ------------------------------------------------------------------
	 * Structured data
	 * ---------------------------------------------------------------- */

	/**
	 * JSON-LD blocks: [ 'ok' => bool, 'error' => string, 'data' => mixed ].
	 */
	public function jsonld_blocks() {
		if ( isset( $this->cache['jsonld'] ) ) {
			return $this->cache['jsonld'];
		}
		$out = array();
		foreach ( $this->q( '//script[@type]' ) as $s ) {
			if ( 'application/ld+json' !== strtolower( trim( $s->getAttribute( 'type' ) ) ) ) {
				continue;
			}
			$raw  = trim( $s->textContent );
			$raw  = preg_replace( '/^\s*<!--|-->\s*$/', '', $raw );
			$data = json_decode( $raw, true );
			$out[] = array(
				'ok'    => JSON_ERROR_NONE === json_last_error() && null !== $data,
				'error' => JSON_ERROR_NONE === json_last_error() ? '' : json_last_error_msg(),
				'data'  => $data,
			);
		}
		return $this->cache['jsonld'] = $out;
	}

	/** Every JSON-LD node with an @type, flattened through @graph and nesting. */
	public function nodes() {
		if ( isset( $this->cache['nodes'] ) ) {
			return $this->cache['nodes'];
		}
		$nodes = array();
		$walk  = function ( $v ) use ( &$walk, &$nodes ) {
			if ( ! is_array( $v ) ) {
				return;
			}
			if ( isset( $v['@type'] ) ) {
				$nodes[] = $v;
			}
			foreach ( $v as $child ) {
				if ( is_array( $child ) ) {
					$walk( $child );
				}
			}
		};
		foreach ( $this->jsonld_blocks() as $b ) {
			if ( $b['ok'] ) {
				$walk( $b['data'] );
			}
		}
		return $this->cache['nodes'] = $nodes;
	}

	/** @return string[] Types of a node. */
	public static function types_of( $node ) {
		$t = isset( $node['@type'] ) ? $node['@type'] : array();
		$t = is_array( $t ) ? $t : array( $t );
		return array_map( function ( $x ) {
			return preg_replace( '#^(https?://)?schema\.org/#i', '', (string) $x );
		}, $t );
	}

	/** All distinct types on the page. */
	public function types() {
		$all = array();
		foreach ( $this->nodes() as $n ) {
			foreach ( self::types_of( $n ) as $t ) {
				$all[ $t ] = true;
			}
		}
		return array_keys( $all );
	}

	/** Nodes whose type is one of $types. */
	public function nodes_of( array $types ) {
		$out = array();
		foreach ( $this->nodes() as $n ) {
			if ( array_intersect( self::types_of( $n ), $types ) ) {
				$out[] = $n;
			}
		}
		return $out;
	}

	/* ------------------------------------------------------------------
	 * robots.txt, llms.txt, sitemap
	 * ---------------------------------------------------------------- */

	/** @return Tf_Assess_Robots|null Null when robots.txt couldn't be read. */
	public function robots() {
		if ( array_key_exists( 'robots', $this->cache ) ) {
			return $this->cache['robots'];
		}
		$r = $this->bundle['robots'];
		if ( (int) $r['status'] >= 200 && (int) $r['status'] < 300 ) {
			return $this->cache['robots'] = new Tf_Assess_Robots( (string) $r['body'] );
		}
		if ( (int) $r['status'] >= 400 && (int) $r['status'] < 500 ) {
			return $this->cache['robots'] = new Tf_Assess_Robots( '' ); // No robots.txt: everything allowed.
		}
		return $this->cache['robots'] = null;
	}

	public function robots_status() {
		return (int) $this->bundle['robots']['status'];
	}

	/** Path + query of the final URL, as robots.txt rules see it. */
	public function robots_path() {
		$p    = parse_url( $this->url() );
		$path = isset( $p['path'] ) && '' !== $p['path'] ? $p['path'] : '/';
		return $path . ( isset( $p['query'] ) ? '?' . $p['query'] : '' );
	}

	/** All robots directives that apply to Google: meta robots, meta googlebot, X-Robots-Tag. */
	public function robots_directives() {
		$d = array();
		foreach ( array( 'robots', 'googlebot' ) as $n ) {
			$v = $this->meta( $n );
			if ( null !== $v ) {
				$d[] = $v;
			}
		}
		$h = $this->header( 'x-robots-tag' );
		if ( '' !== $h ) {
			foreach ( explode( ',', $h ) as $part ) {
				$part = trim( $part );
				// "otherbot: noindex" applies only to that bot; keep Googlebot's and the unnamed ones.
				if ( preg_match( '/^([a-z0-9_-]+)\s*:/i', $part, $m ) && 'unavailable_after' !== strtolower( $m[1] ) ) {
					if ( 'googlebot' !== strtolower( $m[1] ) ) {
						continue;
					}
					$part = trim( substr( $part, strlen( $m[0] ) ) );
				}
				$d[] = $part;
			}
		}
		return strtolower( implode( ', ', $d ) );
	}

	public function is_noindex() {
		return (bool) preg_match( '/\b(noindex|none)\b/', $this->robots_directives() );
	}

	/** rel=canonical URLs from the HTML and the Link header. */
	public function canonicals() {
		$out = array();
		foreach ( $this->q( '//link[@rel]' ) as $l ) {
			if ( in_array( 'canonical', preg_split( '/\s+/', strtolower( trim( $l->getAttribute( 'rel' ) ) ) ), true ) ) {
				$out[] = array( 'raw' => trim( $l->getAttribute( 'href' ) ), 'abs' => $this->absolutise( $l->getAttribute( 'href' ) ), 'where' => 'html' );
			}
		}
		if ( preg_match_all( '/<([^>]+)>\s*;[^,]*rel="?canonical"?/i', $this->header( 'link' ), $m ) ) {
			foreach ( $m[1] as $u ) {
				$out[] = array( 'raw' => $u, 'abs' => $this->absolutise( $u ), 'where' => 'header' );
			}
		}
		return $out;
	}

	/** Compare URLs ignoring scheme/host case, default ports and a trailing slash. */
	public static function same_url( $a, $b ) {
		$n = function ( $u ) {
			$p = parse_url( trim( $u ) );
			if ( ! $p || empty( $p['host'] ) ) {
				return $u;
			}
			$path = isset( $p['path'] ) ? rtrim( $p['path'], '/' ) : '';
			return strtolower( $p['host'] ) . $path . ( isset( $p['query'] ) ? '?' . $p['query'] : '' );
		};
		return $n( $a ) === $n( $b );
	}

	public function llms() {
		return $this->bundle['llms'];
	}

	public function sitemap() {
		return $this->bundle['sitemap'];
	}
}
