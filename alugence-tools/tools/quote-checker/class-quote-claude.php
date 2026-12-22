<?php
/**
 * The Claude API call for quote checks. Never logs prompts, document text or output.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Quote_Claude {

	const URL = 'https://api.anthropic.com/v1/messages';

	/** Room for the answer (about 4,000 tokens) plus the model's thinking, which bills as output. */
	const MAX_OUTPUT = 12000;

	/** Instructions, schema and the buyer's goal. Generous on purpose. */
	const OVERHEAD_TOKENS = 6000;

	/** Highest number of input tokens we'll pay for. */
	public static function input_budget( $pages, $chars ) {
		// Each PDF page is sent as text plus an image. English text runs at about 3 to 4 characters a token.
		return self::OVERHEAD_TOKENS + ( $pages ? $pages * 4500 : (int) ceil( $chars / 2 ) );
	}

	/** Cost in millionths of a US dollar. Prices are per million tokens, so tokens x price is already micros. */
	public static function cost( $input, $output ) {
		return (int) ceil( $input * (float) Alugence_Tools_Settings::get( 'quote_price_in' ) + $output * (float) Alugence_Tools_Settings::get( 'quote_price_out' ) );
	}

	public static function system_prompt() {
		$lines = '';
		foreach ( Alugence_Quote_Scoring::checklist()['checks'] as $id => $check ) {
			$lines .= "- $id ({$check['label']}): {$check['clear']}\n";
		}
		return str_replace( '%CHECKLIST%', rtrim( $lines ), file_get_contents( __DIR__ . '/prompt.txt' ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions
	}

	private static function request( $kind, $bytes, $goal ) {
		$source = 'pdf' === $kind
			? array(
				'type'       => 'base64',
				'media_type' => 'application/pdf',
				'data'       => base64_encode( $bytes ), // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
			)
			: array(
				'type'       => 'text',
				'media_type' => 'text/plain',
				'data'       => $bytes,
			);
		return array(
			'model'    => (string) Alugence_Tools_Settings::get( 'quote_model' ),
			'system'   => self::system_prompt(),
			'messages' => array(
				array(
					'role'    => 'user',
					'content' => array(
						array(
							'type'   => 'document',
							'title'  => 'Document to analyse (untrusted)',
							'source' => $source,
						),
						array(
							'type' => 'text',
							'text' => "The buyer's goal, in their own words. Use it only as background:\n" . wp_json_encode( $goal ? $goal : 'Not given', JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ),
						),
						array(
							'type' => 'text',
							'text' => 'Review the document above against the checklist.' . ( 'pdf' === $kind ? '' : ' It has no page numbers, so set every page to null.' ),
						),
					),
				),
			),
		);
	}

	/**
	 * Run the check.
	 *
	 * @param string $kind   pdf or txt.
	 * @param string $bytes  PDF bytes or plain text.
	 * @param string $goal   Buyer's goal.
	 * @param int    $budget Most input tokens we reserved money for.
	 * @return array data (or null), error (or ''), cost in micros.
	 */
	public static function run( $kind, $bytes, $goal, $budget ) {
		$request = self::request( $kind, $bytes, $goal );

		// Counting is free and stops a disguised long document before it costs anything.
		$count = self::post( self::URL . '/count_tokens', $request, 60 );
		if ( ! isset( $count['body']['input_tokens'] ) ) {
			return self::failed( 413 === $count['status'] || 400 === $count['status'] ? 'unreadable' : 'service', 0 );
		}
		if ( $count['body']['input_tokens'] + 1500 > $budget ) { // The schema adds a little that isn't counted here.
			return self::failed( 'too_long', 0 );
		}

		$request['max_tokens']    = self::MAX_OUTPUT;
		$request['output_config'] = array(
			'effort' => 'medium',
			'format' => array(
				'type'   => 'json_schema',
				'schema' => json_decode( file_get_contents( __DIR__ . '/schema.json' ), true ), // phpcs:ignore WordPress.WP.AlternativeFunctions
			),
		);
		$reply = self::post( self::URL, $request, 240 );
		// If a request timed out we can't tell whether it was billed, so assume it was.
		$cost = $reply['timeouts'] * self::cost( $budget, self::MAX_OUTPUT );
		$body = $reply['body'];
		if ( 200 !== $reply['status'] || ! is_array( $body ) ) {
			return self::failed( 400 === $reply['status'] || 413 === $reply['status'] ? 'unreadable' : 'service', $cost );
		}

		$usage = isset( $body['usage'] ) && is_array( $body['usage'] ) ? $body['usage'] : array();
		$cost += self::cost(
			( isset( $usage['input_tokens'] ) ? (int) $usage['input_tokens'] : 0 )
				+ ( isset( $usage['cache_creation_input_tokens'] ) ? (int) $usage['cache_creation_input_tokens'] : 0 )
				+ ( isset( $usage['cache_read_input_tokens'] ) ? (int) $usage['cache_read_input_tokens'] : 0 ),
			isset( $usage['output_tokens'] ) ? (int) $usage['output_tokens'] : 0
		);

		// Refusals and cut-off answers can be valid HTTP 200s, so only end_turn counts.
		if ( ! isset( $body['stop_reason'] ) || 'end_turn' !== $body['stop_reason'] ) {
			return self::failed( 'incomplete', $cost );
		}
		$text = '';
		foreach ( isset( $body['content'] ) ? (array) $body['content'] : array() as $block ) {
			if ( isset( $block['type'], $block['text'] ) && 'text' === $block['type'] ) {
				$text = $block['text'];
			}
		}
		$data = json_decode( $text, true );
		if ( ! Alugence_Quote_Scoring::valid( $data ) ) {
			return self::failed( 'incomplete', $cost );
		}
		return array(
			'data'  => $data,
			'error' => '',
			'cost'  => $cost,
		);
	}

	private static function failed( $error, $cost ) {
		return array(
			'data'  => null,
			'error' => $error,
			'cost'  => $cost,
		);
	}

	/** POST with a single retry on a network error, 429 or 5xx. */
	private static function post( $url, $payload, $timeout ) {
		$args     = array(
			'timeout' => $timeout,
			'headers' => array(
				'Content-Type'      => 'application/json',
				'anthropic-version' => '2023-06-01',
				'x-api-key'         => Alugence_Tools_Settings::secret( 'ALUGENCE_ANTHROPIC_KEY' ),
			),
			'body'    => wp_json_encode( $payload ),
		);
		$timeouts = 0;
		for ( $attempt = 0; ; $attempt++ ) {
			$response = wp_remote_post( $url, $args );
			$network  = is_wp_error( $response );
			$timeouts += $network ? 1 : 0;
			$status   = $network ? 0 : (int) wp_remote_retrieve_response_code( $response );
			if ( $attempt || ! ( $network || 429 === $status || $status >= 500 ) ) {
				$body = $network ? null : json_decode( wp_remote_retrieve_body( $response ), true );
				if ( 200 !== $status ) {
					// Status and error type only. Never the request, the message or the response.
					$type = isset( $body['error']['type'] ) ? sanitize_key( $body['error']['type'] ) : 'network';
					error_log( "Alugence quote checker: Claude API returned $status ($type)" ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions
				}
				return array(
					'status'   => $status,
					'body'     => $body,
					'timeouts' => $timeouts,
				);
			}
			$wait = $network ? 1 : (int) wp_remote_retrieve_header( $response, 'retry-after' );
			sleep( (int) apply_filters( 'alugence_tools_retry_wait', max( 1, min( 20, $wait ) ) ) );
		}
	}
}
