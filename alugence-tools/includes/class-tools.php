<?php
/**
 * Tool registry: shortcodes, assets, availability and page helpers.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Tools {

	/** Tool slugs whose assets are already queued on this request. */
	private static $queued = array();

	public static function init() {
		add_action( 'init', array( __CLASS__, 'register' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue_for_page' ), 20 );
		add_action( 'template_redirect', array( __CLASS__, 'robots_header' ) );
		add_filter( 'wp_robots', array( __CLASS__, 'robots' ), 20 );
		add_filter( 'wpseo_robots', array( __CLASS__, 'robots_yoast' ), 20 );
		add_filter( 'rank_math/frontend/robots', array( __CLASS__, 'robots_rank_math' ), 20 );
		add_filter( 'wp_sitemaps_posts_query_args', array( __CLASS__, 'sitemap' ), 10, 2 );
		add_filter( 'wpseo_exclude_from_sitemap_by_post_ids', array( __CLASS__, 'sitemap_ids' ) );
	}

	/**
	 * Every tool in one place. 'promote' lists the site paths that should link to it.
	 */
	public static function registry() {
		return array(
			'decision-checker' => array(
				'key'       => 'decision',
				'shortcode' => 'alugence_decision_checker',
				'title'     => 'Automated Decision Checker',
				'h1'        => 'Is your AI making decisions the law cares about?',
				'summary'   => 'Answer up to 12 questions. Find out whether the UK automated decision rules probably apply, and what to fix.',
				'path'      => 'tools/automated-decision-checker',
				'promote'   => array( '/ai-consultancy/ai-governance/', '/blog/ai-automation-use-cases/' ),
				'paid'      => false,
				'secrets'   => array(),
				'modules'   => array( 'rules' => 'rules.js' ),
			),
			'quote-checker'    => array(
				'key'       => 'quote',
				'shortcode' => 'alugence_quote_checker',
				'title'     => 'AI Quote Checker',
				'h1'        => 'Check an AI quote before you sign it',
				'summary'   => "Upload a proposal. See what's missing, what's vague and what to ask.",
				'path'      => 'tools/ai-quote-checker',
				'promote'   => array( '/pricing/', '/ai-consultancy/ai-implementation/' ),
				'paid'      => true,
				'secrets'   => array( 'ALUGENCE_ANTHROPIC_KEY' ),
				'modules'   => array(),
			),
			'ad-spend-checker' => array(
				'key'       => 'adspend',
				'shortcode' => 'alugence_ad_spend_checker',
				'title'     => 'AI Overview Ad Spend Checker',
				'h1'        => 'How much of your Google Ads spend sits beside an AI Overview?',
				'summary'   => 'Upload your search terms report. See which paid searches show an AI answer, and which to look at first.',
				'path'      => 'tools/ai-overview-ad-spend-checker',
				'promote'   => array( '/ai-search/ai-seo/', '/ai-search/ai-search-visibility/' ),
				'paid'      => true,
				'secrets'   => array( 'ALUGENCE_DATAFORSEO_LOGIN', 'ALUGENCE_DATAFORSEO_PASSWORD' ),
				'modules'   => array(
					'ads-parse'   => 'parse.js',
					'ads-analyse' => 'analyse.js',
				),
			),
		);
	}

	/* ---------------------------------------------------------------- Availability */

	/**
	 * Why visitors can't use a tool, or '' when they can.
	 */
	public static function unavailable_reason( $slug ) {
		$registry = self::registry();
		if ( ! isset( $registry[ $slug ] ) ) {
			return 'unknown';
		}
		$tool = $registry[ $slug ];
		if ( ! Alugence_Tools_Settings::get( 'on_' . $tool['key'] ) ) {
			return 'off';
		}
		if ( 'decision-checker' === $slug && ! Alugence_Tools_Settings::legal_approved() ) {
			return 'legal';
		}
		if ( $tool['paid'] ) {
			foreach ( $tool['secrets'] as $name ) {
				if ( ! Alugence_Tools_Settings::secret( $name ) ) {
					return 'setup';
				}
			}
			if ( ! Alugence_Tools_Settings::secret( 'ALUGENCE_TURNSTILE_SECRET' ) || ! Alugence_Tools_Settings::turnstile_sitekey() ) {
				return 'setup';
			}
		}
		return '';
	}

	public static function reason_text( $reason ) {
		$text = array(
			'off'   => 'switched off',
			'legal' => 'awaiting legal review',
			'setup' => 'a key is missing',
		);
		return isset( $text[ $reason ] ) ? $text[ $reason ] : 'unknown tool';
	}

	/**
	 * Tools that are usable and whose page is published.
	 */
	public static function live( $path = '' ) {
		$out = array();
		foreach ( self::registry() as $slug => $tool ) {
			if ( $path && ! in_array( trailingslashit( $path ), $tool['promote'], true ) ) {
				continue;
			}
			$page = get_page_by_path( $tool['path'] );
			if ( ! $page || 'publish' !== $page->post_status || self::unavailable_reason( $slug ) ) {
				continue;
			}
			$out[ $slug ] = array(
				'title'   => $tool['title'],
				'summary' => $tool['summary'],
				'url'     => get_permalink( $page ),
			);
		}
		return $out;
	}

	/* ---------------------------------------------------------------- Shortcodes and assets */

	public static function register() {
		$url = plugins_url( '/', ALUGENCE_TOOLS_FILE );
		$ver = ALUGENCE_TOOLS_VERSION;
		wp_register_style( 'alugence-tools', $url . 'assets/core.css', array(), $ver );
		wp_register_script_module( '@alugence/core', $url . 'assets/core.js', array(), $ver );
		foreach ( self::registry() as $slug => $tool ) {
			$deps = array( '@alugence/core' );
			foreach ( $tool['modules'] as $id => $file ) {
				wp_register_script_module( '@alugence/' . $id, $url . "tools/$slug/$file", array(), $ver );
				$deps[] = '@alugence/' . $id;
			}
			wp_register_script_module( '@alugence/' . $slug, $url . "tools/$slug/app.js", $deps, $ver );
			add_shortcode(
				$tool['shortcode'],
				function () use ( $slug ) {
					return self::render( $slug );
				}
			);
		}
	}

	/** Tool slugs used in a post's content. */
	public static function in_post( $post ) {
		$found = array();
		if ( $post instanceof WP_Post ) {
			foreach ( self::registry() as $slug => $tool ) {
				if ( has_shortcode( $post->post_content, $tool['shortcode'] ) ) {
					$found[] = $slug;
				}
			}
		}
		return $found;
	}

	private static function on_page() {
		return is_singular() ? self::in_post( get_queried_object() ) : array();
	}

	/** Queue assets in the head when we can, so styles don't flash. */
	public static function enqueue_for_page() {
		$slugs = self::on_page();
		foreach ( $slugs as $slug ) {
			self::enqueue( $slug );
		}
		if ( in_array( 'quote-checker', $slugs, true ) ) {
			// Take the private report token out of the address before analytics can read it.
			wp_register_script( 'alugence-private-link', false, array(), ALUGENCE_TOOLS_VERSION, false );
			wp_enqueue_script( 'alugence-private-link' );
			wp_add_inline_script( 'alugence-private-link', "(function(){var m=/^#report=([a-f0-9]{32})$/.exec(location.hash);if(m){history.replaceState({alugenceReport:m[1]},'',location.pathname+location.search);}})();" );
		}
	}

	private static function enqueue( $slug ) {
		if ( isset( self::$queued[ $slug ] ) ) {
			return;
		}
		self::$queued[ $slug ] = true;
		wp_enqueue_style( 'alugence-tools' );
		wp_enqueue_script_module( '@alugence/' . $slug );
	}

	private static function render( $slug ) {
		self::enqueue( $slug );
		$registry = self::registry();
		$tool     = $registry[ $slug ];
		$reason   = self::unavailable_reason( $slug );
		$preview  = 'legal' === $reason && current_user_can( 'edit_pages' );

		if ( $reason && ! $preview ) {
			return sprintf(
				'<div class="alg-tool"><div class="audit-card"><p class="audit-kicker">%s</p><h2 class="audit-sub">This tool isn\'t available right now</h2><p>We\'re working on it. If you\'d like help in the meantime, book a call and we\'ll go through it with you.</p><p class="audit-actions"><a class="btn btn--solid" href="%s">Book a discovery call</a></p></div></div>',
				esc_html( $tool['title'] ),
				esc_url( home_url( '/contact/' ) )
			);
		}

		$classes = array(
			'decision-checker' => 'Alugence_Decision_Checker',
			'quote-checker'    => 'Alugence_Quote_Checker',
			'ad-spend-checker' => 'Alugence_Ad_Spend_Checker',
		);
		$config  = array_merge(
			array(
				'tool'       => $slug,
				'rest'       => esc_url_raw( rest_url( Alugence_Tools_Rest::NS ) ),
				'contactUrl' => home_url( '/contact/' ),
				'toolsUrl'   => home_url( '/tools/' ),
				'privacyUrl' => home_url( '/privacy-policy/' ),
				'sitekey'    => $tool['paid'] ? Alugence_Tools_Settings::turnstile_sitekey() : '',
				'consent'    => Alugence_Tools_Leads::consent_text(),
			),
			call_user_func( array( $classes[ $slug ], 'config' ) )
		);

		$html = '<div class="alg-tool alg-tool--' . esc_attr( $slug ) . '" data-alugence-tool="' . esc_attr( $slug ) . '">';
		if ( $preview ) {
			$html .= '<div class="form-notice form-notice--error"><p><strong>Awaiting legal review.</strong> Only signed-in editors can see this preview. Visitors see a short "not available" message, and the page is set to noindex.</p></div>';
		}
		$html .= '<div data-alugence-app><noscript><div class="form-notice form-notice--error"><p>This tool needs JavaScript. Please turn it on, or <a href="' . esc_url( home_url( '/contact/' ) ) . '">contact us</a> and we\'ll help.</p></div></noscript></div>';
		$html .= '<script type="application/json" data-alugence-config>' . wp_json_encode( $config, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES ) . '</script></div>';
		return $html;
	}

	/* ---------------------------------------------------------------- Search engines */

	private static function should_noindex() {
		foreach ( self::on_page() as $slug ) {
			if ( self::unavailable_reason( $slug ) ) {
				return true;
			}
		}
		return false;
	}

	public static function robots( $robots ) {
		if ( self::should_noindex() ) {
			unset( $robots['index'] );
			$robots['noindex'] = true;
		}
		return $robots;
	}

	public static function robots_yoast( $robots ) {
		return self::should_noindex() ? 'noindex, follow' : $robots;
	}

	public static function robots_rank_math( $robots ) {
		if ( self::should_noindex() ) {
			$robots['index'] = 'noindex';
		}
		return $robots;
	}

	public static function robots_header() {
		if ( self::should_noindex() && ! headers_sent() ) {
			header( 'X-Robots-Tag: noindex', false );
		}
	}

	/** Page IDs that should stay out of sitemaps. */
	public static function sitemap_ids( $ids = array() ) {
		$ids = is_array( $ids ) ? $ids : array();
		foreach ( self::registry() as $slug => $tool ) {
			$page = get_page_by_path( $tool['path'] );
			if ( $page && self::unavailable_reason( $slug ) ) {
				$ids[] = $page->ID;
			}
		}
		return $ids;
	}

	public static function sitemap( $args, $post_type ) {
		if ( 'page' === $post_type ) {
			$ids                  = isset( $args['post__not_in'] ) ? (array) $args['post__not_in'] : array();
			$args['post__not_in'] = array_merge( $ids, self::sitemap_ids() ); // phpcs:ignore WordPressVIPMinimum
		}
		return $args;
	}

	/* ---------------------------------------------------------------- Pages */

	/**
	 * Create any missing tool page as a draft. Existing pages are never touched.
	 *
	 * @return int Pages created.
	 */
	public static function create_draft_pages() {
		$made   = 0;
		$parent = get_page_by_path( 'tools' );
		foreach ( self::registry() as $slug => $tool ) {
			$post_name = basename( $tool['path'] );
			$existing  = get_posts(
				array(
					'post_type'   => 'page',
					'name'        => $post_name,
					'post_status' => array( 'publish', 'draft', 'pending', 'private', 'future', 'trash' ),
					'numberposts' => 1,
				)
			);
			if ( $existing ) {
				continue;
			}
			$content = file_get_contents( ALUGENCE_TOOLS_DIR . "pages/$slug.html" ); // phpcs:ignore WordPress.WP.AlternativeFunctions
			$id      = wp_insert_post(
				wp_slash(
					array(
						'post_type'    => 'page',
						'post_status'  => 'draft',
						'post_parent'  => $parent ? $parent->ID : 0,
						'post_name'    => $post_name,
						'post_title'   => $tool['h1'],
						'post_excerpt' => $tool['summary'],
						'post_content' => str_replace( '%HOME%', untrailingslashit( home_url() ), $content ),
					)
				)
			);
			if ( $id && ! is_wp_error( $id ) ) {
				// Set directly: wp_insert_post rejects templates the active theme doesn't have.
				update_post_meta( $id, '_wp_page_template', 'page-templates/tool.php' );
				++$made;
			}
		}
		return $made;
	}
}
