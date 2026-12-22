<?php
/**
 * Cost protection: Turnstile, per-visitor daily limits and daily spend caps.
 *
 * Every counter changes in a single conditional UPDATE, so simultaneous
 * requests can't both take the last slot or overshoot the cap.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Tools_Limits {

	public static function day() {
		return wp_date( 'Y-m-d' );
	}

	/** Visitor IP. Only trusts a proxy header if wp-config.php names one. */
	public static function ip() {
		$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '';
		if ( defined( 'ALUGENCE_TRUSTED_IP_HEADER' ) ) {
			// For example 'HTTP_CF_CONNECTING_IP' when every request arrives through Cloudflare.
			$key = (string) ALUGENCE_TRUSTED_IP_HEADER;
			if ( ! empty( $_SERVER[ $key ] ) ) {
				$forwarded = trim( explode( ',', sanitize_text_field( wp_unslash( $_SERVER[ $key ] ) ) )[0] );
				$ip        = filter_var( $forwarded, FILTER_VALIDATE_IP ) ? $forwarded : $ip;
			}
		}
		return filter_var( $ip, FILTER_VALIDATE_IP ) ? $ip : '0.0.0.0';
	}

	/** Random salt for one day. The hourly purge deletes old ones, so hashes can't be linked across days. */
	private static function salt( $day ) {
		global $wpdb;
		$name = 'alugence_salt_' . $day;
		$get  = $wpdb->prepare( "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", $name );
		$salt = $wpdb->get_var( $get ); // phpcs:ignore WordPress.DB
		if ( ! $salt ) {
			$wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'off')", $name, bin2hex( random_bytes( 32 ) ) ) ); // phpcs:ignore WordPress.DB
			$salt = $wpdb->get_var( $get ); // phpcs:ignore WordPress.DB
		}
		return (string) $salt;
	}

	public static function visitor() {
		$ip     = self::ip();
		$packed = inet_pton( $ip );
		if ( false !== $packed && 16 === strlen( $packed ) ) {
			$ip = bin2hex( substr( $packed, 0, 8 ) ); // One home or office usually holds a whole IPv6 /64.
		}
		return hash_hmac( 'sha256', $ip, self::salt( self::day() ) );
	}

	/** Use one of today's checks. False when the visitor has none left. */
	public static function take( $bucket, $limit ) {
		global $wpdb;
		$table = Alugence_Tools_DB::table( 'usage' );
		$key   = array( self::day(), $bucket, self::visitor() );
		$wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO $table (day, tool, visitor, used) VALUES (%s, %s, %s, 0)", $key ) ); // phpcs:ignore WordPress.DB
		return 1 === (int) $wpdb->query( $wpdb->prepare( "UPDATE $table SET used = used + 1 WHERE day = %s AND tool = %s AND visitor = %s AND used < %d", array_merge( $key, array( (int) $limit ) ) ) ); // phpcs:ignore WordPress.DB
	}

	/** Give a check back when the request failed before costing anything. */
	public static function give_back( $bucket ) {
		global $wpdb;
		$table = Alugence_Tools_DB::table( 'usage' );
		$wpdb->query( $wpdb->prepare( "UPDATE $table SET used = used - 1 WHERE day = %s AND tool = %s AND visitor = %s AND used > 0", self::day(), $bucket, self::visitor() ) ); // phpcs:ignore WordPress.DB
	}

	/**
	 * Reserve an estimated cost before calling a paid API.
	 *
	 * @param string $tool   Tool slug.
	 * @param int    $micros Estimate in millionths of a US dollar.
	 * @return string|false Day the reservation belongs to, or false if it would pass the cap.
	 */
	public static function reserve( $tool, $micros ) {
		global $wpdb;
		$table    = Alugence_Tools_DB::table( 'spend' );
		$day      = self::day();
		$registry = Alugence_Tools::registry();
		$cap      = (int) round( 1e6 * (float) Alugence_Tools_Settings::get( 'cap_' . $registry[ $tool ]['key'] ) );
		$wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO $table (day, tool) VALUES (%s, %s)", $day, $tool ) ); // phpcs:ignore WordPress.DB
		$ok = $wpdb->query( $wpdb->prepare( "UPDATE $table SET reserved = reserved + %d WHERE day = %s AND tool = %s AND reserved + spent + %d <= %d", $micros, $day, $tool, $micros, $cap ) ); // phpcs:ignore WordPress.DB
		if ( 1 === (int) $ok ) {
			return $day;
		}
		self::notify_cap( $tool, $day, $cap );
		return false;
	}

	/** Replace a reservation with the real cost. */
	public static function settle( $tool, $day, $reserved, $actual ) {
		global $wpdb;
		$table = Alugence_Tools_DB::table( 'spend' );
		$wpdb->query( $wpdb->prepare( "UPDATE $table SET reserved = GREATEST(0, reserved - %d), spent = spent + %d WHERE day = %s AND tool = %s", (int) $reserved, max( 0, (int) $actual ), $day, $tool ) ); // phpcs:ignore WordPress.DB
	}

	public static function today( $tool ) {
		global $wpdb;
		$table = Alugence_Tools_DB::table( 'spend' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT reserved, spent FROM $table WHERE day = %s AND tool = %s", self::day(), $tool ), ARRAY_A ); // phpcs:ignore WordPress.DB
		return $row ? array_map( 'intval', $row ) : array( 'reserved' => 0, 'spent' => 0 );
	}

	/** One email per tool per day. */
	private static function notify_cap( $tool, $day, $cap ) {
		global $wpdb;
		$table = Alugence_Tools_DB::table( 'spend' );
		if ( 1 !== (int) $wpdb->query( $wpdb->prepare( "UPDATE $table SET notified = 1 WHERE day = %s AND tool = %s AND notified = 0", $day, $tool ) ) ) { // phpcs:ignore WordPress.DB
			return;
		}
		$registry = Alugence_Tools::registry();
		wp_mail(
			Alugence_Tools_Settings::notify_email(),
			'Daily spend cap reached: ' . $registry[ $tool ]['title'],
			sprintf(
				"The %s has reached its daily cap of $%s, so a visitor was turned away and offered the contact form.\n\nIt resets at midnight. You can change the cap here:\n%s\n",
				$registry[ $tool ]['title'],
				number_format( $cap / 1e6, 2 ),
				admin_url( 'admin.php?page=alugence-tools' )
			)
		);
	}

	/** Verify a Cloudflare Turnstile token. Fails closed. */
	public static function turnstile_ok( $token ) {
		$secret = Alugence_Tools_Settings::secret( 'ALUGENCE_TURNSTILE_SECRET' );
		$token  = (string) $token;
		if ( ! $secret || ! $token || strlen( $token ) > 2048 ) {
			return false;
		}
		$response = wp_remote_post(
			'https://challenges.cloudflare.com/turnstile/v0/siteverify',
			array(
				'timeout' => 10,
				'body'    => array(
					'secret'   => $secret,
					'response' => $token,
				),
			)
		);
		if ( is_wp_error( $response ) ) {
			return false;
		}
		$body = json_decode( wp_remote_retrieve_body( $response ), true );
		return is_array( $body ) && ! empty( $body['success'] );
	}
}
