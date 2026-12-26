<?php
/**
 * AI Visibility: the software product at app.alugence.ai.
 *
 * One place for everything the website says about the product: links, plan
 * prices, FAQs and the crawler page. Prices are not invented here. They must
 * match config/plans.json in the app, because the app is what charges.
 *
 * This is separate from the consultancy prices in tf_spec_pricing().
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/* Override in wp-config.php to point a test site at a test app. */
if ( ! defined( 'TF_APP_URL' ) ) {
	define( 'TF_APP_URL', 'https://app.alugence.ai' );
}

/**
 * A link into the app.
 *
 * @param string $path Path, starting with a slash.
 * @return string
 */
function tf_app_url( $path = '/' ) {
	return untrailingslashit( TF_APP_URL ) . '/' . ltrim( $path, '/' );
}

/**
 * Plans on sale. Keep in step with config/plans.json in the app.
 *
 * @return array
 */
function tf_app_plans() {
	return array(
		'starter' => array(
			'name'     => __( 'Starter', 'thinkfurther' ),
			'gbp'      => 8,
			'usd'      => 10,
			'best'     => __( 'one brand in one country', 'thinkfurther' ),
			'includes' => array(
				__( '20 questions, checked every day', 'thinkfurther' ),
				__( '1 project, 1 country', 'thinkfurther' ),
				__( '100 page checks a month', 'thinkfurther' ),
				__( '50 action credits a month', 'thinkfurther' ),
				__( '12 months of history', 'thinkfurther' ),
			),
		),
		'growth'  => array(
			'name'     => __( 'Growth', 'thinkfurther' ),
			'gbp'      => 31,
			'usd'      => 39,
			'best'     => __( 'several products or countries', 'thinkfurther' ),
			'includes' => array(
				__( '75 questions, checked every day', 'thinkfurther' ),
				__( '3 projects, 5 countries', 'thinkfurther' ),
				__( '1,000 page checks a month', 'thinkfurther' ),
				__( '300 action credits a month', 'thinkfurther' ),
				__( '24 months of history', 'thinkfurther' ),
				__( 'Reports without our name', 'thinkfurther' ),
			),
		),
		'agency'  => array(
			'name'     => __( 'Agency', 'thinkfurther' ),
			'gbp'      => 79,
			'usd'      => 99,
			'best'     => __( 'agencies and groups of brands', 'thinkfurther' ),
			'includes' => array(
				__( '200 questions, checked every day', 'thinkfurther' ),
				__( '15 projects, any number of countries', 'thinkfurther' ),
				__( '5,000 page checks a month', 'thinkfurther' ),
				__( '1,000 action credits a month', 'thinkfurther' ),
				__( '36 months of history', 'thinkfurther' ),
				__( 'Reports without our name', 'thinkfurther' ),
			),
		),
	);
}

/** The free trial in three sentences, for anywhere that offers it. */
function tf_app_trial_summary() {
	return __( 'The 7-day free trial checks 10 questions a day and includes every working feature. It needs a card, and you pay nothing today. After 7 days it becomes Starter at $10 (£8) a month plus tax where it applies, unless you cancel in one click.', 'thinkfurther' );
}

/**
 * Questions and answers for the product page.
 *
 * @return array [ [ question, answer ], ... ]
 */
function tf_app_faqs() {
	return array(
		array(
			__( 'What does AI Visibility do?', 'thinkfurther' ),
			__( 'It asks AI assistants the questions your customers ask, every day, and records what they say. You see how often they name you, which competitors they name instead, which web pages they rely on, and what they get wrong. Then it suggests what to fix, and shows whether the fix worked.', 'thinkfurther' ),
		),
		array(
			__( 'Which AI assistants do you check?', 'thinkfurther' ),
			__( 'ChatGPT, Gemini, Google AI Overviews and Google AI Mode every day, and Perplexity every week. You can check Claude and Grok on demand with action credits. Each result says whether it came from the product people see or from the company\'s developer service, because the two can differ.', 'thinkfurther' ),
		),
		array(
			__( 'How does the free trial work?', 'thinkfurther' ),
			__( 'It lasts 7 days and includes every working feature. We check 10 questions every day on ChatGPT, Gemini, Google AI Overviews and Google AI Mode, and once on Perplexity. You start with your email, then add a card. You see the date and amount of the first payment before you enter it, and pay nothing that day. Each website and each card can have one trial.', 'thinkfurther' ),
		),
		array(
			__( 'What happens after 7 days?', 'thinkfurther' ),
			__( 'The trial becomes the Starter plan at $10 (£8) a month, plus tax where it applies, unless you cancel. We email you 2 days before. Cancelling takes one click in the app. You keep access until the trial ends. After that you can still open your free snapshot, billing and settings, download your data and delete your account.', 'thinkfurther' ),
		),
		array(
			__( 'What is free?', 'thinkfurther' ),
			__( 'Two things. The free checker is a one-off snapshot of your brand: no card, just your email, so that we can send you the result. The 7-day free trial is the full software, and needs a card. After the trial, plans are paid.', 'thinkfurther' ),
		),
		array(
			__( 'What does it connect to?', 'thinkfurther' ),
			__( 'Shopify, WooCommerce, HubSpot, Salesforce and Klaviyo, or upload a CSV file. Coming soon: Google Analytics, Google Search Console and Adobe Analytics; sending drafts to WordPress, Shopify, Webflow and Google Docs; Google Ads results beside AI results; and single sign-on.', 'thinkfurther' ),
		),
		array(
			__( 'What are action credits?', 'thinkfurther' ),
			__( 'Credits pay for extras you ask for, such as checking a question now, getting ideas or drafting a page. Each button shows its cost first. Daily tracking never uses credits, and there are no extra charges when they run out.', 'thinkfurther' ),
		),
		array(
			__( 'Can it show sales that came from AI?', 'thinkfurther' ),
			__( 'Yes, where they can be seen. It counts visits, leads and orders that arrive from AI assistants, and what customers tell you when you ask how they heard about you. The two are kept apart from estimates. Some AI apps hide where a visitor came from, so the measured figure is a minimum.', 'thinkfurther' ),
		),
		array(
			__( 'How is this different from your consultancy?', 'thinkfurther' ),
			__( 'AI Visibility is software you use yourself, from $10 (£8) a month. Our consultancy is a team that does the work with you, and is priced separately. You can use either one without the other.', 'thinkfurther' ),
		),
		array(
			__( 'Can you guarantee that AI will recommend us?', 'thinkfurther' ),
			__( 'No. Nobody controls what these assistants say, and their answers change from day to day. We show what they say, how sure we are, and what has worked. We do not promise a position.', 'thinkfurther' ),
		),
	);
}

/**
 * Structured data for the product page. No ratings: there are none yet.
 */
function tf_app_schema() {
	if ( ! is_page_template( 'page-templates/ai-visibility.php' ) || tf_seo_plugin_active() ) {
		return;
	}
	$offers = array();
	foreach ( tf_app_plans() as $id => $plan ) {
		foreach ( array( 'usd', 'gbp' ) as $currency ) {
			$offers[] = array(
				'@type'              => 'Offer',
				'name'               => $plan['name'],
				'url'                => tf_app_url( '/signup?plan=' . $id . '&currency=' . $currency ),
				'priceSpecification' => array(
					'@type'         => 'UnitPriceSpecification',
					'price'         => (string) $plan[ $currency ],
					'priceCurrency' => strtoupper( $currency ),
					'unitCode'      => 'MON',
				),
			);
		}
	}
	tf_jsonld(
		array(
			'@context'            => 'https://schema.org',
			'@type'               => 'SoftwareApplication',
			'name'                => 'Alugence AI Visibility',
			'url'                 => get_permalink(),
			'applicationCategory' => 'BusinessApplication',
			'operatingSystem'     => 'Web',
			'description'         => tf_get_meta_description(),
			'provider'            => array( '@id' => home_url( '/#organization' ) ),
			'offers'              => $offers,
		)
	);
}
add_action( 'wp_head', 'tf_app_schema', 6 );

/* ===========================================================================
 * Add the product pages to a site that is already live.
 *
 * "Run setup" also re-imports the guides and articles, which would undo edits
 * made in wp-admin. This adds the two new pages and touches nothing else.
 * ========================================================================= */

/** Paths this adds. */
function tf_app_page_paths() {
	return array( '/ai-visibility/', '/bot/' );
}

/** True when a page, in any state, already uses the address. */
function tf_app_page_exists( $slug ) {
	return (bool) get_posts(
		array(
			'post_type'   => 'page',
			'name'        => $slug,
			'post_parent' => 0,
			'post_status' => array( 'publish', 'draft', 'pending', 'private', 'future', 'trash' ),
			'numberposts' => 1,
			'fields'      => 'ids',
		)
	);
}

/** Create whichever of the pages is missing. */
function tf_add_app_pages() {
	if (
		! current_user_can( 'manage_options' ) ||
		! isset( $_POST['tf_app_pages_nonce'] ) ||
		! wp_verify_nonce( sanitize_key( wp_unslash( $_POST['tf_app_pages_nonce'] ) ), 'tf_add_app_pages' )
	) {
		wp_die( esc_html__( 'Not allowed.', 'thinkfurther' ) );
	}
	$spec = tf_spec_pages();
	foreach ( tf_app_page_paths() as $path ) {
		$slug = trim( $path, '/' );
		if ( tf_app_page_exists( $slug ) ) {
			continue;
		}
		$id = wp_insert_post(
			array(
				'post_title'  => $spec[ $path ]['h1'],
				'post_name'   => $slug,
				'post_type'   => 'page',
				'post_status' => 'publish',
			)
		);
		if ( $id && ! is_wp_error( $id ) ) {
			update_post_meta( $id, '_wp_page_template', tf_setup_template_file( $spec[ $path ]['template'], $path ) );
		}
	}
	wp_safe_redirect( admin_url( 'themes.php?page=tf-setup&tf-app-pages=1' ) );
	exit;
}
add_action( 'admin_post_tf_add_app_pages', 'tf_add_app_pages' );

/** The button on Appearance → Theme Setup. */
function tf_app_pages_form() {
	$missing = array();
	foreach ( tf_app_page_paths() as $path ) {
		if ( ! tf_app_page_exists( trim( $path, '/' ) ) ) {
			$missing[] = $path;
		}
	}
	echo '<h2 style="margin-top:2em">' . esc_html__( 'AI Visibility pages', 'thinkfurther' ) . '</h2>';
	if ( ! $missing ) {
		echo '<p>&#10003; ' . esc_html__( 'The product page and the crawler page are in place.', 'thinkfurther' ) . '</p>';
		return;
	}
	echo '<p style="max-width:44em">' . esc_html(
		sprintf(
			/* translators: %s: page addresses. */
			__( 'Adds %s and changes nothing else. Use this on a live site instead of re-running the full setup, which re-imports the guides and articles.', 'thinkfurther' ),
			implode( ', ', $missing )
		)
	) . '</p>';
	echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '"><input type="hidden" name="action" value="tf_add_app_pages">';
	wp_nonce_field( 'tf_add_app_pages', 'tf_app_pages_nonce' );
	submit_button( __( 'Add the missing pages', 'thinkfurther' ), 'secondary', 'submit', false );
	echo '</form>';
}
