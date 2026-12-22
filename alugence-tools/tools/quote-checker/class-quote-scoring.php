<?php
/**
 * Quote scoring and quote verification. Pure PHP with no WordPress calls, so
 * the rules can be tested on their own. The model never sets the score.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Quote_Scoring {

	const POINTS = array(
		'clear'   => 1.0,
		'partial' => 0.5,
		'missing' => 0.0,
	);

	public static function checklist() {
		static $list = null;
		if ( null === $list ) {
			$list = json_decode( file_get_contents( __DIR__ . '/checklist.json' ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		}
		return $list;
	}

	/**
	 * Score a report. Statuses other than clear, partial and missing (that is,
	 * not_applicable and unconfirmed) are left out of both totals.
	 *
	 * @param array $statuses Check id => status.
	 * @return array score, band, bandKey; all null when there's too little to assess.
	 */
	public static function score( $statuses ) {
		$list       = self::checklist();
		$earned     = 0.0;
		$applicable = 0;
		foreach ( $list['checks'] as $id => $check ) {
			$status = isset( $statuses[ $id ] ) ? $statuses[ $id ] : 'not_applicable';
			if ( isset( self::POINTS[ $status ] ) ) {
				$applicable += $check['weight'];
				$earned     += $check['weight'] * self::POINTS[ $status ];
			}
		}
		if ( $applicable < $list['minimumWeight'] ) {
			return array(
				'score'   => null,
				'band'    => null,
				'bandKey' => null,
			);
		}
		$score = (int) round( 100 * $earned / $applicable );
		foreach ( $list['bands'] as $band ) {
			if ( $score >= $band['min'] ) {
				break;
			}
		}
		return array(
			'score'   => $score,
			'band'    => $band['label'],
			'bandKey' => $band['key'],
		);
	}

	/**
	 * Check the model's JSON again: right shape, and exactly ten checks, each once.
	 *
	 * @param mixed $data Decoded JSON.
	 * @return bool
	 */
	public static function valid( $data ) {
		$strings = function ( $row, $keys ) {
			foreach ( $keys as $key ) {
				if ( ! isset( $row[ $key ] ) || ! is_string( $row[ $key ] ) ) {
					return false;
				}
			}
			return true;
		};
		$page    = function ( $row ) {
			return array_key_exists( 'page', $row ) && ( null === $row['page'] || is_int( $row['page'] ) );
		};

		if ( ! is_array( $data ) || ! $strings( $data, array( 'document_type', 'summary' ) )
			|| ! in_array( $data['document_type'], array( 'ai_proposal', 'other_technology_proposal', 'other' ), true )
			|| ! isset( $data['manipulation_detected'] ) || ! is_bool( $data['manipulation_detected'] )
			|| ! array_key_exists( 'simpler_option', $data ) || ! ( null === $data['simpler_option'] || is_string( $data['simpler_option'] ) ) ) {
			return false;
		}
		foreach ( array( 'checks', 'costs', 'vague_promises', 'questions' ) as $key ) {
			if ( ! isset( $data[ $key ] ) || ! is_array( $data[ $key ] ) || array_values( $data[ $key ] ) !== $data[ $key ] ) {
				return false;
			}
		}

		$seen = array();
		foreach ( $data['checks'] as $row ) {
			if ( ! is_array( $row ) || ! $strings( $row, array( 'id', 'status', 'finding', 'quote', 'why_it_matters' ) ) || ! $page( $row )
				|| ! in_array( $row['status'], array( 'clear', 'partial', 'missing', 'not_applicable' ), true ) ) {
				return false;
			}
			$seen[] = $row['id'];
		}
		$expected = array_keys( self::checklist()['checks'] );
		sort( $seen );
		sort( $expected );
		if ( $seen !== $expected ) {
			return false;
		}

		foreach ( $data['costs'] as $row ) {
			if ( ! is_array( $row ) || ! $strings( $row, array( 'item', 'amount_as_written', 'frequency', 'vat' ) ) || ! $page( $row )
				|| ! in_array( $row['frequency'], array( 'one_off', 'monthly', 'annual', 'usage_based', 'unclear' ), true )
				|| ! in_array( $row['vat'], array( 'included', 'excluded', 'not_stated' ), true ) ) {
				return false;
			}
		}
		foreach ( $data['vague_promises'] as $row ) {
			if ( ! is_array( $row ) || ! $strings( $row, array( 'quote', 'ask_for' ) ) || ! $page( $row ) ) {
				return false;
			}
		}
		foreach ( $data['questions'] as $row ) {
			if ( ! is_string( $row ) ) {
				return false;
			}
		}
		return true;
	}

	/**
	 * Make text comparable: PDF and Word extraction shuffles spacing, dashes and
	 * quotation marks, so level those and compare everything else exactly.
	 */
	public static function normalise( $text ) {
		if ( class_exists( 'Normalizer' ) ) {
			$folded = Normalizer::normalize( $text, Normalizer::FORM_KC );
			$text   = false === $folded ? $text : $folded;
		}
		$text = preg_replace( '/[\x{2010}-\x{2015}\x{2212}\x{00AD}\x{FE58}\x{FE63}\x{FF0D}]/u', '-', $text );
		$text = preg_replace( '/[\x{2018}\x{2019}\x{201A}\x{201B}\x{2032}`\x{00B4}]/u', "'", (string) $text );
		$text = preg_replace( '/[\x{201C}\x{201D}\x{201E}\x{201F}\x{2033}\x{00AB}\x{00BB}]/u', '"', (string) $text );
		return (string) preg_replace( '/[\s\p{Z}\p{Cf}]+/u', '', (string) $text );
	}

	/**
	 * Is this wording in the source?
	 *
	 * @param string $quote  Wording from the model.
	 * @param int    $page   Page the model cited, or null.
	 * @param array  $source all: normalised full text. pages: normalised text by page number, empty when there are no pages.
	 * @return string found, scan or absent.
	 */
	public static function verify( $quote, $page, $source, $min = 6 ) {
		$needle = trim( self::normalise( $quote ), '"\'' );
		if ( mb_strlen( $needle ) < $min ) {
			return 'absent';
		}
		if ( '' !== $source['all'] && false !== strpos( $source['all'], $needle ) ) {
			return 'found';
		}
		// A page image has no text to check against, so we label the quote instead.
		if ( $source['pages'] ) {
			if ( '' === $source['all'] ) {
				return 'scan';
			}
			if ( $page && isset( $source['pages'][ $page ] ) && mb_strlen( $source['pages'][ $page ] ) < 25 ) {
				return 'scan';
			}
		}
		return 'absent';
	}

	/**
	 * Turn validated model output into the report we store and show.
	 */
	public static function report( $data, $source ) {
		$list      = self::checklist();
		$has_pages = (bool) $source['pages'];
		$last_page = $has_pages ? max( array_keys( $source['pages'] ) ) : 0;
		$page_of   = function ( $page ) use ( $has_pages, $last_page ) {
			return $has_pages && $page >= 1 && $page <= $last_page ? $page : null;
		};
		$cut       = function ( $text, $length ) {
			return mb_substr( trim( $text ), 0, $length );
		};
		$other     = 'other' === $data['document_type'];

		$by_id = array();
		foreach ( $data['checks'] as $row ) {
			$by_id[ $row['id'] ] = $row;
		}

		$checks   = array();
		$statuses = array();
		foreach ( $list['checks'] as $id => $meta ) {
			$row    = $by_id[ $id ];
			$status = $other ? 'not_applicable' : $row['status'];
			$quote  = '';
			$scan   = false;
			if ( 'clear' === $status || 'partial' === $status ) {
				$match = self::verify( $row['quote'], $row['page'], $source );
				if ( 'absent' !== $match ) {
					$quote = $cut( $row['quote'], 400 );
					$scan  = 'scan' === $match;
				} elseif ( 'clear' === $status ) {
					$status = 'unconfirmed';
				}
			}
			$statuses[ $id ] = $status;
			$checks[]        = array(
				'id'      => $id,
				'label'   => $meta['label'],
				'status'  => $status,
				'finding' => 'unconfirmed' === $status ? '' : $cut( $row['finding'], 500 ),
				'quote'   => $quote,
				'scan'    => $scan,
				'page'    => $quote ? $page_of( $row['page'] ) : null,
				'why'     => $cut( $row['why_it_matters'], 500 ),
			);
		}

		$costs = array();
		foreach ( $other ? array() : $data['costs'] as $row ) {
			$match = self::verify( $row['amount_as_written'], $row['page'], $source, 1 );
			if ( 'absent' !== $match && count( $costs ) < 40 ) {
				$costs[] = array(
					'item'      => $cut( $row['item'], 200 ),
					'amount'    => $cut( $row['amount_as_written'], 120 ),
					'frequency' => $row['frequency'],
					'vat'       => $row['vat'],
					'scan'      => 'scan' === $match,
					'page'      => $page_of( $row['page'] ),
				);
			}
		}

		$vague = array();
		foreach ( $other ? array() : $data['vague_promises'] as $row ) {
			$match = self::verify( $row['quote'], $row['page'], $source );
			if ( 'absent' !== $match && count( $vague ) < 12 ) {
				$vague[] = array(
					'quote' => $cut( $row['quote'], 400 ),
					'ask'   => $cut( $row['ask_for'], 500 ),
					'scan'  => 'scan' === $match,
					'page'  => $page_of( $row['page'] ),
				);
			}
		}

		$questions = array();
		foreach ( $other ? array() : $data['questions'] as $question ) {
			if ( '' !== trim( $question ) && count( $questions ) < 8 ) {
				$questions[] = $cut( $question, 400 );
			}
		}

		return array_merge(
			self::score( $statuses ),
			array(
				'type'      => $data['document_type'],
				'flagged'   => $data['manipulation_detected'],
				'summary'   => $cut( $data['summary'], 700 ),
				'checks'    => $checks,
				'costs'     => $costs,
				'vague'     => $vague,
				'questions' => $questions,
				'simpler'   => $other || null === $data['simpler_option'] ? '' : $cut( $data['simpler_option'], 400 ),
			)
		);
	}
}
