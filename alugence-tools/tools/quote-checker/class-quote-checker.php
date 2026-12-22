<?php
/**
 * AI quote checker: endpoints and the background job.
 *
 * The browser uploads a quote, gets a random token back, and polls with it. The
 * upload is deleted as soon as the job ends, whether it worked or not.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Quote_Checker {

	const TOOL = 'quote-checker';
	const HOOK = 'alugence_quote_check';

	/** A running job this old has been killed by the server. */
	const STALLED_AFTER = 600;

	/** Errors we show. Anything else falls back to 'service'. */
	const MESSAGES = array(
		'service'    => "We couldn't finish this check because the analysis service didn't respond. Please try again later.",
		'unreadable' => "We couldn't read that document. Try a different file, or paste the text.",
		'too_long'   => 'That document is too long to check. Send the main sections only, or paste the text.',
		'incomplete' => "The analysis didn't finish properly, so we haven't shown a result. Please try again.",
		'stuck'      => 'This check took too long, so we stopped it. Please try again.',
	);

	public static function init() {
		add_action( 'rest_api_init', array( __CLASS__, 'routes' ) );
		add_action( self::HOOK, array( __CLASS__, 'process' ) );
	}

	public static function routes() {
		$token = '/quote-checks/(?P<token>[a-f0-9]{32})';
		Alugence_Tools_Rest::route( '/quote-checks', 'POST', array( __CLASS__, 'create' ), self::TOOL );
		// Existing reports stay readable and deletable even if the tool is switched off.
		Alugence_Tools_Rest::route( $token, 'GET', array( __CLASS__, 'read' ) );
		Alugence_Tools_Rest::route( $token, 'DELETE', array( __CLASS__, 'remove' ) );
		// Some hosts block DELETE.
		Alugence_Tools_Rest::route( $token . '/delete', 'POST', array( __CLASS__, 'remove' ) );
	}

	public static function config() {
		$list = Alugence_Quote_Scoring::checklist();
		return array(
			'competitorNote' => $list['competitorNote'],
			'checklist'      => array_values( $list['checks'] ),
			'maxBytes'       => min( Alugence_Quote_Documents::MAX_BYTES, wp_max_upload_size() ),
			'maxChars'       => Alugence_Quote_Documents::MAX_CHARS,
			'keepDays'       => (int) Alugence_Tools_Settings::get( 'retention_report_days' ),
			'pageUrl'        => self::page_url(),
		);
	}

	private static function page_url() {
		$page = get_page_by_path( Alugence_Tools::registry()[ self::TOOL ]['path'] );
		return $page && 'publish' === $page->post_status ? get_permalink( $page ) : home_url( '/' . Alugence_Tools::registry()[ self::TOOL ]['path'] . '/' );
	}

	/** Private link. The token sits after the #, so it never reaches server logs or referrers. */
	public static function link( $token ) {
		return self::page_url() . '#report=' . $token;
	}

	private static function runs() {
		return Alugence_Tools_DB::table( 'runs' );
	}

	private static function find( $token ) {
		global $wpdb;
		return $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::runs() . ' WHERE token_hash = %s AND tool = %s AND expires_at > %s', hash( 'sha256', $token ), self::TOOL, Alugence_Tools_DB::now() ) ); // phpcs:ignore WordPress.DB
	}

	private static function not_found() {
		return Alugence_Tools_Rest::error( 'gone', 'This report has been deleted or has expired.', 404 );
	}

	/* ---------------------------------------------------------------- Endpoints */

	public static function create( WP_REST_Request $request ) {
		global $wpdb;
		if ( ! rest_sanitize_boolean( $request->get_param( 'permission' ) ) ) {
			return Alugence_Tools_Rest::error( 'permission', "Please confirm you're allowed to share this document.", 422 );
		}
		$goal = mb_substr( sanitize_textarea_field( (string) $request->get_param( 'goal' ) ), 0, 500 );

		// Cheap checks first, so a bad file doesn't use up a visitor's daily check.
		$files = $request->get_file_params();
		$file  = isset( $files['file'] ) && is_array( $files['file'] ) ? $files['file'] : null;
		if ( $file && UPLOAD_ERR_NO_FILE !== (int) $file['error'] ) {
			if ( in_array( (int) $file['error'], array( UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE ), true ) || (int) $file['size'] > Alugence_Quote_Documents::MAX_BYTES ) {
				return Alugence_Tools_Rest::error( 'file', 'That file is too big. Try a smaller version, or paste the text.', 422 );
			}
			if ( UPLOAD_ERR_OK !== (int) $file['error'] || ! self::is_upload( $file['tmp_name'] ) ) {
				return Alugence_Tools_Rest::error( 'file', "The upload didn't finish. Please try again.", 422 );
			}
			$bytes = file_get_contents( $file['tmp_name'] ); // phpcs:ignore WordPress.WP.AlternativeFunctions
			$info  = Alugence_Quote_Documents::inspect( (string) $bytes );
			if ( ! is_wp_error( $info ) && 'docx' === $info['kind'] ) {
				$bytes        = Alugence_Quote_Documents::docx_text( $bytes );
				$info['kind'] = 'txt';
				if ( is_wp_error( $bytes ) ) {
					return $bytes;
				}
			}
		} else {
			$bytes = str_replace( "\r\n", "\n", wp_check_invalid_utf8( (string) $request->get_param( 'text' ), true ) );
			$info  = Alugence_Quote_Documents::inspect_text( $bytes );
		}
		if ( is_wp_error( $info ) ) {
			return $info;
		}

		if ( ! Alugence_Tools_Limits::turnstile_ok( $request->get_param( 'turnstile' ) ) ) {
			return Alugence_Tools_Rest::error( 'turnstile', "The security check didn't pass. Please try it again.", 403 );
		}
		if ( ! Alugence_Tools_Limits::take( self::TOOL, (int) Alugence_Tools_Settings::get( 'limit_quote' ) ) ) {
			return Alugence_Tools_Rest::visitor_limit_error();
		}
		$budget   = Alugence_Quote_Claude::input_budget( $info['pages'], $info['chars'] );
		$reserved = Alugence_Quote_Claude::cost( $budget, Alugence_Quote_Claude::MAX_OUTPUT );
		$day      = Alugence_Tools_Limits::reserve( self::TOOL, $reserved );
		if ( ! $day ) {
			Alugence_Tools_Limits::give_back( self::TOOL );
			return Alugence_Tools_Rest::cap_error();
		}

		$path  = Alugence_Quote_Documents::store( $bytes, $info['kind'] );
		$token = bin2hex( random_bytes( 16 ) );
		$ok    = $path && $wpdb->insert( // phpcs:ignore WordPress.DB
			self::runs(),
			array(
				'token_hash' => hash( 'sha256', $token ),
				'tool'       => self::TOOL,
				'status'     => 'queued',
				'data'       => wp_json_encode(
					array(
						'goal'   => $goal,
						'pages'  => $info['pages'],
						'budget' => $budget,
					)
				),
				'result'     => '',
				'notify'     => '',
				'file'       => $path,
				'reserved'   => $reserved,
				'spend_day'  => $day,
				'created_at' => Alugence_Tools_DB::now(),
				'expires_at' => Alugence_Tools_DB::now( DAY_IN_SECONDS * (int) Alugence_Tools_Settings::get( 'retention_report_days' ) ),
			)
		);
		if ( ! $ok ) {
			Alugence_Quote_Documents::delete( $path );
			Alugence_Tools_Limits::settle( self::TOOL, $day, $reserved, 0 );
			Alugence_Tools_Limits::give_back( self::TOOL );
			return Alugence_Tools_Rest::error( 'store', "We couldn't start the check. Please try again later.", 500 );
		}

		// Only the row number goes into the queue. Action Scheduler shows its arguments in wp-admin.
		as_enqueue_async_action( self::HOOK, array( (int) $wpdb->insert_id ), 'alugence-tools' );
		self::nudge_queue();
		return new WP_REST_Response( array( 'token' => $token ), 202 );
	}

	/** Filterable so the test suite can post a file without a real HTTP upload. */
	private static function is_upload( $path ) {
		return is_uploaded_file( $path ) || ( defined( 'ALUGENCE_TOOLS_TESTING' ) && ALUGENCE_TOOLS_TESTING );
	}

	/** Action Scheduler only starts itself from wp-admin, so ask WP-Cron to run it now. */
	private static function nudge_queue() {
		if ( ! wp_next_scheduled( 'action_scheduler_run_queue', array( 'Alugence' ) ) ) {
			wp_schedule_single_event( time() - 1, 'action_scheduler_run_queue', array( 'Alugence' ) );
		}
		spawn_cron();
	}

	public static function read( WP_REST_Request $request ) {
		$run = self::find( $request['token'] );
		if ( ! $run ) {
			return self::not_found();
		}
		if ( 'running' === $run->status && strtotime( $run->started_at . ' UTC' ) < time() - self::STALLED_AFTER ) {
			self::fail( (int) $run->id, 'stuck' );
			$run = self::find( $request['token'] );
		}
		if ( 'queued' === $run->status ) {
			self::nudge_queue();
		}
		$out = array( 'status' => $run->status );
		if ( 'done' === $run->status ) {
			$out['report']  = json_decode( $run->result, true );
			$out['created'] = gmdate( 'c', strtotime( $run->created_at . ' UTC' ) );
			$out['expires'] = gmdate( 'c', strtotime( $run->expires_at . ' UTC' ) );
		} elseif ( 'failed' === $run->status ) {
			$out['message'] = self::message( $run->error );
		}
		return $out;
	}

	private static function message( $error ) {
		return isset( self::MESSAGES[ $error ] ) ? self::MESSAGES[ $error ] : self::MESSAGES['service'];
	}

	public static function remove( WP_REST_Request $request ) {
		global $wpdb;
		$run = self::find( $request['token'] );
		if ( ! $run ) {
			return self::not_found();
		}
		Alugence_Quote_Documents::delete( $run->file );
		if ( 'queued' === $run->status && $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::runs() . " SET status = 'failed', reserved = 0 WHERE id = %d AND status = 'queued'", $run->id ) ) ) { // phpcs:ignore WordPress.DB
			Alugence_Tools_Limits::settle( self::TOOL, $run->spend_day, $run->reserved, 0 );
		}
		// A job already running keeps its own copy of the figures and still settles its cost.
		$wpdb->delete( self::runs(), array( 'id' => $run->id ) ); // phpcs:ignore WordPress.DB
		return array( 'deleted' => true );
	}

	/* ---------------------------------------------------------------- The job */

	public static function process( $id ) {
		global $wpdb;
		$id = (int) $id;
		// Claim it. If the queue runs the same job twice, the second one stops here.
		if ( 1 !== (int) $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::runs() . " SET status = 'running', started_at = %s WHERE id = %d AND status = 'queued'", Alugence_Tools_DB::now(), $id ) ) ) { // phpcs:ignore WordPress.DB
			return;
		}
		$run = $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::runs() . ' WHERE id = %d', $id ) ); // phpcs:ignore WordPress.DB

		// If PHP dies part way (out of memory, time limit), still delete the upload.
		$finished = false;
		register_shutdown_function(
			function () use ( &$finished, $id, $run ) {
				if ( ! $finished ) {
					Alugence_Quote_Documents::delete( $run->file );
					self::fail( $id, 'unreadable' );
				}
			}
		);

		$outcome = array(
			'data'  => null,
			'error' => 'service',
			'cost'  => 0,
		);
		$source  = array();
		try {
			$outcome = self::analyse( $run, $source );
		} catch ( \Throwable $e ) {
			// The message could quote the document, so log only the type.
			error_log( 'Alugence quote checker: ' . get_class( $e ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions
		} finally {
			Alugence_Quote_Documents::delete( $run->file );
		}
		$finished = true;

		if ( $outcome['error'] ) {
			self::fail( $id, $outcome['error'], $outcome['cost'], $run );
			return;
		}
		$report = Alugence_Quote_Scoring::report( $outcome['data'], $source );
		self::finish( $id, $run, $outcome['cost'], 'done', '', $report );
	}

	private static function analyse( $run, &$source ) {
		$data = json_decode( $run->data, true );
		$kind = pathinfo( $run->file, PATHINFO_EXTENSION );
		if ( ! is_file( $run->file ) ) {
			return array(
				'data'  => null,
				'error' => 'service',
				'cost'  => 0,
			);
		}
		$bytes = file_get_contents( $run->file ); // phpcs:ignore WordPress.WP.AlternativeFunctions

		// Read the text before calling the API, so a file that crashes the parser costs nothing.
		$pages = 'pdf' === $kind ? Alugence_Quote_Documents::pdf_pages( $bytes, $data['pages'] ) : array();
		if ( count( $pages ) > Alugence_Quote_Documents::MAX_PAGES ) {
			return array(
				'data'  => null,
				'error' => 'too_long',
				'cost'  => 0,
			);
		}
		$pages  = array_map( array( 'Alugence_Quote_Scoring', 'normalise' ), $pages );
		$source = array(
			'all'   => $pages ? implode( '', $pages ) : Alugence_Quote_Scoring::normalise( $bytes ),
			'pages' => $pages,
		);
		return Alugence_Quote_Claude::run( $kind, $bytes, $data['goal'], $data['budget'] );
	}

	/**
	 * Mark a job as failed. Safe to call twice.
	 *
	 * @param int      $id    Row id.
	 * @param string   $error Error code.
	 * @param int|null $cost  Actual cost in micros, or null if unknown.
	 * @param object   $run   Row, if the caller has it.
	 */
	public static function fail( $id, $error, $cost = null, $run = null ) {
		global $wpdb;
		$run = $run ? $run : $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::runs() . ' WHERE id = %d', $id ) ); // phpcs:ignore WordPress.DB
		if ( ! $run ) {
			return;
		}
		Alugence_Quote_Documents::delete( $run->file );
		if ( null === $cost ) {
			// It died mid-run. The API may have charged us, so count the full estimate. Queued jobs cost nothing.
			$cost = 'queued' === $run->status ? 0 : (int) $run->reserved;
		}
		self::finish( $id, $run, $cost, 'failed', $error, null );
	}

	private static function finish( $id, $run, $cost, $status, $error, $report ) {
		global $wpdb;
		// phpcs:disable WordPress.DB
		$changed = $wpdb->query(
			$wpdb->prepare(
				'UPDATE ' . self::runs() . " SET status = %s, error = %s, result = %s, data = '', file = '', reserved = 0 WHERE id = %d AND status IN ('queued','running')",
				$status,
				$error,
				$report ? wp_json_encode( $report ) : '',
				$id
			)
		);
		$row = $wpdb->get_row( $wpdb->prepare( 'SELECT status, notify FROM ' . self::runs() . ' WHERE id = %d', $id ) );
		if ( $changed || ! $row ) { // No row means the visitor deleted it while it ran. The cost is still real.
			Alugence_Tools_Limits::settle( self::TOOL, $run->spend_day, $run->reserved, $cost );
		}
		if ( ! $changed || ! $row || ! $row->notify ) {
			return;
		}
		$wpdb->update( self::runs(), array( 'notify' => '' ), array( 'id' => $id ) );
		// phpcs:enable
		foreach ( (array) json_decode( $row->notify, true ) as $to ) {
			Alugence_Tools_Leads::set_verdict( $to['lead'], self::verdict( $status, $report ) );
			$body = 'done' === $status
				? "Your quote check is ready:\n" . self::link( $to['token'] ) . "\n\nThis link is private. Anyone who has it can read the report." . self::keep_note()
				: self::message( $error );
			wp_mail( $to['email'], 'done' === $status ? 'Your quote check is ready' : "Your quote check didn't finish", "Hello {$to['name']},\n\n" . $body . Alugence_Tools_Leads::footer() );
		}
	}

	private static function keep_note() {
		return sprintf( ' We delete it %d days after the check, and you can delete it sooner from the report page.', (int) Alugence_Tools_Settings::get( 'retention_report_days' ) );
	}

	private static function verdict( $status, $report ) {
		if ( 'done' !== $status ) {
			return 'Check did not finish';
		}
		return $report['band'] ? $report['band'] . ' (' . $report['score'] . '/100)' : 'Not enough to assess';
	}

	/* ---------------------------------------------------------------- Leads */

	public static function lead( WP_REST_Request $request ) {
		$token = (string) $request->get_param( 'token' );
		$run   = preg_match( '/^[a-f0-9]{32}$/', $token ) ? self::find( $token ) : null;
		if ( ! $run ) {
			return self::not_found();
		}
		if ( 'failed' === $run->status ) {
			return Alugence_Tools_Rest::error( 'failed', self::message( $run->error ), 409 );
		}
		if ( 'done' === $run->status ) {
			return array(
				'verdict' => self::verdict( 'done', json_decode( $run->result, true ) ),
				'details' => array(),
				'subject' => 'Your quote check',
				'body'    => "Here's the private link to your quote check:\n" . self::link( $token ) . "\n\nAnyone who has the link can read the report." . self::keep_note(),
			);
		}
		return array(
			'verdict' => 'Waiting for the report',
			'details' => array(),
			'later'   => function ( $lead, $name, $email ) use ( $run, $token ) {
				global $wpdb;
				// phpcs:disable WordPress.DB
				$list   = (array) json_decode( (string) $wpdb->get_var( $wpdb->prepare( 'SELECT notify FROM ' . self::runs() . ' WHERE id = %d', $run->id ) ), true );
				$list[] = compact( 'lead', 'name', 'email', 'token' );
				$saved  = $wpdb->query( $wpdb->prepare( 'UPDATE ' . self::runs() . " SET notify = %s WHERE id = %d AND status IN ('queued','running')", wp_json_encode( array_values( array_filter( $list ) ) ), $run->id ) );
				// phpcs:enable
				if ( ! $saved ) {
					// It finished between the two steps, so send the link now.
					self::set_and_send( $lead, $name, $email, $token );
				}
			},
		);
	}

	private static function set_and_send( $lead, $name, $email, $token ) {
		$run = self::find( $token );
		if ( $run ) {
			Alugence_Tools_Leads::set_verdict( $lead, self::verdict( $run->status, json_decode( $run->result, true ) ) );
			$body = 'done' === $run->status ? "Your quote check is ready:\n" . self::link( $token ) : self::message( $run->error );
			wp_mail( $email, 'Your quote check', "Hello $name,\n\n" . $body . Alugence_Tools_Leads::footer() );
		}
	}
}
