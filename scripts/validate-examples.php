<?php
/**
 * Validate the Optimised Page Examples data set.
 *
 * Usage: php scripts/validate-examples.php [--quiet]
 * Exit code 0 = valid, 1 = problems found.
 *
 * Checks: 3 sectors, 24 pages, 281 labels and the per-page counts of the
 * source (SEOFOMO Optimized Pages Examples, checked 13 December 2026); every
 * required field populated; every source/check URL absolute; badges valid;
 * anchors resolve to a mock block; label numbers contiguous; check_id set
 * iff assessable; hub counts (14 comparison rows, 4 steps, 6 badges, 13 FAQs).
 *
 * Fields the source does not provide for every label (seo_vs_ai, scope,
 * evidence, try_it) are optional, but when present must be complete.
 *
 * @package ThinkFurther
 */

if ( PHP_SAPI !== 'cli' ) {
	exit( 1 );
}

$root  = dirname( __DIR__ ) . '/data/examples';
$quiet = in_array( '--quiet', $argv, true );

$expected = array(
	'ecommerce' => array( 'home-page' => 14, 'category-page' => 14, 'facet-page' => 11, 'brand-page' => 9, 'product-page' => 29, 'buying-guide' => 11, 'delivery-and-returns' => 9, 'checkout-page' => 10 ),
	'saas'      => array( 'home-page' => 13, 'feature-page' => 12, 'solution-page' => 11, 'audience-page' => 11, 'integration-page' => 9, 'pricing-page' => 12, 'comparison-page' => 12, 'case-study' => 9, 'help-article' => 9 ),
	'publisher' => array( 'home-page' => 9, 'topic-hub-page' => 10, 'article-page' => 15, 'news-article' => 10, 'how-to-guide' => 10, 'review-roundup' => 12, 'author-page' => 10 ),
);
$badges = array( 'google-requirement', 'google-guidance', 'web-standard', 'law-regulation', 'practice', 'mixed-evidence' );
$helps  = array( 'SEO', 'AI search', 'AI agents' );

// Known check ids (from the assessor library, if present).
$check_ids = array();
$check_dir = dirname( __DIR__ ) . '/inc/assessor/checks';
if ( is_dir( $check_dir ) ) {
	foreach ( glob( $check_dir . '/class-check-*.php' ) as $f ) {
		$check_ids[] = str_replace( array( 'class-check-', '.php' ), '', basename( $f ) );
	}
}

$errors = array();
$stats  = array( 'sectors' => 0, 'pages' => 0, 'labels' => 0, 'seo_vs_ai' => 0, 'scope' => 0, 'evidence' => 0, 'try_it' => 0, 'assessable' => 0, 'sources' => 0 );

$err = function ( $where, $msg ) use ( &$errors ) {
	$errors[] = $where . ': ' . $msg;
};

$is_url = function ( $u ) {
	return is_string( $u ) && preg_match( '#^https?://[^\s]+$#', $u );
};

$check_links = function ( $where, $list, $min = 1 ) use ( $err, $is_url, &$stats ) {
	if ( ! is_array( $list ) || count( $list ) < $min ) {
		$err( $where, 'needs at least ' . $min . ' link(s)' );
		return;
	}
	foreach ( $list as $i => $l ) {
		if ( empty( $l['title'] ) || ! is_string( $l['title'] ) ) {
			$err( $where . "[$i]", 'missing title' );
		}
		if ( empty( $l['url'] ) || ! $is_url( $l['url'] ) ) {
			$err( $where . "[$i]", 'missing or invalid url' );
		}
		++$stats['sources'];
	}
};

/* ---------- hub ---------- */
$hub = json_decode( (string) @file_get_contents( $root . '/hub.json' ), true );
if ( ! is_array( $hub ) ) {
	$err( 'hub.json', 'missing or invalid JSON' );
} else {
	$want = array( 'comparison.rows' => 14, 'how_to_use' => 4, 'badges' => 6, 'faqs' => 13 );
	foreach ( $want as $path => $n ) {
		$node = $hub;
		foreach ( explode( '.', $path ) as $p ) {
			$node = isset( $node[ $p ] ) ? $node[ $p ] : null;
		}
		if ( ! is_array( $node ) || count( $node ) !== $n ) {
			$err( 'hub.json', "$path should have $n items, has " . ( is_array( $node ) ? count( $node ) : 0 ) );
		}
	}
	foreach ( (array) $hub['comparison']['rows'] as $i => $r ) {
		foreach ( array( 'area', 'seo', 'ai_search' ) as $f ) {
			if ( empty( $r[ $f ] ) ) {
				$err( "hub.comparison[$i]", "empty $f" );
			}
		}
		$check_links( "hub.comparison[$i].sources", $r['sources'] );
	}
	foreach ( (array) $hub['faqs'] as $i => $f ) {
		if ( empty( $f['q'] ) || empty( $f['a_html'] ) ) {
			$err( "hub.faqs[$i]", 'empty question or answer' );
		}
	}
	foreach ( (array) $hub['badges'] as $b ) {
		if ( ! in_array( $b['id'], $badges, true ) || empty( $b['description'] ) ) {
			$err( 'hub.badges', 'bad badge ' . $b['id'] );
		}
	}
	foreach ( array( 'hero.h1', 'hero.intro', 'attribution.text', 'disclaimer.fictional', 'disclaimer.independence' ) as $path ) {
		list( $a, $b ) = explode( '.', $path );
		if ( empty( $hub[ $a ][ $b ] ) ) {
			$err( 'hub.json', "empty $path" );
		}
	}
}

/* ---------- pages ---------- */
$rows = array();
foreach ( $expected as $sector => $pages ) {
	++$stats['sectors'];
	foreach ( $pages as $slug => $count ) {
		$file = "$root/$sector/$slug.json";
		$w    = "$sector/$slug";
		$doc  = json_decode( (string) @file_get_contents( $file ), true );
		if ( ! is_array( $doc ) ) {
			$err( $w, 'missing or invalid JSON' );
			continue;
		}
		++$stats['pages'];
		foreach ( array( 'key', 'sector', 'slug', 'order', 'page_type', 'title', 'summary' ) as $f ) {
			if ( empty( $doc[ $f ] ) ) {
				$err( $w, "empty $f" );
			}
		}
		if ( empty( $doc['source']['url'] ) || ! $is_url( $doc['source']['url'] ) ) {
			$err( $w, 'missing source url' );
		}
		$block_ids = array();
		foreach ( (array) $doc['mock']['blocks'] as $b ) {
			$block_ids[ $b['id'] ] = true;
			if ( false !== stripos( $b['html'], '<script' ) || preg_match( '/\son[a-z]+\s*=/i', $b['html'] ) ) {
				$err( "$w#{$b['id']}", 'mock HTML contains script or event handler' );
			}
			if ( preg_match( '/<h[1-6][\s>]/i', $b['html'] ) ) {
				$err( "$w#{$b['id']}", 'mock HTML contains a real heading element' );
			}
		}
		$labels = isset( $doc['labels'] ) ? $doc['labels'] : array();
		if ( count( $labels ) !== $count ) {
			$err( $w, "expected $count labels, found " . count( $labels ) );
		}
		$per = array( 'diff' => 0, 'assess' => 0 );
		foreach ( $labels as $i => $l ) {
			++$stats['labels'];
			$lw = "$w#" . ( isset( $l['number'] ) ? $l['number'] : $i );
			if ( ! isset( $l['number'] ) || (int) $l['number'] !== $i + 1 ) {
				$err( $lw, 'numbers must run 1..n in order' );
			}
			foreach ( array( 'id', 'element', 'short', 'anchor', 'why', 'how', 'badge' ) as $f ) {
				if ( empty( $l[ $f ] ) || ! is_string( $l[ $f ] ) ) {
					$err( $lw, "empty $f" );
				}
			}
			if ( ! in_array( $l['badge'], $badges, true ) ) {
				$err( $lw, 'unknown badge ' . $l['badge'] );
			}
			if ( empty( $block_ids[ $l['anchor'] ] ) ) {
				$err( $lw, 'anchor does not match a mock block: ' . $l['anchor'] );
			}
			if ( empty( $l['helps'] ) || array_diff( $l['helps'], $helps ) ) {
				$err( $lw, 'helps must be a non-empty subset of SEO / AI search / AI agents' );
			}
			$check_links( "$lw.sources", $l['sources'] );
			$check_links( "$lw.checks", $l['checks'] );
			if ( ! empty( $l['seo_vs_ai'] ) ) {
				++$stats['seo_vs_ai'];
				++$per['diff'];
				if ( empty( $l['seo_vs_ai']['seo'] ) || empty( $l['seo_vs_ai']['ai'] ) ) {
					$err( $lw, 'seo_vs_ai present but incomplete' );
				}
			}
			if ( ! empty( $l['scope'] ) ) {
				++$stats['scope'];
				++$per['diff'];
				if ( empty( $l['scope']['title'] ) || empty( $l['scope']['text'] ) ) {
					$err( $lw, 'scope present but incomplete' );
				}
				$check_links( "$lw.scope.sources", $l['scope']['sources'] );
			}
			foreach ( (array) $l['evidence'] as $j => $e ) {
				++$stats['evidence'];
				if ( empty( $e['text'] ) || ! in_array( $e['badge'], $badges, true ) ) {
					$err( "$lw.evidence[$j]", 'incomplete' );
				}
				$check_links( "$lw.evidence[$j].sources", $e['sources'], 0 );
			}
			if ( ! empty( $l['try_it'] ) ) {
				++$stats['try_it'];
			}
			if ( 'mixed-evidence' === $l['badge'] && empty( $l['evidence'] ) ) {
				$err( $lw, 'mixed-evidence badge without an evidence breakdown' );
			}
			if ( ! empty( $l['assessable'] ) ) {
				++$stats['assessable'];
				++$per['assess'];
				if ( empty( $l['check_id'] ) ) {
					$err( $lw, 'assessable but no check_id' );
				} elseif ( $check_ids && ! in_array( $l['check_id'], $check_ids, true ) ) {
					$err( $lw, 'unknown check_id ' . $l['check_id'] );
				}
			} elseif ( ! empty( $l['check_id'] ) ) {
				$err( $lw, 'check_id set but assessable is false' );
			}
		}
		$rows[] = sprintf( '%-10s %-22s %3d labels  %3d SEO-vs-AI/scope  %3d assessable', $sector, $slug, count( $labels ), $per['diff'], $per['assess'] );
	}
}

if ( 3 !== $stats['sectors'] || 24 !== $stats['pages'] || 281 !== $stats['labels'] ) {
	$err( 'totals', sprintf( 'expected 3 sectors / 24 pages / 281 labels, got %d / %d / %d', $stats['sectors'], $stats['pages'], $stats['labels'] ) );
}

if ( ! $quiet ) {
	echo implode( "\n", $rows ), "\n\n";
	printf(
		"Sectors %d · Pages %d · Labels %d · SEO-vs-AI %d · Scope notes %d · Evidence parts %d · Try-it %d · Assessable %d · Links checked %d\n",
		$stats['sectors'],
		$stats['pages'],
		$stats['labels'],
		$stats['seo_vs_ai'],
		$stats['scope'],
		$stats['evidence'],
		$stats['try_it'],
		$stats['assessable'],
		$stats['sources']
	);
}

if ( $errors ) {
	fwrite( STDERR, "\n" . count( $errors ) . " problem(s):\n  - " . implode( "\n  - ", array_slice( $errors, 0, 200 ) ) . "\n" );
	exit( 1 );
}
echo "OK: data set is complete.\n";
exit( 0 );
