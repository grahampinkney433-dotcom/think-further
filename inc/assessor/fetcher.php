<?php
/**
 * URL Assessor: safe fetching.
 *
 * - http/https only, ports 80/443, no user:pass@, at most 2,048 characters.
 * - The host is resolved (A and AAAA) and every address must be public: no
 *   private, loopback, link-local, CGNAT, multicast, reserved or IPv6 ULA ranges.
 * - Redirects are followed by hand (at most 5) so every hop is checked again.
 * - The connection is pinned to the address we checked (CURLOPT_RESOLVE), so a
 *   DNS answer that changes between our check and the request can't reach an
 *   internal address.
 * - wp_safe_remote_get with a 15-second timeout and a 3 MB cap.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

const TF_ASSESS_MAX_BYTES     = 3145728; // 3 MB.
const TF_ASSESS_TIMEOUT       = 15;
const TF_ASSESS_AUX_TIMEOUT   = 8;
const TF_ASSESS_MAX_REDIRECTS = 5;

function tf_assess_user_agent() {
	$url = function_exists( 'home_url' ) ? home_url( '/examples/assess/' ) : 'https://alugence.com/examples/assess/';
	return 'AlugenceAssessor/1.0 (+' . $url . ')';
}

/**
 * Is this IP address public (safe to connect to)?
 */
function tf_assess_ip_is_public( $ip ) {
	if ( ! filter_var( $ip, FILTER_VALIDATE_IP ) ) {
		return false;
	}
	if ( ! filter_var( $ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE ) ) {
		return false;
	}
	$blocked = array(
		'0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12',
		'192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24',
		'203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4', '255.255.255.255/32',
		'::/128', '::1/128', '::ffff:0:0/96', '64:ff9b::/96', '64:ff9b:1::/48', '100::/64', '2001::/23', '2001:db8::/32',
		'2002::/16', 'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8',
	);
	foreach ( $blocked as $cidr ) {
		if ( tf_assess_ip_in_cidr( $ip, $cidr ) ) {
			return false;
		}
	}
	return true;
}

function tf_assess_ip_in_cidr( $ip, $cidr ) {
	list( $net, $bits ) = explode( '/', $cidr );
	$a = @inet_pton( $ip ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
	$b = @inet_pton( $net ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
	if ( false === $a || false === $b || strlen( $a ) !== strlen( $b ) ) {
		return false;
	}
	$bits  = (int) $bits;
	$bytes = intdiv( $bits, 8 );
	if ( substr( $a, 0, $bytes ) !== substr( $b, 0, $bytes ) ) {
		return false;
	}
	$rem = $bits % 8;
	if ( ! $rem ) {
		return true;
	}
	$mask = chr( ( 0xff << ( 8 - $rem ) ) & 0xff );
	return ( $a[ $bytes ] & $mask ) === ( $b[ $bytes ] & $mask );
}

/**
 * Validate a URL and resolve its host.
 *
 * @return array|WP_Error [ 'url' => normalised URL, 'host' => host, 'port' => int, 'ip' => first public IP ].
 */
function tf_assess_validate_url( $url ) {
	$url = trim( (string) $url );
	if ( strlen( $url ) > 2048 ) {
		return new WP_Error( 'tf_assess_url', __( 'That URL is too long.', 'thinkfurther' ) );
	}
	if ( ! preg_match( '#^https?://#i', $url ) ) {
		$url = 'https://' . ltrim( $url, '/' );
	}
	$p = wp_parse_url( $url );
	if ( ! $p || empty( $p['host'] ) || empty( $p['scheme'] ) || ! in_array( strtolower( $p['scheme'] ), array( 'http', 'https' ), true ) ) {
		return new WP_Error( 'tf_assess_url', __( 'Enter a full web address starting with https:// or http://.', 'thinkfurther' ) );
	}
	if ( isset( $p['user'] ) || isset( $p['pass'] ) ) {
		return new WP_Error( 'tf_assess_url', __( 'Addresses with a username or password are not supported.', 'thinkfurther' ) );
	}
	$scheme = strtolower( $p['scheme'] );
	$port   = isset( $p['port'] ) ? (int) $p['port'] : ( 'https' === $scheme ? 443 : 80 );
	if ( ! in_array( $port, array( 80, 443 ), true ) ) {
		return new WP_Error( 'tf_assess_url', __( 'Only standard web ports (80 and 443) can be checked.', 'thinkfurther' ) );
	}
	$host = strtolower( trim( $p['host'], '[]' ) );
	if ( function_exists( 'idn_to_ascii' ) && preg_match( '/[^\x20-\x7e]/', $host ) ) {
		$ascii = idn_to_ascii( $host, IDNA_DEFAULT, INTL_IDNA_VARIANT_UTS46 );
		$host  = $ascii ? $ascii : $host;
	}
	if ( filter_var( $host, FILTER_VALIDATE_IP ) ) {
		$ips = array( $host );
	} else {
		if ( ! preg_match( '/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/i', $host ) || preg_match( '/\.(local|localhost|internal|lan|home|corp|intranet)$/i', $host ) || 'localhost' === $host ) {
			return new WP_Error( 'tf_assess_url', __( 'That address isn\'t a public website.', 'thinkfurther' ) );
		}
		$ips = tf_assess_resolve( $host );
	}
	if ( ! $ips ) {
		return new WP_Error( 'tf_assess_dns', __( 'We couldn\'t find that website. Check the address.', 'thinkfurther' ) );
	}
	foreach ( $ips as $ip ) {
		if ( ! tf_assess_ip_is_public( $ip ) ) {
			return new WP_Error( 'tf_assess_private', __( 'That address points to a private or reserved network, so we can\'t check it.', 'thinkfurther' ) );
		}
	}
	$path = isset( $p['path'] ) && '' !== $p['path'] ? $p['path'] : '/';
	$norm = $scheme . '://' . ( false !== strpos( $host, ':' ) ? '[' . $host . ']' : $host ) . ( isset( $p['port'] ) ? ':' . $port : '' ) . $path . ( isset( $p['query'] ) ? '?' . $p['query'] : '' );
	return array( 'url' => $norm, 'host' => $host, 'port' => $port, 'ip' => $ips[0] );
}

/** @return string[] All A and AAAA addresses for a host. */
function tf_assess_resolve( $host ) {
	$ips     = array();
	$records = @dns_get_record( $host, DNS_A | DNS_AAAA ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
	if ( is_array( $records ) ) {
		foreach ( $records as $r ) {
			if ( ! empty( $r['ip'] ) ) {
				$ips[] = $r['ip'];
			} elseif ( ! empty( $r['ipv6'] ) ) {
				$ips[] = $r['ipv6'];
			}
		}
	}
	if ( ! $ips ) {
		$v4 = gethostbynamel( $host );
		$ips = $v4 ? $v4 : array();
	}
	$ips = array_values( array_unique( $ips ) );
	/**
	 * Filter the addresses a host resolves to (for example, to test behind a
	 * proxy that resolves names itself). Every address returned is still checked.
	 */
	return function_exists( 'apply_filters' ) ? (array) apply_filters( 'tf_assess_resolved_ips', $ips, $host ) : $ips;
}

/**
 * One GET with no redirects, pinned to a checked IP.
 *
 * @return array|WP_Error [ status, headers, body, truncated, time_ms ].
 */
function tf_assess_get_once( array $target, $timeout, $max_bytes ) {
	$pin = function ( $handle ) use ( $target ) {
		if ( defined( 'CURLOPT_RESOLVE' ) ) {
			$ip = false !== strpos( $target['ip'], ':' ) ? '[' . $target['ip'] . ']' : $target['ip'];
			curl_setopt( $handle, CURLOPT_RESOLVE, array( $target['host'] . ':' . $target['port'] . ':' . $ip ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.curl_curl_setopt
		}
	};
	add_action( 'http_api_curl', $pin );
	$start = microtime( true );
	$res   = wp_safe_remote_get(
		$target['url'],
		array(
			'timeout'             => $timeout,
			'redirection'         => 0,
			'limit_response_size' => $max_bytes,
			'user-agent'          => tf_assess_user_agent(),
			'headers'             => array(
				'Accept'          => 'text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.5',
				'Accept-Language' => 'en-GB,en;q=0.8',
			),
			'decompress'          => true,
			'sslverify'           => true,
		)
	);
	remove_action( 'http_api_curl', $pin );
	if ( is_wp_error( $res ) ) {
		return $res;
	}
	$headers = array();
	foreach ( wp_remote_retrieve_headers( $res ) as $k => $v ) {
		$headers[ strtolower( $k ) ] = $v;
	}
	$body = (string) wp_remote_retrieve_body( $res );
	return array(
		'status'    => (int) wp_remote_retrieve_response_code( $res ),
		'headers'   => $headers,
		'body'      => $body,
		'truncated' => strlen( $body ) >= $max_bytes,
		'time_ms'   => (int) round( ( microtime( true ) - $start ) * 1000 ),
	);
}

/**
 * GET with manual, re-validated redirects.
 *
 * @return array|WP_Error [ url, final_url, status, headers, body, truncated, time_ms, redirects[] ].
 */
function tf_assess_fetch( $url, $timeout = TF_ASSESS_TIMEOUT, $max_bytes = TF_ASSESS_MAX_BYTES ) {
	$redirects = array();
	$current   = $url;
	$total_ms  = 0;
	for ( $i = 0; $i <= TF_ASSESS_MAX_REDIRECTS; $i++ ) {
		$target = tf_assess_validate_url( $current );
		if ( is_wp_error( $target ) ) {
			return $i ? new WP_Error( 'tf_assess_redirect', __( 'The page redirects to an address we can\'t check.', 'thinkfurther' ) ) : $target;
		}
		$res = tf_assess_get_once( $target, $timeout, $max_bytes );
		if ( is_wp_error( $res ) ) {
			return new WP_Error( 'tf_assess_fetch', __( 'We couldn\'t load that page: ', 'thinkfurther' ) . $res->get_error_message() );
		}
		$total_ms += $res['time_ms'];
		$loc       = isset( $res['headers']['location'] ) ? $res['headers']['location'] : '';
		$loc       = is_array( $loc ) ? end( $loc ) : $loc;
		if ( $res['status'] >= 300 && $res['status'] < 400 && '' !== $loc ) {
			$redirects[] = array( 'url' => $target['url'], 'status' => $res['status'] );
			$current     = tf_assess_join_url( $target['url'], $loc );
			continue;
		}
		return $res + array(
			'url'       => $url,
			'final_url' => $target['url'],
			'redirects' => $redirects,
			'time_ms'   => $total_ms,
		);
	}
	return new WP_Error( 'tf_assess_redirect', __( 'The page redirects more than 5 times.', 'thinkfurther' ) );
}

function tf_assess_join_url( $base, $loc ) {
	if ( preg_match( '#^https?://#i', $loc ) ) {
		return $loc;
	}
	$ctx = new Tf_Assess_Context( array( 'url' => $base ) );
	return $ctx->absolutise( $loc );
}

/**
 * Fetch the page plus robots.txt, llms.txt and the sitemap: the bundle the checks run on.
 *
 * @return array|WP_Error
 */
function tf_assess_build_bundle( $url ) {
	$page = tf_assess_fetch( $url );
	if ( is_wp_error( $page ) ) {
		return $page;
	}
	$type = isset( $page['headers']['content-type'] ) ? (string) ( is_array( $page['headers']['content-type'] ) ? end( $page['headers']['content-type'] ) : $page['headers']['content-type'] ) : '';
	if ( '' !== $type && ! preg_match( '#text/html|application/xhtml#i', $type ) ) {
		return new WP_Error( 'tf_assess_type', __( 'That URL isn\'t an HTML page.', 'thinkfurther' ) );
	}
	$p      = wp_parse_url( $page['final_url'] );
	$origin = $p['scheme'] . '://' . $p['host'] . ( isset( $p['port'] ) ? ':' . $p['port'] : '' );

	$aux = function ( $u, $bytes = 524288 ) {
		$r = tf_assess_fetch( $u, TF_ASSESS_AUX_TIMEOUT, $bytes );
		if ( is_wp_error( $r ) ) {
			return array( 'status' => 0, 'body' => '', 'type' => '', 'error' => $r->get_error_message() );
		}
		$t = isset( $r['headers']['content-type'] ) ? (string) ( is_array( $r['headers']['content-type'] ) ? end( $r['headers']['content-type'] ) : $r['headers']['content-type'] ) : '';
		return array( 'status' => $r['status'], 'body' => $r['body'], 'type' => $t, 'url' => $r['final_url'] );
	};

	$robots = $aux( $origin . '/robots.txt' );
	$llms   = $aux( $origin . '/llms.txt', 262144 );
	if ( preg_match( '#text/html#i', $llms['type'] ) ) {
		$llms['status'] = 0 === stripos( ltrim( $llms['body'] ), '#' ) ? $llms['status'] : 404; // Soft 404 HTML pages don't count.
	}
	$page['robots']  = array( 'status' => $robots['status'], 'body' => $robots['body'] );
	$page['llms']    = array( 'status' => $llms['status'], 'body' => substr( (string) $llms['body'], 0, 20000 ), 'bytes' => strlen( (string) $llms['body'] ), 'type' => $llms['type'] );
	$page['sitemap'] = tf_assess_sitemap_lookup( $page, $robots, $origin, $aux );
	return $page;
}

/**
 * Best-effort sitemap lookup: robots.txt Sitemap lines (or /sitemap.xml), one
 * level of sitemap index, at most 6 files read.
 */
function tf_assess_sitemap_lookup( array $page, array $robots, $origin, callable $aux ) {
	$out  = array( 'checked' => array(), 'found' => false, 'news' => false, 'error' => '' );
	$maps = array();
	if ( $robots['status'] >= 200 && $robots['status'] < 300 ) {
		$maps = ( new Tf_Assess_Robots( $robots['body'] ) )->sitemaps;
	}
	if ( ! $maps ) {
		$maps = array( $origin . '/sitemap.xml', $origin . '/sitemap_index.xml', $origin . '/wp-sitemap.xml' );
	}
	$targets = array_unique( array( $page['final_url'], $page['url'] ) );
	$ctx     = new Tf_Assess_Context( array( 'url' => $page['final_url'] ) );
	foreach ( $ctx->canonicals() as $c ) {
		$targets[] = $c['abs'];
	}
	$queue  = array_slice( $maps, 0, 3 );
	$budget = 6;
	$more   = false;
	while ( $queue && $budget > 0 ) {
		$u = array_shift( $queue );
		$budget--;
		$r = $aux( $u, TF_ASSESS_MAX_BYTES );
		if ( $r['status'] < 200 || $r['status'] >= 300 || false === stripos( $r['body'], '<' ) ) {
			continue;
		}
		$body = $r['body'];
		if ( preg_match( '/\.gz$/i', $u ) && function_exists( 'gzdecode' ) ) {
			$z    = @gzdecode( $body ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
			$body = false !== $z ? $z : $body;
		}
		$out['checked'][] = $u;
		if ( false !== stripos( $body, 'sitemap-news' ) || false !== stripos( $body, '<news:news' ) ) {
			$out['news'] = true;
		}
		preg_match_all( '#<loc>\s*(.*?)\s*</loc>#is', $body, $m );
		$locs = array_map( 'html_entity_decode', $m[1] );
		if ( false !== stripos( $body, '<sitemapindex' ) ) {
			// Prefer child sitemaps whose name hints at the page's section.
			$path = (string) wp_parse_url( $page['final_url'], PHP_URL_PATH );
			$seg  = strtolower( (string) strtok( trim( $path, '/' ), '/' ) );
			usort( $locs, function ( $a, $b ) use ( $seg ) {
				$sa = ( $seg && false !== stripos( $a, $seg ) ) || false !== stripos( $a, 'news' ) ? 0 : 1;
				$sb = ( $seg && false !== stripos( $b, $seg ) ) || false !== stripos( $b, 'news' ) ? 0 : 1;
				return $sa - $sb;
			} );
			if ( count( $locs ) > $budget ) {
				$more = true;
			}
			$queue = array_merge( $queue, $locs );
			continue;
		}
		foreach ( $locs as $loc ) {
			foreach ( $targets as $t ) {
				if ( Tf_Assess_Context::same_url( $loc, $t ) ) {
					$out['found'] = true;
					return $out;
				}
			}
		}
	}
	if ( $queue ) {
		$more = true;
	}
	if ( ! $out['checked'] ) {
		$out['error'] = 'none of the sitemap URLs loaded';
	} elseif ( $more ) {
		$out['found'] = null;
	}
	return $out;
}
