<?php
/**
 * Runs the plugin inside a real WordPress with every outside service mocked.
 *
 *   php tests/integration.php /path/to/throwaway-wordpress --erase
 *
 * It empties the plugin's tables, so never point it at a live site.
 */

if ( 'cli' !== PHP_SAPI || empty( $argv[1] ) || ! in_array( '--erase', $argv, true ) ) {
	exit( "Usage: php tests/integration.php /path/to/throwaway-wordpress --erase\n" );
}
define( 'ALUGENCE_TOOLS_TESTING', true );
$_SERVER['REMOTE_ADDR'] = '203.0.113.5';
require $argv[1] . '/wp-load.php';
if ( 'localhost' !== wp_parse_url( home_url(), PHP_URL_HOST ) ) {
	exit( "Refusing to run: this site isn't on localhost.\n" );
}

// A worker for the concurrency test: try to reserve money at the same moment as its siblings.
if ( in_array( '--reserve', $argv, true ) ) {
	usleep( (int) max( 0, 1e6 * ( (float) end( $argv ) - microtime( true ) ) ) );
	echo Alugence_Tools_Limits::reserve( 'quote-checker', 1000000 ) ? 'yes' : 'no';
	exit;
}

$GLOBALS['checks'] = 0;
$GLOBALS['fails']  = 0;
function check( $name, $ok, $detail = null ) {
	++$GLOBALS['checks'];
	if ( ! $ok ) {
		++$GLOBALS['fails'];
		echo "FAIL $name" . ( null === $detail ? '' : ': ' . wp_json_encode( $detail ) ) . "\n";
	}
}
function same( $name, $got, $want ) {
	check( $name, $got === $want, array( 'got' => $got, 'want' => $want ) );
}

global $wpdb;
$mail = array();
$http = array();
$api  = array(); // Queue of Claude replies.
add_filter( 'pre_wp_mail', function ( $x, $m ) use ( &$mail ) { $mail[] = $m; return true; }, 10, 2 );
add_filter( 'alugence_tools_retry_wait', '__return_zero' );
add_filter( 'pre_http_request', function ( $pre, $args, $url ) use ( &$http, &$api ) {
	$http[] = array( 'url' => $url, 'args' => $args );
	$json   = function ( $code, $body ) { return array( 'response' => array( 'code' => $code ), 'headers' => array(), 'body' => wp_json_encode( $body ), 'cookies' => array() ); };
	if ( false !== strpos( $url, 'siteverify' ) ) {
		return $json( 200, array( 'success' => 'good' === $args['body']['response'] ) );
	}
	if ( false !== strpos( $url, 'count_tokens' ) ) {
		return $json( 200, array( 'input_tokens' => isset( $GLOBALS['tokens'] ) ? $GLOBALS['tokens'] : 3000 ) );
	}
	if ( false !== strpos( $url, 'anthropic' ) ) {
		$next = array_shift( $api );
		return is_array( $next ) ? $json( $next[0], $next[1] ) : new WP_Error( 'http', 'timed out' );
	}
	return new WP_Error( 'blocked', 'No outside requests in tests' );
}, 10, 3 );

function reset_all() {
	global $wpdb, $mail, $http, $api;
	foreach ( array( 'usage', 'spend', 'runs', 'leads', 'serp' ) as $t ) {
		$wpdb->query( 'TRUNCATE ' . Alugence_Tools_DB::table( $t ) );
	}
	$mail = array();
	$http = array();
	$api  = array();
	unset( $GLOBALS['tokens'] );
}
function settings( $values ) {
	update_option( 'alugence_tools_settings', array_merge( (array) get_option( 'alugence_tools_settings', array() ), $values ) );
}
function call( $method, $path, $params = array(), $files = array(), $nonce = true ) {
	$r = new WP_REST_Request( $method, '/alugence-tools/v1' . $path );
	$r->set_body_params( $params );
	$r->set_file_params( $files );
	if ( $nonce ) {
		$r->set_header( 'X-Alugence-Nonce', wp_create_nonce( 'alugence_tools_rest' ) );
	}
	$response = rest_do_request( $r );
	$response = apply_filters( 'rest_post_dispatch', rest_ensure_response( $response ), rest_get_server(), $r );
	return array( $response->get_status(), json_decode( wp_json_encode( $response->get_data() ), true ), $response->get_headers() );
}
function uploads() {
	return count( (array) glob( Alugence_Quote_Documents::dir() . '/*' ) );
}

delete_option( 'alugence_tools_settings' );
settings( array( 'notify_email' => 'owner@example.com' ) );
reset_all();

/* ---- Scoring ---- */

$ids = array_keys( Alugence_Quote_Scoring::checklist()['checks'] );
$all = function ( $status, $over = array() ) use ( $ids ) { return array_merge( array_fill_keys( $ids, $status ), $over ); };
$score = array( 'Alugence_Quote_Scoring', 'score' );
same( 'weights add up to 100', array_sum( array_column( Alugence_Quote_Scoring::checklist()['checks'], 'weight' ) ), 100 );
same( 'all clear', $score( $all( 'clear' ) ), array( 'score' => 100, 'band' => 'Well specified', 'bandKey' => 'well_specified' ) );
same( 'all missing', $score( $all( 'missing' ) ), array( 'score' => 0, 'band' => 'Too many gaps to sign as written', 'bandKey' => 'too_many_gaps' ) );
same( 'all partial', $score( $all( 'partial' ) )['score'], 50 );
same( 'not applicable is reweighted', $score( $all( 'clear', array( 'data' => 'not_applicable', 'outcome' => 'missing' ) ) )['score'], 83 ); // 75 of 90.
same( 'exactly 60 points still scores', $score( $all( 'clear', array( 'outcome' => 'not_applicable', 'scope' => 'not_applicable', 'price' => 'not_applicable' ) ) )['score'], 100 );
same( 'under 60 points has no score', $score( $all( 'clear', array( 'outcome' => 'not_applicable', 'scope' => 'not_applicable', 'price' => 'not_applicable', 'terms' => 'not_applicable' ) ) )['score'], null );
same( 'unconfirmed is left out', $score( $all( 'clear', array( 'outcome' => 'unconfirmed' ) ) )['score'], 100 );
same( 'band edge 80', $score( $all( 'clear', array( 'price' => 'missing', 'data' => 'missing' ) ) )['bandKey'], 'well_specified' );
same( 'band edge 55', $score( $all( 'clear', array( 'outcome' => 'missing', 'scope' => 'missing', 'price' => 'missing', 'terms' => 'missing' ) ) )['bandKey'], 'settle_first' );
same( 'band edge 50', $score( $all( 'clear', array( 'outcome' => 'missing', 'scope' => 'missing', 'price' => 'missing', 'data' => 'missing' ) ) )['bandKey'], 'too_many_gaps' );

/* ---- Documents ---- */

$dir = __DIR__ . '/fixtures/';
$doc = function ( $name ) use ( $dir ) { return file_get_contents( $dir . $name ); };
$info = Alugence_Quote_Documents::inspect( $doc( 'complete-proposal.pdf' ) );
same( 'PDF recognised', array( $info['kind'], $info['pages'] ), array( 'pdf', 2 ) );
$pages = Alugence_Quote_Documents::pdf_pages( $doc( 'complete-proposal.pdf' ), 2 );
check( 'PDF text by page', false !== strpos( Alugence_Quote_Scoring::normalise( $pages[2] ), Alugence_Quote_Scoring::normalise( 'We set a hard limit of £90 a month.' ) ), $pages );
same( 'scan has no text', trim( implode( '', Alugence_Quote_Documents::pdf_pages( $doc( 'scanned-proposal.pdf' ), 2 ) ) ), '' );
check( 'DOCX text', false !== strpos( Alugence_Quote_Documents::docx_text( $doc( 'vague-quote.docx' ) ), 'Price: from £250 per month.' ) );
$zip = function ( $files ) {
	$path = tempnam( sys_get_temp_dir(), 'alg' );
	$z    = new ZipArchive();
	$z->open( $path, ZipArchive::OVERWRITE );
	foreach ( $files as $name => $body ) {
		$z->addFromString( $name, $body );
	}
	$z->close();
	$bytes = file_get_contents( $path );
	unlink( $path );
	return $bytes;
};
$types = '<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
$body  = function ( $text, $head = '' ) { return $head . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' . $text . '</w:t></w:r></w:p></w:body></w:document>'; };
$long  = str_repeat( 'A quote for an AI project. ', 10 );
check( 'plain DOCX accepted', ! is_wp_error( Alugence_Quote_Documents::inspect( $zip( array( '[Content_Types].xml' => $types, 'word/document.xml' => $body( $long ) ) ) ) ) );
$bad = array(
	'macros'            => $zip( array( '[Content_Types].xml' => $types, 'word/document.xml' => $body( $long ), 'word/vbaProject.bin' => 'x' ) ),
	'macro type'        => $zip( array( '[Content_Types].xml' => str_replace( 'document.main', 'document.macroEnabled.main', $types ), 'word/document.xml' => $body( $long ) ) ),
	'external entity'   => $zip( array( '[Content_Types].xml' => $types, 'word/document.xml' => $body( "$long&x;", '<!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]>' ) ) ),
	'zip bomb'          => $zip( array( '[Content_Types].xml' => $types, 'word/document.xml' => $body( str_repeat( 'a', 25000000 ) ) ) ),
	'big zip total'     => $zip( array( '[Content_Types].xml' => $types, 'word/document.xml' => $body( $long ), 'word/media/a' => str_repeat( "\0", 60000000 ), 'word/media/b' => str_repeat( "\0", 60000000 ) ) ),
	'spreadsheet'       => $zip( array( '[Content_Types].xml' => '<Types/>', 'xl/workbook.xml' => '<x/>' ) ),
	'encrypted PDF'     => "%PDF-1.7\n1 0 obj<</Type /Page>>endobj\ntrailer<</Encrypt 5 0 R>>",
	'31 page PDF'       => "%PDF-1.7\n" . str_repeat( "1 0 obj<</Type /Page>>endobj\n", 31 ),
	'renamed program'   => 'MZ' . str_repeat( 'x', 500 ),
	'old Word file'     => "\xD0\xCF\x11\xE0" . str_repeat( 'x', 500 ),
	'over 10 MB'        => '%PDF-' . str_repeat( 'x', 10485760 ),
);
foreach ( $bad as $name => $bytes ) {
	check( "rejects $name", is_wp_error( Alugence_Quote_Documents::inspect( $bytes ) ) );
}
check( 'rejects 60,001 characters', is_wp_error( Alugence_Quote_Documents::inspect_text( str_repeat( 'a', 60001 ) ) ) );
same( 'nothing left behind by checks', uploads(), 0 );
check( 'private folder is outside the web root', 0 !== strpos( Alugence_Quote_Documents::dir(), realpath( ABSPATH ) ) );
unset( $bad );

/* ---- Requests: nonce, no-store, switches ---- */

same( 'no nonce is refused', call( 'POST', '/leads', array(), array(), false )[0], 403 );
$r = call( 'GET', '/nonce', array(), array(), false );
check( 'no-store on responses', 200 === $r[0] && false !== strpos( $r[2]['Cache-Control'], 'no-store' ), $r );
$quote = array( 'text' => file_get_contents( $dir . 'complete.txt' ), 'goal' => 'SECRETGOAL fewer missed calls', 'permission' => '1', 'turnstile' => 'good' );
settings( array( 'on_quote' => 0 ) );
same( 'a tool that is off refuses requests', call( 'POST', '/quote-checks', $quote )[0], 503 );
check( 'a tool that is off shows a tidy message', false !== strpos( do_shortcode( '[alugence_quote_checker]' ), "isn't available right now" ) && false === strpos( do_shortcode( '[alugence_quote_checker]' ), 'data-alugence-config' ) );
settings( array( 'on_quote' => 1 ) );
check( 'no key ever reaches the page', ! preg_match( '/test-key|"ts"/', do_shortcode( '[alugence_quote_checker]' ) . do_shortcode( '[alugence_ad_spend_checker]' ) ) );

/* ---- Quote checker ---- */

/** A model reply for complete.txt. */
function answer( $over = array(), $checks = array() ) {
	$quotes = array(
		'outcome' => 'cut missed booking enquiries by half within three months', 'scope' => 'answers 45 agreed questions', 'assumptions' => 'languages other than English are not included',
		'price' => '£6,400 plus VAT, paid once', 'running_costs' => 'We set a hard limit of £90 a month', 'data' => 'Data is stored in the UK and deleted after 90 days',
		'ownership' => 'You own the code, prompts, accounts and data', 'testing' => 'At least 95% must be answered correctly', 'support' => 'within 4 working hours', 'terms' => "then month to month with 30 days\u{2019} notice",
	);
	$rows = array();
	foreach ( $quotes as $id => $q ) {
		$rows[] = array_merge( array( 'id' => $id, 'status' => 'clear', 'finding' => 'Covered.', 'quote' => $q, 'page' => null, 'why_it_matters' => 'It matters.' ), isset( $checks[ $id ] ) ? $checks[ $id ] : array() );
	}
	$data = array_merge(
		array(
			'document_type' => 'ai_proposal', 'manipulation_detected' => false, 'summary' => 'A clear proposal. Little is missing.', 'checks' => $rows,
			'costs' => array( array( 'item' => 'Build', 'amount_as_written' => '£6,400 plus VAT', 'frequency' => 'one_off', 'vat' => 'excluded', 'page' => null ), array( 'item' => 'Invented', 'amount_as_written' => '£7,777', 'frequency' => 'one_off', 'vat' => 'excluded', 'page' => null ) ),
			'vague_promises' => array( array( 'quote' => 'wording that is not there', 'page' => null, 'ask_for' => 'x' ) ),
			'questions' => array_fill( 0, 10, 'Could you confirm the start date?' ), 'simpler_option' => null,
		),
		$over
	);
	return array( 200, array( 'stop_reason' => 'end_turn', 'content' => array( array( 'type' => 'thinking', 'thinking' => '' ), array( 'type' => 'text', 'text' => wp_json_encode( $data ) ) ), 'usage' => array( 'input_tokens' => 5000, 'output_tokens' => 2000 ) ) );
}
function run_jobs() {
	ActionScheduler_QueueRunner::instance()->run( 'test' );
}
function file_param( $name, $dir ) {
	return array( 'file' => array( 'name' => $name, 'type' => '', 'tmp_name' => $dir . $name, 'error' => 0, 'size' => filesize( $dir . $name ) ) );
}

same( 'permission is required', call( 'POST', '/quote-checks', array_merge( $quote, array( 'permission' => '' ) ) )[0], 422 );
same( 'Turnstile is required', call( 'POST', '/quote-checks', array_merge( $quote, array( 'turnstile' => 'bad' ) ) )[0], 403 );
same( 'neither used up a check', (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . Alugence_Tools_DB::table( 'usage' ) ), 0 );

$api = array( answer( array(), array( 'data' => array( 'quote' => 'an invented quote' ), 'terms' => array( 'status' => 'partial' ) ) ) );
$r   = call( 'POST', '/quote-checks', $quote );
same( 'quote accepted', $r[0], 202 );
$token = $r[1]['token'];
check( 'token is 128-bit and stored only as a hash', 32 === strlen( $token ) && ! $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . Alugence_Tools_DB::table( 'runs' ) . ' WHERE token_hash = %s', $token ) ) );
same( 'upload stored', uploads(), 1 );
same( 'queued', call( 'GET', "/quote-checks/$token" )[1]['status'], 'queued' );
$lead = array( 'tool' => 'quote-checker', 'name' => 'Sam', 'email' => 'sam@example.com', 'token' => $token );
same( 'email me when ready', call( 'POST', '/leads', $lead )[1], array( 'ok' => true, 'later' => true ) );
same( 'only the notification so far', array_column( $mail, 'to' ), array( 'owner@example.com' ) );
run_jobs();
$job = call( 'GET', "/quote-checks/$token" )[1];
same( 'done', $job['status'], 'done' );
$by = array_column( $job['report']['checks'], null, 'id' );
same( 'an invented quote is hidden and unconfirmed', array( $by['data']['status'], $by['data']['quote'], $by['data']['finding'] ), array( 'unconfirmed', '', '' ) );
same( 'curly quotation marks still match', $by['terms']['status'] . ( $by['terms']['quote'] ? '+quote' : '' ), 'partial+quote' );
same( 'score leaves out the unconfirmed check', $job['report']['score'], 97 ); // 87.5 of 90.
same( 'invented costs, promises and extra questions dropped', array( count( $job['report']['costs'] ), count( $job['report']['vague'] ), count( $job['report']['questions'] ) ), array( 1, 0, 8 ) );
same( 'upload gone after success', uploads(), 0 );
same( 'real cost recorded', Alugence_Tools_Limits::today( 'quote-checker' ), array( 'reserved' => 0, 'spent' => 30000 ) );
$last = end( $mail );
check( 'visitor emailed the private link', 'sam@example.com' === $last['to'] && false !== strpos( $last['message'], "#report=$token" ), $last );
check( 'no document text in any email', ! preg_match( '/6,400|SECRETGOAL|Cliniko/', wp_json_encode( $mail ) ) );
check( 'Graham only gets the verdict and a link', false !== strpos( $mail[0]['message'], 'page=alugence-tools-leads&lead=' ) );
$sent = json_decode( end( $http )['args']['body'], true );
same( 'model and format', array( $sent['model'], $sent['output_config']['format']['type'], isset( $sent['document']['citations'] ) ), array( 'claude-sonnet-5-5', 'json_schema', false ) );
check( 'the document never enters the job queue', ! $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->prefix}actionscheduler_actions WHERE args LIKE '%SECRET%' OR extended_args LIKE '%SECRET%'" ) );
same( 'a finished run keeps no goal or path', $wpdb->get_row( 'SELECT data, file, notify FROM ' . Alugence_Tools_DB::table( 'runs' ), ARRAY_N ), array( '', '', '' ) );
same( 'delete now', call( 'POST', "/quote-checks/$token/delete" )[0], 200 );
same( 'deleted report is gone', call( 'GET', "/quote-checks/$token" )[0], 404 );
same( 'unknown token', call( 'GET', '/quote-checks/' . str_repeat( 'a', 32 ) )[0], 404 );

/** Run one check and return the job and how many Claude calls it made. */
function run_quote( $replies, $params, $files = array() ) {
	global $api, $http;
	reset_all();
	$api = $replies;
	$r   = call( 'POST', '/quote-checks', $params, $files );
	if ( 202 !== $r[0] ) {
		return array( $r, 0 );
	}
	run_jobs();
	$calls = count( array_filter( $http, function ( $h ) { return 'https://api.anthropic.com/v1/messages' === $h['url']; } ) );
	return array( call( 'GET', '/quote-checks/' . $r[1]['token'] )[1], $calls );
}
$bad_json          = answer();
$bad_json[1]['content'][1]['text'] = '{"nope":1}';
$twice             = answer( array( 'checks' => array_fill( 0, 10, array( 'id' => 'scope', 'status' => 'clear', 'finding' => '', 'quote' => '', 'page' => null, 'why_it_matters' => '' ) ) ) );
$cut               = answer();
$cut[1]['stop_reason'] = 'max_tokens';
$refused           = answer();
$refused[1]['stop_reason'] = 'refusal';
$error             = function ( $code ) { return array( $code, array( 'error' => array( 'type' => 'x_error', 'message' => 'SECRETGOAL' ) ) ); };
$log               = WP_CONTENT_DIR . '/debug.log';
file_exists( $log ) && unlink( $log );
foreach ( array(
	'refusal'           => array( array( $refused ), 1 ),
	'max_tokens'        => array( array( $cut ), 1 ),
	'wrong shape'       => array( array( $bad_json ), 1 ),
	'repeated check id' => array( array( $twice ), 1 ),
	'400 not retried'   => array( array( $error( 400 ), answer() ), 1 ),
	'500 twice'         => array( array( $error( 500 ), $error( 500 ), answer() ), 2 ),
	'timeout twice'     => array( array( null, null, answer() ), 2 ),
) as $name => $case ) {
	list( $job, $calls ) = run_quote( $case[0], $quote );
	same( "$name fails", $job['status'], 'failed' );
	same( "$name: number of calls", $calls, $case[1] );
	same( "$name: upload gone", uploads(), 0 );
	same( "$name: nothing left reserved", Alugence_Tools_Limits::today( 'quote-checker' )['reserved'], 0 );
}
check( 'a timeout counts as spent', Alugence_Tools_Limits::today( 'quote-checker' )['spent'] > 0 );
check( 'nothing private in the log', ! file_exists( $log ) || ! preg_match( '/SECRETGOAL|Cliniko|6,400/', file_get_contents( $log ) ), file_exists( $log ) ? file_get_contents( $log ) : '' );
list( $job, $calls ) = run_quote( array( $error( 429 ), answer() ), $quote );
same( '429 then success', array( $job['status'], $calls ), array( 'done', 2 ) );
same( 'full marks for the complete quote', $job['report']['score'], 100 );
list( $job ) = run_quote( array( answer( array( 'document_type' => 'other' ) ) ), $quote );
same( 'an invoice gets no score', array( $job['report']['score'], $job['report']['costs'], $job['report']['questions'] ), array( null, array(), array() ) );
$GLOBALS['mock_page'] = array_fill_keys( $ids, array( 'page' => 1 ) );
list( $job ) = run_quote( array( answer( array(), $GLOBALS['mock_page'] ) ), $quote, file_param( 'scanned-proposal.pdf', $dir ) );
same( 'scan quotes are labelled', array( $job['report']['checks'][0]['scan'], $job['report']['checks'][0]['page'], $job['report']['costs'][0]['scan'] ), array( true, 1, true ) );
list( $job ) = run_quote( array( answer() ), $quote, file_param( 'complete-proposal.pdf', $dir ) );
same( 'every quote is found in the PDF', array( $job['report']['score'], array_filter( array_column( $job['report']['checks'], 'scan' ) ) ), array( 100, array() ) );
list( $job ) = run_quote( array( answer( array( 'manipulation_detected' => true ) ) ), $quote, file_param( 'vague-quote.docx', $dir ) );
same( 'DOCX is read and flagged wording is passed on', array( $job['status'], $job['report']['flagged'], $job['report']['checks'][0]['status'] ), array( 'done', true, 'unconfirmed' ) );
$GLOBALS['tokens'] = 900000;
reset_all();
$GLOBALS['tokens'] = 900000;
$r = call( 'POST', '/quote-checks', $quote );
run_jobs();
same( 'a disguised long document costs nothing', array( call( 'GET', '/quote-checks/' . $r[1]['token'] )[1]['status'], Alugence_Tools_Limits::today( 'quote-checker' ) ), array( 'failed', array( 'reserved' => 0, 'spent' => 0 ) ) );

// Limits and caps.
reset_all();
$codes = array();
for ( $i = 0; $i < 4; $i++ ) {
	$codes[] = call( 'POST', '/quote-checks', $quote )[0];
}
same( 'three checks a day, then refused', $codes, array( 202, 202, 202, 429 ) );
same( 'visitor address is hashed', (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . Alugence_Tools_DB::table( 'usage' ) . " WHERE visitor LIKE '%203.0%' OR LENGTH(visitor) <> 64" ), 0 );
$ids_sql = $wpdb->get_col( 'SELECT id FROM ' . Alugence_Tools_DB::table( 'runs' ) );
$wpdb->query( 'UPDATE ' . Alugence_Tools_DB::table( 'runs' ) . " SET created_at = '2020-01-01'" );
Alugence_Tools_Purge::run();
same( 'the hourly task clears stuck uploads and money', array( uploads(), Alugence_Tools_Limits::today( 'quote-checker' )['reserved'] ), array( 0, 0 ) );
$stray = Alugence_Quote_Documents::store( 'x', 'txt' );
touch( $stray, time() - 3700 );
Alugence_Tools_Purge::run();
check( 'the hourly task sweeps strays', ! file_exists( $stray ) );
run_jobs();

reset_all();
settings( array( 'cap_quote' => 0.01 ) );
$r = call( 'POST', '/quote-checks', $quote );
call( 'POST', '/quote-checks', $quote );
same( 'over the cap is refused', array( $r[0], $r[1]['code'] ), array( 429, 'alugence_cap' ) );
same( 'one cap email a day', count( $mail ), 1 );
same( "the cap doesn't use up the visitor's check", (int) $wpdb->get_var( 'SELECT SUM(used) FROM ' . Alugence_Tools_DB::table( 'usage' ) ), 0 );
same( 'nothing stored', uploads(), 0 );

// Ten processes try to reserve $1 of a $5 cap at the same moment.
reset_all();
settings( array( 'cap_quote' => 5 ) );
$at    = microtime( true ) + 2.5;
$procs = array();
for ( $i = 0; $i < 10; $i++ ) {
	$p       = popen( escapeshellarg( PHP_BINARY ) . ' ' . escapeshellarg( __FILE__ ) . ' ' . escapeshellarg( $argv[1] ) . " --erase --reserve $at", 'r' );
	$procs[] = $p;
}
$yes = 0;
foreach ( $procs as $p ) {
	$yes += 'yes' === stream_get_contents( $p ) ? 1 : 0;
	pclose( $p );
}
same( 'simultaneous requests cannot pass the cap', array( $yes, Alugence_Tools_Limits::today( 'quote-checker' )['reserved'] ), array( 5, 5000000 ) );

/* ---- Ad spend checker ---- */

$calls  = array();
$broken = array();
$cost   = 0.0032;
add_filter( 'alugence_tools_dataforseo', function ( $x, $requests ) use ( &$calls, &$broken, &$cost ) {
	$out = array();
	foreach ( $requests as $hash => $r ) {
		$task    = json_decode( $r['data'], true )[0];
		$calls[] = $task;
		if ( in_array( $task['keyword'], $broken, true ) ) {
			$out[ $hash ] = wp_json_encode( array( 'status_code' => 20000, 'cost' => 0, 'tasks' => array( array( 'status_code' => 40501, 'result' => null ) ) ) );
			continue;
		}
		$items = array( array( 'type' => 'organic', 'rank_absolute' => 3 ) );
		if ( false !== strpos( $task['keyword'], 'how' ) ) {
			$items[] = array( 'type' => 'ai_overview', 'rank_absolute' => 2 );
			$items[] = array( 'type' => 'paid', 'rank_absolute' => 'how b' === $task['keyword'] ? 5 : 1 );
		}
		$out[ $hash ] = wp_json_encode( array( 'status_code' => 20000, 'cost' => $cost, 'tasks' => array( array( 'status_code' => 20000, 'result' => array( array( 'items' => $items ) ) ) ) ) );
	}
	return $out;
}, 10, 2 );

reset_all();
$ad = function ( $terms, $device = 'mobile' ) { return call( 'POST', '/ad-checks', array( 'terms' => $terms, 'device' => $device, 'turnstile' => 'good' ) ); };
$fifty = array_map( function ( $i ) { return "term $i"; }, range( 1, 50 ) );
same( '51 terms refused', $ad( array_merge( $fifty, array( 'x' ) ) )[0], 422 );
same( '81 characters refused', $ad( array( str_repeat( 'a', 81 ) ) )[0], 422 );
same( 'no terms refused', $ad( array() )[0], 422 );
same( 'Turnstile refused', call( 'POST', '/ad-checks', array( 'terms' => array( 'a' ), 'turnstile' => 'bad' ) )[0], 403 );
settings( array( 'cap_adspend' => 0.19 ) );
same( '50 terms over the cap refused', $ad( $fifty )[0], 429 );
settings( array( 'cap_adspend' => 5 ) );

$broken = array( 'broken' );
$terms  = array( 'how a', 'how b', 'site:example.com piano', 'broken', '50% off+more', 'jane@example.com' );
$r      = $ad( $terms );
$run    = $r[1]['token'];
same( 'started, nothing cached', array( $r[0], array_slice( $r[1]['results'], 0, 5 ) ), array( 200, array_fill( 0, 5, null ) ) );
same( 'an email address is never looked up', $r[1]['results'][5]['aio'], null );
same( 'reserved', Alugence_Tools_Limits::today( 'ad-spend-checker' )['reserved'], 20000 );
same( 'eleven at once refused', call( 'POST', "/ad-checks/$run/lookup", array( 'terms' => array_slice( $fifty, 0, 11 ) ) )[0], 422 );
$r = call( 'POST', "/ad-checks/$run/lookup", array( 'terms' => array_merge( array_slice( $terms, 0, 5 ), array( 'not part of this check' ) ) ) )[1]['results'];
same( 'ad positions', array_column( $r, 'ad_position' ), array( 'above', 'below', null, null, null, null ) );
same( 'a failed lookup is unknown, never no', array_column( $r, 'aio' ), array( true, true, false, null, false, null ) );
same( 'operators stripped, symbols encoded, extras ignored', array_column( $calls, 'keyword' ), array( 'how a', 'how b', 'example.com piano', 'broken', '50%25 off%2Bmore' ) );
same( 'request settings', array_slice( $calls[0], 1 ), array( 'location_code' => 2826, 'language_code' => 'en', 'device' => 'mobile', 'depth' => 10, 'load_async_ai_overview' => true ) );
same( 'actual cost recorded', Alugence_Tools_Limits::today( 'ad-spend-checker' ), array( 'reserved' => 0, 'spent' => 12800 ) );
$dump = wp_json_encode( array( $wpdb->get_results( 'SELECT * FROM ' . Alugence_Tools_DB::table( 'serp' ) ), $wpdb->get_results( 'SELECT * FROM ' . Alugence_Tools_DB::table( 'runs' ) ) ) );
check( 'no readable terms stored', ! preg_match( '/piano|how a|jane/', $dump ) );
$retry = function () use ( $run ) { return call( 'POST', "/ad-checks/$run/lookup", array( 'terms' => array( 'broken' ) ) ); };
$retry();
$retry();
same( 'one retry, then no more paid calls', count( $calls ), 6 );
same( 'one report a day', $ad( array( 'something new' ) )[0], 429 );
$before = Alugence_Tools_Limits::today( 'ad-spend-checker' );
$r      = $ad( array( 'HOW A', 'how b' ) );
same( 'a repeat comes from the cache, free, even after the limit', array( $r[0], $r[1]['token'], $r[1]['results'][0]['aio'], count( $calls ), Alugence_Tools_Limits::today( 'ad-spend-checker' ) ), array( 200, null, true, 6, $before ) );
$wpdb->query( 'UPDATE ' . Alugence_Tools_DB::table( 'serp' ) . " SET checked_at = '" . gmdate( 'Y-m-d H:i:s', time() - 7 * DAY_IN_SECONDS - 60 ) . "'" );
same( 'the cache lasts seven days', $ad( array( 'how a' ) )[0], 429 );
foreach ( array( '', 'not json', '{"status_code":40100}', '{"status_code":20000,"tasks":[{"status_code":20000,"result":[{"items":[]}]}]}' ) as $body_text ) {
	same( "odd response is unknown: $body_text", Alugence_Ad_Spend_Checker::parse( $body_text )['aio'], null );
}
reset_all();
$ad( array( 'left hanging' ) );
$wpdb->query( 'UPDATE ' . Alugence_Tools_DB::table( 'runs' ) . " SET expires_at = '2020-01-01'" );
Alugence_Tools_Purge::run();
same( 'an abandoned check gives its money back', Alugence_Tools_Limits::today( 'ad-spend-checker' ), array( 'reserved' => 0, 'spent' => 0 ) );

/* ---- Leads and the legal gate ---- */

reset_all();
$lead = array( 'tool' => 'ad-spend-checker', 'name' => 'Sam <b>', 'email' => 'sam@example.com', 'company' => 'Co', 'marketing' => true, 'exposure' => 67.5, 'terms' => 'PRIVATETERM' );
same( 'ad lead', call( 'POST', '/leads', $lead )[0], 200 );
$row = $wpdb->get_row( 'SELECT * FROM ' . Alugence_Tools_DB::table( 'leads' ), ARRAY_A );
same( 'only headline and band stored', array( $row['verdict'], $row['details'], $row['name'], $row['marketing'] ), array( '67.5%, High exposure', '[]', 'Sam', '1' ) );
check( 'nothing extra stored or sent', false === strpos( wp_json_encode( array( $row, $mail ) ), 'PRIVATETERM' ) );
same( 'bad percentage', call( 'POST', '/leads', array_merge( $lead, array( 'exposure' => 'x' ) ) )[0], 422 );
same( 'bad email', call( 'POST', '/leads', array_merge( $lead, array( 'email' => 'nope' ) ) )[0], 422 );
call( 'POST', '/leads', array_merge( $lead, array( 'website' => 'spam' ) ) );
same( 'honeypot stores nothing', (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . Alugence_Tools_DB::table( 'leads' ) ), 1 );

$decision = array( 'tool' => 'decision-checker', 'name' => 'Sam', 'email' => 'sam@example.com', 'verdict' => 'LIKELY_ADM', 'stops' => array( 'MADE_UP' ), 'actions' => array( 'RESPOND', '<script>' ), 'answers' => array( 'use' => 'PRIVATEANSWER' ) );
$verdicts = array_keys( Alugence_Decision_Checker::content()['verdicts'] );
$decision['verdict'] = $verdicts[0];
same( 'decision checker is closed before legal review', call( 'POST', '/leads', $decision )[0], 503 );
check( 'visitors see the message, not the tool', false === strpos( do_shortcode( '[alugence_decision_checker]' ), 'data-alugence-config' ) );
settings( array( 'legal_approved' => 1, 'legal_reviewer' => 'A Solicitor', 'legal_date' => '2026-12-20', 'legal_version' => 'old-version' ) );
same( 'approval for another version does not count', Alugence_Tools::unavailable_reason( 'decision-checker' ), 'legal' );
settings( array( 'legal_version' => Alugence_Decision_Checker::rules_version() ) );
same( 'approval opens it', Alugence_Tools::unavailable_reason( 'decision-checker' ), '' );
$mail = array();
same( 'decision lead', call( 'POST', '/leads', $decision )[0], 200 );
$row = $wpdb->get_row( 'SELECT * FROM ' . Alugence_Tools_DB::table( 'leads' ) . ' ORDER BY id DESC LIMIT 1', ARRAY_A );
same( 'known codes only', $row['details'], '["RESPOND"]' );
check( 'raw answers never stored or sent', false === strpos( wp_json_encode( array( $row, $mail ) ), 'PRIVATEANSWER' ) );
$wpdb->query( 'UPDATE ' . Alugence_Tools_DB::table( 'leads' ) . " SET created_at = '2020-01-01'" );
Alugence_Tools_Purge::run();
same( 'old leads are deleted', (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . Alugence_Tools_DB::table( 'leads' ) ), 0 );

/* ---- Pages ---- */

Alugence_Tools::create_draft_pages();
same( 'pages are not made twice', Alugence_Tools::create_draft_pages(), 0 );
$status = $wpdb->get_var( "SELECT post_status FROM $wpdb->posts WHERE post_type = 'page' AND post_name = 'automated-decision-checker'" );
check( 'pages start as drafts, or stay as you left them', in_array( $status, array( 'draft', 'publish' ), true ), $status );

settings( array( 'legal_approved' => 0, 'legal_reviewer' => '', 'legal_date' => '', 'legal_version' => '' ) );
reset_all();
echo "{$GLOBALS['checks']} checks, {$GLOBALS['fails']} failed\n";
exit( $GLOBALS['fails'] ? 1 : 0 );
