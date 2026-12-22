<?php
/**
 * AI Overview ad spend checker: looks up search results for a list of terms.
 *
 * Costs, clicks and campaign names never reach this code. The browser starts a
 * check with up to 50 terms, then sends them back in tens so no single request
 * runs long enough to time out.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Ad_Spend_Checker {

	const TOOL         = 'ad-spend-checker';
	const MAX_TERMS    = 50;
	const MAX_LENGTH   = 80;
	const BATCH        = 10;
	const MAX_ATTEMPTS = 2;
	const LOCATION     = 2826; // United Kingdom. Confirm with DataForSEO's locations endpoint.
	const LANGUAGE     = 'en';
	const CACHE_DAYS   = 7;

	/** Reserved per lookup, in millionths of a dollar. The real cost comes back with each response. */
	const ESTIMATE = 4000;

	const BANDS = array(
		array( 50, 'High exposure' ),
		array( 25, 'Moderate exposure' ),
		array( 0, 'Low exposure' ),
	);

	public static function init() {
		add_action( 'rest_api_init', array( __CLASS__, 'routes' ) );
	}

	public static function routes() {
		Alugence_Tools_Rest::route( '/ad-checks', 'POST', array( __CLASS__, 'create' ), self::TOOL );
		Alugence_Tools_Rest::route( '/ad-checks/(?P<token>[a-f0-9]{32})/lookup', 'POST', array( __CLASS__, 'lookup' ), self::TOOL );
	}

	public static function config() {
		$url = plugins_url( 'tools/' . self::TOOL . '/', ALUGENCE_TOOLS_FILE );
		$ver = '?ver=' . ALUGENCE_TOOLS_VERSION;
		return array(
			'workerUrl'   => $url . 'worker.js' . $ver,
			'parserUrl'   => $url . 'parse.js' . $ver,
			'sampleUrl'   => $url . 'sample-search-terms.csv' . $ver,
			'maxTerms'    => self::MAX_TERMS,
			'maxLength'   => self::MAX_LENGTH,
			'batch'       => self::BATCH,
			'bands'       => self::BANDS,
			'multipliers' => array(
				'test'   => (float) Alugence_Tools_Settings::get( 'ads_test_multiplier' ),
				'review' => (float) Alugence_Tools_Settings::get( 'ads_review_multiplier' ),
			),
		);
	}

	/* ---------------------------------------------------------------- Terms */

	/** Remove search operators (they multiply the charge by five) and tidy spaces. */
	public static function clean( $term ) {
		$term = wp_check_invalid_utf8( (string) $term, true );
		$term = preg_replace( '/[\x00-\x1F\x7F"]+/u', ' ', $term );
		$term = preg_replace( '/(^|\s)-?(?:all(?:inanchor|intext|intitle|inurl)|cache|define|filetype|ext|id|inanchor|info|intext|intitle|inurl|link|related|site):\s*/iu', '$1', (string) $term );
		$term = preg_replace( '/(^|\s)[-+](?=\S)/u', '$1', (string) $term );
		return mb_strtolower( trim( (string) preg_replace( '/\s+/u', ' ', (string) $term ) ) );
	}

	/** Second line of defence. The browser removes these before sending. */
	private static function looks_personal( $term ) {
		return preg_match( '/\S+@\S+\.\S+/', $term ) || preg_match( '/(?:\+|\b)\d(?:[\s().-]*\d){8,}/', $term );
	}

	/** Keyed hash, so a leaked cache can't be matched against a list of likely searches. */
	private static function hash( $term ) {
		return hash_hmac( 'sha256', $term, wp_salt( 'secure_auth' ) );
	}

	/**
	 * @return array|WP_Error Cleaned terms in the order given.
	 */
	private static function read_terms( WP_REST_Request $request, $max ) {
		$terms = $request->get_param( 'terms' );
		if ( ! is_array( $terms ) || ! $terms || count( $terms ) > $max ) {
			return Alugence_Tools_Rest::error( 'terms', sprintf( 'Please send between 1 and %d search terms.', $max ), 422 );
		}
		$out = array();
		foreach ( $terms as $term ) {
			if ( ! is_string( $term ) || mb_strlen( $term ) > self::MAX_LENGTH ) {
				return Alugence_Tools_Rest::error( 'terms', sprintf( 'Search terms can be up to %d characters.', self::MAX_LENGTH ), 422 );
			}
			$out[] = self::clean( $term );
		}
		return $out;
	}

	/* ---------------------------------------------------------------- Endpoints */

	/** Start a check. Cached terms come back at once; null means "send it to /lookup". */
	public static function create( WP_REST_Request $request ) {
		global $wpdb;
		$terms = self::read_terms( $request, self::MAX_TERMS );
		if ( is_wp_error( $terms ) ) {
			return $terms;
		}
		$device = 'desktop' === $request->get_param( 'device' ) ? 'desktop' : 'mobile';
		if ( ! Alugence_Tools_Limits::turnstile_ok( $request->get_param( 'turnstile' ) ) ) {
			return Alugence_Tools_Rest::error( 'turnstile', "The security check didn't pass. Please try it again.", 403 );
		}

		$cached  = self::cached( array_map( array( __CLASS__, 'hash' ), $terms ), $device );
		$results = array();
		$pending = array();
		foreach ( $terms as $term ) {
			$hash = self::hash( $term );
			if ( isset( $cached[ $hash ] ) ) {
				$results[] = $cached[ $hash ];
			} elseif ( '' === $term || self::looks_personal( $term ) ) {
				$results[] = self::unknown();
			} else {
				$results[]        = null;
				$pending[ $hash ] = 0;
			}
		}
		if ( ! $pending ) {
			return array( 'token' => null, 'results' => $results ); // All from cache: free, so it doesn't use the daily report.
		}

		if ( ! Alugence_Tools_Limits::take( self::TOOL, (int) Alugence_Tools_Settings::get( 'limit_adspend' ) ) ) {
			return Alugence_Tools_Rest::visitor_limit_error();
		}
		$reserved = self::ESTIMATE * count( $pending );
		$day      = Alugence_Tools_Limits::reserve( self::TOOL, $reserved );
		if ( ! $day ) {
			Alugence_Tools_Limits::give_back( self::TOOL );
			return Alugence_Tools_Rest::cap_error();
		}
		$token = bin2hex( random_bytes( 16 ) );
		$ok    = $wpdb->insert( // phpcs:ignore WordPress.DB
			Alugence_Tools_DB::table( 'runs' ),
			array(
				'token_hash' => hash( 'sha256', $token ),
				'tool'       => self::TOOL,
				'status'     => 'open',
				'data'       => wp_json_encode( array( 'device' => $device, 'pending' => $pending ) ),
				'result'     => '',
				'notify'     => '',
				'reserved'   => $reserved,
				'spend_day'  => $day,
				'created_at' => Alugence_Tools_DB::now(),
				'expires_at' => Alugence_Tools_DB::now( HOUR_IN_SECONDS ),
			)
		);
		if ( ! $ok ) {
			Alugence_Tools_Limits::settle( self::TOOL, $day, $reserved, 0 );
			Alugence_Tools_Limits::give_back( self::TOOL );
			return Alugence_Tools_Rest::error( 'store', "We couldn't start the check. Please try again later.", 500 );
		}
		return array( 'token' => $token, 'results' => $results );
	}

	/** Look up one batch from a check that has already been paid for. */
	public static function lookup( WP_REST_Request $request ) {
		global $wpdb;
		$terms = self::read_terms( $request, self::BATCH );
		if ( is_wp_error( $terms ) ) {
			return $terms;
		}
		$token_hash = hash( 'sha256', $request['token'] );
		$lock       = 'alugence_' . substr( $token_hash, 0, 40 );
		// phpcs:disable WordPress.DB
		if ( '1' !== (string) $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK(%s, 0)', $lock ) ) ) {
			return Alugence_Tools_Rest::error( 'busy', 'This check is already running.', 409 );
		}
		try {
			return self::lookup_locked( $terms, $token_hash );
		} finally {
			$wpdb->query( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', $lock ) );
		}
		// phpcs:enable
	}

	private static function lookup_locked( $terms, $token_hash ) {
		global $wpdb;
		$table = Alugence_Tools_DB::table( 'runs' );
		$run   = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM $table WHERE token_hash = %s AND tool = %s AND expires_at > %s", $token_hash, self::TOOL, Alugence_Tools_DB::now() ) ); // phpcs:ignore WordPress.DB
		if ( ! $run ) {
			return Alugence_Tools_Rest::error( 'gone', 'This check has expired. Please start again.', 404 );
		}
		$data   = json_decode( $run->data, true );
		$hashes = array_map( array( __CLASS__, 'hash' ), $terms );
		$cached = self::cached( $hashes, $data['device'] );

		// Only look up terms this check was opened with, and never more than twice.
		$first = array();
		$retry = array();
		foreach ( $hashes as $i => $hash ) {
			if ( isset( $cached[ $hash ] ) || ! isset( $data['pending'][ $hash ] ) ) {
				continue;
			}
			if ( 0 === $data['pending'][ $hash ] ) {
				$first[ $hash ] = $terms[ $i ];
			} elseif ( $data['pending'][ $hash ] < self::MAX_ATTEMPTS ) {
				$retry[ $hash ] = $terms[ $i ];
			}
		}
		// The first attempt was reserved when the check opened. A retry needs its own.
		$retry_day = $retry ? Alugence_Tools_Limits::reserve( self::TOOL, self::ESTIMATE * count( $retry ) ) : '';
		if ( $retry && ! $retry_day ) {
			return Alugence_Tools_Rest::cap_error();
		}

		$todo = $first + $retry;
		if ( $todo ) {
			foreach ( array_keys( $todo ) as $hash ) {
				++$data['pending'][ $hash ];
			}
			$first_cost = self::ESTIMATE * count( $first );
			// Record the attempt before calling, so a crash can't lead to unlimited paid retries.
			$wpdb->update( $table, array( 'data' => wp_json_encode( $data ), 'reserved' => max( 0, $run->reserved - $first_cost ) ), array( 'id' => $run->id ) ); // phpcs:ignore WordPress.DB

			$cost = 0;
			foreach ( self::fetch( $todo, $data['device'] ) as $hash => $body ) {
				$found = self::parse( $body );
				$cost += $found['cost'];
				if ( null !== $found['aio'] ) {
					$cached[ $hash ] = self::remember( $hash, $data['device'], $found );
				}
			}
			if ( $first ) {
				Alugence_Tools_Limits::settle( self::TOOL, $run->spend_day, $first_cost, $retry ? 0 : $cost );
			}
			if ( $retry ) {
				Alugence_Tools_Limits::settle( self::TOOL, $retry_day, self::ESTIMATE * count( $retry ), $cost );
			}
		}

		return array(
			'results' => array_map(
				function ( $hash ) use ( $cached ) {
					return isset( $cached[ $hash ] ) ? $cached[ $hash ] : self::unknown();
				},
				$hashes
			),
		);
	}

	/* ---------------------------------------------------------------- DataForSEO */

	/** Send up to ten live lookups at once. Each live call holds one task. */
	private static function fetch( $terms, $device ) {
		$base     = defined( 'ALUGENCE_DATAFORSEO_BASE' ) ? untrailingslashit( ALUGENCE_DATAFORSEO_BASE ) : 'https://api.dataforseo.com';
		$auth     = base64_encode( Alugence_Tools_Settings::secret( 'ALUGENCE_DATAFORSEO_LOGIN' ) . ':' . Alugence_Tools_Settings::secret( 'ALUGENCE_DATAFORSEO_PASSWORD' ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
		$requests = array();
		foreach ( $terms as $hash => $term ) {
			$requests[ $hash ] = array(
				'url'     => $base . '/v3/serp/google/organic/live/advanced',
				'type'    => 'POST',
				'headers' => array(
					'Authorization' => 'Basic ' . $auth,
					'Content-Type'  => 'application/json',
				),
				'data'    => wp_json_encode(
					array(
						array(
							'keyword'                => str_replace( array( '%', '+' ), array( '%25', '%2B' ), $term ), // They URL-decode this field.
							'location_code'          => self::LOCATION,
							'language_code'          => self::LANGUAGE,
							'device'                 => $device,
							'depth'                  => 10,
							'load_async_ai_overview' => true,
						),
					)
				),
			);
		}

		/** Lets tests stand in for the API. Return hash => response body. */
		$mock = apply_filters( 'alugence_tools_dataforseo', null, $requests );
		if ( null !== $mock ) {
			return array_merge( array_fill_keys( array_keys( $requests ), '' ), $mock );
		}

		try {
			$responses = \WpOrg\Requests\Requests::request_multiple(
				$requests,
				array(
					'timeout'         => 50,
					'connect_timeout' => 10,
					'verify'          => ABSPATH . WPINC . '/certificates/ca-bundle.crt',
					'useragent'       => 'Alugence Tools',
				)
			);
		} catch ( \Throwable $e ) {
			$responses = array();
		}
		$out = array();
		foreach ( $requests as $hash => $unused ) {
			$r            = isset( $responses[ $hash ] ) ? $responses[ $hash ] : null;
			$out[ $hash ] = $r instanceof \WpOrg\Requests\Response && 200 === (int) $r->status_code ? $r->body : '';
		}
		return $out;
	}

	/**
	 * Read one response. Anything unexpected is aio = null, meaning unknown. It is
	 * never "no AI Overview".
	 */
	public static function parse( $body ) {
		$out  = array(
			'aio'      => null,
			'aio_rank' => null,
			'ad_rank'  => null,
			'cost'     => 0,
		);
		$json = json_decode( (string) $body, true );
		if ( ! is_array( $json ) ) {
			$out['cost'] = self::ESTIMATE; // We don't know, so assume we were charged.
			return $out;
		}
		$out['cost'] = isset( $json['cost'] ) && is_numeric( $json['cost'] ) ? (int) round( 1e6 * $json['cost'] ) : self::ESTIMATE;
		$task        = isset( $json['tasks'][0] ) ? $json['tasks'][0] : null;
		if ( ! isset( $json['status_code'], $task['status_code'] ) || 20000 !== (int) $json['status_code'] || 20000 !== (int) $task['status_code'] || ! isset( $task['result'][0]['items'] ) || ! is_array( $task['result'][0]['items'] ) || ! $task['result'][0]['items'] ) {
			return $out;
		}
		$out['aio'] = false;
		foreach ( $task['result'][0]['items'] as $item ) {
			$type = isset( $item['type'] ) ? $item['type'] : '';
			$rank = isset( $item['rank_absolute'] ) ? (int) $item['rank_absolute'] : null;
			if ( 'ai_overview' === $type ) {
				$out['aio']      = true;
				$out['aio_rank'] = null === $out['aio_rank'] ? $rank : min( $out['aio_rank'], $rank );
			} elseif ( 'paid' === $type && null !== $rank ) {
				$out['ad_rank'] = null === $out['ad_rank'] ? $rank : min( $out['ad_rank'], $rank );
			}
		}
		return $out;
	}

	/* ---------------------------------------------------------------- Cache */

	private static function unknown() {
		return array( 'aio' => null, 'aio_rank' => null, 'ad_rank' => null, 'ad_position' => null, 'checked_at' => null );
	}

	private static function public_row( $aio, $aio_rank, $ad_rank, $checked_at ) {
		$position = null;
		if ( $aio ) {
			$position = 'no_ad_seen';
			if ( null !== $ad_rank && null !== $aio_rank ) {
				$position = (int) $ad_rank < (int) $aio_rank ? 'above' : 'below';
			}
		}
		return array(
			'aio'         => (bool) $aio,
			'aio_rank'    => null === $aio_rank ? null : (int) $aio_rank,
			'ad_rank'     => null === $ad_rank ? null : (int) $ad_rank,
			'ad_position' => $position, // The first ad found, which may not be the visitor's own.
			'checked_at'  => gmdate( 'c', strtotime( $checked_at . ' UTC' ) ),
		);
	}

	private static function cached( $hashes, $device ) {
		global $wpdb;
		$marks = implode( ',', array_fill( 0, count( $hashes ), '%s' ) );
		$rows  = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM ' . Alugence_Tools_DB::table( 'serp' ) . " WHERE device = %s AND checked_at > %s AND term_hash IN ($marks)", array_merge( array( $device, Alugence_Tools_DB::now( -self::CACHE_DAYS * DAY_IN_SECONDS ) ), $hashes ) ) ); // phpcs:ignore WordPress.DB
		$out   = array();
		foreach ( $rows as $row ) {
			$out[ $row->term_hash ] = self::public_row( (int) $row->aio, $row->aio_rank, $row->ad_rank, $row->checked_at );
		}
		return $out;
	}

	private static function remember( $hash, $device, $found ) {
		global $wpdb;
		$now = Alugence_Tools_DB::now();
		$wpdb->replace( // phpcs:ignore WordPress.DB
			Alugence_Tools_DB::table( 'serp' ),
			array(
				'term_hash'  => $hash,
				'device'     => $device,
				'aio'        => $found['aio'] ? 1 : 0,
				'aio_rank'   => $found['aio_rank'],
				'ad_rank'    => $found['ad_rank'],
				'checked_at' => $now,
			)
		);
		return self::public_row( $found['aio'], $found['aio_rank'], $found['ad_rank'], $now );
	}

	/* ---------------------------------------------------------------- Leads */

	/** Only the headline percentage is accepted. The band is worked out here. */
	public static function lead( WP_REST_Request $request ) {
		$value = $request->get_param( 'exposure' );
		if ( ! is_numeric( $value ) || $value < 0 || $value > 100 ) {
			return Alugence_Tools_Rest::error( 'exposure', 'Please run the check again.', 422 );
		}
		$percent = str_replace( '.0', '', number_format( (float) $value, 1, '.', '' ) );
		foreach ( self::BANDS as $band ) {
			if ( (float) $value >= $band[0] ) {
				break;
			}
		}
		return array(
			'verdict' => "$percent%, {$band[1]}",
			'details' => array(),
			'subject' => 'Your AI Overview ad spend check',
			'body'    => "Your headline result: $percent% of the spend we checked was on searches showing an AI Overview ({$band[1]}).\n\nThis measures exposure, not waste. An AI Overview on a search doesn't prove it reduced your clicks.\n\nWe only received this headline figure. For the full table, use the download buttons on the results page.",
		);
	}
}
