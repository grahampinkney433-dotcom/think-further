<?php
/**
 * Tests for the URL Assessor check library: plain PHP, no PHPUnit needed.
 *
 *   php tests/run.php
 *
 * Runs the checks against fixture pages in tests/fixtures/ (a good page, a bad
 * page and a JavaScript-rendered shell), the robots.txt parser, the SSRF
 * address filter and the URL validator. Exits non-zero on any failure.
 *
 * @package ThinkFurther
 */

define( 'TF_ASSESS_TESTING', true );
$root = dirname( __DIR__ );

// Minimal stand-ins for the few WordPress functions the fetcher's validator uses.
if ( ! class_exists( 'WP_Error' ) ) {
	class WP_Error {
		public $code;
		public $message;
		public function __construct( $code = '', $message = '' ) {
			$this->code    = $code;
			$this->message = $message;
		}
		public function get_error_message() {
			return $this->message;
		}
		public function get_error_code() {
			return $this->code;
		}
	}
}
function is_wp_error( $x ) {
	return $x instanceof WP_Error;
}
function __( $s ) {
	return $s;
}
function wp_parse_url( $u, $c = -1 ) {
	return parse_url( $u, $c );
}

require $root . '/inc/assessor/class-robots.php';
require $root . '/inc/assessor/class-context.php';
require $root . '/inc/assessor/class-check.php';
require $root . '/inc/assessor/class-registry.php';
require $root . '/inc/assessor/agents.php';
require $root . '/inc/assessor/detect.php';
require $root . '/inc/assessor/fetcher.php';

$pass = 0;
$fail = 0;
function t( $name, $cond, $detail = '' ) {
	global $pass, $fail;
	if ( $cond ) {
		$pass++;
		return;
	}
	$fail++;
	echo "FAIL  $name" . ( '' !== $detail ? "  ($detail)" : '' ) . "\n";
}

$fx = __DIR__ . '/fixtures';
function bundle( $file, $url, array $extra = array() ) {
	global $fx;
	return array_replace_recursive(
		array(
			'url'       => $url,
			'final_url' => $url,
			'status'    => 200,
			'headers'   => array( 'content-type' => 'text/html; charset=utf-8' ),
			'redirects' => array(),
			'time_ms'   => 320,
			'body'      => file_get_contents( $fx . '/' . $file ),
			'robots'    => array( 'status' => 200, 'body' => file_get_contents( $fx . '/robots-mixed.txt' ) ),
			'llms'      => array( 'status' => 404, 'body' => '', 'type' => '' ),
			'sitemap'   => array( 'checked' => array( 'https://shop.example.com/sitemap.xml' ), 'found' => true, 'news' => false, 'error' => '' ),
		),
		$extra
	);
}
$product = json_decode( file_get_contents( $root . '/data/examples/ecommerce/product-page.json' ), true );

$good = new Tf_Assess_Context( bundle( 'good.html', 'https://shop.example.com/hoodies/fellside-hoodie/' ), 'ecommerce', 'product' );
$bad  = new Tf_Assess_Context(
	bundle(
		'bad.html',
		'http://shop.example.com/Products/Item_123.php?sessionid=abc',
		array(
			'status'    => 200,
			'redirects' => array( array( 'url' => 'http://a', 'status' => 301 ), array( 'url' => 'http://b', 'status' => 302 ) ),
			'robots'    => array( 'status' => 200, 'body' => "User-agent: *\nDisallow: /Products/\n" ),
			'sitemap'   => array( 'found' => false ),
		)
	),
	'ecommerce',
	'product'
);
$js   = new Tf_Assess_Context( bundle( 'js-rendered.html', 'https://shop.example.com/hoodies/fellside-hoodie/' ), 'ecommerce', 'product' );

function st( $id, Tf_Assess_Context $ctx ) {
	$c = Tf_Assess_Registry::get( $id );
	if ( ! $c ) {
		return 'missing';
	}
	return $c->run( $ctx->xp, $ctx )['status'];
}

/* ---------- Library integrity ---------- */

$all = Tf_Assess_Registry::all();
t( 'check library loads', count( $all ) >= 40, count( $all ) . ' checks' );
$valid = array( 'pass', 'warn', 'fail', 'info', 'manual', 'error' );
foreach ( $all as $id => $check ) {
	t( "$id has a name", '' !== $check->name );
	t( "$id has a known badge", isset( Tf_Assess_Registry::weights()[ $check->badge ] ), $check->badge );
	foreach ( array( 'good' => $good, 'bad' => $bad, 'js' => $js ) as $label => $ctx ) {
		try {
			$r = $check->run( $ctx->xp, $ctx );
			t( "$id runs on $label", in_array( $r['status'], $valid, true ) && is_string( $r['found'] ) && is_string( $r['message'] ), json_encode( $r ) );
		} catch ( Throwable $e ) {
			t( "$id runs on $label", false, $e->getMessage() );
		}
	}
}
foreach ( glob( $root . '/data/examples/*/*.json' ) as $f ) {
	$d = json_decode( file_get_contents( $f ), true );
	foreach ( isset( $d['labels'] ) ? $d['labels'] : array() as $l ) {
		if ( ! empty( $l['assessable'] ) ) {
			t( basename( $f ) . " #{$l['number']} maps to a check", isset( $all[ $l['check_id'] ] ), (string) $l['check_id'] );
		}
	}
}

/* ---------- Good page: expected passes ---------- */

foreach ( array( 'https-status', 'url-static', 'title-meta', 'headings', 'canonical', 'robots-meta', 'indexable', 'html-lang', 'hreflang', 'og-twitter', 'jsonld-valid', 'schema-product', 'schema-product-brand', 'schema-product-consistency', 'schema-org-website', 'schema-return-policy', 'breadcrumbs', 'nav-links', 'images', 'video', 'price-text', 'delivery-returns-text', 'data-table', 'rating-summary', 'controls-accessible', 'footer-policies', 'toc-jump-links', 'raw-html-content', 'sitemap-contains', 'canonical-sitemap', 'internal-links', 'site-name' ) as $id ) {
	$r = Tf_Assess_Registry::get( $id )->run( $good->xp, $good );
	t( "good: $id passes", 'pass' === $r['status'], $r['status'] . ' | ' . $r['found'] . ' | ' . $r['message'] );
}
t( 'good: llms.txt is info only', 'info' === st( 'llms-txt', $good ) );
t( 'good: speed signals are info only', 'info' === st( 'performance-basics', $good ) );

/* ---------- Bad page: expected fails ---------- */

foreach ( array( 'https-status', 'url-static', 'robots-meta', 'indexable', 'html-lang', 'hreflang', 'jsonld-valid', 'og-twitter', 'breadcrumbs', 'images', 'price-text', 'schema-product-consistency', 'footer-policies', 'toc-jump-links', 'controls-accessible', 'raw-html-content' ) as $id ) {
	$r = Tf_Assess_Registry::get( $id )->run( $bad->xp, $bad );
	t( "bad: $id fails", 'fail' === $r['status'], $r['status'] . ' | ' . $r['found'] );
}
foreach ( array( 'title', 'headings', 'canonical', 'sitemap-contains', 'link-text', 'nav-links' ) as $id ) {
	$s = st( $id, $bad );
	t( "bad: $id is not a pass", in_array( $s, array( 'warn', 'fail' ), true ), $s );
}

/* ---------- JavaScript-rendered shell ---------- */

$r = Tf_Assess_Registry::get( 'raw-html-content' )->run( $js->xp, $js );
t( 'js: raw-html-content fails', 'fail' === $r['status'], $r['found'] );
t( 'js: mentions the empty #root', false !== strpos( $r['found'], '#root' ), $r['found'] );
t( 'js: script text is not counted as content', false === strpos( $js->text(), 'only exists inside a script' ) );
t( 'js: price not seen as text', 'fail' === st( 'price-text', $js ) );
t( 'js: indexable warns about thin HTML', 'warn' === st( 'indexable', $js ) );

/* ---------- Scoring ---------- */

$rg = Tf_Assess_Registry::run( $good, $product );
$rb = Tf_Assess_Registry::run( $bad, $product );
$rj = Tf_Assess_Registry::run( $js, $product );
t( 'good scores high', $rg['score'] >= 85, (string) $rg['score'] );
t( 'bad scores low', $rb['score'] <= 30, (string) $rb['score'] );
t( 'js shell scores below good', $rj['score'] < $rg['score'] - 25, $rj['score'] . ' vs ' . $rg['score'] );
$labels = array_filter( $rg['items'], function ( $i ) {
	return 'label' === $i['kind'];
} );
t( 'every label of the page type is listed', count( $labels ) === count( $product['labels'] ) );
$manual = array_filter( $labels, function ( $i ) {
	return 'manual' === $i['status'];
} );
t( 'manual labels carry steps', count( $manual ) > 0 && ! array_filter( $manual, function ( $i ) {
	return ! $i['steps'];
} ) );
$tech_ids = array_column( array_filter( $rg['items'], function ( $i ) {
	return 'technical' === $i['kind'];
} ), 'check_id' );
t( 'technical checks skip ones a label already ran', ! in_array( 'hreflang', $tech_ids, true ) && in_array( 'canonical', $tech_ids, true ) );

// Weighted maths: one google-requirement pass (3) + one practice fail (1) = 75.
$mini = array( 'labels' => array(
	array( 'number' => 1, 'element' => 'a', 'badge' => 'google-requirement', 'assessable' => true, 'check_id' => 'html-lang', 'how' => '', 'checks' => array() ),
	array( 'number' => 2, 'element' => 'b', 'badge' => 'practice', 'assessable' => true, 'check_id' => 'toc-jump-links', 'how' => '', 'checks' => array() ),
	array( 'number' => 3, 'element' => 'c', 'badge' => 'practice', 'assessable' => false, 'check_id' => null, 'how' => 'Do it by hand.', 'checks' => array() ),
) );
$ctx_mini = new Tf_Assess_Context( bundle( 'bad.html', 'https://shop.example.com/' ) );
$ctx_mini->bundle['body'] = '<html lang="en"><body><p>x</p></body></html>';
$ctx_mini = new Tf_Assess_Context( $ctx_mini->bundle, 'ecommerce', 'product' );
$items    = Tf_Assess_Registry::run( $ctx_mini, $mini )['items'];
$lab      = array_values( array_filter( $items, function ( $i ) {
	return 'label' === $i['kind'];
} ) );
t( 'weighted maths: statuses', 'pass' === $lab[0]['status'] && 'fail' === $lab[1]['status'] && 'manual' === $lab[2]['status'] );
$num = 0;
$den = 0;
foreach ( $lab as $i ) {
	if ( 'manual' !== $i['status'] ) {
		$w    = Tf_Assess_Registry::weights()[ $i['badge'] ];
		$num += $w * ( 'pass' === $i['status'] ? 1 : 0 );
		$den += $w;
	}
}
t( 'weighted maths: 3 of 4 = 75', 75 === (int) round( $num / $den * 100 ) );

/* ---------- Page-type detection ---------- */

$d = tf_assess_detect( new Tf_Assess_Context( bundle( 'good.html', 'https://shop.example.com/hoodies/fellside-hoodie/' ) ) );
t( 'detect: Product markup → ecommerce product', 'ecommerce' === $d['sector'] && 'product' === $d['page_type'], json_encode( $d ) );
$d = tf_assess_detect( new Tf_Assess_Context( array( 'url' => 'https://app.example.com/pricing/', 'body' => '<html><body><h1>Pricing</h1></body></html>' ) ) );
t( 'detect: /pricing → saas pricing', 'saas' === $d['sector'] && 'pricing' === $d['page_type'], json_encode( $d ) );
$d = tf_assess_detect( new Tf_Assess_Context( array( 'url' => 'https://news.example.com/2026/12/story', 'body' => '<html><head><script type="application/ld+json">{"@type":"NewsArticle","headline":"x"}</script></head><body></body></html>' ) ) );
t( 'detect: NewsArticle → publisher news', 'news' === $d['page_type'], json_encode( $d ) );
$d = tf_assess_detect( new Tf_Assess_Context( array( 'url' => 'https://example.com/authors/jane-doe/', 'body' => '<html><body></body></html>' ) ) );
t( 'detect: /authors/ → publisher author', 'author' === $d['page_type'], json_encode( $d ) );

/* ---------- robots.txt parser ---------- */

$rb = new Tf_Assess_Robots( file_get_contents( $fx . '/robots-mixed.txt' ) );
$cases = array(
	array( 'Googlebot', '/hoodies/', true ),
	array( 'Googlebot', '/checkout/', false ),
	array( 'Googlebot', '/checkout/help', true ),
	array( 'Googlebot', '/checkout/help/more', false ),
	array( 'Googlebot', '/hoodies/?sort=price', false ),
	array( 'GPTBot', '/hoodies/', false ),
	array( 'gptbot', '/', false ),
	array( 'ClaudeBot', '/anything', false ),
	array( 'Claude-SearchBot', '/hoodies/', true ),
	array( 'PerplexityBot', '/hoodies/', false ),
	array( 'PerplexityBot', '/hoodies/fellside-hoodie/', true ),
	array( 'PerplexityBot', '/checkout/', true ), // Its own group replaces the * group.
);
foreach ( $cases as $c ) {
	list( $ok ) = $rb->check( $c[0], $c[1] );
	t( "robots: {$c[0]} {$c[1]} " . ( $c[2] ? 'allowed' : 'blocked' ), $ok === $c[2] );
}
t( 'robots: sitemap line read', array( 'https://shop.example.com/sitemap.xml' ) === $rb->sitemaps );
$empty = new Tf_Assess_Robots( '' );
list( $ok ) = $empty->check( 'GPTBot', '/x' );
t( 'robots: empty file allows all', $ok );
$dis = new Tf_Assess_Robots( "User-agent: *\nDisallow:\n" );
list( $ok ) = $dis->check( 'Googlebot', '/x' );
t( 'robots: empty Disallow allows all', $ok );
$enc = new Tf_Assess_Robots( "User-agent: *\nDisallow: /caf%C3%A9\n" );
list( $ok ) = $enc->check( 'Googlebot', '/café/menu' );
t( 'robots: percent-encoding normalised', ! $ok );

$ctx_unreach = new Tf_Assess_Context( bundle( 'good.html', 'https://shop.example.com/', array( 'robots' => array( 'status' => 503, 'body' => '' ) ) ) );
t( 'robots: 5xx reported as a warning, never a pass', 'warn' === st( 'robots-ai', $ctx_unreach ) );
$ctx_ai = new Tf_Assess_Context( bundle( 'good.html', 'https://shop.example.com/hoodies/', array( 'robots' => array( 'body' => "User-agent: OAI-SearchBot\nDisallow: /\n" ) ) ) );
t( 'robots: blocking an AI search crawler warns', 'warn' === st( 'robots-ai', $ctx_ai ) );
$ctx_g = new Tf_Assess_Context( bundle( 'good.html', 'https://shop.example.com/hoodies/', array( 'robots' => array( 'body' => "User-agent: Googlebot\nDisallow: /hoodies/\n" ) ) ) );
t( 'robots: blocking Googlebot fails', 'fail' === st( 'robots-ai', $ctx_g ) );

/* ---------- X-Robots-Tag ---------- */

$h = new Tf_Assess_Context( bundle( 'good.html', 'https://shop.example.com/', array( 'headers' => array( 'x-robots-tag' => 'otherbot: noindex' ) ) ), 'ecommerce', 'product' );
t( 'x-robots: other bot\'s noindex ignored', ! $h->is_noindex() );
$h = new Tf_Assess_Context( bundle( 'good.html', 'https://shop.example.com/', array( 'headers' => array( 'x-robots-tag' => 'googlebot: noindex' ) ) ), 'ecommerce', 'product' );
t( 'x-robots: googlebot noindex counted', $h->is_noindex() );
$h = new Tf_Assess_Context( bundle( 'good.html', 'https://shop.example.com/', array( 'headers' => array( 'x-robots-tag' => 'noindex' ) ) ), 'ecommerce', 'checkout' );
t( 'checkout: noindex is expected', 'pass' === st( 'noindex-expected', $h ) );

/* ---------- SSRF address filter and URL validation ---------- */

foreach ( array( '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '198.18.0.1', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '2001:db8::1', '64:ff9b::a00:1' ) as $ip ) {
	t( "ip $ip refused", ! tf_assess_ip_is_public( $ip ) );
}
foreach ( array( '93.184.215.14', '8.8.8.8', '1.1.1.1', '2606:4700:4700::1111' ) as $ip ) {
	t( "ip $ip allowed", tf_assess_ip_is_public( $ip ) );
}
foreach ( array( 'http://127.0.0.1/', 'http://10.0.0.5/admin', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'ftp://example.com/', 'http://example.com:8080/', 'https://user:pass@example.com/', 'http://localhost/', 'http://printer.local/', 'javascript:alert(1)', 'file:///etc/passwd', 'gopher://example.com/' ) as $u ) {
	t( "url $u refused", is_wp_error( tf_assess_validate_url( $u ) ) );
}
$ok = tf_assess_validate_url( 'https://93.184.215.14/path?q=1' );
t( 'url with a public IP accepted', is_array( $ok ) && 443 === $ok['port'] && '/path?q=1' === parse_url( $ok['url'], PHP_URL_PATH ) . '?' . parse_url( $ok['url'], PHP_URL_QUERY ), json_encode( $ok ) );

/* ---------- Context helpers ---------- */

$c = new Tf_Assess_Context( array( 'url' => 'https://a.example.com/dir/page.html', 'body' => '<html><body></body></html>' ) );
t( 'absolutise: relative', 'https://a.example.com/dir/x' === $c->absolutise( 'x' ) );
t( 'absolutise: parent', 'https://a.example.com/x' === $c->absolutise( '../x' ) );
t( 'absolutise: root', 'https://a.example.com/r?q=1' === $c->absolutise( '/r?q=1' ) );
t( 'absolutise: protocol-relative', 'https://cdn.example.com/a' === $c->absolutise( '//cdn.example.com/a' ) );
t( 'same_url ignores trailing slash and host case', Tf_Assess_Context::same_url( 'https://A.example.com/x/', 'https://a.example.com/x' ) );
$c = new Tf_Assess_Context( array( 'url' => 'https://a.example.com/', 'headers' => array( 'content-type' => 'text/html; charset=ISO-8859-1' ), 'body' => "<html><body><p>Caf\xe9</p></body></html>" ) );
t( 'charset: ISO-8859-1 converted to UTF-8', 'Café' === $c->text(), $c->text() );

echo "\n$pass passed, $fail failed\n";
exit( $fail ? 1 : 0 );
